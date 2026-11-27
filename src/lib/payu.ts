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
};

/** Asks PayU what really happened to these transactions (at most 20 per call). */
export async function verifyPayuTransactions(txnids: string[]): Promise<Record<string, PayuTransaction>> {
  const { key, salt } = payuConfig();
  const live = new URL(PAYU_PAYMENT_URL).hostname === "secure.payu.in";
  const command = "verify_payment";
  const var1 = txnids.join("|");
  const response = await fetch(`https://${live ? "info" : "test"}.payu.in/merchant/postservice.php?form=2`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
    body: new URLSearchParams({ key, command, var1, hash: payuHash([key, command, var1, salt]) }),
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`PayU verify returned HTTP ${response.status}`);
  const body = (await response.json()) as { transaction_details?: Record<string, PayuTransaction> };
  if (!body.transaction_details) throw new Error("PayU verify returned no transaction details");
  return body.transaction_details;
}
