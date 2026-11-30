import Anthropic from "@anthropic-ai/sdk";
import type { ImportAiConfig } from "@/lib/import/import-ai-config";
import { getImportAiConfigLabel } from "@/lib/import/import-ai-config";
import {
  buildDrawingAnalyzeSystemPrompt,
  buildDrawingAnalyzeUserMessage,
  type ImportPriceListId,
} from "@/lib/import/design-pdf-prompt";
import { parseAnalysisFromModelText } from "@/lib/import/phased-design-pdf-ai-parse";

export async function analyzeDrawingWithAnthropic(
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

  const base64 = opts.pdfBuffer.toString("base64");
  const system = buildDrawingAnalyzeSystemPrompt();
  const user = buildDrawingAnalyzeUserMessage(
    opts.fileName,
    opts.priceListId,
    opts.projectName,
  );

  let fullText = "";
  const stream = client.messages.stream({
    model: config.model,
    max_tokens: 6_144,
    temperature: 0,
    system,
    messages: [
      {
        role: "user",
        content: [
          {
            type: "document",
            source: {
              type: "base64",
              media_type: "application/pdf",
              data: base64,
            },
          },
          { type: "text", text: user },
        ],
      },
    ],
  });
  stream.on("text", (t) => {
    fullText += t;
  });
  const finalMessage = await stream.finalMessage();
  if (!fullText.trim()) {
    const block = finalMessage.content.find((b) => b.type === "text");
    if (block && block.type === "text") fullText = block.text;
  }
  if (!fullText.trim()) {
    throw new Error("No text response from analyze model");
  }

  return {
    analysis: parseAnalysisFromModelText(fullText),
    model: config.model,
    provider_label: getImportAiConfigLabel(config),
    usage: {
      input_tokens: finalMessage.usage.input_tokens,
      output_tokens: finalMessage.usage.output_tokens,
    },
  };
}
