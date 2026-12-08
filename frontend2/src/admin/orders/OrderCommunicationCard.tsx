import { useState } from "react";
import { Button, MenuItem, Paper, TextField } from "@mui/material";
import {
  adminOrdersConfirmCreate,
  adminOrdersResendEmailCreate,
  adminOrdersRetrieve,
} from "../../api/generated/api";
import type { AdminOrderDetail, AdminResendEmail } from "../../api/generated/models";
import { formText } from "../catalog/forms";
import type { SaveOrder } from "./OrderEditor";
import { amount } from "./OrderPricing";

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
  const [emailType, setEmailType] = useState("ORDER_RECEIVED");
  const canConfirm = !order.isLocked && order.total != null;
  const availableEmails = emailTypes.filter(
    ([type]) =>
      type === "ORDER_RECEIVED" ||
      (type === "ORDER_CONFIRMED" && order.confirmedAt && order.total != null) ||
      (type === "ORDER_SHIPPED" && ["SHIPPED", "DELIVERED"].includes(order.status || "")) ||
      (type === "ORDER_CANCELLED" && order.status === "CANCELLED"),
  );
  const selectedEmail = availableEmails.some(([type]) => type === emailType)
    ? emailType
    : "ORDER_RECEIVED";
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-side-card"
      aria-label="Komunikace se zákazníkem"
    >
      <h3>Komunikace se zákazníkem</h3>
      <form
        key={`confirm-${order.updatedAt}`}
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || !canConfirm) return;
          const message = formText(new FormData(event.currentTarget), "message");
          if (
            window.confirm(
              `Potvrdit objednávku ${order.orderNumber} za ${amount(order.total)} a odeslat zákazníkovi e-mail${order.confirmedAt ? " znovu" : ""}?`,
            )
          )
            save(
              () => adminOrdersConfirmCreate(order.id, { message }),
              "Objednávka byla potvrzená a byla vyvolána e-mailová notifikace.",
            );
        }}
      >
        <fieldset disabled={disabled || !canConfirm} className="checkout-fields">
          <TextField label="Zpráva k potvrzení (nepovinná)" name="message" multiline />
          <Button type="submit" variant="contained">
            {order.confirmedAt ? "Znovu potvrdit a odeslat e-mail" : "Potvrdit a odeslat cenu"}
          </Button>
          <p className="data-table-secondary">
            Pošle aktuální cenu a platební instrukce. Nejde o souhlas zákazníka s nabídkou.
          </p>
        </fieldset>
      </form>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled) return;
          const type = formText(new FormData(event.currentTarget), "emailType");
          const selected = availableEmails.find(([value]) => value === type);
          if (
            !selected ||
            !window.confirm(
              `Znovu vyvolat e-mail „${selected[1]}“ pro ${order.customer.email}? Použijí se aktuální data objednávky.`,
            )
          )
            return;
          save(async () => {
            await adminOrdersResendEmailCreate(order.id, { type: selected[0] });
            return adminOrdersRetrieve(order.id, { cache: "no-store" });
          }, "Bylo vyvoláno přeposlání e-mailu. Doručení závisí na nakonfigurovaném e-mailovém backendu.");
        }}
      >
        <fieldset className="checkout-fields" disabled={disabled}>
          <legend>Znovu odeslat e-mail</legend>
          <TextField
            select
            name="emailType"
            label="Typ e-mailu"
            value={selectedEmail}
            onChange={(event) => setEmailType(event.target.value)}
            disabled={disabled}
          >
            {availableEmails.map(([type, label]) => (
              <MenuItem key={type} value={type}>
                {label}
              </MenuItem>
            ))}
          </TextField>
          <Button type="submit">Odeslat</Button>
        </fieldset>
      </form>
    </Paper>
  );
}
