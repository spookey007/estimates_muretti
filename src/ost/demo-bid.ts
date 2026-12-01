import type { Annotation, Bid, BidArea, Condition, ConditionStyle, Layer, PlanPage, Point, TakeoffObject } from "@/ost/types";
import { BASE_VIEW, defaultUnit } from "@/ost/types";

/** Stable id so loading the demo again replaces this bid. */
export const DEMO_BID_ID = "demo-riverside-clinic";

/** 1:50. One meter is 56.69 page points. */
const PPU = 56.69;
const OX = 70;
const OY = 56;

function ft(x: number, y: number): Point {
  return { x: OX + x * PPU, y: OY + y * PPU };
}

function ring(x0: number, y0: number, x1: number, y1: number): Point[] {
  return [ft(x0, y0), ft(x1, y0), ft(x1, y1), ft(x0, y1)];
}

function path(pairs: number[][]): Point[] {
  return pairs.map(([x, y]) => ft(x, y));
}

function layer(id: string, name: string, color: string, system = false): Layer {
  return { id, name, color, visible: true, locked: false, system };
}

function condition(
  partial: Partial<Condition> & Pick<Condition, "id" | "style" | "name" | "layerId" | "number" | "type" | "folder" | "color">,
): Condition {
  const style: ConditionStyle = partial.style;
  const quantity1 = partial.quantity1 ?? (style === "area" ? "area" : style === "linear" ? "length" : "count");
  const dim1 = quantity1 === "length" ? "length" : quantity1 === "volume" ? "volume" : quantity1 === "count" ? "count" : "area";
  return {
    pattern: "solid",
    patternSpacing: 12,
    notes: "",
    height: 2.7,
    thickness: 0,
    slopeRise: 0,
    slopeRun: 12,
    quantity1,
    quantity2: "",
    quantity3: "",
    unit1: defaultUnit(dim1, "metric"),
    unit2: "EA",
    unit3: "EA",
    roundTo: 0,
    dropLength: 0,
    manualLength: false,
    connect: false,
    connectTolerance: 0.15,
    trim: false,
    curved: false,
    grid: false,
    tileW: 0.6,
    tileH: 0.6,
    gap: 0,
    shape: "rectangle",
    shapeW: 0.9,
    shapeH: 2.1,
    parentConditionId: "",
    backoutFromParent: false,
    snapToGrid: false,
    priceMaterial: 0,
    priceLabor: 0,
    priceSub: 0,
    manualQty1: null,
    excelCell: "",
    ...partial,
  };
}

function drawn(
  partial: Pick<TakeoffObject, "id" | "conditionId" | "pageId" | "points"> & Partial<TakeoffObject>,
): TakeoffObject {
  return {
    viewId: BASE_VIEW,
    areaId: "",
    backouts: [],
    parentObjectId: "",
    manualLength: null,
    bulge: 0,
    gridOffset: { x: 0, y: 0 },
    gridRotation: 0,
    negative: false,
    ai: false,
    ...partial,
  };
}

function page(partial: Pick<PlanPage, "id" | "name" | "sheet">): PlanPage {
  return {
    width: OX + 19.5 * PPU + 40,
    height: OY + 13.5 * PPU + 36,
    pdfPageIndex: null,
    scale: { label: "1:50", style: "metric", pointsPerUnit: PPU, verified: true },
    areaId: "area-house",
    folder: "Architectural",
    repeats: 1,
    repeatAreaIds: [],
    overlayPageId: "",
    pageSize: "A3",
    ...partial,
  };
}

function label(id: string, pageId: string, x: number, y: number, text: string, layerId: string): Annotation {
  return { id, pageId, viewId: BASE_VIEW, layerId, kind: "text", points: [ft(x, y)], text, color: "#1e293b", targetPageId: "" };
}

/**
 * Two-bedroom house studied from the CC0 Innerscene plan
 * (14 × 11 m, living/dining 29.9 m², kitchen 24.9 m², garage 18.9 m², height 3.60 m).
 * The original CAD file is not embedded. These rooms are traced to those published sizes.
 */
