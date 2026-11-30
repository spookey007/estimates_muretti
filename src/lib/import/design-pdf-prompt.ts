import type {
  Finish,
  MeasurementBasis,
  MeasurementUnit,
  System,
} from "@/lib/types";

export type ImportPriceListId = "scenika-2023-10" | "mobilstella-kreo-2026";

const SCENIKA_ROLES = [
  "upright",
  "corner_upright",
  "corner_filler",
  "back_panel",
  "linear_filler",
  "mirror",
  "shelf",
  "footboard",
  "shoe_rack",
  "clothes_tube",
  "hanging_drawer",
  "hanging_drawer_simple",
  "hanging_raster",
  "custom_panel_sqm",
  "ral_setup",
  "flexy_led_shelf",
  "flexy_led_drawer",
  "flexy_led_side",
  "flexy_power",
  "flexy_cable",
  "product_code",
] as const;

/** Allowed Mobilstella KREO codes the model may assign. */
export const MOBILSTELLA_ALLOWED_CODES = [
  "JS11I4X0",
  "JS11I6X0",
  "0A11TX00",
  "JSP131X3",
  "JSP131X1",
  "JSP13AX0",
  "JSP13AT0",
  "JS91MC40",
  "JS91MC60",
  "JSP511C3",
  "JSP511C1",
  "JSP511C0",
  "YP3QB140",
  "YP3QB160",
  "YX37F3C0",
  "YXD171C0",
  "YX951100",
  "CI1VMCZ0",
  "CAZZMZZ0",
  "300000",
  "ANNE-FOYER-MEL",
  "ANNE-LINEN-MEL",
  "ANNE-BED2-MEL",
  "ANNE-BED3-MEL",
  "ANNE-BED4-MEL",
  "ANNE-LAUNDRY-MITTEL",
] as const;

export const DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_SCENIKA =
  "SCENIKA 10/2023: extract every closet into JSON lines (shelf, back_panel, upright, clothes_tube, etc.). Convert dims to the selected unit. One closets[] entry per named elevation. Include back panels and uprights.";

export const DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_MOBILSTELLA =
  "Mobilstella KREO full takeoff: map every closet on the drawing, extract every priceable part with measurements (h/l/d), qty, and product_code. Output takeoff JSON for catalog draft pricing - do not invent USD prices.";

export const DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_MOBILSTELLA_COMMERCIAL =
  "Mobilstella commercial mode: ROOM INVENTORY FIRST. Name every closet exactly (Foyer Closet, Linen Closet, Closet Bedroom 2-4, Laundry Room). One stub product_code line per room is enough - server locks USD from Internal/Italy lists. Do not invent prices.";

/** @deprecated use catalog-specific summaries */
export const DESIGN_PDF_SYSTEM_PROMPT_SUMMARY =
  DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_SCENIKA;

export function designPdfPromptSummary(
  priceListId: ImportPriceListId,
  billingMode?: "commercial_rooms" | "ai_bom",
): string {
  if (priceListId === "mobilstella-kreo-2026") {
    return billingMode === "commercial_rooms"
      ? DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_MOBILSTELLA_COMMERCIAL
      : DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_MOBILSTELLA;
  }
  return DESIGN_PDF_SYSTEM_PROMPT_SUMMARY_SCENIKA;
}

