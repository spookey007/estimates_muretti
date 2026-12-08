import { priceGroups } from "@/ost/price-groups";
import { jsonObject } from "@/ost/sheet-read";
import rawBook from "@/ost/price-book.json";

export { priceGroups };

export const PRICE_BOOK_VERSION = 1;

export type PriceFamily = "kitchen" | "vanity";

export type PriceRates = {
  priceAdjustPercent: number;
  eurToUsd: number;
  markup: number;
  shopDrawings: number;
  fieldMeasurements: number;
  samples: number;
  materialsInHand: number;
  fabrication: number;
  distribution: number;
  installation: number;
  punchList: number;
  defaultGroup: string;
};

export type PriceItem = {
  family: PriceFamily;
  code: string;
  nominal: string;
  name: string;
  detail: string;
  heightIn: number;
  widthIn: number;
  depthIn: number;
  prices: Record<string, number>;
};

export type PriceBook = {
  source: string;
  version?: number;
  rates: PriceRates;
  items: PriceItem[];
};

export type CountedCabinet = {
  code: string;
  widthIn: number;
  heightIn?: number;
  depthIn?: number;
  qty: number;
  detail: string;
  evidence: string;
  /** Catalog column for this cabinet. Empty uses the estimate's group. */
  group?: string;
  /** Extra finish of the same cabinet. Volume is already counted on the first finish. */
  skipVolume?: boolean;
  /** Named area this cabinet was counted in. */
  area?: string;
};

export type SkippedMark = { label: string; reason: string };

export type PricedLine = {
  code: string;
  name: string;
  detail: string;
  widthIn: number;
  heightIn: number;
  depthIn: number;
  qty: number;
  euroEach: number;
  evidence: string;
  group?: string;
  area?: string;
};

export type UnmatchedCabinet = {
  code: string;
  widthIn: number;
  qty: number;
  reason: string;
  area?: string;
};

export type EstimatePrice = {
  group: string;
  copies: number;
  lines: PricedLine[];
  unmatched: UnmatchedCabinet[];
  volumeM3: number;
  euro: number;
  markedUpUsd: number;
  transportUsd: number;
  deliveredUsd: number;
  shopDrawingsUsd: number;
  fieldMeasurementsUsd: number;
  samplesUsd: number;
  materialsUsd: number;
  fabricationUsd: number;
  distributionUsd: number;
  installationUsd: number;
  punchListUsd: number;
  proposalUsd: number;
  installedUsd: number;
};

const book = rawBook as PriceBook;

export function bundledPriceBook(): PriceBook {
  return book;
}

/** Cubic meters, matching KITCHEN!V782: inches to cubic feet, then to cubic meters. */
export function cabinetVolumeM3(heightIn: number, widthIn: number, depthIn: number, qty: number): number {
  return heightIn * widthIn * depthIn * qty / 1728 * 0.0283168;
}

const CODE_ALIASES: Record<string, string> = {
  "SINK BASE": "SB",
  "SINK": "SB",
  "SINK DRAWER BASE": "SDB",
  "SINK DRAWER": "SDB",
  "DRAWER BASE": "DB",
  "BASE": "B",
  "BASE CABINET": "B",
  "CORNER BASE": "CB",
  "CORNER": "CB",
  "MICROWAVE BASE": "MWB",
  "MICROWAVE": "MWB",
  "OVEN BASE": "OB",
  "HOOD WALL": "HW",
  "HOOD": "HW",
  "CORNER WALL": "CW",
  "PANTRY": "T",
  "TALL PANTRY": "T",
  "WALL": "W",
  "WALL CABINET": "W",
  "LIGHT WALL": "LW",
  "BASE DOOR AND DRAWER": "B+D",
  "BASE DOOR DRAWER": "B+D",
};

export function normalizeCode(raw: string): string {
  const cleaned = raw.toUpperCase().replace(/[_/]+/g, " ").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";
  const alias = CODE_ALIASES[cleaned];
  if (alias) return alias;
  const tight = cleaned.replace(/\s+/g, "");
  if (tight === "B+D" || tight === "B&D" || tight === "BD") return "B+D";
  return /^[A-Z][A-Z0-9+]{0,5}$/.test(tight) ? tight : "";
}

export function matchCabinet(items: PriceItem[], count: CountedCabinet, family: PriceFamily): PriceItem | null {
  return explainMatch(items, count, family).item;
}

