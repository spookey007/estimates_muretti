/**
 * Muretti USA commercial billing rules (from Anne Benissan Internal proposal 05/01/2026).
 * customer_usd = round(list_eur * multiplier)
 */

export type VendorKind = "mobilstella" | "mittel" | "dallagnese" | "other";

export interface CommercialProfile {
  id: string;
  label: string;
  /** Mobilstella melamine list EUR -> customer USD */
  mobilstella_eur_to_usd: number;
  /** Mittel laundry list EUR -> customer USD */
  mittel_eur_to_usd: number;
  /** Default Dallagnese lacquer list EUR -> customer USD (when not given USA already) */
  dallagnese_eur_to_usd: number;
  /** Round customer USD to nearest dollar (Anne proposal style). */
  round_customer_usd: boolean;
}

export const DEFAULT_COMMERCIAL_PROFILE: CommercialProfile = {
  id: "muretti-anne-2026",
  label: "Muretti USA (Anne 2026 Internal)",
  mobilstella_eur_to_usd: 2.35,
  mittel_eur_to_usd: 1.2,
  dallagnese_eur_to_usd: 2.35,
  round_customer_usd: true,
};

/** Anne Internal proposal PRICELIST EUR by room key (sold billing list). */
export const ANNE_INTERNAL_LIST_EUR: Record<
  string,
  { list_eur: number; client_usd: number; vendor: VendorKind; label: string }
> = {
  foyer: {
    list_eur: 1882,
    client_usd: 4423,
    vendor: "mobilstella",
    label: "Foyer (Mobilstella)",
  },
  linen: {
    list_eur: 2408,
    client_usd: 5659,
    vendor: "mobilstella",
    label: "Linen Closet (Mobilstella)",
  },
  bed2: {
    list_eur: 1300,
    client_usd: 3055,
    vendor: "mobilstella",
    label: "Closet Bedroom 2 (Mobilstella)",
  },
  bed3: {
    list_eur: 4716,
    client_usd: 11083,
    vendor: "mobilstella",
    label: "Closet Bedroom 3 (Mobilstella)",
  },
  bed4: {
    list_eur: 3433,
    client_usd: 8068,
    vendor: "mobilstella",
    label: "Closet Bedroom 4 (Mobilstella)",
  },
  laundry: {
    list_eur: 2033,
    client_usd: 2440,
    vendor: "mittel",
    label: "Laundry Room Panels (Mittel)",
  },
  her: {
    list_eur: 8624,
    client_usd: 20266,
    vendor: "dallagnese",
    label: "Her Closet (Dallagnese)",
  },
  his: {
    list_eur: 8950,
    client_usd: 21033,
    vendor: "dallagnese",
    label: "His Closet (Dallagnese)",
  },
};

export const ANNE_INSTALL_USD = 21822;

export function multiplierForVendor(
  vendor: VendorKind,
  profile: CommercialProfile = DEFAULT_COMMERCIAL_PROFILE,
): number {
  switch (vendor) {
    case "mittel":
      return profile.mittel_eur_to_usd;
    case "dallagnese":
      return profile.dallagnese_eur_to_usd;
    case "mobilstella":
    default:
      return profile.mobilstella_eur_to_usd;
  }
}

export function toCustomerUsd(
  listEur: number,
  vendor: VendorKind = "mobilstella",
  profile: CommercialProfile = DEFAULT_COMMERCIAL_PROFILE,
): number {
  const mult = multiplierForVendor(vendor, profile);
  const raw = listEur * mult;
  return profile.round_customer_usd ? Math.round(raw) : Math.round(raw * 100) / 100;
}

/** Map free-text room / Italy reference to Anne Internal billing key. */
export function matchAnneRoomKey(text: string): string | null {
  const t = text.toLowerCase().replace(/\s+/g, " ").trim();
  if (t.includes("laundry")) return "laundry";
  if (t.includes("linen")) return "linen";
  if (t.includes("foyer")) return "foyer";
  // Prefer explicit closet labels to avoid false hits on "her/his" elsewhere
  if (
    t.includes("her closet") ||
    /^her\b/.test(t) ||
    (t.includes("dallagnese") && t.includes("her"))
  ) {
    return "her";
  }
  if (
    t.includes("his closet") ||
    /^his\b/.test(t) ||
    (t.includes("dallagnese") && t.includes("his"))
  ) {
    return "his";
  }
  if (
    t.includes("#2") ||
    t.includes("bed 2") ||
    t.includes("bedroom 2") ||
    t.includes("bed2") ||
    t.includes("closet bed 2")
  ) {
    return "bed2";
  }
  if (
    t.includes("#3") ||
    t.includes("bed 3") ||
    t.includes("bedroom 3") ||
    t.includes("bed3") ||
    t.includes("closet bed 3")
  ) {
    return "bed3";
  }
  if (
    t.includes("#4") ||
    t.includes("bed 4") ||
    t.includes("bedroom 4") ||
    t.includes("bed4") ||
    t.includes("closet bed 4")
  ) {
    return "bed4";
  }
  return null;
}

export function anneMobilstellaLaundryTotalUsd(): number {
  return (
    ANNE_INTERNAL_LIST_EUR.foyer.client_usd +
    ANNE_INTERNAL_LIST_EUR.linen.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed2.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed3.client_usd +
    ANNE_INTERNAL_LIST_EUR.bed4.client_usd +
    ANNE_INTERNAL_LIST_EUR.laundry.client_usd
  );
}
