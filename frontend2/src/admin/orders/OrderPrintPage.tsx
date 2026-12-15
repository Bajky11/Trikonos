import { Link, useParams } from "react-router-dom";
import { useState } from "react";
import { Button } from "@mui/material";
import { useAdminOrdersPrintSheetRetrieve } from "../../api/generated/api";
import { CatalogFeedback } from "../../components/Products";
import { amount } from "./OrderPricing";
import { PrintDesignPreviews } from "./DesignPreviews";
import "./OrderPrintPage.css";
import { deliveryTypes, orderStatuses, paymentMethods, paymentStatusLabels } from "./labels";

export function OrderPrintPage() {
  const { orderId = "" } = useParams();
  const [imageFailed, setImageFailed] = useState(false);
  const query = useAdminOrdersPrintSheetRetrieve(orderId, {
    query: { retry: false, refetchOnWindowFocus: false, staleTime: 0 },
    request: { cache: "no-store" },
  });
  const order = query.data;
  const pieces = order?.items.reduce((sum, item) => sum + (item.quantity ?? 1), 0);
  return (
    <main className="shell page-main order-print-sheet">
      <div className="print-controls">
        <Button component={Link} to={`/admin/objednavky/${orderId}`}>
          Zpět na detail objednávky
        </Button>
        <Button
          variant="contained"
          disabled={!query.isSuccess || query.isFetching}
          onClick={() => window.print()}
        >
          Vytisknout výrobní list
        </Button>
        <p>
          Před tiskem ověřte aktuálnost a načtení podkladů. Podklady jsou ilustrace rozmístění, ne
          tisk v měřítku 1:1.
        </p>
      </div>
      <CatalogFeedback query={query} label="Výrobní list" />
      {imageFailed && (
        <p role="alert" className="print-controls">
          Některý podklad se nepodařilo zobrazit. Před tiskem zkontrolujte podklady v detailu
          objednávky.
        </p>
      )}
      {order && (
        <article className="work-sheet" onErrorCapture={() => setImageFailed(true)}>
          <header className="sheet-heading">
            <div>
              <h1>Výrobní list — {order.orderNumber}</h1>
              <div>
                {new Date(order.createdAt).toLocaleString("cs-CZ", {
                  dateStyle: "medium",
                  timeStyle: "short",
                  timeZone: "Europe/Prague",
                })}{" "}
                · {orderStatuses[order.status || ""] ?? order.status}
              </div>
            </div>
            <img src="/assets/logo-main.png" alt="Trikonoš" />
          </header>
          <div className="sheet-summary">
            <section>
              <h2>Zákazník</h2>
              <strong>
                {order.customer.firstName} {order.customer.lastName}
              </strong>
              <div>{order.customer.phone}</div>
              <div>{order.customer.email}</div>
            </section>
            <section>
              <h2>Doručení</h2>
              <strong>
                {[deliveryTypes[order.deliveryType || ""] ?? "Neurčeno", order.carrier?.name]
                  .filter(Boolean)
                  .join(" · ")}
              </strong>
              {order.pickupPointName && <div>{order.pickupPointName}</div>}
              <div>
                {[order.shipping.fullName, order.shipping.companyName].filter(Boolean).join(", ")}
              </div>
              <div>
                {[
                  order.shipping.street,
                  [order.shipping.zip, order.shipping.city].filter(Boolean).join(" "),
                  order.shipping.country,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </div>
            </section>
            <section>
              <h2>Platba</h2>
              <strong>{amount(order.total)}</strong>
              <div>{paymentMethods[order.paymentMethod || ""] ?? "Neurčena"}</div>
              {order.paymentStatus && order.paymentMethod !== "CASH_ON_DELIVERY" && (
                <div>{paymentStatusLabels(order.paymentMethod)[order.paymentStatus]}</div>
              )}
            </section>
          </div>
          {order.note && (
            <p className="sheet-note">
              <b>Poznámka</b> {order.note}
            </p>
          )}
          <div className="sheet-total">
            <h2>Položky k výrobě</h2>
            <strong>Celkem {pieces} ks</strong>
          </div>
          {order.items.map((item, index) => (
            <section key={item.id} className="print-item">
              <header>
                <span className="sheet-index">{String(index + 1).padStart(2, "0")}</span>
                <div>
                  <h3>{item.isCustom ? "Vlastní potisk" : (item.motif?.name ?? item.itemLabel)}</h3>
                  <div>
                    {[item.productType?.name, item.cut?.name, item.color?.name]
                      .filter(Boolean)
                      .join(" · ")}
                  </div>
                </div>
                <small className="sheet-reference">{order.orderNumber}</small>
                <div className="sheet-value">
                  <small>Velikost</small>
                  {item.size}
                </div>
                <div className="sheet-value">
                  <small>Počet</small>
                  {item.quantity ?? 1} ks
                </div>
              </header>
              {item.customText && (
                <p className="sheet-instructions">
                  <b>Pokyny k potisku</b> {item.customText}
                </p>
              )}
              <PrintDesignPreviews item={item} />
            </section>
          ))}
          <footer>Náhledy znázorňují umístění potisku. Rozměry jsou uvedeny v milimetrech.</footer>
        </article>
      )}
    </main>
  );
}
