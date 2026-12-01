import { distance, distToSegment, pointInPolygon, polygonArea, polylineLength } from "@/takeoff/geometry";
import {
  defaultUnit,
  resultDef,
  shapeFamily,
  type Bid,
  type Condition,
  type Dimension,
  type PlanPage,
  type Point,
  type QuantityScope,
  type QuantityTriple,
  type TakeoffObject,
  type UnitSystem,
  type Zone,
} from "@/ost/types";

const EPS = 1e-6;

function parseInches(text: string): number | null {
  const token = text.trim();
  if (!token) return 0;
  const mixed = token.match(/^(\d+(?:\.\d+)?)\s*[-\s]\s*(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const denominator = Number(mixed[3]);
    if (!denominator) return null;
    return Number(mixed[1]) + Number(mixed[2]) / denominator;
  }
  const fraction = token.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (fraction) {
    const denominator = Number(fraction[2]);
    if (!denominator) return null;
    return Number(fraction[1]) / denominator;
  }
  const value = Number(token);
  return Number.isFinite(value) ? value : null;
}

export function parseMeasure(input: string, system: UnitSystem): number | null {
  const text = input.trim().toLowerCase().replace(/−/g, "-").replace(/[“”″]/g, "\"").replace(/[‘’′]/g, "'");
  if (!text) return null;
  if (system === "metric") {
    const meters = text.match(/^(-?\d+(?:\.\d+)?)\s*m$/);
    if (meters) return Number(meters[1]);
    const mm = text.match(/^(-?\d+(?:\.\d+)?)\s*mm$/);
    if (mm) return Number(mm[1]) / 1000;
    return parseTypedLength(text, false);
  }
  const feetMark = text.match(/^(-?)\s*(\d+(?:\.\d+)?)\s*(?:'|ft)\s*-?\s*(.*)$/);
  if (feetMark) {
    const sign = feetMark[1] === "-" ? -1 : 1;
    const inches = parseInches(feetMark[3].replace(/("|in)$/g, "").trim());
    if (inches == null) return null;
    return sign * (Number(feetMark[2]) + inches / 12);
  }
  const inchMark = text.match(/^(-?)\s*(.+?)\s*(?:"|in)$/);
  if (inchMark) {
    const inches = parseInches(inchMark[2]);
    if (inches == null) return null;
    return (inchMark[1] === "-" ? -1 : 1) * inches / 12;
  }
  if (text.includes("/")) {
    const inches = parseInches(text);
    if (inches == null) return null;
    return inches / 12;
  }
  return parseTypedLength(text, true);
}

/** Imperial: the last two digits are inches. Metric: the whole number is millimeters. */
function parseTypedLength(text: string, imperial: boolean): number | null {
  const match = text.match(/^(-?)(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  const sign = match[1] === "-" ? -1 : 1;
  const digits = match[2];
  const fraction = match[3] ? Number(`0.${match[3]}`) : 0;
  if (!imperial) return sign * (Number(digits) + fraction) / 1000;
  const inches = digits.length <= 2 ? Number(digits) + fraction : Number(digits.slice(-2)) + fraction;
  const feet = digits.length <= 2 ? 0 : Number(digits.slice(0, -2));
  return sign * (feet + inches / 12);
}

function formatInchPart(inches: number): string {
  const whole = Math.floor(inches + 1e-9);
  const fraction = Math.round((inches - whole) * 100) / 100;
  const head = String(whole).padStart(2, "0");
  if (fraction === 0) return head;
  return `${head}${fraction.toFixed(2).replace(/0$/, "").slice(1)}`;
}

export function formatFeet(feet: number): string {
  const sign = feet < 0 ? "-" : "";
  const totalInches = Math.round(Math.abs(feet) * 12 * 100) / 100;
  let whole = Math.floor((totalInches + 1e-9) / 12);
  let inches = Math.round((totalInches - whole * 12) * 100) / 100;
  if (inches >= 12 - 1e-9) {
    whole += 1;
    inches = 0;
  }
  return `${sign}${whole}' ${formatInchPart(inches)}"`;
}

export function measureEntry(value: number, system: UnitSystem): string {
  if (system === "metric") return String(Math.round(value * 1000 * 100) / 100);
  const sign = value < 0 ? "-" : "";
  const totalInches = Math.round(Math.abs(value) * 12 * 100) / 100;
  let whole = Math.floor((totalInches + 1e-9) / 12);
  let inches = Math.round((totalInches - whole * 12) * 100) / 100;
  if (inches >= 12 - 1e-9) {
    whole += 1;
    inches = 0;
  }
  if (whole === 0) return sign + String(inches);
  return sign + whole + formatInchPart(inches);
}

export function measureCaption(value: number, system: UnitSystem): string {
  if (system === "metric") return `${trimNum(value)} m · ${trimNum(value * 1000)} mm`;
  const shown = formatFeet(Math.abs(value));
  const [feet, inches] = shown.split("'");
  return `${feet.trim()} ft · ${inches.replace("\"", "").trim()} in`;
}

export function formatMeasure(value: number, system: UnitSystem): string {
  if (system === "metric") {
    if (Math.abs(value) >= 1) return `${trimNum(value)} m`;
    return `${trimNum(value * 1000)} mm`;
  }
  return formatFeet(value);
}

function trimNum(value: number): string {
  return String(Math.round(value * 1000) / 1000);
}

export function fromBase(value: number, dimension: Dimension, unit: string, system: UnitSystem): number {
  if (dimension === "count") return value;
  if (system === "metric") {
    if (dimension === "length" && unit === "mm") return value * 1000;
    return value;
  }
  if (dimension === "length") {
    if (unit === "IN") return value * 12;
    if (unit === "YD") return value / 3;
    return value;
  }
  if (dimension === "area") {
    if (unit === "SY") return value / 9;
    return value;
  }
  if (unit === "CY") return value / 27;
  return value;
}

export function formatQty(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function slopeFactor(rise: number, run: number): number {
  if (!(rise > 0) || !(run > 0)) return 1;
  return Math.hypot(rise, run) / run;
}

export function roundUp(value: number, increment: number): number {
  if (!(increment > 0) || !(value > 0)) return value;
  return Math.ceil((value - 1e-9) / increment) * increment;
}

export function shapeArea(condition: Condition): number {
  const w = condition.shapeW;
  const h = condition.shapeH || condition.shapeW;
  switch (condition.shape) {
    case "circle":
      return Math.PI * (w / 2) ** 2;
    case "ellipse":
      return Math.PI * (w / 2) * (h / 2);
    case "triangle":
    case "diamond":
      return (w * h) / 2;
    case "hexagon":
      return ((3 * Math.sqrt(3)) / 2) * (w / 2) ** 2;
    case "octagon":
      return 2 * (1 + Math.SQRT2) * (w / 2) ** 2;
    default:
      return w * h;
  }
}

export function shapePerimeter(condition: Condition): number {
  const w = condition.shapeW;
  const h = condition.shapeH || condition.shapeW;
  switch (condition.shape) {
    case "circle":
      return Math.PI * w;
    case "ellipse":
      return Math.PI * (3 * (w + h) / 2 - Math.sqrt((3 * w + h) * (w + 3 * h) / 4));
    case "triangle":
      return w + h + Math.hypot(w, h);
    case "diamond":
      return 2 * Math.hypot(w, h);
    case "hexagon":
      return 3 * w;
    case "octagon":
      return 8 * (w / (1 + Math.SQRT2));
    default:
      return 2 * (w + h);
  }
}

function side(p: Point, a: Point, b: Point): number {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function segmentHitsInfinite(p: Point, q: Point, a: Point, b: Point): Point | null {
  const d1x = q.x - p.x;
  const d1y = q.y - p.y;
  const d2x = b.x - a.x;
  const d2y = b.y - a.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((a.x - p.x) * d2y - (a.y - p.y) * d2x) / denom;
  if (t < -EPS || t > 1 + EPS) return null;
  return { x: p.x + t * d1x, y: p.y + t * d1y };
}

function dedupe(points: Point[]): Point[] {
  const next: Point[] = [];
  for (const point of points) {
    const prev = next[next.length - 1];
    if (!prev || Math.hypot(prev.x - point.x, prev.y - point.y) > 1e-4) next.push(point);
  }
  if (next.length > 1) {
    const first = next[0];
    const last = next[next.length - 1];
    if (Math.hypot(first.x - last.x, first.y - last.y) <= 1e-4) next.pop();
  }
  return next;
}

export function splitPolygon(poly: Point[], a: Point, b: Point): [Point[], Point[]] | null {
  if (poly.length < 3) return null;
  const left: Point[] = [];
  const right: Point[] = [];
  let crosses = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const sp = side(p, a, b);
    const sq = side(q, a, b);
    if (sp >= -EPS) left.push(p);
    if (sp <= EPS) right.push(p);
    if ((sp > EPS && sq < -EPS) || (sp < -EPS && sq > EPS)) {
      const hit = segmentHitsInfinite(p, q, a, b);
      if (hit) {
        left.push(hit);
        right.push(hit);
        crosses += 1;
      }
    }
  }
  const aSide = dedupe(left);
  const bSide = dedupe(right);
  if (crosses < 2 || aSide.length < 3 || bSide.length < 3) return null;
  return [aSide, bSide];
}

export function simplifyPath(points: Point[], tolerance: number, closed: boolean): Point[] {
  const min = closed ? 3 : 2;
  if (points.length < min + 1) return points;
  const kept: Point[] = [];
  for (let index = 0; index < points.length; index += 1) {
    if (!closed && (index === 0 || index === points.length - 1)) {
      kept.push(points[index]);
      continue;
    }
    const prev = points[(index - 1 + points.length) % points.length];
    const next = points[(index + 1) % points.length];
    if (distanceToSegment(points[index], prev, next) > tolerance) kept.push(points[index]);
  }
  return kept.length >= min ? kept : points;
}

export function simplifyRing(points: Point[], tolerance: number): Point[] {
  if (points.length < 4) return points;
  const kept: Point[] = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[(i - 1 + points.length) % points.length];
    const next = points[(i + 1) % points.length];
    const point = points[i];
    if (distanceToSegment(point, prev, next) > tolerance) kept.push(point);
  }
  return kept.length >= 3 ? kept : points;
}

export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return distance(point, a);
  const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2));
  return distance(point, { x: a.x + t * dx, y: a.y + t * dy });
}

export function nearestOnPolyline(points: Point[], at: Point, closed = false): { point: Point; index: number } | null {
  let best = Infinity;
  let hit: { point: Point; index: number } | null = null;
  const count = closed ? points.length : points.length - 1;
  for (let i = 0; i < count; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((at.x - a.x) * dx + (at.y - a.y) * dy) / len2));
    const point = { x: a.x + t * dx, y: a.y + t * dy };
    const dist = distance(at, point);
    if (dist < best) {
      best = dist;
      hit = { point, index: i };
    }
  }
  return hit;
}

export function splitPolyline(points: Point[], at: Point): [Point[], Point[]] | null {
  const hit = nearestOnPolyline(points, at, false);
  if (!hit || points.length < 2) return null;
  const left = points.slice(0, hit.index + 1).concat([hit.point]);
  const right = [hit.point].concat(points.slice(hit.index + 1));
  if (left.length < 2 || right.length < 2) return null;
  return [dedupe(left), dedupe(right)];
}

function centroid(points: Point[]): Point {
  if (points.length === 0) return { x: 0, y: 0 };
  let x = 0;
  let y = 0;
  for (const point of points) {
    x += point.x;
    y += point.y;
  }
  return { x: x / points.length, y: y / points.length };
}

export function objectCentroid(object: TakeoffObject): Point {
  return centroid(object.points);
}

function ringArea(points: Point[], page: PlanPage): number {
  return polygonArea(points) / page.scale.pointsPerUnit ** 2;
}

function ringLength(points: Point[], page: PlanPage, closed: boolean): number {
  return polylineLength(points, closed) / page.scale.pointsPerUnit;
}

function curveLength(points: Point[], bulge: number, page: PlanPage): number {
  if (!(Math.abs(bulge) > 0) || points.length < 2) return ringLength(points, page, false);
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const mid = { x: mx - (dy / len) * bulge, y: my + (dx / len) * bulge };
    let prev = a;
    for (let step = 1; step <= 16; step++) {
      const t = step / 16;
      const u = 1 - t;
      const point = {
        x: u * u * a.x + 2 * u * t * mid.x + t * t * b.x,
        y: u * u * a.y + 2 * u * t * mid.y + t * t * b.y,
      };
      total += distance(prev, point);
      prev = point;
    }
  }
  return total / page.scale.pointsPerUnit;
}

export function linearBaseLength(object: TakeoffObject, condition: Condition, page: PlanPage): number {
  if (condition.manualLength && object.manualLength != null) return object.manualLength;
  const factor = slopeFactor(condition.slopeRise, condition.slopeRun);
  if (condition.curved || Math.abs(object.bulge) > 0) {
    const curved = curveLength(object.points, object.bulge || chordBulge(object.points), page);
    return roundUp(curved * factor, condition.roundTo);
  }
  let length = 0;
  for (let i = 1; i < object.points.length; i++) {
    let segment = distance(object.points[i - 1], object.points[i]) / page.scale.pointsPerUnit;
    segment *= factor;
    if (condition.dropLength > 0) segment += condition.dropLength;
    segment = roundUp(segment, condition.roundTo);
    length += segment;
  }
  return length;
}

function chordBulge(points: Point[]): number {
  if (points.length < 2) return 0;
  const chord = distance(points[0], points[points.length - 1]);
  return chord * 0.15;
}

function toGrid(point: Point, origin: Point, rotation: number, offset: Point): Point {
  const rad = (-rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return {
    x: dx * cos - dy * sin - offset.x,
    y: dx * sin + dy * cos - offset.y,
  };
}

function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const s1 = side(c, a, b);
  const s2 = side(d, a, b);
  const s3 = side(a, c, d);
  const s4 = side(b, c, d);
  return s1 * s2 < 0 && s3 * s4 < 0;
}

function pointInRect(point: Point, x0: number, y0: number, x1: number, y1: number): boolean {
  return point.x >= x0 && point.x <= x1 && point.y >= y0 && point.y <= y1;
}

function rectHitsPolygon(poly: Point[], x0: number, y0: number, x1: number, y1: number): boolean {
  const rect = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  if (rect.some((point) => pointInPolygon(point, poly))) return true;
  if (poly.some((point) => pointInRect(point, x0, y0, x1, y1))) return true;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    for (let k = 0; k < 4; k++) {
      if (segmentsCross(a, b, rect[k], rect[(k + 1) % 4])) return true;
    }
  }
  return false;
}

function intersections(poly: Point[], axis: "x" | "y", value: number): number[] {
  const other = axis === "x" ? "y" : "x";
  const hits: number[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const av = a[axis];
    const bv = b[axis];
    if (Math.abs(av - bv) < 1e-9) continue;
    const min = Math.min(av, bv);
    const max = Math.max(av, bv);
    if (value < min || value >= max) continue;
    const t = (value - av) / (bv - av);
    hits.push(a[other] + t * (b[other] - a[other]));
  }
  hits.sort((p, q) => p - q);
  return hits;
}

function pairedLength(hits: number[]): number {
  let length = 0;
  for (let i = 0; i + 1 < hits.length; i += 2) length += Math.max(0, hits[i + 1] - hits[i]);
  return length;
}

type GridStats = { length: number; visible: number; average: number; approximate: boolean };

function gridStats(object: TakeoffObject, condition: Condition, page: PlanPage, netArea: number): GridStats {
  const empty = { length: 0, visible: 0, average: 0, approximate: false };
  if (!condition.grid || !(condition.tileW > 0) || !(condition.tileH > 0)) return empty;
  const tileArea = condition.tileW * condition.tileH;
  const average = tileArea > 0 ? Math.max(0, netArea) / tileArea : 0;
  const ppu = page.scale.pointsPerUnit;
  const tileW = condition.tileW * ppu;
  const tileH = condition.tileH * ppu;
  if (!(tileW > 1) || !(tileH > 1)) return { ...empty, average };
  const origin = centroid(object.points);
  const poly = object.points.map((point) => toGrid(point, origin, object.gridRotation, object.gridOffset));
  const holes = object.backouts
    .filter((ring) => ringInside(ring, object.points))
    .map((ring) => ring.map((point) => toGrid(point, origin, object.gridRotation, object.gridOffset)));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of poly) {
    minX = Math.min(minX, point.x);
    minY = Math.min(minY, point.y);
    maxX = Math.max(maxX, point.x);
    maxY = Math.max(maxY, point.y);
  }
  const i0 = Math.floor(minX / tileW) - 1;
  const i1 = Math.ceil(maxX / tileW) + 1;
  const j0 = Math.floor(minY / tileH) - 1;
  const j1 = Math.ceil(maxY / tileH) + 1;
  const cells = (i1 - i0) * (j1 - j0);
  if (cells > 25000) {
    return { length: 0, visible: Math.ceil(average), average, approximate: true };
  }
  let visible = 0;
  for (let i = i0; i < i1; i++) {
    for (let j = j0; j < j1; j++) {
      const x0 = i * tileW + 1e-3;
      const y0 = j * tileH + 1e-3;
      const x1 = (i + 1) * tileW - 1e-3;
      const y1 = (j + 1) * tileH - 1e-3;
      if (x1 <= x0 || y1 <= y0) continue;
      if (!rectHitsPolygon(poly, x0, y0, x1, y1)) continue;
      const corners = [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ];
      const buried = holes.some((hole) => corners.every((corner) => pointInPolygon(corner, hole)));
      if (!buried) visible += 1;
    }
  }
  let gridLength = 0;
  for (let i = i0; i <= i1; i++) {
    const x = i * tileW;
    if (x <= minX || x >= maxX) continue;
    const outer = pairedLength(intersections(poly, "x", x));
    const hole = holes.reduce((sum, ring) => sum + pairedLength(intersections(ring, "x", x)), 0);
    gridLength += Math.max(0, outer - hole);
  }
  for (let j = j0; j <= j1; j++) {
    const y = j * tileH;
    if (y <= minY || y >= maxY) continue;
    const outer = pairedLength(intersections(poly, "y", y));
    const hole = holes.reduce((sum, ring) => sum + pairedLength(intersections(ring, "y", y)), 0);
    gridLength += Math.max(0, outer - hole);
  }
  return { length: gridLength / ppu, visible, average, approximate: false };
}

type Measure = {
  length: number;
  segments: number;
  grossArea: number;
  netArea: number;
  perimeter: number;
  backoutPerimeter: number;
  attachmentArea: number;
  attachmentPerimeter: number;
  gridLength: number;
  tileAverage: number;
  tileVisible: number;
  count: number;
};

function emptyMeasure(): Measure {
  return {
    length: 0,
    segments: 0,
    grossArea: 0,
    netArea: 0,
    perimeter: 0,
    backoutPerimeter: 0,
    attachmentArea: 0,
    attachmentPerimeter: 0,
    gridLength: 0,
    tileAverage: 0,
    tileVisible: 0,
    count: 0,
  };
}

function addMeasure(target: Measure, extra: Measure, scale = 1): void {
  (Object.keys(target) as (keyof Measure)[]).forEach((key) => {
    target[key] += extra[key] * scale;
  });
}

function objectMeasure(
  object: TakeoffObject,
  condition: Condition,
  page: PlanPage,
  attachments: TakeoffObject[],
  attachmentConditions: Condition[],
): Measure {
  const measure = emptyMeasure();
  if (condition.style === "linear") {
    measure.length = linearBaseLength(object, condition, page);
    measure.segments = Math.max(0, object.points.length - 1);
    measure.count = 1;
  } else if (condition.style === "area") {
    const gross = ringArea(object.points, page);
    const insideHoles = object.backouts.filter((ring) => ringInside(ring, object.points));
    const holes = insideHoles.reduce((sum, ring) => sum + ringArea(ring, page), 0);
    measure.grossArea = gross;
    measure.netArea = Math.max(0, gross - holes);
    measure.perimeter = ringLength(object.points, page, true);
    measure.backoutPerimeter = insideHoles.reduce((sum, ring) => sum + ringLength(ring, page, true), 0);
    measure.count = 1;
    const grid = gridStats(object, condition, page, measure.netArea);
    measure.gridLength = grid.length;
    measure.tileAverage = grid.average;
    measure.tileVisible = grid.visible;
  } else {
    measure.count = 1;
    measure.grossArea = shapeArea(condition);
    measure.netArea = measure.grossArea;
    measure.perimeter = shapePerimeter(condition);
    measure.length = condition.height;
  }
  attachments.forEach((attachment, index) => {
    const spec = attachmentConditions[index];
    if (!spec) return;
    measure.attachmentArea += shapeArea(spec);
    measure.attachmentPerimeter += shapePerimeter(spec);
  });
  return measure;
}

function resultBase(id: string, condition: Condition, measure: Measure): number {
  const h = condition.height;
  const t = condition.thickness;
  const length = measure.length;
  switch (id) {
    case "length":
      return length;
    case "segmentCount":
      return measure.segments;
    case "areaSingleSide":
      return h * length;
    case "areaBothSides":
      return h * length * 2;
    case "areaTopOrBottom":
      return t * length;
    case "areaTopAndBottom":
      return t * length * 2;
    case "areaSingleEnd":
      return h * t * measure.count;
    case "areaBothEnds":
      return h * t * 2 * measure.count;
    case "areaAllSides":
      return t * length * 2 + h * length * 2;
    case "volume":
      if (condition.style === "area") return measure.netArea * t;
      if (condition.style === "linear") return h * t * length;
      return shapeArea(condition) * (t || 0) * measure.count;
    case "area":
      return measure.netArea;
    case "areaIgnoreBackout":
      return measure.grossArea;
    case "areaMinusAttachments":
      return Math.max(0, measure.netArea - measure.attachmentArea);
    case "perimeter":
      return measure.perimeter + measure.backoutPerimeter;
    case "perimeterWithoutBackout":
      return measure.perimeter;
    case "perimeterPlusAttachments":
      return measure.perimeter + measure.attachmentPerimeter;
    case "gridLength":
      return measure.gridLength;
    case "tileCountAverage":
      return measure.tileAverage;
    case "tileCountVisible":
      return measure.tileVisible;
    case "areaCount":
    case "count":
      return measure.count;
    case "shapeArea":
      return shapeArea(condition) * measure.count;
    case "shapePerimeter":
      return shapePerimeter(condition) * measure.count;
    case "totalHeight":
      return h * measure.count;
    default:
      return 0;
  }
}

function displayResult(id: string, base: number, unit: string, system: UnitSystem): number {
  const def = resultDef(id);
  if (!def) return 0;
  return fromBase(base, def.dimension, unit || defaultUnit(def.dimension, system), system);
}

/** One object marked negative only subtracts. A negative zone does the same. They do not stack. */
export function quantitySign(object: { negative?: boolean }, zone: { negative?: boolean } | undefined): number {
  return object.negative || zone?.negative ? -1 : 1;
}

export function polygonsOverlap(a: Point[], b: Point[]): boolean {
  if (a.length < 3 || b.length < 3) return false;
  if (a.some((point) => pointInPolygon(point, b)) || b.some((point) => pointInPolygon(point, a))) return true;
  for (let i = 0; i < a.length; i++) {
    const a2 = a[(i + 1) % a.length];
    for (let j = 0; j < b.length; j++) {
      if (segmentsCross(a[i], a2, b[j], b[(j + 1) % b.length])) return true;
    }
  }
  return false;
}

export function zoneFor(object: TakeoffObject, zones: Zone[]): Zone | undefined {
  const point = objectCentroid(object);
  const hits = zones.filter(
    (zone) => zone.pageId === object.pageId && zone.points.length >= 3 && pointInPolygon(point, zone.points),
  );
  hits.sort((a, b) => polygonArea(a.points) - polygonArea(b.points));
  return hits[0];
}

function pageOf(bid: Bid, pageId: string): PlanPage | undefined {
  return bid.pages.find((page) => page.id === pageId);
}

export function snapAngle(origin: Point, point: Point, degrees: number): Point {
  if (!(degrees > 0)) return point;
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return point;
  const step = (degrees * Math.PI) / 180;
  const snapped = Math.round(Math.atan2(dy, dx) / step) * step;
  return { x: origin.x + Math.cos(snapped) * length, y: origin.y + Math.sin(snapped) * length };
}

export function rotatePoints(points: Point[], degrees: number, origin: Point): Point[] {
  const rad = (degrees * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return points.map((point) => {
    const dx = point.x - origin.x;
    const dy = point.y - origin.y;
    return { x: origin.x + dx * cos - dy * sin, y: origin.y + dx * sin + dy * cos };
  });
}

/** Repeating pages multiply worksheet totals. Typical areas already repeat, so they are left alone. */
export function repeatFactor(bid: Bid, page: PlanPage, scope: QuantityScope): number {
  const repeats = page.repeats > 1 ? page.repeats : 1;
  if (!scope.multiplied || repeats === 1 || bid.typicals === "areas" || scope.pageId) return 1;
  if (!scope.areaId) return repeats;
  return (page.repeatAreaIds ?? []).filter((id) => id === scope.areaId).length;
}

function typicalMultiplier(bid: Bid, areaId: string, scope: QuantityScope): number {
  const typical = bid.typicalAreas.find((item) => item.id === areaId);
  if (!typical) return 1;
  if (!scope.multiplied) return 1;
  if (scope.areaId && scope.areaId === typical.id) return 1;
  if (scope.areaId) return typical.counts[scope.areaId] ?? 0;
  return Object.values(typical.counts).reduce((sum, count) => sum + (count || 0), 0);
}

function areaMatches(areaId: string, scope: QuantityScope, bid: Bid): boolean {
  if (!scope.areaId) return true;
  if (areaId === scope.areaId) return true;
  const typical = bid.typicalAreas.find((item) => item.id === areaId);
  if (typical && scope.multiplied) return (typical.counts[scope.areaId] ?? 0) > 0 || scope.areaId === typical.id;
  return false;
}

function groupFrameAt(group: { frame: Point[] }, point: Point): boolean {
  return group.frame.length >= 3 && pointInPolygon(point, group.frame);
}

export function conditionQuantities(bid: Bid, conditionId: string, scope: QuantityScope): QuantityTriple {
  const map = quantityMap(bid, scope);
  return map.get(conditionId) ?? { q1: 0, q2: 0, q3: 0, objects: 0 };
}

export function quantityMap(bid: Bid, scope: QuantityScope): Map<string, QuantityTriple> {
  const totals = new Map<string, { measure: Measure; objects: number; deductQ1: number }>();
  const ensure = (id: string) => {
    let row = totals.get(id);
    if (!row) {
      row = { measure: emptyMeasure(), objects: 0, deductQ1: 0 };
      totals.set(id, row);
    }
    return row;
  };
  const deductDisplay = (parent: Condition, kids: TakeoffObject[], scale: number) => {
    let deduct = 0;
    for (const kid of kids) {
      const attachment = bid.conditions.find((item) => item.id === kid.conditionId);
      if (!attachment?.backoutFromParent) continue;
      const parentDim = resultDef(parent.quantity1)?.dimension;
      const kidDim = resultDef(attachment.quantity1)?.dimension;
      if (!parentDim || parentDim !== kidDim) continue;
      const kidMeasure = emptyMeasure();
      kidMeasure.count = 1;
      deduct += displayResult(
        attachment.quantity1,
        resultBase(attachment.quantity1, attachment, kidMeasure),
        parent.unit1,
        bid.unitSystem,
      );
    }
    if (deduct !== 0) ensure(parent.id).deductQ1 += deduct * scale;
  };

  const viewObjects = bid.objects.filter((object) => object.viewId === scope.viewId);
  const grouped = new Set<string>();
  if (bid.typicals === "groups" && scope.multiplied) {
    for (const group of bid.typicalGroups) {
      const inside = viewObjects.filter(
        (object) => object.pageId === group.pageId && groupFrameAt(group, objectCentroid(object)),
      );
      inside.forEach((object) => grouped.add(object.id));
      const markers = group.markers.filter((marker) => {
        if (scope.pageId && marker.pageId !== scope.pageId) return false;
        if (scope.areaId && marker.areaId !== scope.areaId) return false;
        return true;
      });
      const copies = markers.reduce((sum, marker) => sum + (marker.count > 0 ? marker.count : 1), 0);
      if (copies === 0) continue;
      for (const object of inside) {
        const condition = bid.conditions.find((item) => item.id === object.conditionId);
        const page = pageOf(bid, object.pageId);
        if (!condition || !page) continue;
        const kids = viewObjects.filter((item) => item.parentObjectId === object.id);
        const kidConditions = kids.map((kid) => bid.conditions.find((item) => item.id === kid.conditionId)!).filter(Boolean);
        const measure = objectMeasure(object, condition, page, kids, kidConditions);
        const zone = zoneFor(object, bid.zones);
        const scale = quantitySign(object, zone) * copies * repeatFactor(bid, page, scope);
        addMeasure(ensure(condition.id).measure, measure, scale);
        ensure(condition.id).objects += Math.abs(scale);
        deductDisplay(condition, kids, scale);
      }
    }
  }

  for (const object of viewObjects) {
    if (grouped.has(object.id)) continue;
    if (scope.pageId && object.pageId !== scope.pageId) continue;
    if (!areaMatches(object.areaId, scope, bid)) continue;
    const condition = bid.conditions.find((item) => item.id === object.conditionId);
    const page = pageOf(bid, object.pageId);
    if (!condition || !page || !(page.scale.pointsPerUnit > 0)) continue;
    const kids = viewObjects.filter((item) => item.parentObjectId === object.id);
    const kidConditions = kids.map((kid) => bid.conditions.find((item) => item.id === kid.conditionId)!).filter(Boolean);
    const measure = objectMeasure(object, condition, page, kids, kidConditions);
    let scale = typicalMultiplier(bid, object.areaId, scope);
    scale *= repeatFactor(bid, page, scope);
    if (scale === 0) continue;
    const zone = zoneFor(object, bid.zones);
    scale *= quantitySign(object, zone);
    addMeasure(ensure(condition.id).measure, measure, scale);
    ensure(condition.id).objects += Math.abs(scale);
    deductDisplay(condition, kids, scale);
  }

  const output = new Map<string, QuantityTriple>();
  for (const condition of bid.conditions) {
    const row = totals.get(condition.id);
    const measure = row?.measure ?? emptyMeasure();
    let q1 = displayResult(condition.quantity1, resultBase(condition.quantity1, condition, measure), condition.unit1, bid.unitSystem);
    const q2 = displayResult(condition.quantity2, resultBase(condition.quantity2, condition, measure), condition.unit2, bid.unitSystem);
    const q3 = displayResult(condition.quantity3, resultBase(condition.quantity3, condition, measure), condition.unit3, bid.unitSystem);
    q1 -= row?.deductQ1 ?? 0;
    if (condition.manualQty1 != null && !scope.pageId && (scope.multiplied || !row)) q1 = condition.manualQty1;
    output.set(condition.id, { q1, q2, q3, objects: row?.objects ?? 0 });
  }
  return output;
}

export type EstimateRow = {
  condition: Condition;
  qty: QuantityTriple;
  unitPrice: number;
  total: number;
};

export function estimateRows(bid: Bid, viewId: string, areaId?: string): EstimateRow[] {
  const map = quantityMap(bid, { viewId, areaId, multiplied: true });
  return bid.conditions.map((condition) => {
    const qty = map.get(condition.id) ?? { q1: 0, q2: 0, q3: 0, objects: 0 };
    const unitPrice = condition.priceMaterial + condition.priceLabor + condition.priceSub;
    return { condition, qty, unitPrice, total: qty.q1 * unitPrice };
  });
}

export function money(value: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: currency || "USD" }).format(value);
  } catch {
    return `$${value.toFixed(2)}`;
  }
}

