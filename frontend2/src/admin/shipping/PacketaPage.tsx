import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AdminSectionHeader } from "../AdminSectionHeader";
import { Link } from "react-router-dom";
import { Button, Checkbox, FormControlLabel, Pagination, Paper, TextField } from "@mui/material";
import { DateTimePicker } from "@mui/x-date-pickers/DateTimePicker";
import type { Dayjs } from "dayjs";
import {
  adminCourierPickupsCreate,
  adminPacketaConfigUpdate,
  getAdminPacketaConfigRetrieveQueryKey,
  getConfigRetrieveQueryKey,
  useAdminCourierPickupsList,
  useAdminOrdersList,
  useAdminPacketaConfigRetrieve,
} from "../../api/generated/api";
import type { AdminPacketaConfig } from "../../api/generated/models";
import { ApiError } from "../../api/http";
import { withCsrf } from "../../auth/csrf";
import { CatalogFeedback } from "../../components/Products";
import { catalogError, formText, parsePrice } from "../catalog/forms";
import { dateTime } from "../orders/labels";

const options = { query: { retry: false }, request: { cache: "no-store" as const } };
const configuredMask = "••••••••";
function CredentialField({
  name,
  label,
  configured,
  disabled,
  initialValue = "",
}: {
  name: string;
  label: string;
  configured: boolean;
  disabled: boolean;
  initialValue?: string;
}) {
  const [value, setValue] = useState(initialValue);
  const [focused, setFocused] = useState(false);
  const masked = configured && !focused && !value;
  return (
    <TextField
      name={masked ? undefined : name}
      label={label}
      type="password"
      autoComplete="new-password"
      disabled={disabled}
      value={masked ? configuredMask : value}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onChange={(event) => setValue(event.target.value)}
      slotProps={{ inputLabel: { shrink: true }, htmlInput: { maxLength: 100 } }}
    />
  );
}

const fields = [
  ["eshop", "Označení odesílatele", "text"],
  ["homeDeliveryAddressId", "ID dopravce pro doručení na adresu", "text"],
  ["labelFormat", "Formát štítku", "text"],
  ["pickupAddressId", "ID místa svozu", "text"],
  ["pickupCompanyName", "Firma pro svoz", "text"],
  ["pickupContactName", "Jméno kontaktní osoby", "text"],
  ["pickupContactSurname", "Příjmení kontaktní osoby", "text"],
  ["pickupEmail", "Kontaktní e-mail", "email"],
  ["pickupPhone", "Kontaktní telefon", "tel"],
  ["pickupStreet", "Ulice", "text"],
  ["pickupHouseNumber", "Číslo domu", "text"],
  ["pickupCity", "Město", "text"],
  ["pickupZip", "PSČ", "text"],
] as const;

function PacketaDelivery({ config }: { config: AdminPacketaConfig }) {
  const client = useQueryClient();
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (data: {
      homeDeliveryPrice: number;
      pickupPointPrice: number;
      widgetApiKey: string;
    }) => withCsrf(() => adminPacketaConfigUpdate(data)),
    retry: false,
    onSuccess: async (updated) => {
      client.setQueryData(getAdminPacketaConfigRetrieveQueryKey(), updated);
      await Promise.all([
        client.invalidateQueries({ queryKey: getConfigRetrieveQueryKey() }),
        client.invalidateQueries({ queryKey: ["checkout-preview"] }),
      ]);
    },
  });
  const price = (amount?: number) =>
    amount == null ? "" : (amount / 100).toFixed(2).replace(".", ",");
  return (
    <form
      className="dialog-form"
      aria-label="Doprava Zásilkovnou"
      onChange={() => {
        save.reset();
        setError("");
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (save.isPending) return;
        const data = new FormData(event.currentTarget);
        const homeDeliveryPrice = parsePrice(formText(data, "homeDeliveryPrice"));
        const pickupPointPrice = parsePrice(formText(data, "pickupPointPrice"));
        if (homeDeliveryPrice === null || pickupPointPrice === null) {
          setError("Zadejte obě ceny v Kč jako nezáporná čísla s nejvýše dvěma desetinnými místy.");
          return;
        }
        save.mutate({
          homeDeliveryPrice,
          pickupPointPrice,
          widgetApiKey: formText(data, "widgetApiKey").trim(),
        });
      }}
    >
      <p>
        Základní ceny pro zákazníky. Množstevní slevy a příplatek za dobírku nastavíte v sekci{" "}
        <Link to="/admin/ceny">Ceny a slevy</Link>. Nula znamená dopravu zdarma.
      </p>
      <div className="admin-catalog-toolbar">
        <TextField
          name="homeDeliveryPrice"
          label="Na adresu (Kč)"
          required
          defaultValue={price(config.homeDeliveryPrice)}
          disabled={save.isPending}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: "decimal" } }}
        />
        <TextField
          name="pickupPointPrice"
          label="Výdejní místo nebo Z-BOX (Kč)"
          required
          defaultValue={price(config.pickupPointPrice)}
          disabled={save.isPending}
          slotProps={{ inputLabel: { shrink: true }, htmlInput: { inputMode: "decimal" } }}
        />
        <CredentialField
          name="widgetApiKey"
          label="Veřejný klíč mapy Zásilkovny"
          configured={!!config.widgetKeyConfigured && !config.widgetApiKey}
          initialValue={config.widgetApiKey ?? ""}
          disabled={save.isPending}
        />
      </div>
      <p className="data-table-secondary">
        {config.widgetKeyConfigured
          ? config.widgetApiKey
            ? "Klíč mapy je uložený."
            : "Mapa používá klíč z nastavení serveru."
          : "Výdejní místa se v pokladně zobrazí po zadání veřejného klíče mapy."}{" "}
        Klíč bude veřejný. Nezadávejte sem API heslo pro expedici.
      </p>
      <Button type="submit" variant="contained" disabled={save.isPending}>
        Uložit dopravu
      </Button>
      {save.isSuccess && <p role="status">Nastavení dopravy je uložené.</p>}
      {(error || save.isError) && <p role="alert">{error || catalogError(save.error)}</p>}
    </form>
  );
}