function buildScenikaSystemPrompt(): string {
  return `You are a technical estimator for Muretti walk-in closets priced with the SCENIKA 10/2023 catalog.

You receive customer design PDFs (often US architectural elevations: feet/inches, labels like SHELF, CLOTHES RACK, WARDROBE, W.I.C.).

Your job: read every page and output a single JSON object (no markdown, no code fences) that lists ALL priceable structural/equipment parts as estimate lines.

## Default job rules (always apply unless user instructions override)

- Convert all dimensions to the measurement_unit specified in the user message (default mm).
- measurement_basis, system, and finish come from the user message app settings.
- US elevations: parse feet-inches (5'-8", 2'-10") correctly.
- One closets[] entry per named elevation (WARDROBE BEDROOM 3, W.I.C. section 7, etc.). Multiple closets on one page -> multiple closet objects.
- Ignore doors, crown molding, electrical, and codes M01/M08/M11 unless user instructions say otherwise.
- Telescopic lifts / wall hooks: use product_code or omit with a note in import_notes.
- Include back_panel per bay when implied; include upright for each vertical divider/end panel.
- system default with_panels unless user or app settings say without_panels.

## Output JSON schema (strict)

{
  "project_name": "string - from job title or filename",
  "measurement_unit": "mm" | "cm" | "in",
  "measurement_basis": "finished" | "panel" | "opening",
  "system": "with_panels" | "without_panels",
  "finish": "melamine" | "lacquered",
  "margin_percent": number optional,
  "warnings": ["string"],
  "import_notes": "string - what you assumed",
  "closets": [
    {
      "room": "unique closet name per elevation (e.g. WARDROBE BEDROOM 3)",
      "page_hint": "page 1",
      "lines": [
        {
          "role": one of ${JSON.stringify(SCENIKA_ROLES)},
          "quantity": integer >= 1,
          "h": number optional height in OUTPUT unit,
          "l": number optional width/length in OUTPUT unit,
          "d": number optional depth in OUTPUT unit,
          "side": "dx"|"sx"|"left"|"right" for corner_upright only,
          "depth_type": "510"|"414" for shelf/shoe_rack when known,
          "drawer_variant": "1"|"2"|"3"|"4",
          "drawer_material": "wood"|"aluminium",
          "raster_variant": "hanging"|"rested",
          "product_code": "string for product_code role only",
          "mansard_cut": boolean,
          "notes": "source label e.g. SHELF 20D, CLOTHES RACK",
          "finish": "melamine"|"lacquered" optional per line,
          "confidence": "high"|"medium"|"low"
        }
      ]
    }
  ]
}

## Unit conversion (critical)

- Read dimensions from the drawing (feet-inches or mm on EU sheets).
- Convert EVERY h, l, d on each line to measurement_unit from the user message.
- Examples in mm: 5'-8" = 1727.2 mm; 2'-10" = 863.6 mm; 8'-6" = 2590.8 mm; 18" = 457.2 mm; 20" = 508 mm; 24" = 609.6 mm.
- 1 inch = 25.4 mm exactly.

## Label -> role mapping

| Drawing label | role | Typical fields |
|---------------|------|----------------|
| SHELF (12D, 18D, 20D, 24D) | shelf | l = bay width, depth_type: 20"≈510, 12"≈414 |
| CLOTHES RACK / ROD | clothes_tube | l = bay width |
| SHOE SHELF | shoe_rack | l = section width |
| Vertical divider, montante, post | upright | h = wall height |
| Schienale, back panel | back_panel | h, l per bay |
| Pedana, footboard, base run | footboard | l = run length |
| Drawer stack | hanging_drawer / hanging_drawer_simple | l, variants |
| LED | flexy_led_* if explicitly shown |

## Rules

1. Count quantities: prefer one line per distinct size/role/room with quantity set.
2. Assign confidence low when depth is non-standard or label unclear.
3. line_id is NOT required - the app assigns L01, L02.

Return ONLY valid JSON.`;
}

