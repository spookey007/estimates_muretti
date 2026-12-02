import { after, NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { runEstimateJob, startEstimateJob } from "@/lib/ost/estimate-jobs";
import { sheetReaderModel } from "@/lib/import/import-ai-config";
import { importPostRateLimit } from "@/lib/security/rate-limit-config";
import { priceGroups, type PriceFamily } from "@/ost/price-book";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_IMAGE = 1_600_000;
const MAX_PARTS = 12;

export const POST = withSecureApi(
  async (req, ctx) => {
    const config = sheetReaderModel();
    if (!config.apiKey) {
      return NextResponse.json({ error: `No ${config.provider} key is configured for the sheet reader.` }, { status: 503 });
    }
    const body = await req.json().catch(() => null) as {
      image?: unknown;
      images?: unknown;
      bidId?: unknown;
      pageId?: unknown;
      pageLabel?: unknown;
      prompt?: unknown;
      group?: unknown;
      copies?: unknown;
      family?: unknown;
    } | null;
    const images = sheetImages(body);
    const bidId = text(body?.bidId, 80);
    const pageId = text(body?.pageId, 80);
    const pageLabel = text(body?.pageLabel, 80);
    const customPrompt = text(body?.prompt, 2000);
    const group = text(body?.group, 8);
    const family: PriceFamily = body?.family === "vanity" ? "vanity" : "kitchen";
    const copies = Math.max(1, Math.min(500, Math.round(Number(body?.copies) || 1)));
    if (!bidId || !pageId) return NextResponse.json({ error: "This sheet is missing from the bid." }, { status: 400 });
    if (!priceGroups().includes(group || "1")) return NextResponse.json({ error: "Choose a price group from the catalog." }, { status: 400 });
    if (!images) return NextResponse.json({ error: "The sheet image could not be sent." }, { status: 400 });
    const job = await startEstimateJob({ userId: ctx.auth.sub, bidId, pageId, pageLabel });
    const work = runEstimateJob({
      id: job.id,
      userId: ctx.auth.sub,
      pageLabel,
      customPrompt,
      group: group || "1",
      copies,
      family,
      images,
    });
    try {
      after(work);
    } catch (error) {
      console.error("[ost-estimate] keeping the estimate alive failed", error instanceof Error ? error.message : "");
    }
    return NextResponse.json({ job });
  },
  { rateLimit: importPostRateLimit.limit, windowSec: importPostRateLimit.windowSec },
);

function sheetImages(body: { image?: unknown; images?: unknown } | null): string[] | null {
  const raw = Array.isArray(body?.images) ? body.images : body?.image != null ? [body.image] : [];
  const images = raw
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.replace(/\s/g, ""))
    .filter((item) => item.length > 0);
  if (images.length < 1 || images.length > MAX_PARTS) return null;
  if (images.some((item) => !/^[A-Za-z0-9+/]+=*$/.test(item) || item.length < 1000 || item.length > MAX_IMAGE)) return null;
  return images;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
