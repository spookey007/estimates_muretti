/**
 * Hybrid takeoff accuracy algorithm.
 *
 * Research (2026): frontier VLMs alone score poorly on quantity takeoff
 * (DrawingVQA QTO ~42%; CLE 2-34%; Handoff TAKEOFFBENCH frontier 35-61%).
 * Specialized systems use CV primitives + text/vector PDF layers + AI + human review.
 * GPT-6 Astra leads object-detection F1 (~92% CaseVBench)  -  still not 100% sold $.
 *
 * This module does NOT invent 99% accuracy. It:
 * 1) Extracts printed dimensions + room labels from the PDF text layer (when present)
 * 2) Cross-checks AI takeoff against those signals
 * 3) Produces a reliability score + human-review queue
 */

import type { DesignPdfImportPayload } from "@/lib/import/design-pdf-types";
import { getAccuracyCeilingPct, getPipelineId } from "@/lib/import/pipeline-config";
import type { EstimateLineInput } from "@/lib/types";

export interface ExtractedPdfSignals {
  text_available: boolean;
  text_chars: number;
  dimensions_mm: number[];
  room_hints: string[];
  raw_dim_tokens: string[];
  warnings: string[];
}

export interface TakeoffAccuracyReport {
  method: "hybrid_pdf_text_ai_v2";
  pipeline_id: string;
  pdf_text_available: boolean;
  extracted_dimension_count: number;
  extracted_room_hints: string[];
  ai_room_count: number;
  ai_item_count: number;
  rooms_matched_to_pdf_text: number;
  dimensions_matched: number;
  dimensions_unmatched: number;
  /** Honest band for measured takeoff quality  -  not sold-$ accuracy. */
  estimated_takeoff_reliability_pct: number;
  overall_confidence: "high" | "medium" | "low";
  human_review_required: boolean;
  /** What the pipeline already did (for estimator UI). */
  ai_completed: string[];
  /** What the human should still verify or fix. */
  human_todo: string[];
  human_review_queue: {
    room: string;
    reason: string;
    severity: "high" | "medium" | "low";
  }[];
  flags: string[];
  research_note: string;
}

const FT_IN_RE =
  /(\d+)\s*['?']\s*-?\s*(\d+(?:\.\d+)?)\s*["?"]?|(\d+)\s*['?']\s*(\d+(?:\.\d+)?)\s*["?"]/g;
const MM_RE = /\b(\d{3,4})\s*mm\b/gi;
const CM_RE = /\b(\d{2,4}(?:\.\d+)?)\s*cm\b/gi;
/** Bracket dual-unit callouts from Anne sheets: [40 9/16"] or [19"] */
const BRACKET_FRAC_IN_RE =
  /\[\s*(\d+)\s+(\d+)\s*\/\s*(\d+)\s*["?"]?\s*\]/g;
const BRACKET_IN_RE = /\[\s*(\d+(?:\.\d+)?)\s*["?"]\s*\]/g;
const IN_RE = /\b(\d{2,3}(?:\.\d+)?)\s*(?:in|inch|inches)\b/gi

