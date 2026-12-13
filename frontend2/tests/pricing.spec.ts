import { expect, test } from "@playwright/test";
import { mockAuthApi, mockStoreApi } from "./api-fixtures";
import { checkoutCatalog } from "./checkout-fixtures";

test("admin saves CZK, sets goods and shipping tiers independently", async ({ page }) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  let price = 12000;
  await page.route("**/api/v1/admin/custom-print-price", (route) => {
    if (route.request().method() === "PUT") price = route.request().postDataJSON().price;
    return route.fulfill({ json: { price } });
  });
  await page.route("**/api/v1/admin/cod-surcharge", (route) =>
    route.fulfill({ json: { amount: 3500 } }),
  );
  await page.route("**/api/v1/admin/shipping-prices?*", (route) =>
    route.fulfill({
      json: {
        results: [
          { id: "home", carrierName: "Zásilkovna", deliveryType: "HOME_DELIVERY", price: 8900 },
        ],
      },
    }),
  );
  for (const path of ["quantity-discounts", "shipping-quantity-discounts"]) {
    const rows: unknown[] = [];
    await page.route("**/api/v1/admin/" + path + "*", (route) => {
      if (route.request().method() === "POST") {
        const row = route.request().postDataJSON();
        if (path === "shipping-quantity-discounts") expect(row.shippingPriceId).toBe("home");
        else expect(row.shippingPriceId).toBeUndefined();
        rows.push({ ...row, id: "tier" });
        return route.fulfill({ json: rows[0] });
      }
      return route.fulfill({ json: { results: rows } });
    });
  }
  await page.goto("/admin/ceny");
  const print = page.getByRole("form", { name: "Cena za jeden potisk (Kč)" });
  await print.getByRole("textbox").fill("199,50");
  await print.getByRole("button").click();
  await expect(print.getByText("Cena je uložená.")).toBeVisible();
  expect(price).toBe(19950);
  for (const [name, percent] of [
    ["Sleva na zboží", "15"],
    ["Sleva na dopravu", "100"],
  ] as const) {
    const form = page.getByRole("form", { name });
    await form.getByLabel("Od počtu kusů").fill("5");
    await form.getByLabel("Sleva (%)").fill(percent);
    await form.getByRole("button", { name: "Přidat slevu" }).click();
    await expect(page.getByText("Od 5 ks · " + percent + " %")).toBeVisible();
  }
});

test("shows savings without reporting a catalog price change", async ({ page }) => {
  await mockStoreApi(page);
  await page.route("**/api/v1/cart/validate", (route) =>
    route.fulfill({
      json: {
        items: [
          { valid: true, errors: [], unitPrice: 62910, baseUnitPrice: 69900, lineTotal: 125820 },
        ],
        discountAmount: 13980,
        discountPercent: 10,
        subtotal: 125820,
        shippingCost: null,
        total: null,
      },
    }),
  );
  await page.addInitScript(
    (item) => localStorage.setItem("trikonos-cart-v2", JSON.stringify([{ ...item, quantity: 2 }])),
    checkoutCatalog,
  );
  await page.goto("/kosik");
  await expect(page.getByText("Množstevní sleva 10 %", { exact: false })).toBeVisible();
  await expect(page.getByText("−139,8 Kč")).toBeVisible();
  await expect(page.getByText("Přijmout aktuální cenu")).toHaveCount(0);
});
