import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import OpenAI from "openai";
import { query } from "@/lib/db/client";
import { sheetReaderModel, type SheetReaderConfig } from "@/lib/import/import-ai-config";
import type { AiJob } from "@/ost/ai-job";
import { buildSheetPrompt, parseConditionTakeoff, type AiConditionRequest } from "@/ost/sheet-read";

export type { AiJob };

type JobRow = {
  id: string;
  bid_id: string;
  bid_name: string;
  page_id: string;
  page_label: string;
  view_id: string;
  area_id: string;
  status: AiJob["status"];
  error: string;
  conditions: AiJob["conditions"];
  result: AiJob["result"];
  created_at: Date | string;
};

const globalJobs = globalThis as { __ostAiJobs?: Map<string, Promise<void>> };
const jobs = globalJobs.__ostAiJobs ?? new Map<string, Promise<void>>();
globalJobs.__ostAiJobs = jobs;

export async function listAiJobs(userId: string): Promise<AiJob[]> {
  await query(
    `UPDATE ost_ai_jobs
     SET status = 'failed', error = 'This read stopped before a result came back. Run it again.', updated_at = NOW()
     WHERE user_id = $1 AND status = 'running' AND updated_at < NOW() - INTERVAL '8 minutes'`,
    [userId],
  );
  const found = await query<JobRow>(
    `SELECT id, bid_id, bid_name, page_id, page_label, view_id, area_id, status, error, conditions, result, created_at
     FROM ost_ai_jobs
     WHERE user_id = $1 AND status IN ('running', 'ready', 'failed')
     ORDER BY created_at DESC
     LIMIT 20`,
    [userId],
  );
  return found.rows.map(toJob);
}

export async function startAiJob(input: {
  userId: string;
  bidId: string;
  bidName: string;
  pageId: string;
  pageLabel: string;
  viewId: string;
  areaId: string;
  unitSystem: "imperial" | "metric";
  conditions: AiConditionRequest[];
  image: string;
}): Promise<AiJob> {
  const inserted = await query<JobRow>(
    `INSERT INTO ost_ai_jobs (user_id, bid_id, bid_name, page_id, page_label, view_id, area_id, unit_system, conditions)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
     RETURNING id, bid_id, bid_name, page_id, page_label, view_id, area_id, status, error, conditions, result, created_at`,
    [input.userId, input.bidId, input.bidName.slice(0, 120), input.pageId, input.pageLabel.slice(0, 80), input.viewId, input.areaId, input.unitSystem, JSON.stringify(input.conditions)],
  );
  return toJob(inserted.rows[0]);
}

export function runAiJob(id: string, userId: string, unitSystem: "imperial" | "metric", conditions: AiConditionRequest[], image: string): Promise<void> {
  const work = finishAiJob(id, userId, unitSystem, conditions, image).finally(() => jobs.delete(id));
  jobs.set(id, work);
  return work;
}

export async function setAiJobStatus(userId: string, id: string, status: "applied" | "dismissed"): Promise<boolean> {
  const updated = await query(
    `UPDATE ost_ai_jobs SET status = $3, updated_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status IN ('ready', 'failed', 'running')`,
    [id, userId, status],
  );
  return (updated.rowCount ?? 0) > 0;
}

function isGpt6(model: string): boolean {
  const name = model.toLowerCase();
  return /^gpt-6/.test(name) || name.includes("astra") || name.includes("luna") || name.includes("sol");
}

async function finishAiJob(id: string, userId: string, unitSystem: "imperial" | "metric", conditions: AiConditionRequest[], image: string): Promise<void> {
  const beat = setInterval(() => {
    void query(
      `UPDATE ost_ai_jobs SET updated_at = NOW() WHERE id = $1 AND user_id = $2 AND status = 'running'`,
      [id, userId],
    ).catch(() => undefined);
  }, 15000);
  const reader = sheetReaderModel();
  try {
    if (!reader.apiKey) throw new Error(`No ${reader.provider} key is configured for the sheet reader.`);
    console.log(`[ost-ai] reading ${id} with ${reader.provider} ${reader.model}`);
    const raw = await readSheet(reader, buildSheetPrompt(unitSystem, conditions), image);
    if (!raw.trim()) throw new Error("The sheet reader returned an empty result.");
    const read = parseConditionTakeoff(raw, conditions);
    await query(
      `UPDATE ost_ai_jobs SET status = 'ready', result = $3::jsonb, error = '', updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND status IN ('running', 'failed')`,
      [id, userId, JSON.stringify(read)],
    );
    console.log(`[ost-ai] ready ${id}`);
  } catch (error) {
    const raw = error instanceof Error ? error.message.replace(/sk-[A-Za-z0-9_-]+/g, "sk-…") : "The sheet reader failed";
    const message = /timed out/i.test(raw)
      ? "The sheet reader took too long and was stopped. Run it again."
      : /^400\b/.test(raw)
        ? "The sheet reader rejected the request. Run it again."
        : raw;
    console.error(`[ost-ai] failed ${id}: ${message.slice(0, 180)}`);
    await query(
      `UPDATE ost_ai_jobs SET status = 'failed', error = $3, updated_at = NOW()
       WHERE id = $1 AND user_id = $2 AND (status = 'running' OR error LIKE 'This read stopped%')`,
      [id, userId, message.slice(0, 180)],
    );
  } finally {
    clearInterval(beat);
  }
}

