import { readFileSync, existsSync } from "fs";
import { join } from "path";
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
    if (!(key in process.env) || process.env[key] === "") process.env[key] = val;
  }
}

loadEnvFile(join(process.cwd(), ".env"));

async function main() {
  const config = getImportAiConfig();
  console.log(getImportAiConfigLabel(config));
  console.log("provider=", config.provider, "base=", config.baseURL || "(native)");

  const client = new Anthropic({
    apiKey: config.apiKey,
    ...(config.baseURL ? { baseURL: config.baseURL } : {}),
    defaultHeaders: {
      "User-Agent":
        process.env.AGENT_ROUTER_USER_AGENT?.trim() || "opencode/1.17.12",
    },
  });

  const msg = await client.messages.create({
    model: config.model,
    max_tokens: 32,
    messages: [{ role: "user", content: "Reply with exactly OK" }],
  });
  const text = msg.content.find((b) => b.type === "text");
  console.log(
    "PASS:",
    text && text.type === "text" ? text.text.slice(0, 200) : "(no text)",
  );
}

main().catch((e) => {
  console.error("FAIL:", e instanceof Error ? e.message : e);
  process.exit(1);
});