function explainMatch(items: PriceItem[], count: CountedCabinet, family: PriceFamily): { item: PriceItem | null; reason: string } {
  const code = normalizeCode(count.code);
  if (!code) return { item: null, reason: "That label is not a catalog code" };
  let pool = items.filter((item) => item.family === family && item.code.toUpperCase() === code);
  if (!pool.length) return { item: null, reason: `${code} is not in the ${family} catalog` };
  const width = nearest(pool, count.widthIn, (item) => item.widthIn);
  if (width.gap > 1.5) return { item: null, reason: `No ${code} is within 1.5 inches of ${count.widthIn} inches wide` };
  pool = pool.filter((item) => item.widthIn === width.at);
  const height = count.heightIn ?? 0;
  if (height > 0) {
    const found = nearest(pool, height, (item) => item.heightIn);
    if (found.gap > 1.5) return { item: null, reason: `No ${code} ${width.at} inches wide is within 1.5 inches of ${height} inches high` };
    pool = pool.filter((item) => item.heightIn === found.at);
  } else if (new Set(pool.map((item) => item.heightIn)).size > 1) {
    const heights = [...new Set(pool.map((item) => item.heightIn))].sort((a, b) => a - b);
    return { item: null, reason: `${code} ${width.at} inches wide needs a height. The catalog has ${heights.join(", ")}` };
  }
  const depth = count.depthIn ?? 0;
  if (depth > 0) {
    const found = nearest(pool, depth, (item) => item.depthIn);
    if (found.gap > 1.5) return { item: null, reason: `No ${code} at that size is within 1.5 inches of ${depth} inches deep` };
    pool = pool.filter((item) => item.depthIn === found.at);
  } else if (new Set(pool.map((item) => item.depthIn)).size > 1) {
    const depths = [...new Set(pool.map((item) => item.depthIn))].sort((a, b) => a - b);
    return { item: null, reason: `${code} ${width.at} inches wide needs a depth. The catalog has ${depths.join(", ")}` };
  }
  return { item: pickDetail(pool, count.detail), reason: "" };
}

function nearest(items: PriceItem[], wanted: number, read: (item: PriceItem) => number): { at: number; gap: number } {
  let at = read(items[0]);
  let gap = Infinity;
  for (const item of items) {
    const next = Math.abs(read(item) - wanted);
    if (next < gap) {
      gap = next;
      at = read(item);
    }
  }
  return { at, gap };
}

function pickDetail(same: PriceItem[], detail: string): PriceItem {
  const want = looseDetail(detail);
  if (!want) return same[0];
  const exact = same.find((item) => looseDetail(item.detail) === want);
  if (exact) return exact;
  let best = same[0];
  let bestLen = 0;
  for (const item of same) {
    const row = looseDetail(item.detail);
    if (row.length >= 3 && want.includes(row) && row.length > bestLen) {
      best = item;
      bestLen = row.length;
    }
  }
  return best;
}

function looseDetail(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9+]+/g, " ").replace(/\s+/g, " ").trim().replace(/\bdoors\b/g, "door").replace(/\bdrawers\b/g, "drawer");
}

/**
 * One kitchen, using the workbook's own steps.
 * Euro cost is the catalog price times quantity, then plus the 6 percent adjustment.
 * The 20 percent markup is applied in euro, then multiplied by 1.11 to reach the marked-up USD.
 * Shop drawings, field, samples, materials, fabrication, distribution, installation, and punch list are percents of that marked-up USD.
 * Shipping is split by this kitchen's share of the shipment volume.
 */
