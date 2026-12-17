export const orderStatuses: Record<string, string> = {
  NEW: "Nová",
  PAID: "Zaplacená",
  PROCESSING: "Ve výrobě",
  SHIPPED: "Odeslaná",
  DELIVERED: "Doručená",
  CANCELLED: "Zrušená",
  REFUNDED: "Vrácená platba",
};
export const paymentStatuses: Record<string, string> = {
  PENDING: "Čeká na platbu",
  PAID: "Uhrazeno",
  FAILED: "Neúspěšná",
  REFUNDED: "Vráceno",
};
// Cash on delivery is never "waiting for payment" before shipping; the money arrives with the parcel.
export function paymentStatusLabels(paymentMethod?: string | null): Record<string, string> {
  return paymentMethod === "CASH_ON_DELIVERY"
    ? { ...paymentStatuses, PENDING: "Dobírka" }
    : paymentStatuses;
}
export const paymentMethods: Record<string, string> = {
  BANK_TRANSFER: "Převodem",
  CARD_ONLINE: "Kartou online",
  CASH_ON_DELIVERY: "Při převzetí / dobírka",
  INVOICE: "Faktura se splatností",
};
export const deliveryTypes: Record<string, string> = {
  PERSONAL_PICKUP: "Osobní odběr",
  HOME_DELIVERY: "Na adresu",
  PICKUP_POINT: "Výdejní místo",
};
export const shipmentStatuses: Record<string, string> = {
  CREATED: "Založená",
  LABEL_PRINTED: "Vytištěný štítek",
  HANDED_OVER: "Předaná dopravci",
  IN_TRANSIT: "Na cestě",
  DELIVERED: "Doručená",
  RETURNED: "Vrácená",
  CANCELLED: "Stornovaná",
};
export const pohodaInvoiceStatuses: Record<string, string> = {
  PENDING: "Čeká na vystavení",
  REQUESTED: "Odeslaná, výsledek nepotvrzený",
  ISSUED: "Vystavená",
  FAILED: "Selhala",
  SUPERSEDED: "Nahrazená novější fakturou",
};
export const dateTime = (value: string) => new Date(value).toLocaleString("cs-CZ");
