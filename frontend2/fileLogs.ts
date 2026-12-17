import { errorCategory, errorMessages } from "./src/errorMessages.ts";
import { appendFile, mkdir, readdir, unlink } from "node:fs/promises";
import { STATUS_CODES, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";

const directory = process.env.APP_LOG_DIR;
const pages = new Set([
  "",
  "admin",
  "produkt",
  "tricka",
  "vlastni-potisk",
  "kosik",
  "pokladna",
  "objednavka",
  "stav-objednavky",
  "kontakt",
  "obchodni-podminky",
  "orders",
  "prihlaseni",
  "sitemap.xml",
  "robots.txt",
]);

export async function cleanup(directory: string, now: Date) {
  const cutoff = new Date(now.getTime() - 6 * 86400000).toISOString().slice(0, 10);
  for (const name of await readdir(directory)) {
    const day = /^frontend-(\d{4}-\d{2}-\d{2})\.log$/.exec(name)?.[1];
    if (day && day < cutoff) await unlink(join(directory, name));
  }
}

function failure(error: NodeJS.ErrnoException) {
  console.error("Frontend log unavailable", error.code);
}

const ready = directory && mkdir(directory, { recursive: true });
if (ready && directory) {
  const prune = () => ready.then(() => cleanup(directory, new Date())).catch(failure);
  void prune();
  setInterval(prune, 3600000).unref();
}

function write(event: { message: string } & Record<string, string | number>) {
  if (!directory || !ready) return;
  const time = new Date().toISOString();
  const file = join(directory, `frontend-${time.slice(0, 10)}.log`);
  void ready.then(() => appendFile(file, JSON.stringify({ time, ...event }) + "\n")).catch(failure);
}

// Never persist raw paths (order links contain access tokens), query strings or browser messages.
let minute = 0;
let reports = 0;
export function logRequest(req: IncomingMessage, res: ServerResponse) {
  const path = (req.url || "/").split("?")[0];
  if (req.method === "POST" && path.startsWith("/_client-error/")) {
    // No request body or free text. Bound the number of untrusted reports written per minute.
    const match =
      /^\/_client-error\/(error|rejection)\/(\w+)\/(\d{1,8})\/(\d{1,8})(?:\/([a-z]{1,24}))?$/.exec(
        path,
      );
    const current = Math.floor(Date.now() / 60000);
    if (minute !== current) {
      minute = current;
      reports = 0;
    }
    if (match && reports++ < 60) {
      const [, kind, area, line, column, category] = match;
      const message = Object.hasOwn(errorMessages, category)
        ? errorMessages[category as keyof typeof errorMessages]
        : kind === "rejection"
          ? errorMessages.rejection
          : errorMessages.error;
      write({
        level: "ERROR",
        source: "browser",
        kind,
        message,
        area: ["admin", "store"].includes(area) ? area : "unknown",
        line: Number(line),
        column: Number(column),
      });
    }
    req.resume();
    res.writeHead(204).end();
    return true;
  }
  if (!directory || path === "/healthz") return false;
  const section = path.split("/")[1];
  const route = pages.has(section) ? "/" + section : "other";
  const start = performance.now();
  res.once("finish", () => {
    const status = res.statusCode;
    if (status < 400 && !req.headers.accept?.includes("text/html") && route === "other") return;
    write({
      level: status >= 500 ? "ERROR" : status >= 400 ? "WARNING" : "INFO",
      source: "http",
      message: `${req.method || "GET"} ${route} – ${status} ${STATUS_CODES[status] || "Unknown status"}`,
      method: req.method || "GET",
      route,
      status,
      duration_ms: Math.round(performance.now() - start),
    });
  });
  return false;
}

export function logRenderError(error: unknown) {
  const text = error instanceof Error ? error.message : "";
  const category = errorCategory(error, "error");
  const reason = /^(Catalog HTTP [0-9]{3}|Unexpected pagination)$/.test(text)
    ? text
    : category === "error"
      ? "Unknown error"
      : errorMessages[category as keyof typeof errorMessages];
  write({
    level: "ERROR",
    source: "renderer",
    message: `SEO rendering failed: ${reason}`,
    exception: error instanceof Error ? error.name : "Unknown",
  });
}
