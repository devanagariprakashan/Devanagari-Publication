'use server'
import { revalidatePath } from 'next/cache'
import { fetchPartRefunds } from '@/lib/parcels'
import { getPayuRefunds, requestPayuRefund, type PayuRefund } from '@/lib/payu'
import { applyRefunds, saveRefundStatus, type RefundState } from '@/lib/refund-sync'
import { isAdmin } from '@/lib/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'

// payment_status moves: paid -> refund_processing -> refunded. It only goes back to paid when PayU
// confirms that no money is on its way, so an unclear answer can never lead to a second refund.

export type RefundResult = {
  ok: boolean
  message: string
  /** The order's values after this call, when they changed. */
  order?: { order_status: string; payment_status: string; refund_status?: string | null }
}

const money = (value: number) => `₹${value.toLocaleString('en-IN')}`
const liveTotal = (refunds: PayuRefund[]) => refunds.filter((r) => !r.failed).reduce((sum, r) => sum + r.amount, 0)

async function loadOrder(orderId: string) {
  const { data, error } = await createAdminClient()
    .from('orders')
    .select('id,total_amount,payment_method,payment_status,payment_id,order_status,shipment_status,awb_number,cancelled_at')
    .eq('id', orderId)
    .maybeSingle()
  if (error) throw error
  return data
}

async function setStatus(orderId: string, from: string, values: Record<string, unknown>) {
  const { error } = await createAdminClient().from('orders').update(values).eq('id', orderId).eq('payment_status', from)
  if (error) throw error
  revalidatePath('/admin/orders')
}

/** Cancels a paid online order and asks PayU to return the full amount. Admin only. */
export async function cancelAndRefundOrder(orderId: string): Promise<RefundResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    const order = typeof orderId === 'string' ? await loadOrder(orderId) : null
    if (!order) return { ok: false, message: 'Order not found.' }
    if (order.payment_method !== 'online' || order.payment_status !== 'paid' || !order.payment_id) {
      return { ok: false, message: 'Only paid online orders can be refunded here.' }
    }
    if (order.awb_number || !['pending', 'failed'].includes(order.shipment_status) || ['shipped', 'delivered'].includes(order.order_status)) {
      return { ok: false, message: 'A shipment exists for this order. Cancel the shipment first and refund from the PayU dashboard.' }
    }
    const amount = Number(order.total_amount)

    // Someone may already have refunded it from the PayU dashboard.
    const already = liveTotal(await getPayuRefunds(order.payment_id))
    if (already >= amount) {
      await setStatus(order.id, 'paid', { payment_status: 'refunded', order_status: 'cancelled', cancelled_at: new Date().toISOString() })
      await saveRefundStatus(order.id, 'pending')
      return {
        ok: true,
        message: 'PayU already has a refund for this order, so no new money was sent. The order is now marked cancelled and refunded.',
        order: { order_status: 'cancelled', payment_status: 'refunded', refund_status: 'pending' },
      }
    }
    if (already > 0) {
      return { ok: false, message: `A part refund of ${money(already)} already exists. Please finish this one in the PayU dashboard.` }
    }

    // Claim the order first: this blocks a second click, a second admin and any new shipment.
    const { data: claimed, error: claimError } = await createAdminClient()
      .from('orders')
      .update({ payment_status: 'refund_processing', order_status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('id', order.id)
      .eq('payment_status', 'paid')
      .in('order_status', ['pending', 'confirmed', 'cancelled'])
      .in('shipment_status', ['pending', 'failed'])
      .is('awb_number', null)
      .select('id')
    if (claimError) throw claimError
    if (!claimed?.length) return { ok: false, message: 'This order changed just now. Refresh the page and check it again.' }
    // Checked after the claim, so a book refund starting at the same moment cannot slip past.
    let bookRefunds = true
    try {
      bookRefunds = (await fetchPartRefunds(createAdminClient(), [order.id])).some((r) => r.status !== 'failed')
    } catch (error) {
      console.error('Book refunds could not be read', error)
    }
    if (bookRefunds) {
      await setStatus(order.id, 'refund_processing', { payment_status: 'paid', order_status: order.order_status, cancelled_at: order.cancelled_at })
      return { ok: false, message: 'Some books of this order are already refunded. Use "Refund a Book" for the rest.' }
    }
    // Clears the mark left by an earlier failed attempt.
    await saveRefundStatus(order.id, null)
    revalidatePath('/admin/orders')

    const unclear: RefundResult = {
      ok: false,
      message: 'PayU did not give a clear answer. The order is held as "Refund check". Press "Check Refund Status" after a few minutes before doing anything else.',
      order: { order_status: 'cancelled', payment_status: 'refund_processing', refund_status: null },
    }

    let reply: { accepted: boolean; message: string }
    try {
      const token = `R${order.id.replace(/-/g, '').slice(0, 12)}${Date.now().toString(36)}`.slice(0, 23)
      reply = await requestPayuRefund(order.payment_id, token, amount)
    } catch (error) {
      console.error('PayU refund request failed', error)
      return unclear
    }

    if (reply.accepted) {
      await setStatus(order.id, 'refund_processing', { payment_status: 'refunded' })
      await saveRefundStatus(order.id, 'pending')
      return {
        ok: true,
        message: `Refund of ${money(amount)} started. PayU says: "${reply.message}". It usually reaches the customer in 5-7 working days.`,
        order: { order_status: 'cancelled', payment_status: 'refunded', refund_status: 'pending' },
      }
    }

    // Rejected. Undo only if PayU also shows nothing on the way.
    if (/pending|token|already/i.test(reply.message)) return unclear
    if (liveTotal(await getPayuRefunds(order.payment_id)) > 0) return unclear
    await setStatus(order.id, 'refund_processing', {
      payment_status: 'paid',
      order_status: order.order_status,
      cancelled_at: order.cancelled_at,
    })
    return {
      ok: false,
      message: `PayU did not accept the refund: "${reply.message}". No money was sent and the order is unchanged.`,
      order: { order_status: order.order_status, payment_status: 'paid' },
    }
  } catch (error) {
    console.error('Cancel and refund failed', error)
    return { ok: false, message: 'Something went wrong. Refresh the page and check the order before trying again.' }
  }
}

