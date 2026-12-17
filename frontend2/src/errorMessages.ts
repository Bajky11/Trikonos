// Only send a known category to the server. Browser messages can contain URLs or user input.
export const errorMessages = {
  network: "Failed to fetch",
  chunk: "Failed to load a JavaScript module",
  property: "Cannot read properties of null or undefined",
  function: "Value is not a function",
  syntax: "Syntax error",
  timeout: "Request timed out",
  cart: "Invalid cart response length",
  order: "Invalid order response",
  token: "Missing access token",
  shipment: "Missing carrier shipment ID",
  upload: "Invalid upload response",
  image: "Image fetch failed",
  shop: "ShopProvider is missing",
  type: "Unhandled TypeError",
  reference: "Unhandled ReferenceError",
  error: "Uncaught JavaScript error",
  rejection: "Unhandled promise rejection",
};

export function errorCategory(reason: unknown, fallback: "error" | "rejection") {
  const message = reason instanceof Error ? reason.message : reason;
  if (typeof message === "string") {
    const known = Object.entries(errorMessages).find(([, text]) => text === message);
    if (known) return known[0];
    if (/dynamically imported module|module script|Loading chunk/i.test(message)) return "chunk";
    if (/failed to fetch|load failed|networkerror|fetch failed/i.test(message)) return "network";
    if (/cannot read propert|undefined is not an object|null is not an object/i.test(message))
      return "property";
    if (/is not a function/.test(message)) return "function";
  }
  if (reason instanceof SyntaxError) return "syntax";
  if (reason instanceof ReferenceError) return "reference";
  if (reason instanceof TypeError) return "type";
  if (reason instanceof Error && reason.name === "TimeoutError") return "timeout";
  return fallback;
}
