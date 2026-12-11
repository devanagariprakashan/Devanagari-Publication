import { headers } from "next/headers";
import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { reconcilePayments } from "@/lib/payu-reconcile";
import { syncRefundStatuses } from "@/lib/refund-sync";
import { syncOrderStatusesFromIthink } from "@/lib/ithink-sync";
import { fetchParcels, fetchPartRefunds, withParcels } from "@/lib/parcels";
import { syncPartRefunds } from "@/lib/part-refund-sync";
import { OrdersManager } from "@/components/admin/OrdersManager";
import type { Order } from "@/components/admin/OrdersManager";

// Server actions fired from this page (creating shipments) run under this limit too.
export const maxDuration = 60;

// Supabase returns at most this many rows per request.
const BATCH_SIZE = 1000;

// Only what the orders screen shows. A row from the database also carries big fields (iThink's raw
// shipment response and the like); sending those to the browser made the page payload huge and long
// responses were cut off with "network error".
const ORDER_FIELDS = [
  "id", "order_number", "customer_name", "customer_email", "customer_phone", "total_amount", "order_status",
  "payment_status", "payment_gateway", "payment_method", "gateway_order_id", "payment_id", "refund_status",
  "shipping_address", "landmark", "city", "state", "pincode", "shipment_status", "shipment_id", "awb_number",
  "shipment_error", "shipping_method", "subtotal_amount", "discount_amount", "coupon_code", "shipping_charge",
  "cod_fee", "is_preorder", "expected_ship_date", "created_at", "confirmed_at", "shipped_at", "delivered_at",
] as const;
const ITEM_FIELDS = ["id", "book_id", "product_name", "product_sku", "quantity", "unit_price", "books"] as const;

function pick(row: Record<string, unknown>, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of fields) if (key in row) out[key] = row[key];
  return out;
}

function slimOrder(order: Order): Order {
  const row = order as unknown as Record<string, unknown>;
  const items = ((row.order_items as Record<string, unknown>[] | null) ?? []).map((item) => pick(item, ITEM_FIELDS));
  return { ...pick(row, ORDER_FIELDS), order_items: items } as unknown as Order;
}

async function fetchAllOrders(): Promise<Order[]> {
  const supabase = await createClient();
  // Keyed by id: an order placed between two batches shifts the rows and would repeat one.
  const orders = new Map<string, Order>();
  for (let from = 0; ; from += BATCH_SIZE) {
    const { data, error } = await supabase
      .from("orders")
      .select("*, order_items(*, books(image_url))")
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, from + BATCH_SIZE - 1);
    if (error) {
      console.error("Loading orders failed", error);
      break;
    }
    for (const order of (data ?? []) as Order[]) orders.set(order.id, slimOrder(order));
    if ((data?.length ?? 0) < BATCH_SIZE) break;
  }
  const parcels = await fetchParcels(supabase).catch((error) => {
    console.error(error);
    return [];
  });
  // Shown only; the server reads refunds again before shipping or refunding.
  const refunds = await fetchPartRefunds(supabase).catch((error) => {
    console.error(error);
    return [];
  });
  return withParcels([...orders.values()], parcels, refunds);
}

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { q = "" } = await searchParams;
  // Refresh statuses from iThink after the page is sent (throttled), so a slow courier API never holds up the admin.
  // Changes show on the next load.
  after(() => syncOrderStatusesFromIthink().catch((error) => console.error("iThink status sync failed", error)));
  // Also re-checks unpaid orders with PayU, for payments that never got reported back.
  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/+$/, "") || `https://${(await headers()).get("host")}`;
  after(() => reconcilePayments(siteUrl));
  after(() => syncRefundStatuses());
  after(() => syncPartRefunds());
  const orders = await fetchAllOrders();

  return (
    <div className="w-full">
      <OrdersManager orders={orders} initialQuery={q} />
    </div>
  );
}
