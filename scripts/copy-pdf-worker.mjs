import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const source = join(root, "../node_modules/pdfjs-dist/build/pdf.worker.min.mjs");
const dest = join(root, "../public/pdf.worker.min.mjs");

if (!existsSync(source)) {
  console.warn("pdf.js worker not found; run npm install in web/");
  process.exit(0);
}

mkdirSync(dirname(dest), { recursive: true });
copyFileSync(source, dest);
console.log("Copied pdf.js worker to public/pdf.worker.min.mjs");
