import { errorCategory } from "./errorMessages";
import React from "react";
import ReactDOM from "react-dom/client";
import { CssBaseline, StyledEngineProvider, ThemeProvider } from "@mui/material";
import { SnackbarProvider } from "notistack";
import "@fontsource/dm-sans/latin-ext-400.css";
import "@fontsource/dm-sans/latin-ext-500.css";
import "@fontsource/dm-sans/latin-ext-600.css";
import "@fontsource/dm-sans/latin-ext-700.css";
import "@fontsource/dm-sans/latin-400.css";
import "@fontsource/dm-sans/latin-500.css";
import "@fontsource/dm-sans/latin-600.css";
import "@fontsource/dm-sans/latin-700.css";
import "@fontsource/manrope/latin-ext-400.css";
import "@fontsource/manrope/latin-ext-600.css";
import "@fontsource/manrope/latin-ext-700.css";
import "@fontsource/manrope/latin-ext-800.css";
import "@fontsource/manrope/latin-400.css";
import "@fontsource/manrope/latin-600.css";
import "@fontsource/manrope/latin-700.css";
import "@fontsource/manrope/latin-800.css";
import { App } from "./App";
import { theme } from "./theme";
import { QueryClientProvider } from "@tanstack/react-query";
import { createQueryClient } from "./api/queryClient";
import "./styles.css";

import {
  getMotifsRetrieveQueryKey,
  getCatalogOptionsRetrieveQueryKey,
  getMotifsListQueryKey,
  getCategoriesListQueryKey,
} from "./api/generated/api";

// Do not transmit error text, stack traces, URLs or form values.
let reportsLeft = 5;
function reportFailure(kind: "error" | "rejection", reason: unknown, line = 0, column = 0) {
  if (reportsLeft-- <= 0) return;
  const area = location.pathname.startsWith("/admin") ? "admin" : "store";
  navigator.sendBeacon?.(
    `/_client-error/${kind}/${area}/${line}/${column}/${errorCategory(reason, kind)}`,
  );
}
window.addEventListener("error", (event) =>
  reportFailure("error", event.error ?? event.message, event.lineno, event.colno),
);
window.addEventListener("unhandledrejection", (event) => reportFailure("rejection", event.reason));

const queryClient = createQueryClient();
// Reuse public data from the first HTML response during the initial React render.
const seed = document.getElementById("catalog-data");
if (seed?.textContent) {
  const data = JSON.parse(seed.textContent);
  if (data.product)
    queryClient.setQueryData(getMotifsRetrieveQueryKey(data.product.slug), data.product);
  if (data.options) queryClient.setQueryData(getCatalogOptionsRetrieveQueryKey(), data.options);
  if (data.categories) queryClient.setQueryData(getCategoriesListQueryKey(), data.categories);
  if (data.products)
    queryClient.setQueryData(
      getMotifsListQueryKey({
        category: data.category || undefined,
        page: data.page,
        pageSize: 12,
        ordering: "position",
      }),
      data.products,
    );
  seed.remove();
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <StyledEngineProvider injectFirst>
      <ThemeProvider theme={theme}>
        <CssBaseline />
        <QueryClientProvider client={queryClient}>
          <SnackbarProvider maxSnack={1}>
            <App />
          </SnackbarProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </StyledEngineProvider>
  </React.StrictMode>,
);
