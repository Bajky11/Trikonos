// Run after bun run build, with Node 24 (or Node 22.18+).
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";

test("public HTML, catalog status codes and sitemap without fixed database IDs", async (t) => {
  let empty = true;
  const product = {
    slug: "hory",
    name: "Hory & les",
    description: "</script><script>alert(1)</script>",
    price: 39900,
    currency: "CZK",
    images: [{ url: "/media/hory.jpg" }],
    variants: [{ productTypeId: "tee", size: "L", colorId: "blue", cutId: "a" }],
  };
  const api = createServer((req, res) => {
    const path = req.url.split("?")[0];
    const responses = {
      "/api/v1/categories": [{ slug: "retro", name: "Retro", motifCount: empty ? 0 : 1 }],
      "/api/v1/motifs": { count: empty ? 0 : 1, results: empty ? [] : [product] },
      "/api/v1/motifs/hory": product,
      "/api/v1/catalog/options": {
        productTypes: [{ id: "tee", price: 5000 }],
        colors: [{ id: "blue" }],
        cuts: [{ id: "a" }],
        sizes: [{ value: "L" }],
      },
    };
    res.statusCode = responses[path] ? 200 : path.endsWith("/chyba") ? 500 : 404;
    res.end(JSON.stringify(responses[path] || {}));
  }).listen(0, "127.0.0.1");
  t.after(() => api.close());
  await once(api, "listening");
  process.env.PORT = "0";
  process.env.BIND_ADDRESS = "127.0.0.1";
  process.env.FRONTEND_URL = "https://www.trikonos.cz";
  process.env.INTERNAL_API_URL = "http://127.0.0.1:" + api.address().port;
  process.env.VITE_API_BASE_URL = "https://api.example.org";
  const { server } = await import("../server.ts");
  t.after(() => server.close());
  await once(server, "listening");
  const request = (path) =>
    fetch("http://127.0.0.1:" + server.address().port + path, { redirect: "manual" });
  const html = async (path) => {
    const response = await request(path);
    assert.equal(response.status, 200);
    return response.text();
  };
  assert.match(await html("/tricka"), /noindex/);
  assert.match(await html("/robots.txt"), /https:\/\/www.trikonos.cz\/sitemap.xml/);
  const home = await html("/");
  assert.match(home, /og:site_name/);
  assert.match(home, /<summary>Jak vyberu správnou velikost/);
  const contact = await html("/kontakt");
  assert.match(contact, /"addressLocality":"Trutnov"/);
  assert.match(contact, /Královédvorská 249, 541 01 Trutnov/);
  const custom = await html("/vlastni-potisk");
  assert.match(custom, /alt="Vlastní potisk loga na červeném tričku"/);
  assert.match(
    custom,
    /property="og:image" content="https:\/\/www.trikonos.cz\/custom-print-examples\//,
  );
  assert.match(await html("/kosik"), /noindex/);
  assert.equal((await request("/vse")).headers.get("location"), "/tricka");
  assert.equal((await request("/neexistuje")).status, 404);
  assert.equal((await request("/produkt/chybi")).status, 404);
  assert.equal((await request("/produkt/chyba")).status, 503);
  empty = false;
  assert.equal((await request("/retro")).headers.get("location"), "/tricka?kategorie=retro");
  const map = await html("/sitemap.xml");
  assert.match(map, /produkt\/hory/);
  assert.match(map, /tricka\?kategorie=retro/);
  assert.doesNotMatch(map, /kosik/);
  assert.match(await html("/tricka?kategorie=retro"), /href="\/produkt\/hory"/);
  const detail = await html("/produkt/hory");
  assert.match(detail, /Hory &amp; les/);
  assert.match(detail, /"price":"449.00"/);
  assert.match(detail, /https:\/\/api.example.org\/media\/hory.jpg/);
  assert.doesNotMatch(detail, /<script>alert/);
});
