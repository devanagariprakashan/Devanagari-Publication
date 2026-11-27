import { createAdminClient } from "@/lib/supabase/admin";
import type { Coupon } from "@/lib/coupon-shared";

// Server only. Coupons are private (handed to students directly), so the table is not publicly
// readable: look up one typed code at a time and never send the list to the browser.
export async function findCoupon(code: string): Promise<Coupon | null> {
  const normalized = code.trim().toUpperCase();
  if (!normalized || normalized.length > 40) return null;
  try {
    const { data } = await createAdminClient()
      .from("coupons")
      .select("*")
      .eq("code", normalized)
      .eq("is_active", true)
      .order("created_at")
      .limit(1)
      .maybeSingle();
    return (data as Coupon) ?? null;
  } catch {
    return null;
  }
}
