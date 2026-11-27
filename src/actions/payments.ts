'use server'
import { headers } from 'next/headers'
import { after } from 'next/server'
import { sendOrderConfirmation } from '@/lib/order-emails'
import { checkWithPayu, unpaidOrdersQuery, type PaymentCheck, type UnpaidOrder } from '@/lib/payu-reconcile'
import { createAdminClient } from '@/lib/supabase/admin'
import { createClient } from '@/lib/supabase/server'

// Small enough to finish well within a server function's time limit.
const BATCH_SIZE = 60

async function isAdmin(): Promise<boolean> {
  const supabase = await createClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) return false
  const { data: profile } = await createAdminClient().from('profiles').select('role').eq('id', data.user.id).maybeSingle()
  return profile?.role === 'admin'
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
