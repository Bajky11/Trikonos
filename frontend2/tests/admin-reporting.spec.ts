import { expect, test } from "@playwright/test";
import { mockAuthApi, mockStoreApi } from "./api-fixtures";
import { adminOrderId } from "./admin-orders-fixtures";
import { fillAdminDate } from "./admin-date-fields";

test("uses real dashboard data and downloads Excel with the current filters", async ({ page }) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await page.route("**/api/v1/admin/dashboard", (route) =>
    route.fulfill({
      json: {
        ordersToday: 2,
        ordersYesterday: 1,
        revenueToday: 34500,
        revenueYesterday: 10000,
        newCustomers7d: 3,
        ordersToProcess: 5,
        unpaidInvoices: 6,
        recentOrders: [
          {
            id: adminOrderId,
            orderNumber: "TEST_TRK-2026-0042",
            customerName: "Jana",
            status: "NEW",
            createdAt: "2026-11-23T12:00:00Z",
            total: null,
          },
        ],
      },
    }),
  );
  await page.route("**/api/v1/admin/stats/**", (route) => route.fulfill({ json: [] }));
  await page.route(/\/api\/v1\/admin\/orders\?/, (route) =>
    route.fulfill({ json: { results: [], count: 40 } }),
  );
  await page.route("**/api/v1/admin/orders/export?*", (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("status")).toBe("NEW");
    expect(query.has("page")).toBe(false);
    return route.fulfill({
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      body: "mock Excel download",
    });
  });
  await page.goto("/admin");
  await expect(page.getByRole("link", { name: "TEST_TRK-2026-0042" })).toBeVisible();
  const recentOrders = page.getByRole("table", { name: "Poslední objednávky" });
  await expect(recentOrders.getByRole("columnheader", { name: "Částka" })).toHaveCSS(
    "text-align",
    "right",
  );
  const amount = recentOrders.getByRole("cell", { name: "K nacenění" });
  await expect(amount).toHaveCSS("text-align", "right");
  await expect(amount).toHaveCSS("vertical-align", "middle");
  await expect(page.getByRole("heading", { name: "Docházejí skladem" })).toHaveCount(0);
  await page.goto("/admin/objednavky?status=NEW&page=2");
  page.once("dialog", (dialog) => void dialog.accept());
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Exportovat do Excelu" }).click();
  expect((await download).suggestedFilename()).toBe("objednavky.xlsx");
});

