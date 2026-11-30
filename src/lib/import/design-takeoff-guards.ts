/**
 * Structural sanity checks on AI design takeoff before commercial reconcile.
 * These do not invent SKUs — they flag inconsistent room/BOM structure
 * and density anomalies (e.g. Bedroom #3 upright over-count).
 */

import { matchAnneRoomKey } from "@/data/commercial-rules";
import { getGuardrailRules } from "@/lib/import/pipeline-config";
import type { EstimateLineInput, EstimateRequest } from "@/lib/types";

function qtyOf(lines: EstimateLineInput[], pred: (code: string, line: EstimateLineInput) => boolean): number {
  let n = 0;
  for (const line of lines) {
    const code = (line.product_code || "").toUpperCase();
    if (pred(code, line)) n += line.quantity || 1;
  }
  return n;
}

function isShelf(code: string): boolean {
  return code.startsWith("JS91");
}

function isBracket(code: string): boolean {
  return code.startsWith("JSP511");
}

function isUpright(code: string): boolean {
  return (
    code.startsWith("JSP131") ||
    code.startsWith("JSP13A") ||
    code.startsWith("JSP13T")
  );
}

function isBackPanel(code: string): boolean {
  return code.startsWith("JS11I");
}

function isLed(code: string): boolean {
  return code === "YX37F3C0";
}

function isPower(code: string): boolean {
  return code === "YXD171C0";
}

function isClothesTube(code: string, line: EstimateLineInput): boolean {
  if (line.role === "clothes_tube") return true;
  return (
    code.includes("TUBE") ||
    code.startsWith("JS81") ||
    code.startsWith("JSP81") ||
    /rod|hanging.?rail/i.test(line.notes || "")
  );
}

/** Estimate linear span (mm) from max panel/shelf length on the room. */
function estimateSpanMm(lines: EstimateLineInput[]): number {
  let maxL = 0;
  for (const line of lines) {
    const l = line.l;
    if (typeof l === "number" && Number.isFinite(l) && l > maxL) maxL = l;
  }
  return maxL;
}

function bedroomBaseKey(room: string): string | null {
  const m = room.match(
    /\b(?:bedroom|bed)\s*#?\s*(\d+)\b|\b(master|guest)\b/i,
  );
  if (!m) return null;
  if (m[1]) return `bed-${m[1]}`;
  return (m[2] || "").toLowerCase();
}

function looksLikeElevationSplit(room: string): boolean {
  return /elev(?:ation)?\s*[ab]\b|\b[ab]\s*elev/i.test(room);
}

