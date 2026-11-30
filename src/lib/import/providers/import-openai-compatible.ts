import OpenAI from "openai";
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
import type {
  DesignPdfClosetPayload,
  DesignPdfImportPayload,
  DesignPdfImportResult,
} from "@/lib/import/design-pdf-types";
import { buildExtractedPdfSignals } from "@/lib/import/hybrid-takeoff-accuracy";
import { tryExtractPdfText } from "@/lib/import/extract-pdf-text";
import {
  extractJsonFromModelText,
  parseDesignPdfPayload,
} from "@/lib/import/parse-design-import";
import {
  renderPdfPagesToPngBase64,
  selectMobilstellaVisionPages,
  type RenderedPdfPage,
} from "@/lib/import/pdf-pages-to-images";
import {
  ensureClosetsForRooms,
  parseRoomMap,
  shouldUseTwoPass,
} from "@/lib/import/two-pass-room-map";

function openAiErrorMessage(err: unknown): string {
  if (err instanceof OpenAI.APIError) {
    return err.message;
  }
  if (err instanceof Error) return err.message;
  return "OpenAI-compatible import failed";
}

function isAgentRouterBase(baseURL: string): boolean {
  return /agentrouter\.org/i.test(baseURL);
}

function agentRouterHeaders(baseURL: string): Record<string, string> | undefined {
  if (!isAgentRouterBase(baseURL)) return undefined;
  // Docs (co.agentrouter.org/portal): WAF rejects generic SDK User-Agents.
  return {
    "User-Agent":
      process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12",
  };
}

function normalizeChatCompletion(
  raw: unknown,
): OpenAI.Chat.Completions.ChatCompletion {
  let value: unknown = raw;
  for (let i = 0; i < 2 && typeof value === "string"; i++) {
    value = JSON.parse(value);
  }
  if (!value || typeof value !== "object") {
    throw new Error(
      `Unexpected completion type ${typeof raw}: ${String(raw).slice(0, 400)}`,
    );
  }
  const obj = value as Record<string, unknown>;
  if (!obj.choices && obj.data && typeof obj.data === "object") {
    value = obj.data;
  }
  return value as OpenAI.Chat.Completions.ChatCompletion;
}

function extractCompletionText(raw: unknown): string {
  const completion = normalizeChatCompletion(raw);
  const choice = completion.choices?.[0];
  if (!choice) {
    throw new Error(
      `No choices in completion response: ${JSON.stringify(completion).slice(0, 800)}`,
    );
  }
  const message = choice.message as OpenAI.Chat.Completions.ChatCompletionMessage & {
    reasoning_content?: string;
  };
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
  const reasoning = message?.reasoning_content;
  if (typeof reasoning === "string" && reasoning.trim()) {
    return reasoning;
  }
  const finish = choice.finish_reason ?? "unknown";
  throw new Error(
    `No text response from model (finish_reason=${finish}): ${JSON.stringify(choice).slice(0, 600)}`,
  );
}

function deepseekRequestExtras(model: string): Record<string, unknown> {
  if (!/deepseek/i.test(model)) return {};
  return {
    extra_body: { thinking: { type: "disabled" } },
  };
}

/**
 * GPT-6 family (Astra / Sol / Luna) Chat Completions constraints:
 * https://developers.openai.com/api/docs/guides/latest-model
 * - Astra / 6.1 Sol: no temperature when reasoning is active; no effort "none"
 * - Luna / gpt-6-sol: may use reasoning_effort none
 */
function gpt6ChatExtras(
  model: string,
  effortOverride?: string,
): {
  omitTemperature: boolean;
  extras: Record<string, unknown>;
} {
  const m = model.toLowerCase();
  const isGpt6 =
    /^gpt-6/.test(m) || m.includes("astra") || m.includes("luna") || /sol/.test(m);
  if (!isGpt6) return { omitTemperature: false, extras: {} };

  const effortEnv = process.env.OPENAI_REASONING_EFFORT?.trim().toLowerCase();
  const isAstraOr61Sol =
    m.includes("astra") || m.includes("gpt-6.1-sol") || m === "gpt-6.1-sol";
  const effort = (
    effortOverride ||
    effortEnv ||
    (isAstraOr61Sol ? "high" : m.includes("luna") ? "none" : "low")
  ).toLowerCase();

  return {
    omitTemperature: effort !== "none",
    extras: { reasoning_effort: effort },
  };
}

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

function buildChatCreateParams(
  config: ImportAiConfig,
  messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[],
  maxTokens = 16_384,
): OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming {
  const gpt6 = gpt6ChatExtras(config.model, config.reasoningEffort);
  const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model: config.model,
    messages,
    ...deepseekRequestExtras(config.model),
    ...gpt6.extras,
  };
  // GPT-6 family rejects max_tokens — use max_completion_tokens.
  if (isGpt6Family(config.model)) {
    params.max_completion_tokens = maxTokens;
  } else {
    params.max_tokens = maxTokens;
  }
  if (!gpt6.omitTemperature) {
    params.temperature = 0;
  }
  return params;
}

