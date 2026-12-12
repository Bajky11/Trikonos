import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import type {
  AdminSeasonDetail,
  AdminSeasonList,
  AdminSeasonMotifRef,
} from "../src/api/generated/models";
import { mockAuthApi, mockStoreApi } from "./api-fixtures";
import { existingMotif, mockAdminCatalog } from "./admin-catalog-fixtures";

const motifA = { ...existingMotif(), id: "20000000-0000-0000-0000-000000000001", name: "Sob" };
const motifB = {
  ...existingMotif(),
  id: "20000000-0000-0000-0000-000000000002",
  name: "Sněhulák",
  designImageUrl: "/media/designs/snowman.png",
};
const toRef = (motif: typeof motifA): AdminSeasonMotifRef => ({
  id: motif.id,
  name: motif.name,
  slug: motif.slug,
  price: motif.price,
  isActive: motif.isActive,
  mainImage: motif.designImageUrl,
});

async function mockAdminSeasons(page: Page) {
  let seasons: AdminSeasonDetail[] = [];
  const posts: unknown[] = [];
  let sequence = 1;
  const toListItem = (season: AdminSeasonDetail): AdminSeasonList => ({
    id: season.id,
    name: season.name,
    tagline: season.tagline,
    ctaLabel: season.ctaLabel,
    backgroundColor: season.backgroundColor,
    isActive: season.isActive,
    motifCount: season.motifs.length,
    createdAt: season.createdAt,
  });
  await page.route(/\/api\/v1\/admin\/seasons$/, (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      posts.push(body);
      const motifIds: string[] = body.motifIds ?? [];
      if (body.isActive) seasons.forEach((item) => (item.isActive = false));
      const season: AdminSeasonDetail = {
        id: `90000000-0000-0000-0000-${String(sequence++).padStart(12, "0")}`,
        name: body.name,
        tagline: body.tagline ?? "",
        ctaLabel: body.ctaLabel ?? "",
        backgroundColor: body.backgroundColor ?? "#B92D25",
        isActive: !!body.isActive,
        motifs: motifIds.map((id) => toRef([motifA, motifB].find((m) => m.id === id)!)),
        createdAt: "2026-12-12T10:00:00Z",
        updatedAt: "2026-12-12T10:00:00Z",
      };
      seasons.push(season);
      return route.fulfill({ status: 201, json: season });
    }
    return route.fulfill({ json: seasons.map(toListItem) });
  });
  await page.route(/\/api\/v1\/admin\/seasons\/[^/?]+$/, (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1);
    const season = seasons.find((item) => item.id === id)!;
    if (route.request().method() === "DELETE") {
      seasons = seasons.filter((item) => item.id !== id);
      return route.fulfill({ status: 204 });
    }
    if (route.request().method() === "PATCH") {
      const body = route.request().postDataJSON();
      posts.push(body);
      if (body.isActive) seasons.forEach((item) => (item.isActive = false));
      const motifIds: string[] | undefined = body.motifIds;
      const updated: AdminSeasonDetail = {
        ...season,
        ...body,
        motifs: motifIds
          ? motifIds.map((id: string) => toRef([motifA, motifB].find((m) => m.id === id)!))
          : season.motifs,
      };
      seasons = seasons.map((item) => (item.id === id ? updated : item));
      return route.fulfill({ json: updated });
    }
    return route.fulfill({ json: season });
  });
  return { seasons, posts };
}

test("creates a season with an ordered motif picker, a custom color, and activates it", async ({
  page,
}) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await mockAdminCatalog(page, [motifA, motifB]);
  const { posts } = await mockAdminSeasons(page);
  await page.goto("/admin/sezony");
  await page.getByRole("button", { name: "Nová sezóna" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Název" }).fill("Vánoce");
  await dialog.getByRole("textbox", { name: "Podtitulek" }).fill("Trocha kouzla.");
  await dialog.getByRole("textbox", { name: /Text tlačítka/ }).fill("Vánoční motivy");
  await dialog.getByLabel("Zobrazit na webu nyní").check();
  await dialog.getByLabel("Hex kód").fill("#2e7d32");

  const picker = dialog.getByRole("combobox", { name: "Přidat motiv do sezóny" });
  await picker.click();
  await expect(page.getByRole("option", { name: "Sob" })).toBeVisible();
  // The picker shows the raw motif artwork, not a shirt mockup.
  await expect(page.getByRole("option", { name: "Sněhulák" }).getByRole("img")).toHaveAttribute(
    "src",
    /snowman\.png$/,
  );
  await page.getByRole("option", { name: "Sněhulák" }).click();
  await picker.fill("Sob");
  await page.getByRole("option", { name: "Sob" }).click();

  const list = dialog.locator(".season-motif-list");
  await expect(list.locator(".season-motif-row").nth(0)).toContainText("1. Sněhulák");
  await expect(list.locator(".season-motif-row").nth(1)).toContainText("2. Sob");
  await list.getByRole("button", { name: "Posunout nahoru: Sob" }).click();
  await expect(list.locator(".season-motif-row").nth(0)).toContainText("1. Sob");
  await expect(list.locator(".season-motif-row").nth(1)).toContainText("2. Sněhulák");

  await dialog.getByRole("button", { name: "Uložit sezónu" }).click();
  await expect(page.getByText("Sezóna byla vytvořená.")).toBeVisible();

  expect(posts).toEqual([
    {
      name: "Vánoce",
      tagline: "Trocha kouzla.",
      ctaLabel: "Vánoční motivy",
      backgroundColor: "#2E7D32",
      isActive: true,
      motifIds: [motifA.id, motifB.id],
    },
  ]);
  const row = page.getByRole("row", { name: /Vánoce/ });
  await expect(row).toContainText("2");
  await expect(row).toContainText("Aktivní na webu");

  await row.getByRole("button", { name: "Skrýt z webu" }).click();
  await expect.poll(() => posts.at(-1)).toEqual({ isActive: false });
  await expect(row).toContainText("Skrytá");
});

test("deletes a season after confirming", async ({ page }) => {
  await mockStoreApi(page);
  await mockAuthApi(page, true);
  await mockAdminCatalog(page, [motifA]);
  const { seasons } = await mockAdminSeasons(page);
  seasons.push({
    id: "90000000-0000-0000-0000-000000000099",
    name: "Velikonoce",
    tagline: "",
    ctaLabel: "",
    backgroundColor: "#B92D25",
    isActive: false,
    motifs: [],
    createdAt: "2026-12-12T10:00:00Z",
    updatedAt: "2026-12-12T10:00:00Z",
  });
  await page.goto("/admin/sezony");
  await page
    .getByRole("row", { name: /Velikonoce/ })
    .getByRole("button", { name: "Smazat" })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Smazat", exact: true }).click();
  await expect(page.getByText("Sezóna byla smazaná.")).toBeVisible();
  await expect(page.getByRole("row", { name: /Velikonoce/ })).toHaveCount(0);
});
