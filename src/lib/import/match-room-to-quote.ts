/**
 * Match AI drawing room names to Italy/ECAD quote references.
 * Works for Anne keys and generic fuzzy labels (new client jobs).
 */

import { matchAnneRoomKey } from "@/data/commercial-rules";
import type { ItalyQuoteParsed } from "@/lib/import/parse-italy-mobilstella";

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): Set<string> {
  const stop = new Set([
    "closet",
    "closets",
    "room",
    "rooms",
    "the",
    "and",
    "res",
    "residence",
    "benissan",
    "anne",
    "mobilstella",
    "wardrobe",
    "wic",
    "elevation",
    "sheet",
  ]);
  const out = new Set<string>();
  for (const t of normalize(text).split(" ")) {
    if (!t || stop.has(t) || t.length < 2) continue;
    out.add(t);
  }
  return out;
}

function tokenOverlapScore(a: string, b: string): number {
  const ta = tokens(a);
  const tb = tokens(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let hit = 0;
  for (const t of ta) if (tb.has(t)) hit += 1;
  return hit / Math.max(ta.size, tb.size);
}

export interface ItalyRoomMatch {
  quote: ItalyQuoteParsed;
  public_price_eur: number;
  method: "anne_key" | "fuzzy";
  score: number;
}

/**
 * Pick the best unused Italy quote for an AI room name.
 * Prefers Anne key equality, then fuzzy token / substring match.
 */
export function matchItalyQuoteForRoom(
  roomName: string,
  quotes: ItalyQuoteParsed[],
  usedReferences: Set<string>,
): ItalyRoomMatch | null {
  const available = quotes.filter(
    (q) =>
      q.public_price_eur != null &&
      q.public_price_eur > 0 &&
      !usedReferences.has(q.reference),
  );
  if (available.length === 0) return null;

  const roomKey = matchAnneRoomKey(roomName);
  if (roomKey) {
    for (const q of available) {
      const qKey = matchAnneRoomKey(q.reference);
      if (qKey && qKey === roomKey) {
        return {
          quote: q,
          public_price_eur: q.public_price_eur!,
          method: "anne_key",
          score: 1,
        };
      }
    }
  }

  const rn = normalize(roomName);
  let best: ItalyRoomMatch | null = null;
  for (const q of available) {
    const ref = normalize(q.reference);
    let score = tokenOverlapScore(roomName, q.reference);
    if (rn && ref && (rn.includes(ref) || ref.includes(rn))) {
      score = Math.max(score, 0.85);
    }
    // Bedroom number cues
    for (const n of ["2", "3", "4"] as const) {
      const roomHas =
        rn.includes(`bed ${n}`) ||
        rn.includes(`bedroom ${n}`) ||
        rn.includes(`#${n}`) ||
        rn.includes(`bed${n}`);
      const refHas =
        ref.includes(`bed ${n}`) ||
        ref.includes(`bedroom ${n}`) ||
        ref.includes(`#${n}`) ||
        ref.includes(`bed${n}`);
      if (roomHas && refHas) score = Math.max(score, 0.9);
    }
    if (score < 0.45) continue;
    if (!best || score > best.score) {
      best = {
        quote: q,
        public_price_eur: q.public_price_eur!,
        method: "fuzzy",
        score,
      };
    }
  }
  return best;
}

/** Millwork Anne keys expected from drawings (excludes Dallagnese). */
export const ANNE_MILLWORK_KEYS = [
  "foyer",
  "linen",
  "bed2",
  "bed3",
  "bed4",
  "laundry",
] as const;

export function detectedAnneRoomKeys(roomNames: string[]): Set<string> {
  const keys = new Set<string>();
  for (const name of roomNames) {
    const k = matchAnneRoomKey(name);
    if (k) keys.add(k);
  }
  return keys;
}

export function hasAnneMillworkSet(roomNames: string[]): boolean {
  const keys = detectedAnneRoomKeys(roomNames);
  return ANNE_MILLWORK_KEYS.every((k) => keys.has(k));
}
