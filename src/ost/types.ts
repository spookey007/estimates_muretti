import type { Point } from "@/takeoff/types";

export type { Point };

export type UnitSystem = "imperial" | "metric";
export type ConditionStyle = "linear" | "area" | "count" | "attachment";
export type TypicalMode = "none" | "areas" | "groups";
export type ChildKind = "alternate" | "changeOrder";
export type Dimension = "length" | "area" | "volume" | "count";
export type Pattern = "solid" | "dashed" | "hatch" | "cross" | "dots" | "transparent";
export type ScaleStyle = "architectural" | "civil" | "metric";

export type AnnotationKind =
  | "dimension"
  | "text"
  | "highlight"
  | "callout"
  | "arrow"
  | "line"
  | "rect"
  | "oval"
  | "cloud"
  | "polygon"
  | "ink"
  | "hotlink"
  | "namedView";

export type ResultDef = {
  id: string;
  label: string;
  dimension: Dimension;
  formula: string;
  styles: ConditionStyle[];
};

export const RESULTS: ResultDef[] = [
  { id: "length", label: "Length", dimension: "length", formula: "Plan length × slope, plus drop, rounded per segment", styles: ["linear"] },
  { id: "segmentCount", label: "Segment count", dimension: "count", formula: "Number of linear segments", styles: ["linear"] },
  { id: "areaSingleSide", label: "Surface area (single side)", dimension: "area", formula: "Height × length", styles: ["linear"] },
  { id: "areaBothSides", label: "Surface area (both sides)", dimension: "area", formula: "Height × length × 2", styles: ["linear"] },
  { id: "areaTopOrBottom", label: "Surface area (top or bottom)", dimension: "area", formula: "Thickness × length", styles: ["linear"] },
  { id: "areaTopAndBottom", label: "Surface area (top and bottom)", dimension: "area", formula: "Thickness × length × 2", styles: ["linear"] },
  { id: "areaSingleEnd", label: "Surface area (single end)", dimension: "area", formula: "Height × thickness", styles: ["linear"] },
  { id: "areaBothEnds", label: "Surface area (both ends)", dimension: "area", formula: "Height × thickness × 2", styles: ["linear"] },
  { id: "areaAllSides", label: "Surface area (all sides / duct)", dimension: "area", formula: "(Thickness × length × 2) + (height × length × 2)", styles: ["linear"] },
  { id: "volume", label: "Volume", dimension: "volume", formula: "Height × thickness × length, or area × thickness", styles: ["linear", "area", "count", "attachment"] },
  { id: "area", label: "Area", dimension: "area", formula: "Gross area − backouts", styles: ["area"] },
  { id: "areaIgnoreBackout", label: "Area (ignore backouts)", dimension: "area", formula: "Gross area", styles: ["area"] },
  { id: "areaMinusAttachments", label: "Area (minus attachments)", dimension: "area", formula: "Gross area − backouts − attachment areas", styles: ["area"] },
  { id: "perimeter", label: "Perimeter", dimension: "length", formula: "Outer perimeter + backout perimeters", styles: ["area"] },
  { id: "perimeterWithoutBackout", label: "Perimeter (without backouts)", dimension: "length", formula: "Outer perimeter only", styles: ["area"] },
  { id: "perimeterPlusAttachments", label: "Perimeter (plus attachments)", dimension: "length", formula: "Outer perimeter + attachment perimeters", styles: ["area"] },
  { id: "gridLength", label: "Grid length (visible)", dimension: "length", formula: "Grid lines inside the area, excluding the perimeter", styles: ["area"] },
  { id: "tileCountAverage", label: "Tile count (average)", dimension: "count", formula: "Net area ÷ tile area", styles: ["area"] },
  { id: "tileCountVisible", label: "Tile count (visible)", dimension: "count", formula: "Whole and partial tiles after grid alignment", styles: ["area"] },
  { id: "areaCount", label: "Area count", dimension: "count", formula: "Number of area objects", styles: ["area"] },
  { id: "count", label: "Count", dimension: "count", formula: "Each placed object", styles: ["count", "attachment"] },
  { id: "shapeArea", label: "Shape area", dimension: "area", formula: "Count × shape area", styles: ["count", "attachment"] },
  { id: "shapePerimeter", label: "Shape perimeter", dimension: "length", formula: "Count × shape perimeter", styles: ["count", "attachment"] },
  { id: "totalHeight", label: "Total height", dimension: "length", formula: "Count × height", styles: ["count", "attachment"] },
];