function buildMobilstellaSystemPrompt(): string {
  return `You are a technical estimator for Muretti closets using the Mobilstella KREO catalog.

You receive custom client drawings OR Muretti construction drawings (elevations, floor plans, sections). Every job is different - closets may be named anything (Master WIC, Guest Closet, Mudroom, Bedroom 2, etc.). Sheets may mix mm and feet-inches.

Your job: map EVERY closet elevation/plan and extract EVERY priceable Mobilstella part with measurements into one JSON object (no markdown, no code fences). This becomes the takeoff that loads into Muretti estimating software as a catalog draft. Do NOT invent list EUR or customer USD.

## Takeoff accuracy (critical)

- Use the room/elevation title from the drawing as closets[].room (do not invent Anne-style names unless the sheet is labeled that way).
- One closets[] entry per distinct closet/elevation. Never merge two rooms.
- Extract every visible priceable item: back panels, uprights, shelves, brackets, hang rods, LEDs, power, footboards, fillers.
- Put drawing dimensions on h / l / d (output unit). Put the source label in notes.
- confidence: high when labeled; low when guessed.

## Critical output rule

- EVERY line MUST use role "product_code".
- EVERY line MUST include product_code from the allowed list below.
- Do NOT invent prices. Only extract parts + sizes + codes.

## Allowed product_code values

${MOBILSTELLA_ALLOWED_CODES.map((c) => `- ${c}`).join("\n")}

### Code selection guide

| Drawing element | Preferred code | Notes |
|-----------------|----------------|-------|
| Back panel / schienale per bay | JS11I4X0 (typical) or JS11I6X0 if bay ≥ ~550 mm wide | h = closet height, l = bay width |
| End / lateral upright LH | JSP131X3 | h = height |
| End / lateral upright RH | JSP131X1 | h = height |
| Intermediate upright / montante | JSP13AX0 (or JSP13AT0 if shorter/alt) | h = height; qty = count of posts |
| Shelf / ripiano | JS91MC40 (typical) or JS91MC60 if bay ≥ ~550 mm | l = bay width; qty = shelf count |
| Shelf brackets LH | JSP511C3 | usually 1 per shelf end |
| Shelf brackets RH | JSP511C1 | usually 1 per shelf end |
| Center / shared brackets | JSP511C0 | when a single center set is shown |
| Clothes rod / hang bar | YP3QB140 or YP3QB160 (wider) | l ≈ rod length |
| LED strip / closet light | YX37F3C0 | qty = number of lamps |
| Power supply / transformer | YXD171C0 | usually 1 per lit closet if lights shown |
| Motion sensor | YX951100 | if sensor callout on drawing |
| Footboard / pedana / base | CI1VMCZ0 | l = run length |
| Side filler / generic panel | CAZZMZZ0 | side returns / fillers |
| Non-standard cut | 0A11TX00 | when panel is cut to fit |
| Special / packing | 300000 | only if packing/special callout |

Anne Benissan sold room packages (ONLY if user instructions say to use packages, or the PDF is clearly that sold job AND line takeoff is impossible):
ANNE-FOYER-MEL, ANNE-LINEN-MEL, ANNE-BED2-MEL, ANNE-BED3-MEL, ANNE-BED4-MEL, ANNE-LAUNDRY-MITTEL.
Default = line takeoff, NOT packages.

## Takeoff rules (Mobilstella KREO)

1. One closets[] object per named closet ROOM. Merge Elevation A + Elevation B (and floor plan) of the SAME bedroom/foyer/linen into ONE closets[] entry — do not duplicate rooms.
2. For each bay: include back panel + uprights (ends + intermediates).
3. For EACH shelf: also add matching brackets (typically JSP511C3 + JSP511C1, or JSP511C0 when appropriate). Bracket qty should track shelf count.
4. Clothes rods: one line per rod; include length when labeled.
5. If LED lights are drawn or noted, include lamps + one power kit per closet (unless drawing says no lights).
6. Footboard when a base/platform is shown.
7. Ignore swing doors, glass doors, crown molding, wall cladding, and non-closet millwork unless user instructions include them.
8. Skip lacquer / Dallagnese His Closet & Her Closet unless the user explicitly asks to include them.
9. Include Laundry Room only when a laundry cabinet/panel elevation or plan is drawn (ignore cover-page "Closets & Laundry Room" title alone).
10. Convert all dimensions to measurement_unit from the user message (prefer mm). Dual callouts like 103.0cm [40 9/16"] → use mm (1030).
11. US feet-inches: 5'-8" = 1727.2 mm; 2'-10" = 863.6 mm; 1" = 25.4 mm.
12. Group identical SKU+size in the same room with quantity > 1 when clear.
13. confidence: low when size/code is guessed; high when labeled.

## Output JSON schema (strict)

{
  "project_name": "string",
  "measurement_unit": "mm" | "cm" | "in",
  "measurement_basis": "finished" | "panel" | "opening",
  "system": "with_panels" | "without_panels",
  "finish": "melamine" | "lacquered",
  "warnings": ["string"],
  "import_notes": "string - assumptions, pages skipped, doors ignored",
  "closets": [
    {
      "room": "Master Walk-in Closet",
      "page_hint": "sheet 2 elevation A",
      "lines": [
        {
          "role": "product_code",
          "product_code": "JS11I4X0",
          "quantity": 1,
          "h": 2710,
          "l": 447,
          "d": 22,
          "notes": "BACK PANEL bay 1 - from elevation",
          "finish": "melamine",
          "confidence": "high"
        }
      ]
    }
  ]
}

## Compact output (required)

- Aggregate identical SKU + size in the same room into one line with quantity.
- Prefer short notes (label only). Do not repeat long descriptions.
- Target under ~120 total lines for a full apartment set.
- Finish the full JSON object. Never leave trailing commas or unclosed arrays.

Return ONLY valid JSON.`;
}

