import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Alert,
  Button,
  Checkbox,
  Divider,
  FormControlLabel,
  MenuItem,
  Paper,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import * as api from "../api/generated/api";
import type { AdminQuantityDiscount, AdminShippingPrice } from "../api/generated/models";
import { withCsrf } from "../auth/csrf";
import { CatalogFeedback } from "../components/Products";
import { money } from "../data/catalog";
import { AdminSectionHeader } from "./AdminSectionHeader";
import { catalogError, formText, parsePrice } from "./catalog/forms";

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper variant="outlined" className="admin-panel admin-section">
      <AdminSectionHeader title={title} />
      <Stack className="admin-panel-body" spacing={2}>
        {children}
      </Stack>
    </Paper>
  );
}

function usePriceChange<T>(write: (data: T) => Promise<unknown>, onSaved: () => void) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (data: T) => withCsrf(() => write(data)),
    retry: false,
    onSuccess: async () => {
      onSaved();
      await Promise.all(
        ["cart-validation", "checkout-preview"].map((key) =>
          client.invalidateQueries({ queryKey: [key] }),
        ),
      );
    },
  });
}

function AmountForm({
  label,
  value,
  write,
  refresh,
}: {
  label: string;
  value: number;
  write: (value: number) => Promise<unknown>;
  refresh: () => void;
}) {
  const [invalid, setInvalid] = useState(false);
  const save = usePriceChange(write, refresh);
  return (
    <form
      aria-label={label}
      onSubmit={(event) => {
        event.preventDefault();
        const amount = parsePrice(formText(new FormData(event.currentTarget), "amount"));
        setInvalid(amount === null);
        if (amount !== null) save.mutate(amount);
      }}
    >
      <Stack spacing={2}>
        <Stack
          direction={{ xs: "column", sm: "row" }}
          sx={{ gap: 2, flexWrap: "wrap", alignItems: { sm: "center" } }}
        >
          <TextField
            name="amount"
            label={label}
            required
            disabled={save.isPending}
            defaultValue={(value / 100).toFixed(2).replace(".", ",")}
            error={invalid}
            onChange={() => {
              save.reset();
              setInvalid(false);
            }}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: "decimal" } }}
          />
          <Button type="submit" variant="contained" disabled={save.isPending}>
            Uložit
          </Button>
        </Stack>
        {invalid && (
          <Alert severity="error">Zadejte nezápornou cenu s nejvýše dvěma desetinnými místy.</Alert>
        )}
        {save.isError && <Alert severity="error">{catalogError(save.error)}</Alert>}
        {save.isSuccess && <Alert severity="success">Cena je uložená.</Alert>}
      </Stack>
    </form>
  );
}

async function allPages<T>(
  load: (params: {
    page: number;
    pageSize: number;
  }) => Promise<{ next?: string | null; results: T[] }>,
) {
  const rows: T[] = [];
  for (let page = 1; ; page++) {
    const result = await load({ page, pageSize: 100 });
    rows.push(...result.results);
    if (!result.next) return rows;
  }
}

type Tier = AdminQuantityDiscount & { shippingPriceId?: string };
type Change =
  | { kind: "save"; tier: Omit<Tier, "id">; id?: string }
  | { kind: "delete"; id: string };

