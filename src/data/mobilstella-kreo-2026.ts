/**
 * Mobilstella KREO price list - calibrated from Anne Benissan (May 2026).
 *
 * Commercial rule (Internal proposal 05/01/2026):
 *   customer_usd = list_eur * EUR_TO_USD  (Mobilstella melamine ? 2.35)
 *
 * Room packages use the Internal proposal PRICELIST EUR so software totals
 * match the sold client proposal. Product codes use Italy public unit prices.
 */

export const PRICE_LIST_ID = "mobilstella-kreo-2026";
export const PRICE_LIST_LABEL = "Mobilstella";
export const CURRENCY = "EUR";

/** Muretti USA sell multiplier for Mobilstella melamine list EUR. */
export const EUR_TO_USD = 2.35;

/** Dealer stack from Italy proformas (public ? net). */
export const DEALER_DISCOUNT_STACK = [0.45, 0.05] as const;

export type MobilstellaFinish = "melamine" | "lacquered";

export interface MobilstellaPriceEntry {
  code: string;
  description: string;
  /** List / public EUR (excl. VAT). */
  melamine: number;
  lacquered: number;
}

/** Anne sold room packages - Internal proposal PRICELIST EUR ? client USD. */
export const ANNE_ROOM_PACKAGES: Record<
  string,
  MobilstellaPriceEntry & {
    room: string;
    client_usd: number;
    italy_public_eur?: number;
    italy_net_eur?: number;
    ecad_eur?: number;
  }
> = {
  "ANNE-FOYER-MEL": {
    code: "ANNE-FOYER-MEL",
    description: "Anne Benissan - Foyer closet (Mobilstella KREO melamine package)",
    room: "Foyer",
    melamine: 1882,
    lacquered: 1882,
    client_usd: 4423,
    italy_public_eur: 1829.82,
    italy_net_eur: 956.08,
    ecad_eur: 1733.54,
  },
  "ANNE-LINEN-MEL": {
    code: "ANNE-LINEN-MEL",
    description: "Anne Benissan - Linen closet (Mobilstella KREO melamine package)",
    room: "Linen Closet",
    melamine: 2408,
    lacquered: 2408,
    client_usd: 5659,
    italy_public_eur: 1762.03,
    italy_net_eur: 920.66,
    ecad_eur: 1897.7,
  },
  "ANNE-BED2-MEL": {
    code: "ANNE-BED2-MEL",
    description: "Anne Benissan - Bedroom 2 closet (Mobilstella KREO melamine package)",
    room: "Closet Bedroom 2",
    melamine: 1300,
    lacquered: 1300,
    client_usd: 3055,
    italy_public_eur: 1112.82,
    italy_net_eur: 581.45,
  },
  "ANNE-BED3-MEL": {
    code: "ANNE-BED3-MEL",
    description: "Anne Benissan - Bedroom 3 closet (Mobilstella KREO melamine package)",
    room: "Closet Bedroom 3",
    melamine: 4716,
    lacquered: 4716,
    client_usd: 11083,
    italy_public_eur: 4762.44,
    italy_net_eur: 2488.37,
    ecad_eur: 4195.37,
  },
  "ANNE-BED4-MEL": {
    code: "ANNE-BED4-MEL",
    description: "Anne Benissan - Bedroom 4 closet (Mobilstella KREO melamine package)",
    room: "Closet Bedroom 4",
    melamine: 3433,
    lacquered: 3433,
    client_usd: 8068,
    italy_public_eur: 3021.08,
    italy_net_eur: 1578.51,
    ecad_eur: 2875.8,
  },
  /** Mittel laundry - Internal uses 1.20x (not 2.35). Stored as USA-ready list via 2033 EUR. */
  "ANNE-LAUNDRY-MITTEL": {
    code: "ANNE-LAUNDRY-MITTEL",
    description: "Anne Benissan - Laundry room panels (Mittel melamine package)",
    room: "Laundry Room",
    melamine: 2033,
    lacquered: 2033,
    client_usd: 2440,
  },
  "ANNE-HER-DALL": {
    code: "ANNE-HER-DALL",
    description: "Anne Benissan - Her Closet (Dallagnese lacquer package)",
    room: "Her Closet",
    melamine: 8624,
    lacquered: 8624,
    client_usd: 20266,
  },
  "ANNE-HIS-DALL": {
    code: "ANNE-HIS-DALL",
    description: "Anne Benissan - His Closet (Dallagnese lacquer package)",
    room: "His Closet",
    melamine: 8950,
    lacquered: 8950,
    client_usd: 21033,
  },
};

