import { ARCH_SCALES, CIVIL_SCALES, METRIC_SCALES } from "@/ost/project";
import type { ConditionStyle, ScaleStyle } from "@/ost/types";

export type SheetSymbol = { name: string; x: number; y: number };

export type SheetScale = {
  style: ScaleStyle;
  label: string;
  pointsPerUnit: number;
};

export type SheetRead = {
  sheet: string;
  name: string;
  scale: SheetScale | null;
  symbols: SheetSymbol[];
};

export type AiConditionRequest = {
  id: string;
  name: string;
  style: ConditionStyle;
};

export type SheetPath = { x: number; y: number }[];

export type SheetTrace = {
  id: string;
  paths: SheetPath[];
};

const STYLE_JOB: Record<ConditionStyle, string> = {
  linear: "Follow the centerline of the drawn wall, pipe, or curb. One path per continuous run, including corners and short jogs. Do not trace dimension lines, leaders, grid bubbles, or the sheet border. Do not close a room unless the wall line itself returns to its start.",
  area: "Trace the inside face of each room, slab, or ceiling as one closed ring. Keep the ring off the wall thickness. One path per separate region. Do not include the title block or the area outside the building.",
  count: "One point at the center of each matching symbol. Skip the symbol if it is only a label.",
  attachment: "One point on the parent line or inside the parent area, at the center of the opening or fixture.",
};

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function unit(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(1, Math.max(0, n));
}

