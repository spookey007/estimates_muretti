import {
  isReviewStamp,
  type LengthUnit,
  type Markup,
  type MarkupKind,
  type PageScale,
  type Point,
} from "@/takeoff/types";

export type ScalePreset = {
  id: string;
  label: string;
  unit: LengthUnit;
  pointsPerUnit: number;
};

/** Architectural and metric presets. 1 PDF point = 1/72 inch on the sheet. */
export const SCALE_PRESETS: ScalePreset[] = [
  { id: "imp-1-8", label: '1/8" = 1\'-0"', unit: "ft", pointsPerUnit: (1 / 8) * 72 },
  { id: "imp-3-16", label: '3/16" = 1\'-0"', unit: "ft", pointsPerUnit: (3 / 16) * 72 },
  { id: "imp-1-4", label: '1/4" = 1\'-0"', unit: "ft", pointsPerUnit: (1 / 4) * 72 },
  { id: "imp-3-8", label: '3/8" = 1\'-0"', unit: "ft", pointsPerUnit: (3 / 8) * 72 },
  { id: "imp-1-2", label: '1/2" = 1\'-0"', unit: "ft", pointsPerUnit: (1 / 2) * 72 },
  { id: "imp-1", label: '1" = 1\'-0"', unit: "ft", pointsPerUnit: 72 },
  { id: "m-1-20", label: "1:20", unit: "m", pointsPerUnit: metricPointsPerMeter(20) },
  { id: "m-1-50", label: "1:50", unit: "m", pointsPerUnit: metricPointsPerMeter(50) },
  { id: "m-1-100", label: "1:100", unit: "m", pointsPerUnit: metricPointsPerMeter(100) },
  { id: "m-1-200", label: "1:200", unit: "m", pointsPerUnit: metricPointsPerMeter(200) },
];

export function metricPointsPerMeter(ratio: number): number {
  return (1000 / ratio / 25.4) * 72;
}

export function presetScale(id: string): PageScale | undefined {
  const preset = SCALE_PRESETS.find((item) => item.id === id);
  if (!preset) return undefined;
  return {
    unit: preset.unit,
    pointsPerUnit: preset.pointsPerUnit,
    source: preset.label,
  };
}

export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function polylineLength(points: Point[], closed = false): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distance(points[i - 1], points[i]);
  if (closed && points.length > 2) {
    total += distance(points[points.length - 1], points[0]);
  }
  return total;
}

export function polygonArea(points: Point[]): number {
  if (points.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const next = points[(i + 1) % points.length];
    sum += points[i].x * next.y - next.x * points[i].y;
  }
  return Math.abs(sum) / 2;
}

export function rectFromPoints(a: Point, b: Point): {
  x: number;
  y: number;
  w: number;
  h: number;
} {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
}

export function rectPoints(points: Point[]): Point[] {
  if (points.length < 2) return points;
  const { x, y, w, h } = rectFromPoints(points[0], points[1]);
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

export function distToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(point, a);
  const t = Math.max(
    0,
    Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2),
  );
  return distance(point, { x: a.x + t * dx, y: a.y + t * dy });
}

export function pointInPolygon(point: Point, polygon: Point[]): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const yi = polygon[i].y;
    const yj = polygon[j].y;
    const xi = polygon[i].x;
    const xj = polygon[j].x;
    const intersect =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi + 0.0000001) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

