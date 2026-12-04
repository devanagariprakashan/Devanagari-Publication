"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import type { Student } from "@/lib/notice-shared";
import { btnSecondary, inputCls } from "./ui";

// Rows drawn at once; the rest are found by searching.
const SHOWN = 100;

/** Ticks the students who should get an email. The list is given oldest order first. */
export function StudentPicker({
  students,
  picked,
  onChange,
  disabled,
}: {
  students: Student[];
  picked: Set<string>;
  onChange: (picked: Set<string>) => void;
  disabled: boolean;
}) {
  const [query, setQuery] = useState("");
  const [onlyPicked, setOnlyPicked] = useState(false);
  const [first, setFirst] = useState("10");

  const wanted = query.trim().toLowerCase();
  const matches = students.filter(
    (s) => (!onlyPicked || picked.has(s.email)) && `${s.name} ${s.email} ${s.orders}`.toLowerCase().includes(wanted),
  );
  const selected = students.filter((s) => picked.has(s.email)).length;

  const toggle = (email: string) => {
    const next = new Set(picked);
    if (!next.delete(email)) next.add(email);
    onChange(next);
  };

  const pickFirst = () => {
    const howMany = Math.max(0, Math.floor(Number(first)) || 0);
    onChange(new Set(matches.slice(0, howMany).map((s) => s.email)));
  };

  return (
    <fieldset disabled={disabled} className="overflow-hidden rounded-xl border border-gray-200 disabled:opacity-60">
      <div className="space-y-3 border-b border-gray-200 bg-gray-50 p-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, email or order number..."
            aria-label="Search students"
            className={`${inputCls} pl-9`}
          />
        </div>
        <div className="flex flex-wrap items-center gap-2 text-sm text-gray-700">
          <span>First</span>
          <input
            type="number"
            min={1}
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            aria-label="How many students to select"
            className={`${inputCls} !w-20`}
          />
          <button type="button" onClick={pickFirst} className={btnSecondary}>Select</button>
          <button type="button" onClick={() => onChange(new Set([...picked, ...matches.map((s) => s.email)]))} className={btnSecondary}>
            Select all ({matches.length})
          </button>
          <button type="button" onClick={() => { onChange(new Set()); setOnlyPicked(false); }} disabled={!selected} className={btnSecondary}>
            Clear
          </button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-brand-600">{selected} selected</span>
          <label className="flex cursor-pointer items-center gap-1.5 text-gray-600">
            <input type="checkbox" checked={onlyPicked} onChange={(e) => setOnlyPicked(e.target.checked)} className="accent-brand-600" />
            Show only selected
          </label>
        </div>
      </div>
      <ul className="max-h-72 divide-y divide-gray-100 overflow-y-auto">
        {matches.slice(0, SHOWN).map((s) => (
          <li key={s.email}>
            <label className={`flex cursor-pointer items-center gap-3 px-3 py-2 ${picked.has(s.email) ? "bg-brand-50" : "hover:bg-gray-50"}`}>
              <input type="checkbox" checked={picked.has(s.email)} onChange={() => toggle(s.email)} className="h-4 w-4 shrink-0 accent-brand-600" />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-gray-900">{s.name || "No name"}</span>
                <span className="block truncate text-xs text-gray-500">{s.email} · {s.orders}</span>
              </span>
            </label>
          </li>
        ))}
        {matches.length === 0 && <li className="px-3 py-6 text-center text-sm text-gray-500">No student found.</li>}
      </ul>
      {matches.length > SHOWN && (
        <p className="border-t border-gray-100 px-3 py-2 text-xs text-gray-500">
          Showing {SHOWN} of {matches.length}, oldest orders first. Search to find others.
        </p>
      )}
    </fieldset>
  );
}