/** Match a title-block scale label to points per foot or per meter. */
export function resolveScale(style: string, label: string): SheetScale | null {
  const cleaned = label.replace(/[“”″]/g, "\"").replace(/[‘’′]/g, "'").replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  const wanted = style.toLowerCase();
  const lists: { style: ScaleStyle; rows: { label: string; pointsPerUnit: number }[] }[] = [
    { style: "architectural", rows: ARCH_SCALES },
    { style: "civil", rows: CIVIL_SCALES },
    { style: "metric", rows: METRIC_SCALES },
  ];
  const ordered = lists.filter((list) => !wanted || list.style === wanted).concat(lists);
  for (const list of ordered) {
    const hit = list.rows.find((row) => row.label.toLowerCase() === cleaned.toLowerCase());
    if (hit) return { style: list.style, label: hit.label, pointsPerUnit: hit.pointsPerUnit };
  }
  const metric = cleaned.match(/^1\s*:\s*(\d+)$/);
  if (metric) {
    const ratio = Number(metric[1]);
    if (ratio > 0) return { style: "metric", label: `1:${ratio}`, pointsPerUnit: (1000 / ratio / 25.4) * 72 };
  }
  const civil = cleaned.match(/^1\s*(?:"|in)\s*=\s*(\d+(?:\.\d+)?)\s*'?$/i);
  if (civil) {
    const feet = Number(civil[1]);
    if (feet > 0) return { style: "civil", label: `1" = ${feet}'`, pointsPerUnit: 72 / feet };
  }
  const fraction = cleaned.match(/^(\d+)\s*\/\s*(\d+)\s*(?:"|in)\s*=\s*1/i);
  if (fraction) {
    const inches = Number(fraction[1]) / Number(fraction[2]);
    if (inches > 0) return { style: "architectural", label: `${fraction[1]}/${fraction[2]}" = 1'-0"`, pointsPerUnit: inches * 72 };
  }
  const inches = cleaned.match(/^(\d+(?:\.\d+)?)\s*(?:"|in)\s*=\s*1/i);
  if (inches) {
    const paper = Number(inches[1]);
    if (paper > 0) return { style: "architectural", label: `${paper}" = 1'-0"`, pointsPerUnit: paper * 72 };
  }
  return null;
}

export function jsonObject(raw: string): Record<string, unknown> {
  const candidates: string[] = [];
  const marker = raw.lastIndexOf("\"takeoff\"");
  if (marker >= 0) {
    const around = balancedObject(raw, raw.lastIndexOf("{", marker));
    if (around) candidates.push(around);
  }
  const first = balancedObject(raw, raw.indexOf("{"));
  if (first) candidates.push(first);
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start >= 0 && end > start) candidates.push(raw.slice(start, end + 1));
  for (const candidate of candidates) {
    try {
      const data = JSON.parse(candidate) as unknown;
      if (data && typeof data === "object" && !Array.isArray(data)) return data as Record<string, unknown>;
    } catch {
      continue;
    }
  }
  throw new Error("The sheet reader did not return a result");
}

function balancedObject(raw: string, start: number): string | null {
  if (start < 0) return null;
  let depth = 0;
  for (let index = start; index < raw.length; index += 1) {
    const char = raw[index];
    if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return raw.slice(start, index + 1);
    }
  }
  return null;
}

export function parseSheetRead(raw: string): SheetRead {
  const data = jsonObject(raw);
  const scale = resolveScale(text(data.scaleStyle, 20), text(data.scaleLabel, 40));
  const symbols: SheetSymbol[] = [];
  const rows = Array.isArray(data.symbols) ? data.symbols : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const name = text(item.name, 48);
    const x = unit(item.x);
    const y = unit(item.y);
    if (!name || x == null || y == null) continue;
    const near = symbols.some((kept) => kept.name.toLowerCase() === name.toLowerCase() && Math.hypot(kept.x - x, kept.y - y) < 0.02);
    if (near) continue;
    symbols.push({ name, x, y });
    if (symbols.length >= 40) break;
  }
  return {
    sheet: text(data.sheet, 24),
    name: text(data.name, 80),
    scale,
    symbols,
  };
}

export function buildSheetPrompt(unitSystem: "imperial" | "metric", requests: AiConditionRequest[]): string {
  const lines = requests.slice(0, 12).map((item) => `- id ${item.id} | ${item.name} | ${item.style}. ${STYLE_JOB[item.style]}`);
  return [
    `The bid measures in ${unitSystem} units. Trace only the conditions listed below. Ignore every other trade on this sheet.`,
    "Coordinates are 0 to 1, with three decimal places. x grows right, y grows down, origin is the top-left of the image.",
    "Put points on the linework itself, not on nearby text. Skip anything you are not sure is that condition.",
    "Return JSON only:",
    '{"sheet":"","name":"","scaleStyle":"architectural|metric|civil|","scaleLabel":"","takeoff":[{"id":"","paths":[[{"x":0.1,"y":0.2},{"x":0.4,"y":0.2}]]}]}',
    "sheet and name come from the title block. scaleLabel is the printed scale, such as 1/4\" = 1'-0\" or 1:100. Leave those empty when they are not printed.",
    "takeoff includes one entry per listed id. paths is empty when that condition is not on this sheet. Do not add an id that is not listed.",
    "Conditions:",
    ...lines,
  ].join("\n");
}

export function parseConditionTakeoff(raw: string, allowed: AiConditionRequest[]): SheetRead & { traces: SheetTrace[] } {
  const data = jsonObject(raw);
  const base = parseSheetRead(raw);
  const known = new Map(allowed.map((item) => [item.id, item.style]));
  const traces: SheetTrace[] = [];
  let total = 0;
  const rows = Array.isArray(data.takeoff) ? data.takeoff : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const id = text(item.id, 80);
    const style = known.get(id);
    if (!style || !Array.isArray(item.paths)) continue;
    const min = style === "area" ? 3 : style === "linear" ? 2 : 1;
    const paths: SheetPath[] = [];
    for (const path of item.paths) {
      const points = pathPoints(path, min, style === "count" || style === "attachment" ? 1 : 40);
      if (!points) continue;
      paths.push(points);
      total += 1;
      if (paths.length >= 24 || total >= 80) break;
    }
    if (paths.length) traces.push({ id, paths });
    if (total >= 80) break;
  }
  return { ...base, traces };
}

function pathPoints(value: unknown, min: number, max: number): SheetPath | null {
  if (!Array.isArray(value)) return null;
  const points: SheetPath = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const point = item as Record<string, unknown>;
    const x = unit(point.x);
    const y = unit(point.y);
    if (x == null || y == null) continue;
    const last = points[points.length - 1];
    if (last && Math.hypot(last.x - x, last.y - y) < 0.004) continue;
    points.push({ x, y });
    if (points.length >= max) break;
  }
  return points.length >= min ? points : null;
}