export function priceCabinets(
  items: PriceItem[],
  counts: CountedCabinet[],
  options: { group?: string; copies?: number; family?: PriceFamily; transportUsd?: number; totalVolumeM3?: number; rates?: PriceRates } = {},
): EstimatePrice {
  const rates = options.rates ?? book.rates;
  const family = options.family ?? "kitchen";
  const group = options.group || rates.defaultGroup;
  const copies = Math.max(1, options.copies ?? 1);
  const lines: PricedLine[] = [];
  const unmatched: UnmatchedCabinet[] = [];
  let euroBeforeAdjust = 0;
  let volume = 0;
  for (const count of counts) {
    const qty = Math.max(0, count.qty);
    if (qty <= 0) continue;
    const found = explainMatch(items, count, family);
    const lineGroup = count.group || group;
    const euroEach = found.item?.prices[lineGroup];
    if (!found.item || euroEach == null) {
      unmatched.push({
        code: normalizeCode(count.code) || count.code,
        widthIn: count.widthIn,
        qty,
        reason: found.item ? `Price group ${lineGroup} is not on that cabinet` : found.reason,
        area: count.area || "",
      });
      continue;
    }
    const item = found.item;
    euroBeforeAdjust += euroEach * qty;
    if (!count.skipVolume) volume += cabinetVolumeM3(item.heightIn, item.widthIn, item.depthIn, qty);
    lines.push({
      code: item.code,
      name: item.name,
      detail: item.detail,
      widthIn: item.widthIn,
      heightIn: item.heightIn,
      depthIn: item.depthIn,
      qty,
      euroEach,
      evidence: count.evidence,
      group: lineGroup,
      area: count.area || "",
    });
  }
  const euro = euroBeforeAdjust * (1 + rates.priceAdjustPercent / 100);
  const markedUpUsd = euro * (1 + rates.markup) * rates.eurToUsd;
  const shipmentVolume = options.totalVolumeM3 && options.totalVolumeM3 > 0 ? options.totalVolumeM3 : volume * copies;
  const transportUsd = shipmentVolume > 0 ? (options.transportUsd ?? 0) * (volume / shipmentVolume) : 0;
  const deliveredUsd = markedUpUsd + transportUsd;
  const shopDrawingsUsd = markedUpUsd * rates.shopDrawings;
  const fieldMeasurementsUsd = markedUpUsd * rates.fieldMeasurements;
  const samplesUsd = markedUpUsd * rates.samples;
  const materialsUsd = markedUpUsd * rates.materialsInHand;
  const fabricationUsd = markedUpUsd * rates.fabrication;
  const distributionUsd = markedUpUsd * rates.distribution;
  const installationUsd = markedUpUsd * rates.installation;
  const punchListUsd = markedUpUsd * rates.punchList;
  const proposalUsd = (markedUpUsd + transportUsd) * copies;
  const installedUsd = (markedUpUsd + transportUsd + distributionUsd + installationUsd + punchListUsd) * copies;
  return {
    group,
    copies,
    lines,
    unmatched,
    volumeM3: volume,
    euro,
    markedUpUsd,
    transportUsd,
    deliveredUsd,
    shopDrawingsUsd,
    fieldMeasurementsUsd,
    samplesUsd,
    materialsUsd,
    fabricationUsd,
    distributionUsd,
    installationUsd,
    punchListUsd,
    proposalUsd,
    installedUsd,
  };
}

export function cabinetReadingRules(): string {
  return [
    "Count only cabinet boxes that are drawn. A type named in the title is not another kitchen unless that type is drawn.",
    "A sheet can show several elevations. Keep each elevation separate. Do not add two elevations into one list.",
    "Use the printed feet-and-inch text. 2'-6\" is 30 and 3'-0\" is 36. Do not measure from the scale.",
    "widthIn is the width of one box. A dimension across several boxes is a run. Do not divide a run into equal cabinets unless the sheet prints EQ and the overall width.",
    "heightIn is the height of that box. Leave it out when the sheet does not print it. Do not substitute a typical height.",
    "Leave depthIn out unless the sheet prints a depth.",
    "Overlapping parts show the same box more than once. qty is the number of separate boxes, not the number of parts.",
    "A door and a drawer together is B+D. A sink with basket drawers is SDB. A microwave base is MWB. An oven base is OB. A lift-up door is LW. A hood cabinet is HW.",
    "A filler is not a cabinet. An appliance opening is not a cabinet unless a cabinet is drawn there.",
    "evidence is the printed dimension of that one box. A work-surface or run dimension is not evidence.",
    "Ignore yellow marks, red marks, revision clouds, title-block notes, and the general-notes column.",
    "Do not invent a mirrored copy. Do not include prices. Do not skip the page as illegible when cabinet boxes and dimension strings are drawn.",
  ].join(" ");
}

export function refineCabinetCode(code: string, detail: string): string {
  const kind = code.trim().toUpperCase();
  const note = detail.toLowerCase();
  const door = /\bdoors?\b/.test(note);
  const drawer = /\bdrawers?\b/.test(note);
  if (door && drawer && (kind === "B" || kind === "BASE" || kind === "")) return "B+D";
  if (/microwave/.test(note) && (kind === "B" || kind === "BASE" || kind === "W")) return "MWB";
  if (/\boven\b/.test(note) && (kind === "B" || kind === "BASE")) return "OB";
  if (/lift/.test(note) && kind === "W") return "LW";
  if (/u-shaped|basket/.test(note) && /sink/.test(`${kind} ${note}`) && (kind === "SB" || kind === "B" || kind === "DB" || kind === "")) return "SDB";
  return code.trim();
}

export function isRunDimension(evidence: string): boolean {
  const text = evidence.toLowerCase();
  if (/\b(each|wide|high)\b/.test(text)) return false;
  return /\b(work surface|base run|counter run|overall run)\b/.test(text);
}

