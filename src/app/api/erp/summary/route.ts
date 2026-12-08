import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { summarize, type ErpBook, type ErpOrder, type ErpRefund } from "@/lib/erp-summary";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Sales totals for the ERP. Server to server only: `Authorization: Bearer <ERP_SYNC_SECRET>`.
// Customer details are never selected from the database, so they cannot leak from here.

const PAGE = 1000;
const MAX_ORDERS = 50000;
const MAX_DAYS = 1100;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const digest = (value: string) => crypto.createHash("sha256").update(value).digest();

function allowed(request: Request): boolean {
  const secret = process.env.ERP_SYNC_SECRET?.trim() ?? "";
  if (secret.length < 32) return false; // not configured, or too weak to accept
  return crypto.timingSafeEqual(digest(request.headers.get("authorization") ?? ""), digest(`Bearer ${secret}`));
}

const reply = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request: Request) {
  if (!allowed(request)) return reply({ error: "Unauthorized" }, 401);

  const params = new URL(request.url).searchParams;
  const from = params.get("from") ?? "";
  const to = params.get("to") ?? "";
  const start = Date.parse(`${from}T00:00:00+05:30`);
  const end = Date.parse(`${to}T23:59:59.999+05:30`);
  if (!DATE.test(from) || !DATE.test(to) || !(start <= end) || end - start > MAX_DAYS * 86400000) {
    return reply({ error: "Give a valid from and to date" }, 400);
  }

  try {
    const admin = createAdminClient();
    type Row = ErpOrder & { id: string };
    const orders: Row[] = [];
    for (let at = 0; at < MAX_ORDERS; at += PAGE) {
      const { data, error } = await admin
        .from("orders")
        .select("id,created_at,total_amount,order_status,payment_status,payment_method,order_items(id,book_id,product_name,quantity,unit_price)")
        .gte("created_at", new Date(start).toISOString())
        .lte("created_at", new Date(end).toISOString())
        .order("created_at")
        .order("id")
        .range(at, at + PAGE - 1);
      if (error) throw error;
      orders.push(...(data as Row[]));
      if (data.length < PAGE) break;
    }

    const refunds = new Map<string, ErpRefund[]>();
    const ids = orders.map((o) => o.id);
    for (let i = 0; i < ids.length; i += 200) {
      const { data, error } = await admin
        .from("order_refunds")
        .select("order_id,amount,status,items")
        .in("order_id", ids.slice(i, i + 200));
      if (error) throw error;
      for (const r of data as (ErpRefund & { order_id: string })[]) {
        refunds.set(r.order_id, [...(refunds.get(r.order_id) ?? []), r]);
      }
    }

    const { data: books, error: booksError } = await admin.from("books").select("id,title,isbn");
    if (booksError) throw booksError;

    const summary = summarize(orders.map((o) => ({ ...o, refunds: refunds.get(o.id) ?? [] })), books as ErpBook[]);
    return reply({ version: 1, from, to, ...summary });
  } catch (error) {
    console.error("ERP summary failed", error);
    return reply({ error: "Could not build the summary" }, 500);
  }
}
