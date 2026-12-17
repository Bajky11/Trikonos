import { useState } from "react";
import { Button, IconButton, Menu, MenuItem, Paper } from "@mui/material";
import MoreHoriz from "@mui/icons-material/MoreHoriz";
import {
  adminOrdersConfirmCreate,
  adminOrdersResendEmailCreate,
  adminOrdersRetrieve,
} from "../../api/generated/api";
import type { AdminOrderDetail, AdminResendEmail } from "../../api/generated/models";
import type { SaveOrder } from "./OrderEditor";
import { amount } from "./OrderPricing";
import { OrderMessage } from "./OrderMessage";

const emailTypes: [AdminResendEmail["type"], string][] = [
  ["ORDER_RECEIVED", "Přijetí objednávky"],
  ["ORDER_CONFIRMED", "Potvrzení ceny"],
  ["ORDER_SHIPPED", "Odeslání objednávky"],
  ["ORDER_CANCELLED", "Zrušení objednávky"],
];

export function OrderCommunicationCard({
  order,
  disabled,
  save,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const availableEmails = emailTypes.filter(
    ([type]) =>
      type === "ORDER_RECEIVED" ||
      (type === "ORDER_CONFIRMED" && order.confirmedAt && order.total != null) ||
      (type === "ORDER_SHIPPED" && ["SHIPPED", "DELIVERED"].includes(order.status || "")) ||
      (type === "ORDER_CANCELLED" && order.status === "CANCELLED"),
  );
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-side-card"
      aria-label="Komunikace se zákazníkem"
    >
      <header className="order-side-card-header">
        <h3>Komunikace se zákazníkem</h3>
        <IconButton
          size="small"
          aria-label="Znovu odeslat e-mail"
          title="Znovu odeslat e-mail"
          aria-haspopup="menu"
          aria-expanded={!!anchor}
          disabled={disabled}
          onClick={(event) => setAnchor(event.currentTarget)}
        >
          <MoreHoriz />
        </IconButton>
        <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)}>
          {availableEmails.map(([type, label]) => (
            <MenuItem
              key={type}
              disabled={disabled}
              onClick={() => {
                setAnchor(null);
                if (
                  !window.confirm(
                    `Znovu odeslat e-mail „${label}“ na ${order.customer.email}? Použijí se aktuální údaje objednávky.`,
                  )
                )
                  return;
                save(async () => {
                  await adminOrdersResendEmailCreate(order.id, { type });
                  return adminOrdersRetrieve(order.id, { cache: "no-store" });
                }, "E-mail byl předán k opětovnému odeslání.");
              }}
            >
              Znovu odeslat · {label}
            </MenuItem>
          ))}
        </Menu>
      </header>
      <OrderMessage key={order.customer.email} order={order} disabled={disabled} />
      {!order.isLocked && !order.confirmedAt && (
        <div className="checkout-fields">
          <Button
            variant="contained"
            disabled={disabled || order.total == null}
            onClick={() => {
              if (
                window.confirm(
                  `Potvrdit objednávku ${order.orderNumber} za ${amount(order.total)} a odeslat zákazníkovi e-mail?`,
                )
              )
                save(
                  () => adminOrdersConfirmCreate(order.id, {}),
                  "Objednávka byla potvrzena a e-mail byl předán k odeslání.",
                );
            }}
          >
            Potvrdit a odeslat cenu
          </Button>
          <p className="data-table-secondary">Pošle aktuální cenu a platební instrukce.</p>
        </div>
      )}
    </Paper>
  );
}
