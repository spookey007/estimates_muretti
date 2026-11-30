import {
  buildDesignPdfSystemPrompt,
  buildDesignPdfUserMessage,
  type ImportPriceListId,
  type ImportPromptSettings,
} from "@/lib/import/design-pdf-prompt";
import { buildDesignTakeoffDocument } from "@/lib/import/design-takeoff-document";
import { designImportToEstimateRequest } from "@/lib/import/parse-design-import";
import type { DesignPdfImportResult } from "@/lib/import/design-pdf-types";
import {
  extractJsonFromModelText,
  parseDesignPdfPayload,
} from "@/lib/import/parse-design-import";

export const MAX_PDF_BYTES = 32 * 1024 * 1024;

export type ImportDesignPdfOptions = {
  pdfBuffer: Buffer;
  fileName: string;
  userPrompt: string;
  settings: ImportPromptSettings;
};

export function assertPdfSize(pdfBuffer: Buffer): void {
  if (pdfBuffer.length > MAX_PDF_BYTES) {
    throw new Error(
      `PDF too large (${(pdfBuffer.length / 1024 / 1024).toFixed(1)} MB). Max 32 MB.`,
    );
  }
}

export function assertApiKey(apiKey: string): void {
  if (!apiKey) {
    throw new Error(
      "No AI token set. Add AGENT_ROUTER_API_KEY, ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or OPENAI_API_KEY to web/.env (see web/.env.example).",
    );
  }
}

export function buildImportMessages(
  options: ImportDesignPdfOptions,
): { system: string; user: string } {
  const priceListId: ImportPriceListId =
    options.settings.price_list_id ?? "scenika-2023-10";
  const billingMode = options.settings.billing_mode ?? "ai_bom";
  const settings = {
    ...options.settings,
    price_list_id: priceListId,
    billing_mode: billingMode,
  };
  return {
    system: buildDesignPdfSystemPrompt(priceListId, billingMode),
    user: buildDesignPdfUserMessage(
      options.userPrompt,
      settings,
      options.fileName,
    ),
  };
}

export function parseModelJsonToEstimate(
  text: string,
  options: ImportDesignPdfOptions,
  model: string,
  usage?: { input_tokens: number; output_tokens: number },
  providerLabel?: string,
): DesignPdfImportResult {
  const raw = extractJsonFromModelText(text);
  const payload = parseDesignPdfPayload(raw);
  return payloadToImportResult(payload, options, model, usage, providerLabel);
}

export function payloadToImportResult(
  payload: ReturnType<typeof parseDesignPdfPayload>,
  options: ImportDesignPdfOptions,
  model: string,
  usage?: { input_tokens: number; output_tokens: number },
  providerLabel?: string,
): DesignPdfImportResult {
  const priceListId: ImportPriceListId =
    options.settings.price_list_id ?? "scenika-2023-10";
  const isMobilstella = priceListId === "mobilstella-kreo-2026";
  const result = designImportToEstimateRequest(payload, {
    measurement_unit: options.settings.measurement_unit,
    measurement_basis: options.settings.measurement_basis,
    system: options.settings.system,
    finish: options.settings.finish,
    project_name:
      options.settings.project_name?.trim() || payload.project_name.trim(),
    price_list_id: priceListId,
    currency_display: isMobilstella ? "USD" : "EUR",
  });
  result.payload = payload;
  result.takeoff = buildDesignTakeoffDocument({
    payload,
    fileName: options.fileName,
    catalog: priceListId,
    model,
    provider_label: providerLabel,
    extraWarnings: result.warnings,
  });
  result.model = model;
  if (usage) result.usage = usage;
  if (result.import_notes) {
    result.warnings.unshift(`Import notes: ${result.import_notes}`);
  }
  return result;
}