export function jobTotal(rows: EstimateRow[], markupPercent: number): number {
  const net = rows.reduce((sum, row) => sum + row.total, 0);
  return net * (1 + (markupPercent || 0) / 100);
}

export function attachmentParentStyle(condition: Condition): "linear" | "area" {
  return shapeFamily(condition.shape);
}

export function snapAttachmentPoint(
  point: Point,
  parent: TakeoffObject,
  parentCondition: Condition,
  attachment: Condition,
  page: PlanPage,
): Point {
  if (parentCondition.style === "linear") {
    const hit = nearestOnPolyline(parent.points, point, false);
    return hit?.point ?? point;
  }
  if (!attachment.snapToGrid || !parentCondition.grid || !(parentCondition.tileW > 0)) return point;
  const origin = centroid(parent.points);
  const local = toGrid(point, origin, parent.gridRotation, parent.gridOffset);
  const tileW = parentCondition.tileW * page.scale.pointsPerUnit;
  const tileH = parentCondition.tileH * page.scale.pointsPerUnit;
  const cx = Math.floor(local.x / tileW) * tileW + tileW / 2;
  const cy = Math.floor(local.y / tileH) * tileH + tileH / 2;
  return fromGrid({ x: cx, y: cy }, origin, parent.gridRotation, parent.gridOffset);
}

