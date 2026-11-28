import { createAdminClient } from "@/lib/supabase/admin";
import { sendOrderConfirmation } from "@/lib/order-emails";
import { verifyPayuTransactions } from "@/lib/payu";

// Safety net for payments whose PayU redirect/webhook never reached us (common with UPI apps):
// asks PayU about unpaid orders, marks the captured ones paid, and sends any confirmation still owed.

const MIN_INTERVAL_MS = 60 * 1000;
const LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
const RECENT_MS = 60 * 60 * 1000;
const MAX_CHECKS = 100;
const MAX_EMAILS = 10;
let lastRun = 0;

export type UnpaidOrder = {
  id: string;
  order_number: string;
  gateway_order_id: string;
  total_amount: number;
  created_at: string;
};

export type PaymentCheck = {
  checked: number;
  paid: { id: string; orderNumber: string }[];
  notPaid: number;
  inProgress: number;
  notFound: number;
  /** PayU reports a success that doesn't match the order, so a person has to look at it. */
  review: string[];
};

/** Online orders still unpaid. An order an admin has cancelled or moved on is left alone. */
export function unpaidOrdersQuery(options?: { count: "exact"; head?: boolean }) {
  return (
    createAdminClient()
      .from("orders")
      .select("id,order_number,gateway_order_id,total_amount,created_at", options)
      .eq("payment_method", "online")
      // Never "not paid": refunded orders must not be marked paid again.
      .in("payment_status", ["pending", "failed"])
      .in("order_status", ["pending", "payment_failed"])
      .not("gateway_order_id", "is", null)
      // Very new orders are skipped: the customer is probably still paying.
      .lte("created_at", new Date(Date.now() - 2 * 60 * 1000).toISOString())
  );
}

/** Server only. Checks these orders with PayU and marks the captured ones paid. */
export async function checkWithPayu(orders: UnpaidOrder[]): Promise<PaymentCheck> {
  const admin = createAdminClient();
  const result: PaymentCheck = { checked: orders.length, paid: [], notPaid: 0, inProgress: 0, notFound: 0, review: [] };

  for (let i = 0; i < orders.length; i += 20) {
    const group = orders.slice(i, i + 20);
    const payments = await verifyPayuTransactions(group.map((o) => o.gateway_order_id));
    for (const order of group) {
      const payment = payments[order.gateway_order_id];
      const status = payment?.status?.toLowerCase();
      if (status === "pending") result.inProgress += 1;
      else if (status === "failure") result.notPaid += 1;
      else if (status !== "success") result.notFound += 1;
      else if (
        payment?.unmappedstatus !== "captured" ||
        Number(payment.amt ?? payment.transaction_amount).toFixed(2) !== Number(order.total_amount).toFixed(2)
      ) {
        result.review.push(order.order_number);
      } else {
        const { data: changed, error } = await admin
          .from("orders")
          .update({ payment_status: "paid", order_status: "confirmed", payment_id: payment.mihpayid || null })
          .eq("id", order.id)
          .in("payment_status", ["pending", "failed"])
          .in("order_status", ["pending", "payment_failed"])
          .select("id");
        if (error) throw error;
        if (changed?.length) result.paid.push({ id: order.id, orderNumber: order.order_number });
      }
    }
  }
  return result;
}

/** Server only. Never throws, so it is safe to run after a response has been sent. */
export async function reconcilePayments(siteUrl: string): Promise<void> {
  if (Date.now() - lastRun < MIN_INTERVAL_MS) return;
  lastRun = Date.now();
  try {
    const since = new Date(Date.now() - LOOKBACK_MS).toISOString();
    const { data, error } = await unpaidOrdersQuery().gte("created_at", since).order("created_at", { ascending: false }).limit(1000);
    if (error) throw error;
    const unpaid = (data ?? []) as UnpaidOrder[];

    // The last hour first, then a random mix of older ones so every order gets its turn.
    const isRecent = (createdAt: string) => Date.now() - new Date(createdAt).getTime() < RECENT_MS;
    const recent = unpaid.filter((o) => isRecent(o.created_at));
    const older = unpaid.filter((o) => !isRecent(o.created_at)).sort(() => Math.random() - 0.5);
    await checkWithPayu([...recent, ...older].slice(0, MAX_CHECKS));

    const { data: owed, error: owedError } = await createAdminClient()
      .from("orders")
      .select("id")
      .eq("payment_status", "paid")
      .is("confirmation_email_sent_at", null)
      .neq("order_status", "cancelled")
      .gte("created_at", since)
      .order("created_at")
      .limit(MAX_EMAILS);
    if (owedError) throw owedError;
    // Sends once per order and keeps it owed if the email cannot go out.
    for (const order of owed ?? []) await sendOrderConfirmation(order.id, siteUrl);
  } catch (error) {
    console.error("Payment reconciliation failed", error);
  }
}