function PacketaSettings({ config, refresh }: { config: AdminPacketaConfig; refresh: () => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  return (
    <form
      className="dialog-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (saving) return;
        const form = event.currentTarget;
        const values = new FormData(form);
        const password = formText(values, "apiPassword");
        setSaving(true);
        setSaved(false);
        setError("");
        void withCsrf(() =>
          adminPacketaConfigUpdate({
            ...Object.fromEntries(fields.map(([key]) => [key, formText(values, key).trim()])),
            ...(password ? { apiPassword: password } : {}),
          }),
        )
          .then(() => {
            setSaved(true);
            refresh();
          })
          .catch((failure: unknown) => setError(catalogError(failure)))
          .finally(() => setSaving(false));
      }}
    >
      <p>
        API heslo: {config.apiPasswordSet ? "nastavené" : "nenastavené"}. Prázdné pole ponechá
        stávající heslo. Označení odesílatele není jeho číselné ID.
      </p>
      <div className="admin-catalog-toolbar">
        <CredentialField
          key={String(saving)}
          name="apiPassword"
          label="API heslo"
          configured={!!config.apiPasswordSet}
          disabled={saving}
        />
        {fields.map(([key, label, type]) => (
          <TextField
            key={key}
            name={key}
            label={label}
            type={type}
            defaultValue={config[key] ?? ""}
          />
        ))}
      </div>
      <Button type="submit" variant="contained" disabled={saving}>
        Uložit nastavení Zásilkovny
      </Button>
      {saved && <p role="status">Nastavení je uložené.</p>}
      {error && <p role="alert">{error}</p>}
    </form>
  );
}

