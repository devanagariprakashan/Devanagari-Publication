type PaymentFields = {
  order_status: string | null;
  payment_status: string | null;
  payment_method: string | null;
};

// "paid": money received. "pending": still to be collected. null: cancelled or failed, counted in neither.
// Cash on Delivery keeps payment_status "pending", so a delivered COD order counts as received.
export function paymentBucket(order: PaymentFields): "paid" | "pending" | null {
  if (order.order_status === "cancelled" || order.order_status === "payment_failed") return null;
  // "refunded" and "refund_processing": the money has gone back, or is going back.
  if (order.payment_status?.startsWith("refund")) return null;
  if (order.payment_status === "paid") return "paid";
  if (order.payment_method === "cod" && order.order_status === "delivered") return "paid";
  return order.payment_status === "failed" ? null : "pending";
}
