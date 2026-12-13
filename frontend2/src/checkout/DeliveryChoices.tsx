import type {
  CatalogOptionCarrier,
  ConfigResponse,
  DeliveryTypeEnum,
} from "../api/generated/models";
import { OrderRadioGroup } from "./OrderRadioGroup";
import { PacketaPickupPicker, type PickupPoint } from "./PacketaPickupPicker";

export type DeliverySelection =
  | { type: "PICKUP_POINT"; point: PickupPoint | null }
  | { type: "HOME_DELIVERY" | "PERSONAL_PICKUP" };

export const deliveryLabels: Record<DeliveryTypeEnum, string> = {
  HOME_DELIVERY: "Doručení na adresu",
  PICKUP_POINT: "Z-BOX nebo výdejní místo",
  PERSONAL_PICKUP: "Osobní odběr",
};

export function deliveryOptions(
  config: ConfigResponse | undefined,
  carriers: CatalogOptionCarrier[],
  selection: DeliverySelection | null,
  selectedCarrier = "",
) {
  const packeta = carriers.find((carrier) => carrier.code === "PACKETA");
  const widget = config?.packetaHomeDelivery;
  const choices = (config?.deliveryTypes ?? []).flatMap(({ value }) => {
    if (
      value === "PERSONAL_PICKUP" ||
      value === "HOME_DELIVERY" ||
      (value === "PICKUP_POINT" && packeta && widget?.apiKey)
    ) {
      return [{ value, label: deliveryLabels[value] }];
    }
    return [];
  });
  const delivery: DeliveryTypeEnum | "" =
    selection && choices.some((choice) => choice.value === selection.type) ? selection.type : "";
  const isPickup = delivery === "PICKUP_POINT";
  const pickupPoint = isPickup && selection?.type === "PICKUP_POINT" ? selection.point : null;
  const carrier = isPickup
    ? packeta
    : delivery === "HOME_DELIVERY"
      ? carriers.length === 1
        ? carriers[0]
        : carriers.find((option) => option.id === selectedCarrier)
      : undefined;
  return { choices, delivery, isPickup, pickupPoint, carrier, widget };
}

export function DeliveryChoices({
  options,
  disabled,
  onChange,
  required = true,
}: {
  options: ReturnType<typeof deliveryOptions>;
  disabled: boolean;
  onChange: (selection: DeliverySelection) => void;
  required?: boolean;
}) {
  const { choices, delivery, isPickup, pickupPoint, widget } = options;
  return (
    <>
      <OrderRadioGroup
        label="Způsob doručení"
        name="delivery-choice"
        value={delivery}
        disabled={disabled}
        required={required}
        choices={choices}
        onChange={(type) => {
          if (type === "PICKUP_POINT") onChange({ type, point: null });
          else if (type === "HOME_DELIVERY" || type === "PERSONAL_PICKUP") onChange({ type });
        }}
      />
      {isPickup && widget && (
        <PacketaPickupPicker
          apiKey={widget.apiKey}
          point={pickupPoint}
          disabled={disabled}
          onSelect={(point) => onChange({ type: "PICKUP_POINT", point })}
        />
      )}
    </>
  );
}