export function buildEstimatePrompt(pageLabel: string, custom: string, items: PriceItem[] = book.items, parts = 1): { system: string; user: string } {
  const codes = [...new Set(items.filter((item) => item.family === "kitchen").map((item) => item.code))].sort();
  const system = [
    "You count cabinets on one elevation page. Reply with JSON only.",
    cabinetReadingRules(),
    `Codes: ${codes.join(", ")}.`,
    "SB sink base, SDB sink drawer base, B base, B+D base door and drawer, DB drawer base, CB corner, MWB microwave base, OB oven base, HW hood wall, W wall, LW lift-up wall, CW corner wall, T pantry, MOT oven or microwave tall.",
    "detail is the printed door or drawer note. Leave it empty when the sheet does not print one.",
    'Return {"name":"","items":[{"code":"W","widthIn":36,"heightIn":30,"qty":1,"detail":"2 doors","evidence":"3\'-0\\" wide"}],"skipped":[{"label":"1 1/2\\" filler","reason":"filler"}]}',
  ].join(" ");
  const note = custom.trim();
  const user = [
    `Measure only this page: ${pageLabel || "the open sheet"}.`,
    parts > 1 ? `This page is attached as ${parts} magnified overlapping parts, in order from the top left. Read the dimension text in every part.` : "",
    "Read the base boxes from left to right, then the uppers. Keep each drawn elevation separate.",
    note ? `Estimator instructions: ${note}` : "",
    note ? "Follow the estimator instructions for which drawn cabinets to include. Do not add cabinets that are not drawn on this page, and do not invent prices." : "",
  ].filter(Boolean).join("\n");
  return { system, user };
}

export function parseCabinetTakeoff(raw: string): { name: string; counts: CountedCabinet[]; skipped: SkippedMark[] } {
  let data: Record<string, unknown>;
  try {
    data = jsonObject(raw);
  } catch {
    throw new Error("The estimate did not return a cabinet count. Run it again.");
  }
  const counts: CountedCabinet[] = [];
  const skipped: SkippedMark[] = [];
  const rows = Array.isArray(data.items) ? data.items : [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const detail = text(item.detail, 80);
    const evidence = text(item.evidence, 120);
    const code = refineCabinetCode(normalizeCode(text(item.code, 40) || text(item.name, 40)), detail);
    const printed = evidence || (typeof item.widthIn === "string" ? text(item.widthIn, 120) : "");
    const widthIn = widthInches(item.widthIn) ?? widthInches(item.width) ?? (!printed || isRunDimension(printed) ? null : widthInches(printed));
    const heightIn = widthInches(item.heightIn) ?? widthInches(item.height);
    const depthIn = widthInches(item.depthIn) ?? widthInches(item.depth);
    const qty = number(item.qty);
    if (!code || widthIn == null || widthIn <= 0 || qty == null || qty <= 0) continue;
    if (!printed || isRunDimension(printed)) {
      skipped.push({ label: printed || `${code} ${widthIn}`, reason: printed ? "That dimension spans more than one cabinet." : "No printed size was given for this cabinet." });
      continue;
    }
    counts.push({
      code,
      widthIn,
      ...(heightIn ? { heightIn } : {}),
      ...(depthIn ? { depthIn } : {}),
      qty: Math.min(99, Math.round(qty)),
      detail,
      evidence: evidence || printed,
    });
    if (counts.length >= 80) break;
  }
  const notes = Array.isArray(data.skipped) ? data.skipped : [];
  for (const row of notes) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const label = text(item.label, 80);
    if (!label) continue;
    skipped.push({ label, reason: text(item.reason, 200) });
    if (skipped.length >= 40) break;
  }
  if (counts.length === 0 && skipped.length === 0 && (!Array.isArray(data.items) || rows.length > 0)) {
    throw new Error("The estimate did not return a cabinet count. Run it again.");
  }
  return { name: text(data.name, 80), counts, skipped };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function number(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : null;
}

/** Inches. A bare number is already inches. A feet-inch mark is converted. The takeoff digit rule is not used here. */
function widthInches(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) && value > 0 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim().toLowerCase().replace(/[“”″]/g, "\"").replace(/[‘’′]/g, "'");
  if (!text) return null;
  const feet = text.match(/^(\d+(?:\.\d+)?)\s*'\s*-?\s*(\d+(?:\.\d+)?)?\s*"?$/);
  if (feet) {
    const inches = Number(feet[1]) * 12 + Number(feet[2] || 0);
    return inches > 0 ? inches : null;
  }
  const inches = text.match(/^(\d+(?:\.\d+)?)\s*(?:"|in|inch|inches)?$/);
  if (!inches) return null;
  const width = Number(inches[1]);
  return width > 0 ? width : null;
}
