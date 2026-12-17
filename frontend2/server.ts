import { logRequest, logRenderError } from "./fileLogs.ts";
import { faqs, address, mapHref, pickup, phoneHref } from "./src/data/storeInfo.ts";
import { customPrintExamples } from "./src/data/customPrintExamples.ts";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { catalogPath, escapeHtml as esc, headHtml, metadata, pages } from "./src/seo.ts";
import type {
  Category,
  MotifDetail,
  CatalogOptionsResponse,
  PaginatedMotifListList,
} from "./src/api/generated/models/index.ts";

const site = new URL(process.env.FRONTEND_URL || "http://localhost:8080");
const api = process.env.VITE_API_BASE_URL?.replace(/\/+$/, "") || "http://localhost:8000";
const backend = process.env.INTERNAL_API_URL || api;
const template = readFileSync(new URL("./dist/index.html", import.meta.url), "utf8");
const staging = !["www.trikonos.cz", "trikonos.cz"].includes(site.hostname);
const slugPattern = /^[a-zA-Z0-9_-]{1,255}$/;
// Only redirect legacy category paths when the new catalog actually has that collection.
const legacyCategories = new Set(
  "bitcoin parova retro moudra sportovni narozeninova filmova auto-moto sprosta damska detska merch macomix pup-in-the-pub".split(
    " ",
  ),
);
const missing = new Error("Not found");
async function get<T>(path: string): Promise<T> {
  const response = await fetch(backend + "/api/v1/" + path, {
    headers: { "X-Forwarded-Proto": "https" },
    redirect: "error",
    signal: AbortSignal.timeout(4500),
  });
  if (response.status === 404) throw missing;
  if (!response.ok) throw new Error("Catalog HTTP " + response.status);
  return response.json();
}
const categories = () => get<Category[]>("categories");
const list = (page: number, pageSize: number, category = "") =>
  get<PaginatedMotifListList>(
    `motifs?page=${page}&pageSize=${pageSize}&ordering=position` +
      (category ? "&category=" + encodeURIComponent(category) : ""),
  );
async function sitemap() {
  const paths = new Set(Object.keys(pages));
  const cats = await categories();
  for (const cat of cats) if (cat.motifCount > 0) paths.add(catalogPath(cat.slug));
  for (let page = 1; ; page++) {
    const { results, next, count } = await list(page, 100);
    if (!count) paths.delete("/tricka");
    for (const item of results) paths.add("/produkt/" + encodeURIComponent(item.slug));
    if (!next) break;
    if (page >= 500 || !results.length) throw new Error("Unexpected pagination");
  }
  return (
    '<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
    Array.from(paths, (path) => "<url><loc>" + esc(site.origin + path) + "</loc></url>").join("") +
    "</urlset>"
  );
}
let cachedMap: Promise<string> | undefined;
let expires = 0;
function mapXml() {
  if (!cachedMap || Date.now() > expires) {
    expires = Date.now() + 300000;
    cachedMap = sitemap().catch((error) => {
      cachedMap = undefined;
      throw error;
    });
  }
  return cachedMap;
}
const link = (path: string, label: string) => '<a href="' + esc(path) + '">' + esc(label) + "</a>";
const nav =
  "<nav>" +
  Object.entries(pages)
    .map(([path, [name]]) => link(path, path === "/" ? "Trikonoš" : name))
    .join(" · ") +
  "</nav>";
