/**
 * Render PDF pages to PNG base64 for vision models that reject PDF file parts.
 * Tries poppler `pdftoppm`, then Python PyMuPDF (fitz) via a temp .py script
 * (Windows-safe - avoids broken multiline python -c).
 */
import { spawnSync } from "child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "fs";
import { tmpdir } from "os";
import { join } from "path";

/** Temp files only. The ignore keeps the production file trace off the rest of the repo. */
function tempPath(dir: string, name: string): string {
  return join(/*turbopackIgnore: true*/ dir, name);
}

export type RenderedPdfPage = {
  mime: "image/png";
  base64: string;
  page: number;
};

export type PdfPageLabel = {
  page: number;
  labels: string[];
  skip_his_her: boolean;
};

function collectPngs(dir: string, prefix: string): RenderedPdfPage[] {
  const files = readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith(".png"))
    .sort();
  return files
    .map((f) => {
      const m = f.match(/(\d+)\.png$/i);
      const page = m ? Number(m[1]) : 0;
      return {
        mime: "image/png" as const,
        base64: readFileSync(tempPath(dir, f)).toString("base64"),
        page,
      };
    })
    .filter((p) => p.page > 0);
}

function resolvePdftoppm(): string | null {
  const fromEnv = process.env.PDFTOPPM_PATH?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const which = spawnSync(
    process.platform === "win32" ? "where" : "which",
    ["pdftoppm"],
    { encoding: "utf-8", timeout: 5_000 },
  );
  if (which.status === 0) {
    const line = (which.stdout || "")
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find(Boolean);
    if (line && existsSync(line)) return line;
  }

  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\poppler\\Library\\bin\\pdftoppm.exe",
          "C:\\Program Files\\poppler\\bin\\pdftoppm.exe",
          "C:\\poppler\\Library\\bin\\pdftoppm.exe",
          "C:\\tools\\poppler\\Library\\bin\\pdftoppm.exe",
        ]
      : ["/usr/bin/pdftoppm", "/usr/local/bin/pdftoppm"];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return null;
}

function resolvePython(): string {
  const fromEnv = process.env.PYTHON_PATH?.trim();
  if (fromEnv && existsSync(fromEnv)) return fromEnv;

  const tries: Array<[string, string[]]> =
    process.platform === "win32"
      ? [
          ["py", ["-3"]],
          ["python", []],
          ["python3", []],
        ]
      : [
          ["python3", []],
          ["python", []],
        ];

  for (const [cmd, args] of tries) {
    const r = spawnSync(cmd, [...args, "-c", "import fitz; print('ok')"], {
      encoding: "utf-8",
      timeout: 15_000,
      windowsHide: true,
    });
    if (r.status === 0 && (r.stdout || "").includes("ok")) {
      return args.length ? `${cmd} ${args.join(" ")}` : cmd;
    }
  }
  return process.platform === "win32" ? "py -3" : "python3";
}

function spawnPythonScript(
  scriptPath: string,
  args: string[],
  timeoutMs: number,
): { status: number | null; stdout: string; stderr: string; error?: Error } {
  const py = resolvePython();
  const parts = py.split(/\s+/);
  const cmd = parts[0];
  const prefix = parts.slice(1);
  const result = spawnSync(cmd, [...prefix, scriptPath, ...args], {
    encoding: "utf-8",
    timeout: timeoutMs,
    windowsHide: true,
    env: {
      ...process.env,
      PYTHONUTF8: "1",
      PYTHONIOENCODING: "utf-8",
    },
  });
  return {
    status: result.status,
    stdout: result.stdout?.toString() || "",
    stderr: result.stderr?.toString() || "",
    error: result.error,
  };
}

