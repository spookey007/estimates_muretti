import type { LengthUnit, Markup, MarkupStatus, PageScale } from "@/takeoff/types";
import { isMarkupKind, MARKUP_STATUSES } from "@/takeoff/types";

export const TAKEOFF_VERSION = 1 as const;

export type TakeoffFile = {
  version: typeof TAKEOFF_VERSION;
  fileName: string;
  markups: Markup[];
  scales: Record<string, PageScale>;
  layers: string[];
};

const UNITS = new Set<LengthUnit>(["mm", "cm", "m", "in", "ft"]);

function isMarkupStatus(value: unknown): value is MarkupStatus {
  return typeof value === "string" && (MARKUP_STATUSES as readonly string[]).includes(value);
}

export function fileKey(name: string, size: number, modified?: number): string {
  return `${name}:${size}:${modified ?? 0}`;
}

export function sessionStorageKey(key: string): string {
  return `muretti-plan:${key}`;
}

export function serializeTakeoff(
  fileName: string,
  markups: Markup[],
  scales: Record<number, PageScale>,
  layers: string[],
): TakeoffFile {
  const encoded: Record<string, PageScale> = {};
  for (const [page, scale] of Object.entries(scales)) encoded[page] = scale;
  return {
    version: TAKEOFF_VERSION,
    fileName,
    markups,
    scales: encoded,
    layers,
  };
}

export function parseTakeoffFile(text: string): TakeoffFile | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object") return null;
  const record = raw as Partial<TakeoffFile>;
  if (record.version !== TAKEOFF_VERSION || !Array.isArray(record.markups)) return null;
  const markups: Markup[] = [];
  for (const item of record.markups) {
    if (!item || typeof item !== "object") return null;
    const markup = item as Markup;
    if (!isMarkupKind(markup.kind) || !Array.isArray(markup.points)) return null;
    if (typeof markup.page !== "number" || typeof markup.id !== "string") return null;
    markups.push({
      id: markup.id,
      page: markup.page,
      kind: markup.kind,
      points: markup.points
        .filter((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y))
        .map((point) => ({ x: point.x, y: point.y })),
      color: typeof markup.color === "string" ? markup.color : "#e11d48",
      strokeWidth: Number.isFinite(markup.strokeWidth) ? markup.strokeWidth : 2,
      text: typeof markup.text === "string" ? markup.text : undefined,
      label: typeof markup.label === "string" ? markup.label : markup.kind,
      layer: typeof markup.layer === "string" ? markup.layer : "Takeoff",
      depth: Number.isFinite(markup.depth) ? markup.depth : undefined,
      author: typeof markup.author === "string" ? markup.author : undefined,
      createdAt: typeof markup.createdAt === "string" ? markup.createdAt : undefined,
      comment: typeof markup.comment === "string" ? markup.comment : undefined,
      status: isMarkupStatus(markup.status) ? markup.status : undefined,
    });
  }
  const scales: Record<string, PageScale> = {};
  if (record.scales && typeof record.scales === "object") {
    for (const [page, scale] of Object.entries(record.scales)) {
      if (!scale || !UNITS.has(scale.unit) || !(scale.pointsPerUnit > 0)) continue;
      scales[page] = {
        unit: scale.unit,
        pointsPerUnit: scale.pointsPerUnit,
        source: typeof scale.source === "string" ? scale.source : "Saved scale",
      };
    }
  }
  const layers = Array.isArray(record.layers)
    ? record.layers.filter((layer): layer is string => typeof layer === "string" && layer.trim().length > 0)
    : ["Markups", "Takeoff"];
  return {
    version: TAKEOFF_VERSION,
    fileName: typeof record.fileName === "string" ? record.fileName : "plan.pdf",
    markups,
    scales,
    layers: layers.length ? layers : ["Markups", "Takeoff"],
  };
}

export function scalesFromFile(file: TakeoffFile): Record<number, PageScale> {
  const scales: Record<number, PageScale> = {};
  for (const [page, scale] of Object.entries(file.scales)) {
    const index = Number(page);
    if (Number.isFinite(index)) scales[index] = scale;
  }
  return scales;
}

export function loadStoredTakeoff(key: string): TakeoffFile | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(sessionStorageKey(key));
    if (!raw) return null;
    return parseTakeoffFile(raw);
  } catch {
    return null;
  }
}

export function storeTakeoff(key: string, file: TakeoffFile): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(sessionStorageKey(key), JSON.stringify(file));
  } catch {
    // Private mode or a full disk should not block measuring.
  }
}

export function downloadText(filename: string, contents: string, type: string): void {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function downloadBytes(filename: string, bytes: Uint8Array, type: string): void {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const blob = new Blob([copy], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