async function render(url: URL) {
  const { pathname: path, searchParams: params } = url;
  let info = metadata(url, api);
  let extra = "";
  const initial: Record<string, unknown> = {};
  if (path === "/") {
    extra =
      "<h2>Často kladené dotazy</h2>" +
      faqs
        .map(
          ([question, answer, href, label]) =>
            "<details><summary>" +
            esc(question) +
            "</summary><p>" +
            esc(answer) +
            "</p>" +
            (href && label ? link(href, label) : "") +
            "</details>",
        )
        .join("");
  } else if (path === "/kontakt") {
    extra =
      "<h2>Rychlý kontakt</h2>" +
      link(phoneHref, pickup.phone) +
      "<h2>Osobní odběr a reklamace</h2><address>" +
      link(mapHref, address) +
      "</address>";
  } else if (path === "/vlastni-potisk") {
    extra =
      "<h2>Některá trička s vlastním potiskem</h2>" +
      customPrintExamples
        .map(
          ([file, alt]) =>
            '<img loading="lazy" width="240" src="/custom-print-examples/' +
            esc(file) +
            '" alt="' +
            esc(alt) +
            '">',
        )
        .join("");
  } else if (path.startsWith("/produkt/")) {
    const slug = path.slice(9);
    if (!slugPattern.test(slug)) throw missing;
    const [product, options] = await Promise.all([
      get<MotifDetail>("motifs/" + slug),
      get<CatalogOptionsResponse>("catalog/options").catch(() => undefined),
    ]);
    initial.product = product;
    initial.options = options;
    info = metadata(url, api, { product, options });
    if (product.images.length)
      extra += '<img width="320" alt="' + esc(product.name) + '" src="' + esc(info.image) + '">';
    if (info.price) extra += "<p>" + esc(info.price + " " + product.currency) + "</p>";
  } else if (path === "/tricka" && !["q", "sezona", "razeni"].some((key) => params.has(key))) {
    const slug = params.get("kategorie") || "";
    const page = Number(params.get("strana") || 1);
    if ((slug && !slugPattern.test(slug)) || !Number.isSafeInteger(page) || page < 1) throw missing;
    const [cats, products] = await Promise.all([categories(), list(page, 12, slug)]);
    const category = cats.find((c) => c.slug === slug)?.name;
    if (slug && !category) throw missing;
    initial.categories = cats;
    initial.products = products;
    initial.page = page;
    initial.category = slug;
    info = metadata(url, api, { category, count: products.count });
    extra =
      "<nav>" +
      cats
        .filter((c) => c.motifCount)
        .map((c) => link(catalogPath(c.slug), c.name))
        .join(" · ") +
      "</nav>";
    for (const item of products.results)
      extra += "<p>" + link("/produkt/" + encodeURIComponent(item.slug), item.name) + "</p>";
    if (!products.count) extra += "<p>Zatím zde nejsou žádné motivy.</p>";
    if (page > 1) extra += link(catalogPath(slug, page - 1), "Předchozí stránka");
    if (products.next) extra += link(catalogPath(slug, page + 1), "Další stránka");
  } else if (!Object.hasOwn(pages, path)) {
    if (
      !/^\/(admin(?:\/.*)?|kosik|pokladna|objednavka|stav-objednavky|orders\/[^/]+|prihlaseni|zapomenute-heslo)$/.test(
        path,
      )
    )
      throw missing;
    return template.replace(
      "<title data-seo>",
      '<meta data-seo name="robots" content="noindex,nofollow"><title data-seo>',
    );
  }
  const head =
    headHtml(info) + (path === "/" ? '<link rel="preload" as="image" href="/assets/bg.jpg">' : "");
  const seed = Object.keys(initial).length
    ? '<script type="application/json" id="catalog-data">' +
      JSON.stringify(initial).replaceAll("<", "\\u003c") +
      "</script>"
    : "";
  const body =
    seed +
    '<div id="root"><main class="shell page-main">' +
    nav +
    "<h1>" +
    esc(info.heading) +
    "</h1><p>" +
    esc(info.description) +
    "</p>" +
    extra +
    "</main></div>";
  return template
    .replace("<title data-seo>Trikonoš</title>", () => head)
    .replace('<div id="root"></div>', () => body);
}
export const server = createServer(async (req, res) => {
  if (logRequest(req, res)) return;
  res.setHeader("Cache-Control", "no-store");
  if (staging || req.headers.host?.split(":")[0] !== site.hostname)
    res.setHeader("X-Robots-Tag", "noindex");
  const send = (status: number, body: string, type = "text/html") => {
    res.writeHead(status, { "Content-Type": type + "; charset=utf-8" });
    res.end(body);
  };
  try {
    const url = new URL(site);
    const raw = req.url || "/";
    url.pathname = raw.split("?")[0];
    url.search = raw.includes("?") ? raw.slice(raw.indexOf("?")) : "";
    const path = url.pathname;
    if (path === "/healthz") return send(200, "ok", "text/plain");
    if (path === "/robots.txt")
      return send(
        200,
        "User-agent: *\nAllow: /\n" + (staging ? "" : "Sitemap: " + site.origin + "/sitemap.xml\n"),
        "text/plain",
      );
    if (path === "/sitemap.xml") return send(200, await mapXml(), "application/xml");
    const clean = path.replace(/\/+$/, "") || "/";
    const legacy = clean.slice(1);
    const oldPage = Number(url.searchParams.get("stranka"));
    const redirect = (target: string) => {
      res.writeHead(301, { Location: target });
      res.end();
    };
    if (clean === "/vse" || (clean === "/" && oldPage > 1)) {
      return redirect(catalogPath("", Number.isSafeInteger(oldPage) ? oldPage : 1));
    }
    if (legacyCategories.has(legacy)) {
      const match = (await categories()).find((c) => c.slug === legacy && c.motifCount > 0);
      if (match) return redirect(catalogPath(match.slug));
    }
    if (clean === "/podminky") return redirect("/obchodni-podminky");
    if (clean === "/index.html") return redirect("/");
    if (path !== clean && !clean.startsWith("//")) return redirect(clean + url.search);
    send(200, await render(url));
  } catch (error) {
    if (error === missing && !req.url?.startsWith("/sitemap.xml")) {
      res.setHeader("X-Robots-Tag", "noindex");
      send(
        404,
        template
          .replace(
            "<title data-seo>Trikonoš</title>",
            "<title data-seo>Stránka nenalezena — Trikonoš</title>",
          )
          .replace(
            '<div id="root"></div>',
            '<div id="root"><h1>Stránka nenalezena</h1>' + nav + "</div>",
          ),
      );
    } else {
      logRenderError(error);
      console.error("SEO rendering failed", error instanceof Error ? error.name : "unknown");
      res.setHeader("Retry-After", "60");
      send(503, "Obchod je dočasně nedostupný. Zkus to prosím za chvíli.", "text/plain");
    }
  }
}).listen(Number(process.env.PORT || 3000), process.env.BIND_ADDRESS || "0.0.0.0");
