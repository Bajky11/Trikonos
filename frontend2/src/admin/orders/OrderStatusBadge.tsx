import type { AdminOrderList } from "../../api/generated/models";
import { shipmentStatuses } from "./labels";

const tones: Record<string, string> = {
  NEW: "info",
  PENDING: "warning",
  FAILED: "danger",
  PAID: "success",
  PROCESSING: "info",
  SHIPPED: "info",
  LABEL_PRINTED: "info",
  HANDED_OVER: "info",
  IN_TRANSIT: "info",
  DELIVERED: "success",
  CANCELLED: "danger",
  REFUNDED: "warning",
  RETURNED: "danger",
};

export function StatusBadge({
  value = "",
  labels,
}: {
  value?: string;
  labels: Record<string, string>;
}) {
  return (
    <span className="orders-status" data-tone={tones[value]}>
      {labels[value] ?? (value || "—")}
    </span>
  );
}

export function ShipmentBadge({
  order,
  showLabel = false,
}: {
  order: Pick<
    AdminOrderList,
    "deliveryType" | "shipmentStatus" | "carrierShipmentId" | "trackingNumber"
  >;
  showLabel?: boolean;
}) {
  const status = order.shipmentStatus ?? "CREATED";
  const hasShipment = !!(order.carrierShipmentId || order.trackingNumber || status !== "CREATED");
  if (!hasShipment && (!order.deliveryType || order.deliveryType === "PERSONAL_PICKUP"))
    return null;
  return (
    <span className="orders-status" data-tone={tones[status]}>
      {showLabel && "Expedice · "}
      {hasShipment ? (shipmentStatuses[status] ?? status) : "Nezaložená"}
    </span>
  );
}