function Tiers({ shipping }: { shipping?: AdminShippingPrice[] }) {
  const [selected, setSelected] = useState("");
  const price = shipping?.find((row) => row.id === selected) ?? shipping?.[0];
  const [editing, setEditing] = useState<Tier | null>(null);
  const [error, setError] = useState("");
  const tiers = useQuery<Tier[]>({
    queryKey: ["admin-price-tiers", shipping ? "shipping" : "goods"],
    queryFn: () =>
      shipping
        ? allPages(api.adminShippingQuantityDiscountsList)
        : allPages(api.adminQuantityDiscountsList),
  });
  const rows = tiers.data?.filter((tier) => tier.shippingPriceId === price?.id) ?? [];
  const change = usePriceChange<Change>(
    async (action) => {
      if (action.kind === "delete")
        return shipping
          ? api.adminShippingQuantityDiscountsDestroy(action.id)
          : api.adminQuantityDiscountsDestroy(action.id);
      const { id, tier } = action;
      if (shipping && price) {
        const body = { ...tier, shippingPriceId: price.id };
        return id
          ? api.adminShippingQuantityDiscountsPartialUpdate(id, body)
          : api.adminShippingQuantityDiscountsCreate(body);
      }
      return id
        ? api.adminQuantityDiscountsPartialUpdate(id, tier)
        : api.adminQuantityDiscountsCreate(tier);
    },
    () => {
      setEditing(null);
      void tiers.refetch();
    },
  );
  const busy = change.isPending || tiers.isFetching;
  function edit(row: Tier | null) {
    setEditing(row);
    setError("");
    change.reset();
  }
  if (shipping && !price)
    return (
      <p>
        Nejdřív nastavte cenu dopravy v sekci <Link to="/admin/svoz">Zásilkovna</Link>.
      </p>
    );
  return (
    <>
      {shipping && price && (
        <TextField
          select
          label="Způsob dopravy"
          value={price.id}
          disabled={busy}
          onChange={(event) => {
            setSelected(event.target.value);
            edit(null);
          }}
        >
          {shipping.map((row) => (
            <MenuItem key={row.id} value={row.id}>
              {row.carrierName} ·{" "}
              {row.deliveryType === "HOME_DELIVERY" ? "Na adresu" : "Výdejní místo nebo Z-BOX"} ·{" "}
              {money(row.price / 100)}
            </MenuItem>
          ))}
        </TextField>
      )}
      <CatalogFeedback query={tiers} label="Množstevní slevy" />
      {tiers.data && (
        <>
          {rows.length === 0 && (
            <Typography color="text.secondary">Zatím není nastavená žádná sleva.</Typography>
          )}
          <Stack divider={<Divider />}>
            {rows.map((row) => (
              <Stack
                key={row.id}
                direction="row"
                sx={{ gap: 1, alignItems: "center", flexWrap: "wrap", py: 1 }}
              >
                <Typography sx={{ flex: "1 1 155px" }}>
                  Od {row.minQuantity} ks · <strong>{row.discountPercent} %</strong>
                  {!row.isActive && " · vypnuto"}
                </Typography>
                {price && (
                  <Typography>
                    {money(Math.floor((price.price * (100 - row.discountPercent)) / 100) / 100)}
                  </Typography>
                )}
                <Button disabled={busy} onClick={() => edit(row)}>
                  Upravit
                </Button>
                <Button
                  color="error"
                  disabled={busy}
                  onClick={() => {
                    if (window.confirm("Smazat slevu od " + row.minQuantity + " ks?"))
                      change.mutate({ kind: "delete", id: row.id });
                  }}
                >
                  Smazat
                </Button>
              </Stack>
            ))}
          </Stack>
          <form
            key={editing?.id ?? "new"}
            aria-label={shipping ? "Sleva na dopravu" : "Sleva na zboží"}
            onChange={() => {
              setError("");
              change.reset();
            }}
            onSubmit={(event) => {
              event.preventDefault();
              const form = event.currentTarget;
              const data = new FormData(form);
              const minQuantity = Number(data.get("quantity"));
              const discountPercent = Number(data.get("percent"));
              if (rows.some((row) => row.id !== editing?.id && row.minQuantity === minQuantity)) {
                setError("Pro tento počet kusů už sleva existuje. Upravte ji v seznamu.");
                return;
              }
              change.mutate(
                {
                  kind: "save",
                  id: editing?.id,
                  tier: { minQuantity, discountPercent, isActive: data.has("active") },
                },
                {
                  onSuccess: () => {
                    if (!editing) form.reset();
                  },
                },
              );
            }}
          >
            <Stack
              direction={{ xs: "column", sm: "row" }}
              sx={{ gap: 2, flexWrap: "wrap", alignItems: { sm: "center" } }}
            >
              <TextField
                label="Od počtu kusů"
                type="number"
                name="quantity"
                required
                disabled={busy}
                defaultValue={editing?.minQuantity ?? ""}
                slotProps={{ htmlInput: { min: 1, max: 2147483647, step: 1 } }}
                sx={{ width: { sm: 155 } }}
              />
              <TextField
                label="Sleva (%)"
                type="number"
                name="percent"
                required
                disabled={busy}
                defaultValue={editing?.discountPercent ?? ""}
                slotProps={{ htmlInput: { min: 1, max: 100, step: 1 } }}
                sx={{ width: { sm: 130 } }}
              />
              <FormControlLabel
                label="Aktivní"
                control={
                  <Checkbox
                    name="active"
                    defaultChecked={editing?.isActive ?? true}
                    disabled={busy}
                  />
                }
              />
              <Button type="submit" variant="contained" disabled={busy}>
                {editing ? "Uložit změny" : "Přidat slevu"}
              </Button>
              {editing && (
                <Button disabled={busy} onClick={() => edit(null)}>
                  Zrušit
                </Button>
              )}
            </Stack>
          </form>
          {error && <Alert severity="error">{error}</Alert>}
          {change.isError && <Alert severity="error">{catalogError(change.error)}</Alert>}
          {change.isSuccess && <Alert severity="success">Změna je uložená.</Alert>}
        </>
      )}
    </>
  );
}

export function PricingPage() {
  const print = api.useAdminCustomPrintPriceRetrieve();
  const cod = api.useAdminCodSurchargeRetrieve();
  const shipping = useQuery({
    queryKey: ["admin-shipping-prices"],
    queryFn: () => allPages(api.adminShippingPricesList),
    staleTime: 0,
  });
  return (
    <>
      <Panel title="Vlastní potisk">
        <Typography>
          Cena se přičte k ceně oblečení za každý umístěný motiv. Potisk na přední i zadní straně se
          počítá dvakrát.
        </Typography>
        <CatalogFeedback query={print} label="Cena potisku" />
        {print.data && (
          <AmountForm
            label="Cena za jeden potisk (Kč)"
            value={print.data.price ?? 0}
            write={(price) => api.adminCustomPrintPriceUpdate({ price })}
            refresh={() => void print.refetch()}
          />
        )}
      </Panel>
      <Panel title="Množstevní slevy na zboží">
        <Typography>
          Počítají se všechny kusy v košíku včetně vlastního potisku. Sleva platí na každou položku.
          Použije se jen nejvyšší dosažená hranice počtu kusů.
        </Typography>
        <Tiers />
      </Panel>
      <Panel title="Množstevní slevy na dopravu">
        <Typography>
          Každý způsob dopravy má vlastní slevy podle celkového počtu kusů. Při slevě 100 % je
          doprava zdarma. Příplatek za dobírku zůstává.
        </Typography>
        <CatalogFeedback query={shipping} label="Ceny dopravy" />
        {shipping.data && <Tiers shipping={shipping.data} />}
      </Panel>
      <Panel title="Dobírka">
        <Typography>
          Příplatek se účtuje jednou za objednávku. Při osobním odběru se nepřičítá.
        </Typography>
        <CatalogFeedback query={cod} label="Příplatek za dobírku" />
        {cod.data && (
          <AmountForm
            label="Příplatek za dobírku (Kč)"
            value={cod.data.amount ?? 0}
            write={(amount) => api.adminCodSurchargeUpdate({ amount })}
            refresh={() => void cod.refetch()}
          />
        )}
      </Panel>
    </>
  );
}
