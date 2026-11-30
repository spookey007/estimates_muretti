/**
 * Offline checks for Mobilstella PDF AI prompt + normalize ? price path.
 * Run: npx tsx scripts/validate-mobilstella-pdf-import.ts
 */
import { buildEstimate } from "../src/lib/engine/price";
import {
  buildDesignPdfSystemPrompt,
  buildDesignPdfUserMessage,
  designPdfPromptSummary,
  MOBILSTELLA_ALLOWED_CODES,
} from "../src/lib/import/design-pdf-prompt";
import { buildImportMessages } from "../src/lib/import/import-design-pdf-shared";
import { parseModelJsonToEstimate } from "../src/lib/import/import-design-pdf-shared";

let failed = 0;
function check(label: string, ok: boolean, detail?: string) {
  if (ok) console.log(`PASS  ${label}`);
  else {
    failed++;
    console.log(`FAIL  ${label}${detail ? `: ${detail}` : ""}`);
  }
}

const system = buildDesignPdfSystemPrompt("mobilstella-kreo-2026");
check("Mobilstella prompt mentions product_code", system.includes("product_code"));
check("Mobilstella prompt lists JS91MC40", system.includes("JS91MC40"));
check("Mobilstella prompt tells AI to add brackets", /bracket/i.test(system));
check(
  "summary mentions Mobilstella",
  designPdfPromptSummary("mobilstella-kreo-2026").includes("Mobilstella"),
);

const user = buildDesignPdfUserMessage(
  "Extract Foyer and Linen only",
  {
    measurement_unit: "mm",
    measurement_basis: "panel",
    system: "with_panels",
    finish: "melamine",
    price_list_id: "mobilstella-kreo-2026",
    project_name: "Anne Benissan test",
  },
  "anne_drawings.pdf",
);
check("user message has price_list_id", user.includes("mobilstella-kreo-2026"));
check("user message has estimator notes", user.includes("Foyer and Linen"));

const msgs = buildImportMessages({
  pdfBuffer: Buffer.from("%PDF"),
  fileName: "anne.pdf",
  userPrompt: "",
  settings: {
    measurement_unit: "mm",
    measurement_basis: "panel",
    system: "with_panels",
    finish: "melamine",
    price_list_id: "mobilstella-kreo-2026",
  },
});
check("buildImportMessages uses Mobilstella system", msgs.system.includes("KREO"));

// Simulated AI JSON (what Claude should return for a tiny foyer fragment)
const fakeAiJson = JSON.stringify({
  project_name: "Anne Benissan Residence",
  measurement_unit: "mm",
  measurement_basis: "panel",
  system: "with_panels",
  finish: "melamine",
  import_notes: "Test fixture - foyer fragment",
  closets: [
    {
      room: "Foyer Closet",
      page_hint: "sheet 2",
      lines: [
        {
          role: "product_code",
          product_code: "JS11I4X0",
          quantity: 2,
          h: 2710,
          l: 447,
          notes: "BACK PANEL",
          confidence: "high",
        },
        {
          role: "product_code",
          product_code: "JSP13AX0",
          quantity: 3,
          h: 2710,
          notes: "UPRIGHT",
          confidence: "high",
        },
        {
          role: "product_code",
          product_code: "JS91MC40",
          quantity: 4,
          l: 447,
          notes: "SHELF",
          confidence: "high",
        },
        {
          role: "product_code",
          product_code: "JSP511C3",
          quantity: 4,
          notes: "BRACKETS LH",
          confidence: "medium",
        },
        {
          role: "product_code",
          product_code: "JSP511C1",
          quantity: 4,
          notes: "BRACKETS RH",
          confidence: "medium",
        },
        {
          role: "product_code",
          product_code: "YP3QB140",
          quantity: 2,
          l: 414,
          notes: "CLOTHES ROD",
          confidence: "high",
        },
      ],
    },
  ],
});

const imported = parseModelJsonToEstimate(
  fakeAiJson,
  {
    pdfBuffer: Buffer.from("%PDF"),
    fileName: "anne.pdf",
    userPrompt: "",
    settings: {
      measurement_unit: "mm",
      measurement_basis: "panel",
      system: "with_panels",
      finish: "melamine",
      price_list_id: "mobilstella-kreo-2026",
      project_name: "Anne Benissan Residence",
    },
  },
  "test-model",
);

check("import price_list mobilstella", imported.request.price_list_id === "mobilstella-kreo-2026");
check("import currency USD", imported.request.currency_display === "USD");
check("lines populated", imported.request.lines.length >= 6, String(imported.request.lines.length));
check(
  "all lines are product_code",
  imported.request.lines.every((l) => l.role === "product_code"),
);
check(
  "codes are allowed",
  imported.request.lines.every(
    (l) =>
      !l.product_code ||
      (MOBILSTELLA_ALLOWED_CODES as readonly string[]).includes(l.product_code),
  ),
);

const estimate = buildEstimate(imported.request);
check("estimate prices without error", estimate.total_net > 0, String(estimate.total_net));
check("estimate currency USD", estimate.currency === "USD");
check(
  "table-ready line codes",
  estimate.lines.every((l) => l.code && l.code !== "-"),
  estimate.lines.map((l) => l.code).join(","),
);

console.log("\nSample priced lines:");
for (const l of estimate.lines.slice(0, 8)) {
  console.log(
    `  ${l.line_id} ${l.code.padEnd(12)} qty ${l.quantity}  $${l.line_total}`,
  );
}
console.log(`Total: $${estimate.total_net}`);

// Semantic role fallback ? SKU normalize
const roleFallback = parseModelJsonToEstimate(
  JSON.stringify({
    project_name: "Role fallback",
    closets: [
      {
        room: "Linen",
        lines: [
          { role: "shelf", quantity: 2, l: 400, notes: "SHELF" },
          { role: "back_panel", quantity: 1, h: 2550, l: 400 },
          { role: "upright", quantity: 2, h: 2550 },
          { role: "clothes_tube", quantity: 1, l: 400 },
        ],
      },
    ],
  }),
  {
    pdfBuffer: Buffer.from("%PDF"),
    fileName: "x.pdf",
    userPrompt: "",
    settings: {
      measurement_unit: "mm",
      measurement_basis: "panel",
      system: "with_panels",
      finish: "melamine",
      price_list_id: "mobilstella-kreo-2026",
    },
  },
  "test-model",
);
const codes = roleFallback.request.lines.map((l) => l.product_code);
check("role shelf ? JS91MC40", codes.includes("JS91MC40"));
check("role shelf auto brackets", codes.includes("JSP511C3") && codes.includes("JSP511C1"));
check("role back_panel ? JS11*", codes.some((c) => c?.startsWith("JS11")));
const pricedFallback = buildEstimate(roleFallback.request);
check("role fallback prices", pricedFallback.total_net > 0, String(pricedFallback.total_net));

if (failed > 0) {
  console.error(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nMobilstella PDF import pipeline OK");
