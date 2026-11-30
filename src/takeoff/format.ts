import { measureMarkup } from "@/takeoff/geometry";
import type { LengthUnit, Markup, PageScale } from "@/takeoff/types";

export function formatLength(value: number, unit: LengthUnit): string {
  if (!Number.isFinite(value)) return "—";
  if (unit === "ft") {
    const sign = value < 0 ? "-" : "";
    const abs = Math.abs(value);
    let feet = Math.floor(abs + 1e-8);
    let inches = Math.round((abs - feet) * 12);
    if (inches === 12) {
      feet += 1;
      inches = 0;
    }
    return `${sign}${feet}'-${inches}"`;
  }
  if (unit === "m") return `${trimNumber(value, 3)} m`;
  if (unit === "cm") return `${trimNumber(value, 1)} cm`;
  if (unit === "mm") return `${Math.round(value)} mm`;
  return `${trimNumber(value, 2)} in`;
}

export function formatArea(value: number, unit: LengthUnit): string {
  const suffix = unit === "ft" ? "ft²" : unit === "m" ? "m²" : `${unit}²`;
  const digits = unit === "mm" ? 0 : unit === "m" || unit === "ft" ? 2 : 1;
  return `${trimNumber(value, digits)} ${suffix}`;
}

export function formatVolume(value: number, unit: LengthUnit): string {
  const suffix = unit === "ft" ? "ft³" : unit === "m" ? "m³" : `${unit}³`;
  const digits = unit === "mm" ? 0 : 2;
  return `${trimNumber(value, digits)} ${suffix}`;
}

export function formatMeasure(
  kind: "length" | "area" | "perimeter" | "count" | "volume",
  value: number,
  unit: LengthUnit | "ea",
): string {
  if (kind === "count" || unit === "ea") return `${Math.round(value)}`;
  if (kind === "area") return formatArea(value, unit);
  if (kind === "volume") return formatVolume(value, unit);
  return formatLength(value, unit);
}

export function captionFor(markup: Markup, scale: PageScale | undefined): string | null {
  const results = measureMarkup(markup, scale);
  if (results.length === 0) return null;
  return results
    .map((result) => formatMeasure(result.kind, result.value, result.unit))
    .join(" · ");
}

export type TotalRow = {
  label: string;
  kind: "length" | "area" | "perimeter" | "count" | "volume";
  unit: LengthUnit | "ea";
  total: number;
  items: number;
};

export function totalRows(
  markups: Markup[],
  scales: Record<number, PageScale>,
): TotalRow[] {
  const groups = new Map<string, TotalRow>();
  for (const markup of markups) {
    for (const result of measureMarkup(markup, scales[markup.page])) {
      const key = `${markup.label}|${result.kind}|${result.unit}`;
      const existing = groups.get(key);
      if (existing) {
        existing.total += result.value;
        existing.items += 1;
      } else {
        groups.set(key, {
          label: markup.label,
          kind: result.kind,
          unit: result.unit,
          total: result.value,
          items: 1,
        });
      }
    }
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
}

export function trimNumber(value: number, digits: number): string {
  const fixed = value.toFixed(digits);
  return fixed.replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1");
}

export function csvEscape(value: string | number): string {
  const text = String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function takeoffCsv(
  markups: Markup[],
  scales: Record<number, PageScale>,
): string {
  const header = [
    "page",
    "layer",
    "label",
    "type",
    "value",
    "unit",
    "formatted",
    "depth",
  ];
  const lines = [header.join(",")];
  for (const markup of markups) {
    const results = measureMarkup(markup, scales[markup.page]);
    if (results.length === 0 && markup.kind !== "text" && markup.kind !== "callout") {
      lines.push(
        [
          markup.page,
          csvEscape(markup.layer),
          csvEscape(markup.label),
          markup.kind,
          "",
          "",
          csvEscape(markup.text ?? ""),
          markup.depth ?? "",
        ].join(","),
      );
      continue;
    }
    if (results.length === 0) {
      lines.push(
        [
          markup.page,
          csvEscape(markup.layer),
          csvEscape(markup.label),
          markup.kind,
          "",
          "",
          csvEscape(markup.text ?? ""),
          "",
        ].join(","),
      );
      continue;
    }
    for (const result of results) {
      lines.push(
        [
          markup.page,
          csvEscape(markup.layer),
          csvEscape(markup.label),
          result.kind,
          trimNumber(result.value, 4),
          result.unit,
          csvEscape(formatMeasure(result.kind, result.value, result.unit)),
          result.kind === "area" ? (markup.depth ?? "") : "",
        ].join(","),
      );
    }
  }
  const totals = totalRows(markups, scales);
  if (totals.length) {
    lines.push("");
    lines.push("label,type,total,unit,formatted,items");
    for (const row of totals) {
      lines.push(
        [
          csvEscape(row.label),
          row.kind,
          trimNumber(row.total, 4),
          row.unit,
          csvEscape(formatMeasure(row.kind, row.total, row.unit)),
          row.items,
        ].join(","),
      );
    }
  }
  return lines.join("\n");
}
