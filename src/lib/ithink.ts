import { createAdminClient } from "@/lib/supabase/admin";
import { fetchParcels, fetchPartRefunds, parcelCodAmount, remainingQuantities, resolveSelection, selectionValue, withParcels } from "@/lib/parcels";

type Order = {
  id: string; order_number: string; customer_name: string | null; customer_email: string | null;
  customer_phone: string | null; total_amount: number; payment_method: string | null;
  shipping_address: string | null; landmark: string | null; city: string | null;
  state: string | null; pincode: string | null; shipment_status: string | null; is_preorder: boolean | null;
  shipping_charge: number | null; order_status: string; awb_number: string | null;
  shipment_response: unknown;
};
type OrderItem = { id: string; product_name: string; product_sku: string | null; quantity: number; unit_price: number };

function getConfig() {
  const accessToken = process.env.ITHINK_ACCESS_TOKEN?.trim();
  const secretKey = process.env.ITHINK_SECRET_KEY?.trim();
  const pickupAddressId = process.env.ITHINK_PICKUP_ADDRESS_ID?.trim();
  if (!accessToken || !secretKey || !pickupAddressId) return null;
  return { accessToken, secretKey, pickupAddressId, apiUrl: process.env.ITHINK_API_URL?.trim() || "https://my.ithinklogistics.com/api_v3/order/add.json" };
}

// The warehouse's pincode rarely changes — cache it in-memory per server instance instead of hitting iThink on every rate check.
let cachedPickupPincode: { value: string; fetchedAt: number } | null = null;
const PICKUP_PINCODE_TTL_MS = 30 * 60 * 1000;

