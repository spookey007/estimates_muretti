import {
  getImportAiConfigLabel,
  importDesignPdfWithAi,
} from "@/lib/import/import-design-pdf-ai";
import {
  getImportAiConfig,
  getImportAiConfigForPhase,
} from "@/lib/import/import-ai-config";
import {
  analyzeDesignPdfWithAi,
  takeoffDesignPdfWithAnalysis,
} from "@/lib/import/phased-design-pdf-ai";
import type { DrawingAnalysis, UserAnswers } from "@/lib/import/drawing-analysis";
import { buildEstimate } from "@/lib/engine/price";
import { NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import {
  importGetRateLimit,
  importPostRateLimit,
} from "@/lib/security/rate-limit-config";
import { getMaxPdfBytes } from "@/lib/security/import-limits";
import {
  extractPdfText,
  tryExtractPdfText,
} from "@/lib/import/extract-pdf-text";
import { parseItalyMobilstellaText } from "@/lib/import/parse-italy-mobilstella";
import { runDesignTakeoffGuards } from "@/lib/import/design-takeoff-guards";
import {
  reconcileDesignToBilling,
  type DesignBillingMode,
} from "@/lib/import/reconcile-design-to-billing";
import {
  isDesignTakeoffDocument,
  takeoffToPayload,
} from "@/lib/import/design-takeoff-document";
import {
  buildExtractedPdfSignals,
  scoreTakeoffAccuracy,
} from "@/lib/import/hybrid-takeoff-accuracy";
import { payloadToImportResult } from "@/lib/import/import-design-pdf-shared";
import type { EstimateRequest } from "@/lib/types";
import type { DesignPdfImportResult } from "@/lib/import/design-pdf-types";

export const runtime = "nodejs";
export const maxDuration = 300;

export const GET = withSecureApi(
  async () => {
    const config = getImportAiConfig();
    const analyze = getImportAiConfigForPhase("analyze");
    const takeoff = getImportAiConfigForPhase("takeoff");
    return NextResponse.json({
      model: config.model,
      provider: config.provider,
      provider_label: getImportAiConfigLabel(config),
      analyze_model: analyze.model,
      takeoff_model: takeoff.model,
      ...(process.env.NODE_ENV !== "production"
        ? { api_key_set: Boolean(config.apiKey) }
        : {}),
    });
  },
  {
    requireCsrf: false,
    rateLimit: importGetRateLimit.limit,
    windowSec: importGetRateLimit.windowSec,
  },
);

function pickEnum<T extends string>(
  value: FormDataEntryValue | null,
  allowed: readonly T[],
  fallback: T,
): T {
  if (!value || typeof value !== "string") return fallback;
  return allowed.includes(value as T) ? (value as T) : fallback;
}

function pickBool(v: FormDataEntryValue | null, fallback: boolean): boolean {
  if (v == null || typeof v !== "string") return fallback;
  return v === "1" || v.toLowerCase() === "true" || v.toLowerCase() === "yes";
}

export const POST = withSecureApi(
  async (req) => {
    try {
      const form = await req.formData();

      const priceListId = pickEnum(
        form.get("price_list_id"),
        ["scenika-2023-10", "mobilstella-kreo-2026"] as const,
        "mobilstella-kreo-2026",
      );
      const billingMode = pickEnum(
        form.get("billing_mode"),
        ["commercial_rooms", "ai_bom"] as const,
        "ai_bom",
      ) as DesignBillingMode;

      const settings = {
        project_name: String(form.get("project_name") || "").trim() || undefined,
        price_list_id: priceListId,
        billing_mode: billingMode,
        measurement_unit: pickEnum(
          form.get("measurement_unit"),
          ["mm", "cm", "in"] as const,
          "mm",
        ),
        measurement_basis: pickEnum(
          form.get("measurement_basis"),
          ["finished", "panel", "opening"] as const,
          priceListId === "mobilstella-kreo-2026" ? "panel" : "finished",
        ),
        system: pickEnum(
          form.get("system"),
          ["with_panels", "without_panels"] as const,
          "with_panels",
        ),
        finish: pickEnum(
          form.get("finish"),
          ["melamine", "lacquered"] as const,
          "melamine",
        ),
      };
      const useAnneInternal = pickBool(
        form.get("use_anne_internal_list"),
        false,
      );
      const includeInstall = pickBool(form.get("include_install"), false);
      const includeDallagnese = pickBool(
        form.get("include_dallagnese"),
        false,
      );

      const italyQuoteFiles = form
        .getAll("italy_quote")
        .filter((f) => typeof f !== "string") as File[];
      const italyQuotes = [];
      const italyWarnings: string[] = [];
      for (const iq of italyQuoteFiles) {
        const iqName = iq.name.toLowerCase();
        const iqBuf = Buffer.from(await iq.arrayBuffer());
        let text: string;
        if (iqName.endsWith(".txt") || iqName.endsWith(".csv")) {
          text = iqBuf.toString("utf-8");
        } else if (iqName.endsWith(".pdf")) {
          text = extractPdfText(iqBuf);
        } else {
          italyWarnings.push(
            `${iq.name}: unsupported Italy quote type (use PDF or TXT)`,
          );
          continue;
        }
        const parsed = parseItalyMobilstellaText(text);
        italyQuotes.push(parsed);
        italyWarnings.push(
          ...parsed.warnings.map((w) => `${iq.name}: ${w}`),
        );
      }

      // Re-import saved takeoff JSON (no AI)
      const takeoffJsonFile = form.get("takeoff_json");
      let importResult: DesignPdfImportResult;
      let pdfBufferForAccuracy: Buffer | null = null;

      if (takeoffJsonFile && typeof takeoffJsonFile !== "string") {
        const text = await (takeoffJsonFile as File).text();
        let raw: unknown;
        try {
          raw = JSON.parse(text);
        } catch {
          return NextResponse.json(
            { error: "Invalid takeoff JSON" },
            { status: 400 },
          );
        }
        if (!isDesignTakeoffDocument(raw)) {
          return NextResponse.json(
            {
              error:
                "JSON is not a muretti-takeoff-1.0 document (need schema_version + closets)",
            },
            { status: 400 },
          );
        }
        const payload = takeoffToPayload(raw);
        importResult = payloadToImportResult(
          payload,
          {
            pdfBuffer: Buffer.alloc(0),
            fileName: (takeoffJsonFile as File).name || "takeoff.json",
            userPrompt: "",
            settings: {
              ...settings,
              price_list_id:
                (raw.catalog as typeof priceListId) || priceListId,
              project_name: settings.project_name || raw.project_name,
            },
          },
          raw.source?.model || "takeoff-json",
          undefined,
          raw.source?.provider_label,
        );
        importResult.takeoff = raw;
        importResult.warnings.unshift(
          "Loaded from saved takeoff JSON (no AI re-run).",
        );
      } else {
        const file = form.get("file");
        if (!file || typeof file === "string") {
          return NextResponse.json(
            { error: "Missing PDF file or takeoff_json" },
            { status: 400 },
          );
        }

        const upload = file as File;
        const name = upload.name.toLowerCase();
        if (!name.endsWith(".pdf")) {
          return NextResponse.json(
            { error: "Only PDF design files are accepted" },
            { status: 400 },
          );
        }

        const maxBytes = getMaxPdfBytes();
        if (upload.size > maxBytes) {
          return NextResponse.json(
            {
              error: `PDF too large (max ${Math.round(maxBytes / (1024 * 1024))} MB)`,
            },
            { status: 413 },
          );
        }

        const userPrompt = String(form.get("prompt") ?? "");
        const phase = String(form.get("phase") || "takeoff").toLowerCase();
        const buffer = Buffer.from(await upload.arrayBuffer());
        if (buffer.length > maxBytes) {
          return NextResponse.json({ error: "PDF too large" }, { status: 413 });
        }
        pdfBufferForAccuracy = buffer;

        if (phase === "analyze") {
          const analyzed = await analyzeDesignPdfWithAi({
            pdfBuffer: buffer,
            fileName: upload.name,
            priceListId,
            projectName: settings.project_name,
          });
          return NextResponse.json({
            phase: "analyze",
            analysis: analyzed.analysis,
            model: analyzed.model,
            provider_label: analyzed.provider_label,
            usage: analyzed.usage,
          });
        }

        const analysisRaw = String(form.get("analysis_json") || "").trim();
        const answersRaw = String(form.get("answers_json") || "").trim();
        if (analysisRaw && answersRaw) {
          let analysis: DrawingAnalysis;
          let answers: UserAnswers;
          try {
            analysis = JSON.parse(analysisRaw) as DrawingAnalysis;
            answers = JSON.parse(answersRaw) as UserAnswers;
          } catch {
            return NextResponse.json(
              { error: "Invalid analysis_json or answers_json" },
              { status: 400 },
            );
          }
          importResult = await takeoffDesignPdfWithAnalysis({
            pdfBuffer: buffer,
            fileName: upload.name,
            settings,
            analysis,
            answers,
            userPrompt,
          });
        } else {
          importResult = await importDesignPdfWithAi({
            pdfBuffer: buffer,
            fileName: upload.name,
            userPrompt,
            settings,
          });
        }
      }

      const catalogRequest: EstimateRequest = importResult.request;
      const guardWarnings = runDesignTakeoffGuards(catalogRequest);

      // Hybrid accuracy: PDF text-layer signals vs AI takeoff
      let accuracyWarnings: string[] = [];
      if (importResult.payload) {
        const extracted = pdfBufferForAccuracy
          ? tryExtractPdfText(pdfBufferForAccuracy)
          : { text: "", ok: false as const, error: "no pdf" };
        const signals = buildExtractedPdfSignals(extracted.text);
        if (!extracted.ok && extracted.error) {
          signals.warnings.push(extracted.error);
        }
        const accuracy = scoreTakeoffAccuracy({
          payload: importResult.payload,
          signals,
          estimateLines: catalogRequest.lines,
          structuralWarnings: guardWarnings,
        });
        accuracyWarnings = accuracy.flags.slice(0, 8);
        if (importResult.takeoff) {
          importResult.takeoff = {
            ...importResult.takeoff,
            accuracy,
          };
        }
      }

      const takeoff = importResult.takeoff;

      const applyCommercial =
        priceListId === "mobilstella-kreo-2026" &&
        billingMode === "commercial_rooms";

      const reconciled = applyCommercial
        ? reconcileDesignToBilling(catalogRequest, {
            mode: "commercial_rooms",
            use_anne_internal_list: useAnneInternal,
            italyQuotes: italyQuotes.length > 0 ? italyQuotes : undefined,
            include_install: includeInstall,
            include_dallagnese: includeDallagnese,
          })
        : {
            request: catalogRequest,
            warnings: [
              "Catalog draft takeoff: priced from Mobilstella/SCENIKA catalog. Use Billing or commercial rooms mode for locked sold $.",
            ],
            rooms: [] as string[],
            locked_rooms: [] as string[],
            draft_rooms: [] as string[],
            billing_locked: false,
          };

      const finalRequest = reconciled.request;
      const warnings = [
        ...italyWarnings,
        ...importResult.warnings,
        ...guardWarnings,
        ...accuracyWarnings,
        ...reconciled.warnings,
      ];

      let estimate;
      try {
        estimate = buildEstimate(finalRequest);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Pricing failed";
        return NextResponse.json(
          {
            error: `Lines imported but pricing failed: ${msg}`,
            request: finalRequest,
            ...(applyCommercial
              ? { ai_draft_request: catalogRequest }
              : {}),
            takeoff,
            warnings,
            closets: importResult.closets,
            billing_mode: billingMode,
            billing_status: applyCommercial
              ? reconciled.billing_locked
                ? "commercial_locked"
                : "commercial_partial"
              : "catalog_draft",
            reconcile_rooms: reconciled.rooms,
            locked_rooms: reconciled.locked_rooms,
            draft_rooms: reconciled.draft_rooms,
            billing_locked: reconciled.billing_locked,
            model: importResult.model,
            usage: importResult.usage,
          },
          { status: 422 },
        );
      }

      const aiConfig = getImportAiConfig();
      return NextResponse.json({
        request: finalRequest,
        ...(applyCommercial ? { ai_draft_request: catalogRequest } : {}),
        takeoff,
        accuracy: takeoff?.accuracy,
        estimate,
        warnings,
        import_notes: importResult.import_notes,
        closets: importResult.closets,
        billing_mode: billingMode,
        billing_status: applyCommercial
          ? reconciled.billing_locked
            ? "commercial_locked"
            : "commercial_partial"
          : "catalog_draft",
        reconcile_rooms: reconciled.rooms,
        locked_rooms: reconciled.locked_rooms,
        draft_rooms: reconciled.draft_rooms,
        billing_locked: reconciled.billing_locked,
        model: importResult.model,
        provider: aiConfig.provider,
        provider_label: getImportAiConfigLabel(aiConfig),
        usage: importResult.usage,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "Import failed";
      const status = message.includes("ANTHROPIC_API_KEY is not set")
        ? 503
        : 400;
      return NextResponse.json({ error: message }, { status });
    }
  },
  {
    rateLimit: importPostRateLimit.limit,
    windowSec: importPostRateLimit.windowSec,
  },
);
