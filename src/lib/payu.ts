import crypto from "node:crypto";

export const PAYU_PAYMENT_URL =
  process.env.PAYU_PAYMENT_URL || "https://test.payu.in/_payment";

function requiredEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured`);
  return value;
}

export function payuHash(parts: string[]) {
  return crypto.createHash("sha512").update(parts.join("|")).digest("hex");
}

export function createPayuRequestHash(input: {
  key: string;
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  udf1?: string;
  udf2?: string;
  udf3?: string;
  udf4?: string;
  udf5?: string;
}) {
  const salt = requiredEnv("PAYU_SALT");
  return payuHash([
    input.key,
    input.txnid,
    input.amount,
    input.productinfo,
    input.firstname,
    input.email,
    input.udf1 || "",
    input.udf2 || "",
    input.udf3 || "",
    input.udf4 || "",
    input.udf5 || "",
    "",
    "",
    "",
    "",
    "",
    salt,
  ]);
}

export function verifyPayuResponseHash(data: Record<string, string>) {
  const salt = requiredEnv("PAYU_SALT");
  const sequence = [
    salt,
    data.status || "",
    // udf10, udf9, udf8, udf7, udf6 — always empty (we only ever send udf1-udf5), but PayU's
    // response hash formula still reserves exactly these 5 slots before udf5.
    "",
    "",
    "",
    "",
    "",
    data.udf5 || "",
    data.udf4 || "",
    data.udf3 || "",
    data.udf2 || "",
    data.udf1 || "",
    data.email || "",
    data.firstname || "",
    data.productinfo || "",
    data.amount || "",
    data.txnid || "",
    data.key || "",
  ];
  if (data.additionalCharges) {
    sequence.unshift(data.additionalCharges);
  }
  const expected = payuHash(sequence);
  const received = data.hash || "";
  return received.length === expected.length &&
    crypto.timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

export function payuConfig() {
  return { key: requiredEnv("PAYU_KEY"), salt: requiredEnv("PAYU_SALT") };
}

export type PayuTransaction = {
  status?: string;
  unmappedstatus?: string;
  mihpayid?: string;
  amt?: string;
  transaction_amount?: string;
  error_Message?: string;
};

// PayU's merchant API: every command is signed as key|command|var1|salt.
async function payuCommand(command: string, vars: { var1: string; var2?: string; var3?: string }): Promise<Record<string, unknown>> {
  const { key, salt } = payuConfig();
  const live = new URL(PAYU_PAYMENT_URL).hostname === "secure.payu.in";
  const response = await fetch(`https://${live ? "info" : "test"}.payu.in/merchant/postservice.php?form=2`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ key, command, ...vars, hash: payuHash([key, command, vars.var1, salt]) }),
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`PayU ${command} returned HTTP ${response.status}`);
  return (await response.json()) as Record<string, unknown>;
}

/** Asks PayU what really happened to these transactions (at most 20 per call). */
export async function verifyPayuTransactions(txnids: string[]): Promise<Record<string, PayuTransaction>> {
  const body = await payuCommand("verify_payment", { var1: txnids.join("|") });
  if (!body.transaction_details) throw new Error("PayU verify returned no transaction details");
  return body.transaction_details as Record<string, PayuTransaction>;
}

export type PayuRefund = { id: string; token: string; status: string; amount: number; failed: boolean };

/** Every refund PayU holds for a payment, including ones started from the PayU dashboard. */
export async function getPayuRefunds(mihpayid: string): Promise<PayuRefund[]> {
  const body = await payuCommand("check_action_status", { var1: mihpayid, var2: "payuid" });
  const details = (body.transaction_details as Record<string, unknown> | undefined)?.[mihpayid];
  // An unknown answer must never read as "no refunds", or the money could be sent twice.
  if (details === undefined) throw new Error(`PayU refund status unavailable: ${String(body.msg ?? "no details")}`);
  if (!details || typeof details !== "object") return [];
  // PayU keys the records by its request id.
  return Object.entries(details as Record<string, { action?: string; status?: string; amt?: string; token?: string; request_id?: string }>)
    .filter(([, record]) => /refund|cancel/i.test(record.action ?? ""))
    .map(([key, record]) => ({
      id: String(record.request_id ?? key),
      token: record.token ?? "",
      status: record.status ?? "unknown",
      amount: Number(record.amt) || 0,
      failed: /fail|reject/i.test(record.status ?? ""),
    }));
}

/** Asks PayU to return money to the customer. `token` must be new for every attempt (23 characters at most). */
export async function requestPayuRefund(mihpayid: string, token: string, amount: number): Promise<{ accepted: boolean; message: string; requestId: string | null }> {
  const body = await payuCommand("cancel_refund_transaction", { var1: mihpayid, var2: token, var3: amount.toFixed(2) });
  return {
    accepted: Number(body.status) === 1 || Number(body.error_code) === 102,
    message: String(body.msg ?? "No message from PayU"),
    requestId: body.request_id ? String(body.request_id) : null,
  };
}
