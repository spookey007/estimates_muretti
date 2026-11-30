import { nextLineId } from "@/lib/blank-estimate";
import type {
  DrawerMaterial,
  DrawerVariant,
  EstimateLineInput,
  EstimateRequest,
  Finish,
  LineRole,
  MeasurementBasis,
  MeasurementUnit,
  RasterVariant,
  System,
} from "@/lib/types";
import type {
  DesignPdfClosetPayload,
  DesignPdfImportPayload,
  DesignPdfImportResult,
  DesignPdfLinePayload,
} from "@/lib/import/design-pdf-types";
import { normalizeMobilstellaImportLines } from "@/lib/import/mobilstella-import-normalize";

const ROLES = new Set<LineRole>([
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
]);

function parseRole(raw: string): LineRole | null {
  const r = raw.trim().toLowerCase().replace(/\s+/g, "_") as LineRole;
  return ROLES.has(r) ? r : null;
}

function num(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

function parseDepthType(v: unknown): "510" | "414" | undefined {
  if (v === "510" || v === 414 || v === "414") return String(v) as "510" | "414";
  return undefined;
}

function lineFromPayload(
  payload: DesignPdfLinePayload,
  lineId: string,
  room: string,
  defaultFinish: Finish,
): { line: EstimateLineInput | null; warning?: string } {
  const role = parseRole(payload.role);
  if (!role) {
    return {
      line: null,
      warning: `Skipped unknown role "${payload.role}" in ${room}`,
    };
  }

  const qty = Math.max(1, Math.round(num(payload.quantity) ?? 1));
  const line: EstimateLineInput = {
    line_id: lineId,
    room,
    role,
    quantity: qty,
    h: num(payload.h),
    l: num(payload.l),
    d: num(payload.d),
    notes: payload.notes?.trim() || undefined,
    mansard_cut: payload.mansard_cut === true,
    product_code: payload.product_code?.trim() || undefined,
  };

  if (payload.finish === "melamine" || payload.finish === "lacquered") {
    line.finish = payload.finish;
  }

  const side = payload.side?.trim().toLowerCase();
  if (side === "dx" || side === "sx" || side === "left" || side === "right") {
    line.side = side;
  }

  const depth = parseDepthType(payload.depth_type);
  if (depth) line.depth_type = depth;
  else if (role === "shelf" || role === "shoe_rack") line.depth_type = "510";

  if (payload.drawer_variant && ["1", "2", "3", "4"].includes(payload.drawer_variant)) {
    line.drawer_variant = payload.drawer_variant as DrawerVariant;
  }
  if (payload.drawer_material === "wood" || payload.drawer_material === "aluminium") {
    line.drawer_material = payload.drawer_material as DrawerMaterial;
  }
  if (payload.raster_variant === "hanging" || payload.raster_variant === "rested") {
    line.raster_variant = payload.raster_variant as RasterVariant;
  }

  if (payload.confidence === "low") {
    line.notes = [line.notes, "AI: low confidence - verify"].filter(Boolean).join(" | ");
  }

  if (!line.finish) line.finish = defaultFinish;

  return { line };
}

function flattenClosets(
  closets: DesignPdfClosetPayload[],
  defaultFinish: Finish,
): EstimateLineInput[] {
  const lines: EstimateLineInput[] = [];
  const warnings: string[] = [];

  for (const closet of closets) {
    const room = closet.room?.trim() || "Imported closet";
    if (!closet.lines?.length) {
      warnings.push(`Closet "${room}" has no lines`);
      continue;
    }
    for (const raw of closet.lines) {
      const line_id = nextLineId(lines);
      const { line, warning } = lineFromPayload(
        raw,
        line_id,
        room,
        defaultFinish,
      );
      if (warning) warnings.push(warning);
      if (line) lines.push(line);
    }
  }

  return lines;
}

function repairTruncatedJson(slice: string): string {
  let s = slice.trim();
  // Drop trailing commas before } or ]
  s = s.replace(/,\s*([}\]])/g, "$1");

  // If truncated mid-structure, keep through the last complete line object
  // inside closets[].lines (heuristic: last "}," or "} ]" pattern).
  const tryParse = (v: string) => {
    JSON.parse(v);
    return v;
  };
  try {
    return tryParse(s);
  } catch {
    // Cut back to last complete object ending with }
    let cut = s;
    for (let i = 0; i < 40; i++) {
      const lastObj = cut.lastIndexOf("}");
      if (lastObj < 0) break;
      cut = cut.slice(0, lastObj + 1);
      // Close open arrays/objects
      const opens = (cut.match(/\[/g) || []).length;
      const closes = (cut.match(/\]/g) || []).length;
      const openB = (cut.match(/\{/g) || []).length;
      const closeB = (cut.match(/\}/g) || []).length;
      let candidate = cut + "]".repeat(Math.max(0, opens - closes));
      candidate += "}".repeat(Math.max(0, openB - closeB));
      candidate = candidate.replace(/,\s*([}\]])/g, "$1");
      try {
        return tryParse(candidate);
      } catch {
        // trim one more object and retry
        cut = cut.slice(0, Math.max(0, lastObj));
        const prev = cut.lastIndexOf(",");
        if (prev >= 0) cut = cut.slice(0, prev);
      }
    }
  }
  return s;
}

