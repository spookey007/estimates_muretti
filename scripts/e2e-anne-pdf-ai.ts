/**
 * End-to-end: Anne drawings PDF -> two-pass AI full takeoff -> catalog draft.
 * Optional: commercial lock path still available via reconcile.
 *
 * Run from web/:  npm run test:e2e-anne-pdf
 * Requires ANTHROPIC_API_KEY in web/.env.
 *
 * Primary success: rooms + measured lines extracted + takeoff JSON.
 * Secondary (optional env E2E_REQUIRE_COMMERCIAL=1): commercial lock == $34,728.
 */
import { readFileSync, existsSync, writeFileSync, mkdirSync } from "fs";
import { join, resolve } from "path";
import { anneMobilstellaLaundryTotalUsd } from "../src/data/commercial-rules";
import { buildEstimate } from "../src/lib/engine/price";
import {
  getImportAiConfig,
  getImportAiConfigLabel,
} from "../src/lib/import/import-ai-config";
import { importDesignPdfWithAi } from "../src/lib/import/import-design-pdf-ai";
import { runDesignTakeoffGuards } from "../src/lib/import/design-takeoff-guards";
import {
  isDesignTakeoffDocument,
  takeoffToPayload,
} from "../src/lib/import/design-takeoff-document";
import { tryExtractPdfText } from "../src/lib/import/extract-pdf-text";
import {
  buildExtractedPdfSignals,
  scoreTakeoffAccuracy,
} from "../src/lib/import/hybrid-takeoff-accuracy";
import { payloadToImportResult } from "../src/lib/import/import-design-pdf-shared";
import { reconcileDesignToBilling } from "../src/lib/import/reconcile-design-to-billing";
import { matchAnneRoomKey } from "../src/data/commercial-rules";
import { scoreAnneSoldAccuracy } from "../src/lib/import/anne-sold-accuracy";

function loadEnvFile(path: string) {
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
    if (!(key in process.env)) process.env[key] = val;
  }
}

loadEnvFile(join(process.cwd(), ".env"));

// E2E_FORCE_ANTHROPIC=1 — skip AgentRouter (useful when router quota is exhausted)
if (process.env.E2E_FORCE_ANTHROPIC === "1") {
  delete process.env.AGENT_ROUTER_API_KEY;
  delete process.env.AGENTROUTER_API_KEY;
}

const pdfCandidates = [
  resolve(
    process.cwd(),
    "..",
    "additional_data",
    "training_templates",
    "02_mobilstella_anne",
    "01_drawings",
    "anne_benissan_final_drawings_2026-10-06.pdf",
  ),
  resolve(
    process.cwd(),
    "..",
    "additional_data",
    "Anne",
    "Drawings",
    "10 06 2026_Benissan Residence_Closets & Laundry Room_Updated Final Drawings.pdf",
  ),
];

const pdfPath = pdfCandidates.find((p) => existsSync(p));
if (!pdfPath) {
  console.error("Anne drawings PDF not found. Checked:\n" + pdfCandidates.join("\n"));
  process.exit(1);
}
const resolvedPdfPath: string = pdfPath;

const config = getImportAiConfig();
if (!config.apiKey) {
  console.error("ANTHROPIC_API_KEY missing in web/.env");
  process.exit(1);
}

const requireCommercial = process.env.E2E_REQUIRE_COMMERCIAL === "1";
const commercialTarget = anneMobilstellaLaundryTotalUsd();

console.log("=== E2E Anne PDF -> full measured takeoff ===");
console.log("PDF:", resolvedPdfPath);
console.log("Model:", getImportAiConfigLabel(config));
console.log("Mode: ai_bom (two-pass room map + measured BOM)");
console.log("");