const SHEET_SYSTEM = "You trace selected conditions on one construction plan sheet. Follow the drawn linework. Reply with JSON only. Do not invent objects that are not drawn, and do not trace dimensions, notes, or the title block as takeoff.";

async function readSheet(reader: SheetReaderConfig, prompt: string, image: string): Promise<string> {
  if (reader.provider === "claude") return readWithClaude(reader, prompt, image);
  if (reader.provider === "gemini") return readWithGemini(reader, prompt, image);
  return readWithOpenAI(reader, prompt, image);
}

async function readWithOpenAI(reader: SheetReaderConfig, prompt: string, image: string): Promise<string> {
  const headers = /agentrouter\.org/i.test(reader.baseURL)
    ? { "User-Agent": process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12" }
    : undefined;
  const client = new OpenAI({
    apiKey: reader.apiKey,
    timeout: 120_000,
    ...(reader.baseURL ? { baseURL: reader.baseURL } : {}),
    ...(headers ? { defaultHeaders: headers } : {}),
  });
  const params: OpenAI.Chat.Completions.ChatCompletionCreateParamsNonStreaming = {
    model: reader.model,
    messages: [
      { role: "system", content: SHEET_SYSTEM },
      {
        role: "user",
        content: [
          { type: "text", text: prompt },
          { type: "image_url", image_url: { url: `data:image/jpeg;base64,${image}`, detail: "high" } },
        ],
      },
    ],
  };
  if (isGpt6(reader.model)) {
    params.max_completion_tokens = 8000;
    if (reader.effort !== "none") (params as unknown as { reasoning_effort: string }).reasoning_effort = reader.effort;
  } else {
    params.max_tokens = 8000;
    params.temperature = 0;
  }
  const completion = await client.chat.completions.create(params);
  const choice = completion.choices[0];
  const raw = extractSheetText(choice?.message);
  if (!raw.trim() && choice?.finish_reason === "length") {
    throw new Error("The sheet reader ran out of room before the trace. Run it again.");
  }
  return raw;
}

async function readWithClaude(reader: SheetReaderConfig, prompt: string, image: string): Promise<string> {
  const client = new Anthropic({
    apiKey: reader.apiKey,
    timeout: 120_000,
    ...(reader.baseURL ? { baseURL: reader.baseURL } : {}),
    ...(/agentrouter\.org/i.test(reader.baseURL)
      ? { defaultHeaders: { "User-Agent": process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12" } }
      : {}),
  });
  const message = await client.messages.create({
    model: reader.model,
    max_tokens: 8000,
    system: SHEET_SYSTEM,
    messages: [{
      role: "user",
      content: [
        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: image } },
        { type: "text", text: prompt },
      ],
    }],
  });
  return message.content.map((block) => block.type === "text" ? block.text : "").join("\n");
}

async function readWithGemini(reader: SheetReaderConfig, prompt: string, image: string): Promise<string> {
  const model = new GoogleGenerativeAI(reader.apiKey).getGenerativeModel({
    model: reader.model,
    systemInstruction: SHEET_SYSTEM,
  });
  const response = await model.generateContent([
    { inlineData: { mimeType: "image/jpeg", data: image } },
    { text: prompt },
  ]);
  return response.response.text();
}

function extractSheetText(message: unknown): string {
  if (!message || typeof message !== "object") return "";
  const record = message as Record<string, unknown>;
  const content = collectText(record.content);
  if (content.includes("{")) return content;
  const reasoning = collectText(record.reasoning_content ?? record.reasoning);
  if (reasoning.includes("{")) return reasoning;
  return content || reasoning;
}

function collectText(value: unknown, depth = 0): string {
  if (depth > 6 || value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map((item) => collectText(item, depth + 1)).filter(Boolean).join("\n");
  if (typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  return ["text", "content", "output_text", "reasoning_content", "refusal"]
    .map((key) => collectText(record[key], depth + 1))
    .filter((part) => part.trim())
    .join("\n");
}

function toJob(row: JobRow): AiJob {
  return {
    id: row.id,
    bidId: row.bid_id,
    bidName: row.bid_name,
    pageId: row.page_id,
    pageLabel: row.page_label,
    viewId: row.view_id,
    areaId: row.area_id,
    status: row.status,
    error: row.error ?? "",
    conditions: Array.isArray(row.conditions) ? row.conditions : [],
    result: row.result,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  };
}
