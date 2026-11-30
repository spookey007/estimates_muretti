import { spawnSync } from "child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

/**
 * Soft extract for hybrid takeoff — never throws.
 */
export function tryExtractPdfText(pdfBuffer: Buffer): {
  text: string;
  ok: boolean;
  error?: string;
} {
  try {
    return { text: extractPdfText(pdfBuffer), ok: true };
  } catch (e) {
    return {
      text: "",
      ok: false,
      error: e instanceof Error ? e.message : "PDF text extract failed",
    };
  }
}

/**
 * Extract text from a PDF. Prefers poppler `pdftotext` (layout) when available.
 */
export function extractPdfText(pdfBuffer: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), "muretti-pdf-"));
  const pdfPath = join(/*turbopackIgnore: true*/ dir, "in.pdf");
  const txtPath = join(/*turbopackIgnore: true*/ dir, "out.txt");
  try {
    writeFileSync(pdfPath, pdfBuffer);
    const result = spawnSync(
      "pdftotext",
      ["-layout", "-enc", "UTF-8", pdfPath, txtPath],
      { encoding: "utf-8", timeout: 60_000 },
    );
    if (result.status === 0) {
      return readFileSync(txtPath, "utf-8");
    }
    const err =
      result.stderr?.toString() ||
      result.error?.message ||
      `pdftotext exit ${result.status}`;
    throw new Error(
      `Could not extract PDF text (${err}). Install poppler pdftotext, or upload a .txt export.`,
    );
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
