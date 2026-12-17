import { expect, test } from "@playwright/test";
import { mockAuthApi, mockStoreApi, options } from "./api-fixtures";
import { adminItemId, adminOrderId, mockAdminOrders } from "./admin-orders-fixtures";

test.beforeEach(async ({ page }) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
});

test("shows customer contacts inside order details on mobile", async ({ page }) => {
  const { order } = await mockAdminOrders(page);
  order.customer.companyName = "Test s.r.o.";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/admin/objednavky/${adminOrderId}`);
  const summary = page.locator("summary").filter({ hasText: "Údaje objednávky" });
  const card = page.getByRole("region", { name: "Zákazník", exact: true });
  await expect(summary).toBeVisible();
  await expect(card).toBeHidden();
  await summary.click();
  await expect(card).toBeVisible();
  await expect(card).toContainText(order.customer.companyName);
  await expect(card.getByRole("link", { name: "777123456" })).toHaveAttribute(
    "href",
    "tel:777123456",
  );
  await expect(card.getByRole("link", { name: order.customer.email })).toHaveAttribute(
    "href",
    `mailto:${order.customer.email}`,
  );
  order.customer.phone = "";
  await page.reload();
  await summary.click();
  await expect(card).toContainText("Neuvedeno");
});

test("filters and paginates server orders, prices an item missing a price, reconfirms changed prices and records payment independently", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/admin/objednavky");
  await page.getByRole("button", { name: "Další filtry", exact: true }).click();
  await page.getByRole("combobox", { name: "Stav objednávky", exact: true }).click();
  await page.getByRole("option", { name: "Nová", exact: true }).click();
  await expect.poll(() => state.lists.at(-1)?.get("status")).toBe("NEW");
  await page.getByRole("button", { name: "Přejít na stranu 2" }).click();
  await expect.poll(() => state.lists.at(-1)?.get("page")).toBe("2");
  await page
    .getByRole("searchbox", { name: "Hledat v objednávkách", exact: true })
    .fill("jana@example.cz");
  await expect.poll(() => state.lists.at(-1)?.get("q")).toBe("jana@example.cz");
  await expect.poll(() => state.lists.at(-1)?.get("page")).toBe("1");
  await page.getByRole("link", { name: "TRK-2026-0042", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Objednávka TRK-2026-0042" })).toBeVisible();
  await page.getByText("Údaje objednávky", { exact: true }).first().click();
  await page
    .getByRole("group", { name: "Fakturační adresa", exact: true })
    .getByRole("textbox", { name: "Ulice a číslo", exact: true })
    .fill("Nová 17");
  await page
    .getByRole("textbox", { name: "Poznámka k objednávce", exact: true })
    .fill("Domluvená změna adresy.");
  await page.getByRole("button", { name: "Uložit údaje", exact: true }).click();
  await expect.poll(() => state.order.billing.street).toBe("Nová 17");
  expect(state.writes[0]!.body).toEqual({
    billing: { ...state.order.billing },
    shipping: { ...state.order.shipping },
    note: "Domluvená změna adresy.",
  });
  await expect(
    page.getByRole("button", { name: "Potvrdit a odeslat cenu", exact: true }),
  ).toBeDisabled();
  await expect(page.getByRole("link", { name: "Zobrazit podklad", exact: true })).toHaveAttribute(
    "href",
    /\/media\/designs\/team.png$/,
  );
  const item = page.getByRole("region", { name: "Vlastní týmový potisk" });
  await item.getByRole("textbox", { name: "Cena za kus (Kč)", exact: true }).fill("349,90");
  await item.getByRole("button", { name: "Uložit cenu" }).click();
  await expect.poll(() => state.order.total).toBe(69980);
  expect(state.writes.find((write) => write.path.endsWith(`/items/${adminItemId}`))!.body).toEqual({
    unitPrice: 34990,
    quantity: 2,
  });
  await page.getByRole("button", { name: "Potvrdit a odeslat cenu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Potvrdit a odeslat cenu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Znovu odeslat e-mail" })).toBeEnabled();
  await page.getByRole("button", { name: "Znovu odeslat e-mail" }).click();
  await expect(page.getByRole("menuitem", { name: /Potvrzení ceny/ })).toBeVisible();
  await page.keyboard.press("Escape");
  expect(state.order.status).toBe("NEW");
  expect(state.confirms).toBe(1);
  await expect(page.getByLabel(/Zpráva k potvrzení/)).toHaveCount(0);
  expect(state.writes.find((write) => write.path.endsWith("/confirm"))?.body).toEqual({});
  await page.getByRole("textbox", { name: "Cena dopravy (Kč)", exact: true }).fill("79,50");
  await page.getByRole("button", { name: "Nastavit ručně" }).click();
  await expect(
    page.getByRole("button", { name: "Potvrdit a odeslat cenu", exact: true }),
  ).toBeEnabled();
  expect(state.order.total).toBe(77930);
  await page.getByRole("button", { name: "Vrátit automatickou" }).click();
  await expect.poll(() => state.order.shippingCostManual).toBe(false);
  await page.getByRole("button", { name: "Potvrdit a odeslat cenu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Potvrdit a odeslat cenu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Znovu odeslat e-mail" })).toBeEnabled();
  await page
    .getByRole("region", { name: "Platba" })
    .getByRole("button", { name: "Uhrazeno", exact: true })
    .click();
  await expect.poll(() => state.order.paymentStatus).toBe("PAID");
  expect(state.order.status).toBe("NEW");
  await page.getByRole("button", { name: "Ve výrobě", exact: true }).click();
  await expect(item.getByRole("button", { name: "Uložit cenu" })).toBeDisabled();
  await expect(page.getByRole("button", { name: "Uložit údaje" })).toBeDisabled();
  expect(state.order.status).toBe("PROCESSING");
  await page.getByRole("textbox", { name: "Sledovací číslo", exact: true }).fill("Z123456");
  await page
    .getByRole("region", { name: "Expedice" })
    .getByRole("button", { name: "Uložit", exact: true })
    .click();
  await expect.poll(() => state.order.trackingNumber).toBe("Z123456");
  await page.getByRole("link", { name: "← Objednávky" }).click();
  await page.getByRole("button", { name: /Další filtry/ }).click();
  await expect(page.getByRole("combobox", { name: "Stav objednávky", exact: true })).toHaveText(
    "Nová",
  );
  await expect(page.getByText("Žádná objednávka neodpovídá hledání.")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Stránkování objednávek" })).toBeVisible();
  await expect(page.getByText("Žádné stránky")).toBeVisible();
});

test("shows active advanced filters even when collapsed and clears them without changing the sort", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  await page.goto(
    "/admin/objednavky?status=NEW&hasCustom=true&createdFrom=2026-11-01&ordering=-total&page=2",
  );
  const toggle = page.getByRole("button", { name: "Další filtry (3)" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByText(/Zobrazeno/)).toHaveCount(0);
  const filters = page.getByRole("region", { name: "Filtry objednávek" });
  await expect(filters.getByRole("combobox", { name: "Řazení" })).toHaveCount(0);
  await expect(page.getByRole("columnheader", { name: "Stav", exact: true })).toBeAttached();
  await toggle.click();
  await expect(filters.getByRole("combobox", { name: "Řazení" })).toHaveText("Částka sestupně");
  await expect(page.getByRole("combobox", { name: "Vlastní potisk", exact: true })).toHaveText(
    "S vlastním potiskem",
  );
  await toggle.click();
  const dateChip = page.getByRole("button", { name: "Odebrat filtr Od data: 2026-11-01" });
  await dateChip.press("Delete");
  await expect.poll(() => state.lists.at(-1)?.get("createdFrom")).toBeNull();
  expect(state.lists.at(-1)?.get("hasCustom")).toBe("true");
  expect(state.lists.at(-1)?.get("page")).toBe("1");
  await page
    .getByRole("group", { name: "Aktivní filtry" })
    .getByRole("button", { name: "Vymazat filtry" })
    .click();
  await expect(page).toHaveURL(/\?ordering=-total$/);
  await page.getByRole("button", { name: "Další filtry", exact: true }).click();
  await expect(page.getByRole("combobox", { name: "Řazení" })).toHaveText("Částka sestupně");
});

test("stacks complete item details in one cell of a single order row", async ({
  page,
}, testInfo) => {
  const state = await mockAdminOrders(page, 1);
  await page.setViewportSize({ width: 1440, height: 900 });
  state.order.customer.firstName = "Jana Marie";
  state.order.customer.lastName = "Nováková Svobodová";
  state.order.note = "Prosím dodat do pátku.\nBílý potisk na záda.";
  state.order.total = 123400;
  state.order.trackingNumber = "Z 436 0887 349";
  state.order.items[0]!.unitPrice = 25000;
  state.order.items = [
    ...state.order.items,
    {
      ...state.order.items[0]!,
      id: "80000000-0000-0000-0000-000000000099",
      itemLabel: "Druhý potisk",
      size: "XL",
      quantity: 3,
      unitPrice: 10000,
      customText: "Druhý text",
    },
  ];
  await page.goto("/admin/objednavky");
  const table = page.getByRole("table", { name: "Objednávky" });
  await expect(table.getByText(/Celkem na stránce/)).toHaveCount(0);
  const row = table.getByRole("row").nth(1);
  await expect(table.getByRole("row")).toHaveCount(2);
  await expect(table.locator("[rowspan]")).toHaveCount(0);
  await expect(row.getByRole("listitem")).toHaveCount(2);
  await expect(row).toContainText("Vlastní týmový potisk");
  await expect(row).toContainText("500 Kč");
  await expect(row.getByRole("listitem").nth(0)).toContainText("2×");
  await expect(row.getByRole("listitem").nth(0).locator("strong")).toHaveText(
    "Vlastní týmový potisk",
  );
  await expect(row.getByRole("listitem").nth(0)).toContainText("Pánské · Bílá · L · 500 Kč");
  await expect(row.getByRole("listitem").nth(1)).toContainText("3×");
  await expect(row.getByRole("listitem").nth(1).locator("strong")).toHaveText("Druhý potisk");
  await expect(row.getByRole("listitem").nth(1)).toContainText("Pánské · Bílá · XL · 300 Kč");
  expect(await table.getByRole("columnheader").allTextContents()).toEqual([
    "Objednávka",
    "Položky",
    "Platba",
    "Doprava",
    "Stav",
    "Poznámka",
    "Akce",
  ]);
  await expect(page.getByRole("group", { name: "Rychlé pohledy" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Obnovit", exact: true })).toHaveCount(0);
  await expect(row.getByRole("button", { name: /Tisk štítku/ })).toHaveCount(1);
  await expect(row.getByRole("button", { name: /Vytvořit fakturu/ })).toHaveCount(1);
  await expect(table.getByText(state.order.note!, { exact: true })).toHaveCSS(
    "white-space",
    "pre-wrap",
  );
  await expect(table.getByText(state.order.note!, { exact: true })).toBeVisible();
  await expect(row.getByRole("rowheader").locator("time")).toHaveAttribute(
    "datetime",
    state.order.createdAt,
  );
  await expect(table.getByRole("table")).toHaveCount(0);
  await expect(row).toContainText("Bílá");
  await expect(row).toContainText("Pánské");
  await expect(row).toContainText(state.order.trackingNumber!);
  await expect(row.getByRole("rowheader")).toContainText(/1\s?234 Kč/);
  await expect(page.getByRole("heading", { name: "Objednávky", exact: true })).toHaveCount(1);
  const pagination = page.getByRole("navigation", { name: "Stránkování objednávek" });
  await expect(pagination).toBeVisible();
  await expect(pagination.getByRole("button", { name: "Další strana" })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("orders-desktop.png"), fullPage: true });
});

test("admin content uses the available width instead of a centered maximum", async ({ page }) => {
  await mockAdminOrders(page, 1);
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/admin/objednavky");
  await expect(page.getByRole("table", { name: "Objednávky" })).toBeVisible();
  const layout = await page.locator(".admin-content").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      width: element.getBoundingClientRect().width,
      padding: parseFloat(style.paddingLeft),
      maxWidth: style.maxWidth,
    };
  });
  expect(layout.maxWidth).toBe("none");
  expect(layout.width).toBeGreaterThan(1600);
  expect(layout.padding).toBeLessThanOrEqual(16);
  const content = await page.locator(".admin-content").boundingBox();
  const table = await page
    .getByRole("region", { name: "Zobrazení tabulky: Objednávky" })
    .boundingBox();
  expect(table!.width).toBeGreaterThan(content!.width - 40);
});

test("selects whole years and calendar months atomically and preserves other filters", async ({
  page,
}) => {
  const state = await mockAdminOrders(page, 1);
  await page.goto("/admin/objednavky?hasCustom=true&page=2");
  const period = page.getByRole("group", { name: "Období objednávek" });
  await period.getByRole("button", { name: "2024", exact: true }).click();
  await expect.poll(() => state.lists.at(-1)?.get("createdFrom")).toBe("2024-01-01");
  await expect.poll(() => state.lists.at(-1)?.get("createdTo")).toBe("2024-12-31");
  await period.getByRole("button", { name: "únor", exact: true }).click();
  await expect.poll(() => state.lists.at(-1)?.get("createdTo")).toBe("2024-02-29");
  expect(state.lists.at(-1)?.get("createdFrom")).toBe("2024-02-01");
  expect(state.lists.at(-1)?.get("hasCustom")).toBe("true");
  expect(state.lists.at(-1)?.get("page")).toBe("1");
  await expect(period.getByRole("button", { name: "únor", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await period.getByRole("button", { name: "Všechna období", exact: true }).click();
  await expect.poll(() => state.lists.at(-1)?.get("createdFrom")).toBeNull();
  expect(state.lists.at(-1)?.get("createdTo")).toBeNull();
  await page.getByRole("button", { name: /Další filtry/ }).click();
  await page.getByRole("combobox", { name: "Stav objednávky", exact: true }).click();
  await page.getByRole("option", { name: "Nová", exact: true }).click();
  await expect.poll(() => state.lists.at(-1)?.get("status")).toBe("NEW");
});

test("uses standard table scrolling without overflowing the mobile page", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await mockAdminOrders(page, 1);
  await page.goto("/admin/objednavky");
  const region = page.getByRole("region", { name: "Zobrazení tabulky: Objednávky" });
  await expect(page.getByRole("link", { name: "TRK-2026-0042", exact: true })).toBeVisible();
  await region.scrollIntoViewIfNeeded();
  await region.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  await expect(page.getByRole("columnheader", { name: "Akce", exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page.screenshot({ path: testInfo.outputPath("orders-mobile.png"), fullPage: true });
});

test("recovers list errors and handles a concurrent lock without pretending a price was saved", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  state.listError = true;
  await page.goto("/admin/objednavky");
  await expect(page.getByRole("alert")).toContainText("Objednávky");
  state.listError = false;
  await page.getByRole("button", { name: /Zkusit znovu/ }).click();
  await page.getByRole("link", { name: "TRK-2026-0042", exact: true }).click();
  const item = page.getByRole("region", { name: "Vlastní týmový potisk" });
  await item.getByRole("textbox", { name: "Cena za kus (Kč)", exact: true }).fill("100");
  state.rejectWrite = true;
  await item.getByRole("button", { name: "Uložit cenu" }).click();
  await expect(page.getByRole("alert")).toContainText("uzamčená");
  await expect(item.getByRole("button", { name: "Uložit cenu" })).toBeDisabled();
  expect(state.order.items[0]!.unitPrice).toBeNull();
  expect(state.writes).toHaveLength(1);
  expect(state.writes[0]!.path).toContain(`/items/${adminItemId}`);
});

test("a lost confirmation response requires a refresh, not an automatic duplicate email", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  state.order.items[0]!.unitPrice = 0;
  state.order.subtotal = 0;
  state.order.total = 0;
  state.loseConfirmation = true;
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto(`/admin/objednavky/${adminOrderId}`);
  await page.getByRole("button", { name: "Potvrdit a odeslat cenu", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Výsledek změny není potvrzený");
  await expect(
    page.getByRole("button", { name: "Potvrdit a odeslat cenu", exact: true }),
  ).toBeDisabled();
  expect(state.confirms).toBe(1);
  await page.getByRole("button", { name: "Načíst aktuální stav", exact: true }).click();
  await expect(page.getByRole("button", { name: "Potvrdit a odeslat cenu" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Znovu odeslat e-mail" })).toBeEnabled();
  expect(state.confirms).toBe(1);
  expect(state.writes).toHaveLength(1);
});

test("every order row always offers a shipping label and an invoice action", async ({ page }) => {
  const state = await mockAdminOrders(page);
  Object.assign(state.order, {
    status: "PROCESSING",
    carrier: { id: "90000000-0000-0000-0000-000000000001", name: "Packeta", code: "PACKETA" },
    deliveryType: "HOME_DELIVERY",
    total: 69900,
  });
  let shipmentPosts = 0;
  let labelDownloads = 0;
  await page.route(`**/api/v1/admin/orders/${adminOrderId}/shipment`, async (route) => {
    shipmentPosts++;
    expect(route.request().postDataJSON()).toEqual({ weight: "0.5" });
    state.order.carrierShipmentId = "packet-1234";
    await route.fulfill({ json: state.order });
  });
  await page.route(`**/api/v1/admin/orders/${adminOrderId}/shipment/label`, async (route) => {
    labelDownloads++;
    await route.fulfill({ contentType: "application/pdf", body: "%PDF-1.4\nmock label\n%%EOF" });
  });
  let invoiceExports = 0;
  await page.route(
    `**/api/v1/admin/orders/${adminOrderId}/pohoda-invoice/export`,
    async (route) => {
      invoiceExports++;
      state.order.pohodaInvoice = {
        status: "ISSUED",
        pohodaInvoiceNumber: "2026001",
        lastError: "",
        attempts: 1,
        pdfUrl: "/media/pohoda-invoices/test.pdf",
        pdfFetchLastError: "",
        pdfDeliveryLastError: "",
        pdfDeliveryAttempts: 0,
        pdfDeliveredAt: null,
        createdAt: "2026-11-16T10:00:00Z",
      };
      await route.fulfill({ json: state.order });
    },
  );
  await page.route(`**/api/v1/admin/orders/${adminOrderId}/pohoda-invoice/pdf`, async (route) => {
    await route.fulfill({ contentType: "application/pdf", body: "%PDF-1.4\nmock invoice\n%%EOF" });
  });
  page.on("dialog", (dialog) => void dialog.accept());
  await page.goto("/admin/objednavky");
  const row = page.getByRole("row", { name: new RegExp(state.order.orderNumber) });

  // No shipment yet - clicking opens the weight dialog instead of guessing one.
  await row.getByRole("button", { name: /Tisk štítku/ }).click();
  const dialog = page.getByRole("dialog", { name: "Vytvořit zásilku u Packety" });
  await dialog.getByRole("textbox", { name: "Hmotnost (kg)", exact: true }).fill("0,5");
  const download = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Vytvořit a stáhnout štítek", exact: true }).click();
  expect((await download).suggestedFilename()).toBe(`${state.order.orderNumber}-label.pdf`);
  expect(shipmentPosts).toBe(1);
  expect(labelDownloads).toBe(1);
  await expect(dialog).toHaveCount(0);

  // Shipment now exists - the same action re-downloads directly, no dialog.
  const redownload = page.waitForEvent("download");
  await row.getByRole("button", { name: /Tisk štítku/ }).click();
  await redownload;
  expect(labelDownloads).toBe(2);
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // No invoice yet.
  await expect(row.getByRole("button", { name: /Vytvořit fakturu/ })).toBeVisible();
  await expect(row.getByRole("button", { name: /Zobrazit fakturu/ })).toHaveCount(0);
  await row.getByRole("button", { name: /Vytvořit fakturu/ }).click();
  await expect(row.getByRole("button", { name: /Překenerovat fakturu/ })).toBeVisible();
  expect(invoiceExports).toBe(1);
  const invoiceDownload = page.waitForEvent("download");
  await row.getByRole("button", { name: /Zobrazit fakturu/ }).click();
  expect((await invoiceDownload).suggestedFilename()).toBe(
    `${state.order.orderNumber}-faktura.pdf`,
  );
});

test("shows one garment preview per print area instead of one per motif, with a note when sides differ", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  const item = state.order.items[0]!;
  const frontArea = item.placements[0]!.printArea;
  state.order.items = [
    {
      ...item,
      placements: [
        ...item.placements,
        // Two motifs sharing the front - must render as one garment view, not two.
        {
          ...item.placements[0]!,
          id: "80000000-0000-0000-0000-000000000050",
          url: "/media/designs/team-2.png",
          width: 80,
          height: 60,
        },
        // A placement on a different side - a distinct view, but still one garment.
        {
          ...item.placements[0]!,
          id: "80000000-0000-0000-0000-000000000051",
          url: "/media/designs/team-back.png",
          printArea: { ...frontArea, id: "80000000-0000-0000-0000-000000000052", name: "Záda" },
          width: 150,
          height: 150,
        },
      ],
    },
    ...state.order.items.slice(1),
  ];
  await page.goto(`/admin/objednavky/${adminOrderId}`);
  const section = page.getByRole("region", { name: "Vlastní týmový potisk" });
  await expect(section.getByText(/Potisk na 2 stranách · 3 motivy/)).toBeVisible();
  await expect(section.getByRole("img", { name: /Přední strana/ })).toHaveCount(1);
  await expect(section.getByRole("img", { name: /Záda/ })).toHaveCount(1);
  await expect(section.getByText(/Přední strana – 2 motivy/)).toBeVisible();
  await expect(section.getByRole("link", { name: /Zobrazit podklad \(200/ })).toBeVisible();
  await expect(section.getByRole("link", { name: /Zobrazit podklad \(80/ })).toBeVisible();
});

test("groups catalog variants and renders their print without custom placements", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  await page.route("**/media/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" fill="orange"/></svg>',
    }),
  );
  const custom = state.order.items[0]!;
  const area = { id: "back", name: "Záda", widthMm: 200, heightMm: 300, xMm: 100, yMm: 120 };
  await page.route("**/api/v1/catalog/options", (route) =>
    route.fulfill({
      json: {
        ...options,
        productTypes: [{ ...options.productTypes[0], printAreas: [area] }],
        garmentMockups: [
          {
            productTypeId: custom.productType.id,
            cutId: custom.cut.id,
            printAreaId: area.id,
            url: "/media/back.png",
          },
        ],
      },
    }),
  );
  const catalog = {
    ...custom,
    id: "catalog",
    isCustom: false,
    motif: { id: "bitcoin", slug: "bitcoin", name: "Bitcoin" },
    designImageUrl: "/media/bitcoin.png",
    previewPlacement: {
      productTypeId: custom.productType.id,
      printAreaId: area.id,
      scale: 50,
      horizontal: 0,
      vertical: 50,
    },
    customText: "",
    placements: [],
    itemLabel: "Bitcoin M",
    size: "M" as const,
    unitPrice: 59900,
  };
  state.order.items = [
    custom,
    catalog,
    { ...catalog, id: "catalog2", itemLabel: "Bitcoin S", size: "S", productionStatus: "DONE" },
  ];
  await page.goto(`/admin/objednavky/${adminOrderId}`);
  const group = page.getByRole("region", { name: "Bitcoin M" });
  await expect(group.getByRole("row")).toHaveCount(3);
  await expect(group.locator("svg image").nth(1)).toHaveAttribute("href", /bitcoin\.png$/);
  await expect(group.getByText("Hotovo")).toBeVisible();
  await expect(group.locator("svg image").first()).toHaveAttribute("href", /back\.png$/);
  await expect(group.locator("svg image").nth(1)).toHaveAttribute("x", "188.5");
  await expect(group.locator("svg image").nth(1)).toHaveAttribute("width", "188.5");
  await group.getByRole("button", { name: /Zvětšit náhled – Záda/ }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Všechny položky" }).click();
  await expect(page.getByRole("region", { name: "Bitcoin S" })).toBeVisible();
});
test("combines custom sizes only when the artwork and print position match", async ({ page }) => {
  const state = await mockAdminOrders(page);
  const item = state.order.items[0]!;
  const placement = item.placements[0]!;
  state.order.items = [
    item,
    { ...item, id: "second", size: "S", placements: [{ ...placement, id: "other" }] },
    {
      ...item,
      id: "third",
      itemLabel: "Posunutý potisk",
      placements: [{ ...placement, id: "shift", x: 20 }],
    },
  ];
  await page.goto(`/admin/objednavky/${adminOrderId}`);
  await expect(page.getByRole("region", { name: item.itemLabel }).getByRole("row")).toHaveCount(3);
  await expect(page.getByRole("region", { name: "Posunutý potisk" }).getByRole("row")).toHaveCount(
    2,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("writes a custom customer email independently of confirmation and retains the draft on failure", async ({
  page,
}) => {
  const state = await mockAdminOrders(page);
  state.order.isLocked = true;
  let calls = 0;
  await page.route(`**/api/v1/admin/orders/${adminOrderId}/message`, (route) => {
    expect(route.request().headers()["x-csrftoken"]).toBe("bootstrap-token");
    expect(route.request().postDataJSON()).toEqual({
      expectedEmail: state.order.customer.email,
      subject: "Změna potisku",
      message: "Je možné změnit barvu?",
    });
    calls++;
    return route.fulfill({ status: calls === 1 ? 503 : 204 });
  });
  await page.goto(`/admin/objednavky/${adminOrderId}`);
  await page.getByRole("button", { name: "Napsat zákazníkovi" }).click();
  const dialog = page.getByRole("dialog", { name: "Napsat zákazníkovi" });
  await expect(dialog).toContainText(state.order.customer.email);
  const send = dialog.getByRole("button", { name: "Odeslat zprávu" });
  await expect(send).toBeDisabled();
  await dialog.getByLabel("Předmět").fill("Změna potisku");
  const body = dialog.getByRole("textbox", { name: /Zpráva/ });
  await body.fill("Je možné změnit barvu?");
  await send.click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(body).toHaveValue("Je možné změnit barvu?");
  await send.click();
  await expect(page.getByText(/byl předán k odeslání/)).toBeVisible();
  expect(calls).toBe(2);
  expect(state.writes).toEqual([]);
});
