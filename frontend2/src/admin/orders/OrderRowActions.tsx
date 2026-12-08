import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  TextField,
} from "@mui/material";
import LocalShippingOutlined from "@mui/icons-material/LocalShippingOutlined";
import ReceiptLongOutlined from "@mui/icons-material/ReceiptLongOutlined";
import PictureAsPdfOutlined from "@mui/icons-material/PictureAsPdfOutlined";
import {
  adminOrdersPohodaInvoiceExportCreate,
  adminOrdersPohodaInvoicePdfRetrieve,
  adminOrdersShipmentCreate,
  adminOrdersShipmentLabelRetrieve,
} from "../../api/generated/api";
import type { AdminOrderList } from "../../api/generated/models";
import { ApiError } from "../../api/http";
import { downloadInvoicePdf, downloadLabel } from "./files";
import { clearShipmentAttempt, hasShipmentAttempt, startShipmentAttempt } from "./shipmentAttempt";

function refreshOrders(client: ReturnType<typeof useQueryClient>) {
  void client.invalidateQueries({
    predicate: (query) =>
      query.queryKey[0] === "/api/v1/admin/orders" ||
      query.queryKey[0] === "/api/v1/admin/pohoda-invoices",
  });
}

function ShipmentAction({ order }: { order: AdminOrderList }) {
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [weight, setWeight] = useState("");
  const [validationError, setValidationError] = useState("");
  const [blocked, setBlocked] = useState(() => {
    try {
      return hasShipmentAttempt(order.id);
    } catch {
      return true;
    }
  });
  const hasShipment = !!order.carrierShipmentId;
  const packeta = order.carrier?.code === "PACKETA";
  // Mirrors OrderShipping.tsx's canCreate gate (see that file for why each
  // condition exists) - the list row only has recipientCompatible as a
  // precomputed field instead of the full shipping address.
  const canCreate =
    packeta &&
    order.recipientCompatible &&
    order.status === "PROCESSING" &&
    ["HOME_DELIVERY", "PICKUP_POINT"].includes(order.deliveryType || "") &&
    order.total != null;

  const download = useMutation({
    mutationKey: ["admin-order-label", order.id],
    gcTime: 0,
    retry: false,
    mutationFn: async () => {
      const blob = await adminOrdersShipmentLabelRetrieve(order.id, {
        cache: "no-store",
        headers: { Accept: "*/*" },
      });
      downloadLabel(blob, order.orderNumber);
    },
  });

  const create = useMutation({
    mutationKey: ["admin-order-create-shipment", order.id],
    gcTime: 0,
    retry: false,
    mutationFn: async (weightValue: string) => {
      startShipmentAttempt(order.id);
      try {
        await adminOrdersShipmentCreate(order.id, { weight: weightValue });
        clearShipmentAttempt(order.id);
      } catch (cause) {
        if (
          cause instanceof ApiError &&
          [400, 401, 403, 404, 409, 422, 429].includes(cause.status)
        ) {
          clearShipmentAttempt(order.id);
          setBlocked(false);
        }
        throw cause;
      }
      const blob = await adminOrdersShipmentLabelRetrieve(order.id, {
        cache: "no-store",
        headers: { Accept: "*/*" },
      });
      downloadLabel(blob, order.orderNumber);
    },
    onSuccess: () => {
      setOpen(false);
      setWeight("");
      refreshOrders(client);
    },
  });

  if (hasShipment)
    return (
      <IconButton
        size="small"
        aria-label={`Tisk štítku: ${order.orderNumber}`}
        title="Tisk dopravního štítku"
        disabled={download.isPending}
        onClick={() => download.mutate()}
      >
        <LocalShippingOutlined fontSize="small" />
      </IconButton>
    );

  return (
    <>
      <IconButton
        size="small"
        aria-label={`Tisk štítku: ${order.orderNumber}`}
        title={
          canCreate
            ? "Tisk dopravního štítku"
            : "Zásilku lze založit jen pro Packetu ve výrobě s doručením na adresu/výdejní místo."
        }
        disabled={!canCreate}
        onClick={() => {
          setValidationError("");
          setOpen(true);
        }}
      >
        <LocalShippingOutlined fontSize="small" />
      </IconButton>
      <Dialog open={open} onClose={() => (create.isPending ? undefined : setOpen(false))}>
        <DialogTitle>Vytvořit zásilku u Packety</DialogTitle>
        <DialogContent>
          <p>
            Objednávka {order.orderNumber}. Zadejte skutečnou hmotnost po zabalení; žádný
            automatický odhad.
          </p>
          {blocked && (
            <p role="alert">
              Existuje neověřený pokus o vytvoření zásilky. I když objednávka zatím nemá ID zásilky,
              u Packety už mohla vzniknout - ověřte to podle čísla objednávky přímo tam, než to
              zkusíte znovu.{" "}
              <Button
                size="small"
                onClick={() => {
                  if (
                    !window.confirm(
                      "Ověřili jste přímo u Packety, že zásilka pro tuto objednávku NEVZNIKLA? Nový pokus může jinak vytvořit placený duplikát.",
                    )
                  )
                    return;
                  try {
                    clearShipmentAttempt(order.id);
                    setBlocked(false);
                  } catch {
                    /* Storage unavailable - stays blocked. */
                  }
                }}
              >
                Po ověření povolit nový pokus
              </Button>
            </p>
          )}
          <TextField
            label="Hmotnost (kg)"
            value={weight}
            onChange={(event) => setWeight(event.target.value)}
            disabled={blocked || create.isPending}
            autoFocus
            fullWidth
          />
          {validationError && <p role="alert">{validationError}</p>}
          {create.isError && (
            <p role="alert">Zásilku se nepodařilo založit nebo štítek stáhnout.</p>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={create.isPending} onClick={() => setOpen(false)}>
            Zrušit
          </Button>
          <Button
            variant="contained"
            disabled={blocked || create.isPending}
            onClick={() => {
              const normalized = weight.trim().replace(",", ".");
              if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(normalized) || Number(normalized) <= 0) {
                setValidationError(
                  "Zadejte skutečnou hmotnost 0,001–999,999 kg, nejvýše na tři desetinná místa.",
                );
                return;
              }
              if (
                !window.confirm(
                  `Vytvořit zásilku u Packety pro ${order.orderNumber} (${normalized} kg)? Ověřte adresu, telefon, cenu a případnou dobírku.`,
                )
              )
                return;
              setValidationError("");
              create.mutate(normalized);
            }}
          >
            Vytvořit a stáhnout štítek
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}

function InvoiceAction({ order }: { order: AdminOrderList }) {
  const client = useQueryClient();
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const exportInvoice = useMutation({
    mutationKey: ["admin-order-invoice-export", order.id],
    gcTime: 0,
    retry: false,
    mutationFn: () => adminOrdersPohodaInvoiceExportCreate(order.id),
    onSuccess: () => refreshOrders(client),
  });
  const invoiceTitle = order.pohodaInvoice ? "Překenerovat fakturu" : "Vytvořit fakturu";
  return (
    <span className="orders-invoice-action">
      <IconButton
        size="small"
        aria-label={`${invoiceTitle}: ${order.orderNumber}`}
        title={invoiceTitle}
        disabled={exportInvoice.isPending}
        onClick={() => exportInvoice.mutate()}
      >
        <ReceiptLongOutlined fontSize="small" />
      </IconButton>
      {order.pohodaInvoice?.pdfUrl && (
        <IconButton
          size="small"
          aria-label={`Zobrazit fakturu: ${order.orderNumber}`}
          title="Zobrazit fakturu"
          disabled={downloading}
          onClick={() => {
            setDownloading(true);
            setDownloadError("");
            void adminOrdersPohodaInvoicePdfRetrieve(order.id, {
              cache: "no-store",
              headers: { Accept: "*/*" },
            })
              .then((blob) => downloadInvoicePdf(blob, order.orderNumber))
              .catch(() => setDownloadError("Fakturu se nepodařilo stáhnout."))
              .finally(() => setDownloading(false));
          }}
        >
          <PictureAsPdfOutlined fontSize="small" />
        </IconButton>
      )}
      {(exportInvoice.isError || downloadError) && (
        <span role="alert">{downloadError || "Fakturu se nepodařilo vystavit."}</span>
      )}
    </span>
  );
}

export function OrderRowActions({ order }: { order: AdminOrderList }) {
  return (
    <div className="orders-row-actions">
      <ShipmentAction order={order} />
      <InvoiceAction order={order} />
    </div>
  );
}
