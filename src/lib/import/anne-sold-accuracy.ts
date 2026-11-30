/**
 * Compare catalog-draft room totals to Anne Benissan sold (Internal) USD.
 * Merges Elevations A/B under the same Anne room key.
 */
import {
  ANNE_INTERNAL_LIST_EUR,
  matchAnneRoomKey,
} from "@/data/commercial-rules";
import type { PricedLine } from "@/lib/types";

/** Mobilstella + Mittel laundry rooms that appear on the customer closet set. */
export const ANNE_MOBILSTELLA_KEYS = [
  "foyer",
  "linen",
  "bed2",
  "bed3",
  "bed4",
  "laundry",
] as const;

export type AnneMobilstellaKey = (typeof ANNE_MOBILSTELLA_KEYS)[number];

export type AnneSoldRoomRow = {
  key: AnneMobilstellaKey;
  label: string;
  draft_usd: number;
  anne_usd: number;
  delta_usd: number;
  delta_pct: number | null;
  line_count: number;
  rooms: string[];
};

export type AnneSoldAccuracyReport = {
  method: "anne_sold_vs_catalog_draft_v1";
  draft_total_usd: number;
  anne_total_usd: number;
  delta_usd: number;
  /** Mean absolute % error across rooms present in Anne list (draft 0 if missing). */
  mape_pct: number;
  /** Share of Anne rooms within ±25% of sold $. */
  rooms_within_25pct: number;
  rooms_expected: number;
  rooms_found: number;
  missing_keys: AnneMobilstellaKey[];
  rows: AnneSoldRoomRow[];
  note: string;
};

export function scoreAnneSoldAccuracy(
  lines: Pick<PricedLine, "room" | "line_total">[],
): AnneSoldAccuracyReport {
  const byKey = new Map<
    AnneMobilstellaKey,
    { draft: number; lines: number; rooms: Set<string> }
  >();

  let unmatchedDraft = 0;
  for (const line of lines) {
    const room = (line.room || "").trim() || "Unknown";
    const key = matchAnneRoomKey(room);
    if (
      !key ||
      !(ANNE_MOBILSTELLA_KEYS as readonly string[]).includes(key)
    ) {
      // Skip Her/His (Dallagnese); count other unmatched draft $
      if (key !== "her" && key !== "his") {
        unmatchedDraft += line.line_total;
      }
      continue;
    }
    const anneKey = key as AnneMobilstellaKey;
    const agg = byKey.get(anneKey) || {
      draft: 0,
      lines: 0,
      rooms: new Set<string>(),
    };
    agg.draft += line.line_total;
    agg.lines += 1;
    agg.rooms.add(room);
    byKey.set(anneKey, agg);
  }

  const rows: AnneSoldRoomRow[] = [];
  let absPctSum = 0;
  let within25 = 0;
  let draftTotal = 0;
  let anneTotal = 0;
  const missing: AnneMobilstellaKey[] = [];

  for (const key of ANNE_MOBILSTELLA_KEYS) {
    const anne = ANNE_INTERNAL_LIST_EUR[key];
    const agg = byKey.get(key);
    const draft = agg?.draft ?? 0;
    const anneUsd = anne.client_usd;
    draftTotal += draft;
    anneTotal += anneUsd;
    const delta = draft - anneUsd;
    const deltaPct = anneUsd > 0 ? (delta / anneUsd) * 100 : null;
    absPctSum += Math.abs(deltaPct ?? 100);
    if (deltaPct != null && Math.abs(deltaPct) <= 25) within25 += 1;
    if (!agg || agg.lines === 0) missing.push(key);
    rows.push({
      key,
      label: anne.label,
      draft_usd: Math.round(draft),
      anne_usd: anneUsd,
      delta_usd: Math.round(delta),
      delta_pct:
        deltaPct == null ? null : Math.round(deltaPct * 10) / 10,
      line_count: agg?.lines ?? 0,
      rooms: agg ? [...agg.rooms].sort() : [],
    });
  }

  return {
    method: "anne_sold_vs_catalog_draft_v1",
    draft_total_usd: Math.round(draftTotal),
    anne_total_usd: anneTotal,
    delta_usd: Math.round(draftTotal - anneTotal),
    mape_pct: Math.round((absPctSum / ANNE_MOBILSTELLA_KEYS.length) * 10) / 10,
    rooms_within_25pct: within25,
    rooms_expected: ANNE_MOBILSTELLA_KEYS.length,
    rooms_found: ANNE_MOBILSTELLA_KEYS.length - missing.length,
    missing_keys: missing,
    rows,
    note:
      unmatchedDraft > 0
        ? `Ignored $${Math.round(unmatchedDraft)} draft lines not mapped to Anne Mobilstella/Laundry keys (Her/His skipped).`
        : "Catalog draft vs Anne Internal sold USD — not commercial lock. Human review still required.",
  };
}
