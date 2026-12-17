import { logRequest } from "./fileLogs.ts";
import { defineConfig } from "vite-plus";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [
    react(),
    {
      name: "frontend-request-log",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (!logRequest(req, res)) next();
        });
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
    watch: { usePolling: process.env.VITE_USE_POLLING === "true" },
  },
  test: { include: ["src/**/*.test.ts"] },
  fmt: {},
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
});