export function extractJsonFromModelText(text: string): unknown {
  const trimmed = text.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)```$/i.exec(trimmed);
  const body = fence ? fence[1].trim() : trimmed;
  const start = body.indexOf("{");
  if (start === -1) {
    throw new Error("Model response did not contain a JSON object");
  }
  let slice = body.slice(start);
  const end = slice.lastIndexOf("}");
  if (end !== -1) slice = slice.slice(0, end + 1);

  try {
    return JSON.parse(slice) as unknown;
  } catch (first) {
    const repaired = repairTruncatedJson(body.slice(start));
    try {
      return JSON.parse(repaired) as unknown;
    } catch {
      const msg = first instanceof Error ? first.message : "Invalid JSON";
      throw new Error(`Model JSON parse failed: ${msg}`);
    }
  }
}

export function parseDesignPdfPayload(raw: unknown): DesignPdfImportPayload {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid import payload");
  }
  const o = raw as Record<string, unknown>;
  if (!o.closets || !Array.isArray(o.closets)) {
    throw new Error("JSON must include closets[] array");
  }
  if (!o.project_name || typeof o.project_name !== "string") {
    throw new Error("JSON must include project_name");
  }
  return raw as DesignPdfImportPayload;
}

export function designImportToEstimateRequest(
  payload: DesignPdfImportPayload,
  overrides?: Partial<EstimateRequest>,
): DesignPdfImportResult {
  const warnings = [...(payload.warnings ?? [])];
  const unit = (payload.measurement_unit as MeasurementUnit) || "mm";
  const basis = (payload.measurement_basis as MeasurementBasis) || "finished";
  const system = (payload.system as System) || "with_panels";
  const finish = (payload.finish as Finish) || "melamine";
  let lines = flattenClosets(payload.closets, finish);
  if (lines.length === 0) {
    throw new Error(
      "No valid estimate lines extracted from PDF. Use a closet elevation drawing (not floor-plan-only), or add notes naming the rooms to extract.",
    );
  }

  for (const line of lines) {
    if (!line.finish) line.finish = finish;
  }

  const priceListId = overrides?.price_list_id || "scenika-2023-10";
  if (priceListId === "mobilstella-kreo-2026") {
    const normalized = normalizeMobilstellaImportLines(lines);
    lines = normalized.lines;
    warnings.push(...normalized.warnings);
  }

  const request: EstimateRequest = {
    schema_version: "1.0",
    project_name: payload.project_name.trim(),
    measurement_unit: unit,
    measurement_basis: basis,
    system,
    finish,
    margin_percent:
      typeof payload.margin_percent === "number" && payload.margin_percent >= 0
        ? payload.margin_percent
        : undefined,
    lines,
    ...overrides,
    price_list_id: priceListId,
    currency_display:
      overrides?.currency_display ??
      (priceListId === "mobilstella-kreo-2026" ? "USD" : "EUR"),
  };

  const closets = payload.closets.map((c) => ({
    room: c.room?.trim() || "Imported",
    lineCount: c.lines?.length ?? 0,
  }));

  return {
    request,
    warnings,
    import_notes: payload.import_notes,
    closets,
    model: "",
  };
}
