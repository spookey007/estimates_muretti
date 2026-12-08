import { after, NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { getGuidedEstimate, listGuidedEstimates, priceEstimate, startScope, startStudy, updateEstimateDraft } from "@/lib/ost/guided-estimates";
import { importPostRateLimit } from "@/lib/security/rate-limit-config";
import { cleanGroups, type EstimateScope } from "@/ost/estimate-guide";
import type { PriceFamily } from "@/ost/price-book";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_IMAGE = 1_600_000;
const MAX_PARTS = 12;

export const GET = withSecureApi(async (req, ctx) => {
  const url = new URL(req.url);
  const id = text(url.searchParams.get("id"), 80);
  if (id) {
    const estimate = await getGuidedEstimate(ctx.auth.sub, id);
    if (!estimate) return NextResponse.json({ error: "That estimate could not be found." }, { status: 404 });
    return NextResponse.json({ estimate });
  }
  const bidId = text(url.searchParams.get("bidId"), 80);
  if (!bidId) return NextResponse.json({ error: "Open a bid first." }, { status: 400 });
  const estimates = await listGuidedEstimates(ctx.auth.sub, bidId);
  return NextResponse.json({ estimates });
}, { requireCsrf: false });

export const POST = withSecureApi(async (req, ctx) => {
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const action = text(body?.action, 20);
  try {
    if (action === "study") {
      const images = sheetImages(body?.images);
      if (!images) return NextResponse.json({ error: "The sheet image could not be sent." }, { status: 400 });
      const family: PriceFamily = body?.family === "vanity" ? "vanity" : "kitchen";
      const bidId = text(body?.bidId, 80);
      const pageId = text(body?.pageId, 80);
      const existingId = text(body?.id, 80);
      if (!existingId && (!bidId || !pageId)) return NextResponse.json({ error: "This sheet is missing from the bid." }, { status: 400 });
      const { estimate, work } = await startStudy({
        userId: ctx.auth.sub,
        id: existingId || undefined,
        bidId,
        pageId,
        pageLabel: text(body?.pageLabel, 160),
        name: text(body?.name, 80) || "Estimate",
        note: text(body?.note, 2000),
        family,
        images,
      });
      keepAlive(work);
      return NextResponse.json({ estimate });
    }
    if (action === "scope") {
      const images = sheetImages(body?.images);
      if (!images) return NextResponse.json({ error: "The marked area could not be sent." }, { status: 400 });
      const id = text(body?.id, 80);
      if (!id) return NextResponse.json({ error: "Open an estimate first." }, { status: 400 });
      const groups = cleanGroups(body?.groups);
      const include = cleanGroups(body?.include).filter((group) => groups.includes(group));
      const scope: EstimateScope = {
        id: text(body?.scopeId, 80) || crypto.randomUUID(),
        name: text(body?.name, 80) || "Area",
        kind: body?.kind === "item" ? "item" : "area",
        instruction: text(body?.instruction, 2000),
        groups,
        include: include.length ? include : groups.slice(0, 1),
        box: boxOf(body?.box),
        focus: text(body?.focus, 240),
        status: "empty",
        error: "",
        items: [],
        skipped: [],
      };
      const { estimate, work } = await startScope({ userId: ctx.auth.sub, id, scope, images, rerun: body?.rerun === true });
      keepAlive(work);
      return NextResponse.json({ estimate });
    }
    if (action === "draft") {
      const estimate = await updateEstimateDraft({
        userId: ctx.auth.sub,
        id: text(body?.id, 80),
        name: text(body?.name, 80) || undefined,
        copies: numberOf(body?.copies),
        transportUsd: numberOf(body?.transportUsd),
        scopes: Array.isArray(body?.scopes) ? body.scopes as EstimateScope[] : undefined,
        removeScopeId: text(body?.removeScopeId, 80) || undefined,
      });
      return NextResponse.json({ estimate });
    }
    if (action === "price") {
      const estimate = await priceEstimate(ctx.auth.sub, text(body?.id, 80), {
        name: text(body?.name, 80) || undefined,
        copies: numberOf(body?.copies),
        transportUsd: numberOf(body?.transportUsd),
        scopes: Array.isArray(body?.scopes) ? body.scopes as EstimateScope[] : undefined,
      });
      return NextResponse.json({ estimate });
    }
    return NextResponse.json({ error: "That estimate step is not available." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "The estimate could not be saved.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}, { rateLimit: importPostRateLimit.limit, windowSec: importPostRateLimit.windowSec });

function keepAlive(work: Promise<void>) {
  try {
    after(work);
  } catch (error) {
    console.error("[ost-estimate] keeping the step alive failed", error instanceof Error ? error.message : "");
  }
}

function sheetImages(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const images = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.replace(/\s/g, ""))
    .filter((item) => item.length > 0);
  if (images.length < 1 || images.length > MAX_PARTS) return null;
  if (images.some((item) => !/^[A-Za-z0-9+/]+=*$/.test(item) || item.length < 1000 || item.length > MAX_IMAGE)) return null;
  return images;
}

function boxOf(value: unknown): EstimateScope["box"] {
  if (!value || typeof value !== "object") return null;
  const box = value as Record<string, unknown>;
  const x = Number(box.x);
  const y = Number(box.y);
  const w = Number(box.w);
  const h = Number(box.h);
  if (![x, y, w, h].every((item) => Number.isFinite(item)) || w < 8 || h < 8) return null;
  const points = Array.isArray(box.points) ? box.points.flatMap((point) => {
    if (!point || typeof point !== "object") return [];
    const px = Number((point as { x?: unknown }).x);
    const py = Number((point as { y?: unknown }).y);
    return Number.isFinite(px) && Number.isFinite(py) ? [{ x: px, y: py }] : [];
  }).slice(0, 80) : [];
  return points.length >= 3 ? { x, y, w, h, points } : { x, y, w, h };
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function numberOf(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
}
