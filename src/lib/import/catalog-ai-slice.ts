/**
 * Slim catalog payload for AI matching (codes + descriptions only).
 * Prices stay server-side - the model must not invent dollars.
 */

import { PRODUCT_BY_CODE } from "@/data/mobilstella-kreo-2026";
import type { ImportPriceListId } from "@/lib/import/design-pdf-prompt";

export type CatalogAiItem = {
  code: string;
  description: string;
  kind: string;
};

export type CatalogAiSlice = {
  catalog_id: ImportPriceListId;
  catalog_label: string;
  matching_rule: string;
  items: CatalogAiItem[];
};

function guessKind(code: string, description: string): string {
  const d = description.toLowerCase();
  const c = code.toUpperCase();
  if (c.startsWith("JS11") || d.includes("back panel")) return "back_panel";
  if (c.startsWith("JSP131") || c.startsWith("JSP13A") || d.includes("upright"))
    return "upright";
  if (c.startsWith("JS91") || d.includes("shelf")) return "shelf";
  if (c.startsWith("JSP511") || d.includes("bracket")) return "bracket";
  if (c.startsWith("YP3") || d.includes("hang") || d.includes("rod"))
    return "clothes_rod";
  if (c.startsWith("YX37") || d.includes("lamp") || d.includes("led"))
    return "led";
  if (c.startsWith("YXD") || d.includes("power")) return "power";
  if (c.startsWith("CI1") || d.includes("foot")) return "footboard";
  if (c.startsWith("ANNE-")) return "room_package";
  return "other";
}

const SCENIKA_ROLES: CatalogAiItem[] = [
  { code: "upright", description: "Vertical upright / divider", kind: "upright" },
  {
    code: "corner_upright",
    description: "Corner upright Dx/Sx",
    kind: "corner_upright",
  },
  { code: "back_panel", description: "Back panel", kind: "back_panel" },
  { code: "shelf", description: "Shelf", kind: "shelf" },
  { code: "clothes_tube", description: "Clothes hanging tube / rod", kind: "rod" },
  { code: "footboard", description: "Footboard / base", kind: "footboard" },
  {
    code: "linear_filler",
    description: "Linear closing filler",
    kind: "filler",
  },
  {
    code: "corner_filler",
    description: "Corner closing filler",
    kind: "filler",
  },
  { code: "shoe_rack", description: "Shoe rack", kind: "equipment" },
  {
    code: "hanging_drawer",
    description: "Hanging drawer",
    kind: "equipment",
  },
  {
    code: "flexy_led_shelf",
    description: "Flexy LED shelf light",
    kind: "led",
  },
  { code: "flexy_power", description: "Flexy power supply", kind: "power" },
];

/** Catalog slice for the selected price list (no unit prices). */
export function buildCatalogAiSlice(
  priceListId: ImportPriceListId,
): CatalogAiSlice {
  if (priceListId === "mobilstella-kreo-2026") {
    const items: CatalogAiItem[] = Object.values(PRODUCT_BY_CODE)
      .filter((e) => !String(e.code).startsWith("ANNE-"))
      .map((e) => ({
        code: e.code,
        description: e.description.replace(/\bKREO\b/gi, "").replace(/\s+/g, " ").trim(),
        kind: guessKind(e.code, e.description),
      }));
    return {
      catalog_id: priceListId,
      catalog_label: "Mobilstella",
      matching_rule:
        "Every line must use role product_code and a code from items[]. Do not invent prices.",
      items,
    };
  }

  return {
    catalog_id: priceListId,
    catalog_label: "SCENIKA 10/2023",
    matching_rule:
      "Every line must use role from items[].code (SCENIKA structural roles). Put sizes on h/l/d. Do not invent prices.",
    items: SCENIKA_ROLES,
  };
}

export function catalogSliceJsonForPrompt(
  priceListId: ImportPriceListId,
): string {
  return JSON.stringify(buildCatalogAiSlice(priceListId), null, 2);
}