/** Scalloped revision-cloud outline, in page coordinates. */
export function cloudPolyline(a: Point, b: Point, radius = 14): Point[] {
  const { x, y, w, h } = rectFromPoints(a, b);
  if (w < 4 || h < 4) return [];
  const edges: [Point, Point][] = [
    [
      { x, y },
      { x: x + w, y },
    ],
    [
      { x: x + w, y },
      { x: x + w, y: y + h },
    ],
    [
      { x: x + w, y: y + h },
      { x, y: y + h },
    ],
    [
      { x, y: y + h },
      { x, y },
    ],
  ];
  const pts: Point[] = [];
  for (const [start, end] of edges) {
    const len = distance(start, end);
    const steps = Math.max(1, Math.round(len / (radius * 1.85)));
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const nx = dy / len;
    const ny = -dx / len;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const ax = start.x + dx * t0;
      const ay = start.y + dy * t0;
      const bx = start.x + dx * t1;
      const by = start.y + dy * t1;
      const mx = (ax + bx) / 2 + nx * radius * 0.9;
      const my = (ay + by) / 2 + ny * radius * 0.9;
      if (pts.length === 0) pts.push({ x: ax, y: ay });
      pts.push({ x: mx, y: my }, { x: bx, y: by });
    }
  }
  return pts;
}

export function arrowHead(from: Point, to: Point, size = 14): [Point, Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const wing = Math.PI / 7;
  const back = angle + Math.PI;
  return [
    to,
    {
      x: to.x + Math.cos(back - wing) * size,
      y: to.y + Math.sin(back - wing) * size,
    },
    {
      x: to.x + Math.cos(back + wing) * size,
      y: to.y + Math.sin(back + wing) * size,
    },
  ];
}

export function midpoint(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];
  const mid = polylineLength(points) / 2;
  let walked = 0;
  for (let i = 1; i < points.length; i++) {
    const step = distance(points[i - 1], points[i]);
    if (walked + step >= mid) {
      const t = step === 0 ? 0 : (mid - walked) / step;
      return {
        x: points[i - 1].x + (points[i].x - points[i - 1].x) * t,
        y: points[i - 1].y + (points[i].y - points[i - 1].y) * t,
      };
    }
    walked += step;
  }
  return points[points.length - 1];
}

export function translatePoints(points: Point[], dx: number, dy: number): Point[] {
  return points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
}

const BOX_KINDS = new Set<MarkupKind>(["rect", "ellipse", "cloud", "highlight", "signature"]);

/** Click target for a text, date, name, or review stamp. The point is the text baseline. */
export function labelBox(markup: Markup): { x: number; y: number; w: number; h: number } | null {
  const origin = markup.points[0];
  if (!origin) return null;
  const label = markup.text || markup.label || " ";
  const stamp = markup.kind === "text" && isReviewStamp(markup.text);
  const width = Math.max(stamp ? 84 : 36, label.length * 7.2 + (stamp ? 20 : 8));
  const authorLine = markup.kind === "date" && markup.author ? 14 : 0;
  return {
    x: origin.x - 4,
    y: origin.y - 14,
    w: width,
    h: (stamp ? 24 : 18) + authorLine,
  };
}

export function hitTestMarkup(
  markup: Markup,
  point: Point,
  tolerance: number,
): number | "body" | null {
  if (markup.kind !== "ink") {
    const vertex = markup.points.findIndex(
      (vertexPoint) => distance(vertexPoint, point) <= tolerance,
    );
    if (vertex >= 0) return vertex;
  }

  if (BOX_KINDS.has(markup.kind) && markup.points.length >= 2) {
    const box = rectFromPoints(markup.points[0], markup.points[1]);
    const inside =
      point.x >= box.x - tolerance &&
      point.x <= box.x + box.w + tolerance &&
      point.y >= box.y - tolerance &&
      point.y <= box.y + box.h + tolerance;
    return inside ? "body" : null;
  }

  if (markup.kind === "text" || markup.kind === "date" || markup.kind === "name") {
    const box = labelBox(markup);
    if (!box) return null;
    const inside =
      point.x >= box.x - tolerance &&
      point.x <= box.x + box.w + tolerance &&
      point.y >= box.y - tolerance &&
      point.y <= box.y + box.h + tolerance;
    return inside ? "body" : null;
  }

  if (markup.kind === "count" || markup.kind === "callout") {
    const near = markup.points.some(
      (vertex) => distance(vertex, point) <= tolerance * (markup.kind === "count" ? 1.2 : 1.8),
    );
    return near ? "body" : null;
  }

  for (let i = 1; i < markup.points.length; i++) {
    if (distToSegment(point, markup.points[i - 1], markup.points[i]) <= tolerance) {
      return "body";
    }
  }
  if (
    (markup.kind === "area" || markup.kind === "perimeter") &&
    markup.points.length >= 3
  ) {
    const closed = distToSegment(
      point,
      markup.points[markup.points.length - 1],
      markup.points[0],
    );
    if (closed <= tolerance || pointInPolygon(point, markup.points)) return "body";
  }
  return null;
}

