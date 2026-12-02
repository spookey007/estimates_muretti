/** Finish groups from the KITCHEN sheet. Group 1 is the column the workbook rollup uses. */
export const PRICE_GROUPS: { id: string; label: string }[] = [
  { id: "1", label: "1 · 18 mm slab wood-grain melamine" },
  { id: "1A", label: "1A · 22 mm slab wood-grain melamine" },
  { id: "2", label: "2 · 22 mm J-pull melamine" },
  { id: "3", label: "3 · 18 mm white glossy thermo foil" },
  { id: "4", label: "4 · 19 mm standard veneer, matt" },
  { id: "4A", label: "4A · 22 mm standard veneer, matt" },
  { id: "5", label: "5 · 22 mm J-pull veneer" },
  { id: "6", label: "6 · shaker veneer" },
  { id: "7", label: "7 · 18 mm white glossy lacquer" },
  { id: "7A", label: "7A · 22 mm white glossy lacquer" },
  { id: "8", label: "8 · 22 mm J-pull white glossy lacquer" },
];

export function priceGroups(): string[] {
  return PRICE_GROUPS.map((group) => group.id);
}
