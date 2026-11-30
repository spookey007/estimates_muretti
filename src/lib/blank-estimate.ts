import type { EstimateLineInput, EstimateRequest, Finish, LineRole } from "@/lib/types";

export function nextLineId(lines: EstimateLineInput[]): string {
  const nums = lines
    .map((l) => /^L0*(\d+)$/i.exec(l.line_id)?.[1])
    .filter(Boolean)
    .map((n) => Number(n));
  const n = nums.length ? Math.max(...nums) + 1 : 1;
  return `L${String(n).padStart(2, "0")}`;
}

export function createEmptyLine(
  lineId: string,
  role: LineRole = "shelf",
  overrides?: Partial<EstimateLineInput>,
): EstimateLineInput {
  return {
    line_id: lineId,
    role,
    quantity: 1,
    depth_type: role === "shelf" || role === "shoe_rack" ? "510" : undefined,
    ...overrides,
  };
}

export function createBlankRequest(
  overrides?: Partial<EstimateRequest>,
): EstimateRequest {
  const priceListId = overrides?.price_list_id ?? "scenika-2023-10";
  const isMobilstella = priceListId === "mobilstella-kreo-2026";
  return {
    schema_version: "1.0",
    project_name: "",
    measurement_unit: "mm",
    measurement_basis: "panel",
    system: "with_panels",
    finish: "melamine",
    lines: [],
    ...overrides,
    price_list_id: priceListId,
    currency_display:
      overrides?.currency_display ?? (isMobilstella ? "USD" : "EUR"),
  };
}

/** Quick-add presets for common parts. */
export const QUICK_ADD_ROLES: { role: LineRole; label: string; defaults?: Partial<EstimateLineInput> }[] = [
  { role: "shelf", label: "+ Shelf", defaults: { l: 903, depth_type: "510", notes: "F Ripiano" } },
  { role: "back_panel", label: "+ Back panel", defaults: { h: 2187, l: 640, notes: "C Schienale" } },
  { role: "upright", label: "+ Upright", defaults: { h: 2187, notes: "A Montante" } },
  { role: "corner_upright", label: "+ Corner upright", defaults: { h: 2187, side: "dx", notes: "B Angolare" } },
  { role: "footboard", label: "+ Footboard", defaults: { l: 1500, notes: "G Pedana" } },
  { role: "mirror", label: "+ Mirror", defaults: { h: 958, l: 638 } },
  { role: "hanging_drawer", label: "+ Drawer (H)", defaults: { l: 803, drawer_variant: "3" } },
  { role: "hanging_drawer_simple", label: "+ Drawer (J)", defaults: { h: 222, l: 903, drawer_material: "wood" } },
];

/** Mobilstella quick-adds (room packages + common SKUs). */
export const MOBILSTELLA_QUICK_ADD: {
  role: LineRole;
  label: string;
  defaults?: Partial<EstimateLineInput>;
}[] = [
  {
    role: "product_code",
    label: "+ Foyer pkg",
    defaults: { product_code: "ANNE-FOYER-MEL", notes: "Anne Foyer package" },
  },
  {
    role: "product_code",
    label: "+ Linen pkg",
    defaults: { product_code: "ANNE-LINEN-MEL", notes: "Anne Linen package" },
  },
  {
    role: "product_code",
    label: "+ Bed 2 pkg",
    defaults: { product_code: "ANNE-BED2-MEL" },
  },
  {
    role: "product_code",
    label: "+ Bed 3 pkg",
    defaults: { product_code: "ANNE-BED3-MEL" },
  },
  {
    role: "product_code",
    label: "+ Bed 4 pkg",
    defaults: { product_code: "ANNE-BED4-MEL" },
  },
  {
    role: "product_code",
    label: "+ Laundry pkg",
    defaults: { product_code: "ANNE-LAUNDRY-MITTEL" },
  },
  {
    role: "product_code",
    label: "+ Shelf SKU",
    defaults: { product_code: "JS91MC40", notes: "Shelf" },
  },
  {
    role: "product_code",
    label: "+ Back panel SKU",
    defaults: { product_code: "JS11I4X0", notes: "Back panel" },
  },
];

export function quickAddRolesForPriceList(priceListId: string) {
  return priceListId === "mobilstella-kreo-2026"
    ? MOBILSTELLA_QUICK_ADD
    : QUICK_ADD_ROLES;
}

export function addLine(
  request: EstimateRequest,
  role: LineRole,
  defaults?: Partial<EstimateLineInput>,
): EstimateRequest {
  const line_id = nextLineId(request.lines);
  const finish: Finish | undefined = defaults?.finish;
  return {
    ...request,
    lines: [
      ...request.lines,
      createEmptyLine(line_id, role, {
        finish,
        ...defaults,
      }),
    ],
  };
}
