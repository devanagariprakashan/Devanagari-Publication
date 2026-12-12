"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, RefreshCw } from "lucide-react";
import { syncOrderWithIthinkAction, type SyncOrderResult } from "@/actions/shipments";
import { clearCancelledShipments } from "@/actions/ithink-cancelled";

/**
 * Order details: asks iThink for this order's live status as soon as it opens. A move to shipped or delivered
 * is saved and the page refreshed; an AWB cancelled in iThink can be removed here so the order can ship again.
 */
export function IthinkLiveStatus({ orderId }: { orderId: string }) {
  const router = useRouter();
  const [result, setResult] = useState<SyncOrderResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  useEffect(() => {
    let alive = true;
    syncOrderWithIthinkAction(orderId)
      .then((r) => {
        if (!alive) return;
        setResult(r);
        if ("success" in r && r.changed) router.refresh();
      })
      .catch(() => alive && setResult({ error: "Could not reach iThink. Please try again." }));
    return () => {
      alive = false;
    };
  }, [orderId, router]);

  const refresh = async () => {
    setBusy(true);
    setNote("");
    try {
      const r = await syncOrderWithIthinkAction(orderId);
      setResult(r);
      if ("success" in r && r.changed) router.refresh();
    } catch {
      setResult({ error: "Could not reach iThink. Please try again." });
    }
    setBusy(false);
  };

  const removeCancelled = async () => {
    setBusy(true);
    setNote("");
    try {
      const r = await clearCancelledShipments([orderId]);
      if ("error" in r) setNote(r.error);
      else if (r.cleared.length) {
        setNote("Cancelled AWB removed. This order can be shipped again.");
        router.refresh();
      } else setNote(r.skipped[0]?.reason ?? "Nothing was removed.");
    } catch {
      setNote("Connection problem. Check the order before trying again.");
    }
    setBusy(false);
  };

  const live = result && "success" in result ? result.live : [];
  const anyCancelled = live.some((l) => l.cancelled);

  return (
    <div className="rounded-md bg-gray-50 p-2.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-gray-600">Live status on iThink</span>
        <button
          type="button"
          onClick={refresh}
          disabled={busy || result === null}
          aria-label="Sync this order with iThink"
          title="Sync with iThink"
          className="rounded p-1 text-gray-700 hover:bg-gray-200 hover:text-gray-800 disabled:opacity-50"
        >
          {busy || result === null ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
        </button>
      </div>

      {result === null ? (
        <p className="mt-1 text-gray-700">Checking with iThink...</p>
      ) : "error" in result ? (
        <p className="mt-1 text-red-600">{result.error}</p>
      ) : (
        <ul className="mt-1 space-y-0.5">
          {live.map((l) => (
            <li key={l.awb} className="flex items-center justify-between gap-2">
              <span className="font-mono text-gray-700">{l.awb}</span>
              <span className={l.cancelled ? "font-semibold text-red-700" : "font-medium text-gray-900"}>{l.status || "No update yet"}</span>
            </li>
          ))}
        </ul>
      )}

      {anyCancelled && (
        <button
          type="button"
          onClick={removeCancelled}
          disabled={busy}
          className="mt-2 rounded-md border border-red-200 bg-white px-2.5 py-1 font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
        >
          Remove cancelled AWB so it can ship again
        </button>
      )}
      {note && <p className="mt-1.5 text-gray-700">{note}</p>}
    </div>
  );
}