export function PacketaPage() {
  const config = useAdminPacketaConfigRetrieve(options);
  const history = useAdminCourierPickupsList(options);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [sending, setSending] = useState(false);
  const [from, setFrom] = useState<Dayjs | null>(null);
  const [to, setTo] = useState<Dayjs | null>(null);
  const active = useRef(false);
  const orders = useAdminOrdersList(
    { q: q.trim() || undefined, page, pageSize: 20, pickupEligible: "true" },
    options,
  );
  const count = Object.keys(selected).length;
  return (
    <>
      <Paper className="admin-panel admin-section" variant="outlined">
        <AdminSectionHeader title="Nastavení Zásilkovny" />
        <div className="admin-panel-body">
          <CatalogFeedback query={config} label="Nastavení Zásilkovny" />
          {config.data && (
            <PacketaSettings
              config={config.data}
              refresh={() => {
                void config.refetch();
              }}
            />
          )}
        </div>
      </Paper>
      <Paper className="admin-panel admin-section" variant="outlined">
        <AdminSectionHeader title="Doprava Zásilkovnou" />
        <div className="admin-panel-body">
          <CatalogFeedback query={config} label="Doprava Zásilkovnou" />
          {config.data && <PacketaDelivery config={config.data} />}
        </div>
      </Paper>
      <Paper className="admin-panel admin-section" variant="outlined">
        <AdminSectionHeader
          title="Objednat svoz"
          search={{
            label: "Vyhledat zásilky",
            value: q,
            onChange: (value) => {
              setQ(value);
              setPage(1);
            },
          }}
        />
        <div className="admin-panel-body">
          <p>
            Vyberte už založené zásilky. Výběr se zachová při změně stránky a hledání. Termín
            zadávejte v místním čase tohoto zařízení.
          </p>
          <CatalogFeedback query={orders} label="Zásilky ke svozu" />
          {orders.data?.count === 0 && <p>Žádné dostupné zásilky.</p>}
          <ul className="pickup-list">
            {orders.data?.results.map((order) => (
              <li key={order.id}>
                <FormControlLabel
                  label={`${order.orderNumber} — ${order.customerName}`}
                  control={
                    <Checkbox
                      checked={Object.hasOwn(selected, order.id)}
                      disabled={sending || (count >= 100 && !Object.hasOwn(selected, order.id))}
                      onChange={(_, checked) =>
                        setSelected((previous) => {
                          const next = { ...previous };
                          if (checked) next[order.id] = order.orderNumber;
                          else delete next[order.id];
                          return next;
                        })
                      }
                    />
                  }
                />
                <Link to={`/admin/objednavky/${order.id}`}>Detail</Link>
              </li>
            ))}
          </ul>
          {(orders.data?.count ?? 0) > 20 && (
            <div className="data-table-footer">
              <Pagination
                size="small"
                aria-label="Stránky zásilek"
                page={page}
                count={Math.ceil((orders.data?.count ?? 0) / 20)}
                onChange={(_, value) => setPage(value)}
              />
            </div>
          )}
          <p>
            Vybráno: {count}{" "}
            {count > 0 && (
              <Button disabled={sending} onClick={() => setSelected({})}>
                Zrušit výběr
              </Button>
            )}
          </p>
          {count > 0 && <p className="pickup-selection">{Object.values(selected).join(", ")}</p>}
          <form
            className="dialog-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (
                active.current ||
                !count ||
                !config.data?.apiPasswordSet ||
                !config.data.pickupAddressId
              )
                return;
              const form = new FormData(event.currentTarget);
              setError("");
              setSuccess("");
              if (!from?.isValid() || !to?.isValid() || +from >= +to || +to <= Date.now()) {
                setError("Zadejte platný budoucí konec svozu po jeho začátku.");
                return;
              }
              if (!window.confirm(`Skutečně objednat svoz pro ${count} zásilek?`)) return;
              active.current = true;
              setSending(true);
              void withCsrf(() =>
                adminCourierPickupsCreate({
                  orderIds: Object.keys(selected),
                  pickupFrom: from.toISOString(),
                  pickupTo: to.toISOString(),
                  note: formText(form, "note"),
                }),
              )
                .then((result) => {
                  setSuccess(`Svoz potvrzen: ${result.pickupId} (${result.externalId}).`);
                  setSelected({});
                })
                .catch((failure: unknown) => {
                  if (
                    !(failure instanceof ApiError) ||
                    failure.status >= 500 ||
                    failure.status === 409
                  ) {
                    setError(
                      `${catalogError(failure)} Ověřte historii a stav přímo u Zásilkovny, svoz neopakujte.`,
                    );
                    setSelected({});
                  } else setError(catalogError(failure));
                })
                .finally(() => {
                  active.current = false;
                  setSending(false);
                  setPage(1);
                  void history.refetch();
                  if (page === 1) void orders.refetch();
                });
            }}
          >
            <div className="admin-catalog-toolbar">
              <DateTimePicker
                label="Svoz od"
                value={from}
                onChange={setFrom}
                disabled={sending}
                ampm={false}
                slotProps={{ textField: { required: true, size: "small" } }}
              />
              <DateTimePicker
                label="Svoz do"
                value={to}
                onChange={setTo}
                disabled={sending}
                ampm={false}
                slotProps={{ textField: { required: true, size: "small" } }}
              />
              <TextField
                name="note"
                label="Poznámka kurýrovi"
                slotProps={{ htmlInput: { maxLength: 500 } }}
              />
            </div>
            {!config.data?.apiPasswordSet || !config.data.pickupAddressId ? (
              <p>Nejprve nahoře vyplňte API heslo a ID místa svozu.</p>
            ) : null}
            <Button
              type="submit"
              variant="contained"
              disabled={
                !count || sending || !config.data?.apiPasswordSet || !config.data.pickupAddressId
              }
            >
              Objednat svoz
            </Button>
          </form>
          {success && <p role="status">{success}</p>}
          {error && <p role="alert">{error}</p>}
        </div>
      </Paper>
      <Paper className="admin-panel admin-section" variant="outlined">
        <AdminSectionHeader title="Historie svozů" />
        <div className="admin-panel-body">
          <CatalogFeedback query={history} label="Historie svozů" />
          {history.data?.length === 0 && <p>Zatím žádné svozy.</p>}
          <ul>
            {history.data?.map((row) => (
              <li key={row.id}>
                {dateTime(row.pickupFrom)} – {dateTime(row.pickupTo)} · {row.orderIds.length}{" "}
                zásilek ·{" "}
                {row.pickupId
                  ? `${row.pickupId} (${row.externalId})`
                  : "Nepotvrzeno — ověřte přímo u Zásilkovny"}
              </li>
            ))}
          </ul>
        </div>
      </Paper>
    </>
  );
}
