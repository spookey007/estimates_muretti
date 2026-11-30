/**
 * Validate takeoff JSON build + round-trip into EstimateRequest.
 * Run: npm run test:design-takeoff
 */
import { buildEstimate } from "../src/lib/engine/price";
import {
  buildDesignTakeoffDocument,
  isDesignTakeoffDocument,
  TAKEOFF_SCHEMA_VERSION,
  takeoffToPayload,
} from "../src/lib/import/design-takeoff-document";
import { payloadToImportResult } from "../src/lib/import/import-design-pdf-shared";
import type { DesignPdfImportPayload } from "../src/lib/import/design-pdf-types";

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

const payload: DesignPdfImportPayload = {
  project_name: "Smith Residence Closets",
  measurement_unit: "mm",
  measurement_basis: "panel",
  system: "with_panels",
  finish: "melamine",
  warnings: ["Sample warning"],
  import_notes: "Sheets 1-4",
  closets: [
    {
      room: "Master Walk-in Closet",
      page_hint: "sheet 2 elev A",
      lines: [
        {
          role: "product_code",
          product_code: "JS11I4X0",
          quantity: 2,
          h: 2700,
          l: 450,
          d: 22,
          notes: "back panel",
          confidence: "high",
        },
        {
          role: "product_code",
          product_code: "JS91MC40",
          quantity: 4,
          l: 450,
          notes: "shelf",
          confidence: "medium",
        },
        {
          role: "product_code",
          product_code: "JSP511C3",
          quantity: 4,
          confidence: "low",
        },
      ],
    },
    {
      room: "Guest Closet",
      page_hint: "sheet 4",
      lines: [
        {
          role: "product_code",
          product_code: "JS91MC40",
          quantity: 2,
          l: 600,
          confidence: "high",
        },
      ],
    },
  ],
};

console.log("=== Takeoff document build ===\n");
const doc = buildDesignTakeoffDocument({
  payload,
  fileName: "smith_drawings.pdf",
  catalog: "mobilstella-kreo-2026",
  model: "test-model",
  provider_label: "test",
});

check("schema version", doc.schema_version === TAKEOFF_SCHEMA_VERSION);
check("isDesignTakeoffDocument", isDesignTakeoffDocument(doc));
check("closet_count == 2", doc.summary.closet_count === 2);
check("item_count == 4", doc.summary.item_count === 4);
check("low_confidence_items == 1", doc.summary.low_confidence_items === 1);
check(
  "rooms include Master",
  doc.summary.rooms.includes("Master Walk-in Closet"),
);
check("source kind", doc.source.kind === "client_drawing_pdf");
check("page_hint preserved", doc.closets[0].page_hint === "sheet 2 elev A");
check(
  "confidence preserved",
  doc.closets[0].lines[2].confidence === "low",
);

console.log("\n=== Round-trip takeoff JSON -> estimate ===\n");
const roundTrip = JSON.parse(JSON.stringify(doc));
check("JSON round-trip still valid", isDesignTakeoffDocument(roundTrip));
const back = takeoffToPayload(roundTrip);
check("payload rooms == 2", back.closets.length === 2);

const imported = payloadToImportResult(
  back,
  {
    pdfBuffer: Buffer.alloc(0),
    fileName: "smith.takeoff.json",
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

check("estimate lines > 0", imported.request.lines.length > 0);
check("takeoff attached", Boolean(imported.takeoff));
const est = buildEstimate(imported.request);
check("catalog draft total > 0", est.total_net > 0, String(est.total_net));
console.log(`Catalog draft total: $${est.total_net}`);

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nDesign takeoff validation OK");