function fromGrid(point: Point, origin: Point, rotation: number, offset: Point): Point {
  const rad = (rotation * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const x = point.x + offset.x;
  const y = point.y + offset.y;
  return {
    x: origin.x + x * cos - y * sin,
    y: origin.y + x * sin + y * cos,
  };
}

export function containsTakeoff(object: TakeoffObject, condition: Condition, point: Point, tolerance: number): boolean {
  if (condition.style === "area") return object.points.length >= 3 && pointInPolygon(point, object.points);
  if (condition.style === "linear") return distanceToSegmentLine(object.points, point) <= tolerance;
  const at = object.points[0];
  return !!at && distance(at, point) <= tolerance;
}

function distanceToSegmentLine(points: Point[], point: Point): number {
  const hit = nearestOnPolyline(points, point, false);
  return hit ? distance(hit.point, point) : Infinity;
}

export function areasInOrder(bid: Bid): { area: { id: string; name: string; parentId: string | null }; depth: number }[] {
  const rows: { area: { id: string; name: string; parentId: string | null }; depth: number }[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const area of bid.areas.filter((item) => item.parentId === parentId)) {
      rows.push({ area, depth });
      if (depth < 2) walk(area.id, depth + 1);
    }
  };
  walk(null, 0);
  return rows;
}

