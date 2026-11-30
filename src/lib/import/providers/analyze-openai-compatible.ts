import OpenAI from "openai";
import type { ImportAiConfig } from "@/lib/import/import-ai-config";
import { getImportAiConfigLabel } from "@/lib/import/import-ai-config";
import {
  buildDrawingAnalyzeSystemPrompt,
  buildDrawingAnalyzeUserMessage,
  type ImportPriceListId,
} from "@/lib/import/design-pdf-prompt";
import { tryExtractPdfText } from "@/lib/import/extract-pdf-text";
import { buildExtractedPdfSignals } from "@/lib/import/hybrid-takeoff-accuracy";
import { parseAnalysisFromModelText } from "@/lib/import/phased-design-pdf-ai-parse";
import {
  renderPdfPagesToPngBase64,
  selectMobilstellaVisionPages,
} from "@/lib/import/pdf-pages-to-images";

function isGpt6Family(model: string): boolean {
  const m = model.toLowerCase();
  return (
    /^gpt-6/.test(m) ||
    m.includes("astra") ||
    m.includes("luna") ||
    /\bsol\b/.test(m) ||
    m.includes("gpt-6.1-sol")
  );
}

function agentRouterHeaders(baseURL: string): Record<string, string> | undefined {
  if (!/agentrouter\.org/i.test(baseURL)) return undefined;
  return {
    "User-Agent":
      process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12",
  };
}

function extractCompletionText(raw: unknown): string {
  const completion = raw as {
    choices?: { message?: { content?: unknown; reasoning_content?: string } }[];
  };
  const choice = completion.choices?.[0];
  const message = choice?.message;
  const content = message?.content;
  if (typeof content === "string" && content.trim()) return content;
  if (Array.isArray(content)) {
    const parts = content
      .map((p) => {
        if (typeof p === "string") return p;
        if (p && typeof p === "object" && "text" in p) {
          return String((p as { text?: string }).text ?? "");
        }
        return "";
      })
      .filter(Boolean);
    if (parts.length) return parts.join("\n");
  }
  if (typeof message?.reasoning_content === "string" && message.reasoning_content.trim()) {
    return message.reasoning_content;
  }
  throw new Error("No text response from analyze model");
}

export async function analyzeDrawingWithOpenAiCompatible(
  config: ImportAiConfig,
  opts: {
    pdfBuffer: Buffer;
    fileName: string;
    priceListId: ImportPriceListId;
    projectName?: string;
  },
): Promise<{
  analysis: ReturnType<typeof parseAnalysisFromModelText>;
  model: string;
  provider_label: string;
  usage?: { input_tokens: number; output_tokens: number };
}> {
  if (!config.baseURL) {
    throw new Error("Base URL required for OpenAI-compatible analyze");
  }

  const timeoutMs = Math.max(
    120_000,
    Number(process.env.AGENT_ROUTER_TIMEOUT_MS || "600000") || 600_000,
  );
  const defaultHeaders = agentRouterHeaders(config.baseURL);
  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    timeout: timeoutMs,
    ...(defaultHeaders ? { defaultHeaders } : {}),
  });

  const maxPages = Math.min(
    12,
    Math.max(1, Number(process.env.AGENT_ROUTER_PDF_MAX_PAGES || "12") || 12),
  );
  const dpi = Math.min(
    120,
    Math.max(72, Number(process.env.AGENT_ROUTER_PDF_DPI || "90") || 90),
  );
  const selection = selectMobilstellaVisionPages(opts.pdfBuffer, maxPages);
  const rendered = renderPdfPagesToPngBase64(opts.pdfBuffer, {
    maxPages,
    dpi,
    pages: selection.pages,
  });

  const extracted = tryExtractPdfText(opts.pdfBuffer);
  const signals = buildExtractedPdfSignals(extracted.text);
  const textAssist =
    signals.text_available
      ? `\nPDF text hints: rooms=${signals.room_hints.slice(0, 20).join(", ") || "none"}; dims_mm sample=${signals.dimensions_mm.slice(0, 24).join(", ") || "none"}`
      : "\nPDF text layer: none (image/scanned).";

  const system = buildDrawingAnalyzeSystemPrompt();
  const user =
    buildDrawingAnalyzeUserMessage(
      opts.fileName,
      opts.priceListId,
      opts.projectName,
    ) + textAssist;

  const imageParts = rendered.images.map((img) => ({
    type: "image_url" as const,
    image_url: { url: `data:${img.mime};base64,${img.base64}` },
  }));

  const effort = config.reasoningEffort || "low";
  const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model: config.model,
    messages: [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          ...imageParts,
          {
            type: "text",
            text: user + "\n\nReturn analysis JSON only.",
          },
        ],
      },
    ],
  };
  if (isGpt6Family(config.model)) {
    params.max_completion_tokens = 6_144;
    if (effort !== "none") {
      (params as unknown as { reasoning_effort: string }).reasoning_effort =
        effort;
    } else {
      params.temperature = 0;
    }
  } else {
    params.max_tokens = 6_144;
    params.temperature = 0;
  }

  const completion = await client.chat.completions.create(params);
  const text = extractCompletionText(completion);
  const analysis = parseAnalysisFromModelText(text);
  if (rendered.warning) {
    analysis.warnings = [...analysis.warnings, rendered.warning];
  }

  return {
    analysis,
    model: config.model,
    provider_label: getImportAiConfigLabel(config),
    usage: completion.usage
      ? {
          input_tokens: completion.usage.prompt_tokens ?? 0,
          output_tokens: completion.usage.completion_tokens ?? 0,
        }
      : undefined,
  };
}