/** Common KREO unit prices from Italy Anne proformas (public EUR). */
export const PRODUCT_BY_CODE: Record<string, MobilstellaPriceEntry> = {
  JS11I4X0: {
    code: "JS11I4X0",
    description: "Back panel KREO W-clips",
    melamine: 162,
    lacquered: 162,
  },
  JS11I6X0: {
    code: "JS11I6X0",
    description: "Back panel KREO W-clips (wide)",
    melamine: 206,
    lacquered: 206,
  },
  "0A11TX00": {
    code: "0A11TX00",
    description: "Cut surcharge",
    melamine: 30,
    lacquered: 30,
  },
  JSP131X3: {
    code: "JSP131X3",
    description: "KREO LH lateral upright",
    melamine: 64,
    lacquered: 64,
  },
  JSP131X1: {
    code: "JSP131X1",
    description: "KREO RH lateral upright",
    melamine: 64,
    lacquered: 64,
  },
  JSP13AX0: {
    code: "JSP13AX0",
    description: "Upright KREO",
    melamine: 85,
    lacquered: 85,
  },
  JSP13AT0: {
    code: "JSP13AT0",
    description: "Upright KREO (alt)",
    melamine: 80,
    lacquered: 80,
  },
  JS91MC40: {
    code: "JS91MC40",
    description: "Shelf KREO",
    melamine: 31,
    lacquered: 31,
  },
  JS91MC60: {
    code: "JS91MC60",
    description: "Shelf KREO (wide)",
    melamine: 41,
    lacquered: 41,
  },
  JSP511C3: {
    code: "JSP511C3",
    description: "Brackets KREO LH + junction",
    melamine: 35,
    lacquered: 35,
  },
  JSP511C1: {
    code: "JSP511C1",
    description: "Brackets KREO RH + junction",
    melamine: 35,
    lacquered: 35,
  },
  JSP511C0: {
    code: "JSP511C0",
    description: "Brackets KREO + junction",
    melamine: 50,
    lacquered: 50,
  },
  YP3QB140: {
    code: "YP3QB140",
    description: "Dynamo clothes hang rack + support",
    melamine: 35,
    lacquered: 35,
  },
  YP3QB160: {
    code: "YP3QB160",
    description: "Dynamo clothes hang rack + support (wide)",
    melamine: 38,
    lacquered: 38,
  },
  YX37F3C0: {
    code: "YX37F3C0",
    description: "Lamp Y.03 L1000",
    melamine: 86,
    lacquered: 86,
  },
  YXD171C0: {
    code: "YXD171C0",
    description: "Power kit Z.01 60W",
    melamine: 62,
    lacquered: 62,
  },
  YX951100: {
    code: "YX951100",
    description: "Motion sensor Z.07",
    melamine: 84,
    lacquered: 84,
  },
  CI1VMCZ0: {
    code: "CI1VMCZ0",
    description: "Footboard by LM th.32",
    melamine: 82.8,
    lacquered: 82.8,
  },
  CAZZMZZ0: {
    code: "CAZZMZZ0",
    description: "Generic panel SM",
    melamine: 63.01,
    lacquered: 63.01,
  },
  "300000": {
    code: "300000",
    description: "Special article / packing",
    melamine: 40,
    lacquered: 40,
  },
};

for (const pkg of Object.values(ANNE_ROOM_PACKAGES)) {
  PRODUCT_BY_CODE[pkg.code] = {
    code: pkg.code,
    description: pkg.description,
    melamine: pkg.melamine,
    lacquered: pkg.lacquered,
  };
}

export function lookupMobilstellaCode(code: string): MobilstellaPriceEntry | undefined {
  const key = code.trim().toUpperCase();
  return PRODUCT_BY_CODE[key] ?? ANNE_ROOM_PACKAGES[key];
}

/** Sell multiplier for a catalog code (laundry Mittel uses 1.20). */
export function sellMultiplierForCode(code: string): number {
  const key = code.trim().toUpperCase();
  if (key === "ANNE-LAUNDRY-MITTEL") return 1.2;
  if (key === "ANNE-HER-DALL" || key === "ANNE-HIS-DALL") return EUR_TO_USD;
  if (key.startsWith("ANNE-") || key in ANNE_ROOM_PACKAGES) return EUR_TO_USD;
  return EUR_TO_USD;
}

export function toCustomerUsd(listEur: number, multiplier = EUR_TO_USD): number {
  return Math.round(listEur * multiplier * 100) / 100;
}

/** Anne sold millwork targets (client proposal 05/01/2026). */
export const ANNE_CLIENT_TARGETS = {
  project: "Anne Benissan Residence - Closets & Laundry",
  proposal_date: "2026-05-01",
  mobilstella_rooms_usd: {
    foyer: 4423,
    linen: 5659,
    bedroom2: 3055,
    bedroom3: 11083,
    bedroom4: 8068,
  },
  dallagnese_usd: { her: 20266, his: 21033 },
  laundry_usd: 2440,
  millwork_total_usd: 76027,
  installation_usd: 21822,
  grand_total_usd: 97849,
  eur_to_usd_mobilstella: EUR_TO_USD,
  eur_to_usd_mittel_laundry: 1.2,
} as const;
