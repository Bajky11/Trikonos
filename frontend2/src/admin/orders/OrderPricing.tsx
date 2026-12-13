import { useState } from "react";
import { Button, Paper, TextField } from "@mui/material";
import {
  adminOrdersItemsPartialUpdate,
  adminOrdersShippingCostUpdate,
  adminOrdersShippingCostDestroy,
} from "../../api/generated/api";
import type { AdminOrderDetail, AdminOrderItem } from "../../api/generated/models";
import { DesignPreviews, DesignThumbnail } from "./DesignPreviews";
import { money } from "../../data/catalog";
import { formText, parsePrice } from "../catalog/forms";
import type { SaveOrder } from "./OrderEditor";

export const amount = (value: number | null | undefined) =>
  value == null ? "K nacenění" : money(value / 100);

type PricingProps = { order: AdminOrderDetail; disabled: boolean; save: SaveOrder };
type Items = readonly AdminOrderItem[];
const pieces = (items: Items) => items.reduce((sum, item) => sum + (item.quantity ?? 1), 0);
const total = (items: Items) =>
  amount(
    items.some((item) => item.unitPrice == null)
      ? null
      : items.reduce((sum, item) => sum + (item.quantity ?? 1) * (item.unitPrice ?? 0), 0),
  );
const nameOf = (item: AdminOrderItem) => item.motif?.name ?? "Vlastní potisk";
const count = (value: number, one: string, few: string, many: string) =>
  value + " " + (value === 1 ? one : value < 5 ? few : many);
