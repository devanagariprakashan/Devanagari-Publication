"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, RotateCcw, X } from "lucide-react";
import { clearCancelledShipments, findCancelledShipments, type CancelledShipment } from "@/actions/ithink-cancelled";
import { btnPrimary, btnSecondary } from "./ui";

type Done = { cleared: string[]; skipped: { orderNumber: string; reason: string }[] };

/**
 * Finds orders whose AWB was cancelled in iThink's dashboard, takes the dead AWB off them,
 * and hands them back selected, ready for "Ship Selected".
 */
export function CancelledShipmentsButton({ onReady }: { onReady: (orderIds: string[]) => void }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [checking, setChecking] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [error, setError] = useState("");
  const [found, setFound] = useState<{ orders: CancelledShipment[]; checked: number; unknown: number } | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Done | null>(null);

  const check = async () => {
    setOpen(true);
    setChecking(true);
    setError("");
    setFound(null);
    setDone(null);
    try {
      const result = await findCancelledShipments();
      if ("error" in result) setError(result.error);
      else {
        setFound(result);
        setChosen(new Set(result.orders.map((o) => o.orderId)));
      }
    } catch {
      setError("Connection problem. Try again.");
    }
    setChecking(false);
  };

  const clear = async () => {
    setClearing(true);
    setError("");
    try {
      const result = await clearCancelledShipments([...chosen]);
      if ("error" in result) setError(result.error);
      else {
        setDone(result);
        if (result.cleared.length) {
          onReady(result.cleared);
          router.refresh();
        }
      }
    } catch {
      setError("Connection problem. Check the orders before trying again.");
    }
    setClearing(false);
  };

  const close = () => {
    if (clearing) return;
    setOpen(false);
  };

  const toggle = (id: string) =>
    setChosen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const orders = found?.orders ?? [];
  const allChosen = orders.length > 0 && orders.every((o) => chosen.has(o.orderId));

  return (
    <>
      <button type="button" onClick={check} className={btnSecondary}>
        <RotateCcw className="mr-2 h-4 w-4" />
        iThink cancelled
      </button>

      {open && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4" onClick={close}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Shipments cancelled in iThink"
            className="flex max-h-[90vh] w-full max-w-xl flex-col rounded-lg bg-white p-6 text-left shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-gray-900">Shipments cancelled in iThink</h3>
                <p className="mt-1 text-xs text-gray-500">
                  Orders whose AWB was cancelled in the iThink dashboard before pickup. Removing the AWB lets you ship them again.
                </p>
              </div>
              <button type="button" onClick={close} disabled={clearing} aria-label="Close" className="rounded p-1 text-gray-400 hover:bg-gray-100 disabled:opacity-40">
                <X className="h-5 w-5" />
              </button>
            </div>

            {checking && (
              <p className="mt-6 flex items-center gap-2 text-sm text-gray-700">
                <Loader2 className="h-4 w-4 animate-spin" />
                Checking every booked shipment with iThink...
              </p>
            )}

            {error && <p className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">{error}</p>}

            {found && !done && (
              <>
                <p className="mt-4 text-xs text-gray-500">
                  Checked {found.checked} shipments waiting for pickup.
                  {found.unknown > 0 && ` iThink did not answer for ${found.unknown}; check again later for those.`}
                </p>

                {orders.length === 0 ? (
                  <p className="mt-4 flex items-center gap-2 text-sm font-medium text-emerald-700">
                    <CheckCircle2 className="h-4 w-4" /> No cancelled shipments found.
                  </p>
                ) : (
                  <>
                    <label className="mt-4 flex items-center gap-2 text-xs font-semibold text-gray-700">
                      <input
                        type="checkbox"
                        checked={allChosen}
                        onChange={() => setChosen(allChosen ? new Set() : new Set(orders.map((o) => o.orderId)))}
                      />
                      {orders.length} orders cancelled in iThink ({chosen.size} chosen)
                    </label>
                    <ul className="mt-2 min-h-0 flex-1 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200 text-xs">
                      {orders.map((order) => (
                        <li key={order.orderId}>
                          <label className="flex cursor-pointer items-start gap-2 px-3 py-2 hover:bg-gray-50">
                            <input type="checkbox" checked={chosen.has(order.orderId)} onChange={() => toggle(order.orderId)} className="mt-0.5" />
                            <span className="min-w-0 flex-1">
                              <span className="font-mono font-semibold text-gray-900">{order.orderNumber}</span>
                              <span className="text-gray-700"> · {order.customerName ?? "Customer"} · ₹{order.total.toLocaleString("en-IN")}</span>
                              <span className="block text-gray-500">
                                {order.awbs.map((a) => `${a.awb}${a.courier ? ` (${a.courier})` : ""}`).join(", ")}
                              </span>
                            </span>
                          </label>
                        </li>
                      ))}
                    </ul>
                    <p className="mt-3 text-xs text-gray-600">
                      Nothing is booked now. The cancelled AWBs are removed and these orders are selected, so you can press Ship Selected.
                    </p>
                  </>
                )}

                <div className="mt-5 flex justify-end gap-3">
                  <button type="button" onClick={close} disabled={clearing} className={btnSecondary}>
                    Close
                  </button>
                  {orders.length > 0 && (
                    <button type="button" onClick={clear} disabled={clearing || chosen.size === 0} className={btnPrimary + " disabled:opacity-50"}>
                      {clearing && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                      {clearing ? "Removing..." : `Remove AWB from ${chosen.size} orders`}
                    </button>
                  )}
                </div>
              </>
            )}

            {done && (
              <>
                <p className="mt-4 flex items-center gap-2 text-sm font-medium text-emerald-700">
                  <CheckCircle2 className="h-4 w-4" />
                  {done.cleared.length} orders are ready to ship again and are now selected.
                </p>
                {done.cleared.length > 0 && (
                  <p className="mt-1 text-xs text-gray-600">Close this and press Ship Selected above the orders table.</p>
                )}
                {done.skipped.length > 0 && (
                  <div className="mt-3">
                    <p className="flex items-center gap-1 text-xs font-semibold text-red-700">
                      <AlertCircle className="h-3.5 w-3.5" /> Left as they were ({done.skipped.length})
                    </p>
                    <ul className="mt-1 max-h-48 divide-y divide-gray-100 overflow-y-auto rounded-md border border-red-100 text-xs">
                      {done.skipped.map((s) => (
                        <li key={s.orderNumber} className="px-3 py-2">
                          <span className="font-mono font-semibold text-gray-900">{s.orderNumber}</span>
                          <span className="text-red-700"> — {s.reason}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-5 flex justify-end">
                  <button type="button" onClick={close} className={btnSecondary}>
                    Close
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
