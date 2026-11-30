import { createBlankRequest, createEmptyLine, nextLineId } from "@/lib/blank-estimate";
import type { EstimateLineInput, EstimateRequest, LineRole } from "@/lib/types";
import { measureMarkup } from "@/takeoff/geometry";
import { formatMeasure } from "@/takeoff/format";
import type { LengthUnit, Markup, PageScale } from "@/takeoff/types";

export type LengthRole = "shelf" | "clothes_tube" | "footboard";

const MM_PER: Record<LengthUnit, number> = {
  mm: 1,
  cm: 10,
  m: 1000,
  in: 25.4,
  ft: 304.8,
};

const M2_PER: Record<LengthUnit, number> = {
  mm: 1e-6,
  cm: 1e-4,
  m: 1,
  in: 0.00064516,
  ft: 0.09290304,
};

export type TakeoffImportResult = {
  request: EstimateRequest;
  imported: number;
  skippedCounts: number;
  unscaled: number;
};

export function takeoffToEstimate(input: {
  projectName: string;
  priceListId: string;
  markups: Markup[];
  scales: Record<number, PageScale>;
  lengthRole: LengthRole;
}): TakeoffImportResult {
  const lines: EstimateLineInput[] = [];
  let skippedCounts = 0;
  let unscaled = 0;
  let imported = 0;

  for (const markup of input.markups) {
    if (markup.kind === "count") {
      skippedCounts += 1;
      continue;
    }
    if (markup.kind !== "length" && markup.kind !== "perimeter" && markup.kind !== "area") {
      continue;
    }
    const scale = input.scales[markup.page];
    const results = measureMarkup(markup, scale);
    if (results.length === 0) {
      unscaled += 1;
      continue;
    }
    const room = roomName(markup.layer);
    const caption = results
      .map((result) => formatMeasure(result.kind, result.value, result.unit))
      .join(" · ");
    const note = `${markup.label} · p.${markup.page} · ${caption}`;

    if (markup.kind === "area") {
      const area = results.find((result) => result.kind === "area");
      if (!area || area.unit === "ea") continue;
      const squareMeters = area.value * M2_PER[area.unit];
      if (!(squareMeters > 0)) continue;
      const widthMm = Math.max(1, Math.round(squareMeters * 1000));
      lines.push(
        createEmptyLine(nextLineId(lines), "custom_panel_sqm", {
          h: 1000,
          l: widthMm,
          room,
          notes: `${note}. Area entered as 1000 mm × ${widthMm} mm so the sheet prices ${squareMeters.toFixed(3)} m².`,
        }),
      );
      imported += 1;
      continue;
    }

    const length = results.find(
      (result) => result.kind === "length" || result.kind === "perimeter",
    );
    if (!length || length.unit === "ea") continue;
    const lengthMm = Math.round(length.value * MM_PER[length.unit]);
    if (!(lengthMm > 0)) continue;
    const role: LineRole = input.lengthRole;
    lines.push(
      createEmptyLine(nextLineId(lines), role, {
        l: lengthMm,
        quantity: 1,
        room,
        depth_type: role === "shelf" ? "510" : undefined,
        notes: note,
      }),
    );
    imported += 1;
  }

  return {
    request: createBlankRequest({
      project_name: input.projectName,
      price_list_id: input.priceListId,
      lines,
    }),
    imported,
    skippedCounts,
    unscaled,
  };
}

function roomName(layer: string): string | undefined {
  if (!layer.trim() || layer === "Markups" || layer === "Takeoff") return undefined;
  return layer.trim();
}
