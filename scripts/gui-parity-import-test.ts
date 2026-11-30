/**
 * GUI-parity import tests against running Next.js (localhost:3000).
 * Mirrors DesignPdfImport FormData exactly (catalog draft + Anne commercial).
 *
 * Run: npx tsx scripts/gui-parity-import-test.ts
 * Requires: npm run dev, seeded user gui-test@muretti.local
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "fs";
import { join, resolve } from "path";
import { scoreAnneSoldAccuracy } from "../src/lib/import/anne-sold-accuracy";
function loadEnv(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf-8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) process.env[key] = val;
  }
}
loadEnv(join(process.cwd(), ".env"));

const BASE = process.env.APP_URL || "http://localhost:3000";
const PDF = resolve(
  process.cwd(),
  "..",
  "additional_data/training_templates/02_mobilstella_anne/01_drawings/anne_benissan_final_drawings_2026-10-06.pdf",
);
const EMAIL = process.env.GUI_TEST_EMAIL || "gui-test@muretti.local";
const PASSWORD = process.env.GUI_TEST_PASSWORD || "GuiTestPass123!";

function parseSetCookies(res: Response): { cookieHeader: string; csrf: string | null } {
  const anyHeaders = res.headers as Headers & { getSetCookie?: () => string[] };
  const list = anyHeaders.getSetCookie?.() || [];
  const parts: string[] = [];
  if (list.length) {
    for (const c of list) parts.push(c.split(";")[0]);
  } else {
    const single = res.headers.get("set-cookie");
    if (single) {
      // fragile fallback
      for (const c of single.split(/,(?=\s*[\w-]+=)/)) {
        parts.push(c.split(";")[0].trim());
      }
    }
  }
  let csrf: string | null = null;
  for (const p of parts) {
    if (p.startsWith("muretti_csrf=")) {
      csrf = decodeURIComponent(p.slice("muretti_csrf=".length));
    }
  }
  return { cookieHeader: parts.join("; "), csrf };
}

async function login(): Promise<{ cookies: string; csrf: string }> {
  const res = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: BASE },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`login ${res.status}: ${text.slice(0, 200)}`);
  const { cookieHeader, csrf } = parseSetCookies(res);
  if (!cookieHeader) throw new Error("login ok but no set-cookie");
  if (!csrf) throw new Error("login ok but no muretti_csrf cookie");
  console.log("LOGIN OK (csrf present)");
  return { cookies: cookieHeader, csrf };
}

type ImportOpts = {
  billing_mode: "ai_bom" | "commercial_rooms";
  use_anne_internal_list: boolean;
  include_install: boolean;
  include_dallagnese: boolean;
  prompt: string;
  project_name: string;
};

async function runImport(
  auth: { cookies: string; csrf: string },
  label: string,
  opts: ImportOpts,
) {
  const form = new FormData();
  const buf = readFileSync(PDF);
  form.append(
    "file",
    new Blob([buf], { type: "application/pdf" }),
    "anne_benissan_final_drawings_2026-10-06.pdf",
  );
  form.append("prompt", opts.prompt);
  form.append("price_list_id", "mobilstella-kreo-2026");
  form.append("project_name", opts.project_name);
  form.append("measurement_unit", "mm");
  form.append("measurement_basis", "panel");
  form.append("system", "with_panels");
  form.append("finish", "melamine");
  form.append("billing_mode", opts.billing_mode);
  form.append(
    "use_anne_internal_list",
    opts.use_anne_internal_list ? "true" : "false",
  );
  form.append("include_install", opts.include_install ? "true" : "false");
  form.append(
    "include_dallagnese",
    opts.include_dallagnese ? "true" : "false",
  );

  console.log(`\n=== ${label} ===`);
  console.log("GUI settings mirrored:", {
    catalog: "mobilstella-kreo-2026",
    unit: "mm",
    basis: "panel",
    system: "with_panels",
    finish: "melamine",
    billing_mode: opts.billing_mode,
    anne_internal: opts.use_anne_internal_list,
  });

  const started = Date.now();
  const res = await fetch(`${BASE}/api/import-design-pdf`, {
    method: "POST",
    headers: {
      Cookie: auth.cookies,
      Origin: BASE,
      "x-csrf-token": auth.csrf,
    },
    body: form,
  });
  const data = await res.json();
  const sec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    "HTTP",
    res.status,
    "in",
    sec + "s",
    "model",
    data.provider_label || data.model,
  );
  if (!res.ok) {
    console.log("ERROR", String(data.error || data).slice(0, 500));
    return { ok: false as const, data };
  }

  const total = data.estimate?.total_net;
  console.log(
    "closets:",
    (data.closets || [])
      .map((c: { room: string; lineCount: number }) => `${c.room}(${c.lineCount})`)
      .join(" | "),
  );
  console.log(
    "estimate lines",
    data.estimate?.lines?.length,
    "total $",
    total,
  );
  console.log(
    "billing_status",
    data.billing_status,
    "locked",
    data.billing_locked,
    "locked_rooms",
    data.locked_rooms?.length,
  );
  if (data.accuracy) {
    console.log(
      "hybrid",
      `${data.accuracy.estimated_takeoff_reliability_pct}%`,
      data.accuracy.overall_confidence,
      "dims matched",
      data.accuracy.dimensions_matched,
      "unmatched",
      data.accuracy.dimensions_unmatched,
    );
  }

  const lines = data.estimate?.lines || [];
  const sold = scoreAnneSoldAccuracy(lines);
  console.log(
    `vs Anne sold: draft $${sold.draft_total_usd} anne $${sold.anne_total_usd} delta $${sold.delta_usd} MAPE ${sold.mape_pct}% within±25 ${sold.rooms_within_25pct}/6`,
  );
  for (const r of sold.rows) {
    console.log(
      " ",
      r.key.padEnd(8),
      ("$" + r.draft_usd).padStart(8),
      ("$" + r.anne_usd).padStart(8),
      `${r.delta_pct}%`,
      r.rooms.join("|") || "(missing)",
    );
  }

  mkdirSync(join(process.cwd(), "tmp"), { recursive: true });
  const outName = `gui-parity-${label.replace(/\s+/g, "-").toLowerCase()}.json`;
  writeFileSync(
    join(process.cwd(), "tmp", outName),
    JSON.stringify(
      {
        label,
        opts,
        estimate_total: total,
        sold,
        accuracy: data.accuracy,
        closets: data.closets,
        billing_status: data.billing_status,
        billing_locked: data.billing_locked,
        locked_rooms: data.locked_rooms,
        model: data.provider_label || data.model,
        warnings: (data.warnings || []).slice(0, 25),
      },
      null,
      2,
    ),
  );
  return { ok: true as const, data, sold };
}

async function testImageRejected(auth: { cookies: string; csrf: string }) {
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
    "base64",
  );
  const form = new FormData();
  form.append("file", new Blob([png], { type: "image/png" }), "drawing.png");
  form.append("prompt", "test");
  form.append("price_list_id", "mobilstella-kreo-2026");
  form.append("measurement_unit", "mm");
  form.append("measurement_basis", "panel");
  form.append("system", "with_panels");
  form.append("finish", "melamine");
  form.append("billing_mode", "ai_bom");
  form.append("use_anne_internal_list", "false");
  form.append("include_install", "false");
  form.append("include_dallagnese", "false");
  const res = await fetch(`${BASE}/api/import-design-pdf`, {
    method: "POST",
    headers: {
      Cookie: auth.cookies,
      Origin: BASE,
      "x-csrf-token": auth.csrf,
    },
    body: form,
  });
  const data = await res.json();
  console.log("\n=== Image upload (PNG) — expect reject ===");
  console.log("HTTP", res.status, data.error || "(no error)");
  return { status: res.status, error: data.error as string | undefined };
}

async function main() {
  if (!existsSync(PDF)) {
    console.error("Anne PDF missing:", PDF);
    process.exit(1);
  }
  const auth = await login();
  const cfg = await fetch(`${BASE}/api/import-design-pdf`, {
    headers: { Cookie: auth.cookies, Origin: BASE },
  }).then((r) => r.json());
  console.log("AI config:", cfg.provider_label, "api_key_set=", cfg.api_key_set);

  await testImageRejected(auth);

  const a = await runImport(auth, "A-catalog-draft-ai-bom", {
    billing_mode: "ai_bom",
    use_anne_internal_list: false,
    include_install: false,
    include_dallagnese: false,
    project_name: "Anne Benissan Residence - GUI catalog draft",
    prompt:
      "FULL TAKEOFF from Anne Benissan customer drawings: Foyer, Linen, Bedroom #2-4, Laundry. Melamine Seta. Skip His/Her. Merge elev A+B. Measured KREO parts mm.",
  });

  const b = await runImport(auth, "B-anne-commercial-lock", {
    billing_mode: "commercial_rooms",
    use_anne_internal_list: true,
    include_install: false,
    include_dallagnese: false,
    project_name: "Anne Benissan Residence - drawings commercial",
    prompt:
      "ROOM INVENTORY: extract Foyer Closet, Linen Closet, Closet Bedroom 2, Closet Bedroom 3, Closet Bedroom 4, Laundry Room. Skip Her Closet and His Closet. One stub line per room is enough.",
  });

  console.log("\n=== SUMMARY ===");
  if (a.ok) {
    console.log(
      `A catalog draft: $${a.sold.draft_total_usd} vs Anne $${a.sold.anne_total_usd} (delta $${a.sold.delta_usd}, MAPE ${a.sold.mape_pct}%)`,
    );
  }
  if (b.ok) {
    console.log(
      `B commercial: $${b.data.estimate?.total_net} locked=${b.data.billing_locked} status=${b.data.billing_status}`,
    );
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
