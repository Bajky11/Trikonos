import { pickup } from "./data/storeInfo.ts";
import { customPrintExamples } from "./data/customPrintExamples.ts";
import type { CatalogOptionsResponse, MotifDetail } from "./api/generated/models";
import { productSelection } from "./productSelection.ts";

export const pages: Record<string, [string, string]> = {
  "/": [
    "Vtipná trička s potiskem z Krkonoš",
    "Vyber si originální tričko s motivem navrženým a potištěným v Krkonoších. Prohlédni si kolekci Trikonoš nebo nahraj vlastní návrh.",
  ],
  "/tricka": [
    "Všechna trička s potiskem",
    "Prohlédni si kolekci triček Trikonoš. Vyber si motiv podle tématu a v detailu si zvol střih, barvu a velikost.",
  ],
  "/vlastni-potisk": [
    "Tričko s vlastním potiskem",
    "Nahraj obrázek v PNG nebo JPG, vyber si tričko a uprav umístění potisku. V náhledu uvidíš, jak bude tvůj návrh vypadat.",
  ],
  "/kontakt": [
    "Kontakt a osobní odběr v Trutnově",
    "Kontaktuj Trikonoš kvůli objednávce nebo potisku triček pro tým. Najdeš tu také adresu pro osobní odběr a reklamace v Trutnově.",
  ],
  "/obchodni-podminky": [
    "Obchodní podmínky",
    "Informace o objednávce triček, platbě, dopravě, dodání, výměně, vrácení a reklamacích v obchodě Trikonoš.",
  ],
};
export interface SeoData {
  product?: MotifDetail;
  options?: CatalogOptionsResponse;
  category?: string;
  count?: number;
}
export function catalogPath(category = "", page = 1) {
  const params = new URLSearchParams();
  if (category) params.set("kategorie", category);
  if (page > 1) params.set("strana", String(page));
  return "/tricka" + (params.size ? "?" + params : "");
}
export function categoryHeading(slug: string, name: string) {
  const labels: Record<string, string> = {
    damska: "Dámská trička s potiskem",
    detska: "Dětská trička s potiskem",
    narozeninova: "Vtipná trička k narozeninám",
    parova: "Párová trička",
    sportovni: "Sportovní trička",
    filmova: "Filmová trička",
    retro: "Retro trička",
  };
  return Object.hasOwn(labels, slug) ? labels[slug] : "Trička s potiskem – " + name;
}
export function metadata(
  url: URL,
  api: string,
  data: SeoData = {},
  fallback = "Stránka nenalezena",
) {
  const path = url.pathname.replace(/\/+$/, "") || "/";
  const params = url.searchParams;
  const known = Object.hasOwn(pages, path);
  let [heading, description] = known ? pages[path] : [fallback.replace(/ — Trikonoš$/, ""), ""];
  let canonical = known ? url.origin + path : "";
  let image = url.origin + "/assets/bg.jpg";
  const graph: object[] = [];
  const { product, options, category, count } = data;
  let price: string | undefined;
  const organizationId = url.origin + "/#organizace";
  if (path === "/" || path === "/kontakt") {
    graph.push({
      "@type": "Organization",
      "@id": organizationId,
      name: "Trikonoš",
      url: url.origin + "/",
      logo: url.origin + "/assets/logo-main.png",
      telephone: pickup.phone.replaceAll(" ", ""),
      location: {
        "@type": "Place",
        name: "Osobní odběr a reklamace",
        address: {
          "@type": "PostalAddress",
          streetAddress: pickup.street,
          addressLocality: pickup.city,
          postalCode: pickup.postalCode,
          addressCountry: "CZ",
        },
      },
    });
    if (path === "/")
      graph.push({
        "@type": "WebSite",
        name: "Trikonoš",
        url: canonical,
        inLanguage: "cs-CZ",
        publisher: { "@id": organizationId },
      });
    else graph.push({ "@type": "ContactPage", url: canonical, about: { "@id": organizationId } });
  }
  if (path === "/vlastni-potisk")
    image = url.origin + "/custom-print-examples/" + customPrintExamples[0][0];
  if (path === "/tricka") {
    const slug = params.get("kategorie") || "";
    const page = Number(params.get("strana") || 1);
    if (category && slug) {
      heading = categoryHeading(slug, category);
      description =
        heading +
        ". Prohlédni si motivy z kolekce Trikonoš a vyber si střih, velikost a barvu trička.";
    }
    if (page > 1 && Number.isSafeInteger(page)) heading += " – strana " + page;
    canonical = url.origin + catalogPath(slug, page);
    if (
      (slug && !category) ||
      !count ||
      !Number.isSafeInteger(page) ||
      page < 1 ||
      page > Math.ceil(count / 12) ||
      ["q", "sezona", "razeni"].some((key) => params.has(key))
    )
      canonical = "";
  }
  if (product) {
    canonical = url.origin + "/produkt/" + encodeURIComponent(product.slug);
    heading = product.name + " – tričko s potiskem";
    description = (
      product.description?.trim() ||
      heading + " z kolekce Trikonoš. Vyber si velikost, barvu a střih podle dostupných variant."
    )
      .replace(/\s+/g, " ")
      .slice(0, 170);
    const photos = product.images
      .map((photo) => new URL(photo.url, api + "/"))
      .filter((u) => /^https?:$/.test(u.protocol))
      .map((u) => u.href);
    if (photos.length) image = photos[0];
    const type = options && productSelection(product, options).productType;
    if (type) price = ((product.price + type.price) / 100).toFixed(2);
    graph.push({
      "@type": "Product",
      name: product.name,
      url: canonical,
      description,
      brand: { "@type": "Brand", name: "Trikonoš" },
      image: photos.length ? photos : undefined,
      offers: price
        ? { "@type": "Offer", url: canonical, price, priceCurrency: product.currency }
        : undefined,
    });
  }
  if (canonical && path !== "/") {
    const trail = [["Domů", url.origin + "/"]];
    if (product || category) trail.push(["Všechna trička", url.origin + "/tricka"]);
    trail.push([product?.name || heading, canonical]);
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: trail.map(([name, item], i) => ({
        "@type": "ListItem",
        position: i + 1,
        name,
        item,
      })),
    });
  }
  return {
    heading,
    title: heading + " — Trikonoš",
    description,
    canonical,
    image,
    price,
    graph,
    product: !!product,
  };
}
export function escapeHtml(s: string) {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}
export function headHtml(info: ReturnType<typeof metadata>) {
  const { canonical, title, description, image, graph, product } = info;
  const esc = escapeHtml;
  let html = "<title data-seo>" + esc(title) + "</title>";
  if (description) html += '<meta data-seo name="description" content="' + esc(description) + '">';
  if (!canonical) return html + '<meta data-seo name="robots" content="noindex,follow">';
  html +=
    '<link data-seo rel="canonical" href="' +
    esc(canonical) +
    '"><meta data-seo name="robots" content="max-image-preview:large">';
  for (const [key, value] of Object.entries({
    "og:site_name": "Trikonoš",
    "og:locale": "cs_CZ",
    "og:type": product ? "product" : "website",
    "og:title": title,
    "og:description": description,
    "og:url": canonical,
    "og:image": image,
    "twitter:card": "summary_large_image",
    "twitter:title": title,
    "twitter:description": description,
    "twitter:image": image,
  })) {
    html +=
      "<meta data-seo " +
      (key.startsWith("og:") ? "property" : "name") +
      '="' +
      key +
      '" content="' +
      esc(value) +
      '">';
  }
  if (graph.length)
    html +=
      '<script data-seo type="application/ld+json">' +
      JSON.stringify({ "@context": "https://schema.org", "@graph": graph }).replaceAll(
        "<",
        "\\u003c",
      ) +
      "</script>";
  return html;
}
