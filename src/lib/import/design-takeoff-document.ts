/**
 * Canonical takeoff JSON produced from client drawings via AI.
 * This is the intermediate artifact Muretti estimators review before / with pricing.
 */

import type { DesignPdfImportPayload } from "@/lib/import/design-pdf-types";
import type { TakeoffAccuracyReport } from "@/lib/import/hybrid-takeoff-accuracy";
import type { EstimateRequest } from "@/lib/types";

export const TAKEOFF_SCHEMA_VERSION = "muretti-takeoff-1.0";

export interface DesignTakeoffDocument {
  schema_version: typeof TAKEOFF_SCHEMA_VERSION;
  /** How this file was produced */
  source: {
    kind: "client_drawing_pdf";
    file_name: string;
    imported_at: string;
    model?: string;
    provider_label?: string;
  };
  project_name: string;
  measurement_unit: string;
  measurement_basis: string;
  system: string;
  finish: string;
  catalog: string;
  import_notes?: string;
  warnings: string[];
  /** Closets / elevations with every mapped item + measurements */
  closets: DesignPdfImportPayload["closets"];
  /** Summary for quick review */
  summary: {
    closet_count: number;
    item_count: number;
    rooms: string[];
    low_confidence_items: number;
  };
  /** Hybrid PDF-text + AI accuracy score (optional). */
  accuracy?: TakeoffAccuracyReport;
}

export function buildDesignTakeoffDocument(opts: {
  payload: DesignPdfImportPayload;
  fileName: string;
  catalog: string;
  model?: string;
  provider_label?: string;
  extraWarnings?: string[];
  accuracy?: TakeoffAccuracyReport;
}): DesignTakeoffDocument {
  const { payload } = opts;
  let itemCount = 0;
  let lowConf = 0;
  const rooms: string[] = [];

  for (const c of payload.closets || []) {
    const room = c.room?.trim() || "Unnamed";
    rooms.push(room);
    for (const line of c.lines || []) {
      itemCount += 1;
      if (line.confidence === "low") lowConf += 1;
    }
  }

  return {
    schema_version: TAKEOFF_SCHEMA_VERSION,
    source: {
      kind: "client_drawing_pdf",
      file_name: opts.fileName,
      imported_at: new Date().toISOString(),
      model: opts.model,
      provider_label: opts.provider_label,
    },
    project_name: payload.project_name,
    measurement_unit: payload.measurement_unit || "mm",
    measurement_basis: payload.measurement_basis || "panel",
    system: payload.system || "with_panels",
    finish: payload.finish || "melamine",
    catalog: opts.catalog,
    import_notes: payload.import_notes,
    warnings: [...(payload.warnings || []), ...(opts.extraWarnings || [])],
    closets: payload.closets,
    summary: {
      closet_count: payload.closets?.length || 0,
      item_count: itemCount,
      rooms,
      low_confidence_items: lowConf,
    },
    ...(opts.accuracy ? { accuracy: opts.accuracy } : {}),
  };
}

/** Re-hydrate an estimate-oriented view from a saved takeoff JSON (future import). */
export function takeoffDocumentCatalog(
  doc: DesignTakeoffDocument,
): string {
  return doc.catalog;
}

export function isDesignTakeoffDocument(raw: unknown): raw is DesignTakeoffDocument {
  if (!raw || typeof raw !== "object") return false;
  const o = raw as Record<string, unknown>;
  return (
    o.schema_version === TAKEOFF_SCHEMA_VERSION &&
    Array.isArray(o.closets) &&
    typeof o.project_name === "string"
  );
}

export function takeoffToPayload(
  doc: DesignTakeoffDocument,
): DesignPdfImportPayload {
  return {
    project_name: doc.project_name,
    measurement_unit: doc.measurement_unit as DesignPdfImportPayload["measurement_unit"],
    measurement_basis:
      doc.measurement_basis as DesignPdfImportPayload["measurement_basis"],
    system: doc.system as DesignPdfImportPayload["system"],
    finish: doc.finish as DesignPdfImportPayload["finish"],
    warnings: doc.warnings,
    import_notes: doc.import_notes,
    closets: doc.closets,
  };
}

export type { EstimateRequest };
