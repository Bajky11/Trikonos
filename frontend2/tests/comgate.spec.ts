import { expect, test } from "@playwright/test";
import { mockAuthApi, mockStoreApi } from "./api-fixtures";

test("admin configures test credentials without displaying the saved password", async ({
  page,
}) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await page.route("**/api/v1/admin/comgate/config", (route) => {
    if (route.request().method() === "PUT") {
      expect(route.request().postDataJSON()).toEqual({
        mode: "TEST",
        merchant: "123456",
        secret: "mock-secret",
      });
      return route.fulfill({
        json: { mode: "TEST", merchant: "123456", secretSet: true, demoAvailable: true },
      });
    }
    return route.fulfill({
      json: { mode: "DEMO", merchant: "", secretSet: false, demoAvailable: true },
    });
  });
  await page.goto("/admin/comgate");
  await page.getByRole("combobox", { name: "Platba kartou v košíku" }).click();
  await page.getByRole("option", { name: "Testovací brána Comgate" }).click();
  await page.getByLabel("ID obchodu (Merchant ID)").fill("123456");
  const password = page.getByLabel("Heslo pro komunikaci na pozadí");
  await password.fill("mock-secret");
  await page.getByRole("button", { name: "Uložit nastavení" }).click();
  await expect(page.getByText("Nastavení je uložené.")).toBeVisible();
  await expect(password).toHaveValue("");
});

test("live payments require explicit confirmation and reuse credentials for the same merchant", async ({
  page,
}) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  const settings = { mode: "TEST", merchant: "555", secretSet: true, demoAvailable: false };
  await page.route("**/api/v1/admin/comgate/config", (route) => {
    if (route.request().method() === "PUT") {
      expect(route.request().postDataJSON()).toEqual({ mode: "LIVE", merchant: "555", secret: "" });
      settings.mode = "LIVE";
    }
    return route.fulfill({ json: settings });
  });
  await page.goto("/admin/comgate");
  await page.getByRole("combobox", { name: "Platba kartou v košíku" }).click();
  await page.getByRole("option", { name: "Ostrá brána Comgate" }).click();
  const confirm = page.getByRole("checkbox", { name: /Chci zapnout skutečné platby kartou/ });
  await expect(confirm).not.toBeChecked();
  const save = page.getByRole("button", { name: "Uložit nastavení" });
  await save.click();
  await expect(confirm).toHaveJSProperty("willValidate", true);
  expect(settings.mode).toBe("TEST");
  await confirm.check();
  await save.click();
  await expect(page.getByText("Nastavení je uložené.")).toBeVisible();
  expect(settings.mode).toBe("LIVE");
});
