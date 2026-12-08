import { jsonObject } from "@/ost/sheet-read";
import { priceGroups } from "@/ost/price-groups";
import { cabinetReadingRules, isRunDimension, priceCabinets, refineCabinetCode, type CountedCabinet, type EstimatePrice, type PriceFamily, type SkippedMark } from "@/ost/price-book";

export type PageStudy = {
  pageKind: string;
  summary: string;
  areas: { name: string; where: string; notes: string }[];
  cabinets: { code: string; widthIn?: number; heightIn?: number; depthIn?: number; qty?: number; detail: string; evidence: string; where: string }[];
  openings: { label: string; where: string }[];
  skipped: SkippedMark[];
  questions: string[];
};

export type ScopeItem = CountedCabinet & { groups: string[]; include: string[] };

export type EstimateScope = {
  id: string;
  name: string;
  kind: "area" | "item";
  instruction: string;
  groups: string[];
  include: string[];
  box: { x: number; y: number; w: number; h: number; points?: { x: number; y: number }[] } | null;
  focus: string;
  status: "empty" | "ready" | "failed";
  error: string;
  items: ScopeItem[];
  skipped: SkippedMark[];
};

export type GuidedPayload = {
  copies: number;
  family: PriceFamily;
  transportUsd: number;
  note: string;
  study: PageStudy | null;
  scopes: EstimateScope[];
  price: EstimatePrice | null;
};

export function emptyPayload(family: PriceFamily): GuidedPayload {
  return { copies: 1, family, transportUsd: 0, note: "", study: null, scopes: [], price: null };
}

export function buildStudyPrompt(pageLabel: string, custom: string, codes: string[], parts: number): { system: string; user: string } {
  const system = [
    "You study one elevation sheet before anything is priced. Reply with JSON only.",
    "Say what the sheet is, then list each drawn elevation as its own area and the cabinets you can actually see.",
    cabinetReadingRules(),
    `Catalog codes: ${codes.join(", ")}.`,
    'Return {"pageKind":"","summary":"","areas":[{"name":"","where":"","notes":""}],"cabinets":[{"code":"W","widthIn":36,"heightIn":30,"qty":1,"detail":"2 doors","evidence":"3\'-0\\" wide","where":"upper left"}],"openings":[{"label":"","where":""}],"skipped":[{"label":"","reason":""}],"questions":[""]}',
  ].join(" ");
  const note = custom.trim();
  const user = [
    `Study only this page: ${pageLabel || "the open sheet"}.`,
    parts > 1 ? `The page is attached as ${parts} magnified overlapping parts, from the top left. Read every part, and list each cabinet once.` : "The page is attached as one image.",
    "This is the first step. Describe the sheet and remember the areas. Do not price it.",
    note ? `Estimator instructions: ${note}` : "",
  ].filter(Boolean).join("\n");
  return { system, user };
}

export function buildScopePrompt(input: {
  pageLabel: string;
  study: PageStudy | null;
  scope: Pick<EstimateScope, "name" | "kind" | "instruction" | "focus">;
  parts: number;
}): { system: string; user: string } {
  const system = [
    "You count cabinets for one marked part of an elevation that was already studied. Reply with JSON only.",
    "Count only the cabinets inside the mark. Do not add cabinets from another elevation or from the rest of the sheet.",
    "Use the saved study to tell the elevations apart. If the study places a cabinet outside this mark, leave it out.",
    cabinetReadingRules(),
    'Return {"name":"","items":[{"code":"W","widthIn":36,"heightIn":30,"qty":1,"detail":"2 doors","evidence":"3\'-0\\" wide"}],"skipped":[{"label":"","reason":""}]}',
  ].join(" ");
  const study = input.study ? JSON.stringify({
    pageKind: input.study.pageKind,
    summary: input.study.summary,
    areas: input.study.areas.slice(0, 12),
    cabinets: input.study.cabinets.slice(0, 40),
  }) : "";
  const where = input.scope.kind === "item"
    ? `Count only this item from the study: ${input.scope.focus || input.scope.name}.`
    : "The attached image is only the marked area. White space outside the outline is not part of the area. Count cabinets inside that outline.";
  const user = [
    `Page: ${input.pageLabel || "the open sheet"}.`,
    study ? `Study already saved for this page: ${study}` : "",
    `Scope name: ${input.scope.name}.`,
    where,
    input.parts > 1 ? `The mark is attached as ${input.parts} magnified overlapping parts. A cabinet that appears twice is counted once.` : "",
    input.scope.instruction.trim() ? `Estimator instructions: ${input.scope.instruction.trim()}` : "",
    "Follow the estimator instructions for which drawn cabinets to include. If a size is not printed, leave that size out and put the cabinet in skipped. Do not fill 30, 12.875, or 24.875 as a typical size.",
  ].filter(Boolean).join("\n");
  return { system, user };
}

export function parsePageStudy(raw: string): PageStudy {
  const data = jsonObject(raw);
  const questions = stringsOf(data.questions, 12, 240);
  return {
    pageKind: clip(data.pageKind, 120),
    summary: clip(data.summary, 1200),
    areas: arrayOf(data.areas, 24, (item) => ({
      name: clip(item.name, 80) || "Area",
      where: clip(item.where, 160),
      notes: clip(item.notes, 400),
    })),
    cabinets: studyCabinets(data.cabinets, questions),
    openings: arrayOf(data.openings, 40, (item) => ({ label: clip(item.label, 80), where: clip(item.where, 160) })).filter((item) => item.label),
    skipped: arrayOf(data.skipped, 40, (item) => ({ label: clip(item.label, 160), reason: clip(item.reason, 200) })).filter((item) => item.label),
    questions,
  };
}

