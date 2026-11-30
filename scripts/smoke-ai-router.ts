/**
 * Smoke-test AI router / model from env (Teamorouter + gpt-6-astra, etc.).
 * Run: npx tsx scripts/smoke-ai-router.ts
 *
 * Does not print secrets. Exits 0 on success.
 */
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import {
  getImportAiConfig,
  getImportAiConfigLabel,
} from "../src/lib/import/import-ai-config";

function loadEnvFile(path: string) {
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
    // Shell-exported vars win over .env for this smoke test
    if (!(key in process.env) || process.env[key] === "") {
      process.env[key] = val;
    }
  }
}

loadEnvFile(join(process.cwd(), ".env"));

const config = getImportAiConfig();
console.log("=== AI router smoke test ===");
console.log("Label:", getImportAiConfigLabel(config));
console.log("Provider:", config.provider);
console.log("Model:", config.model);
console.log("Base URL:", config.baseURL || "(native Anthropic)");
console.log(
  "API key/token:",
  config.apiKey
    ? `set (${config.apiKey.slice(0, 6)}… len=${config.apiKey.length})`
    : "MISSING",
);

if (!config.apiKey) {
  console.error(
    "\nFAIL: No token. Set ANTHROPIC_AUTH_TOKEN (Teamorouter) or ANTHROPIC_API_KEY / OPENAI_API_KEY.",
  );
  process.exit(1);
}

async function main() {
  if (config.provider === "openai-compatible") {
    if (!config.baseURL) {
      console.error("FAIL: BASE_URL required for openai-compatible");
      process.exit(1);
    }
    const isAgentRouter = /agentrouter\.org/i.test(config.baseURL);
    const client = new OpenAI({
      apiKey: config.apiKey,
      baseURL: config.baseURL,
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
    console.log("\nCalling chat.completions (tiny ping)...");
    if (isAgentRouter) {
      console.log(
        "AgentRouter User-Agent:",
        process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12",
      );
    }
    const isGpt6 =
      /^gpt-6/i.test(config.model) ||
      /astra|luna|sol/i.test(config.model);
    const completion = await client.chat.completions.create({
      model: config.model,
      ...(isGpt6
        ? { max_completion_tokens: 64, reasoning_effort: "low" as const }
        : { max_tokens: 32, temperature: 0 }),
      messages: [
        {
          role: "user",
          content: 'Reply with exactly: {"ok":true}',
        },
      ],
    });
    const choice = completion.choices?.[0];
    const text =
      typeof choice?.message?.content === "string"
        ? choice.message.content
        : JSON.stringify(choice ?? completion).slice(0, 300);
    console.log("Response:", text.slice(0, 300));
    console.log(
      "Usage:",
      completion.usage
        ? `in=${completion.usage.prompt_tokens} out=${completion.usage.completion_tokens}`
        : "n/a",
    );
    if (!choice?.message?.content) {
      console.error("\nFAIL: empty choices in completion response");
      process.exit(1);
    }
    console.log(
      "\nPASS: OpenAI-compatible / AgentRouter endpoint works with this env.",
    );
    return;
  }

  if (config.provider === "anthropic") {
    const client = new Anthropic({ apiKey: config.apiKey });
    console.log("\nCalling Anthropic messages (tiny ping)...");
    const msg = await client.messages.create({
      model: config.model,
      max_tokens: 32,
      messages: [{ role: "user", content: 'Reply with exactly: {"ok":true}' }],
    });
    const block = msg.content.find((b) => b.type === "text");
    console.log("Response:", block && block.type === "text" ? block.text.slice(0, 200) : "");
    console.log("\nPASS: Native Anthropic works with this env.");
    return;
  }

  console.log("\nSKIP: Gemini smoke not implemented in this script.");
}

main().catch((err) => {
  console.error("\nFAIL:", err instanceof Error ? err.message : err);
  process.exit(1);
});