const ROOM_HINT_RE =
  /\b(?:foyer|linen|laundry|wardrobe|closet|walk[\s-]?in|w\.?i\.?c\.?|bedroom\s*#?\s*\d|bed\s*#?\s*\d|master|guest|her closet|his closet|mudroom|pantry)\b/gi;

function feetInchesToMm(ft: number, inches: number): number {
  return Math.round((ft * 12 + inches) * 25.4 * 10) / 10;
}

function uniqueSorted(nums: number[]): number[] {
  return [...new Set(nums.map((n) => Math.round(n)))].sort((a, b) => a - b);
}

/** Parse printable dimension tokens from PDF text into mm. */
export function extractDimensionsFromText(text: string): {
  mm: number[];
  tokens: string[];
} {
  const mm: number[] = [];
  const tokens: string[] = [];
  if (!text) return { mm, tokens };

  let m: RegExpExecArray | null;
  const ftIn = new RegExp(FT_IN_RE.source, "gi");
  while ((m = ftIn.exec(text)) !== null) {
    const ft = Number(m[1] || m[3]);
    const inches = Number(m[2] || m[4]);
    if (!Number.isFinite(ft) || !Number.isFinite(inches)) continue;
    const v = feetInchesToMm(ft, inches);
    if (v >= 50 && v <= 6000) {
      mm.push(v);
      tokens.push(m[0].trim());
    }
  }

  const mmRe = new RegExp(MM_RE.source, "gi");
  while ((m = mmRe.exec(text)) !== null) {
    const v = Number(m[1]);
    if (v >= 50 && v <= 6000) {
      mm.push(v);
      tokens.push(m[0].trim());
    }
  }

  const cmRe = new RegExp(CM_RE.source, "gi");
  while ((m = cmRe.exec(text)) !== null) {
    const cm = Number(m[1]);
    if (!Number.isFinite(cm)) continue;
    const v = Math.round(cm * 10 * 10) / 10; // cm ? mm
    if (v >= 50 && v <= 6000) {
      mm.push(v);
      tokens.push(m[0].trim());
    }
  }

  const fracRe = new RegExp(BRACKET_FRAC_IN_RE.source, "gi");
  while ((m = fracRe.exec(text)) !== null) {
    const whole = Number(m[1]);
    const num = Number(m[2]);
    const den = Number(m[3]);
    if (!den || !Number.isFinite(whole) || !Number.isFinite(num)) continue;
    const inches = whole + num / den;
    const v = Math.round(inches * 25.4 * 10) / 10;
    if (v >= 50 && v <= 6000) {
      mm.push(v);
      tokens.push(m[0].trim());
    }
  }

  const brIn = new RegExp(BRACKET_IN_RE.source, "gi");
  while ((m = brIn.exec(text)) !== null) {
    const inches = Number(m[1]);
    if (!Number.isFinite(inches)) continue;
    const v = Math.round(inches * 25.4 * 10) / 10;
    if (v >= 50 && v <= 6000) {
      mm.push(v);
      tokens.push(m[0].trim());
    }
  }

  const inRe = new RegExp(IN_RE.source, "gi");
  while ((m = inRe.exec(text)) !== null) {
    const inches = Number(m[1]);
    if (!Number.isFinite(inches)) continue;
    const v = Math.round(inches * 25.4 * 10) / 10;
    if (v >= 50 && v <= 6000) {
      mm.push(v);
      tokens.push(m[0].trim());
    }
  }

  return { mm: uniqueSorted(mm), tokens: [...new Set(tokens)] };
}

export function extractRoomHintsFromText(text: string): string[] {
  if (!text) return [];
  const hints = new Set<string>();
  const re = new RegExp(ROOM_HINT_RE.source, "gi");
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    hints.add(m[0].replace(/\s+/g, " ").trim().toLowerCase());
  }
  return [...hints].sort();
}

export function buildExtractedPdfSignals(text: string | null | undefined): ExtractedPdfSignals {
  const warnings: string[] = [];
  const t = (text || "").trim();
  if (t.length < 40) {
    warnings.push(
      "PDF text layer thin or missing (likely scanned/image PDF) - hybrid check limited; rely on AI vision + human review.",
    );
    return {
      text_available: false,
      text_chars: t.length,
      dimensions_mm: [],
      room_hints: [],
      raw_dim_tokens: [],
      warnings,
    };
  }
  const dims = extractDimensionsFromText(t);
  const rooms = extractRoomHintsFromText(t);
  if (dims.mm.length === 0) {
    warnings.push("No parseable dimensions found in PDF text layer.");
  }
  if (rooms.length === 0) {
    warnings.push("No closet/room keywords found in PDF text layer.");
  }
  return {
    text_available: true,
    text_chars: t.length,
    dimensions_mm: dims.mm,
    room_hints: rooms,
    raw_dim_tokens: dims.tokens.slice(0, 80),
    warnings,
  };
}

function nearMm(a: number, b: number, tol = 25): boolean {
  return Math.abs(a - b) <= tol;
}

