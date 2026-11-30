/**
 * Shared Pass A room-map parsing for Anthropic + OpenAI two-pass takeoff.
 */

import type {
  DesignPdfClosetPayload,
  DesignPdfImportPayload,
} from "@/lib/import/design-pdf-types";
import { extractJsonFromModelText } from "@/lib/import/parse-design-import";

export type RoomMapRoom = { room: string; page_hint?: string };

export type RoomMapResult = {
  project_name?: string;
  rooms: RoomMapRoom[];
  warnings: string[];
  import_notes?: string;
};

export function parseRoomMap(text: string): RoomMapResult {
  const raw = extractJsonFromModelText(text) as Record<string, unknown>;
  const roomsRaw = Array.isArray(raw.rooms) ? raw.rooms : [];
  const rooms: RoomMapRoom[] = [];
  for (const r of roomsRaw) {
    if (!r || typeof r !== "object") continue;
    const o = r as Record<string, unknown>;
    const room = typeof o.room === "string" ? o.room.trim() : "";
    if (!room) continue;
    rooms.push({
      room,
      page_hint:
        typeof o.page_hint === "string" ? o.page_hint.trim() : undefined,
    });
  }
  return {
    project_name:
      typeof raw.project_name === "string" ? raw.project_name : undefined,
    rooms,
    warnings: Array.isArray(raw.warnings)
      ? raw.warnings.filter((w): w is string => typeof w === "string")
      : [],
    import_notes:
      typeof raw.import_notes === "string" ? raw.import_notes : undefined,
  };
}

export function ensureClosetsForRooms(
  payload: DesignPdfImportPayload,
  rooms: RoomMapRoom[],
): DesignPdfImportPayload {
  if (rooms.length === 0) return payload;
  const existing = new Map(
    (payload.closets || []).map((c) => [
      (c.room || "").trim().toLowerCase(),
      c,
    ]),
  );
  const closets: DesignPdfClosetPayload[] = [...(payload.closets || [])];
  for (const r of rooms) {
    const key = r.room.trim().toLowerCase();
    if (existing.has(key)) continue;
    closets.push({
      room: r.room,
      page_hint: r.page_hint,
      lines: [
        {
          role: "product_code",
          product_code: "JS91MC40",
          quantity: 1,
          notes: "Placeholder - Pass B missed this room; verify takeoff",
          confidence: "low",
        },
      ],
    });
  }
  return { ...payload, closets };
}

/** Use two-pass (room map + measured BOM) for full Mobilstella takeoff mode. */
export function shouldUseTwoPass(options: {
  settings: { price_list_id?: string; billing_mode?: string };
}): boolean {
  const priceListId = options.settings.price_list_id ?? "scenika-2023-10";
  const billingMode = options.settings.billing_mode ?? "ai_bom";
  return (
    priceListId === "mobilstella-kreo-2026" && billingMode === "ai_bom"
  );
}