test("keeps the storefront cart within the viewport and wraps the admin navigation", async ({
  page,
}) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  for (const width of [375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Košík, počet/ })).toBeInViewport({ ratio: 1 });
    await page.getByRole("button", { name: "Otevřít navigaci", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Mobilní navigace" })).toBeVisible();
    await page.keyboard.press("Escape");
    await page.goto("/admin/sezony");
    if (width < 760) {
      // Below the phone breakpoint, the sidebar is replaced by a bottom tab
      // bar; everything not in that bar (like Zásilkovna) lives behind "Více".
      await expect(page.getByRole("button", { name: "Více", exact: true })).toBeInViewport({
        ratio: 1,
      });
      await page.getByRole("button", { name: "Více", exact: true }).click();
      await expect(page.getByRole("link", { name: "Zásilkovna" })).toBeVisible();
      await page.keyboard.press("Escape");
    } else {
      await expect(page.getByRole("link", { name: "Zásilkovna" })).toBeInViewport({ ratio: 1 });
    }
    expect(
      await page.locator(".admin-header").evaluate((node) => node.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
});

test("edits both Packeta rates in crowns and enables the map independently of courier settings", async ({
  page,
}) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await page.route("**/api/v1/admin/orders?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  await page.route("**/api/v1/admin/courier-pickups", (route) => route.fulfill({ json: [] }));
  const writes: unknown[] = [];
  await page.route("**/api/v1/admin/packeta-config", (route) => {
    const request = route.request();
    if (request.method() === "PUT") {
      expect(request.headers()["x-csrftoken"]).toBe("bootstrap-token");
      writes.push(request.postDataJSON());
    }
    return route.fulfill({
      json: {
        apiPasswordSet: false,
        widgetKeyConfigured: writes.length > 0,
        homeDeliveryPrice: 7900,
        pickupPointPrice: 5000,
        ...(writes.length ? request.postDataJSON() : {}),
      },
    });
  });
  await page.goto("/admin/svoz");
  await expect(page.getByRole("heading", { level: 1, name: "Zásilkovna" })).toBeVisible();
  await expect(page.locator(".admin-section h2")).toHaveText([
    "Nastavení Zásilkovny",
    "Doprava Zásilkovnou",
    "Objednat svoz",
    "Historie svozů",
  ]);
  const form = page.getByRole("form", { name: "Doprava Zásilkovnou" });
  const home = form.getByLabel(/Na adresu/);
  const pickup = form.getByLabel(/Výdejní místo nebo Z-BOX/);
  await expect(home).toHaveValue("79,00");
  await expect(pickup).toHaveValue("50,00");
  await home.fill("105,50");
  await pickup.fill("-1");
  await form.getByRole("button", { name: "Uložit dopravu" }).click();
  await expect(form.getByRole("alert")).toBeVisible();
  expect(writes).toHaveLength(0);
  await pickup.fill("69");
  await form.getByLabel("Veřejný klíč mapy Zásilkovny").fill("public-widget-key");
  await form.getByRole("button", { name: "Uložit dopravu" }).click();
  await expect(form.getByRole("status")).toContainText("uložené");
  expect(writes).toEqual([
    { homeDeliveryPrice: 10550, pickupPointPrice: 6900, widgetApiKey: "public-widget-key" },
  ]);
  await expect(form).toContainText("Klíč mapy je uložený");
});

test("masks configured Packeta credentials without submitting the password mask", async ({ page }) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await page.route("**/api/v1/admin/orders?*", (route) =>
    route.fulfill({ json: { count: 0, results: [] } }),
  );
  await page.route("**/api/v1/admin/courier-pickups", (route) => route.fulfill({ json: [] }));
  await page.route("**/api/v1/admin/packeta-config", (route) =>
    route.fulfill({
      json: { apiPasswordSet: true, widgetKeyConfigured: true, widgetApiKey: "public-key" },
    }),
  );
  await page.goto("/admin/svoz");
  const password = page.getByLabel("API heslo", { exact: true });
  await expect(password).toHaveAttribute("type", "password");
  await expect(password).toHaveValue("••••••••");
  await password.focus();
  await expect(password).toHaveValue("");
  await password.blur();
  await expect(password).toHaveValue("••••••••");
  const key = page.getByLabel("Veřejný klíč mapy Zásilkovny");
  await expect(key).toHaveAttribute("type", "password");
  await expect(key).toHaveValue("public-key");
  const update = page.waitForRequest(
    (request) => request.url().endsWith("/packeta-config") && request.method() === "PUT",
  );
  await page.getByRole("button", { name: "Uložit nastavení Zásilkovny" }).click();
  expect((await update).postDataJSON()).not.toHaveProperty("apiPassword");
  await password.fill("new-test-password");
  const change = page.waitForRequest(
    (request) => request.url().endsWith("/packeta-config") && request.method() === "PUT",
  );
  await page.getByRole("button", { name: "Uložit nastavení Zásilkovny" }).click();
  expect((await change).postDataJSON().apiPassword).toBe("new-test-password");
  await expect(password).toHaveValue("••••••••");
});

test("submits a courier batch once and surfaces an uncertain result", async ({ page }) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await page.route("**/api/v1/admin/packeta-config", (route) =>
    route.fulfill({ json: { apiPasswordSet: true, pickupAddressId: "77" } }),
  );
  let posts = 0;
  await page.route(/\/api\/v1\/admin\/orders\?/, (route) => {
    const query = new URL(route.request().url()).searchParams;
    expect(query.get("pickupEligible")).toBe("true");
    return route.fulfill({
      json: {
        count: 1,
        results: [{ id: adminOrderId, orderNumber: "TRK-TEST-1", customerName: "Jana" }],
      },
    });
  });
  await page.route("**/api/v1/admin/courier-pickups", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: [] });
    posts++;
    expect(route.request().headers()["x-csrftoken"]).toBe("bootstrap-token");
    expect(route.request().postDataJSON().orderIds).toEqual([adminOrderId]);
    return route.fulfill({ status: 502, json: { error: { message: "Výsledek není potvrzený." } } });
  });
  page.once("dialog", (dialog) => void dialog.accept());
  await page.goto("/admin/svoz");
  await page.getByRole("checkbox", { name: /TRK-TEST-1/ }).check();
  const date = { Den: "01", Měsíc: "01", Rok: "2099" };
  await fillAdminDate(page, "Svoz od", { ...date, Hodiny: "10", Minuty: "00" });
  await fillAdminDate(page, "Svoz do", { ...date, Hodiny: "11", Minuty: "00" });
  await page.getByRole("button", { name: "Objednat svoz", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("svoz neopakujte");
  await expect(page.getByRole("button", { name: "Objednat svoz", exact: true })).toBeDisabled();
  expect(posts).toBe(1);
});

test("admin filters keep a usable width and tables scroll inside the page on mobile", async ({
  page,
}) => {
  await mockAuthApi(page, true);
  await page.goto("/admin/objednavky");
  for (const width of [1440, 768, 375, 320]) {
    await page.setViewportSize({ width, height: 900 });
    const status = page.getByRole("combobox", { name: "Stav objednávky", exact: true });
    await expect(status).toBeVisible();
    expect((await status.boundingBox())?.width).toBeGreaterThanOrEqual(190);
    expect(await page.locator("body").evaluate((body) => body.scrollWidth)).toBeLessThanOrEqual(
      width,
    );
  }
  const table = page.getByRole("table", { name: "Objednávky", exact: true });
  await expect(table).toBeVisible();
  expect(
    await table.evaluate((node) => {
      const container = node.parentElement!;
      return (
        container.scrollWidth > container.clientWidth &&
        getComputedStyle(container).overflowX === "auto"
      );
    }),
  ).toBe(true);
  await page.getByRole("combobox", { name: "Stav objednávky", exact: true }).click();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.getByRole("option", { name: "Nová", exact: true }).click();
  await expect(page).toHaveURL(/status=NEW/);
});
