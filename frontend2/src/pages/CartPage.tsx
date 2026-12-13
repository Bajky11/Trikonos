import { PaymentChoices, usePaymentOptions } from "../checkout/PaymentChoices";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Alert, Button, ButtonGroup, Paper, Typography } from "@mui/material";
import Add from "@mui/icons-material/Add";
import Remove from "@mui/icons-material/Remove";
import ArrowForwardRounded from "@mui/icons-material/ArrowForwardRounded";
import ShoppingBagOutlined from "@mui/icons-material/ShoppingBagOutlined";
import CheckroomRounded from "@mui/icons-material/CheckroomRounded";
import DeleteOutlineRounded from "@mui/icons-material/DeleteOutlineRounded";
import {
  cartValidateCreate,
  useCatalogOptionsRetrieve,
  useConfigRetrieve,
} from "../api/generated/api";
import { DeliveryChoices, deliveryOptions, deliveryLabels } from "../checkout/DeliveryChoices";
import { withCsrf } from "../auth/csrf";
import { validationLines, cartError } from "../cart/validation";
import { useShop } from "../components/ShopContext";
import { CatalogFeedback, ProductArt } from "../components/Products";
import { PurchaseSteps } from "../checkout/PurchaseSteps";
import { money } from "../data/catalog";
import { useTitle } from "../useTitle";

function Quantity({
  quantity,
  onSave,
  disabled,
}: {
  quantity: number;
  onSave: (value: number) => boolean;
  disabled: boolean;
}) {
  return (
    <ButtonGroup variant="outlined" className="cart-stepper" aria-label="Počet kusů">
      <Button
        aria-label="Snížit počet kusů"
        disabled={disabled || quantity <= 1}
        onClick={() => onSave(quantity - 1)}
      >
        <Remove fontSize="small" />
      </Button>
      <Typography component="output" aria-label="Počet kusů" className="cart-stepper-value">
        {quantity}
      </Typography>
      <Button
        aria-label="Zvýšit počet kusů"
        disabled={disabled || quantity >= 99}
        onClick={() => onSave(quantity + 1)}
      >
        <Add fontSize="small" />
      </Button>
    </ButtonGroup>
  );
}

