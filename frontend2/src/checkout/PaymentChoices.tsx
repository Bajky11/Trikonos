import { Alert } from "@mui/material";
import type { ConfigResponse, DeliveryTypeEnum, PaymentMethodEnum } from "../api/generated/models";
import { useShop } from "../components/ShopContext";
import { OrderRadioGroup } from "./OrderRadioGroup";

export function usePaymentOptions(
  config: ConfigResponse | undefined,
  delivery: DeliveryTypeEnum | "",
) {
  const shop = useShop();
  const live = config?.cardLive === true;
  const demo = config?.cardDemo;
  const choices = (config?.paymentMethods ?? []).flatMap(({ value }) => {
    if (value === "BANK_TRANSFER") return [{ value, label: "Bankovní převod" }];
    if (value === "CASH_ON_DELIVERY")
      return [
        { value, label: delivery === "PERSONAL_PICKUP" ? "Při převzetí na prodejně" : "Dobírkou" },
      ];
    if (value === "CARD_ONLINE" && (demo || shop.items.every((item) => item.kind === "catalog")))
      return [
        {
          value,
          label: live
            ? "Kartou online"
            : demo
              ? "Kartou online (simulace Comgate)"
              : "Kartou online (test)",
        },
      ];
    return [];
  });
  const selected = choices.find((choice) => choice.value === shop.paymentSelection);
  const payment: PaymentMethodEnum | "" = selected ? shop.paymentSelection : "";
  return { choices, payment, label: selected?.label, demo, live, select: shop.selectPayment };
}

export function PaymentChoices({
  options,
  disabled = false,
  required = false,
  onChange,
}: {
  options: ReturnType<typeof usePaymentOptions>;
  disabled?: boolean;
  required?: boolean;
  onChange?: () => void;
}) {
  return (
    <>
      <OrderRadioGroup
        label="Způsob platby"
        name="payment-choice"
        value={options.payment}
        disabled={disabled}
        required={required}
        choices={options.choices}
        onChange={(value) => {
          options.select(value as PaymentMethodEnum);
          onChange?.();
        }}
      />
      {options.payment === "CARD_ONLINE" && (
        <Alert severity="info">
          {options.live
            ? "Po odeslání objednávky zaplatíte kartou na zabezpečené bráně Comgate."
            : options.demo
              ? "Po odeslání objednávky si vyberete, jestli platba uspěje, nebo ji zrušíte. Objednávka se uloží a může přijít potvrzovací e-mail. Peníze se nestrhnou."
              : "Po odeslání objednávky můžete pokračovat na testovací bránu Comgate. Platba je jen na zkoušku. Nezadávejte údaje své karty."}
        </Alert>
      )}
    </>
  );
}
