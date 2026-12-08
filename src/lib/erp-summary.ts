// Totals sent to the ERP: orders and money per day, copies per book per day.
// Deliberately carries no customer name, phone, email, address or order number.
// Pure (no database), so it can be checked on its own.

export type ErpOrder = {
  created_at: string;
  total_amount: number | string;
  order_status: string | null;
  payment_status: string | null;
  payment_method: string | null;
  order_items: { id: string; book_id: string | null; product_name: string; quantity: number; unit_price: number | string }[] | null;
};

export type ErpRefund = {
  amount: number | string;
  status: string;
  items: { order_item_id: string; quantity: number }[] | null;
};

export type ErpBook = { id: string; title: string; isbn: string | null };

const paise = (value: number) => Math.round(value * 100) / 100;

/** The calendar day in India, as yyyy-mm-dd. */
export const indiaDay = (timestamp: string) =>
  new Date(timestamp).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** A real sale: paid online, or Cash on Delivery. Unfinished checkouts, cancelled and fully refunded orders are not. */
export function isSale(order: Pick<ErpOrder, "order_status" | "payment_status" | "payment_method">) {
  if (order.order_status === "cancelled" || order.order_status === "payment_failed") return false;
  if (order.payment_status === "failed" || order.payment_status?.startsWith("refund")) return false;
  return order.payment_status === "paid" || order.payment_method === "cod";
}

export function summarize(
  orders: (ErpOrder & { refunds: ErpRefund[] })[],
  books: ErpBook[],
) {
  const bookById = new Map(books.map((b) => [b.id, b]));
  const days = new Map<string, { date: string; orders: number; sales: number; online: number; codReceived: number; codPending: number }>();
  const lines = new Map<string, { date: string; title: string; isbn: string; quantity: number; amount: number }>();

  for (const order of orders) {
    if (!isSale(order)) continue;
    const date = indiaDay(order.created_at);
    let day = days.get(date);
    if (!day) days.set(date, (day = { date, orders: 0, sales: 0, online: 0, codReceived: 0, codPending: 0 }));

    // Part refunds (money already gone back, or going back) come off the order.
    const live = order.refunds.filter((r) => r.status !== "failed");
    const value = Math.max(0, Number(order.total_amount) - live.reduce((s, r) => s + Number(r.amount), 0));
    day.orders += 1;
    day.sales += value;
    if (order.payment_method !== "cod") day.online += value;
    else if (order.order_status === "delivered" || order.payment_status === "paid") day.codReceived += value;
    else day.codPending += value;

    for (const item of order.order_items ?? []) {
      const refunded = live
        .flatMap((r) => r.items ?? [])
        .filter((line) => line.order_item_id === item.id)
        .reduce((s, line) => s + line.quantity, 0);
      const quantity = item.quantity - refunded;
      if (quantity <= 0) continue;
      const book = item.book_id ? bookById.get(item.book_id) : undefined;
      const title = book?.title ?? item.product_name;
      const key = `${date}|${item.book_id ?? title}`;
      let line = lines.get(key);
      if (!line) lines.set(key, (line = { date, title, isbn: book?.isbn ?? "", quantity: 0, amount: 0 }));
      line.quantity += quantity;
      line.amount += quantity * Number(item.unit_price);
    }
  }

  return {
    days: [...days.values()]
      .map((d) => ({ ...d, sales: paise(d.sales), online: paise(d.online), codReceived: paise(d.codReceived), codPending: paise(d.codPending) }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    books: [...lines.values()]
      .map((l) => ({ ...l, amount: paise(l.amount) }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title)),
  };
}
