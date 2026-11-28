"use client";

import { useState, useTransition } from "react";
import { Edit3 } from "lucide-react";
import { updateOrderAddress, type DeliveryAddress } from "@/actions/orders";

const inputClass =
  "mt-1 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-base text-gray-900 focus:border-[#C61821] focus:outline-none focus:ring-1 focus:ring-[#C61821]/20 sm:text-xs";

/** Delivery address on an order, editable by the customer until a shipment has been created. */
export default function DeliveryAddressCard({
  orderId,
  name,
  phone,
  address,
  editable,
  onSaved,
}: {
  orderId: string;
  name: string;
  phone: string;
  address: DeliveryAddress;
  editable: boolean;
  onSaved: (address: DeliveryAddress) => void;
}) {
  const [form, setForm] = useState<DeliveryAddress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [isSaving, startSaving] = useTransition();

  const open = () => {
    setError(null);
    setSaved(false);
    setForm(address);
  };

  const save = (event: React.FormEvent) => {
    event.preventDefault();
    if (!form) return;
    setError(null);
    startSaving(async () => {
      try {
        const result = await updateOrderAddress(orderId, form);
        if ("error" in result) {
          setError(result.error);
          return;
        }
        onSaved(result.address);
        setForm(null);
        setSaved(true);
      } catch {
        setError("Could not save the address. Please check your connection and try again.");
      }
    });
  };

  const field = (key: keyof DeliveryAddress, label: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block font-semibold text-gray-600">
      {label}
      <input
        {...extra}
        value={form?.[key] ?? ""}
        onChange={(e) => setForm((prev) => (prev ? { ...prev, [key]: e.target.value } : prev))}
        className={inputClass}
      />
    </label>
  );

  return (
    <div className={`space-y-1 rounded-xl border border-gray-100 bg-[#FBFBFC] p-3.5 text-xs ${form ? "sm:col-span-2" : ""}`}>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="block font-bold text-gray-800">Delivery Address</span>
        {editable && !form && (
          <button type="button" onClick={open} className="inline-flex cursor-pointer items-center gap-1 font-bold text-[#C61821] hover:underline">
            <Edit3 className="h-3.5 w-3.5" />
            Edit Address
          </button>
        )}
      </div>
      <p className="text-gray-600">
        {name} ({phone})
      </p>

      {!form ? (
        <>
          <p className="text-gray-500">
            {address.address}
            {address.landmark ? `, ${address.landmark}` : ""}, {address.city}
            {address.state ? `, ${address.state}` : ""}
            {address.pincode ? ` - ${address.pincode}` : ""}
          </p>
          {saved && <p className="font-semibold text-emerald-600">✓ Address updated</p>}
        </>
      ) : (
        <form onSubmit={save} className="space-y-2.5 pt-2">
          {field("address", "Full Address (house, street, area)", { required: true, maxLength: 300, autoComplete: "street-address" })}
          {field("landmark", "Landmark (optional)", { maxLength: 150 })}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {field("pincode", "Pincode", { required: true, inputMode: "numeric", maxLength: 6, pattern: "[0-9]{6}" })}
            {field("city", "City", { required: true, maxLength: 80 })}
            {field("state", "State", { required: true, maxLength: 80 })}
          </div>
          {error && (
            <p role="alert" className="font-semibold text-red-600">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setForm(null)}
              disabled={isSaving}
              className="cursor-pointer rounded-lg border border-gray-200 bg-white px-4 py-2 font-bold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="cursor-pointer rounded-lg bg-[#C61821] px-4 py-2 font-bold text-white hover:bg-[#8F0E15] disabled:opacity-60"
            >
              {isSaving ? "Saving..." : "Save Address"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
