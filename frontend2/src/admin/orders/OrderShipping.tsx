import { useEffect, useState } from "react";
import { Button, Paper, TextField } from "@mui/material";
import {
  adminOrdersPartialUpdate,
  adminOrdersRetrieve,
  adminOrdersShipmentCreate,
  adminOrdersShipmentLabelRetrieve,
  adminOrdersShipmentStatusRetrieve,
  adminOrdersShipmentStatusPartialUpdate,
} from "../../api/generated/api";
import type { AdminOrderDetail } from "../../api/generated/models";
import { ApiError } from "../../api/http";
import { formText } from "../catalog/forms";
import type { SaveOrder } from "./OrderEditor";
import { ShipmentBadge } from "./OrderStatusBadge";
import { dateTime, shipmentStatuses } from "./labels";
import {
  clearShipmentAttempt,
  hasShipmentAttempt,
  shipmentAttemptKey,
  startShipmentAttempt,
} from "./shipmentAttempt";
import { downloadLabel } from "./files";

function initialBlocked(id: string) {
  try {
    return hasShipmentAttempt(id);
  } catch {
    return true;
  }
}
const shipmentSequence = [
  "CREATED",
  "LABEL_PRINTED",
  "HANDED_OVER",
  "IN_TRANSIT",
  "DELIVERED",
  "RETURNED",
];
export function OrderShipping({
  order,
  disabled,
  save,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const [blocked, setBlocked] = useState(() => initialBlocked(order.id));
  const [error, setError] = useState("");
  useEffect(() => {
    if (order.carrierShipmentId) {
      try {
        clearShipmentAttempt(order.id);
        setBlocked(false);
      } catch {
        /* Known carrier ID still prevents another creation. */
      }
    }
  }, [order.id, order.carrierShipmentId]);
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.key === shipmentAttemptKey(order.id) || event.key === null)
        setBlocked(initialBlocked(order.id));
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [order.id]);
  const hasShipment = !!order.carrierShipmentId;
  const packeta = order.carrier?.code === "PACKETA";
  const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("cs");
  const recipientCompatible =
    normalize(order.shipping.fullName) ===
      normalize(`${order.customer.firstName ?? ""} ${order.customer.lastName ?? ""}`) &&
    normalize(order.shipping.companyName ?? "") === normalize(order.customer.companyName ?? "");
  // Creating a carrier packet is only offered once the operator put the order into production.
  const canCreate =
    packeta &&
    recipientCompatible &&
    order.status === "PROCESSING" &&
    ["HOME_DELIVERY", "PICKUP_POINT"].includes(order.deliveryType || "") &&
    order.total != null;
  // Pinpoints which exact condition is blocking creation instead of always
  // showing one generic paragraph - the operator usually only needs to know
  // the one reason that actually applies to this order.
  const blockedReason = canCreate
    ? ""
    : order.deliveryType === "PERSONAL_PICKUP"
      ? "Osobní odběr – zásilku u Packety nelze vytvořit. API zakládá jen Packetu na adresu či výdejní místo u oceněné objednávky ve výrobě."
      : !packeta
        ? "Dopravce není Packeta – API zakládá zásilku jen u Packety."
        : order.status !== "PROCESSING"
          ? "Zásilku lze založit, až jakmile je objednávka ve výrobě."
          : order.total == null
            ? "Objednávka ještě není oceněná."
            : "";
  const rank = shipmentSequence.indexOf(order.shipmentStatus || "CREATED");
  const transitions =
    rank >= 0 && ["PROCESSING", "SHIPPED", "DELIVERED"].includes(order.status || "")
      ? shipmentSequence.filter(
          (value, index) => index > rank && (value !== "RETURNED" || rank >= 2),
        )
      : [];
  const fresh = () => adminOrdersRetrieve(order.id, { cache: "no-store" });
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-side-card"
      aria-label="Expedice"
    >
      <header className="order-side-card-header">
        <h3>Expedice</h3>
        <ShipmentBadge order={order} />
      </header>
      {order.deliveryType === "PICKUP_POINT" && (
        <p className="order-shipping-note">
          Výdejní místo{order.pickupPointId && ` · ID ${order.pickupPointId}`}
          <br />
          <strong>{order.pickupPointName || "Název místa není uveden"}</strong>
        </p>
      )}
      {hasShipment && (
        <p>
          Dopravce: {order.carrier?.name ?? "není nastaven"} · ID u dopravce:{" "}
          {order.carrierShipmentId}
        </p>
      )}
      {!hasShipment && blockedReason && <p className="order-shipping-note">{blockedReason}</p>}
      {!hasShipment && !canCreate && !blockedReason && (
        <p role="alert">
          Příjemce nebo firma v doručovací adrese se liší od kontaktu zákazníka. Současný backend
          předává Packetě jméno a firmu zákazníka, nikoli odlišného příjemce. Vytvoření přes toto
          API je proto blokované; zásilku vyřešte přímo u dopravce.
        </p>
      )}
      {!hasShipment && blocked && (
        <p role="alert">
          Existuje neověřený pokus o vytvoření zásilky. I když objednávka zatím nemá ID zásilky, u
          Packety už mohla vzniknout. Ověřte ji podle čísla objednávky v administraci Packety.{" "}
          <Button
            size="small"
            disabled={disabled}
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
                setError("");
              } catch {
                setError("Úložiště prohlížeče není dostupné; vytvoření zásilky zůstává blokované.");
              }
            }}
          >
            Po ověření povolit nový pokus
          </Button>
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {!hasShipment && order.deliveryType !== "PERSONAL_PICKUP" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (disabled || !canCreate || blocked) return;
            const weight = formText(new FormData(event.currentTarget), "weight")
              .trim()
              .replace(",", ".");
            if (!/^\d{1,3}(?:\.\d{1,3})?$/.test(weight) || Number(weight) <= 0) {
              setError(
                "Zadejte skutečnou hmotnost 0,001–999,999 kg, nejvýše na tři desetinná místa.",
              );
              return;
            }
            if (
              !window.confirm(
                `Vytvořit zásilku u Packety pro ${order.orderNumber} (${weight} kg)? Ověřte adresu, telefon, cenu a případnou dobírku.`,
              )
            )
              return;
            try {
              startShipmentAttempt(order.id);
              setBlocked(true);
              setError("");
            } catch {
              setBlocked(true);
              setError(
                "Pokus nelze bezpečně uložit nebo už existuje. Vytvoření je blokované; ověřte původní zásilku.",
              );
              return;
            }
            save(async () => {
              try {
                const updated = await adminOrdersShipmentCreate(order.id, { weight });
                if (!updated.carrierShipmentId) throw new Error("Missing carrier shipment ID");
                try {
                  clearShipmentAttempt(order.id);
                } catch {
                  /* Known ID prevents retry. */
                }
                return updated;
              } catch (error) {
                // 5xx / network may follow a successful carrier call. Never unlock on refresh alone.
                if (
                  error instanceof ApiError &&
                  [400, 401, 403, 404, 409, 422, 429].includes(error.status)
                ) {
                  try {
                    clearShipmentAttempt(order.id);
                    setBlocked(false);
                  } catch {
                    /* Fail closed. */
                  }
                }
                throw error;
              }
            }, "Zásilka byla založená u dopravce. Stav objednávky se tím nemění.");
          }}
        >
          <TextField
            label="Hmotnost zásilky (kg)"
            name="weight"
            required
            disabled={disabled || !canCreate || blocked}
            helperText="Skutečná hmotnost po zabalení; žádný automatický odhad."
            slotProps={{ htmlInput: { inputMode: "decimal" } }}
          />
          <Button type="submit" variant="contained" disabled={disabled || !canCreate || blocked}>
            Vytvořit zásilku u Packety
          </Button>
        </form>
      )}
      {(hasShipment || order.deliveryType !== "PERSONAL_PICKUP") && (
        <div className="order-side-card-actions">
          <Button
            size="small"
            disabled={disabled || !hasShipment || !packeta || order.shipmentStatus === "CANCELLED"}
            onClick={() =>
              save(async () => {
                const blob = await adminOrdersShipmentLabelRetrieve(order.id, {
                  cache: "no-store",
                  headers: { Accept: "*/*" },
                });
                downloadLabel(blob, order.orderNumber);
                return fresh();
              }, "PDF štítek byl předán ke stažení. Stav zásilky byl znovu načtený.")
            }
          >
            PDF štítek
          </Button>
          <Button
            size="small"
            disabled={disabled || !hasShipment || !packeta}
            onClick={() =>
              save(async () => {
                setError("");
                try {
                  return await adminOrdersShipmentStatusRetrieve(order.id, { cache: "no-store" });
                } catch (failure) {
                  setError(
                    failure instanceof ApiError
                      ? failure.message
                      : "Stav zásilky se nepodařilo ověřit.",
                  );
                  throw failure;
                }
              }, "Stav zásilky byl ověřen u Packety. Stav objednávky se tím nemění.")
            }
          >
            Ověřit stav
          </Button>
        </div>
      )}
      {hasShipment && order.carrierCheckedAt && (
        <div role="status" className="order-shipping-note">
          <strong>Zásilkovna</strong> · {order.carrierStatusText}
          <br />
          <small>Ověřeno {dateTime(order.carrierCheckedAt)}</small>
        </div>
      )}
      {!!transitions.length && (
        <div>
          <h4>Ruční evidence zásilky</h4>
          <div className="order-side-card-actions">
            {transitions.map((shipmentStatus) => (
              <Button
                key={shipmentStatus}
                size="small"
                disabled={disabled}
                onClick={() => {
                  if (
                    window.confirm(
                      `Evidovat zásilku jako „${shipmentStatuses[shipmentStatus]}“? Nevolá se tím dopravce ani neposílá e-mail.`,
                    )
                  )
                    save(
                      () => adminOrdersShipmentStatusPartialUpdate(order.id, { shipmentStatus }),
                      "Stav zásilky byl uložený; stav objednávky se nezměnil.",
                    );
                }}
              >
                {shipmentStatuses[shipmentStatus]}
              </Button>
            ))}
          </div>
        </div>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled) return;
          const trackingNumber = formText(
            new FormData(event.currentTarget),
            "trackingNumber",
          ).trim();
          save(
            () => adminOrdersPartialUpdate(order.id, { trackingNumber }),
            "Sledovací číslo bylo uložené.",
          );
        }}
      >
        <TextField
          key={order.trackingNumber}
          label="Sledovací číslo"
          name="trackingNumber"
          size="small"
          disabled={disabled}
          defaultValue={order.trackingNumber}
          slotProps={{ htmlInput: { maxLength: 100 } }}
        />
        <Button type="submit" variant="outlined" size="small" disabled={disabled}>
          Uložit
        </Button>
      </form>
    </Paper>
  );
}