async function getPickupPincode(): Promise<string> {
  if (cachedPickupPincode && Date.now() - cachedPickupPincode.fetchedAt < PICKUP_PINCODE_TTL_MS) {
    return cachedPickupPincode.value;
  }
  const config = getConfig();
  if (!config) throw new Error("iThink Logistics API credentials are not configured on the server.");

  const response = await fetch("https://my.ithinklogistics.com/api_v3/warehouse/get.json", {
    method: "POST",
    headers: { "content-type": "application/json", "cache-control": "no-cache" },
    body: JSON.stringify({ data: { warehouse_id: config.pickupAddressId, access_token: config.accessToken, secret_key: config.secretKey } }),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let result: unknown; try { result = JSON.parse(raw); } catch { result = { raw }; }
  if (!response.ok) throw new Error(`iThink returned HTTP ${response.status} while looking up the pickup warehouse.`);
  const resultRecord = (result && typeof result === "object" ? result as Record<string, unknown> : {});
  if (resultRecord.status === "error") {
    throw new Error(typeof resultRecord.html_message === "string" ? resultRecord.html_message : "Could not look up the pickup warehouse.");
  }
  const rows = Array.isArray(resultRecord.data) ? resultRecord.data as Record<string, unknown>[] : [];
  const warehouse = rows.find((row) => String(row.id) === config.pickupAddressId) ?? rows[0];
  const pincode = warehouse && typeof warehouse.pincode === "string" ? warehouse.pincode : null;
  if (!pincode) throw new Error("iThink did not return a pincode for the configured pickup warehouse.");

  cachedPickupPincode = { value: pincode, fetchedAt: Date.now() };
  return pincode;
}

function formatDate(date = new Date()) {
  return `${String(date.getDate()).padStart(2, "0")}-${String(date.getMonth() + 1).padStart(2, "0")}-${date.getFullYear()}`;
}

// iThink drops non-ASCII characters (e.g. Devanagari titles) and then rejects the product as "Name is Required".
function asciiSafeName(name: string, fallback: string): string {
  const stripped = name.replace(/[^\x20-\x7E]/g, "").trim();
  return stripped || fallback;
}

function extractWaybill(value: unknown): string | null {
  if (Array.isArray(value)) {
    for (const child of value) { const found = extractWaybill(child); if (found) return found; }
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  for (const key of ["waybill", "awb_number"]) if (typeof record[key] === "string" && record[key]) return record[key] as string;
  if (typeof record.awb_numbers === "string" && record.awb_numbers) return record.awb_numbers.split(",")[0].trim();
  for (const child of Object.values(record)) { const found = extractWaybill(child); if (found) return found; }
  return null;
}

export interface ShipmentOverrides {
  length?: string;
  width?: string;
  height?: string;
  weight?: string;
  courier?: string;
  serviceType?: string;
  /** Order item id -> copies to put in this parcel. Left out: everything not yet shipped. */
  items?: unknown;
}

export async function createIthinkShipment(orderId: string, overrides: ShipmentOverrides = {}) {
  const config = getConfig();
  if (!config) return { status: "not_configured" as const };
  const admin = createAdminClient();
  const columns = "id,order_number,customer_name,customer_email,customer_phone,total_amount,payment_method,shipping_address,landmark,city,state,pincode,shipment_status,shipping_charge,is_preorder,order_status,awb_number,shipment_response";
  const { data: current, error: orderError } = await admin.from("orders")
    .select(columns).eq("id", orderId).maybeSingle<Order>();
  if (orderError) throw orderError;
  if (!current) throw new Error("Order not found for iThink shipment");
  if (current.shipment_status === "created") return { status: "already_created" as const };
  if (current.order_status === "cancelled") return { status: "cancelled" as const };
  // Pre-orders stay unshipped until an admin presses "Release for shipping" (which clears is_preorder).
  if (current.is_preorder) return { status: "preorder_hold" as const };
  // Manual retries (e.g. an admin re-submitting with corrected dimensions) can restart from "failed", not just "pending".
  // The shipment uses the row returned by this claim: customers can't edit the address once it is "processing",
  // so this is the final address.
  const { data: order, error: claimError } = await admin.from("orders")
    .update({ shipment_status: "processing", shipment_error: null }).eq("id", orderId).in("shipment_status", ["pending", "failed", "partial"])
    .neq("order_status", "cancelled")
    .select(columns).maybeSingle<Order>();
  if (claimError) throw claimError;
  if (!order) return { status: "already_processing" as const };
  // A failed attempt must not forget parcels that already went out.
  const fallbackStatus = current.shipment_status === "partial" ? "partial" : "failed";
  let waybill: string | null = null;
  try {
    const { data: items, error: itemsError } = await admin.from("order_items")
      .select("id,product_name,product_sku,quantity,unit_price").eq("order_id", orderId);
    if (itemsError) throw itemsError;
    const allItems = (items || []) as OrderItem[];
    if (!allItems.length) throw new Error("Order has no items for iThink shipment");

    const [withSent] = withParcels([{ id: orderId, awb_number: order.awb_number, order_items: allItems }], await fetchParcels(admin, [orderId]), await fetchPartRefunds(admin, [orderId]));
    const selection = resolveSelection(withSent, overrides.items);
    const left = remainingQuantities(withSent);
    const complete = allItems.every((item) => (selection[item.id] ?? 0) === left[item.id]);
    const seq = Math.max(0, ...withSent.shipments.map((parcel) => parcel.seq)) + 1;
    const orderItems = allItems.filter((item) => selection[item.id]).map((item) => ({ ...item, quantity: selection[item.id] }));
    // Shipping was charged once per order, so it is declared on the first parcel only.
    const shippingCharge = seq === 1 ? Number(order.shipping_charge ?? 0) : 0;
    const codAmount = order.payment_method === "cod" ? parcelCodAmount(withSent, Number(order.total_amount), selection) : 0;
    // iThink needs a different order number for every parcel; a whole order keeps its own.
    // After a shipment was cancelled in iThink (see actions/ithink-cancelled.ts) the old number may still be
    // taken there, so the new booking gets a short unique ending.
    const rebooking = Boolean((order.shipment_response as { cancelled_in_ithink?: unknown } | null)?.cancelled_in_ithink);
    const reference = (seq === 1 && complete ? order.order_number : `${order.order_number}-${seq}`)
      + (rebooking ? `-R${Date.now().toString(36).slice(-4).toUpperCase()}` : "");

    // iThink validates total_amount as merchandise value only (products + shipping) — it must exclude the COD handling fee,
    // which is instead collected via cod_amount below. Sending the order's grand total here triggers "Invalid order total Amount".
    const merchandiseTotal = selectionValue(allItems, selection) + shippingCharge;

    const shipment = {
      waybill: "", order: reference, sub_order: "", order_date: formatDate(), total_amount: merchandiseTotal.toFixed(2),
      name: order.customer_name || "Customer", company_name: "", add: order.shipping_address || "", add2: order.landmark || "", add3: "",
      pin: order.pincode || "", city: order.city || "", state: order.state || "", country: "India", phone: order.customer_phone || "", alt_phone: "",
      email: order.customer_email || "", products: orderItems.map((item, idx) => ({ product_name: asciiSafeName(item.product_name, `Book (SKU: ${item.product_sku || `item-${idx + 1}`})`), product_sku: item.product_sku || item.product_name.slice(0, 40), product_quantity: String(item.quantity), product_price: Number(item.unit_price).toFixed(2), product_tax_rate: "", product_hsn_code: "", product_discount: "0" })),
      shipment_length: overrides.length || "10", shipment_width: overrides.width || "10", shipment_height: overrides.height || "10", weight: overrides.weight || "0.5", shipping_charges: shippingCharge.toFixed(2), giftwrap_charges: "0", transaction_charges: "0", total_discount: "0", first_attemp_discount: "0",
      cod_amount: order.payment_method === "cod" ? codAmount.toFixed(2) : "0", payment_mode: order.payment_method === "cod" ? "COD" : "Prepaid", reseller_name: "", eway_bill_number: "", gst_number: "", return_address_id: config.pickupAddressId,
      is_billing_same_as_shipping: "yes",
    };
    // s_type ("surface" | "air") is iThink's own top-level field for the courier's service tier — not per-shipment.
    // Defaults to "surface" (cheaper, standard) unless the admin picked a specific rate quote with a different service type.
    // logistics forces a specific courier (e.g. "delhivery"); omitted, iThink auto-picks per the account's Courier Priority settings.
    const requestData: Record<string, unknown> = { shipments: [shipment], pickup_address_id: config.pickupAddressId, access_token: config.accessToken, secret_key: config.secretKey, s_type: (overrides.serviceType || "surface").toLowerCase() };
    if (overrides.courier) requestData.logistics = overrides.courier;
    const response = await fetch(config.apiUrl, { method: "POST", headers: { "content-type": "application/json", "cache-control": "no-cache" }, body: JSON.stringify({ data: requestData }), signal: AbortSignal.timeout(15000) });
    const raw = await response.text();
    let result: unknown; try { result = JSON.parse(raw); } catch { result = { raw }; }
    if (!response.ok) throw new Error(`iThink returned HTTP ${response.status}`);
    const resultRecord = (result && typeof result === "object" ? result as Record<string, unknown> : {});
    if (resultRecord.status === "error") {
      throw new Error(typeof resultRecord.html_message === "string" ? resultRecord.html_message : "iThink rejected the shipment");
    }
    // The batch call itself can report overall "success" while an individual shipment inside `data` still failed validation.
    const dataRecord = (resultRecord.data && typeof resultRecord.data === "object" ? resultRecord.data as Record<string, unknown> : {});
    const firstShipmentResult = Object.values(dataRecord)[0];
    if (firstShipmentResult && typeof firstShipmentResult === "object" && (firstShipmentResult as Record<string, unknown>).status === "error") {
      const remark = (firstShipmentResult as Record<string, unknown>).remark;
      throw new Error(typeof remark === "string" ? remark : "iThink rejected this shipment");
    }
    waybill = extractWaybill(result);
    if (!waybill) throw new Error(`iThink accepted the request but returned no waybill number. Raw response: ${JSON.stringify(result).slice(0, 500)}`);
    const { error: parcelError } = await admin.from("shipments").insert({
      id: crypto.randomUUID(), order_id: orderId, seq, awb_number: waybill, courier: overrides.courier || null, cod_amount: codAmount, response: result,
      items: orderItems.map((item) => ({ order_item_id: item.id, name: item.product_name, quantity: item.quantity })),
    });
    if (parcelError) throw new Error(parcelError.message);
    // orders.awb_number keeps the first parcel's AWB, which the rest of the site uses to mean "dispatch has begun".
    const { error: updateError } = await admin.from("orders").update({ shipment_status: complete ? "created" : "partial", shipment_id: order.order_number, awb_number: order.awb_number ?? waybill, shipment_response: result, shipment_error: null }).eq("id", orderId);
    if (updateError) throw new Error(updateError.message);
    return { status: "created" as const, waybill, complete };
  } catch (error) {
    const reason = error instanceof Error ? error.message : "iThink shipment creation failed";
    // The courier may already have booked the parcel: say so, or a retry would book it twice.
    const message = waybill ? `Courier booked AWB ${waybill} but it could not be saved. Cancel it in iThink before retrying. (${reason})` : reason;
    await admin.from("orders").update({ shipment_status: fallbackStatus, shipment_error: message }).eq("id", orderId);
    console.error("iThink shipment creation failed", { orderId, message });
    return { status: "failed" as const, error: message };
  }
}

export interface ShipmentScan {
  status: string;
  location: string;
  dateTime: string;
  remark?: string;
}

export interface ShipmentTracking {
  awb: string;
  courier: string | null;
  currentStatus: string;
  expectedDeliveryDate: string | null;
  lastLocation: string | null;
  lastUpdate: string | null;
  history: ShipmentScan[];
}

export async function trackIthinkShipment(awb: string): Promise<ShipmentTracking> {
  const accessToken = process.env.ITHINK_ACCESS_TOKEN?.trim();
  const secretKey = process.env.ITHINK_SECRET_KEY?.trim();
  if (!accessToken || !secretKey) throw new Error("iThink Logistics API credentials are not configured on the server.");

  const response = await fetch("https://api.ithinklogistics.com/api_v3/order/track.json", {
    method: "POST",
    headers: { "content-type": "application/json", "cache-control": "no-cache" },
    body: JSON.stringify({ data: { awb_number_list: awb, access_token: accessToken, secret_key: secretKey } }),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let result: unknown; try { result = JSON.parse(raw); } catch { result = { raw }; }
  if (!response.ok) throw new Error(`iThink returned HTTP ${response.status}`);

  const dataRecord = (result && typeof result === "object" ? (result as Record<string, unknown>).data : null) as Record<string, unknown> | null;
  const entry = dataRecord?.[awb] as Record<string, unknown> | undefined;
  if (!entry) throw new Error("No tracking data found for this AWB yet — it may take a little while after pickup.");
  if (entry.message && entry.message !== "success") throw new Error(typeof entry.message === "string" ? entry.message : "iThink could not find this shipment.");

  const lastScan = (entry.last_scan_details ?? {}) as Record<string, unknown>;
  const scans = Array.isArray(entry.scan_details) ? entry.scan_details as Record<string, unknown>[] : [];

  return {
    awb,
    courier: typeof entry.logistic === "string" ? entry.logistic : null,
    currentStatus: typeof entry.current_status === "string" ? entry.current_status : "Unknown",
    // iThink sends "0000-00-00" until the courier has picked the parcel up and set a date — treat that as "no date yet".
    expectedDeliveryDate:
      typeof entry.expected_delivery_date === "string" && /[1-9]/.test(entry.expected_delivery_date) ? entry.expected_delivery_date : null,
    lastLocation:
      typeof lastScan.scan_location === "string" && lastScan.scan_location.trim() && lastScan.scan_location.trim().toUpperCase() !== "NA"
        ? lastScan.scan_location
        : null,
    lastUpdate: typeof lastScan.status_date_time === "string" ? lastScan.status_date_time : null,
    // scan_details rows use status_* keys (unlike last_scan_details, which uses scan_location / status_date_time).
    history: scans.map((scan) => {
      const str = (value: unknown) => (typeof value === "string" ? value.trim() : "");
      const code = str(scan.status_code);
      const location = str(scan.status_location) || str(scan.scan_location);
      return {
        status: str(scan.status) || (code === "new" ? "Order booked" : code),
        location: location.toUpperCase() === "NA" ? "" : location,
        dateTime: str(scan.status_date_time) || str(scan.scan_date_time),
        remark: str(scan.status_remark) || str(scan.remark) || undefined,
      };
    }).reverse(),
  };
}

/**
 * Live iThink status (current_status) of each AWB, a few batches at a time.
 * A batch iThink does not answer is left out, so a missing AWB means "unknown", never "cancelled".
 */
export async function fetchIthinkStatuses(awbs: string[]): Promise<Record<string, { status: string; courier: string | null }>> {
  const accessToken = process.env.ITHINK_ACCESS_TOKEN?.trim();
  const secretKey = process.env.ITHINK_SECRET_KEY?.trim();
  if (!accessToken || !secretKey) throw new Error("iThink Logistics API credentials are not configured on the server.");
  const batches: string[][] = [];
  for (let i = 0; i < awbs.length; i += 10) batches.push(awbs.slice(i, i + 10));
  const statuses: Record<string, { status: string; courier: string | null }> = {};
  for (let i = 0; i < batches.length; i += 5) {
    await Promise.all(batches.slice(i, i + 5).map(async (batch) => {
      try {
        const response = await fetch("https://api.ithinklogistics.com/api_v3/order/track.json", {
          method: "POST",
          headers: { "content-type": "application/json", "cache-control": "no-cache" },
          body: JSON.stringify({ data: { awb_number_list: batch.join(","), access_token: accessToken, secret_key: secretKey } }),
          signal: AbortSignal.timeout(20000),
        });
        if (!response.ok) return;
        const json = (await response.json()) as { data?: Record<string, { current_status?: unknown; logistic?: unknown }> };
        for (const awb of batch) {
          const entry = json.data?.[awb];
          if (typeof entry?.current_status === "string") {
            statuses[awb] = { status: entry.current_status, courier: typeof entry.logistic === "string" ? entry.logistic : null };
          }
        }
      } catch {
        // Unanswered batch: its AWBs stay unknown.
      }
    }));
  }
  return statuses;
}

/** A shipment the admin cancelled in iThink's dashboard (not an RTO or a return). */
export const isCancelledStatus = (status: string | undefined) => Boolean(status && /cancel/i.test(status) && !/rto|return/i.test(status));

export interface CourierRate {
  courier: string;
  serviceType: string | null;
  rate: number;
  deliveryTat: string | null;
  zone: string | null;
  supportsCod: boolean;
  supportsPrepaid: boolean;
}

export interface RateCheckParams {
  toPincode: string;
  length: string;
  width: string;
  height: string;
  weight: string;
  paymentMethod: "cod" | "prepaid";
  productMrp: string;
}

// Which couriers deliver to a pincode for the given payment mode (courier name, normalised -> true/false).
// Returns null if iThink can't be reached, so a lookup failure never blocks shipping.
async function getServiceableCouriers(pincode: string, paymentMethod: "cod" | "prepaid", accessToken: string, secretKey: string) {
  try {
    const response = await fetch("https://my.ithinklogistics.com/api_v3/pincode/check.json", {
      method: "POST",
      headers: { "content-type": "application/json", "cache-control": "no-cache" },
      body: JSON.stringify({ data: { pincode, access_token: accessToken, secret_key: secretKey } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) return null;
    const json = (await response.json()) as { data?: Record<string, Record<string, unknown>> };
    const entry = json.data?.[pincode];
    if (!entry || typeof entry !== "object") return null;
    const flag = paymentMethod === "cod" ? "cod" : "prepaid";
    const result = new Map<string, boolean>();
    for (const [name, info] of Object.entries(entry)) {
      if (info && typeof info === "object" && "mode" in info) {
        result.set(name.toLowerCase().replace(/[^a-z0-9]/g, ""), (info as Record<string, unknown>)[flag] === "Y");
      }
    }
    return result.size ? result : null;
  } catch {
    return null;
  }
}

export async function getIthinkRates(params: RateCheckParams): Promise<CourierRate[]> {
  const accessToken = process.env.ITHINK_ACCESS_TOKEN?.trim();
  const secretKey = process.env.ITHINK_SECRET_KEY?.trim();
  if (!accessToken || !secretKey) throw new Error("iThink Logistics API credentials are not configured on the server.");
  // Looked up live from iThink's own warehouse record (by ITHINK_PICKUP_ADDRESS_ID) — never hardcoded.
  const fromPincode = await getPickupPincode();

  const requestData: Record<string, unknown> = {
    from_pincode: fromPincode,
    to_pincode: params.toPincode,
    shipping_length_cms: params.length,
    shipping_width_cms: params.width,
    shipping_height_cms: params.height,
    shipping_weight_kg: params.weight,
    order_type: "forward",
    payment_method: params.paymentMethod,
    product_mrp: params.productMrp,
    access_token: accessToken,
    secret_key: secretKey,
  };

  const response = await fetch("https://my.ithinklogistics.com/api_v3/rate/check.json", {
    method: "POST",
    headers: { "content-type": "application/json", "cache-control": "no-cache" },
    body: JSON.stringify({ data: requestData }),
    signal: AbortSignal.timeout(15000),
  });
  const raw = await response.text();
  let result: unknown; try { result = JSON.parse(raw); } catch { result = { raw }; }
  if (!response.ok) throw new Error(`iThink returned HTTP ${response.status}`);
  const resultRecord = (result && typeof result === "object" ? result as Record<string, unknown> : {});
  if (resultRecord.status === "error") {
    throw new Error(typeof resultRecord.html_message === "string" ? resultRecord.html_message : "iThink could not calculate rates for this pincode/weight.");
  }
  const rows = Array.isArray(resultRecord.data) ? resultRecord.data as Record<string, unknown>[] : [];
  // rate/check prices by zone only — it lists couriers that can't actually deliver to this pincode (or can't take
  // COD there), and picking one fails with "Pincode Not Serviceable". Keep only couriers that serve the pincode.
  const serviceable = await getServiceableCouriers(params.toPincode, params.paymentMethod, accessToken, secretKey);
  const normalize = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");
  const canDeliver = (name: string) => {
    if (!serviceable) return true;
    const key = normalize(name);
    // A courier missing from the pincode data is left in rather than hidden on a naming mismatch.
    const known = [...serviceable.entries()].find(([n]) => n === key || n.startsWith(key) || key.startsWith(n));
    return known ? known[1] : true;
  };
  // iThink's rate/check endpoint ignores the s_type request filter and always returns every courier
  // enabled on the account — "service_type" (e.g. "Surface"/"Air") on each row is the only real signal,
  // so speed filtering has to happen client-side against that field, not via the request.
  return rows.filter((row) => canDeliver(typeof row.logistic_name === "string" ? row.logistic_name : "")).map((row) => ({
    courier: typeof row.logistic_name === "string" ? row.logistic_name : "Unknown",
    serviceType: typeof row.service_type === "string" && row.service_type ? row.service_type : null,
    rate: typeof row.rate === "number" ? row.rate : Number(row.rate) || 0,
    deliveryTat: typeof row.delivery_tat === "string" ? row.delivery_tat : null,
    zone: typeof row.logistics_zone === "string" ? row.logistics_zone : null,
    supportsCod: row.cod === "Y",
    supportsPrepaid: row.prepaid === "Y",
  })).sort((a, b) => a.rate - b.rate);
}