function roomHintMatch(aiRoom: string, hints: string[]): boolean {
  const r = aiRoom.toLowerCase();
  for (const h of hints) {
    if (r.includes(h) || h.includes(r.slice(0, Math.min(12, r.length)))) {
      return true;
    }
    // bedroom number
    const n = h.match(/(?:bedroom|bed)\s*#?\s*(\d)/);
    const an = r.match(/(?:bedroom|bed)\s*#?\s*(\d)/);
    if (n && an && n[1] === an[1]) return true;
    if (h.includes("foyer") && r.includes("foyer")) return true;
    if (h.includes("linen") && r.includes("linen")) return true;
    if (h.includes("laundry") && r.includes("laundry")) return true;
  }
  return false;
}

function collectAiDimsMm(
  payload: DesignPdfImportPayload,
  lines?: EstimateLineInput[],
): number[] {
  const out: number[] = [];
  for (const c of payload.closets || []) {
    for (const line of c.lines || []) {
      for (const v of [line.h, line.l, line.d]) {
        if (typeof v === "number" && v > 0) out.push(v);
      }
    }
  }
  if (lines) {
    for (const line of lines) {
      for (const v of [line.h, line.l, line.d]) {
        if (typeof v === "number" && v > 0) out.push(v);
      }
    }
  }
  return uniqueSorted(out);
}

/**
 * Cross-check AI takeoff against PDF text-layer signals and score reliability.
 */
export function scoreTakeoffAccuracy(opts: {
  payload: DesignPdfImportPayload;
  signals: ExtractedPdfSignals;
  estimateLines?: EstimateLineInput[];
  structuralWarnings?: string[];
}): TakeoffAccuracyReport {
  const { payload, signals } = opts;
  const flags = [...signals.warnings];
  const queue: TakeoffAccuracyReport["human_review_queue"] = [];

  const aiRooms = (payload.closets || []).map((c) => c.room?.trim() || "Unnamed");
  let itemCount = 0;
  let lowConf = 0;
  for (const c of payload.closets || []) {
    for (const line of c.lines || []) {
      itemCount += 1;
      if (line.confidence === "low") {
        lowConf += 1;
        queue.push({
          room: c.room || "Unnamed",
          reason: `Low-confidence item: ${line.product_code || line.role || "line"}`,
          severity: "medium",
        });
      }
    }
  }

  let roomsMatched = 0;
  for (const room of aiRooms) {
    if (signals.room_hints.length === 0) break;
    if (roomHintMatch(room, signals.room_hints)) roomsMatched += 1;
    else if (signals.text_available) {
      queue.push({
        room,
        reason: "Room label not found in PDF text layer - verify sheet title",
        severity: "low",
      });
    }
  }

  const aiDims = collectAiDimsMm(payload, opts.estimateLines);
  let matched = 0;
  let unmatched = 0;
  if (signals.dimensions_mm.length > 0 && aiDims.length > 0) {
    for (const d of aiDims) {
      if (signals.dimensions_mm.some((s) => nearMm(d, s))) matched += 1;
      else unmatched += 1;
    }
  } else if (aiDims.length > 0 && !signals.text_available) {
    flags.push(
      "Cannot verify AI dimensions against PDF text - image/scanned drawing.",
    );
  }

  for (const w of opts.structuralWarnings || []) {
    if (w.toLowerCase().includes("takeoff guard")) {
      flags.push(w);
      const roomMatch = w.match(/"([^"]+)"/);
      const reason = w.replace(/^Takeoff guard:\s*/i, "");
      const isDensity =
        /density|double-count|elevations|clothes tubes|shelf heights/i.test(
          reason,
        );
      queue.push({
        room: roomMatch?.[1] || "Unknown",
        reason,
        severity:
          isDensity ||
          w.includes("no brackets") ||
          w.includes("no uprights")
            ? "high"
            : "medium",
      });
    }
  }

  // Honest reliability band (takeoff structure  -  not customer sold $)
  const ceiling = getAccuracyCeilingPct();
  let score = 35; // base vision-only
  if (signals.text_available) score += 15;
  if (aiRooms.length >= 1) score += 5;
  if (itemCount >= 8) score += 5;
  if (signals.room_hints.length > 0 && aiRooms.length > 0) {
    score += Math.round(20 * (roomsMatched / aiRooms.length));
  }
  if (aiDims.length > 0 && signals.dimensions_mm.length > 0) {
    const ratio = matched / Math.max(1, matched + unmatched);
    score += Math.round(20 * ratio);
  }
  if (lowConf === 0 && itemCount > 0) score += 5;
  else if (lowConf > 0) score -= Math.min(15, lowConf * 2);
  const guardHigh = queue.filter((q) => q.severity === "high").length;
  score -= Math.min(25, guardHigh * 6);
  score = Math.max(20, Math.min(ceiling, score));

  let overall: TakeoffAccuracyReport["overall_confidence"] = "medium";
  if (score >= 75 && guardHigh === 0 && lowConf === 0) overall = "high";
  else if (score < 55 || guardHigh >= 2) overall = "low";

  const human_review_required =
    overall !== "high" || queue.length > 0 || !signals.text_available;

  if (human_review_required) {
    flags.unshift(
      "Human review required before treating this takeoff as bid-ready.",
    );
  }

  flags.push(
    "Catalog draft prices are not locked sold $. Accuracy % = takeoff structure vs drawing signals.",
  );

  // Dedupe queue by room+reason
  const seen = new Set<string>();
  const uniqueQueue = queue.filter((q) => {
    const k = `${q.room}|${q.reason}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });

  const ai_completed: string[] = [
    `Pipeline ${getPipelineId()} ran PDF ingest + vision/text assist`,
    `Detected ${aiRooms.length} closet room(s), ${itemCount} line item(s)`,
  ];
  if (signals.text_available) {
    ai_completed.push(
      `Cross-checked PDF text layer (${signals.dimensions_mm.length} dims, ${signals.room_hints.length} room hints)`,
    );
  } else {
    ai_completed.push("No usable PDF text layer — relied on page images");
  }
  ai_completed.push(
    `Catalog SKUs mapped; prices computed in deterministic engine (AI cannot override unit $)`,
  );
  if ((opts.structuralWarnings || []).length > 0) {
    ai_completed.push(
      `Ran ${opts.structuralWarnings!.length} structural sanity check(s)`,
    );
  }

  const human_todo: string[] = [];
  if (human_review_required) {
    human_todo.push("Review this draft before sending a bid (not bid-ready yet)");
  }
  if (guardHigh > 0) {
    human_todo.push(
      `Resolve ${guardHigh} high-severity structure issue(s) in the review queue`,
    );
  }
  if (lowConf > 0) {
    human_todo.push(`Confirm ${lowConf} low-confidence item(s)`);
  }
  if (!signals.text_available) {
    human_todo.push("Spot-check dimensions on drawings (scanned/image PDF)");
  } else if (unmatched > matched && unmatched > 0) {
    human_todo.push(
      `Verify ${unmatched} AI dimension(s) that did not match PDF text`,
    );
  }
  if (uniqueQueue.some((q) => /elevat|double-count|density/i.test(q.reason))) {
    human_todo.push(
      "Merge Elevation A+B for any bedroom flagged for double-counting",
    );
  }
  human_todo.push(
    "Edit the estimate table if any room or quantity looks wrong",
  );
  if (human_todo.length === 1) {
    human_todo.unshift("Quick scan of rooms + quantities is still recommended");
  }

  return {
    method: "hybrid_pdf_text_ai_v2",
    pipeline_id: getPipelineId(),
    pdf_text_available: signals.text_available,
    extracted_dimension_count: signals.dimensions_mm.length,
    extracted_room_hints: signals.room_hints,
    ai_room_count: aiRooms.length,
    ai_item_count: itemCount,
    rooms_matched_to_pdf_text: roomsMatched,
    dimensions_matched: matched,
    dimensions_unmatched: unmatched,
    estimated_takeoff_reliability_pct: score,
    overall_confidence: overall,
    human_review_required,
    ai_completed,
    human_todo,
    human_review_queue: uniqueQueue.slice(0, 40),
    flags,
    research_note:
      "Industry benchmarks (2026): single-shot VLMs ~35-61% on residential takeoff composites; specialized CV+agent systems ~80-92% detection F1. 99-100% end-to-end sold pricing from drawings alone is not achievable — target high takeoff assist + human review.",
  };
}
