import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type { CartValidate } from "../src/api/generated/models";
import { mockStoreApi, options, motifs } from "./api-fixtures";

const areaId = "40000000-0000-0000-0000-000000000001";
const squareId = "40000000-0000-0000-0000-000000000002";
const backId = "40000000-0000-0000-0000-000000000003";
const hoodieId = "50000000-0000-0000-0000-000000000002";
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=",
  "base64",
);
async function mockCustomOptions(page: Page) {
  await mockStoreApi(page);
  await page.route("**/api/v1/catalog/options", (route) =>
    route.fulfill({
      json: {
        ...options,
        garmentVariants: [
          ...options.garmentVariants,
          { ...options.garmentVariants[0]!, productTypeId: hoodieId },
        ],
        productTypes: [
          {
            ...options.productTypes[0],
            printAreas: [
              { id: areaId, name: "Přední strana", widthMm: 300, heightMm: 400 },
              { id: squareId, name: "Kapsa", widthMm: 100, heightMm: 100 },
            ],
          },
          {
            ...options.productTypes[0],
            id: hoodieId,
            name: "Mikina",
            printAreas: [{ id: backId, name: "Záda", widthMm: 250, heightMm: 350 }],
          },
        ],
      },
    }),
  );
  await page.route("**/media/designs/*.png", (route) =>
    route.fulfill({ body: png, contentType: "image/png" }),
  );
  // The "Naše potisky" gallery only lists motifs that already have a main
  // image; the shared `motifs` fixture leaves that null, so give this test
  // its own copy with one set.
  await page.route(/\/api\/v1\/motifs(?:\?.*)?$/, (route) =>
    route.fulfill({
      json: {
        count: motifs.length,
        next: null,
        previous: null,
        results: motifs.map((motif) => ({ ...motif, mainImage: "/media/designs/test.png" })),
      },
    }),
  );
}
function uploadResponse(sequence = 1) {
  return {
    fileToken: `signed-token-${sequence}`,
    url: `/media/designs/${sequence}.png`,
    fileName: `${sequence}.png`,
    size: 100,
    mimeType: "image/png",
    widthPx: 200,
    heightPx: 100,
  };
}

test("uploads a selected design, edits backend-sized placement and validates a persistent mixed cart", async ({
  page,
}) => {
  await mockCustomOptions(page);
  await page.addInitScript(
    (item) => {
      if (!localStorage.getItem("trikonos-cart-v2"))
        localStorage.setItem("trikonos-cart-v2", JSON.stringify([item]));
    },
    {
      kind: "catalog",
      motifId: motifs[0]!.id,
      productTypeId: options.productTypes[0]!.id,
      cutId: options.cuts[0]!.id,
      colorId: options.colors[0]!.id,
      size: "L",
      quantity: 1,
      name: "Katalogový motiv",
      unitPrice: 69900,
    },
  );
  await page.route("**/api/v1/uploads/designs", (route) => {
    expect(route.request().headers()["x-csrftoken"]).toBe("bootstrap-token");
    expect(route.request().headers()["content-type"]).toMatch(/^multipart\/form-data; boundary=/);
    return route.fulfill({ status: 201, json: uploadResponse() });
  });
  const requests: CartValidate[] = [];
  await page.route("**/api/v1/cart/validate", (route) => {
    const body = route.request().postDataJSON() as CartValidate;
    requests.push(body);
    return route.fulfill({
      json: {
        items: body.items.map((item) => ({
          valid: true,
          errors: [],
          itemLabel: item.isCustom
            ? "Vlastní potisk / Tričko / Pánské / Černá / L"
            : "Katalogový motiv",
          unitPrice: item.isCustom ? 29900 : 69900,
          lineTotal: (item.isCustom ? 29900 : 69900) * item.quantity,
        })),
        subtotal: null,
        shippingCost: null,
        total: null,
      },
    });
  });
  await page.goto("/vlastni-potisk");
  const section = page.locator("#vlastni-potisk");
  const printArea = section.locator(".print-area");
  const fullWidth = Number(await printArea.getAttribute("width"));
  await section.getByRole("button", { name: "Naše potisky", exact: true }).click();
  await page.getByRole("button", { name: "Motiv 1", exact: true }).click();
  await expect(section.locator(".design-dimensions")).toContainText("Motiv 1.png");
  const move = section.getByRole("button", { name: "Posunout potisk." });
  const before = await move.getAttribute("y");
  const centeredX = await move.getAttribute("x");
  await move.focus();
  await page.keyboard.press("ArrowDown");
  await expect(move).not.toHaveAttribute("y", before!);
  await page.keyboard.press("ArrowRight");
  await expect(move).not.toHaveAttribute("x", centeredX!);
  const bounds = await move.boundingBox();
  if (!bounds) throw new Error("Missing design move handle");
  const beforeX = await move.getAttribute("x");
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 30, bounds.y + bounds.height / 2 + 20);
  await page.mouse.up();
  await expect(move).not.toHaveAttribute("x", beforeX!);
  const width = await move.getAttribute("width");
  await section.getByRole("button", { name: "Změnit velikost potisku." }).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(move).not.toHaveAttribute("width", width!);
  await section.getByRole("button", { name: "Obnovit umístění" }).click();
  await expect(move).toHaveAttribute("y", before!);
  await expect(move).toHaveAttribute("x", centeredX!);
  await section.getByRole("combobox", { name: "Tisková plocha" }).click();
  await page.getByRole("option", { name: "Kapsa (100 × 100 mm)" }).click();
  expect(Number(await printArea.getAttribute("width"))).toBeCloseTo(fullWidth / 3);
  expect(await printArea.getAttribute("width")).toBe(await printArea.getAttribute("height"));
  await expect(section.getByRole("button", { name: "Obnovit umístění" })).toBeDisabled();
  await section.getByRole("radio", { name: options.colors[1]!.name, exact: true }).click();
  await section.getByRole("combobox", { name: "Velikost" }).click();
  await page.getByRole("option", { name: "L", exact: true }).click();
  const quantity = section.getByRole("spinbutton", { name: "Počet kusů" });
  const addToCart = section.getByRole("button", { name: "Přidat návrh do košíku" });
  await quantity.fill("100");
  await expect(addToCart).toBeDisabled();
  await quantity.fill("2");
  await addToCart.click();
  await page.getByRole("button", { name: "Košík, počet položek: 3" }).click();
  const custom = page.getByRole("region", { name: "Vlastní potisk – Motiv 1.png" });
  await expect(custom).toContainText("Podklad a varianta byly ověřené");
  await expect(custom).toContainText("299 Kč za kus");
  await expect(page.getByRole("region", { name: "Souhrn košíku" })).toContainText("1 297 Kč");
  const input = requests.at(-1)!.items.find((item) => item.isCustom)!;
  expect(input.quantity).toBe(2);
  expect(input).not.toHaveProperty("unitPrice");
  expect(input).not.toHaveProperty("motifId");
  expect(input.placements![0]!.fileToken).toBe("signed-token-1");
  expect(input.placements![0]!.printAreaId).toBe(squareId);
  expect(input.placements![0]!.x! + input.placements![0]!.width).toBeLessThanOrEqual(100);
  expect(input.placements![0]!.y! + input.placements![0]!.height).toBeLessThanOrEqual(100);
  const saved = await page.evaluate(() => localStorage.getItem("trikonos-cart-v2"));
  expect(saved).not.toContain("data:");
  expect(saved).not.toContain("base64");
  await page.reload();
  await expect(page.getByRole("region", { name: "Souhrn košíku" })).toContainText("1 297 Kč");
});

