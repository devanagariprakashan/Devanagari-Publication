import { Truck } from "lucide-react";
import { PARCEL_STATUS_LABELS, remainingQuantities, type ShippableOrder } from "@/lib/parcels";
import { TrackShipmentButton } from "./TrackShipmentButton";

/** Every parcel of an order and the books still waiting. `compact` suits the orders table. */
export function ParcelList({ order, compact = false }: { order: ShippableOrder; compact?: boolean }) {
  const left = remainingQuantities(order);
  const waiting = (order.order_items ?? []).filter((item) => left[item.id] > 0);

  return (
    <div className="mb-1.5 space-y-2">
      {(order.shipments ?? []).map((parcel, index) => (
        <div key={parcel.id} className={compact ? "" : "rounded-md border border-gray-200 p-2"}>
          <div className="flex items-center gap-1 font-mono text-xs font-semibold text-indigo-700">
            <Truck className="h-3 w-3" />
            {parcel.awb_number}
          </div>
          <p className="text-[11px] text-gray-500">
            Parcel {index + 1} · {PARCEL_STATUS_LABELS[parcel.delivery_status]}
            {Number(parcel.cod_amount) > 0 ? ` · COD ₹${parcel.cod_amount}` : ""}
          </p>
          {!compact && (
            <ul className="my-1 text-xs text-gray-700">
              {parcel.items.map((line) => (
                <li key={line.order_item_id}>
                  {line.name} × {line.quantity}
                </li>
              ))}
            </ul>
          )}
          <div className="mt-1">
            <TrackShipmentButton awb={parcel.awb_number} />
          </div>
        </div>
      ))}
      {waiting.length > 0 && (
        <p className="text-xs font-medium text-amber-700">
          Not sent yet:{" "}
          {compact
            ? `${waiting.reduce((sum, item) => sum + left[item.id], 0)} book(s)`
            : waiting.map((item) => `${item.product_name} × ${left[item.id]}`).join(", ")}
        </p>
      )}
    </div>
  );
}
