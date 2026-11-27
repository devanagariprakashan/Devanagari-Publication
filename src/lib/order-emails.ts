import { createAdminClient } from '@/lib/supabase/admin'
import { hasEmailCredits, sendEmail } from '@/lib/brevo'
import { adminNewOrderEmail, orderConfirmationEmail, type AdminOrderEmailData, type OrderEmailData } from '@/lib/emails'
import { parseNotifyEmails } from '@/lib/order-notify'

/** Public site address for links inside emails: NEXT_PUBLIC_SITE_URL if set, otherwise the address the request came in on. */
export function siteUrlFrom(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, '')
  return configured || new URL(request.url).origin
}

/**
 * Sends the order confirmation once per order. The flag is claimed atomically first, so the PayU callback and
 * webhook (which both fire for one payment) can't double-send. A failed send releases the claim.
 */
export async function sendOrderConfirmation(orderId: string, siteUrl: string): Promise<void> {
  const admin = createAdminClient()
  try {
    // Out of email credits: leave the order unclaimed so the confirmation can go out later.
    if (!(await hasEmailCredits())) {
      console.error('Order confirmation email postponed: no Brevo credits left')
      return
    }
    const { data: claimed } = await admin
      .from('orders')
      .update({ confirmation_email_sent_at: new Date().toISOString() })
      .eq('id', orderId)
      .is('confirmation_email_sent_at', null)
      .select(
        'order_number, customer_name, customer_email, customer_phone, total_amount, subtotal_amount, discount_amount, shipping_charge, cod_fee, coupon_code, payment_method, payment_status, shipping_method, shipping_address, landmark, city, state, pincode, created_at, is_preorder, expected_ship_date',
      )
      .maybeSingle()
    if (!claimed) return

    const { data: items } = await admin
      .from('order_items')
      .select('product_name, quantity, unit_price')
      .eq('order_id', orderId)

    // Owner alert goes out once per order (same claim as the customer email); a failure here never blocks the customer email.
    await notifyAdminOfOrder({ ...(claimed as Omit<AdminOrderEmailData, 'items'>), items: items ?? [] }, siteUrl)

    if (!claimed.customer_email) return
    const { customer_email, customer_phone, ...order } = claimed
    void customer_phone
    const mail = orderConfirmationEmail({ ...(order as Omit<OrderEmailData, 'items'>), items: items ?? [] }, siteUrl)
    const result = await sendEmail({ to: customer_email, ...mail })
    if (!result.ok) {
      console.error('Order confirmation email failed', result.error)
      await admin.from('orders').update({ confirmation_email_sent_at: null }).eq('id', orderId)
    }
  } catch (error) {
    console.error('Order confirmation email failed', error)
    await admin.from('orders').update({ confirmation_email_sent_at: null }).eq('id', orderId)
  }
}

/** Emails the shop owner about a new order. Recipients come from Admin > Settings (admin_settings table). Never throws. */
async function notifyAdminOfOrder(order: AdminOrderEmailData, siteUrl: string): Promise<void> {
  try {
    const { data } = await createAdminClient().from('admin_settings').select('order_notify_email').eq('id', 1).maybeSingle()
    // A bad stored value yields no recipients rather than an error, so a typo can never block the customer's email.
    const recipients = parseNotifyEmails(data?.order_notify_email ?? '').emails
    if (!recipients.length) return
    const result = await sendEmail({ to: recipients, ...adminNewOrderEmail(order, siteUrl) })
    if (!result.ok) console.error('Admin new-order email failed', result.error)
  } catch (error) {
    console.error('Admin new-order email failed', error)
  }
}
