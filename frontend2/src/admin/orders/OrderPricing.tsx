import { useState } from "react";
import { Button, Paper, TextField } from "@mui/material";
import {
  adminOrdersItemsPartialUpdate,
  adminOrdersShippingCostUpdate,
  adminOrdersShippingCostDestroy,
  useCatalogOptionsRetrieve,
} from "../../api/generated/api";
import type { AdminOrderDetail, AdminOrderItem, AdminPlacement } from "../../api/generated/models";
import { apiBaseUrl } from "../../api/http";
import { findGarmentMockup, money } from "../../data/catalog";
import { formText, parsePrice } from "../catalog/forms";
import { GarmentLayer, garmentViewBox } from "../../components/GarmentPreview";
import { previewArea, previewScale } from "../../components/designGeometry";
import type { SaveOrder } from "./OrderEditor";

export const amount = (value: number | null | undefined) =>
  value == null ? "K nacenění" : money(value / 100);
function assetUrl(value: string) {
  try {
    const url = new URL(value, apiBaseUrl);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}
// Placements sharing one print area (e.g. two motifs on the front) are one
// view of the garment and must render together, not as separate shirts.
function PlacementGroupPreview({
  item,
  placements,
  background,
}: {
  item: AdminOrderItem;
  placements: AdminPlacement[];
  background?: string;
}) {
  const { widthMm, heightMm, xMm, yMm } = placements[0]!.printArea;
  const scale = previewScale([{ widthMm, heightMm }]);
  const area = previewArea(widthMm, heightMm, scale, xMm, yMm);
  return (
    <svg
      className="order-placement-canvas"
      viewBox={garmentViewBox}
      role="img"
      aria-label={`${item.itemLabel} – ${placements[0]!.printArea.name}`}
    >
      <GarmentLayer color={item.color?.hexValue} background={background} />
      {placements.map(
        (placement) =>
          assetUrl(placement.url) && (
            <image
              key={placement.id}
              href={assetUrl(placement.url)}
              x={area.x + ((placement.x ?? 0) / widthMm) * area.width}
              y={area.y + ((placement.y ?? 0) / heightMm) * area.height}
              width={(placement.width / widthMm) * area.width}
              height={(placement.height / heightMm) * area.height}
              preserveAspectRatio="xMidYMid meet"
            />
          ),
      )}
    </svg>
  );
}
function Item({
  item,
  order,
  disabled,
  save,
}: {
  item: AdminOrderItem;
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const [error, setError] = useState("");
  const lineTotal = amount(
    item.unitPrice == null || item.quantity == null ? null : item.unitPrice * item.quantity,
  );
  const options = useCatalogOptionsRetrieve();
  const backgroundFor = (printAreaId: string) =>
    findGarmentMockup(options.data?.garmentMockups, item.productType.id, item.cut.id, printAreaId);
  const placementGroups = Object.values(
    item.placements.reduce<Record<string, AdminPlacement[]>>((groups, placement) => {
      (groups[placement.printArea.id] ??= []).push(placement);
      return groups;
    }, {}),
  );
  return (
    <section className="order-item" aria-label={item.itemLabel}>
      <div className="order-item-heading">
        <div>
          <h3>{item.itemLabel}</h3>
          <p className="order-chip-row">
            {[item.cut?.name, item.color?.name, item.size].filter(Boolean).map((label) => (
              <span key={label} className="order-chip">
                {label}
              </span>
            ))}
          </p>
          {item.customText && <p>{item.customText}</p>}
        </div>
        <div className="order-item-price">
          <strong>{lineTotal}</strong>
          <span className="data-table-secondary">
            {item.quantity} ks × {amount(item.unitPrice)}
          </span>
        </div>
      </div>
      <div className="order-item-body">
        <div className="order-item-media">
          {placementGroups.length > 1 && (
            <p className="order-garment-note">
              1 ks oblečení, potisk na {placementGroups.length} stranách/plochách:
            </p>
          )}
          <div className="order-garment-views">
            {placementGroups.map((group) => (
              <div key={group[0]!.printArea.id} className="order-placement-thumb">
                <PlacementGroupPreview
                  item={item}
                  placements={group}
                  background={backgroundFor(group[0]!.printArea.id)}
                />
                <p className="data-table-secondary">
                  {group[0]!.printArea.name}
                  {group.length > 1 ? ` – ${group.length} motivy: ` : " · "}
                  {group
                    .map((placement) => `${placement.width} × ${placement.height} mm`)
                    .join(", ")}
                </p>
                {group.map(
                  (placement) =>
                    assetUrl(placement.url) && (
                      <a
                        key={placement.id}
                        href={assetUrl(placement.url)}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Zobrazit podklad
                        {group.length > 1 ? ` (${placement.width} × ${placement.height} mm)` : ""}
                      </a>
                    ),
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="order-item-fields">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (disabled || order.isLocked) return;
              const data = new FormData(event.currentTarget),
                value = formText(data, "unitPrice").trim();
              const unitPrice = value ? parsePrice(value) : null,
                quantity = Number(formText(data, "quantity"));
              if (
                (value && unitPrice === null) ||
                !Number.isInteger(quantity) ||
                quantity < 1 ||
                quantity > 500
              ) {
                setError(
                  "Zadejte nezápornou cenu s nejvýše dvěma desetinnými místy a počet 1–500.",
                );
                return;
              }
              setError("");
              if (
                unitPrice === null &&
                !window.confirm(
                  "Vrátit položku do stavu bez ceny? Celková cena přestane být stanovená.",
                )
              )
                return;
              save(
                () =>
                  adminOrdersItemsPartialUpdate(order.id, item.id, {
                    unitPrice,
                    quantity,
                  }),
                "Cena a množství byly uložené; případné předchozí potvrzení bylo zrušené.",
              );
            }}
          >
            <fieldset className="order-sub-card" disabled={disabled || order.isLocked}>
              <legend>Nacenění</legend>
              <TextField
                label="Cena za kus (Kč)"
                name="unitPrice"
                size="small"
                defaultValue={item.unitPrice == null ? "" : (item.unitPrice / 100).toFixed(2)}
                slotProps={{ htmlInput: { inputMode: "decimal" } }}
              />
              <TextField
                label="Počet kusů"
                name="quantity"
                size="small"
                type="number"
                defaultValue={item.quantity}
                required
                slotProps={{ htmlInput: { min: 1, max: 500, step: 1 } }}
              />
              <Button type="submit" size="small">
                Uložit cenu
              </Button>
              <p className="data-table-secondary">Prázdné = neoceněno, 0 = zdarma.</p>
              {error && <p role="alert">{error}</p>}
            </fieldset>
          </form>
        </div>
      </div>
    </section>
  );
}
export function OrderPricing({
  order,
  disabled,
  save,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const [error, setError] = useState("");
  return (
    <Paper
      component="section"
      variant="outlined"
      className="admin-panel order-items-card"
      aria-label="Položky a nacenění"
    >
      <header className="order-side-card-header">
        <h2>Položky a nacenění</h2>
        <span className="data-table-secondary">
          {order.items.length} {order.items.length === 1 ? "položka" : "položky"}
        </span>
      </header>
      {order.items.map((item) => (
        <Item
          key={`${item.id}-${order.updatedAt}`}
          item={item}
          order={order}
          disabled={disabled}
          save={save}
        />
      ))}
      <p className="order-summary-row">
        <span>Mezisoučet</span>
        <strong>{amount(order.subtotal)}</strong>
      </p>
      <form
        key={order.updatedAt}
        className="order-summary-row order-shipping-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (disabled || order.isLocked) return;
          const price = parsePrice(formText(new FormData(event.currentTarget), "shippingCost"));
          if (price === null) {
            setError("Zadejte nezápornou cenu dopravy s nejvýše dvěma desetinnými místy.");
            return;
          }
          setError("");
          save(
            () => adminOrdersShippingCostUpdate(order.id, { shippingCost: price }),
            "Ruční cena dopravy byla uložená; potvrzení je potřeba obnovit.",
          );
        }}
      >
        <span>Doprava ({order.shippingCostManual ? "ruční cena" : "automatická cena"})</span>
        <fieldset disabled={disabled || order.isLocked}>
          <TextField
            label="Cena dopravy (Kč)"
            name="shippingCost"
            size="small"
            defaultValue={order.shippingCost == null ? "" : (order.shippingCost / 100).toFixed(2)}
            required
            slotProps={{ htmlInput: { inputMode: "decimal" } }}
          />
          <Button type="submit" size="small">
            Nastavit ručně
          </Button>
          <Button
            type="button"
            size="small"
            disabled={disabled || order.isLocked || !order.shippingCostManual}
            onClick={() => {
              if (window.confirm("Zrušit ruční cenu a přepočítat dopravu podle aktuálního ceníku?"))
                save(
                  () => adminOrdersShippingCostDestroy(order.id),
                  "Doprava byla přepočítaná podle ceníku.",
                );
            }}
          >
            Vrátit automatickou
          </Button>
        </fieldset>
      </form>
      {error && <p role="alert">{error}</p>}
      <p className="order-summary-row order-summary-total">
        <span>Celkem</span>
        <strong>{amount(order.total)}</strong>
      </p>
    </Paper>
  );
}