test("stacks the editor on mobile and switches print areas with the garment type", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await mockCustomOptions(page);
  await page.goto("/vlastni-potisk");
  const section = page.locator("#vlastni-potisk");
  const preview = await section.locator(".shirt-preview").boundingBox();
  const panel = await section.locator(".custom-panel").boundingBox();
  expect(panel!.y).toBeGreaterThanOrEqual(preview!.y + preview!.height);
  expect(panel!.x + panel!.width).toBeLessThanOrEqual(375);
  const area = section.getByRole("combobox", { name: "Tisková plocha" });
  await area.click();
  await page.getByRole("option", { name: "Kapsa (100 × 100 mm)" }).click();
  await section.getByRole("combobox", { name: "Typ oblečení" }).click();
  await page.getByRole("option", { name: "Mikina" }).click();
  await expect(area).toHaveText("Záda (250 × 350 mm)");
  await area.click();
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await section.getByRole("combobox", { name: "Typ oblečení" }).click();
  await page.getByRole("option", { name: options.productTypes[0]!.name }).click();
  await expect(area).toHaveText("Přední strana (300 × 400 mm)");
});

test("handles upload rejection and expired file tokens without losing the saved custom draft", async ({
  page,
}) => {
  await mockCustomOptions(page);
  let reject = true;
  await page.route("**/api/v1/uploads/designs", (route) =>
    reject
      ? route.fulfill({
          status: 413,
          json: { error: { code: "FILE_TOO_LARGE", message: "Too large" } },
        })
      : route.fulfill({ status: 201, json: uploadResponse() }),
  );
  await page.route("**/api/v1/cart/validate", (route) =>
    route.fulfill({
      status: 422,
      json: { error: { code: "INVALID_FILE_TOKEN", message: "Expired" } },
    }),
  );
  await page.goto("/vlastni-potisk");
  const section = page.locator("#vlastni-potisk");
  const file = section.getByLabel("Nahrát vlastní potisk", { exact: true });
  await file.setInputFiles({ name: "unsupported.webp", mimeType: "image/webp", buffer: png });
  await expect(section.getByRole("alert")).toContainText("Vyberte PNG nebo JPG");
  await file.setInputFiles({ name: "moje.png", mimeType: "image/png", buffer: png });
  await expect(section.getByRole("alert")).toContainText("příliš velký");
  await expect(section.getByRole("button", { name: "Přidat návrh do košíku" })).toBeDisabled();
  reject = false;
  await file.setInputFiles({ name: "moje.png", mimeType: "image/png", buffer: png });
  await expect(section.locator(".design-dimensions")).toContainText("moje.png");
  await section.getByRole("button", { name: "Přidat návrh do košíku" }).click();
  await page.getByRole("button", { name: "Košík, počet položek: 1" }).click();
  await expect(page.getByRole("alert")).toContainText("neplatný nebo vypršel");
  await expect(page.getByRole("region", { name: "Vlastní potisk – moje.png" })).toBeVisible();
  await page.evaluate(() => {
    const items = JSON.parse(localStorage.getItem("trikonos-cart-v2")!);
    items[0].placements[0].upload.uploadedAt = Date.now() - 8 * 86400000;
    localStorage.setItem("trikonos-cart-v2", JSON.stringify(items));
  });
  await page.reload();
  await expect(page.getByRole("alert")).toContainText("Platnost podkladu vypršela");
  await expect(page.getByRole("link", { name: "Nahrát podklad znovu v editoru" })).toBeVisible();
  await page.getByRole("button", { name: "Odebrat položku" }).click();
  await expect(page.getByText("Košík je prázdný.", { exact: true })).toBeVisible();
});