function renderWithPdftoppm(
  pdfPath: string,
  dir: string,
  maxPages: number,
  dpi: number,
  pageNumbers?: number[],
): RenderedPdfPage[] {
  const bin = resolvePdftoppm();
  if (!bin) {
    throw new Error("pdftoppm not found (install Poppler or set PDFTOPPM_PATH)");
  }

  if (pageNumbers && pageNumbers.length > 0) {
    for (const p of pageNumbers) {
      const result = spawnSync(
        bin,
        [
          "-png",
          "-r",
          String(dpi),
          "-f",
          String(p),
          "-l",
          String(p),
          "-singlefile",
          pdfPath,
          tempPath(dir, `page-${String(p).padStart(3, "0")}`),
        ],
        { encoding: "utf-8", timeout: 60_000, windowsHide: true },
      );
      if (result.status !== 0) {
        const err =
          result.stderr?.toString() ||
          result.error?.message ||
          `pdftoppm exit ${result.status}`;
        throw new Error(err);
      }
    }
    return collectPngs(dir, "page-");
  }

  const prefix = tempPath(dir, "page");
  const result = spawnSync(
    bin,
    ["-png", "-r", String(dpi), "-f", "1", "-l", String(maxPages), pdfPath, prefix],
    { encoding: "utf-8", timeout: 120_000, windowsHide: true },
  );
  if (result.status !== 0) {
    const err =
      result.stderr?.toString() ||
      result.error?.message ||
      `pdftoppm exit ${result.status}`;
    throw new Error(err);
  }
  const images = collectPngs(dir, "page");
  if (images.length) return images;
  return collectPngs(dir, "page-");
}

function renderWithPyMuPdf(
  pdfPath: string,
  dir: string,
  maxPages: number,
  dpi: number,
  pageNumbers?: number[],
): RenderedPdfPage[] {
  const pagesArg =
    pageNumbers && pageNumbers.length > 0 ? pageNumbers.join(",") : "";
  const scriptPath = tempPath(dir, "render_pages.py");
  writeFileSync(
    scriptPath,
    [
      "import sys",
      "import fitz",
      "pdf_path, out_dir, max_pages, dpi, pages_csv = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]",
      "doc = fitz.open(pdf_path)",
      "zoom = dpi / 72.0",
      "mat = fitz.Matrix(zoom, zoom)",
      "if pages_csv.strip():",
      "    pages = [int(x) for x in pages_csv.split(',') if x.strip()]",
      "else:",
      "    pages = list(range(1, min(len(doc), max_pages) + 1))",
      "n = 0",
      "for i in pages:",
      "    if i < 1 or i > len(doc):",
      "        continue",
      "    pix = doc[i - 1].get_pixmap(matrix=mat, alpha=False)",
      "    pix.save(f'{out_dir}/page-{i:03d}.png')",
      "    n += 1",
      "doc.close()",
      "print(n)",
      "",
    ].join("\n"),
    "utf-8",
  );

  const result = spawnPythonScript(
    scriptPath,
    [pdfPath, dir, String(maxPages), String(dpi), pagesArg],
    180_000,
  );
  if (result.status !== 0) {
    const err =
      result.stderr ||
      result.error?.message ||
      `pymupdf exit ${result.status}`;
    throw new Error(err);
  }
  const images = collectPngs(dir, "page-");
  if (!images.length) {
    throw new Error("pymupdf produced no PNG pages");
  }
  return images;
}

/**
 * Classify pages by closet keywords. His/Her-only sheets are flagged to skip
 * for Mobilstella melamine takeoff (Dallagnese lacquer).
 */
