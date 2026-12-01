import { after, NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { sheetReaderModel } from "@/lib/import/import-ai-config";
import { runAiJob, startAiJob } from "@/lib/ost/ai-jobs";
import { importPostRateLimit } from "@/lib/security/rate-limit-config";
import type { AiConditionRequest } from "@/ost/sheet-read";
import type { ConditionStyle } from "@/ost/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_IMAGE = 1_800_000;
const STYLES = new Set<ConditionStyle>(["linear", "area", "count", "attachment"]);

function requestsFrom(value: unknown): AiConditionRequest[] {
  if (!Array.isArray(value)) return [];
  const requests: AiConditionRequest[] = [];
  for (const row of value) {
    if (!row || typeof row !== "object") continue;
    const item = row as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id.trim().slice(0, 80) : "";
    const name = typeof item.name === "string" ? item.name.trim().slice(0, 80) : "";
    const style = typeof item.style === "string" ? item.style : "";
    if (!id || !name || !STYLES.has(style as ConditionStyle)) continue;
    requests.push({ id, name, style: style as ConditionStyle });
    if (requests.length >= 12) break;
  }
  return requests;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

export const POST = withSecureApi(
  async (req, ctx) => {
    const config = sheetReaderModel();
    if (!config.apiKey) {
      return NextResponse.json({ error: `No ${config.provider} key is configured for the sheet reader.` }, { status: 503 });
    }
    const body = await req.json().catch(() => null) as {
      image?: unknown;
      unitSystem?: unknown;
      conditions?: unknown;
      bidId?: unknown;
      bidName?: unknown;
      pageId?: unknown;
      pageLabel?: unknown;
      viewId?: unknown;
      areaId?: unknown;
    } | null;
    const image = typeof body?.image === "string" ? body.image.replace(/\s/g, "") : "";
    const unitSystem = body?.unitSystem === "metric" ? "metric" : "imperial";
    const requests = requestsFrom(body?.conditions);
    const bidId = text(body?.bidId, 80);
    const pageId = text(body?.pageId, 80);
    if (!requests.length) return NextResponse.json({ error: "Choose at least one condition." }, { status: 400 });
    if (!bidId || !pageId) return NextResponse.json({ error: "This sheet is missing from the bid." }, { status: 400 });
    if (!/^[A-Za-z0-9+/]+=*$/.test(image) || image.length < 1000 || image.length > MAX_IMAGE) {
      return NextResponse.json({ error: "The sheet image could not be sent." }, { status: 400 });
    }
    const job = await startAiJob({
      userId: ctx.auth.sub,
      bidId,
      bidName: text(body?.bidName, 120),
      pageId,
      pageLabel: text(body?.pageLabel, 80),
      viewId: text(body?.viewId, 80) || "base",
      areaId: text(body?.areaId, 80),
      unitSystem,
      conditions: requests,
      image,
    });
    const work = runAiJob(job.id, ctx.auth.sub, unitSystem, requests, image);
    try {
      after(work);
    } catch (error) {
      console.error("[ost-ai] keeping the read alive failed", error instanceof Error ? error.message : "");
    }
    return NextResponse.json({ job });
  },
  { rateLimit: importPostRateLimit.limit, windowSec: importPostRateLimit.windowSec },
);
