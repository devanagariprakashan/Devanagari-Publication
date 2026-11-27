"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Loader2, ShieldCheck } from "lucide-react";
import { verifyPaymentsBatch } from "@/actions/payments";
import { btnPrimary, btnSecondary } from "./ui";

type Report = {
  running: boolean;
  total: number;
  checked: number;
  paid: string[];
  notPaid: number;
  inProgress: number;
  notFound: number;
  review: string[];
  error: string | null;
};

const EMPTY: Report = { running: true, total: 0, checked: 0, paid: [], notPaid: 0, inProgress: 0, notFound: 0, review: [], error: null };

/** One click checks every unpaid online order with PayU and marks the ones that were really paid. */
export function VerifyPaymentsButton() {
  const router = useRouter();
  const [report, setReport] = useState<Report | null>(null);

  const run = async () => {
    let total = EMPTY;
    setReport(total);
    let cursor: string | null = null;
    try {
      do {
        const batch: Awaited<ReturnType<typeof verifyPaymentsBatch>> = await verifyPaymentsBatch(cursor);
        if ("error" in batch) {
          total = { ...total, error: batch.error };
          break;
        }
        total = {
          ...total,
          total: total.total || batch.total,
          checked: total.checked + batch.checked,
          paid: [...total.paid, ...batch.paid.map((o) => o.orderNumber)],
          notPaid: total.notPaid + batch.notPaid,
          inProgress: total.inProgress + batch.inProgress,
          notFound: total.notFound + batch.notFound,
          review: [...total.review, ...batch.review],
        };
        setReport(total);
        cursor = batch.nextCursor;
      } while (cursor);
    } catch {
      total = { ...total, error: "The check was interrupted. Please try again." };
    }
    setReport({ ...total, running: false });
    router.refresh();
  };

  const rows = report
    ? [
        { label: "Payment found, now marked Paid", value: report.paid.length, color: "text-emerald-700" },
        { label: "Not paid (failed, cancelled or left)", value: report.notPaid, color: "text-gray-900" },
        { label: "Still in progress, check again later", value: report.inProgress, color: "text-amber-700" },
        { label: "No record at PayU", value: report.notFound, color: "text-gray-900" },
      ]
    : [];

  return (
    <>
      <button type="button" onClick={run} disabled={report?.running} className={btnPrimary}>
        <ShieldCheck className="mr-2 h-4 w-4" />
        Verify Payments
      </button>

      {report && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4">
          <div role="dialog" aria-modal="true" aria-label="Payment verification" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-lg bg-white p-6 text-left shadow-xl">
            <div className="flex items-center gap-3">
              {report.running ? (
                <Loader2 className="h-6 w-6 animate-spin text-brand-600" />
              ) : report.error ? (
                <AlertCircle className="h-6 w-6 text-red-600" />
              ) : (
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              )}
              <div>
                <h3 className="text-base font-semibold text-gray-900">
                  {report.running ? "Checking with PayU..." : report.error ? "Check stopped" : "Check complete"}
                </h3>
                <p className="text-sm text-gray-500">
                  {report.checked} of {Math.max(report.total, report.checked)} unpaid orders checked
                </p>
                <p className="text-xs text-gray-400">Includes failed orders. Skips orders placed in the last 2 minutes.</p>
              </div>
            </div>

            {report.error && <p role="alert" className="mt-4 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">{report.error}</p>}

            <dl className="mt-4 divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              {rows.map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-3 px-3 py-2">
                  <dt className="text-gray-600">{row.label}</dt>
                  <dd className={`text-base font-bold tabular-nums ${row.color}`}>{row.value}</dd>
                </div>
              ))}
            </dl>

            {report.paid.length > 0 && (
              <div className="mt-3">
                <p className="text-xs font-semibold text-gray-700">Marked Paid</p>
                <p className="mt-1 max-h-28 overflow-y-auto font-mono text-xs leading-relaxed text-gray-600">{report.paid.join(", ")}</p>
              </div>
            )}
            {report.review.length > 0 && (
              <div className="mt-3 rounded-md border border-amber-200 bg-amber-50 p-3">
                <p className="text-xs font-semibold text-amber-800">Check these in the PayU dashboard (details don&apos;t match)</p>
                <p className="mt-1 font-mono text-xs text-amber-800">{report.review.join(", ")}</p>
              </div>
            )}

            <div className="mt-5 flex justify-end">
              <button type="button" onClick={() => setReport(null)} disabled={report.running} className={btnSecondary + " disabled:opacity-50"}>
                {report.running ? "Please wait" : "Close"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
