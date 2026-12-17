import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout } from "node:timers/promises";

test("frontend daily logs keep seven UTC dates and exclude sensitive values", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "trikonos-logs-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  process.env.APP_LOG_DIR = dir;
  const { cleanup, logRequest, logRenderError } = await import("../fileLogs.ts");
  const { errorCategory } = await import("../src/errorMessages.ts");
  const category = errorCategory(
    new TypeError("Failed to fetch https://example.org/SECRET"),
    "error",
  );
  assert.equal(category, "network");
  const server = createServer((req, res) => {
    if (!logRequest(req, res)) res.writeHead(503).end();
  }).listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = "http://127.0.0.1:" + server.address().port;
  await fetch(url + "/orders/SECRET?token=SECRET");
  await fetch(url + "/_client-error/error/admin/1/42/" + category, {
    method: "POST",
    body: "SECRET",
  });
  logRenderError(new Error("SECRET"));
  logRenderError(new Error("Catalog HTTP 502"));
  let data = "";
  for (let i = 0; i < 50; i++) {
    await setTimeout(10);
    const [file] = await readdir(dir);
    if (file) data = await readFile(join(dir, file), "utf8");
    if (data.split("\n").length === 5) break;
  }
  assert.ok(!data.includes("SECRET"));
  const events = data.trim().split("\n").map(JSON.parse);
  assert.ok(events.every((e) => e.message && e.message.length > 0));
  assert.equal(events.find((e) => e.source === "browser").message, "Failed to fetch");
  assert.equal(
    events.find((e) => e.source === "http").message,
    "GET /orders – 503 Service Unavailable",
  );
  assert.ok(events.some((e) => e.message === "SEO rendering failed: Catalog HTTP 502"));
  assert.equal(events.find((e) => e.source === "http").route, "/orders");
  assert.equal(events.find((e) => e.source === "browser").column, 42);
  assert.equal(events.find((e) => e.source === "renderer").exception, "Error");
  const files = [
    "frontend-2025-12-31.log",
    "frontend-2026-01-01.log",
    "frontend-notes.log",
    "backend-2025-12-31.log",
  ];
  for (const file of files) await writeFile(join(dir, file), "");
  await cleanup(dir, new Date("2026-01-07T01:02:03Z"));
  const remaining = await readdir(dir);
  assert.deepEqual(
    files.map((f) => remaining.includes(f)),
    [false, true, true, true],
  );
});