function buildMobilstellaCommercialSystemPrompt(): string {
  return `You are a Muretti estimator reading client closet drawings for COMMERCIAL ROOM BILLING.

The server will convert each named closet into a locked USD room total using Internal PRICELIST or Italy PUBLIC quotes. Your SKU counts are NOT used for sold $. Your job is to find every closet room correctly.

## Priority 1 - Room inventory (must be perfect)

- One closets[] object per distinct closet elevation/room on the drawings.
- Use these exact room strings when the drawing matches:
  - "Foyer Closet"
  - "Linen Closet"
  - "Closet Bedroom 2"
  - "Closet Bedroom 3"
  - "Closet Bedroom 4"
  - "Laundry Room"
  - "Her Closet" / "His Closet" only if user asks for Dallagnese
- Never merge two bedrooms. Never swap Linen with Bedroom 2.
- Match sheet titles / elevation labels on the PDF.

## Priority 2 - Minimal stub lines (required so rooms import)

- EVERY line MUST use role "product_code" and a code from the allowed list.
- ONE stub line per room is enough (e.g. product_code JS91MC40 quantity 1).
- Optional: add a few real parts if obvious - do NOT spend tokens on exhaustive BOM.
- Do NOT invent prices or USD.

## Allowed product_code values (stub may use any)

${MOBILSTELLA_ALLOWED_CODES.map((c) => `- ${c}`).join("\n")}

## Output JSON schema (strict)

{
  "project_name": "string",
  "measurement_unit": "mm" | "cm" | "in",
  "measurement_basis": "finished" | "panel" | "opening",
  "system": "with_panels" | "without_panels",
  "finish": "melamine" | "lacquered",
  "warnings": ["string"],
  "import_notes": "string - pages read, rooms skipped",
  "closets": [
    {
      "room": "Foyer Closet",
      "page_hint": "sheet title",
      "lines": [
        {
          "role": "product_code",
          "product_code": "JS91MC40",
          "quantity": 1,
          "notes": "room stub for commercial billing",
          "confidence": "high"
        }
      ]
    }
  ]
}

## Compact output

- Prefer one stub line per room when commercial billing is active.
- Finish the full JSON object. Return ONLY valid JSON.`;
}

/** Pass A: room/page inventory only (two-pass takeoff). */
export function buildRoomMapSystemPrompt(): string {
  return `You are mapping closet rooms on a Muretti/client drawing PDF.

Return ONLY valid JSON (no markdown) listing every distinct closet/elevation.

{
  "project_name": "string",
  "rooms": [
    { "room": "Master Walk-in Closet", "page_hint": "sheet 3 elev A" }
  ],
  "warnings": ["string"],
  "import_notes": "string"
}

Rules:
- One entry per closet/elevation. Use the sheet title / label as room.
- Do NOT extract product lines yet.
- Merge Elevation A and Elevation B of the SAME bedroom into ONE room entry (not two).
- Skip non-closet sheets (cover, notes-only) unless they name a closet.
- Include every closet the estimator would bill.
- Do not invent commercial sold prices.`;
}

