import { useState } from "react";
import { Button, Checkbox, FormControlLabel, MenuItem, TextField } from "@mui/material";
import { adminOrdersPartialUpdate, useCatalogOptionsRetrieve } from "../../api/generated/api";
import type {
  AdminOrderAddress,
  AdminOrderDetail,
  PatchedAdminOrderUpdate,
} from "../../api/generated/models";
import { DeliveryTypeEnum, PaymentMethodEnum } from "../../api/generated/models";
import { formText } from "../catalog/forms";
import { deliveryTypes, paymentMethods } from "./labels";

export type SaveOrder = (request: () => Promise<AdminOrderDetail>, message: string) => void;
const addressFields = {
  fullName: "Jméno příjemce",
  companyName: "Firma",
  street: "Ulice a číslo",
  city: "Obec",
  zip: "PSČ",
  country: "Země",
  ico: "IČO",
  dic: "DIČ",
};
type AddressKey = keyof typeof addressFields;
type AddressState = Record<AddressKey, string>;
const addressStateKeys = Object.keys(addressFields) as AddressKey[];
const addressRows: AddressKey[][] = [
  ["fullName"],
  ["companyName"],
  ["street"],
  ["city", "zip", "country"],
  ["ico", "dic"],
];
const toState = (value: AdminOrderAddress): AddressState => ({
  fullName: value.fullName ?? "",
  companyName: value.companyName ?? "",
  street: value.street ?? "",
  city: value.city ?? "",
  zip: value.zip ?? "",
  country: value.country ?? "",
  ico: value.ico ?? "",
  dic: value.dic ?? "",
});
const shippableEqual = (a: AddressState, b: AddressState) =>
  (["fullName", "companyName", "street", "city", "zip", "country"] as const).every(
    (key) => a[key] === b[key],
  );

function Address({
  prefix,
  value,
  onChange,
  disabled,
}: {
  prefix: "billing" | "shipping";
  value: AddressState;
  onChange: (key: AddressKey, next: string) => void;
  disabled: boolean;
}) {
  return (
    <fieldset className="checkout-fields" disabled={disabled}>
      <legend>{prefix === "billing" ? "Fakturační adresa" : "Doručovací adresa"}</legend>
      {addressRows
        .map((row) => row.filter((key) => prefix === "billing" || !["ico", "dic"].includes(key)))
        .filter((row) => row.length)
        .map((row) => {
          const fields = row.map((key) => (
            <TextField
              key={key}
              label={addressFields[key]}
              value={value[key]}
              onChange={(event) => onChange(key, event.target.value)}
              required={["fullName", "street", "city", "zip", "country"].includes(key)}
              slotProps={{
                htmlInput: {
                  maxLength: key === "country" ? 2 : ["ico", "dic", "zip"].includes(key) ? 20 : 255,
                },
              }}
            />
          ));
          return row.length > 1 ? (
            <div key={row.join("-")} className="order-field-row">
              {fields}
            </div>
          ) : (
            fields[0]
          );
        })}
    </fieldset>
  );
}

