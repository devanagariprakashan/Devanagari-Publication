'use server'
import { headers } from 'next/headers'
import { after } from 'next/server'
import { sendOrderConfirmation } from '@/lib/order-emails'
import { checkWithPayu, unpaidOrdersQuery, type PaymentCheck, type UnpaidOrder } from '@/lib/payu-reconcile'
import { verifyPayuTransactions, type PayuTransaction } from '@/lib/payu'
import { isAdmin } from '@/lib/require-admin'
import { createAdminClient } from '@/lib/supabase/admin'

// Small enough to finish well within a server function's time limit.
const BATCH_SIZE = 60

// PayU's wording turned into one short, plain line for the orders list.
function likelyReason(payment: PayuTransaction | undefined): string {
  const status = payment?.status?.toLowerCase()
  if (status === 'success') return 'PayU shows success. Press "Verify Payments".'
  if (status === 'pending') return 'Waiting for the bank to confirm'
  if (status !== 'failure') return 'Payment never reached PayU'

  const detail = `${payment?.unmappedstatus ?? ''} ${payment?.error_Message ?? ''}`.toLowerCase()
  if (detail.includes('back button')) return 'Customer pressed back on the payment page'
  if (detail.includes('cancel')) return 'Customer cancelled the payment'
  if (detail.includes('debit failed')) return 'Money was not debited from the account'
  if (detail.includes('not enabled') || detail.includes('restriction')) return 'Card or account not allowed for online payment'
  if (detail.includes('bank') || detail.includes('authoriz')) return 'Bank declined or failed the payment'
  if (detail.includes('bounced')) return 'Left the payment page without paying'
  if (detail.includes('dropped')) return 'Customer left the payment midway'
  return 'Payment was not completed'
}

/** The probable reason an online order is unpaid, read live from PayU. Admin only. */
export async function getPaymentReason(orderId: string): Promise<string | null> {
  try {
    if (!(await isAdmin()) || typeof orderId !== 'string') return null
    const { data: order, error } = await createAdminClient()
      .from('orders')
      .select('gateway_order_id')
      .eq('id', orderId)
      .eq('payment_method', 'online')
      .in('payment_status', ['pending', 'failed'])
      .maybeSingle()
    if (error) throw error
    if (!order?.gateway_order_id) return null
    const payments = await verifyPayuTransactions([order.gateway_order_id])
    return likelyReason(payments[order.gateway_order_id])
  } catch (error) {
    console.error('Reading the payment reason failed', error)
    return null
  }
}

export type VerifyBatchResult = { error: string } | (PaymentCheck & { total: number; nextCursor: string | null })

/**
 * Checks the next batch of unpaid online orders with PayU, oldest first. Call it again with
 * `nextCursor` until that is null. Admin only.
 */
export async function verifyPaymentsBatch(cursor: string | null): Promise<VerifyBatchResult> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    if (cursor !== null && (typeof cursor !== 'string' || Number.isNaN(Date.parse(cursor)))) {
      return { error: 'Invalid request.' }
    }

    let query = unpaidOrdersQuery().order('created_at').limit(BATCH_SIZE)
    if (cursor) query = query.gt('created_at', cursor)
    const { data, error } = await query
    if (error) throw error
    const orders = (data ?? []) as UnpaidOrder[]

    // How many are left including this batch, for the progress display.
    let counter = unpaidOrdersQuery({ count: 'exact', head: true })
    if (cursor) counter = counter.gt('created_at', cursor)
    const { count } = await counter

    const result = await checkWithPayu(orders)

    if (result.paid.length) {
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') || `https://${(await headers()).get('host')}`
      after(async () => {
        for (const order of result.paid) await sendOrderConfirmation(order.id, siteUrl)
      })
    }

    return {
      ...result,
      total: count ?? orders.length,
      nextCursor: orders.length === BATCH_SIZE ? orders[orders.length - 1].created_at : null,
    }
  } catch (error) {
    console.error('Payment verification failed', error)
    return { error: 'Could not check with PayU right now. Please try again.' }
  }
}

/** Asks PayU about one unpaid order, and marks it paid if the money was captured. Admin only. */
export async function verifyOrderPayment(orderId: string): Promise<{ error: string } | { paid: boolean; message: string }> {
  try {
    if (!(await isAdmin())) return { error: 'Please sign in as an admin.' }
    if (typeof orderId !== 'string' || !orderId) return { error: 'Order not found.' }
    const { data, error } = await unpaidOrdersQuery().eq('id', orderId)
    if (error) throw error
    const orders = (data ?? []) as UnpaidOrder[]
    if (!orders.length) return { paid: false, message: 'Nothing to check: the order is too new, already paid or closed.' }

    const result = await checkWithPayu(orders)
    if (result.paid.length) {
      const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '') || `https://${(await headers()).get('host')}`
      after(async () => {
        await sendOrderConfirmation(orderId, siteUrl)
      })
      return { paid: true, message: 'Payment received.' }
    }
    if (result.review.length) return { paid: false, message: 'PayU shows a payment that does not match this order. Check it in the PayU dashboard.' }
    if (result.inProgress) return { paid: false, message: 'The bank is still processing it. Check again later.' }
    return { paid: false, message: 'PayU has not received a payment for this order.' }
  } catch (error) {
    console.error('Checking one payment failed', error)
    return { error: 'Could not check with PayU right now. Please try again.' }
  }
}
