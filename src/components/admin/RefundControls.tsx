"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { cancelAndRefundOrder, checkRefundStatus, type RefundResult } from "@/actions/refunds";
import { btnDanger, btnSecondary } from "./ui";
import type { Order } from "./OrdersManager";

/** Cancel + PayU refund for a paid online order, shown in the order's payment details. */
export function RefundControls({ order, onChange }: { order: Order; onChange: (values: NonNullable<RefundResult["order"]>) => void }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [result, setResult] = useState<RefundResult | null>(null);
  const [isPending, startTransition] = useTransition();

  const refundStarted = order.payment_status === "refunded" || order.payment_status === "refund_processing";
  const canRefund =
    order.payment_method === "online" &&
    order.payment_status === "paid" &&
    Boolean(order.payment_id) &&
    !order.awb_number &&
    // After a book-wise refund the rest is refunded book by book.
    !order.part_refunds?.some((r) => r.status !== "failed") &&
    ["pending", "failed", null].includes(order.shipment_status) &&
    !["shipped", "delivered"].includes(order.order_status);

  if (!canRefund && !refundStarted && !result) return null;

  const run = (action: typeof cancelAndRefundOrder) => {
    setResult(null);
    startTransition(async () => {
      try {
        const next = await action(order.id);
        setResult(next);
        if (next.order) onChange(next.order);
      } catch {
        setResult({ ok: false, message: "Connection problem. Refresh the page and check the order before trying again." });
      }
      setConfirming(false);
      router.refresh();
    });
  };

  const units = (order.order_items ?? []).reduce((sum, item) => sum + (item.quantity || 1), 0);

  return (
    <div className="space-y-2 border-t border-gray-100 pt-3">
      {order.refund_status === "failed" && order.payment_status === "paid" && !result && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-2.5 text-xs font-semibold text-red-800">
          The last refund failed. The money has not gone back to the customer.
        </p>
      )}
      {order.refund_status === "completed" && !result && (
        <p className="rounded-md border border-emerald-200 bg-emerald-50 p-2.5 text-xs font-semibold text-emerald-800">Refund completed at PayU.</p>
      )}
      {canRefund && (
        <button type="button" onClick={() => setConfirming(true)} disabled={isPending} className={btnDanger + " w-full justify-center text-xs"}>
          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
          {order.order_status === "cancelled" ? "Refund Payment" : "Cancel Order & Refund"}
        </button>
      )}
      {refundStarted && (
        <button type="button" onClick={() => run(checkRefundStatus)} disabled={isPending} className={btnSecondary + " w-full justify-center text-xs"}>
          {isPending ? "Checking..." : "Check Refund Status"}
        </button>
      )}
      {result && (
        <p
          role="status"
          className={`rounded-md border p-2.5 text-xs ${result.ok ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-amber-200 bg-amber-50 text-amber-800"}`}
        >
          {result.message}
        </p>
      )}

      {confirming && (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4" onClick={(e) => e.stopPropagation()}>
          <div role="alertdialog" aria-modal="true" aria-label="Confirm refund" className="w-full max-w-sm rounded-lg bg-white p-6 text-left shadow-xl">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-100 text-red-600">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <h3 className="text-base font-semibold text-gray-900">Refund ₹{Number(order.total_amount).toLocaleString("en-IN")}?</h3>
                <p className="mt-1 text-sm text-gray-600">
                  {order.order_number} · {order.customer_name ?? "Guest"} · {units} {units === 1 ? "book" : "books"}
                </p>
                <p className="mt-2 text-sm text-gray-700">
                  The whole order is cancelled and the full amount goes back to the customer through PayU. This cannot be undone.
                </p>
              </div>
            </div>
            <div className="mt-6 flex justify-end gap-3">
              <button type="button" onClick={() => setConfirming(false)} disabled={isPending} className={btnSecondary}>
                Keep Order
              </button>
              <button
                type="button"
                onClick={() => run(cancelAndRefundOrder)}
                disabled={isPending}
                className="inline-flex items-center justify-center whitespace-nowrap rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-60"
              >
                {isPending ? "Refunding..." : "Yes, Refund"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
