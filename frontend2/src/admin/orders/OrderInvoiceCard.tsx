import { useState } from "react";
import { Button, Paper } from "@mui/material";
import {
  adminOrdersPohodaInvoiceExportCreate,
  adminOrdersPohodaInvoicePdfRetrieve,
  adminOrdersPohodaInvoiceSendEmailCreate,
} from "../../api/generated/api";
import type { AdminOrderDetail } from "../../api/generated/models";
import { downloadInvoicePdf } from "./files";
import type { SaveOrder } from "./OrderEditor";
import { dateTime, pohodaInvoiceStatuses } from "./labels";

export function OrderInvoiceCard({
  order,
  disabled,
  save,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState("");
  const invoice = order.pohodaInvoice;
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-side-card"
      aria-label="Faktura POHODA"
    >
      <header className="order-side-card-header">
        <h3>Faktura POHODA</h3>
        <span className="data-table-secondary">
          {invoice
            ? (pohodaInvoiceStatuses[invoice.status ?? ""] ?? invoice.status)
            : "Nevystavena"}
        </span>
      </header>
      {invoice?.pohodaInvoiceNumber && <p>Číslo: {invoice.pohodaInvoiceNumber}</p>}
      {invoice?.lastError && <p role="alert">Chyba vystavení: {invoice.lastError}</p>}
      {invoice?.pdfFetchLastError && (
        <p role="alert">Chyba stažení PDF: {invoice.pdfFetchLastError}</p>
      )}
      {invoice?.pdfDeliveryLastError && (
        <p role="alert">Chyba odeslání e-mailem: {invoice.pdfDeliveryLastError}</p>
      )}
      {error && <p role="alert">{error}</p>}
      <Button
        variant="contained"
        disabled={disabled || order.total == null}
        onClick={() => {
          if (
            window.confirm(
              `Vystavit/aktualizovat fakturu v POHODĚ pro objednávku ${order.orderNumber}?`,
            )
          )
            save(
              () => adminOrdersPohodaInvoiceExportCreate(order.id),
              "Faktura byla vystavená/aktualizovaná v POHODĚ.",
            );
        }}
      >
        Vystavit fakturu
      </Button>
      <div className="order-side-card-actions">
        <Button
          size="small"
          disabled={disabled || !invoice?.pdfUrl || downloading}
          onClick={() => {
            setDownloading(true);
            setError("");
            void adminOrdersPohodaInvoicePdfRetrieve(order.id, {
              cache: "no-store",
              headers: { Accept: "*/*" },
            })
              .then((blob) => downloadInvoicePdf(blob, order.orderNumber))
              .catch((caught: unknown) =>
                setError(
                  caught instanceof Error ? caught.message : "PDF faktury se nepodařilo stáhnout.",
                ),
              )
              .finally(() => setDownloading(false));
          }}
        >
          Stáhnout PDF
        </Button>
        <Button
          size="small"
          disabled={disabled || invoice?.status !== "ISSUED" || !invoice?.pdfUrl}
          onClick={() => {
            if (window.confirm(`Odeslat fakturu zákazníkovi (${order.customer.email}) e-mailem?`))
              save(
                () => adminOrdersPohodaInvoiceSendEmailCreate(order.id),
                "Faktura byla odeslaná zákazníkovi e-mailem.",
              );
          }}
        >
          Poslat e-mailem
        </Button>
      </div>
      {invoice?.pdfDeliveredAt && (
        <p>Poslední odeslání zákazníkovi: {dateTime(invoice.pdfDeliveredAt)}</p>
      )}
    </Paper>
  );
}
