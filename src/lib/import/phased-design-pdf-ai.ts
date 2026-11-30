/**
 * Phased PDF AI: analyze drawing -> user answers -> measured takeoff + catalog match.
 */

import { catalogSliceJsonForPrompt } from "@/lib/import/catalog-ai-slice";
import {
  buildDesignPdfSystemPrompt,
  buildPhasedTakeoffUserMessage,
  type ImportPriceListId,
} from "@/lib/import/design-pdf-prompt";
import {
  formatUserAnswersForPrompt,
  type DrawingAnalysis,
  type UserAnswers,
} from "@/lib/import/drawing-analysis";
import {
  getImportAiConfigForPhase,
  getImportAiConfigLabel,
} from "@/lib/import/import-ai-config";
import {
  assertApiKey,
  assertPdfSize,
  type ImportDesignPdfOptions,
} from "@/lib/import/import-design-pdf-shared";
import type { DesignPdfImportResult } from "@/lib/import/design-pdf-types";
import { importDesignPdfWithOpenAiCompatible } from "@/lib/import/providers/import-openai-compatible";
import { runAnthropicDesignPdfImport } from "@/lib/import/providers/import-anthropic";
import { analyzeDrawingWithOpenAiCompatible } from "@/lib/import/providers/analyze-openai-compatible";
import { analyzeDrawingWithAnthropic } from "@/lib/import/providers/analyze-anthropic";

export type AnalyzeDesignPdfResult = {
  analysis: DrawingAnalysis;
  model: string;
  provider_label: string;
  usage?: { input_tokens: number; output_tokens: number };
};

export async function analyzeDesignPdfWithAi(opts: {
  pdfBuffer: Buffer;
  fileName: string;
  priceListId: ImportPriceListId;
  projectName?: string;
}): Promise<AnalyzeDesignPdfResult> {
  assertPdfSize(opts.pdfBuffer);
  const config = getImportAiConfigForPhase("analyze");
  assertApiKey(config.apiKey);

  if (config.provider === "anthropic") {
    return analyzeDrawingWithAnthropic(config, opts);
  }
  return analyzeDrawingWithOpenAiCompatible(config, opts);
}

export async function takeoffDesignPdfWithAnalysis(opts: {
  pdfBuffer: Buffer;
  fileName: string;
  settings: ImportDesignPdfOptions["settings"];
  analysis: DrawingAnalysis;
  answers: UserAnswers;
  userPrompt?: string;
}): Promise<DesignPdfImportResult> {
  assertPdfSize(opts.pdfBuffer);
  const config = getImportAiConfigForPhase("takeoff");
  assertApiKey(config.apiKey);

  const priceListId =
    (opts.settings.price_list_id as ImportPriceListId) ||
    "mobilstella-kreo-2026";
  const catalogJson = catalogSliceJsonForPrompt(priceListId);
  const answersBlock = formatUserAnswersForPrompt(opts.answers);
  const analysisJson = JSON.stringify(opts.analysis, null, 2);

  const roomsChosen = opts.answers.rooms_to_price;
  let roomsHint = "";
  if (Array.isArray(roomsChosen) && roomsChosen.length) {
    roomsHint = `Price ONLY these rooms: ${roomsChosen.join(", ")}.`;
  } else if (typeof roomsChosen === "string" && roomsChosen.trim()) {
    roomsHint = `Price ONLY these rooms: ${roomsChosen}.`;
  }

  const extraNotes =
    typeof opts.answers.extra_notes === "string"
      ? opts.answers.extra_notes
      : "";
  const includeSpecialty =
    opts.answers.include_specialty === true ||
    opts.answers.include_specialty === "yes" ||
    opts.answers.include_specialty === "true";

  const composedPrompt = [
    opts.userPrompt?.trim() || "",
    roomsHint,
    includeSpecialty
      ? "Include specialty / other-vendor closets if drawn."
      : "Skip specialty His/Her / other-vendor closets unless clearly requested above.",
    extraNotes,
    opts.analysis.analysis_notes || "",
  ]
    .filter(Boolean)
    .join("\n");

  const user = buildPhasedTakeoffUserMessage({
    userPrompt: composedPrompt,
    settings: opts.settings,
    fileName: opts.fileName,
    analysisJson,
    answersBlock,
    catalogJson,
  });

  const importOpts: ImportDesignPdfOptions = {
    pdfBuffer: opts.pdfBuffer,
    fileName: opts.fileName,
    userPrompt: composedPrompt,
    settings: {
      ...opts.settings,
      billing_mode: "ai_bom",
    },
  };

  const overrides = {
    systemOverride: buildDesignPdfSystemPrompt(priceListId, "ai_bom"),
    userOverride: user,
    skipTwoPass: true as const,
  };

  if (config.provider === "anthropic") {
    return runAnthropicDesignPdfImport(config, importOpts, overrides);
  }
  return importDesignPdfWithOpenAiCompatible(config, importOpts, overrides);
}

export { getImportAiConfigLabel };
export type { DrawingAnalysis, UserAnswers };
