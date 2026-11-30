/**
 * After AI design takeoff, convert Mobilstella results into Muretti commercial billing.
 *
 * Accurate sold $ = room list EUR (Internal or Italy PUBLIC) x vendor multiplier.
 * AI SKU counts are draft/QA only — never the commercial source of truth.
 */

import {
  ANNE_INSTALL_USD,
  ANNE_INTERNAL_LIST_EUR,
  matchAnneRoomKey,
  toCustomerUsd,
  type VendorKind,
} from "@/data/commercial-rules";
import { lookupMobilstellaCode } from "@/data/mobilstella-kreo-2026";
import type { ItalyQuoteParsed } from "@/lib/import/parse-italy-mobilstella";
import {
  hasAnneMillworkSet,
  matchItalyQuoteForRoom,
} from "@/lib/import/match-room-to-quote";
import type { EstimateLineInput, EstimateRequest } from "@/lib/types";

export type DesignBillingMode =
  /** Room commercial lines (recommended for accurate Muretti $). */
  | "commercial_rooms"
  /** Keep raw AI SKU takeoff (draft only). */
  | "ai_bom";

export interface ReconcileOptions {
  mode: DesignBillingMode;
  /** Prefer Anne Internal list EUR when room name matches. */
  use_anne_internal_list: boolean;
  /** Optional Italy quotes to supply PUBLIC list EUR per room. */
  italyQuotes?: ItalyQuoteParsed[];
  include_install?: boolean;
  /** Include Her/His if AI found them and Internal keys match. */
  include_dallagnese?: boolean;
  /**
   * When true (default for commercial_rooms), skip rooms that have no
   * Internal/Italy lock instead of inventing a draft BOM total.
   */
  require_commercial_lock?: boolean;
}

export type ReconcileResult = {
  request: EstimateRequest;
  warnings: string[];
  rooms: string[];
  locked_rooms: string[];
  draft_rooms: string[];
  billing_locked: boolean;
};

function codeForRoomKey(key: string): string {
  switch (key) {
    case "foyer":
      return "ANNE-FOYER-MEL";
    case "linen":
      return "ANNE-LINEN-MEL";
    case "bed2":
      return "ANNE-BED2-MEL";
    case "bed3":
      return "ANNE-BED3-MEL";
    case "bed4":
      return "ANNE-BED4-MEL";
    case "laundry":
      return "ANNE-LAUNDRY-MITTEL";
    case "her":
      return "ANNE-HER-DALL";
    case "his":
      return "ANNE-HIS-DALL";
    default:
      return `ROOM-${key.toUpperCase()}`;
  }
}

function vendorForKey(key: string | null): VendorKind {
  if (key === "laundry") return "mittel";
  if (key === "her" || key === "his") return "dallagnese";
  return "mobilstella";
}

/** Sum catalog list EUR from AI product_code lines (draft BOM valuation). */
export function sumAiBomListEur(lines: EstimateLineInput[]): {
  listEur: number;
  priced: number;
  skipped: number;
} {
  let listEur = 0;
  let priced = 0;
  let skipped = 0;
  for (const line of lines) {
    const code = line.product_code?.trim().toUpperCase();
    if (!code) {
      skipped += 1;
      continue;
    }
    if (typeof line.list_price_eur === "number" && line.list_price_eur > 0) {
      listEur += line.list_price_eur * (line.quantity || 1);
      priced += 1;
      continue;
    }
    const entry = lookupMobilstellaCode(code);
    if (!entry) {
      skipped += 1;
      continue;
    }
    const unit =
      (line.finish === "lacquered" ? entry.lacquered : entry.melamine) || 0;
    listEur += unit * (line.quantity || 1);
    priced += 1;
  }
  return { listEur: Math.round(listEur * 100) / 100, priced, skipped };
}

