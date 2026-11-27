export type Coupon = {
  id: string;
  code: string;
  title: string | null;
  discount_type: string;
  discount_value: number;
  min_amount: number;
  is_active: boolean;
  is_featured: boolean;
  created_at: string;
};

export function couponDiscountLabel(coupon: {
  discount_type: string;
  discount_value: number;
}): string {
  return coupon.discount_type === "fixed"
    ? `₹${coupon.discount_value}`
    : `${coupon.discount_value}%`;
}

// Browser side: asks the server about one code. Returns null when the code isn't valid and
// throws when the check itself failed.
export async function lookupCoupon(code: string): Promise<Coupon | null> {
  const response = await fetch("/api/coupons/validate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });
  if (!response.ok) throw new Error("Coupon check failed");
  const data = (await response.json()) as { coupon: Coupon | null };
  return data.coupon;
}

export function couponDiscount(
  coupon: Coupon | null | undefined,
  subtotal: number,
): number {
  if (!coupon || !coupon.is_active) return 0;
  if (subtotal < (coupon.min_amount ?? 0)) return 0;
  return coupon.discount_type === "fixed"
    ? Math.min(subtotal, coupon.discount_value)
    : Math.round((subtotal * coupon.discount_value) / 100);
}
