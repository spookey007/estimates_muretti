export type Point = { x: number; y: number };

export type MarkupKind =
  | "ink"
  | "line"
  | "arrow"
  | "rect"
  | "ellipse"
  | "cloud"
  | "highlight"
  | "text"
  | "callout"
  | "count"
  | "length"
  | "area"
  | "perimeter"
  | "date"
  | "name"
  | "signature";

export type Tool = "select" | "pan" | "calibrate" | "polylength" | MarkupKind;

export type LengthUnit = "mm" | "cm" | "m" | "in" | "ft";

export const MARKUP_STATUSES = ["Accepted", "Rejected", "Completed", "Cancelled"] as const;
export type MarkupStatus = (typeof MARKUP_STATUSES)[number];

export type Markup = {
  id: string;
  page: number;
  kind: MarkupKind;
  points: Point[];
  color: string;
  strokeWidth: number;
  text?: string;
  label: string;
  layer: string;
  /** Extra depth in the page scale's unit. Area × depth = volume. */
  depth?: number;
  author?: string;
  createdAt?: string;
  /** Comment entered by double-clicking the markup. Shown in the Markups List. */
  comment?: string;
  status?: MarkupStatus;
};

export type PageScale = {
  unit: LengthUnit;
  /** PDF points (scale-1 viewport) per one real `unit`. */
  pointsPerUnit: number;
  source: string;
};

export type PageSize = {
  width: number;
  height: number;
};

export const MARKUP_KINDS: MarkupKind[] = [
  "ink",
  "line",
  "arrow",
  "rect",
  "ellipse",
  "cloud",
  "highlight",
  "text",
  "callout",
  "count",
  "length",
  "area",
  "perimeter",
  "date",
  "name",
  "signature",
];

export const MEASURE_KINDS: MarkupKind[] = [
  "count",
  "length",
  "area",
  "perimeter",
];

export const REVIEW_STAMPS = ["APPROVED", "REVIEWED", "REVISE", "REJECTED", "AS NOTED"] as const;

export function isReviewStamp(text: string | undefined): text is (typeof REVIEW_STAMPS)[number] {
  return !!text && (REVIEW_STAMPS as readonly string[]).includes(text);
}

export const COLORS = [
  "#e11d48",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#2563eb",
  "#7c3aed",
  "#111827",
];

export const LENGTH_UNITS: { id: LengthUnit; label: string }[] = [
  { id: "ft", label: "ft" },
  { id: "in", label: "in" },
  { id: "m", label: "m" },
  { id: "cm", label: "cm" },
  { id: "mm", label: "mm" },
];

export function isMarkupKind(value: string): value is MarkupKind {
  return (MARKUP_KINDS as string[]).includes(value);
}

export function isMeasureKind(kind: MarkupKind): boolean {
  return (MEASURE_KINDS as string[]).includes(kind);
}

export function defaultLabel(kind: MarkupKind): string {
  switch (kind) {
    case "length":
      return "Length";
    case "area":
      return "Area";
    case "perimeter":
      return "Perimeter";
    case "count":
      return "Count";
    case "callout":
      return "Callout";
    case "highlight":
      return "Highlight";
    case "date":
      return "Date";
    case "name":
      return "Name";
    case "signature":
      return "Signature";
    default:
      return kind.charAt(0).toUpperCase() + kind.slice(1);
  }
}