function studyCabinets(value: unknown, questions: string[]): PageStudy["cabinets"] {
  const cabinets: PageStudy["cabinets"] = [];
  for (const item of arrayOf(value, 80, (entry) => entry)) {
    const detail = clip(item.detail, 80);
    const evidence = clip(item.evidence, 120);
    const where = clip(item.where, 160);
    if (isRunDimension(evidence)) {
      if (questions.length < 12) questions.push(`Left out because it spans more than one cabinet: ${evidence}`);
      continue;
    }
    const code = refineCabinetCode(clip(item.code, 40), detail);
    if (!code && !where) continue;
    cabinets.push({ code, widthIn: inches(item.widthIn), heightIn: inches(item.heightIn), depthIn: inches(item.depthIn), qty: qtyOf(item.qty), detail, evidence, where });
  }
  return cabinets;
}

export function scopeItemsFromRead(raw: string, groups: string[], include: string[]): { name: string; items: ScopeItem[]; skipped: SkippedMark[] } {
  const data = jsonObject(raw);
  const chosen = cleanGroups(groups);
  const counted = cleanGroups(include).filter((group) => chosen.includes(group));
  const use = counted.length ? counted : chosen.slice(0, 1);
  const items: ScopeItem[] = [];
  const skipped = arrayOf(data.skipped, 40, (item) => ({ label: clip(item.label, 160), reason: clip(item.reason, 200) })).filter((item) => item.label);
  for (const entry of arrayOf(data.items, 80, (row) => row)) {
    const widthIn = inches(entry.widthIn);
    const qty = qtyOf(entry.qty);
    const detail = clip(entry.detail, 80);
    const evidence = clip(entry.evidence, 120);
    const code = refineCabinetCode(clip(entry.code, 40), detail);
    if (widthIn == null || qty == null || !code) continue;
    if (!evidence || isRunDimension(evidence)) {
      if (skipped.length < 40) skipped.push({ label: evidence || `${code} ${widthIn}`, reason: evidence ? "That dimension spans more than one cabinet." : "No printed size was given for this cabinet." });
      continue;
    }
    const next: ScopeItem = { code, widthIn, qty, detail, evidence, groups: chosen, include: use };
    const heightIn = inches(entry.heightIn);
    const depthIn = inches(entry.depthIn);
    if (heightIn != null) next.heightIn = heightIn;
    if (depthIn != null) next.depthIn = depthIn;
    items.push(next);
  }
  return { name: clip(data.name, 120), items, skipped };
}

export function priceScopes(catalogItems: Parameters<typeof priceCabinets>[0], payload: GuidedPayload): EstimatePrice {
  const counts: CountedCabinet[] = [];
  for (const scope of payload.scopes) {
    if (scope.status !== "ready") continue;
    for (const item of scope.items) {
      const groups = cleanGroups(item.groups.length ? item.groups : scope.groups);
      const include = cleanGroups(item.include).filter((group) => groups.includes(group));
      const priced = include.length ? include : groups.slice(0, 1);
      priced.forEach((group, index) => {
        counts.push({
          code: item.code,
          widthIn: item.widthIn,
          heightIn: item.heightIn,
          depthIn: item.depthIn,
          qty: item.qty,
          detail: item.detail,
          evidence: item.evidence,
          group,
          skipVolume: index > 0,
          area: scope.name || "Area",
        });
      });
    }
  }
  const price = priceCabinets(catalogItems, counts, {
    copies: payload.copies,
    family: payload.family,
    transportUsd: payload.transportUsd,
  });
  const used = [...new Set(price.lines.map((line) => line.group).filter(Boolean))];
  return { ...price, group: used.length ? used.join(", ") : price.group };
}

export function cleanGroups(values: unknown): string[] {
  const allowed = new Set(priceGroups());
  const raw = Array.isArray(values) ? values : typeof values === "string" ? values.split(",") : [];
  const groups: string[] = [];
  for (const value of raw) {
    const group = typeof value === "string" ? value.trim() : "";
    if (!allowed.has(group) || groups.includes(group)) continue;
    groups.push(group);
    if (groups.length >= 6) break;
  }
  return groups.length ? groups : ["1"];
}

function arrayOf<T>(value: unknown, max: number, read: (item: Record<string, unknown>) => T | null): T[] {
  if (!Array.isArray(value)) return [];
  const rows: T[] = [];
  for (const entry of value) {
    if (rows.length >= max) break;
    if (typeof entry === "string") {
      const readString = read({ label: entry, name: entry, reason: entry } as Record<string, unknown>);
      if (readString) rows.push(readString);
      continue;
    }
    if (!entry || typeof entry !== "object") continue;
    const next = read(entry as Record<string, unknown>);
    if (next) rows.push(next);
  }
  return rows;
}

function stringsOf(value: unknown, max: number, limit: number): string[] {
  if (!Array.isArray(value)) return [];
  const rows: string[] = [];
  for (const entry of value) {
    const text = clip(typeof entry === "string" ? entry : entry && typeof entry === "object" ? (entry as { text?: unknown; question?: unknown }).text ?? (entry as { question?: unknown }).question : "", limit);
    if (!text) continue;
    rows.push(text);
    if (rows.length >= max) break;
  }
  return rows;
}

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function inches(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0 || number > 1000) return undefined;
  return number;
}

function qtyOf(value: unknown): number | undefined {
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number <= 0) return undefined;
  return Math.min(99, Math.round(number));
}
