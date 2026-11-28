import { NextResponse, after } from "next/server";
import { sendOrderConfirmation, siteUrlFrom } from "@/lib/order-emails";
import { createAdminClient } from "@/lib/supabase/admin";
import { verifyPayuResponseHash } from "@/lib/payu";

export async function POST(request: Request) {
  const form = await request.formData();
  const data = Object.fromEntries([...form.entries()].map(([key, value]) => [key, String(value)]));
  const orderId = data.udf1;
  const admin = createAdminClient();
  const { data: order } = orderId
    ? await admin.from("orders").select("id,total_amount,gateway_order_id,is_preorder,expected_ship_date").eq("id", orderId).maybeSingle()
    : { data: null };
  const valid = Boolean(
    order && data.txnid && data.key === process.env.PAYU_KEY &&
    order.gateway_order_id === data.txnid &&
    Number(order.total_amount).toFixed(2) === Number(data.amount).toFixed(2) &&
    verifyPayuResponseHash(data),
  );
  const reported = data.status?.toLowerCase();
  // "pending" means the bank hasn't answered yet: calling it failed would invite a second payment.
  const status = valid && reported === "success" ? "paid" : valid && reported === "pending" ? "pending" : "failed";
  // Only a response signed by PayU may change an order; anyone can post to this address.
  if (orderId && valid && status !== "pending") {
    await admin.from("orders").update({
      payment_status: status, order_status: status === "paid" ? "confirmed" : "payment_failed",
      payment_id: data.mihpayid || null,
    }).eq("id", orderId).eq("payment_status", "pending");
    // Idempotent: the webhook can fire for the same payment, and only the first call actually sends.
    if (status === "paid") {
      const siteUrl = siteUrlFrom(request);
      after(() => sendOrderConfirmation(orderId, siteUrl));
    }
  }
  const origin = new URL(request.url).origin;
  const destination = new URL("/checkout", origin);
  destination.searchParams.set("payu", status);
  if (orderId) destination.searchParams.set("order", orderId);
  if (order) destination.searchParams.set("amount", String(order.total_amount));
  if (order?.is_preorder && order.expected_ship_date) {
    destination.searchParams.set("preorder", "1");
    destination.searchParams.set("ship", String(order.expected_ship_date));
  }
  if (!valid) destination.searchParams.set("error", "verification");
  return NextResponse.redirect(destination, 303);
}
