'use server'
import { revalidatePath } from 'next/cache'
import { createIthinkShipment, trackIthinkShipment, getIthinkRates, type ShipmentTracking, type CourierRate } from '@/lib/ithink'
import { createAdminClient } from '@/lib/supabase/admin'
import { fetchParcels, fetchPartRefunds, parcelCodAmount, resolveSelection, selectionValue, withParcels, type ShippableItem } from '@/lib/parcels'
import { isAdmin } from '@/lib/require-admin'

export type CreateShipmentResult =
  | { success: true; waybill: string | null; complete: boolean }
  | { error: string }

export type TrackShipmentResult =
  | { success: true; tracking: ShipmentTracking }
  | { error: string }

export type CheckRatesResult =
  | { success: true; rates: CourierRate[] }
  | { error: string }

// The books ticked in the dialog, as { orderItemId: copies }.
function chosenItems(formData: FormData): unknown {
  const raw = formData.get('items')
  if (typeof raw !== 'string' || !raw) return undefined
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

export async function checkRatesAction(orderId: string, formData: FormData): Promise<CheckRatesResult> {
  const field = (key: string) => ((formData.get(key) as string) || '').trim()
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const admin = createAdminClient()
    const { data: order, error } = await admin.from('orders').select('id,pincode,payment_method,total_amount,shipping_address,landmark,awb_number,order_items(id,product_name,quantity,unit_price)').eq('id', orderId).maybeSingle()
    if (error) throw error
    if (!order?.pincode) return { error: 'This order has no delivery pincode on file.' }
    // The rate API only needs pincodes, but iThink rejects the shipment itself if the address is too short.
    // Catch that here so the admin doesn't pick a courier and only then hit the error.
    const addressLength = `${order.shipping_address ?? ''}${order.landmark ?? ''}`.replace(/\s/g, '').length
    if (addressLength < 10) {
      return { error: 'The delivery address on this order is too short (iThink needs at least 10 characters). Ask the customer for a complete address before creating a shipment.' }
    }

    const items = (order.order_items ?? []) as ShippableItem[]
    const [withSent] = withParcels([{ id: orderId, awb_number: order.awb_number as string | null, order_items: items }], await fetchParcels(admin, [orderId]), await fetchPartRefunds(admin, [orderId]))
    const selection = resolveSelection(withSent, chosenItems(formData))
    const parcelValue = order.payment_method === 'cod'
      ? parcelCodAmount(withSent, Number(order.total_amount ?? 0), selection)
      : selectionValue(items, selection)

    const rates = await getIthinkRates({
      toPincode: order.pincode,
      length: field('length') || '10',
      width: field('width') || '10',
      height: field('height') || '10',
      weight: field('weight') || '0.5',
      paymentMethod: order.payment_method === 'cod' ? 'cod' : 'prepaid',
      productMrp: String(parcelValue),
    })
    return { success: true, rates }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not fetch live rates.' }
  }
}

export async function trackShipmentAction(awb: string): Promise<TrackShipmentResult> {
  try {
    const tracking = await trackIthinkShipment(awb)
    return { success: true, tracking }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Could not fetch tracking details.' }
  }
}

export async function createShipmentAction(orderId: string, formData: FormData): Promise<CreateShipmentResult> {
  const field = (key: string) => ((formData.get(key) as string) || '').trim() || undefined

  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    const result = await createIthinkShipment(orderId, {
      length: field('length'),
      width: field('width'),
      height: field('height'),
      weight: field('weight'),
      courier: field('courier'),
      serviceType: field('serviceType'),
      items: chosenItems(formData),
    })
    revalidatePath('/admin/orders')

    switch (result.status) {
      case 'created':
        return { success: true, waybill: result.waybill ?? null, complete: result.complete }
      case 'already_created':
        return { error: 'Every book in this order has already been shipped.' }
      case 'cancelled':
        return { error: 'This order is cancelled, so it cannot be shipped.' }
      case 'preorder_hold':
        return { error: 'This is a pre-order. Press "Release for shipping" on the order first, then create the shipment.' }
      case 'already_processing':
        return { error: 'A shipment request for this order is already in progress. Try again in a moment.' }
      case 'not_configured':
        return { error: 'iThink Logistics API credentials are not configured on the server.' }
      case 'failed':
        return { error: result.error }
    }
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Shipment creation failed unexpectedly.' }
  }
}