export function runDesignTakeoffGuards(request: EstimateRequest): string[] {
  const warnings: string[] = [];
  if (request.price_list_id !== "mobilstella-kreo-2026") return warnings;

  const rules = getGuardrailRules();
  const byRoom = new Map<string, EstimateLineInput[]>();
  for (const line of request.lines) {
    const room = (line.room || "Unassigned").trim();
    const arr = byRoom.get(room) || [];
    arr.push(line);
    byRoom.set(room, arr);
  }

  const seenKeys = new Map<string, string>();
  const bedroomGroups = new Map<string, string[]>();

  for (const [room, lines] of byRoom) {
    const key = matchAnneRoomKey(room);
    if (!key) {
      warnings.push(
        `Takeoff guard: room "${room}" is a custom label (no Anne key) - OK for catalog draft; attach Italy quotes to lock sold $.`,
      );
    } else if (seenKeys.has(key)) {
      warnings.push(
        `Takeoff guard: rooms "${seenKeys.get(key)}" and "${room}" both map to "${key}" - merge or rename before billing.`,
      );
    } else {
      seenKeys.set(key, room);
    }

    const bedKey = bedroomBaseKey(room);
    if (bedKey) {
      const g = bedroomGroups.get(bedKey) || [];
      g.push(room);
      bedroomGroups.set(bedKey, g);
    }

    const shelves = qtyOf(lines, (c) => isShelf(c));
    const brackets = qtyOf(lines, (c) => isBracket(c));
    const uprights = qtyOf(lines, (c) => isUpright(c));
    const backs = qtyOf(lines, (c) => isBackPanel(c));
    const leds = qtyOf(lines, (c) => isLed(c));
    const power = qtyOf(lines, (c) => isPower(c));
    const tubes = qtyOf(lines, isClothesTube);

    if (shelves > 0 && brackets === 0) {
      warnings.push(
        `Takeoff guard: "${room}" has ${shelves} shelf SKU(s) but no brackets (JSP511*) - verify drawing takeoff.`,
      );
    }
    if (shelves > 0 && brackets > 0 && brackets < shelves) {
      warnings.push(
        `Takeoff guard: "${room}" brackets (${brackets}) < shelves (${shelves}) - usually ~1 LH+RH pair per shelf.`,
      );
    }
    if (shelves > 0 && uprights === 0 && key !== "laundry") {
      warnings.push(
        `Takeoff guard: "${room}" has shelves but no uprights (JSP131*/JSP13A*) - verify structure.`,
      );
    }
    if (shelves > 0 && backs === 0 && key !== "laundry") {
      warnings.push(
        `Takeoff guard: "${room}" has shelves but no back panels (JS11I*) - verify structure.`,
      );
    }
    if (leds > 0 && power === 0) {
      warnings.push(
        `Takeoff guard: "${room}" has LED lamps but no power kit (YXD171C0).`,
      );
    }
    if (lines.length === 0) {
      warnings.push(`Takeoff guard: "${room}" has zero lines.`);
    }

    // Density: uprights per linear meter (Bed3-style compounding)
    const spanMm = estimateSpanMm(lines);
    if (spanMm >= 800 && uprights > 0) {
      const perM = uprights / (spanMm / 1000);
      if (perM > rules.max_uprights_per_linear_meter) {
        warnings.push(
          `Takeoff guard: "${room}" upright density ${perM.toFixed(1)}/m over span ${Math.round(spanMm)}mm (limit ${rules.max_uprights_per_linear_meter}/m) - likely Elevation A+B double-count; merge elevations.`,
        );
      }
    } else if (
      shelves > 0 &&
      uprights > shelves * rules.max_uprights_vs_shelves_ratio + 2
    ) {
      warnings.push(
        `Takeoff guard: "${room}" has ${uprights} uprights vs ${shelves} shelves (ratio limit ${rules.max_uprights_vs_shelves_ratio}) - verify not double-counting elevations.`,
      );
    }

    // Clothes tubes per open span
    if (spanMm >= 800 && tubes > 0) {
      const openSpans = Math.max(1, Math.round(spanMm / 1000));
      const maxTubes = openSpans * rules.max_clothes_tubes_per_open_span;
      if (tubes > maxTubes) {
        warnings.push(
          `Takeoff guard: "${room}" has ${tubes} clothes tubes for ~${openSpans}m span (limit ${maxTubes}) - verify rods.`,
        );
      }
    } else if (tubes > 4 && shelves > 0 && tubes > shelves) {
      warnings.push(
        `Takeoff guard: "${room}" has ${tubes} clothes tubes vs ${shelves} shelves - verify rod count.`,
      );
    }

    // Shelf spacing when heights present
    const shelfHeights = lines
      .filter((l) => isShelf((l.product_code || "").toUpperCase()) && typeof l.h === "number")
      .map((l) => l.h as number)
      .sort((a, b) => a - b);
    for (let i = 1; i < shelfHeights.length; i++) {
      const gap = shelfHeights[i] - shelfHeights[i - 1];
      if (gap > 0 && gap < rules.min_shelf_spacing_mm) {
        warnings.push(
          `Takeoff guard: "${room}" shelf heights ${shelfHeights[i - 1]}→${shelfHeights[i]}mm gap ${gap}mm < ${rules.min_shelf_spacing_mm}mm - verify duplicate shelves.`,
        );
        break;
      }
    }
  }

  // Unmerged Elevation A / B for same bedroom
  for (const [bedKey, rooms] of bedroomGroups) {
    const elevSplits = rooms.filter(looksLikeElevationSplit);
    if (elevSplits.length >= 2) {
      warnings.push(
        `Takeoff guard: "${bedKey}" appears as separate elevations (${elevSplits.join("; ")}) - merge Elevation A+B into one closet before pricing (Bed3-class error).`,
      );
    }
  }

  return warnings;
}
