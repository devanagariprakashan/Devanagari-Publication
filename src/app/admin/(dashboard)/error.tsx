"use client";

import { useEffect } from "react";

// Keeps a crash inside the admin panel (sidebar and header stay) instead of the blank "This page couldn't load" screen,
// and shows what went wrong so it can be reported.
export default function AdminError({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("Admin page crashed", error);
  }, [error]);

  return (
    <div className="mx-auto mt-16 max-w-lg rounded-lg border border-red-100 bg-white p-6 text-center shadow-sm">
      <h2 className="text-base font-semibold text-gray-900">This page hit a problem</h2>
      <p className="mt-2 text-sm text-gray-600">
        Shipments already created are saved. Press Try again to load the page afresh.
      </p>
      <p className="mt-3 break-words rounded bg-gray-50 px-3 py-2 text-left font-mono text-xs text-gray-700">
        {error.message || "Unknown error"}
        {error.digest ? ` (ref ${error.digest})` : ""}
      </p>
      <button
        type="button"
        onClick={() => retry()}
        className="mt-4 rounded-md bg-gray-900 px-4 py-2 text-sm font-medium text-white hover:bg-gray-700"
      >
        Try again
      </button>
    </div>
  );
}
