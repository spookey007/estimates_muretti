import Anthropic from "@anthropic-ai/sdk";
import type { ImportAiConfig } from "@/lib/import/import-ai-config";
import {
  buildDesignPdfSystemPrompt,
  buildMeasuredBomUserMessage,
  buildRoomMapSystemPrompt,
  buildRoomMapUserMessage,
} from "@/lib/import/design-pdf-prompt";
import {
  assertApiKey,
  assertPdfSize,
  buildImportMessages,
  parseModelJsonToEstimate,
  payloadToImportResult,
  type ImportDesignPdfOptions,
} from "@/lib/import/import-design-pdf-shared";
import type { DesignPdfImportResult } from "@/lib/import/design-pdf-types";
import {
  extractJsonFromModelText,
  parseDesignPdfPayload,
} from "@/lib/import/parse-design-import";
import { getImportAiConfigLabel } from "@/lib/import/import-ai-config";
import {
  ensureClosetsForRooms,
  parseRoomMap,
  shouldUseTwoPass,
} from "@/lib/import/two-pass-room-map";

function anthropicErrorMessage(err: unknown): string {
  if (err instanceof Anthropic.APIError) {
    const body = err.error;
    const detail =
      body && typeof body === "object" && "error" in body
        ? (body as { error?: { message?: string } }).error?.message
        : undefined;
    return detail ?? err.message;
  }
  if (err instanceof Error) return err.message;
  return "Anthropic import failed";
}

async function streamPdfJson(opts: {
  client: Anthropic;
  model: string;
  system: string;
  user: string;
  base64: string;
  maxTokens: number;
}): Promise<{
  text: string;
  input_tokens: number;
  output_tokens: number;
  stop_reason: string | null;
}> {
  let fullText = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let stopReason: string | null = null;

  const stream = opts.client.messages.stream({
    model: opts.model,
    max_tokens: opts.maxTokens,
    temperature: 0,
    system: opts.system,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: opts.base64,
            },
          },
          { type: "text", text: opts.user },
        ],
      },
    ],
  });

  stream.on("text", (text) => {
    fullText += text;
  });

  const finalMessage = await stream.finalMessage();
  stopReason = finalMessage.stop_reason;
  inputTokens = finalMessage.usage.input_tokens;
  outputTokens = finalMessage.usage.output_tokens;

  if (!fullText.trim()) {
    const textBlock = finalMessage.content.find((b) => b.type === "text");
    if (textBlock && textBlock.type === "text") {
      fullText = textBlock.text;
    }
  }

  if (!fullText.trim()) {
    throw new Error("No text response from Claude");
  }
  if (stopReason === "max_tokens") {
    console.warn(
      "[import-design-pdf] Claude stopped at max_tokens; JSON may be repaired/truncated.",
    );
  }

  return {
    text: fullText,
    input_tokens: inputTokens,
    output_tokens: outputTokens,
    stop_reason: stopReason,
  };
}

export type AnthropicImportOverrides = {
  systemOverride?: string;
  userOverride?: string;
  skipTwoPass?: boolean;
};

export async function runAnthropicDesignPdfImport(
  config: ImportAiConfig,
  options: ImportDesignPdfOptions,
  overrides?: AnthropicImportOverrides,
): Promise<DesignPdfImportResult> {
  assertApiKey(config.apiKey);
  assertPdfSize(options.pdfBuffer);

  const isAgentRouter = /agentrouter\.org/i.test(config.baseURL || "");
  const client = new Anthropic({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    ...(isAgentRouter
      ? {
          defaultHeaders: {
            "User-Agent":
              process.env.AGENT_ROUTER_USER_AGENT?.trim() ||
              "opencode/1.17.12",
          },
        }
      : {}),
  });
  const base64 = options.pdfBuffer.toString("base64");
  const providerLabel = getImportAiConfigLabel(config);

  try {
    if (overrides?.skipTwoPass || !shouldUseTwoPass(options)) {
      const built = buildImportMessages(options);
      const system = overrides?.systemOverride || built.system;
      const user = overrides?.userOverride || built.user;
      const result = await streamPdfJson({
        client,
        model: config.model,
        system,
        user,
        base64,
        maxTokens: 32_768,
      });
      return parseModelJsonToEstimate(
        result.text,
        options,
        config.model,
        {
          input_tokens: result.input_tokens,
          output_tokens: result.output_tokens,
        },
        providerLabel,
      );
    }

    // Pass A — room / page map
    const passA = await streamPdfJson({
      client,
      model: config.model,
      system: buildRoomMapSystemPrompt(),
      user: buildRoomMapUserMessage(
        options.userPrompt,
        options.settings,
        options.fileName,
      ),
      base64,
      maxTokens: 4_096,
    });
    const roomMap = parseRoomMap(passA.text);

    // Pass B — full measured BOM constrained to Pass A rooms
    const priceListId = options.settings.price_list_id ?? "mobilstella-kreo-2026";
    const billingMode = options.settings.billing_mode ?? "ai_bom";
    const passB = await streamPdfJson({
      client,
      model: config.model,
      system: buildDesignPdfSystemPrompt(priceListId, billingMode),
      user: buildMeasuredBomUserMessage(
        options.userPrompt,
        {
          ...options.settings,
          project_name:
            options.settings.project_name?.trim() || roomMap.project_name,
        },
        options.fileName,
        roomMap.rooms,
      ),
      base64,
      maxTokens: 32_768,
    });

    let payload = parseDesignPdfPayload(extractJsonFromModelText(passB.text));
    payload = ensureClosetsForRooms(payload, roomMap.rooms);
    if (!payload.project_name && roomMap.project_name) {
      payload = { ...payload, project_name: roomMap.project_name };
    }
    const warnings = [
      `Two-pass takeoff: Pass A found ${roomMap.rooms.length} room(s).`,
      ...roomMap.warnings,
      ...(payload.warnings || []),
    ];
    if (roomMap.import_notes) {
      payload = {
        ...payload,
        import_notes: [roomMap.import_notes, payload.import_notes]
          .filter(Boolean)
          .join(" | "),
      };
    }
    payload = { ...payload, warnings };

    return payloadToImportResult(
      payload,
      options,
      config.model,
      {
        input_tokens: passA.input_tokens + passB.input_tokens,
        output_tokens: passA.output_tokens + passB.output_tokens,
      },
      providerLabel,
    );
  } catch (err) {
    throw new Error(anthropicErrorMessage(err));
  }
}
