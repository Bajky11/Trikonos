import { Button, Paper } from "@mui/material";
import CheckIcon from "@mui/icons-material/Check";
import { adminOrdersPaymentStatusPartialUpdate } from "../../api/generated/api";
import type { AdminOrderDetail } from "../../api/generated/models";
import { amount } from "./OrderPricing";
import type { SaveOrder } from "./OrderEditor";
import { paymentMethods, paymentStatuses, paymentStatusLabels } from "./labels";
import { StatusBadge } from "./OrderStatusBadge";

const paymentTargets: Record<string, string[]> = {
  PENDING: ["PAID", "FAILED"],
  FAILED: ["PENDING", "PAID"],
  PAID: ["REFUNDED"],
};

export function OrderPaymentCard({
  order,
  disabled,
  save,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const targets = ["CANCELLED", "REFUNDED"].includes(order.status ?? "")
    ? []
    : (paymentTargets[order.paymentStatus ?? ""] ?? []).filter(
        (target) => target !== "PAID" || order.total != null,
      );
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-side-card"
      aria-label="Platba"
    >
      <header className="order-side-card-header">
        <h3>Platba</h3>
        <StatusBadge
          value={order.paymentStatus}
          labels={paymentStatusLabels(order.paymentMethod)}
        />
      </header>
      <p>
        {paymentMethods[order.paymentMethod ?? ""] ?? "Neurčena"} · {amount(order.total)}
      </p>
      <div className="order-side-card-actions">
        {targets.map((target) => (
          <Button
            variant="outlined"
            key={target}
            size="small"
            color={target === "FAILED" ? "error" : "primary"}
            startIcon={target === "PAID" ? <CheckIcon fontSize="small" /> : undefined}
            disabled={disabled}
            onClick={() => {
              if (
                window.confirm(
                  `Evidovat platbu jako „${paymentStatuses[target]}“? Ověřte skutečný pohyb peněz; tato akce jej neprovádí.`,
                )
              )
                save(
                  () => adminOrdersPaymentStatusPartialUpdate(order.id, { paymentStatus: target }),
                  "Platební stav byl uložený; stav objednávky se nezměnil.",
                );
            }}
          >
            {paymentStatuses[target]}
          </Button>
        ))}
      </div>
      {!targets.length && (
        <p className="data-table-secondary">Žádná změna platebního stavu teď není nabídnutá.</p>
      )}
      <p className="data-table-secondary">
        Mění jen platební stav. Neprovádí platbu ani vrácení peněz.
      </p>
    </Paper>
  );
}
