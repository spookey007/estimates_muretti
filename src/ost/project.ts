import { presetScale, SCALE_PRESETS } from "@/takeoff/geometry";
import {
  BASE_VIEW,
  defaultUnit,
  type Bid,
  type BidArea,
  type ChildBid,
  type ChildKind,
  type Condition,
  type ConditionStyle,
  type Layer,
  type PageScale,
  type PlanPage,
  type ShapeName,
  type UnitSystem,
} from "@/ost/types";

export function newId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return crypto.randomUUID();
  return `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function defaultScale(system: UnitSystem): PageScale {
  if (system === "metric") {
    const preset = SCALE_PRESETS.find((item) => item.id === "m-1-100");
    return {
      label: preset?.label ?? "1:100",
      style: "metric",
      pointsPerUnit: preset?.pointsPerUnit ?? 1,
      verified: false,
    };
  }
  const preset = presetScale("imp-1-4");
  return {
    label: '1/4" = 1\'-0"',
    style: "architectural",
    pointsPerUnit: preset?.pointsPerUnit ?? 18,
    verified: false,
  };
}

export function blankPage(system: UnitSystem, index: number): PlanPage {
  return {
    id: newId(),
    name: `Sheet ${index}`,
    sheet: `A${index}`,
    width: 36 * 72,
    height: 24 * 72,
    pdfPageIndex: null,
    scale: defaultScale(system),
    areaId: "",
    folder: "",
    repeats: 1,
    repeatAreaIds: [],
    overlayPageId: "",
    pageSize: "",
  };
}

export const PAGE_SIZES: { id: string; width: number; height: number }[] = [
  { id: "Letter", width: 8.5 * 72, height: 11 * 72 },
  { id: "Tabloid", width: 11 * 72, height: 17 * 72 },
  { id: "Arch C", width: 18 * 72, height: 24 * 72 },
  { id: "Arch D", width: 24 * 72, height: 36 * 72 },
  { id: "Arch E", width: 36 * 72, height: 48 * 72 },
];

function layer(name: string, color: string, system = false): Layer {
  return { id: newId(), name, color, visible: true, locked: false, system };
}

function condition(partial: Partial<Condition> & Pick<Condition, "style" | "name" | "layerId">, system: UnitSystem): Condition {
  const style = partial.style;
  const quantity1 = partial.quantity1 ?? (style === "area" ? "area" : style === "linear" ? "length" : "count");
  const dim1 = quantity1 === "length" ? "length" : quantity1 === "area" || quantity1.startsWith("area") ? "area" : quantity1 === "volume" ? "volume" : "count";
  return {
    id: newId(),
    type: partial.type ?? "General",
    folder: "",
    number: partial.number ?? "",
    color: partial.color ?? "#2563eb",
    pattern: "solid",
    patternSpacing: 8,
    notes: "",
    height: partial.height ?? (system === "metric" ? 2.4 : 8),
    thickness: partial.thickness ?? 0,
    slopeRise: 0,
    slopeRun: 12,
    quantity1,
    quantity2: partial.quantity2 ?? "",
    quantity3: "",
    unit1: defaultUnit(dim1 === "count" && quantity1 === "length" ? "length" : dim1, system),
    unit2: partial.unit2 ?? defaultUnit(partial.quantity2 === "volume" ? "volume" : partial.quantity2?.includes("area") || partial.quantity2 === "shapeArea" ? "area" : "count", system),
    unit3: defaultUnit("count", system),
    roundTo: 0,
    dropLength: 0,
    manualLength: false,
    connect: false,
    connectTolerance: system === "metric" ? 0.15 : 0.5,
    trim: false,
    curved: false,
    grid: partial.grid ?? false,
    tileW: partial.tileW ?? (system === "metric" ? 0.6 : 2),
    tileH: partial.tileH ?? (system === "metric" ? 1.2 : 4),
    gap: 0,
    shape: partial.shape ?? "rectangle",
    shapeW: partial.shapeW ?? (system === "metric" ? 0.9 : 3),
    shapeH: partial.shapeH ?? (system === "metric" ? 2.1 : 7),
    parentConditionId: "",
    backoutFromParent: partial.backoutFromParent ?? false,
    snapToGrid: false,
    priceMaterial: 0,
    priceLabor: 0,
    priceSub: 0,
    manualQty1: null,
    excelCell: "",
    ...partial,
    style,
    name: partial.name,
    layerId: partial.layerId,
  };
}

export function createBid(name = "New bid", system: UnitSystem = "imperial"): Bid {
  const takeoff = layer("Takeoff", "#2563eb", true);
  const annotation = layer("Annotation", "#e11d48", true);
  const zones = layer("Zones", "#7c3aed", true);
  const arch = layer("Architectural", "#0f766e");
  const stamp = nowIso();
  const wall = condition(
    {
      style: "linear",
      name: system === "metric" ? "Wall 2.4 m" : "Wall 8'-0\"",
      type: "Walls",
      layerId: arch.id,
      color: "#0f766e",
      number: "1",
      quantity2: "areaBothSides",
      unit2: defaultUnit("area", system),
      height: system === "metric" ? 2.4 : 8,
      thickness: system === "metric" ? 0.15 : 0.5,
    },
    system,
  );
  const floor = condition(
    {
      style: "area",
      name: "Floor slab",
      type: "Floors",
      layerId: arch.id,
      color: "#b45309",
      number: "2",
      quantity2: "perimeter",
      unit2: defaultUnit("length", system),
      thickness: system === "metric" ? 0.15 : 4 / 12,
      height: 0,
    },
    system,
  );
  const ceiling = condition(
    {
      style: "area",
      name: "ACT ceiling 2x4",
      type: "Ceilings",
      layerId: arch.id,
      color: "#1d4ed8",
      number: "3",
      grid: true,
      quantity1: "area",
      quantity2: "tileCountAverage",
      quantity3: "tileCountVisible",
      unit2: "EA",
      unit3: "EA",
      tileW: system === "metric" ? 0.6 : 2,
      tileH: system === "metric" ? 1.2 : 4,
    },
    system,
  );
  const door = condition(
    {
      style: "count",
      name: "Door",
      type: "Openings",
      layerId: arch.id,
      color: "#be123c",
      number: "4",
      shape: "rectangle",
      shapeW: system === "metric" ? 0.9 : 3,
      shapeH: system === "metric" ? 2.1 : 7,
      quantity2: "shapeArea",
      unit2: defaultUnit("area", system),
    },
    system,
  );
  const windowAttachment = condition(
    {
      style: "attachment",
      name: "Window",
      type: "Openings",
      layerId: arch.id,
      color: "#0369a1",
      number: "5",
      shape: "window1" as ShapeName,
      shapeW: system === "metric" ? 1.2 : 4,
      shapeH: system === "metric" ? 1.2 : 4,
      quantity1: "count",
      quantity2: "shapeArea",
      unit2: defaultUnit("area", system),
      backoutFromParent: true,
      parentConditionId: wall.id,
    },
    system,
  );
  return {
    id: newId(),
    name,
    jobNo: "",
    estimator: "",
    client: "",
    location: "",
    bidDate: stamp.slice(0, 10),
    dueDate: "",
    notes: "",
    currency: "USD",
    markupPercent: 0,
    decimals: 2,
    unitSystem: system,
    typicals: "none",
    planFileName: "",
    statusId: "bidding",
    estimatorId: "",
    excelSheet: "",
    createdAt: stamp,
    updatedAt: stamp,
    pages: [blankPage(system, 1)],
    layers: [takeoff, annotation, zones, arch],
    conditions: [wall, floor, ceiling, door, windowAttachment],
    objects: [],
    zones: [],
    areas: [],
    typicalAreas: [],
    typicalGroups: [],
    annotations: [],
    comments: [],
    children: [],
  };
}

export function cloneCondition(source: Condition, name?: string): Condition {
  return { ...structuredClone(source), id: newId(), name: name ?? `${source.name} copy` };
}

export function emptyChild(kind: ChildKind): ChildBid {
  return {
    id: newId(),
    kind,
    name: kind === "alternate" ? "Alternate" : "Change order",
    number: "",
    accepted: false,
    notes: "",
  };
}

export function areaDepth(areas: BidArea[], parentId: string | null): number {
  let depth = 0;
  let current = parentId;
  while (current) {
    depth += 1;
    current = areas.find((area) => area.id === current)?.parentId ?? null;
  }
  return depth;
}

export function viewLabel(bid: Bid, viewId: string): string {
  if (viewId === BASE_VIEW) return "Base bid";
  const child = bid.children.find((item) => item.id === viewId);
  if (!child) return "Base bid";
  return `${child.kind === "alternate" ? "Alternate" : "Change order"}: ${child.name}`;
}

export const ARCH_SCALES = [
  { label: '1/16" = 1\'-0"', pointsPerUnit: (1 / 16) * 72 },
  { label: '3/32" = 1\'-0"', pointsPerUnit: (3 / 32) * 72 },
  { label: '1/8" = 1\'-0"', pointsPerUnit: (1 / 8) * 72 },
  { label: '3/16" = 1\'-0"', pointsPerUnit: (3 / 16) * 72 },
  { label: '1/4" = 1\'-0"', pointsPerUnit: (1 / 4) * 72 },
  { label: '3/8" = 1\'-0"', pointsPerUnit: (3 / 8) * 72 },
  { label: '1/2" = 1\'-0"', pointsPerUnit: (1 / 2) * 72 },
  { label: '3/4" = 1\'-0"', pointsPerUnit: (3 / 4) * 72 },
  { label: '1" = 1\'-0"', pointsPerUnit: 72 },
  { label: '1 1/2" = 1\'-0"', pointsPerUnit: 108 },
  { label: '3" = 1\'-0"', pointsPerUnit: 216 },
];

export const CIVIL_SCALES = [10, 20, 30, 40, 50, 60, 100].map((feet) => ({
  label: `1" = ${feet}'`,
  pointsPerUnit: 72 / feet,
}));

export const METRIC_SCALES = [20, 50, 100, 200, 500].map((ratio) => ({
  label: `1:${ratio}`,
  pointsPerUnit: (1000 / ratio / 25.4) * 72,
}));

export function scaleChoices(style: PageScale["style"]): { label: string; pointsPerUnit: number }[] {
  if (style === "civil") return CIVIL_SCALES;
  if (style === "metric") return METRIC_SCALES;
  return ARCH_SCALES;
}

export function recolorCondition(style: ConditionStyle): string {
  if (style === "linear") return "#0f766e";
  if (style === "area") return "#b45309";
  if (style === "count") return "#be123c";
  return "#0369a1";
}

export function countCondition(name: string, system: UnitSystem, layerId: string, number: string, shape: ShapeName = "circle"): Condition {
  return condition(
    {
      style: "count",
      name,
      type: "Openings",
      layerId,
      color: recolorCondition("count"),
      number,
      shape,
      quantity1: "count",
    },
    system,
  );
}
