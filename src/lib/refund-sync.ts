import { createAdminClient } from "@/lib/supabase/admin";
import { getPayuRefunds, type PayuRefund } from "@/lib/payu";

// Brings refunded orders in line with what PayU reports. payment_status says where the money is;
// refund_status (refund-status-migration.sql) says how far the refund has got.

// How long PayU gets to record a request before "nothing found" or an old failure is believed.
const SETTLE_MS = 10 * 60 * 1000;
const MIN_INTERVAL_MS = 60 * 1000;
const MAX_PER_RUN = 40;
let lastRun = 0;

export type RefundOrder = {
  id: string;
  total_amount: number;
  payment_status: string;
  payment_id: string;
  cancelled_at: string | null;
};

/** "waiting": PayU has nothing conclusive yet, so the order is left as it is. */
export type RefundState = "completed" | "pending" | "failed" | "not_sent" | "waiting";

/** Kept separate from the payment_status changes, so refunds still work before the column exists. */
export async function saveRefundStatus(orderId: string, value: "pending" | "completed" | "failed" | null): Promise<void> {
  const { error } = await createAdminClient().from("orders").update({ refund_status: value }).eq("id", orderId);
  if (error) console.error("Saving refund_status failed (has refund-status-migration.sql been run?)", error.message);
}

function readState(order: RefundOrder, refunds: PayuRefund[]): RefundState {
  const live = refunds.filter((refund) => !refund.failed);
  const sum = (list: PayuRefund[]) => list.reduce((total, refund) => total + refund.amount, 0);
  if (sum(live.filter((refund) => /success/i.test(refund.status))) >= Number(order.total_amount) - 0.001) return "completed";
  if (sum(live) > 0) return "pending";
  const settled = Date.now() - new Date(order.cancelled_at ?? 0).getTime() > SETTLE_MS;
  if (!settled) return "waiting";
  if (refunds.length) return "failed";
  // Nothing recorded: only believed for a request whose outcome was never known.
  return order.payment_status === "refund_processing" ? "not_sent" : "waiting";
}

/** Updates one order from PayU's refund records. Returns the state and, if the order was written, its new values. */
export async function applyRefunds(order: RefundOrder, refunds: PayuRefund[]) {
  const state = readState(order, refunds);
  if (state === "waiting") return { state, changes: null };

  const failed = state === "failed" || state === "not_sent";
  const paymentStatus = failed ? "paid" : "refunded";
  const refundStatus = failed ? "failed" : state;
  // Guarded, so an order that moved on in the meantime (such as a new refund attempt) is not overwritten.
  let update = createAdminClient()
    .from("orders")
    .update({ payment_status: paymentStatus })
    .eq("id", order.id)
    .eq("payment_status", order.payment_status);
  if (order.cancelled_at) update = update.eq("cancelled_at", order.cancelled_at);
  const { data, error } = await update.select("id");
  if (error) throw error;
  if (!data?.length) return { state, changes: null };
  await saveRefundStatus(order.id, refundStatus);
  return { state, changes: { order_status: "cancelled", payment_status: paymentStatus, refund_status: refundStatus } };
}

/** Server only. Checks unfinished refunds with PayU. Throttled, and never throws. */
export async function syncRefundStatuses(): Promise<void> {
  if (Date.now() - lastRun < MIN_INTERVAL_MS) return;
  lastRun = Date.now();
  try {
    const { data, error } = await createAdminClient()
      .from("orders")
      .select("id,total_amount,payment_status,payment_id,cancelled_at")
      .in("payment_status", ["refund_processing", "refunded"])
      .or("refund_status.is.null,refund_status.eq.pending")
      .not("payment_id", "is", null)
      .order("cancelled_at", { ascending: false })
      .limit(MAX_PER_RUN);
    if (error) throw error;
    for (const order of (data ?? []) as RefundOrder[]) {
      try {
        await applyRefunds(order, await getPayuRefunds(order.payment_id));
      } catch (orderError) {
        console.error("Refund check failed for an order", order.id, orderError);
      }
    }
  } catch (error) {
    console.error("Refund status sync failed", error);
  }
}