export function OrderEditor({
  order,
  disabled,
  save,
}: {
  order: AdminOrderDetail;
  disabled: boolean;
  save: SaveOrder;
}) {
  const options = useCatalogOptionsRetrieve();
  const [delivery, setDelivery] = useState(order.deliveryType || "");
  const [carrier, setCarrier] = useState(order.carrier?.id ?? "");
  const [payment, setPayment] = useState(order.paymentMethod || "");
  const [billing, setBilling] = useState(() => toState(order.billing));
  const [shippingOwn, setShippingOwn] = useState(() => toState(order.shipping));
  const [sameAsBilling, setSameAsBilling] = useState(() =>
    shippableEqual(toState(order.shipping), toState(order.billing)),
  );
  const shipping = sameAsBilling ? billing : shippingOwn;
  const carriers = [...(options.data?.carriers ?? [])];
  if (order.carrier && !carriers.some((value) => value.id === order.carrier?.id))
    carriers.push(order.carrier);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || order.isLocked) return;
        const data = new FormData(event.currentTarget);
        const next: PatchedAdminOrderUpdate = { note: formText(data, "note") };
        for (const [prefix, state, original] of [
          ["billing", billing, order.billing],
          ["shipping", shipping, order.shipping],
        ] as const) {
          const keys = addressStateKeys.filter(
            (key) => prefix === "billing" || !["ico", "dic"].includes(key),
          );
          const full = Object.fromEntries(keys.map((key) => [key, state[key].trim()])) as Record<
            AddressKey,
            string
          >;
          if (keys.some((key) => full[key] !== (original[key] ?? "")))
            next[prefix] = full as AdminOrderAddress;
        }
        if (
          delivery !== (order.deliveryType || "") ||
          (delivery !== "PERSONAL_PICKUP" && carrier !== (order.carrier?.id ?? ""))
        ) {
          next.deliveryType =
            Object.values(DeliveryTypeEnum).find((value) => value === delivery) ?? null;
          next.carrierId = delivery === "PERSONAL_PICKUP" ? null : carrier || null;
        }
        if (payment !== (order.paymentMethod || ""))
          next.paymentMethod =
            Object.values(PaymentMethodEnum).find((value) => value === payment) ?? null;
        if (delivery === "PICKUP_POINT") {
          for (const key of ["pickupPointId", "pickupPointName"] as const)
            if (formText(data, key) !== (order[key] ?? "")) next[key] = formText(data, key);
        } else if (order.pickupPointId || order.pickupPointName) {
          next.pickupPointId = "";
          next.pickupPointName = "";
        }
        if (next.note === (order.note ?? "")) delete next.note;
        if (!Object.keys(next).length) return;
        save(() => adminOrdersPartialUpdate(order.id, next), "Údaje objednávky byly uložené.");
      }}
    >
      <fieldset
        disabled={disabled || order.isLocked}
        className="checkout-fields order-details-fieldset"
      >
        <legend>Údaje objednávky</legend>
        <FormControlLabel
          className="order-same-address"
          control={
            <Checkbox
              checked={sameAsBilling}
              onChange={(_, checked) => {
                if (checked) setShippingOwn(billing);
                setSameAsBilling(checked);
              }}
            />
          }
          label="Doručovací adresa = fakturační"
        />
        <div className="order-addresses">
          <Address
            prefix="billing"
            value={billing}
            disabled={disabled || order.isLocked}
            onChange={(key, value) => {
              const next = { ...billing, [key]: value };
              setBilling(next);
              if (sameAsBilling) setShippingOwn(next);
            }}
          />
          <Address
            prefix="shipping"
            value={shipping}
            disabled={disabled || order.isLocked || sameAsBilling}
            onChange={(key, value) => setShippingOwn({ ...shipping, [key]: value })}
          />
        </div>
        <TextField
          select
          label="Způsob doručení"
          disabled={disabled || order.isLocked}
          value={delivery}
          onChange={(event) =>
            setDelivery(
              Object.values(DeliveryTypeEnum).find((value) => value === event.target.value) ?? "",
            )
          }
        >
          <MenuItem value="">Neurčeno</MenuItem>
          {Object.entries(deliveryTypes).map(([value, label]) => (
            <MenuItem key={value} value={value}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        {delivery !== "PERSONAL_PICKUP" && (
          <TextField
            select
            label="Dopravce"
            disabled={disabled || order.isLocked}
            value={carrier}
            onChange={(event) => setCarrier(event.target.value)}
          >
            <MenuItem value="">Neurčen</MenuItem>
            {carriers.map((value) => (
              <MenuItem key={value.id} value={value.id}>
                {value.name}
              </MenuItem>
            ))}
          </TextField>
        )}
        {delivery === "PICKUP_POINT" && (
          <>
            <TextField
              name="pickupPointId"
              label="ID výdejního místa"
              required
              defaultValue={order.pickupPointId}
            />
            <TextField
              name="pickupPointName"
              label="Název výdejního místa"
              required
              defaultValue={order.pickupPointName}
            />
          </>
        )}
        <TextField
          select
          label="Platební metoda"
          disabled={disabled || order.isLocked}
          value={payment}
          onChange={(event) =>
            setPayment(
              Object.values(PaymentMethodEnum).find((value) => value === event.target.value) ?? "",
            )
          }
        >
          <MenuItem value="">Neurčena</MenuItem>
          {Object.entries(paymentMethods).map(([value, label]) => (
            <MenuItem key={value} value={value}>
              {label}
            </MenuItem>
          ))}
        </TextField>
        <TextField name="note" label="Poznámka k objednávce" multiline defaultValue={order.note} />
        <Button type="submit" variant="contained">
          Uložit údaje
        </Button>
        <p className="order-save-note">
          Změna dopravy nebo platby zruší potvrzení a přepočítá automatickou cenu dopravy. Ruční
          cena zůstane zachovaná.
        </p>
      </fieldset>
    </form>
  );
}
