// The files the PDF and text-recognition libraries load while running. They are served by the app itself, under
// fixed names in /vendor/, so reading an upload never fetches anything from another site.
import { createReadStream, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Plugin } from "vite";

const require = createRequire(import.meta.url);

/** Each served path, and the package file it comes from. */
const FILES: Record<string, string> = {
  "vendor/pdfjs/jbig2.wasm": "pdfjs-dist/wasm/jbig2.wasm",
  "vendor/pdfjs/openjpeg.wasm": "pdfjs-dist/wasm/openjpeg.wasm",
  "vendor/pdfjs/qcms_bg.wasm": "pdfjs-dist/wasm/qcms_bg.wasm",
  "vendor/tesseract/worker.min.js": "tesseract.js/dist/worker.min.js",
  "vendor/tesseract/tesseract-core-simd-lstm.wasm.js": "tesseract.js-core/tesseract-core-simd-lstm.wasm.js",
  "vendor/tesseract/eng.traineddata.gz": "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz",
};

const typeOf = (path: string) => (path.endsWith(".js") ? "text/javascript" : path.endsWith(".wasm") ? "application/wasm" : "application/gzip");

export function vendorFiles(): Plugin {
  return {
    name: "vendor-files",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = (req.url ?? "").split("?")[0].slice(1);
        const source = FILES[path];
        if (!source) return next();
        res.setHeader("Content-Type", typeOf(path));
        createReadStream(require.resolve(source)).pipe(res);
      });
    },
    generateBundle() {
      for (const [fileName, source] of Object.entries(FILES)) this.emitFile({ type: "asset", fileName, source: readFileSync(require.resolve(source)) });
    },
  };
}