function designKey(item: AdminOrderItem) {
  if (item.motif) return item.motif.id;
  if (!item.placements.length) return item.id;
  return JSON.stringify([
    item.productType.id,
    item.cut.id,
    item.color.id,
    item.customText,
    item.placements.map(({ printArea, url, x, y, width, height, rotationDeg }) => [
      printArea.id,
      url,
      x,
      y,
      width,
      height,
      rotationDeg,
    ]),
  ]);
}
function Color({ item }: { item: AdminOrderItem }) {
  return (
    <>
      <i className="order-swatch" style={{ backgroundColor: item.color.hexValue }} />
      {item.color.name}
    </>
  );
}
function Variant({ item, order, disabled, save }: PricingProps & { item: AdminOrderItem }) {
  const [error, setError] = useState("");
  const formId = "price-" + item.id;
  const locked = disabled || order.isLocked;
  const status = item.productionStatus;
  return (
    <tr>
      <td>
        {item.productType.name} · {item.cut.name}
      </td>
      <td>
        <Color item={item} />
      </td>
      <td>
        <span className="order-chip">{item.size}</span>
      </td>
      <td>
        <input
          aria-label="Počet kusů"
          disabled={locked}
          form={formId}
          name="quantity"
          type="number"
          min={1}
          max={500}
          defaultValue={item.quantity}
          required
        />
      </td>
      <td>
        <input
          aria-label="Cena za kus (Kč)"
          disabled={locked}
          form={formId}
          name="unitPrice"
          inputMode="decimal"
          defaultValue={item.unitPrice == null ? "" : (item.unitPrice / 100).toFixed(2)}
        />
      </td>
      <td>
        <strong>{total([item])}</strong>
      </td>
      <td>
        <span
          className="orders-status"
          data-tone={
            status === "DONE" ? "success" : status === "IN_PROGRESS" ? "warning" : undefined
          }
        >
          {{ WAITING: "Nezahájeno", IN_PROGRESS: "Vyrábím", DONE: "Hotovo" }[status] ?? "—"}
        </span>
      </td>
      <td>
        <form
          id={formId}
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
              setError("Zadejte nezápornou cenu s nejvýše dvěma desetinnými místy a počet 1–500.");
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
          <Button
            type="submit"
            variant="outlined"
            disabled={locked}
            size="small"
            aria-label="Uložit cenu a kusy"
          >
            Uložit
          </Button>
          {error && <p role="alert">{error}</p>}
        </form>
      </td>
    </tr>
  );
}
export function OrderPricing(props: PricingProps) {
  const { order, disabled, save } = props;
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const grouped = new Map<string, AdminOrderItem[]>();
  for (const item of order.items) {
    const key = designKey(item);
    const group = grouped.get(key);
    if (group) group.push(item);
    else grouped.set(key, [item]);
  }
  const designs = [...grouped.values()];
  const groups = all ? order.items.map((item) => [item]) : designs;
  return (
    <>
      <Paper
        variant="outlined"
        className="admin-panel order-items-card"
        component="section"
        aria-label="Položky a nacenění"
      >
        <header className="design-overview">
          <h2>Položky</h2>
          <span>
            {count(designs.length, "design", "designy", "designů")} ·{" "}
            {count(order.items.length, "varianta", "varianty", "variant")} · {pieces(order.items)}{" "}
            ks
          </span>
          <div>
            {["Podle designu", "Všechny položky"].map((label, index) => (
              <button
                type="button"
                key={label}
                aria-pressed={all === Boolean(index)}
                onClick={() => setAll(Boolean(index))}
              >
                {label}
              </button>
            ))}
          </div>
        </header>
        <div className="order-design-grid">
          {groups.map((items) => {
            const item = items[0]!;
            return (
              <a key={item.id} className="design-tile" href={"#design-" + item.id}>
                <DesignThumbnail item={item} />
                <span>
                  <strong>{nameOf(item)}</strong>
                  <small>
                    {count(items.length, "varianta", "varianty", "variant")} · {pieces(items)} ks
                  </small>
                </span>
                <strong>{total(items)}</strong>
              </a>
            );
          })}
        </div>
      </Paper>
      {groups.map((items, index) => {
        const item = items[0]!;
        const colors = new Map(items.map((row) => [row.color.id, row]));
        const sides = new Set(item.placements.map((placement) => placement.printArea.id)).size;
        const motifs = item.placements.length || (item.motif ? 1 : 0);
        return (
          <Paper
            variant="outlined"
            component="section"
            className="admin-panel order-design"
            key={item.id}
            id={"design-" + item.id}
            aria-label={item.itemLabel}
          >
            <div className="order-item-heading">
              <div>
                <small>
                  {all ? "Položka" : "Design"} {index + 1} z {groups.length} ·{" "}
                  {item.motif ? "Katalogový motiv" : "Vlastní potisk"}
                </small>
                <h3>
                  {item.motif
                    ? item.motif.name
                    : [nameOf(item), item.productType.name, item.cut.name, item.color.name].join(
                        " / ",
                      )}
                </h3>
                <div className="order-chip-row">
                  <span className="order-chip">
                    {[...new Set(items.map((row) => row.cut.name))].join(" a ")}
                  </span>
                  {[...colors.values()].map((row) => (
                    <span className="order-chip" key={row.color.id}>
                      <Color item={row} />
                    </span>
                  ))}
                  {motifs > 0 && (
                    <span className="order-chip print-chip">
                      {sides > 1
                        ? "Potisk na " + sides + " stranách"
                        : item.motif
                          ? "Katalogový potisk"
                          : item.placements[0]?.printArea.name}{" "}
                      · {count(motifs, "motiv", "motivy", "motivů")}
                    </span>
                  )}
                </div>
                {item.customText && <p>{item.customText}</p>}
              </div>
              <div className="order-item-price">
                <strong>{total(items)}</strong>
                <span>
                  {pieces(items)} ks · {count(items.length, "varianta", "varianty", "variant")}
                </span>
              </div>
            </div>
            <DesignPreviews items={items} />
            <div className="design-pricing">
              <h4>Varianty, kusy a cena</h4>
              <div className="variant-scroll">
                <table>
                  <thead>
                    <tr>
                      {["Oděv", "Barva", "Velikost", "Kusy", "Kč / ks", "Celkem", "Výroba", ""].map(
                        (label) => (
                          <th key={label}>{label}</th>
                        ),
                      )}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row) => (
                      <Variant key={row.id + order.updatedAt} item={row} {...props} />
                    ))}
                  </tbody>
                </table>
              </div>
              <small>Prázdné = neoceněno, 0 = zdarma.</small>
            </div>
          </Paper>
        );
      })}
      <Paper variant="outlined" className="admin-panel order-items-card">
        <p className="order-summary-row">
          <span>Mezisoučet ({pieces(order.items)} ks)</span>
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
                if (
                  window.confirm("Zrušit ruční cenu a přepočítat dopravu podle aktuálního ceníku?")
                )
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
    </>
  );
}
