/**
 * Vision ping + model list for AgentRouter.
 * Run: npx tsx scripts/smoke-agent-router-vision.ts
 */
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import OpenAI from "openai";
import {
  getImportAiConfig,
  getImportAiConfigLabel,
} from "../src/lib/import/import-ai-config";

function loadEnv(path: string) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf-8").split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const i = t.indexOf("=");
    if (i < 0) continue;
    const key = t.slice(0, i).trim();
    let val = t.slice(i + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env) || !process.env[key]) process.env[key] = val;
  }
}

loadEnv(join(process.cwd(), ".env"));

const config = getImportAiConfig();
console.log("=== AgentRouter vision smoke ===");
console.log("Label:", getImportAiConfigLabel(config));
console.log("Base:", config.baseURL);

const client = new OpenAI({
  apiKey: config.apiKey,
  baseURL: config.baseURL,
  defaultHeaders: {
    "User-Agent":
      process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12",
  },
});

// 1x1 red PNG
const png =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

async function tryModel(model: string) {
  console.log(`\n=== vision ping ${model} ===`);
  try {
    const completion = await client.chat.completions.create({
      model,
      max_tokens: 64,
      temperature: 0,
      messages: [
        {
          role: "user",
          content: [
            {
              type: "image_url",
              image_url: { url: `data:image/png;base64,${png}` },
            },
            {
              type: "text",
              text: "What color is this 1x1 pixel image? Reply with one word.",
            },
          ],
        },
      ],
    });
    console.log("keys", Object.keys(completion || {}));
    console.log(
      "choices?",
      Array.isArray(completion?.choices),
      "len",
      completion?.choices?.length,
    );
    console.log("raw slice", JSON.stringify(completion).slice(0, 600));
    console.log("text", completion?.choices?.[0]?.message?.content);
  } catch (e: unknown) {
    const err = e as { status?: number; message?: string };
    console.log("ERR", err?.status, (err?.message || String(e)).slice(0, 500));
  }
}

async function listModels() {
  try {
    const base = (config.baseURL || "").replace(/\/$/, "");
    const r = await fetch(`${base}/models`, {
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        "User-Agent":
          process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12",
      },
    });
    const j = (await r.json()) as {
      data?: Array<{ id?: string }>;
      models?: Array<{ id?: string } | string>;
    };
    const ids = (j.data || j.models || [])
      .map((m) => (typeof m === "string" ? m : m.id || ""))
      .filter(Boolean);
    const visionish = ids.filter((id) =>
      /gpt|astra|claude|vision|4o|glm|kimi|qwen|gemini|sol/i.test(id),
    );
    console.log("models status", r.status, "count", ids.length);
    console.log(
      "sample vision-ish:",
      visionish.slice(0, 50).join(", ") || "(none)",
    );
    console.log(
      "deepseek:",
      ids.filter((id) => /deepseek/i.test(id)).slice(0, 20).join(", "),
    );
  } catch (e: unknown) {
    console.log("list models err", e instanceof Error ? e.message : e);
  }
}

async function main() {
  await listModels();
  const models = [
    process.env.AGENT_ROUTER_MODEL || "deepseek-v4-flash",
    "deepseek-v4-flash",
    "gpt-6-astra",
    "gpt-4o",
    "gpt-5.5",
    "glm-5.1",
  ];
  const seen = new Set<string>();
  for (const m of models) {
    if (seen.has(m)) continue;
    seen.add(m);
    await tryModel(m);
  }
}

main().catch((err) => {
  console.error("FAIL", err);
  process.exit(1);
});