async function main() {
  const pdfBuffer = readFileSync(resolvedPdfPath);
  console.log(`PDF size: ${(pdfBuffer.length / 1024 / 1024).toFixed(2)} MB`);
  console.log("Calling AI takeoff on customer drawings (may take 2-5 min)...\n");

  const started = Date.now();
  const importResult = await importDesignPdfWithAi({
    pdfBuffer,
    fileName: "anne_benissan_final_drawings_2026-10-06.pdf",
    userPrompt:
      "FULL TAKEOFF from Anne Benissan customer drawings: Foyer Closet, Linen Closet, Bedroom #2, Bedroom #3 (merge elev A+B), Bedroom #4, Laundry if drawn. Melamine Seta only. Skip His/Her lacquer (Dallagnese). One closets[] entry per room. Measured KREO parts with h/l/d in mm.",
    settings: {
      measurement_unit: "mm",
      measurement_basis: "panel",
      system: "with_panels",
      finish: "melamine",
      price_list_id: "mobilstella-kreo-2026",
      billing_mode: "ai_bom",
      project_name: "Anne Benissan Residence - takeoff",
    },
  });
  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);

  const guardWarnings = runDesignTakeoffGuards(importResult.request);
  const estimate = buildEstimate(importResult.request);
  const takeoff = importResult.takeoff;

  // Hybrid accuracy vs PDF text layer
  const pdfText = tryExtractPdfText(pdfBuffer);
  const signals = buildExtractedPdfSignals(pdfText.text);
  if (!pdfText.ok && pdfText.error) signals.warnings.push(pdfText.error);
  const accuracy = importResult.payload
    ? scoreTakeoffAccuracy({
        payload: importResult.payload,
        signals,
        estimateLines: importResult.request.lines,
        structuralWarnings: guardWarnings,
      })
    : null;

  console.log(`AI finished in ${elapsedSec}s`);
  console.log(`Model: ${importResult.model}`);
  console.log(`Provider: ${getImportAiConfigLabel(config)}`);
  if (importResult.usage) {
    console.log(
      `Tokens: in=${importResult.usage.input_tokens} out=${importResult.usage.output_tokens}`,
    );
  }
  console.log(`Closets: ${importResult.closets.length}`);
  console.log(`Catalog draft lines: ${estimate.lines.length}`);
  console.log(
    `Catalog draft total: $${estimate.total_net.toLocaleString()}`,
  );
  console.log(
    `Takeoff JSON: ${takeoff ? "yes" : "NO"} (items=${takeoff?.summary.item_count ?? 0})`,
  );

  if (accuracy) {
    console.log("\n=== Hybrid accuracy (current AI) ===");
    console.log(
      `Reliability: ${accuracy.estimated_takeoff_reliability_pct}% (${accuracy.overall_confidence})`,
    );
    console.log(
      `PDF text layer: ${accuracy.pdf_text_available ? "yes" : "NO"} (${signals.text_chars} chars, ${accuracy.extracted_dimension_count} dims)`,
    );
    console.log(
      `Rooms matched to PDF text: ${accuracy.rooms_matched_to_pdf_text}/${accuracy.ai_room_count}`,
    );
    console.log(
      `Dim checks: ${accuracy.dimensions_matched} matched / ${accuracy.dimensions_unmatched} unmatched`,
    );
    console.log(
      `Human review required: ${accuracy.human_review_required} (queue ${accuracy.human_review_queue.length})`,
    );
    for (const q of accuracy.human_review_queue.slice(0, 12)) {
      console.log(`  [${q.severity}] ${q.room}: ${q.reason}`);
    }
  }

  // Final accuracy: catalog draft vs Anne sold (merge elev A/B by room key)
  const sold = scoreAnneSoldAccuracy(estimate.lines);
  console.log("\n=== Final accuracy: catalog draft vs Anne sold ===");
  console.log(
    `Draft $${sold.draft_total_usd.toLocaleString()} vs Anne $${sold.anne_total_usd.toLocaleString()} (delta $${sold.delta_usd.toLocaleString()})`,
  );
  console.log(
    `Rooms found ${sold.rooms_found}/${sold.rooms_expected} | within ±25%: ${sold.rooms_within_25pct} | MAPE ${sold.mape_pct}%`,
  );
  if (sold.missing_keys.length) {
    console.log(`Missing rooms: ${sold.missing_keys.join(", ")}`);
  }
  console.log(
    "Key".padEnd(10) +
      "Draft$".padStart(10) +
      "Anne$".padStart(10) +
      "Delta%".padStart(10) +
      "  Rooms",
  );
  for (const row of sold.rows) {
    const pct =
      row.delta_pct == null ? "n/a" : `${row.delta_pct.toFixed(1)}%`;
    console.log(
      row.key.padEnd(10) +
        ("$" + row.draft_usd.toLocaleString()).padStart(10) +
        ("$" + row.anne_usd.toLocaleString()).padStart(10) +
        pct.padStart(10) +
        `  ${row.rooms.join(" | ") || "(missing)"} (${row.line_count} lines)`,
    );
  }

  // Raw closet names (pre-merge view)
  console.log("\n=== AI closet names (raw) ===");
  for (const c of importResult.closets) {
    const key = matchAnneRoomKey(c.room);
    console.log(
      `  ${c.room} → ${key ?? "?"} (${c.lineCount} lines)`,
    );
  }

  let roundTripOk = false;
  if (takeoff && isDesignTakeoffDocument(takeoff)) {
    const rt = payloadToImportResult(
      takeoffToPayload(takeoff),
      {
        pdfBuffer: Buffer.alloc(0),
        fileName: "roundtrip.takeoff.json",
        userPrompt: "",
        settings: {
          measurement_unit: "mm",
          measurement_basis: "panel",
          system: "with_panels",
          finish: "melamine",
          price_list_id: "mobilstella-kreo-2026",
          billing_mode: "ai_bom",
        },
      },
      "takeoff-json",
    );
    const rtEst = buildEstimate(rt.request);
    roundTripOk = rtEst.lines.length > 0;
    console.log(
      `Takeoff JSON round-trip lines: ${rtEst.lines.length} total $${rtEst.total_net}`,
    );
  }

  // Secondary: commercial lock from same rooms
  const reconciled = reconcileDesignToBilling(importResult.request, {
    mode: "commercial_rooms",
    use_anne_internal_list: true,
    include_install: false,
    include_dallagnese: false,
    require_commercial_lock: true,
  });
  const commercialEst = buildEstimate(reconciled.request);
  console.log(
    `Commercial lock (optional): $${commercialEst.total_net} locked=${reconciled.locked_rooms.length} rooms`,
  );

  const outDir = join(process.cwd(), "tmp");
  mkdirSync(outDir, { recursive: true });
  const outPath = join(outDir, "e2e-anne-pdf-ai-result.json");
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        model: importResult.model,
        provider_label: getImportAiConfigLabel(config),
        elapsed_sec: Number(elapsedSec),
        usage: importResult.usage,
        billing_mode: "ai_bom",
        catalog_draft_total_usd: estimate.total_net,
        catalog_line_count: estimate.lines.length,
        takeoff_summary: takeoff?.summary,
        accuracy,
        sold_accuracy: sold,
        takeoff: takeoff
          ? { ...takeoff, accuracy: accuracy ?? takeoff.accuracy }
          : takeoff,
        round_trip_ok: roundTripOk,
        commercial_total_usd: commercialEst.total_net,
        locked_rooms: reconciled.locked_rooms,
        closets: importResult.closets,
        warnings: [...importResult.warnings, ...guardWarnings],
      },
      null,
      2,
    ),
    "utf-8",
  );
  console.log("\nWrote", outPath);

  const primaryOk =
    importResult.closets.length >= 4 &&
    estimate.lines.length >= 10 &&
    Boolean(takeoff) &&
    roundTripOk;

  if (!primaryOk) {
    console.error(
      "\nE2E FAILED: expected takeoff with rooms + measured lines + JSON round-trip",
    );
    process.exit(1);
  }

  if (requireCommercial) {
    const ok =
      reconciled.billing_locked &&
      commercialEst.total_net === commercialTarget &&
      reconciled.locked_rooms.length === 6;
    if (!ok) {
      console.error(
        `\nE2E FAILED commercial: expected $${commercialTarget} with 6 locked rooms`,
      );
      process.exit(1);
    }
    console.log("\nE2E PASS (takeoff + commercial lock)");
  } else {
    console.log(
      "\nE2E PASS: drawings -> measured takeoff JSON + catalog draft",
    );
  }
}

main().catch((err) => {
  console.error("\nE2E FAILED:", err instanceof Error ? err.message : err);
  try {
    mkdirSync(join(process.cwd(), "tmp"), { recursive: true });
    writeFileSync(
      join(process.cwd(), "tmp", "e2e-anne-pdf-ai-error.txt"),
      err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err),
      "utf-8",
    );
  } catch {
    /* ignore */
  }
  process.exit(1);
});