export function classifyPdfPages(pdfBuffer: Buffer): PdfPageLabel[] {
  const dir = mkdtempSync(join(tmpdir(), "muretti-pdfcls-"));
  const pdfPath = tempPath(dir, "in.pdf");
  const scriptPath = tempPath(dir, "classify_pages.py");
  try {
    writeFileSync(pdfPath, pdfBuffer);
    writeFileSync(
      scriptPath,
      [
        "import sys, json, re, fitz",
        "doc = fitz.open(sys.argv[1])",
        "out = []",
        "for i in range(len(doc)):",
        "    t = doc[i].get_text()",
        "    labels = sorted(set(m.upper() for m in re.findall(",
        '        r"FOYER|LINEN|LAUNDRY|BEDROOM\\s*#?\\s*\\d|HIS\\s+CLOSET|HER\\s+CLOSET|ENTRANCE",',
        "        t, re.I)))",
        '    specific = [x for x in labels if x != "LAUNDRY"]',
        '    his_her = any("HIS" in x or "HER" in x for x in labels)',
        "    mobil = any(",
        '        x.startswith("FOYER") or x.startswith("LINEN") or x.startswith("BEDROOM") or x.startswith("ENTRANCE")',
        "        for x in labels",
        "    )",
        "    skip = his_her and not mobil",
        '    out.append({"page": i+1, "labels": labels, "skip_his_her": skip})',
        "doc.close()",
        "print(json.dumps(out))",
        "",
      ].join("\n"),
      "utf-8",
    );
    const result = spawnPythonScript(scriptPath, [pdfPath], 60_000);
    if (result.status !== 0) {
      return [];
    }
    const parsed = JSON.parse(result.stdout || "[]") as PdfPageLabel[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  } finally {
    try {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}

/** Pages to send for Mobilstella takeoff (drops pure His/Her sheets). */
export function selectMobilstellaVisionPages(
  pdfBuffer: Buffer,
  maxPages = 16,
): { pages: number[]; skipped: number[]; labels: PdfPageLabel[] } {
  const labels = classifyPdfPages(pdfBuffer);
  if (labels.length === 0) {
    const pages = Array.from({ length: maxPages }, (_, i) => i + 1);
    return { pages, skipped: [], labels: [] };
  }
  const skipped = labels.filter((l) => l.skip_his_her).map((l) => l.page);
  const keep = labels
    .filter((l) => !l.skip_his_her)
    .map((l) => l.page)
    .slice(0, maxPages);
  if (!keep.includes(1) && labels.some((l) => l.page === 1)) {
    keep.unshift(1);
  }
  return {
    pages: [...new Set(keep)].sort((a, b) => a - b).slice(0, maxPages),
    skipped,
    labels,
  };
}

export function renderPdfPagesToPngBase64(
  pdfBuffer: Buffer,
  opts?: { maxPages?: number; dpi?: number; pages?: number[] },
): { images: RenderedPdfPage[]; warning?: string } {
  const maxPages = opts?.maxPages ?? 16;
  const dpi = opts?.dpi ?? 110;
  const pageNumbers = opts?.pages;
  const dir = mkdtempSync(join(tmpdir(), "muretti-pdfimg-"));
  const pdfPath = tempPath(dir, "in.pdf");
  try {
    writeFileSync(pdfPath, pdfBuffer);
    let images: RenderedPdfPage[] = [];
    let method = "pdftoppm";
    try {
      images = renderWithPdftoppm(pdfPath, dir, maxPages, dpi, pageNumbers);
    } catch (e1) {
      method = "pymupdf";
      try {
        images = renderWithPyMuPdf(pdfPath, dir, maxPages, dpi, pageNumbers);
      } catch (e2) {
        const a = e1 instanceof Error ? e1.message : String(e1);
        const b = e2 instanceof Error ? e2.message : String(e2);
        throw new Error(
          `Could not render PDF pages. pdftoppm: ${a}; pymupdf: ${b}. ` +
            `Install Poppler (pdftoppm) or ensure Python has pymupdf ` +
            `(\`pip install pymupdf\`). Optional: set PDFTOPPM_PATH or PYTHON_PATH.`,
        );
      }
    }
    if (images.length === 0) {
      throw new Error("PDF page render produced no PNG pages");
    }
    images.sort((a, b) => a.page - b.page);
    const warning = pageNumbers?.length
      ? `Rendered PDF pages [${images.map((i) => i.page).join(",")}] via ${method} for vision import.`
      : images.length >= maxPages
        ? `Rendered first ${maxPages} PDF pages via ${method} for vision import.`
        : `Rendered ${images.length} PDF page(s) via ${method} for vision import.`;
    return { images, warning };
  } finally {
    try {
      if (existsSync(dir)) rmSync(dir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  }
}