export function CartPage() {
  useTitle("Košík — Trikonoš");
  const shop = useShop();
  const options = useCatalogOptionsRetrieve();
  const config = useConfigRetrieve();
  const shipping = deliveryOptions(
    config.data,
    options.data?.carriers ?? [],
    shop.deliverySelection,
  );
  const { delivery, carrier, pickupPoint, isPickup } = shipping;
  const payments = usePaymentOptions(config.data, delivery);
  const lines = validationLines(shop.items);
  const submitted = lines.filter((line) => line.input !== null);
  const inputs = submitted.flatMap((line) => (line.input ? [line.input] : []));
  const request = {
    items: inputs,
    ...(payments.payment ? { paymentMethod: payments.payment } : {}),
    ...(delivery ? { deliveryType: delivery } : {}),
    ...(carrier ? { carrierId: carrier.id } : {}),
  };
  const validation = useQuery({
    queryKey: ["cart-validation", request],
    queryFn: ({ signal }) =>
      withCsrf(async () => {
        const result = await cartValidateCreate(request, { signal });
        if (result.items.length !== inputs.length) throw new Error("Invalid cart response length");
        return result;
      }),
    enabled: inputs.length > 0,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const verified = validation.isSuccess && !validation.isFetching;
  const shippingCost = verified && delivery ? validation.data.shippingCost : null;
  const canContinue =
    verified &&
    inputs.length === shop.items.length &&
    validation.data.items.every((item) => item.valid);
  const priceableResults = lines.map((line) =>
    verified
      ? validation.data.items[
          submitted.findIndex((submittedLine) => submittedLine.index === line.index)
        ]
      : undefined,
  );
  const subtotal =
    priceableResults.length > 0 &&
    priceableResults.every((result) => result?.valid && result.lineTotal !== null)
      ? priceableResults.reduce((sum, result) => sum + (result?.lineTotal ?? 0), 0)
      : null;
  // Pre-redesign local-storage items have no kind/validation at all - they
  // can never be priced or submitted, only removed and recreated.
  const hasLegacyItem = shop.items.some(
    (item) => item.kind !== "catalog" && item.kind !== "custom",
  );
  return (
    <main className="shell page-main purchase-page cart-page">
      <PurchaseSteps current={1} />
      <header className="purchase-heading">
        <Typography variant="h1">Košík</Typography>
        {!!shop.items.length && (
          <p>Zkontrolujte svůj výběr. Dopravu můžete zvolit už tady nebo v dalším kroku.</p>
        )}
      </header>
      {shop.items.length > 0 && <CatalogFeedback query={options} label="Popisky variant" />}
      {!shop.items.length ? (
        <Paper variant="outlined" className="purchase-empty">
          <ShoppingBagOutlined aria-hidden="true" />
          <h2 role="status">Košík je prázdný.</h2>
          <p>Vyberte si motiv nebo si vytvořte vlastní potisk.</p>
          <Button component={Link} to="/tricka" variant="contained">
            Prohlédnout motivy
          </Button>
          <Button component={Link} to="/vlastni-potisk">
            Vytvořit vlastní potisk
          </Button>
        </Paper>
      ) : (
        <div className="purchase-layout">
          <div className="cart-list-panel">
            {shop.locked && (
              <Alert severity="info" role="status">
                Nejdřív dokončete původní odeslání. Položky zatím nelze měnit.
              </Alert>
            )}
            {inputs.length > 0 && !canContinue && (
              <div className="cart-verification">
                {validation.isFetching && (
                  <p role="status">Ověřování dostupnosti a aktuálních cen…</p>
                )}
                {validation.fetchStatus === "paused" && (
                  <p role="status">Ověření čeká na připojení k internetu.</p>
                )}
                {validation.isError && <p role="alert">{cartError(validation.error)}</p>}
                {!validation.isFetching && validation.fetchStatus !== "paused" && (
                  <Button onClick={() => void validation.refetch()}>
                    {shop.items.some((item) => item.kind === "custom")
                      ? "Znovu ověřit košík"
                      : "Znovu ověřit katalogové položky"}
                  </Button>
                )}
              </div>
            )}
            <div className="cart-lines">
              {shop.items.map((item, index) => {
                const lineIndex = submitted.findIndex((line) => line.index === index);
                const result =
                  verified && lineIndex >= 0 ? validation.data.items[lineIndex] : undefined;
                const catalog = item.kind === "catalog";
                const known = item.kind === "catalog" || item.kind === "custom";
                const type = known
                  ? options.data?.productTypes.find((type) => type.id === item.productTypeId)?.name
                  : item.type;
                const color = known
                  ? options.data?.colors.find((color) => color.id === item.colorId)?.name
                  : item.color;
                const cut = known
                  ? options.data?.cuts.find((cut) => cut.id === item.cutId)?.name
                  : undefined;
                return (
                  <Paper
                    component="section"
                    variant="outlined"
                    className="cart-line purchase-item"
                    aria-label={item.name}
                    key={`${index}-${catalog ? item.motifId : "custom"}`}
                  >
                    <div className="purchase-item-art">
                      {item.kind === "custom" ? (
                        <>
                          <ProductArt
                            src={item.placements[0]!.upload.url}
                            name={item.placements[0]!.upload.fileName}
                            className="cart-design"
                          />
                          {item.placements.length > 1 && (
                            <span className="cart-design-count">+{item.placements.length - 1}</span>
                          )}
                        </>
                      ) : catalog &&
                        typeof item.previewUrl === "string" &&
                        /^(https?:\/\/|\/(?!\/))/i.test(item.previewUrl) ? (
                        <ProductArt src={item.previewUrl} className="cart-design" />
                      ) : (
                        <CheckroomRounded aria-hidden="true" />
                      )}
                    </div>
                    <div className="purchase-item-content">
                      <span className="section-label">
                        {catalog ? "Katalogový motiv" : "Vlastní potisk"}
                      </span>
                      <div className="cart-line-title">
                        <h2>{item.name}</h2>
                        {(catalog || item.kind === "custom") &&
                          result?.valid &&
                          result.lineTotal !== null && (
                            <strong>{money(result.lineTotal / 100)}</strong>
                          )}
                      </div>
                      {catalog ? (
                        <>
                          <p>
                            {type ??
                              (options.isSuccess
                                ? "Typ není v aktuálním číselníku"
                                : "Typ se nepodařilo načíst")}{" "}
                            ·{" "}
                            {cut ??
                              (options.isSuccess
                                ? "Střih není v aktuálním číselníku"
                                : "Střih se nepodařilo načíst")}{" "}
                            ·{" "}
                            {color ??
                              (options.isSuccess
                                ? "Barva není v aktuálním číselníku"
                                : "Barva se nepodařila načíst")}{" "}
                            · {item.size}
                          </p>
                          {!lines.find((line) => line.index === index)?.input && (
                            <p role="alert">
                              Tato velikost už není podporovaná. Odeberte položku a vyberte variantu
                              znovu.
                            </p>
                          )}
                          {result?.valid && result.unitPrice !== null ? (
                            <>
                              <p>{money(result.unitPrice / 100)} za kus</p>
                              {(result.baseUnitPrice ?? result.unitPrice) !== item.unitPrice && (
                                <div role="status">
                                  <p>
                                    Cena se změnila z {money(item.unitPrice / 100)} na{" "}
                                    {money((result.baseUnitPrice ?? result.unitPrice) / 100)} za kus
                                    {result.baseUnitPrice != null ? " před slevou" : ""}.
                                  </p>
                                  <Button
                                    onClick={() => {
                                      if (result.unitPrice !== null)
                                        shop.acceptPrice(
                                          index,
                                          result.baseUnitPrice ?? result.unitPrice,
                                        );
                                    }}
                                    disabled={shop.locked}
                                  >
                                    Přijmout aktuální cenu
                                  </Button>
                                </div>
                              )}
                            </>
                          ) : (
                            result && (
                              <div role="alert">
                                <p>Položka není dostupná nebo ji nelze ocenit.</p>
                                {result.errors.map((error, i) => (
                                  <p key={i}>{error}</p>
                                ))}
                              </div>
                            )
                          )}
                          {!result && (
                            <p>Uložená cena: {money(item.unitPrice / 100)} / kus (neověřená).</p>
                          )}
                        </>
                      ) : item.kind === "custom" ? (
                        <>
                          <p>
                            {type ?? "Typ není v aktuální nabídce"} ·{" "}
                            {cut ?? "Střih není v aktuální nabídce"} ·{" "}
                            {color ?? "Barva není v aktuální nabídce"} · {item.size}
                          </p>
                          <details className="print-details">
                            <summary>
                              Parametry potisku
                              {item.placements.length > 1 && ` (${item.placements.length})`}
                            </summary>
                            {item.placements.map((placement, i) => {
                              const areaName = options.data?.productTypes
                                .find((pt) => pt.id === item.productTypeId)
                                ?.printAreas.find((pa) => pa.id === placement.printAreaId)?.name;
                              return (
                                <p key={i}>
                                  {areaName ?? "Tisková plocha"} – {placement.upload.fileName}:{" "}
                                  {placement.width} × {placement.height} mm, pozice {placement.x} ×{" "}
                                  {placement.y} mm.
                                </p>
                              );
                            })}
                          </details>
                          {lines.find((line) => line.index === index)?.localError && (
                            <p role="alert">
                              {lines.find((line) => line.index === index)?.localError}
                            </p>
                          )}
                          {result?.valid && (
                            <p role="status">
                              Podklad a varianta byly ověřené.
                              {result.unitPrice !== null && (
                                <> {money(result.unitPrice / 100)} za kus.</>
                              )}
                            </p>
                          )}
                          {result && !result.valid && (
                            <div role="alert">
                              {result.errors.map((error, i) => (
                                <p key={i}>{error}</p>
                              ))}
                            </div>
                          )}
                          {!result && <p>Podklad a varianta zatím nejsou ověřené.</p>}
                          {(validation.isError ||
                            (result && !result.valid) ||
                            lines[index]?.localError) && (
                            <Button component={Link} to="/vlastni-potisk">
                              Nahrát podklad znovu v editoru
                            </Button>
                          )}
                        </>
                      ) : (
                        <>
                          <p>
                            Návrh vlastního potisku · {color} · {item.size}
                          </p>
                          <p>
                            Cena není potvrzená. Pro objednání vytvořte návrh znovu v editoru a tuto
                            položku odeberte.
                          </p>
                          <Button component={Link} to="/vlastni-potisk">
                            Otevřít editor
                          </Button>
                        </>
                      )}
                      <div className="purchase-item-actions">
                        <Quantity
                          quantity={item.quantity}
                          onSave={(value) => shop.setQuantity(index, value)}
                          disabled={shop.locked}
                        />
                        <Button
                          color="inherit"
                          startIcon={<DeleteOutlineRounded />}
                          disabled={shop.locked}
                          onClick={() => shop.remove(index)}
                        >
                          Odebrat položku
                        </Button>
                      </div>
                    </div>
                  </Paper>
                );
              })}
            </div>
            {!shop.locked && shipping.choices.length > 0 && (
              <Paper component="section" variant="orderSection" sx={{ mt: 2 }} aria-label="Doprava">
                <DeliveryChoices
                  options={shipping}
                  disabled={false}
                  required={false}
                  onChange={shop.selectDelivery}
                />
              </Paper>
            )}
            {!shop.locked && payments.choices.length > 0 && (
              <Paper component="section" variant="orderSection" sx={{ mt: 2 }} aria-label="Platba">
                <PaymentChoices options={payments} />
              </Paper>
            )}
          </div>
          <Paper
            component="section"
            aria-label="Souhrn košíku"
            variant="outlined"
            className="cart-line purchase-summary"
          >
            <h2>Souhrn košíku</h2>
            <p className="purchase-summary-row">
              <span>Počet kusů</span>
              <strong>{shop.count}</strong>
            </p>
            <p className="purchase-summary-row">
              <span>
                Doprava{delivery && <small>{deliveryLabels[delivery]}</small>}
                {isPickup && <small>{pickupPoint?.name ?? "Místo zatím není vybrané"}</small>}
              </span>
              <span>
                {shippingCost != null
                  ? money(shippingCost / 100)
                  : delivery && validation.isFetching
                    ? "Počítám…"
                    : isPickup && verified
                      ? "Cena není nastavená"
                      : "V dalším kroku"}
              </span>
            </p>
            {verified && subtotal !== null && !!validation.data.discountAmount && (
              <p className="purchase-summary-row">
                <span>
                  Množstevní sleva {validation.data.discountPercent} %
                  <small>Započtena v ceně zboží</small>
                </span>
                <strong>−{money(validation.data.discountAmount / 100)}</strong>
              </p>
            )}
            <p className={"purchase-summary-row" + (shippingCost == null ? " purchase-total" : "")}>
              <span>Cena zboží</span>
              <strong>
                {lines.length && subtotal !== null ? money(subtotal / 100) : "není stanoven"}
              </strong>
            </p>
            {shippingCost != null && (
              <>
                <p className="purchase-summary-row purchase-total">
                  <span>Celkem s dopravou</span>
                  <strong>
                    {validation.data?.total != null
                      ? money(validation.data.total / 100)
                      : "K nacenění"}
                  </strong>
                </p>
                {carrier && !payments.payment && (
                  <small>Případný příplatek za dobírku se přičte po výběru platby.</small>
                )}
              </>
            )}
            {hasLegacyItem && (
              <p>
                Celková cena objednávky zatím není stanovena. Odstraňte zastaralou položku vlastního
                potisku a vytvořte návrh znovu v editoru.
              </p>
            )}
            {!canContinue && !shop.locked && (
              <p className="muted">
                Pokračovat můžete, až budou všechny položky ověřené a dostupné.
              </p>
            )}
            <Button
              component={Link}
              to="/pokladna"
              variant="contained"
              endIcon={<ArrowForwardRounded />}
              disabled={!shop.locked && !canContinue}
            >
              {shop.locked ? "Dokončit původní odeslání" : "Pokračovat k objednání"}
            </Button>
            <Button component={Link} to="/tricka">
              Pokračovat ve výběru
            </Button>
          </Paper>
        </div>
      )}
    </main>
  );
}
