/**
 * Validate hybrid PDF-text + AI takeoff accuracy algorithm.
 * Run: npm run test:hybrid-accuracy
 */
import {
  buildExtractedPdfSignals,
  extractDimensionsFromText,
  extractRoomHintsFromText,
  scoreTakeoffAccuracy,
} from "../src/lib/import/hybrid-takeoff-accuracy";
import type { DesignPdfImportPayload } from "../src/lib/import/design-pdf-types";

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

console.log("=== Dimension / room extraction from PDF text ===\n");

const sampleText = `
FOYER CLOSET
5'-8" HIGH
SHELF 2'-10"
BACK PANEL 447 mm
103.0cm [40 9/16"]
LINEN CLOSET elev A
Bedroom #3 W.I.C.
Laundry Room
`;

const dims = extractDimensionsFromText(sampleText);
check("parsed some dimensions", dims.mm.length >= 4, String(dims.mm.length));
check(
  "5'-8\" ~ 1727 mm",
  dims.mm.some((d) => Math.abs(d - 1727.2) < 2),
  dims.mm.join(","),
);
check(
  "2'-10\" ~ 864 mm",
  dims.mm.some((d) => Math.abs(d - 863.6) < 2),
  dims.mm.join(","),
);
check("447 mm present", dims.mm.includes(447));
check(
  "103.0cm ? 1030 mm",
  dims.mm.some((d) => Math.abs(d - 1030) < 1),
  dims.mm.join(","),
);
check(
  "[40 9/16\"] ~ 1030 mm",
  dims.mm.some((d) => Math.abs(d - 1030) < 2),
  dims.mm.join(","),
);

const rooms = extractRoomHintsFromText(sampleText);
check("foyer hint", rooms.some((r) => r.includes("foyer")));
check("linen hint", rooms.some((r) => r.includes("linen")));
check("bedroom hint", rooms.some((r) => r.includes("bedroom")));
check("laundry hint", rooms.some((r) => r.includes("laundry")));

const signals = buildExtractedPdfSignals(sampleText);
check("text_available", signals.text_available === true);

console.log("\n=== Score AI takeoff against signals ===\n");

const payload: DesignPdfImportPayload = {
  project_name: "Test",
  closets: [
    {
      room: "Foyer Closet",
      lines: [
        {
          role: "product_code",
          product_code: "JS11I4X0",
          h: 1727,
          l: 447,
          quantity: 1,
          confidence: "high",
        },
        {
          role: "product_code",
          product_code: "JS91MC40",
          l: 864,
          quantity: 3,
          confidence: "high",
        },
      ],
    },
    {
      room: "Linen Closet",
      lines: [
        {
          role: "product_code",
          product_code: "JS91MC40",
          l: 450,
          quantity: 2,
          confidence: "medium",
        },
      ],
    },
    {
      room: "Closet Bedroom 3",
      lines: [
        {
          role: "product_code",
          product_code: "JS91MC40",
          quantity: 1,
          confidence: "low",
        },
      ],
    },
  ],
};

const report = scoreTakeoffAccuracy({ payload, signals });
console.log(
  `Reliability ${report.estimated_takeoff_reliability_pct}% (${report.overall_confidence})`,
);
console.log(
  `Rooms matched ${report.rooms_matched_to_pdf_text}/${report.ai_room_count}`,
);
console.log(
  `Dims matched ${report.dimensions_matched} unmatched ${report.dimensions_unmatched}`,
);

check("rooms_matched >= 2", report.rooms_matched_to_pdf_text >= 2);
check("dimensions_matched > 0", report.dimensions_matched > 0);
check(
  "reliability in honest band 20-92",
  report.estimated_takeoff_reliability_pct >= 20 &&
    report.estimated_takeoff_reliability_pct <= 92,
);
check("never claims 99+", report.estimated_takeoff_reliability_pct < 99);
check("human_review_required true (has low conf)", report.human_review_required);
check("queue mentions low confidence", report.human_review_queue.length > 0);
check("method v2", report.method === "hybrid_pdf_text_ai_v2");
check("ai_completed present", (report.ai_completed?.length || 0) >= 2);
check("human_todo present", (report.human_todo?.length || 0) >= 1);
check("pipeline_id set", Boolean(report.pipeline_id));

console.log("\n=== Scanned PDF (no text) ===\n");
const empty = scoreTakeoffAccuracy({
  payload,
  signals: buildExtractedPdfSignals(""),
});
check("no text -> lower/medium-low", empty.pdf_text_available === false);
check("still produces score", empty.estimated_takeoff_reliability_pct >= 20);
check("flags human review", empty.human_review_required === true);

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nHybrid accuracy validation OK");