/** Reads the refund's current state from PayU and brings the order in line with it. Admin only. */
export async function checkRefundStatus(orderId: string): Promise<RefundResult> {
  try {
    if (!(await isAdmin())) return { ok: false, message: 'Please sign in as an admin.' }
    const order = typeof orderId === 'string' ? await loadOrder(orderId) : null
    if (!order?.payment_id || !['refund_processing', 'refunded'].includes(order.payment_status)) {
      return { ok: false, message: 'There is no refund to check for this order.' }
    }
    const refunds = await getPayuRefunds(order.payment_id)
    const summary = refunds.map((r) => `${money(r.amount)} — ${r.status}`).join(', ')
    const { state, changes } = await applyRefunds({ ...order, payment_id: order.payment_id }, refunds)
    revalidatePath('/admin/orders')
    const messages: Record<RefundState, string> = {
      completed: `Refund completed. PayU says: ${summary}. The bank may take a few days to show it.`,
      pending: `Refund in progress. PayU says: ${summary}`,
      failed: `The refund failed at PayU (${summary}). The order stays cancelled; you can try the refund again.`,
      not_sent: 'PayU has no refund for this order, so no money was sent. The order stays cancelled; you can try the refund again.',
      waiting: 'PayU does not show a final answer yet. Please check again after a few minutes.',
    }
    return { ok: state === 'completed' || state === 'pending', message: messages[state], order: changes ?? undefined }
  } catch (error) {
    console.error('Refund status check failed', error)
    return { ok: false, message: 'Could not reach PayU. Please try again.' }
  }
}
