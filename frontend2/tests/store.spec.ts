import { expect, test } from "@playwright/test";
import type { Request } from "@playwright/test";
import { mockStoreApi, mockAuthApi, motifs, options } from "./api-fixtures";

test.beforeEach(async ({ page }) => mockStoreApi(page));

test("opens on the default color and keeps the dynamic preview before the photos", async ({
  page,
}) => {
  const [white, black] = options.colors;
  const variant = options.garmentVariants[0]!;
  const { productTypeId, cutId } = variant;
  const png = "/media/design.png";
  const blank = "/media/blank.png";
  const whitePng =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC";
  const magentaPng =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z/AfAAQAAf8iCjrwAAAAAElFTkSuQmCC";
  await page.route("**/media/*.png", (route) =>
    route.fulfill({
      contentType: "image/png",
      body: Buffer.from(route.request().url().endsWith(png) ? magentaPng : whitePng, "base64"),
    }),
  );
  await page.route("**/api/v1/catalog/options", (route) =>
    route.fulfill({
      json: {
        ...options,
        garmentMockups: [{ productTypeId, cutId, url: blank }],
      },
    }),
  );
  await page.route("**/api/v1/motifs/motiv-1", (route) =>
    route.fulfill({
      json: {
        ...motifs[0],
        designImageUrl: png,
        defaultColorId: black!.id,
        variants: [white!, black!].map((color) => ({ ...variant, colorId: color.id })),
        images: [
          {
            url: "/media/finished.png",
            altText: "Hotové černé tričko",
            productTypeId,
            cutId,
            colorId: black!.id,
          },
        ],
      },
    }),
  );
  await page.goto("/produkt/motiv-1");
  const preview = page.getByRole("img", { name: /Ilustrační náhled/ });
  await expect(preview.locator("image").first()).toHaveAttribute("href", new RegExp(`${blank}$`));
  await expect(preview.locator("image").last()).toHaveAttribute("href", new RegExp(`${png}$`));
  await expect(page.getByRole("radio", { name: "Černá", exact: true })).toBeChecked();
  await expect(page.getByRole("button", { name: "Zobrazit automatický náhled" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const pixels = async () => {
    const screenshot = await preview.screenshot({ animations: "disabled" });
    return page.evaluate(async (base64) => {
      const image = new Image();
      image.src = `data:image/png;base64,${base64}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return [0.25, 0.5].map((x) =>
        Array.from(ctx.getImageData(image.width * x, image.height * 0.44, 1, 1).data).slice(0, 3),
      );
    }, screenshot.toString("base64"));
  };
  await expect.poll(pixels).toEqual([
    [0, 0, 0],
    [255, 0, 255],
  ]);
  await page.getByRole("button", { name: "Hotové černé tričko, obrázek 2" }).click();
  await expect(page.getByRole("img", { name: "Hotové černé tričko" })).toBeVisible();
  await page.getByRole("radio", { name: "Bílá", exact: true }).check();
  await expect(preview.locator("feFlood")).toHaveAttribute("flood-color", white!.hexValue);
  await expect.poll(pixels).toEqual([
    [255, 255, 255],
    [255, 0, 255],
  ]);
  await expect(page.getByRole("img", { name: "Hotové černé tričko" })).toHaveCount(0);
});

test("desktop and mobile menus follow the homepage sections", async ({ page }) => {
  await page.goto("/");
  const links = ["Sezóna", "Naše potisky", "Vlastní potisk", "Naše práce", "FAQ", "Kontakty", "Obchodní podmínky"];
  await expect(page.locator(".nav-links > a, .nav-dropdown > a")).toHaveText(links);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Otevřít navigaci" }).click();
  await expect(page.locator(".mobile-nav-link")).toContainText(links);
});

test("FAQ stays highlighted when the page ends before FAQ reaches the header", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1500 });
  await page.goto("/");
  const active = page.locator(".nav-links a.active");
  await page.locator(".nav-links").getByRole("link", { name: "FAQ" }).click();
  await expect(active).toHaveText("FAQ");
  await page.locator(".nav-links").getByRole("link", { name: "Naše práce" }).click();
  await expect(active).toHaveText("Naše práce");
});

test("hides the season link in both menus without an active season", async ({ page }) => {
  await page.route("**/api/v1/catalog/season", (route) => route.fulfill({ status: 404 }));
  const response = page.waitForResponse("**/api/v1/catalog/season");
  await page.goto("/");
  await response;
  await expect(page.locator(".nav-links a[href='/#sezona']")).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Otevřít navigaci" }).click();
  await expect(page.getByRole("navigation", { name: "Mobilní navigace" })).toBeVisible();
  await expect(page.locator("a[href='/#sezona']")).toHaveCount(0);
});

test("home, default artwork, gallery, seasonal banner and FAQ", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Triko z hor, které má duši." })).toBeVisible();
  await expect(page.getByLabel("Pozadí hero")).toHaveCount(0);
  await page.getByRole("button", { name: "Prohlédnout vše" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Další fotografie" }).click();
  await expect(page.locator(".gallery-caption")).toContainText("2 / 9");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: "Vánoce" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Sezóna", exact: true })).toBeVisible();
  await expect(page.locator("#sezona .product-strip .product-card")).toHaveCount(3);
  // The CTA links to the season's own id (short URL), not a long list of
  // motif UUIDs, and the catalog then shows only that season's motifs.
  await page.getByRole("link", { name: "Vánoční motivy →" }).click();
  await expect(page).toHaveURL(/\/tricka\?sezona=.+&nazev=V%C3%A1noce$/);
  await expect(page.locator(".catalog-summary")).toContainText("Výběr: Vánoce");
  await expect(page.locator(".catalog-grid .product-card")).toHaveCount(3);
  await page.goBack();
  await page.getByRole("button", { name: "Odkud jsou motivy?" }).click();
  await expect(page.getByText("Motivy navrhujeme v Krkonoších")).toBeVisible();
  expect(errors).toEqual([]);
});

test("catalog filters, pagination, product options and persistent cart", async ({ page }) => {
  await page.goto("/tricka");
  await expect(page.locator(".catalog-grid .product-card")).toHaveCount(12);
  await expect(page.locator(".pagination-bar")).toContainText("z 14 motivů");
  await page.getByRole("link", { name: "Bitcoin", exact: true }).click();
  await expect(page).toHaveURL(/kategorie=bitcoin/);
  await expect(page.locator(".pagination-bar")).toContainText("z 13 motivů");
  await page.getByRole("link", { name: "Stránka 2", exact: true }).click();
  await expect(page.locator(".catalog-grid .product-card")).toHaveCount(1);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /tricka\?kategorie=bitcoin&strana=2$/,
  );
  await expect(page).toHaveTitle(/Bitcoin.*strana 2/);
  await page.locator(".product-card-link").first().click();
  await expect(page).toHaveURL(/\/produkt\/motiv-13$/);
  await expect(page.locator('meta[property="og:type"]')).toHaveAttribute("content", "product");
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(1);
  await page.getByRole("radio", { name: "Bílá", exact: true }).click();
  await expect(page.getByRole("radio", { name: "M", exact: true })).toHaveCount(0);
  await page.getByRole("radio", { name: "L", exact: true }).check();
  await expect(page.locator(".product-price")).toContainText("699 Kč");
  await page.getByLabel("Počet kusů", { exact: true }).fill("2");
  await page.getByRole("button", { name: "Přidat do košíku" }).click();
  await expect(page.getByRole("button", { name: "Košík, počet položek: 2" })).toBeVisible();
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("trikonos-cart-v2") ?? "[]"),
  );
  expect(stored[0]).toMatchObject({
    kind: "catalog",
    motifId: "10000000-0000-0000-0000-000000000013",
    unitPrice: 69900,
    size: "L",
    quantity: 2,
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Košík, počet položek: 2" })).toBeVisible();
  await page.goto("/produkt/neexistuje");
  await expect(page.getByRole("heading", { name: "Tohle tričko jsme nenašli." })).toBeVisible();
});

test("catalog failure can be retried and an empty catalog does not fall back to demo products", async ({
  page,
}) => {
  let failing = true;
  await page.route(/\/api\/v1\/motifs(?:\?.*)?$/, (route) =>
    route.fulfill(
      failing
        ? { status: 400, json: {} }
        : { json: { count: 0, results: [], next: null, previous: null } },
    ),
  );
  await page.goto("/tricka");
  await expect(page.getByRole("alert")).toContainText("Produkty se nepodařilo načíst.");
  failing = false;
  await page.getByRole("button", { name: "Zkusit znovu", exact: true }).click();
  await expect(page.getByText("Žádné motivy neodpovídají výběru.")).toBeVisible();
  await expect(page.locator(".product-card")).toHaveCount(0);
});

test("custom print does not invent options when no active print area exists", async ({ page }) => {
  await page.goto("/vlastni-potisk");
  const section = page.locator("#vlastni-potisk");
  await expect(
    section.getByText("Vlastní potisk zatím není dostupný.", { exact: false }),
  ).toBeVisible();
  await expect(section.getByRole("button", { name: "Přidat návrh do košíku" })).toBeDisabled();
});

test("admin search and navigation across all routes", async ({ page }) => {
  await mockAuthApi(page, true);
  await page.goto("/admin/objednavky");
  await expect(page.locator(".admin-header h1")).toHaveText("Objednávky");
  await page.getByRole("searchbox", { name: "Hledat v objednávkách", exact: true }).fill("Petra");
  await expect(page.getByText("Žádná objednávka neodpovídá hledání.")).toBeVisible();
  await expect(page.getByRole("cell", { name: "Jan Novák" })).toHaveCount(0);
  await page
    .getByRole("searchbox", { name: "Hledat v objednávkách", exact: true })
    .fill("nic-takoveho");
  await expect(page.getByRole("status")).toContainText("Žádná objednávka");
  for (const [route, heading] of [
    ["objednavky", "Objednávky"],
    ["produkty", "Motivy"],
    ["klienti", "Klienti"],
    ["sezony", "Sezóny"],
    ["ciselniky", "Číselníky"],
  ]) {
    await page.goto(`/admin/${route}`);
    await expect(page.locator(".admin-header h1")).toHaveText(heading!);
  }
});

test("login sends credentials only to the auth endpoint and does not persist them", async ({
  page,
}) => {
  const apiCalls: Request[] = [];
  page.on("request", (request) => {
    if (request.url().startsWith("http://localhost:8000/")) apiCalls.push(request);
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Login", exact: true }).click();
  await page.getByRole("textbox", { name: "E-mail", exact: true }).fill("admin@example.com");
  await page.getByLabel(/^Heslo/).fill("not-stored");
  await page.getByRole("button", { name: "Přihlásit se" }).click();
  await expect(page).toHaveURL("/admin");
  for (const request of apiCalls) {
    if (request.url().endsWith("/admin/auth/login")) {
      expect(request.method()).toBe("POST");
      expect(request.postDataJSON()).toEqual({
        email: "admin@example.com",
        password: "not-stored",
      });
      expect(request.headers()["x-csrftoken"]).toBe("bootstrap-token");
    } else {
      expect(request.method()).toBe("GET");
      expect(request.postData()).toBeNull();
    }
  }
  expect(apiCalls.some((request) => request.url().endsWith("/admin/auth/login"))).toBe(true);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain("not-stored");
});

test("Instagram gallery links each preview to its post", async ({ page }) => {
  const posts = Array.from({ length: 10 }, (_, index) => ({
    image: `/assets/nase-prace/sportovni-potisk.webp?post=${index}`,
    permalink: `https://www.instagram.com/p/${index}/`,
  }));
  await page.route("**/api/v1/instagram", (route) => route.fulfill({ json: posts }));
  await page.goto("/");
  await expect(page.locator(".work-group").first().locator("button")).toHaveCount(10);
  await page.getByRole("button", { name: "Prohlédnout vše" }).click();
  await page.getByRole("button", { name: "Předchozí fotografie" }).click();
  await expect(page.locator(".gallery-caption")).toContainText("10 / 10");
  await expect(page.locator(".gallery-caption a")).toHaveAttribute("href", posts[9]!.permalink);
});

test("Google reviews load on scroll and link to the author and review form", async ({ page }) => {
  let calls = 0;
  await page.route("**/api/v1/google-reviews", (route) => {
    calls++;
    return route.fulfill({
      json: {
        reviews: [
          { author: "Eva", rating: 4, text: "Potisk drží.", profile: "https://google.com/author" },
        ],
        read: "https://google.com/read",
        write: "https://google.com/write",
        providers: [],
      },
    });
  });
  await page.goto("/");
  const section = page.locator(".reviews-grid");
  await expect(section).toBeAttached();
  expect(calls).toBe(0);
  await section.scrollIntoViewIfNeeded();
  await expect(section.getByLabel("Hodnocení: 4 z 5")).toBeVisible();
  await expect(section.getByRole("link", { name: "Eva" })).toHaveAttribute(
    "href",
    "https://google.com/author",
  );
  await expect(section.getByText(/Napsat recenzi/)).toHaveAttribute(
    "href",
    "https://google.com/write",
  );
  expect(calls).toBe(1);
});
