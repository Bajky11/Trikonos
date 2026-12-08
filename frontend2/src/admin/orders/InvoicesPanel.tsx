import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button, MenuItem, Paper, TableCell, TableRow, TextField } from "@mui/material";
import {
  adminOrdersPohodaInvoiceExportCreate,
  adminOrdersPohodaInvoicePdfRetrieve,
  adminOrdersPohodaInvoiceSendEmailCreate,
  useAdminPohodaInvoicesList,
} from "../../api/generated/api";
import { AdminSectionHeader } from "../AdminSectionHeader";
import { CatalogFeedback } from "../../components/Products";
import { catalogError } from "../catalog/forms";
import { DataTable } from "../../components/DataTable";
import { money } from "../../data/catalog";
import { downloadInvoicePdf } from "./files";
import { dateTime, pohodaInvoiceStatuses } from "./labels";

export function InvoicesPanel() {
  const client = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [downloadingId, setDownloadingId] = useState("");
  const [rowError, setRowError] = useState("");
  const status = params.get("status") || "";
  const number = Number(params.get("page") || 1);
  const page = Number.isSafeInteger(number) && number > 0 ? number : 1;
  const change = (key: string, value: string) =>
    setParams((current) => {
      const next = new URLSearchParams(current);
      next.delete("page");
      if (value) next.set(key, value);
      else next.delete(key);
      return next;
    });
  const invoices = useAdminPohodaInvoicesList(
    { page, pageSize: 20, q: params.get("q") || undefined, status: status || undefined },
    { query: { retry: false, refetchOnWindowFocus: false, staleTime: 0 }, request: { cache: "no-store" } },
  );
  const refresh = () => {
    void client.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] === "/api/v1/admin/pohoda-invoices" ||
        query.queryKey[0] === "/api/v1/admin/orders",
    });
  };
  const exportInvoice = useMutation({
    mutationKey: ["admin-pohoda-invoice-export"],
    gcTime: 0,
    retry: false,
    mutationFn: (orderId: string) => adminOrdersPohodaInvoiceExportCreate(orderId),
    onSuccess: refresh,
  });
  const sendEmail = useMutation({
    mutationKey: ["admin-pohoda-invoice-send-email"],
    gcTime: 0,
    retry: false,
    mutationFn: (orderId: string) => adminOrdersPohodaInvoiceSendEmailCreate(orderId),
    onSuccess: refresh,
  });
  return (
    <Paper className="admin-panel" variant="outlined">
      <AdminSectionHeader
        title="Faktury"
        search={{ label: "Hledání faktur", value: params.get("q") || "", onChange: (value) => change("q", value) }}
      />
      <div className="admin-catalog-toolbar dictionary-toolbar">
        <TextField label="Stav faktury" select value={status} onChange={(event) => change("status", event.target.value)}>
          <MenuItem value="">Všechny stavy</MenuItem>
          {Object.entries(pohodaInvoiceStatuses)
            .filter(([value]) => value !== "SUPERSEDED")
            .map(([value, label]) => (
              <MenuItem key={value} value={value}>
                {label}
              </MenuItem>
            ))}
        </TextField>
      </div>
      {rowError && <p role="alert">{rowError}</p>}
      {exportInvoice.isError && <p role="alert">{catalogError(exportInvoice.error)}</p>}
      {sendEmail.isError && <p role="alert">{catalogError(sendEmail.error)}</p>}
      {!invoices.isSuccess && <CatalogFeedback query={invoices} label="Faktury" />}
      {invoices.isSuccess && (
        <DataTable
          label="Faktury"
          columns={[
            { label: "Objednávka", compact: true },
            { label: "Zákazník", minWidth: 180 },
            { label: "Vytvořeno", compact: true },
            { label: "Číslo faktury", compact: true },
            { label: "Částka", align: "right", compact: true },
            { label: "Stav", compact: true },
            { label: "Akce", align: "right", minWidth: 280 },
          ]}
          page={page}
          pageCount={Math.ceil(invoices.data.count / 20)}
          paginationLabel="Stránkování faktur"
          onPageChange={(value) =>
            setParams((current) => {
              const next = new URLSearchParams(current);
              next.set("page", String(value));
              return next;
            })
          }
          empty={!invoices.data.results.length ? "Žádná faktura neodpovídá hledání." : undefined}
        >
          {invoices.data.results.map((invoice) => {
            const busy =
              downloadingId === invoice.orderId ||
              (exportInvoice.isPending && exportInvoice.variables === invoice.orderId) ||
              (sendEmail.isPending && sendEmail.variables === invoice.orderId);
            return (
              <TableRow key={invoice.id}>
                <TableCell component="th" scope="row">
                  <Link className="data-table-nowrap" to={`/admin/objednavky/${invoice.orderId}`}>
                    {invoice.orderNumber}
                  </Link>
                </TableCell>
                <TableCell className="data-table-wrap">
                  {[invoice.customerFirstName, invoice.customerLastName].filter(Boolean).join(" ") || "—"}
                  <span className="data-table-secondary">{invoice.customerEmail}</span>
                </TableCell>
                <TableCell className="data-table-nowrap">{dateTime(invoice.createdAt)}</TableCell>
                <TableCell className="data-table-nowrap">{invoice.pohodaInvoiceNumber || "—"}</TableCell>
                <TableCell align="right" className="data-table-nowrap">
                  {money(invoice.totalAmount / 100)}
                </TableCell>
                <TableCell>
                  {pohodaInvoiceStatuses[invoice.status ?? ""] ?? invoice.status}
                  {invoice.lastError && <span className="data-table-secondary">{invoice.lastError}</span>}
                </TableCell>
                <TableCell align="right">
                  <Button
                    size="small"
                    disabled={busy}
                    onClick={() => {
                      setRowError("");
                      exportInvoice.mutate(invoice.orderId);
                    }}
                  >
                    {invoice.status === "ISSUED" ? "Aktualizovat" : "Vystavit"}
                  </Button>
                  <Button
                    size="small"
                    disabled={busy || !invoice.hasPdf}
                    onClick={() => {
                      setDownloadingId(invoice.orderId);
                      setRowError("");
                      void adminOrdersPohodaInvoicePdfRetrieve(invoice.orderId, {
                        cache: "no-store",
                        headers: { Accept: "*/*" },
                      })
                        .then((blob) => downloadInvoicePdf(blob, invoice.orderNumber))
                        .catch((caught: unknown) => setRowError(catalogError(caught)))
                        .finally(() => setDownloadingId(""));
                    }}
                  >
                    Stáhnout PDF
                  </Button>
                  <Button
                    size="small"
                    disabled={busy || invoice.status !== "ISSUED" || !invoice.hasPdf}
                    onClick={() => {
                      if (window.confirm(`Odeslat fakturu zákazníkovi (${invoice.customerEmail}) e-mailem?`)) {
                        setRowError("");
                        sendEmail.mutate(invoice.orderId);
                      }
                    }}
                  >
                    Poslat e-mailem
                  </Button>
                </TableCell>
              </TableRow>
            );
          })}
        </DataTable>
      )}
    </Paper>
  );
}
