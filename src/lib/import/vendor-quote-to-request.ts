import {
  ANNE_INSTALL_USD,
  ANNE_INTERNAL_LIST_EUR,
  matchAnneRoomKey,
  type VendorKind,
} from "@/data/commercial-rules";
import type { EstimateLineInput, EstimateRequest } from "@/lib/types";
import type { ItalyQuoteParsed } from "@/lib/import/parse-italy-mobilstella";
import type { InternalCommercialParsed } from "@/lib/import/parse-internal-commercial-csv";

export type VendorImportMode =
  /** One billing line per room using list EUR (Internal or Italy PUBLIC). */
  | "room_billing"
  /** SKU BOM lines with per-line list EUR. */
  | "bom_lines";

export interface VendorImportOptions {
  project_name?: string;
  mode: VendorImportMode;
  /** Prefer saved room-package list EUR when room name matches. */
  use_anne_internal_list: boolean;
  include_install: boolean;
  include_dallagnese: boolean;
  /** Target catalog (Mobilstella Italy/ECAD paths always use KREO). */
  price_list_id?: "mobilstella-kreo-2026" | "scenika-2023-10";
}

function lineId(i: number): string {
  return `L${String(i).padStart(2, "0")}`;
}

export function italyQuotesToRequest(
  quotes: ItalyQuoteParsed[],
  options: VendorImportOptions,
): { request: EstimateRequest; warnings: string[] } {
  const warnings: string[] = [];
  const lines: EstimateLineInput[] = [];
  let n = 1;

  for (const q of quotes) {
    warnings.push(...q.warnings.map((w) => `${q.reference}: ${w}`));
    const roomKey = matchAnneRoomKey(q.reference);
    const roomLabel =
      (roomKey && ANNE_INTERNAL_LIST_EUR[roomKey]?.label) || q.reference;

    if (options.mode === "room_billing") {
      let listEur = q.public_price_eur;
      let vendor: VendorKind = "mobilstella";
      let code = `ITALY-${(roomKey || "ROOM").toUpperCase()}`;

      if (options.use_anne_internal_list && roomKey && ANNE_INTERNAL_LIST_EUR[roomKey]) {
        const anne = ANNE_INTERNAL_LIST_EUR[roomKey];
        listEur = anne.list_eur;
        vendor = anne.vendor;
        code =
          roomKey === "laundry"
            ? "ANNE-LAUNDRY-MITTEL"
            : roomKey === "foyer"
              ? "ANNE-FOYER-MEL"
              : roomKey === "linen"
                ? "ANNE-LINEN-MEL"
                : roomKey === "bed2"
                  ? "ANNE-BED2-MEL"
                  : roomKey === "bed3"
                    ? "ANNE-BED3-MEL"
                    : roomKey === "bed4"
                      ? "ANNE-BED4-MEL"
                      : code;
        warnings.push(
          `${q.reference}: using saved room-package list EUR ${listEur} (Italy PUBLIC was ${q.public_price_eur})`,
        );
      }

      if (listEur == null) {
        warnings.push(`${q.reference}: skipped room billing - no list EUR`);
        continue;
      }

      lines.push({
        line_id: lineId(n++),
        room: roomLabel,
        role: "product_code",
        quantity: 1,
        product_code: code,
        list_price_eur: listEur,
        vendor,
        finish: "melamine",
        notes: `Billing room total | Italy PUBLIC ${q.public_price_eur ?? "-"} NET ${q.net_price_eur ?? "-"} ${q.discount_note ?? ""}`.trim(),
      });
      continue;
    }

    // BOM mode
    for (const item of q.lines) {
      if (item.list_eur == null) continue;
      lines.push({
        line_id: lineId(n++),
        room: roomLabel,
        role: "product_code",
        quantity: item.quantity,
        product_code: item.code,
        list_price_eur: item.list_eur,
        vendor: "mobilstella",
        finish: "melamine",
        notes: item.description,
      });
    }
  }

  if (options.include_install) {
    // install added via request flag
  }

  if (lines.length === 0) {
    throw new Error("No billable lines from Italy quotes");
  }

  const request: EstimateRequest = {
    schema_version: "1.0",
    project_name: options.project_name || "Vendor quote import",
    price_list_id: options.price_list_id || "mobilstella-kreo-2026",
    measurement_unit: "mm",
    measurement_basis: "panel",
    system: "with_panels",
    finish: "melamine",
    currency_display: "USD",
    commercial_profile_id: "muretti-anne-2026",
    include_install: options.include_install,
    install_usd: options.include_install ? ANNE_INSTALL_USD : undefined,
    lines,
  };

  return { request, warnings };
}

export function internalCommercialToRequest(
  parsed: InternalCommercialParsed,
  options: Omit<VendorImportOptions, "mode" | "use_anne_internal_list">,
): { request: EstimateRequest; warnings: string[] } {
  const warnings = [...parsed.warnings];
  const lines: EstimateLineInput[] = [];
  let n = 1;

  for (const room of parsed.rooms) {
    if (
      !options.include_dallagnese &&
      (room.vendor === "dallagnese" || room.room_key === "her" || room.room_key === "his")
    ) {
      continue;
    }

    const code =
      room.room_key === "foyer"
        ? "ANNE-FOYER-MEL"
        : room.room_key === "linen"
          ? "ANNE-LINEN-MEL"
          : room.room_key === "bed2"
            ? "ANNE-BED2-MEL"
            : room.room_key === "bed3"
              ? "ANNE-BED3-MEL"
              : room.room_key === "bed4"
                ? "ANNE-BED4-MEL"
                : room.room_key === "laundry"
                  ? "ANNE-LAUNDRY-MITTEL"
                  : room.room_key === "her"
                    ? "ANNE-HER-DALL"
                    : room.room_key === "his"
                      ? "ANNE-HIS-DALL"
                      : `COMM-${n}`;

    const roomName =
      (room.room_key && ANNE_INTERNAL_LIST_EUR[room.room_key]?.label) ||
      room.label;

    lines.push({
      line_id: lineId(n++),
      room: roomName,
      role: "product_code",
      quantity: 1,
      product_code: code,
      list_price_eur: room.list_eur,
      vendor: room.vendor,
      finish: room.vendor === "dallagnese" ? "lacquered" : "melamine",
      notes: `Internal proposal list EUR ${room.list_eur} -> sold $${room.client_usd}`,
    });
  }

  if (lines.length === 0) {
    throw new Error("No rooms imported from Internal commercial CSV");
  }

  return {
    request: {
      schema_version: "1.0",
      project_name: options.project_name || "Room price import",
      price_list_id: options.price_list_id || "mobilstella-kreo-2026",
      measurement_unit: "mm",
      measurement_basis: "panel",
      system: "with_panels",
      finish: "melamine",
      currency_display: "USD",
      commercial_profile_id: "muretti-anne-2026",
      include_install: options.include_install,
      install_usd: options.include_install ? ANNE_INSTALL_USD : undefined,
      lines,
    },
    warnings,
  };
}
