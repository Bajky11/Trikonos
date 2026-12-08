import { apiBaseUrl } from "../../api/http";

export function orderAssetUrl(value: string) {
  try {
    const url = new URL(value, `${apiBaseUrl}/`);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function downloadPdf(blob: Blob, fileName: string, errorMessage: string) {
  if (!(blob instanceof Blob) || !blob.size || blob.type.split(";")[0] !== "application/pdf")
    throw new Error(errorMessage);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadLabel(blob: Blob, orderNumber: string) {
  downloadPdf(
    blob,
    `${orderNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}-label.pdf`,
    "Server nevrátil platný PDF štítek.",
  );
}

export function downloadInvoicePdf(blob: Blob, orderNumber: string) {
  downloadPdf(
    blob,
    `${orderNumber.replace(/[^a-zA-Z0-9_-]/g, "_")}-faktura.pdf`,
    "Server nevrátil platné PDF faktury.",
  );
}