export const AREA_SHAPES = ["square", "rectangle", "circle", "ellipse", "triangle", "diamond", "hexagon", "octagon"] as const;
export const LINEAR_SHAPES = ["rhDoor", "lhDoor", "doubleDoor", "doubleEgress", "window1", "window2", "window3", "opening1", "opening2"] as const;

export type ShapeName = (typeof AREA_SHAPES)[number] | (typeof LINEAR_SHAPES)[number];

export function shapeFamily(shape: string): "area" | "linear" {
  return (LINEAR_SHAPES as readonly string[]).includes(shape) ? "linear" : "area";
}

export type Layer = {
  id: string;
  name: string;
  color: string;
  visible: boolean;
  locked: boolean;
  system: boolean;
};

export type PageScale = {
  label: string;
  style: ScaleStyle;
  /** Page points per one base unit (foot or meter). */
  pointsPerUnit: number;
  verified: boolean;
};

export type PlanPage = {
  id: string;
  name: string;
  sheet: string;
  width: number;
  height: number;
  /** 1-based page in the bid PDF. Null is a blank sheet. */
  pdfPageIndex: number | null;
  scale: PageScale;
  areaId: string;
  /** Discipline folder such as Architectural or Structural. */
  folder: string;
  /** How many times this sheet repeats. 1 means the sheet is counted once. */
  repeats: number;
  /** Bid area for each virtual copy. Empty copies stay in the job total only. */
  repeatAreaIds: string[];
  /** One comparison sheet. Additions draw blue, removals draw red. */
  overlayPageId: string;
  /** Print paper name, such as Letter or Arch E. The image size can differ. */
  pageSize: string;
};

export type Condition = {
  id: string;
  style: ConditionStyle;
  type: string;
  folder: string;
  name: string;
  number: string;
  layerId: string;
  color: string;
  pattern: Pattern;
  patternSpacing: number;
  notes: string;
  height: number;
  thickness: number;
  slopeRise: number;
  slopeRun: number;
  quantity1: string;
  quantity2: string;
  quantity3: string;
  unit1: string;
  unit2: string;
  unit3: string;
  roundTo: number;
  dropLength: number;
  manualLength: boolean;
  connect: boolean;
  connectTolerance: number;
  trim: boolean;
  curved: boolean;
  grid: boolean;
  tileW: number;
  tileH: number;
  gap: number;
  shape: ShapeName;
  shapeW: number;
  shapeH: number;
  parentConditionId: string;
  backoutFromParent: boolean;
  snapToGrid: boolean;
  priceMaterial: number;
  priceLabor: number;
  priceSub: number;
  /** Display-unit override for quantity 1. Null uses drawn takeoff. */
  manualQty1: number | null;
  /** Optional Excel cell or named range for this condition's quantity 1. */
  excelCell: string;
};

export type TakeoffObject = {
  id: string;
  conditionId: string;
  pageId: string;
  viewId: string;
  areaId: string;
  points: Point[];
  backouts: Point[][];
  parentObjectId: string;
  /** Base-unit length when the condition uses manual length entry. */
  manualLength: number | null;
  /** Extra sag in page points for a curved linear. */
  bulge: number;
  gridOffset: Point;
  gridRotation: number;
  /** Count as negative: this object only subtracts from the condition total. */
  negative: boolean;
  /** Drawn from an AI result. The AI layer shows and hides these marks. */
  ai: boolean;
};

export type Zone = {
  id: string;
  name: string;
  layerId: string;
  color: string;
  negative: boolean;
  pageId: string;
  points: Point[];
  notes: string;
};

export type BidArea = {
  id: string;
  name: string;
  parentId: string | null;
};

export type TypicalArea = {
  id: string;
  name: string;
  counts: Record<string, number>;
};

export type TypicalMarker = {
  id: string;
  pageId: string;
  areaId: string;
  at: Point;
  /** How many times this one marker repeats. 1 is a single occurrence. */
  count: number;
};

export type TypicalGroup = {
  id: string;
  name: string;
  pageId: string;
  frame: Point[];
  markers: TypicalMarker[];
};

export type Annotation = {
  id: string;
  pageId: string;
  viewId: string;
  layerId: string;
  kind: AnnotationKind;
  points: Point[];
  text: string;
  color: string;
  targetPageId: string;
};