export function demoBid(): Bid {
  const takeoff = layer("layer-takeoff", "Takeoff", "#2563eb", true);
  const annotation = layer("layer-annotation", "Annotation", "#334155", true);
  const zones = layer("layer-zones", "Zones", "#7c3aed", true);
  const arch = layer("layer-arch", "Architectural", "#334155");
  const structure = layer("layer-structure", "Structural", "#b45309");
  const roofing = layer("layer-roof", "Roofing", "#9a3412");

  const exterior = condition({
    id: "cond-exterior",
    style: "linear",
    name: "Exterior wall, 2.7 m",
    number: "1",
    type: "Walls",
    folder: "06 10 00",
    layerId: arch.id,
    color: "#1e293b",
    height: 2.7,
    thickness: 0.2,
    quantity2: "areaBothSides",
    unit2: "m2",
    priceMaterial: 95,
    priceLabor: 72,
    excelCell: "C12",
    notes: "Centerline of the 14 m × 11 m house and the 3.5 m × 5.4 m garage.",
  });
  const partition = condition({
    id: "cond-partition",
    style: "linear",
    name: "Interior wall, 2.7 m",
    number: "2",
    type: "Walls",
    folder: "09 20 00",
    layerId: arch.id,
    color: "#475569",
    height: 2.7,
    thickness: 0.1,
    quantity2: "areaBothSides",
    unit2: "m2",
    priceMaterial: 42,
    priceLabor: 38,
    excelCell: "C13",
  });
  const parapet = condition({
    id: "cond-parapet",
    style: "linear",
    name: "Roof parapet, 0.9 m",
    number: "3",
    type: "Roof",
    folder: "07 50 00",
    layerId: roofing.id,
    color: "#7c2d12",
    height: 0.9,
    thickness: 0,
    quantity2: "areaSingleSide",
    unit2: "m2",
    priceMaterial: 48,
    priceLabor: 36,
    excelCell: "C14",
    notes: "The published building height is 3.60 m, which is the 2.70 m wall plus this parapet.",
  });
  const living = condition({
    id: "cond-living",
    style: "area",
    name: "Living and dining floor",
    number: "4",
    type: "Floors",
    folder: "09 64 00",
    layerId: arch.id,
    color: "#d4a574",
    priceMaterial: 46,
    priceLabor: 22,
    excelCell: "C15",
    notes: "Traced to the published 29.9 m² living and dining room.",
  });
  const kitchen = condition({
    id: "cond-kitchen",
    style: "area",
    name: "Kitchen floor",
    number: "5",
    type: "Floors",
    folder: "09 30 00",
    layerId: arch.id,
    color: "#e7d7c1",
    priceMaterial: 58,
    priceLabor: 28,
    excelCell: "C16",
    notes: "Traced to the published 24.9 m² kitchen.",
  });
  const beds = condition({
    id: "cond-beds",
    style: "area",
    name: "Bedroom floor",
    number: "6",
    type: "Floors",
    folder: "09 64 00",
    layerId: arch.id,
    color: "#e7c8a0",
    priceMaterial: 46,
    priceLabor: 22,
    excelCell: "C17",
  });
  const bath = condition({
    id: "cond-bath",
    style: "area",
    name: "Bathroom tile",
    number: "7",
    type: "Floors",
    folder: "09 30 00",
    layerId: arch.id,
    color: "#bfdbfe",
    priceMaterial: 62,
    priceLabor: 34,
    excelCell: "C18",
  });
  const garage = condition({
    id: "cond-garage",
    style: "area",
    name: "Garage slab",
    number: "8",
    type: "Floors",
    folder: "03 30 00",
    layerId: structure.id,
    color: "#a8a29e",
    thickness: 0.1,
    quantity2: "volume",
    unit2: "m3",
    priceMaterial: 38,
    priceLabor: 18,
    excelCell: "C19",
    notes: "3.5 m × 5.4 m, the published 18.9 m² garage.",
  });
  const roof = condition({
    id: "cond-roof",
    style: "area",
    name: "Flat roof membrane",
    number: "9",
    type: "Roof",
    folder: "07 50 00",
    layerId: roofing.id,
    color: "#c2410c",
    priceMaterial: 32,
    priceLabor: 18,
    excelCell: "C20",
  });
  const door = condition({
    id: "cond-door",
    style: "count",
    name: "Interior door, 0.9 m",
    number: "10",
    type: "Openings",
    folder: "08 10 00",
    layerId: arch.id,
    color: "#9f1239",
    shapeW: 0.9,
    shapeH: 2.1,
    quantity2: "shapeArea",
    unit2: "m2",
    priceMaterial: 220,
    priceLabor: 90,
    excelCell: "C21",
  });
  const entry = condition({
    id: "cond-entry",
    style: "count",
    name: "Front door, 0.9 m",
    number: "11",
    type: "Openings",
    folder: "08 10 00",
    layerId: arch.id,
    color: "#881337",
    shape: "rhDoor",
    shapeW: 0.9,
    shapeH: 2.1,
    quantity2: "shapeArea",
    unit2: "m2",
    priceMaterial: 480,
    priceLabor: 140,
    excelCell: "C22",
  });
  const overhead = condition({
    id: "cond-overhead",
    style: "count",
    name: "Garage door, 2.4 m",
    number: "12",
    type: "Openings",
    folder: "08 30 00",
    layerId: arch.id,
    color: "#44403c",
    shapeW: 2.4,
    shapeH: 2.1,
    priceMaterial: 980,
    priceLabor: 260,
    excelCell: "C23",
  });
  const windowCond = condition({
    id: "cond-window",
    style: "attachment",
    name: "Window, 1.2 m",
    number: "13",
    type: "Openings",
    folder: "08 50 00",
    layerId: arch.id,
    color: "#0369a1",
    shape: "window1",
    shapeW: 1.2,
    shapeH: 1.2,
    quantity2: "shapeArea",
    unit2: "m2",
    parentConditionId: exterior.id,
    priceMaterial: 310,
    priceLabor: 95,
    excelCell: "C24",
  });
  const terrace = condition({
    id: "cond-terrace",
    style: "area",
    name: "Side terrace",
    number: "14",
    type: "Floors",
    folder: "32 10 00",
    layerId: structure.id,
    color: "#a8a29e",
    priceMaterial: 42,
    priceLabor: 20,
    notes: "Drawn on the Side terrace alternate. It stays out of the base total until that alternate is accepted.",
  });

  const floorId = "page-floor";
  const roofId = "page-roof";
  const shell = path([[3.5, 11], [3.5, 5.4], [0, 5.4], [0, 0], [14, 0], [14, 11], [3.5, 11]]);
  const exteriorObject = drawn({
    id: "obj-exterior",
    conditionId: exterior.id,
    pageId: floorId,
    areaId: "area-house",
    points: shell,
  });
  const stamp = "2026-11-20T15:00:00.000Z";

  return {
    id: DEMO_BID_ID,
    name: "Two-bedroom house",
    jobNo: "DEMO-1400",
    estimator: "Demo estimator",
    client: "Home project",
    location: "Sample plan",
    bidDate: "2026-11-20",
    dueDate: "2026-12-18",
    notes: "Studied from the public-domain Innerscene drawing “Two-bedroom two-bath house with one-car garage” (CC0): 14 × 11 m, living/dining 29.9 m², kitchen 24.9 m², garage 18.9 m², overall height 3.60 m. The CAD file itself is not in this bid. Rooms are traced to those sizes at 1:50. Prices are sample allowances, not a quote.",
    currency: "USD",
    markupPercent: 10,
    decimals: 2,
    unitSystem: "metric",
    typicals: "none",
    planFileName: "",
    statusId: "bidding",
    estimatorId: "",
    excelSheet: "Two-bedroom house",
    createdAt: stamp,
    updatedAt: stamp,
    pages: [
      page({ id: floorId, name: "Floor plan", sheet: "A1.1" }),
      page({ id: roofId, name: "Roof plan", sheet: "A1.2" }),
    ],
    layers: [takeoff, annotation, zones, arch, structure, roofing],
    conditions: [exterior, partition, parapet, living, kitchen, beds, bath, garage, roof, door, entry, overhead, windowCond, terrace],
    objects: [
      exteriorObject,
      drawn({ id: "obj-wall-beds", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[3.5, 4], [14, 4]]) }),
      drawn({ id: "obj-wall-bed1", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[8.4, 0], [8.4, 4]]) }),
      drawn({ id: "obj-wall-bed2", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[10.4, 0], [10.4, 4]]) }),
      drawn({ id: "obj-wall-baths", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[8.4, 2], [10.4, 2]]) }),
      drawn({ id: "obj-wall-living", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[3.5, 5.46], [14, 5.46]]) }),
      drawn({ id: "obj-wall-kitchen", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[8.9, 5.46], [8.9, 11]]) }),
      drawn({ id: "obj-wall-entry", conditionId: partition.id, pageId: floorId, areaId: "area-house", points: path([[8.9, 6.12], [14, 6.12]]) }),
      drawn({ id: "obj-living", conditionId: living.id, pageId: floorId, areaId: "area-house", points: ring(3.5, 5.46, 8.9, 11) }),
      drawn({ id: "obj-kitchen", conditionId: kitchen.id, pageId: floorId, areaId: "area-house", points: ring(8.9, 6.12, 14, 11) }),
      drawn({ id: "obj-bed1", conditionId: beds.id, pageId: floorId, areaId: "area-house", points: ring(3.5, 0, 8.4, 4) }),
      drawn({ id: "obj-bed2", conditionId: beds.id, pageId: floorId, areaId: "area-house", points: ring(10.4, 0, 14, 4) }),
      drawn({ id: "obj-bath1", conditionId: bath.id, pageId: floorId, areaId: "area-house", points: ring(8.4, 0, 10.4, 2) }),
      drawn({ id: "obj-bath2", conditionId: bath.id, pageId: floorId, areaId: "area-house", points: ring(8.4, 2, 10.4, 4) }),
      drawn({ id: "obj-garage", conditionId: garage.id, pageId: floorId, areaId: "area-garage", points: ring(0, 0, 3.5, 5.4) }),
      drawn({ id: "obj-entry", conditionId: entry.id, pageId: floorId, areaId: "area-house", points: [ft(6.2, 11)] }),
      drawn({ id: "obj-door-bed1", conditionId: door.id, pageId: floorId, areaId: "area-house", points: [ft(6, 4)] }),
      drawn({ id: "obj-door-bed2", conditionId: door.id, pageId: floorId, areaId: "area-house", points: [ft(12.2, 4)] }),
      drawn({ id: "obj-door-bath", conditionId: door.id, pageId: floorId, areaId: "area-house", gridRotation: 180, points: [ft(9.4, 4)] }),
      drawn({ id: "obj-door-kitchen", conditionId: door.id, pageId: floorId, areaId: "area-house", gridRotation: 90, points: [ft(8.9, 8.5)] }),
      drawn({ id: "obj-overhead", conditionId: overhead.id, pageId: floorId, areaId: "area-garage", points: [ft(1.75, 5.4)] }),
      drawn({ id: "obj-win-bed1", conditionId: windowCond.id, pageId: floorId, areaId: "area-house", parentObjectId: exteriorObject.id, points: [ft(6, 0)] }),
      drawn({ id: "obj-win-bed2", conditionId: windowCond.id, pageId: floorId, areaId: "area-house", parentObjectId: exteriorObject.id, points: [ft(12.2, 0)] }),
      drawn({ id: "obj-win-living", conditionId: windowCond.id, pageId: floorId, areaId: "area-house", parentObjectId: exteriorObject.id, points: [ft(5.5, 11)] }),
      drawn({ id: "obj-win-kitchen", conditionId: windowCond.id, pageId: floorId, areaId: "area-house", parentObjectId: exteriorObject.id, gridRotation: 90, points: [ft(14, 8.5)] }),
      drawn({ id: "obj-win-garage", conditionId: windowCond.id, pageId: floorId, areaId: "area-garage", parentObjectId: exteriorObject.id, gridRotation: 90, points: [ft(0, 2.4)] }),
      drawn({ id: "obj-roof", conditionId: roof.id, pageId: roofId, areaId: "area-house", points: path([[3.2, 11.3], [3.2, 5.7], [-0.3, 5.7], [-0.3, -0.3], [14.3, -0.3], [14.3, 11.3], [3.2, 11.3]]) }),
      drawn({ id: "obj-parapet", conditionId: parapet.id, pageId: roofId, areaId: "area-house", points: path([[3.2, 11.3], [3.2, 5.7], [-0.3, 5.7], [-0.3, -0.3], [14.3, -0.3], [14.3, 11.3], [3.2, 11.3]]) }),
      drawn({ id: "obj-terrace", conditionId: terrace.id, pageId: floorId, viewId: "child-terrace", areaId: "area-house", points: ring(14, 6, 18, 11) }),
    ],
    zones: [
      { id: "zone-sleep", name: "Sleeping", layerId: zones.id, color: "#7c3aed", negative: false, pageId: floorId, notes: "Bedrooms and baths.", points: ring(3.6, 0.2, 13.8, 3.8) },
      { id: "zone-living", name: "Living", layerId: zones.id, color: "#0369a1", negative: false, pageId: floorId, notes: "Living, dining, and kitchen.", points: ring(3.6, 5.6, 13.8, 10.8) },
      { id: "zone-garage", name: "Garage", layerId: zones.id, color: "#a16207", negative: false, pageId: floorId, notes: "", points: ring(0.2, 0.2, 3.3, 5.2) },
    ],
    areas: [
      { id: "area-site", name: "Residence", parentId: null },
      { id: "area-house", name: "Main house", parentId: "area-site" },
      { id: "area-garage", name: "Garage", parentId: "area-site" },
    ] satisfies BidArea[],
    typicalAreas: [],
    typicalGroups: [],
    annotations: [
      label("ann-bed1", floorId, 4.6, 2, "BEDROOM 1", annotation.id),
      label("ann-bath", floorId, 8.6, 1, "BATH", annotation.id),
      label("ann-bath2", floorId, 8.6, 3, "BATH", annotation.id),
      label("ann-bed2", floorId, 11, 2, "BEDROOM 2", annotation.id),
      label("ann-living", floorId, 4.4, 8, "LIVING / DINING", annotation.id),
      label("ann-kitchen", floorId, 10, 8.4, "KITCHEN", annotation.id),
      label("ann-garage", floorId, 0.6, 2.6, "GARAGE", annotation.id),
      label("ann-title", floorId, 0.2, 12.4, "TWO-BEDROOM HOUSE  ·  FLOOR PLAN  ·  1:50", annotation.id),
      label("ann-roof-title", roofId, 0.2, 12.4, "TWO-BEDROOM HOUSE  ·  FLAT ROOF AND PARAPET", annotation.id),
      {
        id: "ann-width",
        pageId: floorId,
        viewId: BASE_VIEW,
        layerId: annotation.id,
        kind: "dimension",
        points: [ft(0, -0.8), ft(14, -0.8)],
        text: "",
        color: "#334155",
        targetPageId: "",
      },
      {
        id: "ann-entry",
        pageId: floorId,
        viewId: BASE_VIEW,
        layerId: annotation.id,
        kind: "callout",
        points: [ft(6.2, 11), ft(8, 12.2)],
        text: "Entry",
        color: "#9f1239",
        targetPageId: "",
      },
    ],
    comments: [{
      id: "comment-kitchen",
      pageId: floorId,
      at: ft(11, 8),
      author: "Demo estimator",
      text: "Kitchen floor is the published 24.9 m² room. Confirm the tile stops at the living-room wall.",
      createdAt: stamp,
      replies: [],
    }],
    children: [
      { id: "child-terrace", kind: "alternate", name: "Side terrace", number: "ALT-1", accepted: false, notes: "4 m × 5 m terrace off the kitchen. Accept it to add the area to the contract." },
      { id: "child-co", kind: "changeOrder", name: "Extra window", number: "CO-1", accepted: false, notes: "Placeholder change order. No extra takeoff is drawn on it." },
    ],
  };
}