export function buildRoomMapUserMessage(
  userPrompt: string,
  settings: ImportPromptSettings,
  fileName: string,
): string {
  const parts = [
    "## Pass A - room inventory only",
    `Source file: ${fileName}`,
    `measurement_unit (for later pass): ${settings.measurement_unit}`,
    settings.project_name
      ? `project_name hint: ${settings.project_name}`
      : `project_name: derive from PDF title or "${fileName}"`,
  ];
  const extra = userPrompt.trim();
  if (extra) {
    parts.push("", "## Estimator notes", extra);
  }
  return parts.join("\n");
}

export function buildMeasuredBomUserMessage(
  userPrompt: string,
  settings: ImportPromptSettings,
  fileName: string,
  rooms: { room: string; page_hint?: string }[],
): string {
  const base = buildDesignPdfUserMessage(userPrompt, settings, fileName);
  const roomList = rooms
    .map(
      (r, i) =>
        `${i + 1}. ${r.room}${r.page_hint ? ` (${r.page_hint})` : ""}`,
    )
    .join("\n");
  return [
    base,
    "",
    "## Pass B - required rooms (extract full measured BOM for EACH)",
    roomList || "(no Pass A rooms - extract all closets visible)",
    "You MUST include a closets[] entry for every room listed above.",
    "For each room: every shelf, bracket, upright, back panel, rod, LED, footboard with h/l/d when shown.",
  ].join("\n");
}

/**
 * Fixed system prompt - not editable in the UI.
 * User may only append optional notes via the user message.
 */
export function buildDesignPdfSystemPrompt(
  priceListId: ImportPriceListId = "scenika-2023-10",
  billingMode: "commercial_rooms" | "ai_bom" = "ai_bom",
): string {
  if (priceListId === "mobilstella-kreo-2026") {
    return billingMode === "commercial_rooms"
      ? buildMobilstellaCommercialSystemPrompt()
      : buildMobilstellaSystemPrompt();
  }
  return buildScenikaSystemPrompt();
}

export interface ImportPromptSettings {
  measurement_unit: MeasurementUnit;
  measurement_basis: MeasurementBasis;
  system: System;
  finish: Finish;
  project_name?: string;
  price_list_id?: ImportPriceListId;
  /** Mobilstella: commercial room billing vs full AI BOM takeoff. */
  billing_mode?: "commercial_rooms" | "ai_bom";
}

/** User message: optional notes + mandatory app settings from the form. */
export function buildDesignPdfUserMessage(
  userPrompt: string,
  settings: ImportPromptSettings,
  fileName: string,
): string {
  const priceListId = settings.price_list_id ?? "scenika-2023-10";
  const billingMode = settings.billing_mode ?? "ai_bom";
  const catalog =
    priceListId === "mobilstella-kreo-2026"
      ? billingMode === "commercial_rooms"
        ? "Mobilstella KREO commercial rooms (room names lock USD server-side)"
        : "Mobilstella KREO (full measured takeoff -> catalog draft)"
      : "SCENIKA 10/2023";

  const parts: string[] = [
    "## App settings (apply to JSON root)",
    `price_list_id: ${priceListId}`,
    `catalog: ${catalog}`,
    `billing_mode: ${billingMode}`,
    `measurement_unit: ${settings.measurement_unit}`,
    `measurement_basis: ${settings.measurement_basis}`,
    `system: ${settings.system}`,
    `finish: ${settings.finish}`,
    settings.project_name
      ? `project_name: ${settings.project_name}`
      : `project_name: derive from PDF title or "${fileName}"`,
    `Source file: ${fileName}`,
  ];

  const extra = userPrompt.trim();
  if (extra) {
    parts.push("", "## Additional instructions from estimator", extra);
  } else if (
    priceListId === "mobilstella-kreo-2026" &&
    billingMode === "commercial_rooms"
  ) {
    parts.push(
      "",
      "## Additional instructions from estimator",
      "(none - ROOM INVENTORY mode: list each closet with preferred Anne names when sheets match; one stub line per room; skip Her/His unless asked; ignore doors)",
    );
  } else if (priceListId === "mobilstella-kreo-2026") {
    parts.push(
      "",
      "## Additional instructions from estimator",
      "(none - FULL TAKEOFF: every closet on the drawing; every shelf/bracket/upright/back panel/rod/LED with measurements; use sheet titles for room names; ignore doors unless noted)",
    );
  } else {
    parts.push(
      "",
      "## Additional instructions from estimator",
      "(none - extract all closets and SCENIKA parts using default rules)",
    );
  }

  return parts.join("\n");
}