export function topHit(
  markups: Markup[],
  page: number,
  point: Point,
  tolerance: number,
): { markup: Markup; hit: number | "body" } | null {
  const onPage = markups.filter((markup) => markup.page === page);
  for (let i = onPage.length - 1; i >= 0; i--) {
    const hit = hitTestMarkup(onPage[i], point, tolerance);
    if (hit !== null) return { markup: onPage[i], hit };
  }
  return null;
}

export type MeasureResult = {
  kind: "length" | "area" | "perimeter" | "count" | "volume";
  value: number;
  unit: LengthUnit | "ea";
};

export function measureMarkup(
  markup: Markup,
  scale: PageScale | undefined,
): MeasureResult[] {
  if (markup.kind === "count") {
    return [{ kind: "count", value: markup.points.length, unit: "ea" }];
  }
  if (!scale || scale.pointsPerUnit <= 0) return [];
  if (markup.kind === "length" && markup.points.length >= 2) {
    return [
      {
        kind: "length",
        value: polylineLength(markup.points) / scale.pointsPerUnit,
        unit: scale.unit,
      },
    ];
  }
  if (markup.kind === "perimeter" && markup.points.length >= 2) {
    return [
      {
        kind: "perimeter",
        value:
          polylineLength(markup.points, markup.points.length >= 3) / scale.pointsPerUnit,
        unit: scale.unit,
      },
    ];
  }
  if (markup.kind === "area" && markup.points.length >= 3) {
    const area = polygonArea(markup.points) / (scale.pointsPerUnit * scale.pointsPerUnit);
    const results: MeasureResult[] = [{ kind: "area", value: area, unit: scale.unit }];
    if (markup.depth && markup.depth > 0) {
      results.push({
        kind: "volume",
        value: area * markup.depth,
        unit: scale.unit,
      });
    }
    return results;
  }
  return [];
}

export function pointsToAttribute(points: Point[]): string {
  return points.map((point) => `${point.x},${point.y}`).join(" ");
}

export function minPointsFor(kind: MarkupKind): number {
  switch (kind) {
    case "area":
      return 3;
    case "text":
    case "count":
      return 1;
    default:
      return 2;
  }
}

const POLY_KINDS = new Set<MarkupKind>(["area", "perimeter", "count"]);

export function isPolyKind(kind: MarkupKind): boolean {
  return POLY_KINDS.has(kind);
}

export function readSignature(text: string | undefined): Point[][] {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text) as { strokes?: Point[][] };
    if (!Array.isArray(parsed.strokes)) return [];
    return parsed.strokes.filter(
      (stroke) =>
        Array.isArray(stroke) &&
        stroke.length > 1 &&
        stroke.every((point) => Number.isFinite(point?.x) && Number.isFinite(point?.y)),
    );
  } catch {
    return [];
  }
}

export function signatureStrokesInBox(strokes: Point[][], a: Point, b: Point): Point[][] {
  const box = rectFromPoints(a, b);
  return strokes.map((stroke) =>
    stroke.map((point) => ({
      x: box.x + point.x * box.w,
      y: box.y + point.y * box.h,
    })),
  );
}

export function calibrationScale(
  a: Point,
  b: Point,
  realDistance: number,
  unit: LengthUnit,
): PageScale | null {
  if (!(realDistance > 0)) return null;
  const pixels = distance(a, b);
  if (!(pixels > 0.5)) return null;
  return {
    unit,
    pointsPerUnit: pixels / realDistance,
    source: `Calibrated ${realDistance} ${unit}`,
  };
}
