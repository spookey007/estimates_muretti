import { NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { deletePlanFile, planBidId, planFileName, readPlanFile, savePlanFile, planFileInfo } from "@/lib/ost/plan-files";

export const runtime = "nodejs";
export const maxDuration = 60;

function bidFrom(req: Request): string | null {
  return planBidId(new URL(req.url).searchParams.get("bidId"));
}

export const GET = withSecureApi(
  async (req, ctx) => {
    const bidId = bidFrom(req);
    if (!bidId) return NextResponse.json({ error: "The plan id is missing." }, { status: 400 });
    const meta = new URL(req.url).searchParams.get("meta") === "1";
    if (meta) return NextResponse.json(await planFileInfo(ctx.auth.sub, bidId));
    const file = await readPlanFile(ctx.auth.sub, bidId);
    if (!file) return NextResponse.json({ error: "This plan is not stored yet." }, { status: 404 });
    return new NextResponse(new Blob([Buffer.from(file.bytes)]), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="${planFileName(file.fileName)}"`,
        "Cache-Control": "private, no-store",
      },
    });
  },
  { requireCsrf: false },
);

export const PUT = withSecureApi(async (req, ctx) => {
  const bidId = bidFrom(req);
  if (!bidId) return NextResponse.json({ error: "The plan id is missing." }, { status: 400 });
  const bytes = new Uint8Array(await req.arrayBuffer());
  const fileName = planFileName(new URL(req.url).searchParams.get("fileName"));
  await savePlanFile(ctx.auth.sub, bidId, fileName, bytes);
  return NextResponse.json({ ok: true, bytes: bytes.byteLength });
});

export const DELETE = withSecureApi(async (req, ctx) => {
  const bidId = bidFrom(req);
  if (!bidId) return NextResponse.json({ error: "The plan id is missing." }, { status: 400 });
  await deletePlanFile(ctx.auth.sub, bidId);
  return NextResponse.json({ ok: true });
});