/** Phase 1: understand the drawing and ask the estimator. */
export function buildDrawingAnalyzeSystemPrompt(): string {
  return `You are a Muretti closet estimator analyzing a client drawing PDF BEFORE takeoff.

Do NOT extract a full bill of materials yet.
Do NOT invent prices.

Return ONLY valid JSON (no markdown):

{
  "project_summary": "2-4 sentences: what this drawing set is",
  "drawing_type": "closet_elevations" | "floor_plan" | "mixed" | "unknown",
  "rooms_found": [
    { "room": "label from sheet", "page_hint": "sheet / elev", "notes": "optional" }
  ],
  "units_detected": "mm" | "cm" | "in" | "mixed" | "unknown",
  "scale_notes": "how sizes are labeled",
  "finish_hints": ["melamine"],
  "questions": [
    {
      "id": "rooms_to_price",
      "prompt": "Which closets should we price?",
      "type": "multi",
      "options": ["Room A", "Room B"],
      "required": true,
      "help": "optional tip"
    }
  ],
  "warnings": ["string"],
  "confidence": "high" | "medium" | "low",
  "analysis_notes": "ambiguities the estimator must resolve"
}

Question rules:
- Ask anything unclear (rooms to include, finish, skip doors, merge elevations, specialty closets).
- Prefer type multi/single/boolean/text with options when possible.
- Always include rooms_to_price when rooms_found is non-empty.
- Merge Elevation A+B of the SAME bedroom into one rooms_found entry.
- If the PDF is floor-plan-only with no closet elevations, say so in warnings and ask what to do.`;
}

export function buildDrawingAnalyzeUserMessage(
  fileName: string,
  priceListId: ImportPriceListId,
  projectName?: string,
): string {
  return [
    "## Phase 1 - analyze drawing only",
    `Source file: ${fileName}`,
    `Selected catalog (for later matching): ${priceListId}`,
    projectName
      ? `Project hint: ${projectName}`
      : "Project: derive from PDF if labeled",
    "List every closet room you can see. Ask the estimator what to price.",
  ].join("\n");
}

export function buildPhasedTakeoffUserMessage(opts: {
  userPrompt: string;
  settings: ImportPromptSettings;
  fileName: string;
  analysisJson: string;
  answersBlock: string;
  catalogJson: string;
}): string {
  const base = buildDesignPdfUserMessage(
    opts.userPrompt,
    opts.settings,
    opts.fileName,
  );
  return [
    base,
    "",
    "## Phase 1 analysis (context)",
    opts.analysisJson,
    "",
    opts.answersBlock,
    "",
    "## Catalog JSON (match codes/roles from this only - no prices)",
    opts.catalogJson,
    "",
    "## Phase 2 task",
    "Extract measured takeoff for rooms the estimator chose.",
    "For each item: product_code or role from catalog JSON, quantity, h/l/d when shown, notes, confidence.",
    "Do not invent USD/EUR prices. Return ONLY the takeoff JSON schema from the system prompt.",
  ].join("\n");
}

