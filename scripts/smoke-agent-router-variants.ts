import { readFileSync, existsSync } from "fs";
import { join } from "path";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";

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
  const key = process.env.AGENT_ROUTER_API_KEY?.trim() || "";
  if (!key) {
    console.error("AGENT_ROUTER_API_KEY missing");
    process.exit(1);
  }
  console.log("key loaded, len=", key.length);

  console.log("\n1) Anthropic SDK -> https://agentrouter.org model=gpt-6-astra");
  try {
    const c = new Anthropic({ apiKey: key, baseURL: "https://agentrouter.org" });
    const m = await c.messages.create({
      model: "gpt-6-astra",
      max_tokens: 32,
      messages: [{ role: "user", content: "Reply with exactly OK" }],
    });
    const text = m.content.find((b) => b.type === "text");
    console.log(
      "PASS:",
      text && text.type === "text" ? text.text.slice(0, 200) : m,
    );
  } catch (e) {
    console.log("FAIL:", e instanceof Error ? e.message.slice(0, 400) : e);
  }

  console.log("\n2) OpenAI SDK models.list -> https://agentrouter.org/v1");
  try {
    const o = new OpenAI({ apiKey: key, baseURL: "https://agentrouter.org/v1" });
    const models = await o.models.list();
    console.log(
      "PASS ids:",
      models.data?.slice(0, 8).map((x) => x.id).join(", "),
    );
  } catch (e) {
    console.log("FAIL:", e instanceof Error ? e.message.slice(0, 400) : e);
  }

  console.log("\n3) OpenAI chat gpt-6-astra");
  try {
    const o = new OpenAI({ apiKey: key, baseURL: "https://agentrouter.org/v1" });
    const r = await o.chat.completions.create({
      model: "gpt-6-astra",
      max_tokens: 32,
      messages: [{ role: "user", content: "Reply with exactly OK" }],
    });
    console.log("PASS:", r.choices[0]?.message?.content?.slice(0, 200));
  } catch (e) {
    console.log("FAIL:", e instanceof Error ? e.message.slice(0, 400) : e);
  }
}

main();
