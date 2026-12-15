import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  // The Excel and PDF tests load large libraries, which takes longer when many test files run at once.
  test: { environment: "node", include: ["src/**/*.test.ts", "worker/**/*.test.ts"], testTimeout: 20000 },
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "./src") } },
});
