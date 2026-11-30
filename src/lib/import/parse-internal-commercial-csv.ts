/**
 * Parse Muretti Internal proposal Sheet1-style CSV (Anne commercial).
 */

import {
  ANNE_INTERNAL_LIST_EUR,
  matchAnneRoomKey,
  toCustomerUsd,
  type VendorKind,
} from "@/data/commercial-rules";

export interface InternalCommercialRoom {
  label: string;
  room_key: string | null;
  list_eur: number;
  client_usd: number;
  vendor: VendorKind;
}

export interface InternalCommercialParsed {
  eur_to_usd: number;
  rooms: InternalCommercialRoom[];
  warnings: string[];
}

function num(raw: string | undefined): number | null {
  if (!raw) return null;
  const t = raw.replace(/[$\s]/g, "").replace(/"/g, "").replace(/,/g, "");
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseInternalCommercialCsv(csv: string): InternalCommercialParsed {
  const warnings: string[] = [];
  const rows = csv.split(/\r?\n/).map((l) => l.split(","));
  let eur_to_usd = 2.35;

  // Row with EUR TO $ often has 2.35 in early columns
  for (const row of rows.slice(0, 5)) {
    for (const cell of row) {
      if (cell.trim() === "2.35" || cell.trim() === "2,35") {
        eur_to_usd = 2.35;
      }
    }
  }

  const rooms: InternalCommercialRoom[] = [];
  const seen = new Set<string>();

  for (const row of rows) {
    const label = (row[0] || "").trim();
    if (!label) continue;
    const upper = label.toUpperCase();
    if (!upper.includes("MOBILSTELLA") && !upper.includes("LAUNDRY") && !upper.includes("DALLAGNESE")) {
      continue;
    }

    const key = matchAnneRoomKey(label);
    let list_eur: number | null = null;
    let client_usd: number | null = null;
    let vendor: VendorKind = "mobilstella";

    if (upper.includes("DALLAGNESE")) {
      vendor = "dallagnese";
      // Clean CSV: label, list_eur, usa - OR legacy sheet with sparse columns
      list_eur = num(row[1]) ?? num(row[3]);
      client_usd = num(row[2]) ?? num(row[4]);
      if (list_eur == null || client_usd == null) {
        const nums = row.map((c) => num(c)).filter((n): n is number => n != null);
        if (nums.length >= 2) {
          list_eur = list_eur ?? nums[nums.length - 2];
          client_usd = client_usd ?? nums[nums.length - 1];
        }
      }
    } else if (upper.includes("LAUNDRY")) {
      vendor = "mittel";
      list_eur = num(row[1]);
      client_usd = num(row[2]);
    } else {
      // Mobilstella: label, list_eur, usa
      list_eur = num(row[1]);
      client_usd = num(row[2]);
    }

    if (key && ANNE_INTERNAL_LIST_EUR[key]) {
      // Prefer locked Anne Internal numbers for 100% billing match
      list_eur = ANNE_INTERNAL_LIST_EUR[key].list_eur;
      client_usd = ANNE_INTERNAL_LIST_EUR[key].client_usd;
      vendor = ANNE_INTERNAL_LIST_EUR[key].vendor;
    }

    if (list_eur == null) continue;
    if (client_usd == null) client_usd = toCustomerUsd(list_eur, vendor);

    const dedupe = key || label;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);

    rooms.push({
      label,
      room_key: key,
      list_eur,
      client_usd,
      vendor,
    });
  }

  if (rooms.length === 0) {
    warnings.push("No Mobilstella/Laundry/Dallagnese rooms found in commercial CSV");
  }

  return { eur_to_usd, rooms, warnings };
}
