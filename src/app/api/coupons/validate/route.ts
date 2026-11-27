import { NextResponse } from "next/server";
import { findCoupon } from "@/lib/coupons";

// Checks a single code a customer typed. Read-only and open to guests; the order routes
// look the coupon up again, so the discount is never trusted from the browser.
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { code?: unknown } | null;
  if (typeof body?.code !== "string") {
    return NextResponse.json({ error: "Coupon code is required" }, { status: 400 });
  }
  return NextResponse.json({ coupon: await findCoupon(body.code) });
}