export type CommentReply = {
  id: string;
  author: string;
  text: string;
  createdAt: string;
};

export type Comment = {
  id: string;
  pageId: string;
  at: Point;
  author: string;
  text: string;
  createdAt: string;
  replies: CommentReply[];
};

export type ChildBid = {
  id: string;
  kind: ChildKind;
  name: string;
  number: string;
  accepted: boolean;
  notes: string;
};

export type Bid = {
  id: string;
  name: string;
  jobNo: string;
  estimator: string;
  client: string;
  location: string;
  bidDate: string;
  dueDate: string;
  notes: string;
  currency: string;
  markupPercent: number;
  decimals: number;
  unitSystem: UnitSystem;
  typicals: TypicalMode;
  planFileName: string;
  statusId: string;
  estimatorId: string;
  /** Workbook name used when this bid is priced from the CSV export. */
  excelSheet: string;
  createdAt: string;
  updatedAt: string;
  pages: PlanPage[];
  layers: Layer[];
  conditions: Condition[];
  objects: TakeoffObject[];
  zones: Zone[];
  areas: BidArea[];
  typicalAreas: TypicalArea[];
  typicalGroups: TypicalGroup[];
  annotations: Annotation[];
  comments: Comment[];
  children: ChildBid[];
};

export type StyleSet = {
  id: string;
  name: string;
  conditions: Condition[];
};

/** A saved copy of one bid. Drafts are working copies. Revisions are named milestones. */
export type BidRevision = {
  id: string;
  bidId: string;
  at: string;
  label: string;
  kind: "draft" | "revision";
  bid: Bid;
};

export type Employee = { id: string; name: string; title: string };
export type JobStatus = { id: string; name: string; locked: boolean };
export type ConditionType = { id: string; name: string };
export type DefaultLayer = { id: string; name: string; color: string };

export type ProgramOptions = {
  /** Degrees between snapped segments while drawing. 0 follows the cursor. */
  snapAngle: number;
  /** Snap used while Shift is held. */
  snapAngleShift: number;
  showRightAngle: boolean;
  annotationColor: string;
  unitSystem: UnitSystem;
};

export const DEFAULT_OPTIONS: ProgramOptions = {
  snapAngle: 15,
  snapAngleShift: 0,
  showRightAngle: true,
  annotationColor: "#e11d48",
  unitSystem: "imperial",
};

export type QuantityScope = {
  viewId: string;
  pageId?: string;
  areaId?: string;
  /** Typical areas and typical groups multiply worksheet totals. The image list stays unmultiplied. */
  multiplied: boolean;
};

export type QuantityTriple = {
  q1: number;
  q2: number;
  q3: number;
  objects: number;
};

export const BASE_VIEW = "base";

export function resultDef(id: string): ResultDef | undefined {
  return RESULTS.find((item) => item.id === id);
}

export function resultsFor(style: ConditionStyle): ResultDef[] {
  return RESULTS.filter((item) => item.styles.includes(style));
}

export function defaultUnit(dimension: Dimension, system: UnitSystem): string {
  if (dimension === "count") return "EA";
  if (system === "metric") {
    if (dimension === "length") return "m";
    if (dimension === "area") return "m2";
    return "m3";
  }
  if (dimension === "length") return "LF";
  if (dimension === "area") return "SF";
  return "CF";
}

export function unitChoices(dimension: Dimension, system: UnitSystem): { id: string; label: string }[] {
  if (dimension === "count") return [{ id: "EA", label: "EA" }];
  if (system === "metric") {
    if (dimension === "length") return [{ id: "m", label: "m" }, { id: "mm", label: "mm" }];
    if (dimension === "area") return [{ id: "m2", label: "m²" }];
    return [{ id: "m3", label: "m³" }];
  }
  if (dimension === "length") {
    return [
      { id: "LF", label: "LF" },
      { id: "IN", label: "IN" },
      { id: "YD", label: "YD" },
    ];
  }
  if (dimension === "area") return [{ id: "SF", label: "SF" }, { id: "SY", label: "SY" }];
  return [{ id: "CF", label: "CF" }, { id: "CY", label: "CY" }];
}

export function unitLabel(unit: string): string {
  if (unit === "m2") return "m²";
  if (unit === "m3") return "m³";
  return unit;
}
