import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { vendorFiles } from "./vite-vendor-files.ts";

// The app builds to dist/, which wrangler.jsonc serves. In development, /api goes to `wrangler dev` (port 8787).
export default defineConfig({
  plugins: [react(), tailwindcss(), vendorFiles()],
  resolve: { alias: { "@": "/src" } },
  server: { proxy: { "/api": { target: "http://127.0.0.1:8787", changeOrigin: false } } },
  // exceljs (~900 kB) is its own chunk, loaded only when someone imports or exports a sheet.
  build: { outDir: "dist", emptyOutDir: true, chunkSizeWarningLimit: 1000 },
});