function normalizeRoomKey(room: string): string {
  return room
    .toLowerCase()
    .replace(/elevation\s*[ab]/gi, "")
    .replace(/[-–—]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mergeClosetPayloads(
  parts: DesignPdfImportPayload[],
): DesignPdfImportPayload {
  const byRoom = new Map<string, DesignPdfClosetPayload>();
  const warnings: string[] = [];
  let project_name = parts[0]?.project_name || "Imported project";
  let import_notes = "";

  for (const p of parts) {
    if (p.project_name) project_name = p.project_name;
    if (p.import_notes) {
      import_notes = import_notes
        ? `${import_notes} | ${p.import_notes}`
        : p.import_notes;
    }
    if (p.warnings?.length) warnings.push(...p.warnings);
    for (const c of p.closets || []) {
      const key = normalizeRoomKey(c.room || "unnamed");
      const existing = byRoom.get(key);
      if (!existing) {
        byRoom.set(key, {
          room: c.room,
          page_hint: c.page_hint,
          lines: [...(c.lines || [])],
        });
      } else {
        existing.lines.push(...(c.lines || []));
        if (c.page_hint && existing.page_hint && !existing.page_hint.includes(c.page_hint)) {
          existing.page_hint = `${existing.page_hint}; ${c.page_hint}`;
        }
      }
    }
  }

  return {
    project_name,
    measurement_unit: parts[0]?.measurement_unit,
    measurement_basis: parts[0]?.measurement_basis,
    system: parts[0]?.system,
    finish: parts[0]?.finish,
    warnings: [...new Set(warnings)],
    import_notes: import_notes || undefined,
    closets: [...byRoom.values()],
  };
}

function buildHybridAssistBlock(pdfBuffer: Buffer): string {
  const extracted = tryExtractPdfText(pdfBuffer);
  const signals = buildExtractedPdfSignals(extracted.text);
  if (!signals.text_available) {
    return "\n\n## PDF text-layer assist\n(none — scanned/image PDF; rely on page images)";
  }
  const dims = signals.dimensions_mm.slice(0, 48).join(", ");
  const rooms = signals.room_hints.slice(0, 24).join(", ");
  return [
    "",
    "## PDF text-layer assist (cross-check against page images)",
    `Room/closet keywords found: ${rooms || "(none)"}`,
    `Sample printed dimensions converted to mm: ${dims || "(none)"}`,
    "Prefer labeled sheet titles. Merge Elevation A+B of the SAME bedroom into ONE closets[] entry.",
    "Skip His Closet / Her Closet (lacquer/Dallagnese) unless explicitly requested.",
    "Include Laundry if a laundry elevation/plan is drawn (not only the cover title).",
  ].join("\n");
}

async function completeVisionBatch(
  client: OpenAI,
  config: ImportAiConfig,
  system: string,
  user: string,
  images: RenderedPdfPage[],
  batchLabel: string,
): Promise<{ text: string; usage?: { prompt_tokens?: number; completion_tokens?: number } }> {
  const imageParts: OpenAI.Chat.Completions.ChatCompletionContentPart[] =
    images.map((img) => ({
      type: "image_url",
      image_url: {
        url: `data:${img.mime};base64,${img.base64}`,
      },
    }));
  const pageList = images.map((i) => i.page).join(",");
  const completion = await client.chat.completions.create(
    buildChatCreateParams(config, [
      { role: "system", content: system },
      {
        role: "user",
        content: [
          ...imageParts,
          {
            type: "text",
            text:
              user +
              `\n\n(Vision batch ${batchLabel}: PDF pages [${pageList}]. Return FULL takeoff JSON for closets visible in THESE pages only.)`,
          },
        ],
      },
    ]),
  );
  return {
    text: extractCompletionText(completion),
    usage: completion.usage
      ? {
          prompt_tokens: completion.usage.prompt_tokens,
          completion_tokens: completion.usage.completion_tokens,
        }
      : undefined,
  };
}

async function completeWithPageImages(
  client: OpenAI,
  config: ImportAiConfig,
  options: ImportDesignPdfOptions,
  system: string,
  user: string,
): Promise<{
  payload: DesignPdfImportPayload;
  renderWarning?: string;
  usage?: { input_tokens: number; output_tokens: number };
}> {
  const maxPages = Math.min(
    16,
    Math.max(1, Number(process.env.AGENT_ROUTER_PDF_MAX_PAGES || "16") || 16),
  );
  const dpi = Math.min(
    150,
    Math.max(72, Number(process.env.AGENT_ROUTER_PDF_DPI || "90") || 90),
  );
  const batchSize = Math.min(
    10,
    Math.max(4, Number(process.env.AGENT_ROUTER_PDF_BATCH_SIZE || "8") || 8),
  );

  const selection = selectMobilstellaVisionPages(options.pdfBuffer, maxPages);
  const rendered = renderPdfPagesToPngBase64(options.pdfBuffer, {
    maxPages,
    dpi,
    pages: selection.pages,
  });

  const warnings: string[] = [];
  if (rendered.warning) warnings.push(rendered.warning);
  if (selection.skipped.length) {
    warnings.push(
      `Skipped His/Her (Dallagnese) pages: ${selection.skipped.join(", ")}`,
    );
  }

  const hybridUser = user + buildHybridAssistBlock(options.pdfBuffer);
  const images = rendered.images;
  const batches: RenderedPdfPage[][] = [];
  for (let i = 0; i < images.length; i += batchSize) {
    batches.push(images.slice(i, i + batchSize));
  }

  let inputTokens = 0;
  let outputTokens = 0;
  const payloads: DesignPdfImportPayload[] = [];

  for (let b = 0; b < batches.length; b++) {
    const batch = batches[b];
    const label = `${b + 1}/${batches.length}`;
    const out = await completeVisionBatch(
      client,
      config,
      system,
      hybridUser,
      batch,
      label,
    );
    if (out.usage?.prompt_tokens) inputTokens += out.usage.prompt_tokens;
    if (out.usage?.completion_tokens) {
      outputTokens += out.usage.completion_tokens;
    }
    try {
      const raw = extractJsonFromModelText(out.text);
      payloads.push(parseDesignPdfPayload(raw));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      warnings.push(`Batch ${label} JSON parse issue: ${msg.slice(0, 200)}`);
      // Try anyway via outer parse if single batch
      if (batches.length === 1) throw err;
    }
  }

  if (payloads.length === 0) {
    throw new Error("Vision import produced no parseable takeoff JSON");
  }

  const merged = mergeClosetPayloads(payloads);
  if (warnings.length) {
    merged.warnings = [...(merged.warnings || []), ...warnings];
  }

  return {
    payload: merged,
    renderWarning: warnings[0],
    usage:
      inputTokens || outputTokens
        ? { input_tokens: inputTokens, output_tokens: outputTokens }
        : undefined,
  };
}

export type OpenAiImportOverrides = {
  systemOverride?: string;
  userOverride?: string;
  skipTwoPass?: boolean;
};

export async function importDesignPdfWithOpenAiCompatible(
  config: ImportAiConfig,
  options: ImportDesignPdfOptions,
  overrides?: OpenAiImportOverrides,
): Promise<DesignPdfImportResult> {
  assertApiKey(config.apiKey);
  assertPdfSize(options.pdfBuffer);

  if (!config.baseURL) {
    throw new Error(
      "Base URL is required for OpenAI-compatible providers (AGENT_ROUTER_API_BASE or ANTHROPIC_BASE_URL)",
    );
  }

  const built = buildImportMessages(options);
  const system = overrides?.systemOverride || built.system;
  const user = overrides?.userOverride || built.user;
  const defaultHeaders = agentRouterHeaders(config.baseURL);
  // Vision PDF batches can exceed the SDK default (~10m) on AgentRouter Astra.
  const timeoutMs = Math.max(
    120_000,
    Number(process.env.AGENT_ROUTER_TIMEOUT_MS || "600000") || 600_000,
  );
  const client = new OpenAI({
    apiKey: config.apiKey,
    baseURL: config.baseURL,
    timeout: timeoutMs,
    ...(defaultHeaders ? { defaultHeaders } : {}),
  });

  // GPT-6 Astra/Sol/Luna support image_input; page PNGs are more reliable than PDF file parts.
  const preferImages =
    isAgentRouterBase(config.baseURL) ||
    /api\.openai\.com/i.test(config.baseURL) ||
    process.env.AGENT_ROUTER_PDF_AS_IMAGES === "1" ||
    process.env.OPENAI_PDF_AS_IMAGES === "1";

  const useTwoPass =
    !overrides?.skipTwoPass && shouldUseTwoPass(options) && preferImages;

  if (preferImages) {
    let out: Awaited<ReturnType<typeof completeWithPageImages>>;
    const twoPassNotes: string[] = [];

    if (useTwoPass) {
      // Pass A — room / page map (all selected pages, smaller token budget)
      const maxPages = Math.min(
        16,
        Math.max(1, Number(process.env.AGENT_ROUTER_PDF_MAX_PAGES || "16") || 16),
      );
      const dpi = Math.min(
        150,
        Math.max(72, Number(process.env.AGENT_ROUTER_PDF_DPI || "90") || 90),
      );
      const selection = selectMobilstellaVisionPages(options.pdfBuffer, maxPages);
      const rendered = renderPdfPagesToPngBase64(options.pdfBuffer, {
        maxPages,
        dpi,
        pages: selection.pages,
      });
      const passAUser =
        buildRoomMapUserMessage(
          options.userPrompt,
          options.settings,
          options.fileName,
        ) + buildHybridAssistBlock(options.pdfBuffer);
      const passA = await completeVisionBatch(
        client,
        config,
        buildRoomMapSystemPrompt(),
        passAUser,
        rendered.images,
        "room-map",
      );
      const roomMap = parseRoomMap(passA.text);
      twoPassNotes.push(
        `Two-pass takeoff: Pass A found ${roomMap.rooms.length} room(s).`,
        ...roomMap.warnings,
      );

      const priceListId =
        options.settings.price_list_id ?? "mobilstella-kreo-2026";
      const billingMode = options.settings.billing_mode ?? "ai_bom";
      const passBSystem = buildDesignPdfSystemPrompt(priceListId, billingMode);
      const passBUser = buildMeasuredBomUserMessage(
        options.userPrompt,
        {
          ...options.settings,
          project_name:
            options.settings.project_name?.trim() || roomMap.project_name,
        },
        options.fileName,
        roomMap.rooms,
      );
      out = await completeWithPageImages(
        client,
        config,
        options,
        passBSystem,
        passBUser,
      );
      out.payload = ensureClosetsForRooms(out.payload, roomMap.rooms);
      if (!out.payload.project_name && roomMap.project_name) {
        out.payload = {
          ...out.payload,
          project_name: roomMap.project_name,
        };
      }
      if (roomMap.import_notes) {
        out.payload = {
          ...out.payload,
          import_notes: [roomMap.import_notes, out.payload.import_notes]
            .filter(Boolean)
            .join(" | "),
        };
      }
      const aIn = passA.usage?.prompt_tokens ?? 0;
      const aOut = passA.usage?.completion_tokens ?? 0;
      out.usage = {
        input_tokens: (out.usage?.input_tokens ?? 0) + aIn,
        output_tokens: (out.usage?.output_tokens ?? 0) + aOut,
      };
    } else {
      out = await completeWithPageImages(
        client,
        config,
        options,
        system,
        user,
      );
    }

    if (twoPassNotes.length) {
      out.payload = {
        ...out.payload,
        warnings: [...twoPassNotes, ...(out.payload.warnings || [])],
      };
    }

    const result = payloadToImportResult(
      out.payload,
      options,
      config.model,
      out.usage,
    );
    if (out.renderWarning) result.warnings.unshift(out.renderWarning);
    if (out.payload.warnings?.length) {
      for (const w of out.payload.warnings) {
        if (!result.warnings.includes(w)) result.warnings.push(w);
      }
    }
    return result;
  }

  const pdfBase64 = options.pdfBuffer.toString("base64");
  let completion: OpenAI.Chat.Completions.ChatCompletion;
  let renderWarning: string | undefined;
  try {
    completion = await client.chat.completions.create(
      buildChatCreateParams(config, [
        { role: "system", content: system },
        {
          role: "user",
          content: [
            {
              type: "file",
              file: {
                filename: options.fileName,
                file_data: `data:application/pdf;base64,${pdfBase64}`,
              },
            } as OpenAI.Chat.Completions.ChatCompletionContentPart,
            { type: "text", text: user + buildHybridAssistBlock(options.pdfBuffer) },
          ],
        },
      ]),
    );
  } catch (err) {
    const msg = openAiErrorMessage(err);
    if (/402|budget pool|quota has been exhausted|401|unauthorized client/i.test(msg)) {
      throw new Error(msg);
    }
    try {
      const out = await completeWithPageImages(
        client,
        config,
        options,
        system,
        user,
      );
      const result = payloadToImportResult(
        out.payload,
        options,
        config.model,
        out.usage,
      );
      if (out.renderWarning) result.warnings.unshift(out.renderWarning);
      return result;
    } catch (err2) {
      const msg2 = openAiErrorMessage(err2);
      throw new Error(
        `OpenAI-compatible PDF import failed.\nPDF upload: ${msg}\nImage fallback: ${msg2}`,
      );
    }
  }

  const text = extractCompletionText(completion);
  const result = parseModelJsonToEstimate(
    text,
    options,
    config.model,
    completion.usage
      ? {
          input_tokens: completion.usage.prompt_tokens ?? 0,
          output_tokens: completion.usage.completion_tokens ?? 0,
        }
      : undefined,
  );
  if (renderWarning) result.warnings.unshift(renderWarning);
  return result;
}