export function csvEscape(value: string | number): string {
  const text = String(value ?? "");
  if (/[",\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export type SheetHitKind = "vertex" | "comment" | "marker" | "count" | "linear" | "edge" | "area" | "annotation" | "zone";

export type SheetHit = {
  kind: SheetHitKind;
  id: string;
  groupId?: string;
  distance: number;
  area: number;
  order: number;
  vertexRing: number;
  vertexIndex: number;
};

const HIT_ORDER: SheetHitKind[] = ["vertex", "comment", "marker", "count", "linear", "edge", "area", "annotation", "zone"];

/** Pick the object a click means. Symbols and lines beat area fills. The innermost area wins an overlap. */
export function chooseHit(hits: SheetHit[]): SheetHit | null {
  const bestKind = HIT_ORDER.find((kind) => hits.some((hit) => hit.kind === kind));
  if (!bestKind) return null;
  const pool = hits.filter((hit) => hit.kind === bestKind);
  pool.sort((a, b) => {
    const primary = a.kind === "area" || a.kind === "zone" ? a.area - b.area : a.distance - b.distance;
    if (Math.abs(primary) > 0.01) return primary;
    return b.order - a.order;
  });
  return pool[0] ?? null;
}

export function clampPoint(point: Point, width: number, height: number): Point {
  return {
    x: Math.min(width, Math.max(0, point.x)),
    y: Math.min(height, Math.max(0, point.y)),
  };
}

/** Keep every point of a move on the sheet. Returns the largest delta that still fits. */
export function clampDelta(rings: Point[][], dx: number, dy: number, width: number, height: number): Point {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const ring of rings) {
    for (const point of ring) {
      minX = Math.min(minX, point.x);
      minY = Math.min(minY, point.y);
      maxX = Math.max(maxX, point.x);
      maxY = Math.max(maxY, point.y);
    }
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0 };
  return {
    x: Math.min(width - maxX, Math.max(-minX, dx)),
    y: Math.min(height - maxY, Math.max(-minY, dy)),
  };
}

export function cleanPoints(points: Point[], minGap: number, dropClosing = true): Point[] {
  const kept: Point[] = [];
  for (const point of points) {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue;
    const last = kept[kept.length - 1];
    if (last && distance(last, point) < minGap) continue;
    kept.push(point);
  }
  if (dropClosing && kept.length > 2 && distance(kept[0], kept[kept.length - 1]) < minGap) kept.pop();
  return kept;
}

export function pointInRing(point: Point, ring: Point[], slack = 1): boolean {
  if (ring.length < 3) return false;
  if (pointInPolygon(point, ring)) return true;
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) best = Math.min(best, distToSegment(point, ring[i], ring[(i + 1) % ring.length]));
  return best <= slack;
}

export function ringInside(inner: Point[], outer: Point[]): boolean {
  return inner.length >= 3 && outer.length >= 3 && inner.every((point) => pointInRing(point, outer));
}