export function reconcileDesignToBilling(
  request: EstimateRequest,
  options: ReconcileOptions,
): ReconcileResult {
  const warnings: string[] = [];
  const locked_rooms: string[] = [];
  const draft_rooms: string[] = [];

  if (request.price_list_id !== "mobilstella-kreo-2026") {
    return {
      request,
      warnings: ["Reconcile skipped (not Mobilstella)"],
      rooms: [],
      locked_rooms,
      draft_rooms,
      billing_locked: false,
    };
  }

  if (options.mode === "ai_bom") {
    warnings.push(
      "AI BOM mode: prices are draft SKU takeoff (not locked Muretti commercial billing).",
    );
    return {
      request,
      warnings,
      rooms: [],
      locked_rooms,
      draft_rooms,
      billing_locked: false,
    };
  }

  const requireLock = options.require_commercial_lock !== false;

  const byRoom = new Map<string, EstimateLineInput[]>();
  for (const line of request.lines) {
    const room = (line.room || "Unassigned").trim();
    const arr = byRoom.get(room) || [];
    arr.push(line);
    byRoom.set(room, arr);
  }

  const roomNames = [...byRoom.keys()];
  if (
    options.use_anne_internal_list &&
    hasAnneMillworkSet(roomNames)
  ) {
    warnings.push(
      "Detected full Anne millwork room set on drawings - Internal list lock applies where room keys match.",
    );
  }

  const usedItalyRefs = new Set<string>();
  const billingLines: EstimateLineInput[] = [];
  const roomsOut: string[] = [];
  let n = 1;

  for (const [roomName, aiLines] of byRoom) {
    const key = matchAnneRoomKey(roomName);

    if (!options.include_dallagnese && (key === "her" || key === "his")) {
      warnings.push(
        `Skipped Dallagnese room "${roomName}" (enable Include Dallagnese to bill).`,
      );
      continue;
    }

    let listEur: number | null = null;
    let vendor: VendorKind = vendorForKey(key);
    let code = `AI-ROOM-${n}`;
    let source = "ai_bom_sum";
    let locked = false;

    if (options.use_anne_internal_list && key && ANNE_INTERNAL_LIST_EUR[key]) {
      listEur = ANNE_INTERNAL_LIST_EUR[key].list_eur;
      vendor = ANNE_INTERNAL_LIST_EUR[key].vendor;
      code = codeForRoomKey(key);
      source = "anne_internal_list";
      locked = true;
      warnings.push(
        `"${roomName}": locked to Anne Internal list EUR ${listEur} (target $${ANNE_INTERNAL_LIST_EUR[key].client_usd}).`,
      );
    } else {
      const italy = matchItalyQuoteForRoom(
        roomName,
        options.italyQuotes || [],
        usedItalyRefs,
      );
      if (italy) {
        usedItalyRefs.add(italy.quote.reference);
        listEur = italy.public_price_eur;
        vendor = vendorForKey(key);
        code = key ? codeForRoomKey(key) : `ITALY-${n}`;
        source = "italy_public";
        locked = true;
        warnings.push(
          `"${roomName}": Italy PUBLIC EUR ${italy.public_price_eur} via ${italy.method} match to "${italy.quote.reference}" (score ${italy.score.toFixed(2)}).`,
        );
      } else {
        const bom = sumAiBomListEur(aiLines);
        if (requireLock) {
          warnings.push(
            `"${roomName}": SKIPPED - no Internal/Italy commercial lock (AI draft EUR ${bom.listEur} from ${bom.priced} SKUs). Attach Italy quotes or enable Anne Internal for locked billing.`,
          );
          draft_rooms.push(roomName);
          continue;
        }
        listEur = bom.listEur;
        vendor = vendorForKey(key);
        code = key ? codeForRoomKey(key) : `AI-BOM-${n}`;
        source = "ai_bom_sum";
        warnings.push(
          `"${roomName}": DRAFT only - list EUR ${bom.listEur} from ${bom.priced} AI SKUs. Not locked commercial billing.`,
        );
      }
    }

    if (listEur == null || listEur <= 0) {
      warnings.push(`"${roomName}": could not derive list EUR - skipped`);
      draft_rooms.push(roomName);
      continue;
    }

    const usd = toCustomerUsd(listEur, vendor);
    roomsOut.push(roomName);
    if (locked) locked_rooms.push(roomName);
    else draft_rooms.push(roomName);

    billingLines.push({
      line_id: `L${String(n).padStart(2, "0")}`,
      room: (key && ANNE_INTERNAL_LIST_EUR[key]?.label) || roomName,
      role: "product_code",
      quantity: 1,
      product_code: code,
      list_price_eur: listEur,
      vendor,
      finish:
        vendor === "dallagnese" ? "lacquered" : request.finish || "melamine",
      notes: [
        `Commercial reconcile (${source}${locked ? ", locked" : ", draft"})`,
        `AI draft lines: ${aiLines.length}`,
        `customer $${usd}`,
      ].join(" | "),
    });
    n += 1;
  }

  if (billingLines.length === 0) {
    warnings.push(
      "Reconcile produced no locked billing lines; keeping original AI request (draft).",
    );
    return {
      request,
      warnings,
      rooms: roomsOut,
      locked_rooms,
      draft_rooms,
      billing_locked: false,
    };
  }

  const next: EstimateRequest = {
    ...request,
    currency_display: "USD",
    commercial_profile_id: "muretti-anne-2026",
    include_install: options.include_install === true,
    install_usd:
      options.include_install === true ? ANNE_INSTALL_USD : undefined,
    lines: billingLines,
  };

  const billing_locked =
    locked_rooms.length > 0 && draft_rooms.length === 0;
  warnings.unshift(
    billing_locked
      ? `Commercial billing LOCKED for ${locked_rooms.length} room(s) from drawings + Internal/Italy list.`
      : `Commercial billing PARTIAL: ${locked_rooms.length} locked, ${draft_rooms.length} unlocked/skipped. Attach Italy quotes for full lock.`,
  );

  return {
    request: next,
    warnings,
    rooms: roomsOut,
    locked_rooms,
    draft_rooms,
    billing_locked,
  };
}
