import { NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { listAiJobs, setAiJobStatus } from "@/lib/ost/ai-jobs";

export const runtime = "nodejs";

export const GET = withSecureApi(async (_req, ctx) => {
  const jobs = await listAiJobs(ctx.auth.sub);
  const response = NextResponse.json({ jobs });
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { requireCsrf: false });

export const POST = withSecureApi(async (req, ctx) => {
  const body = await req.json().catch(() => null) as { id?: unknown; status?: unknown } | null;
  const id = typeof body?.id === "string" ? body.id : "";
  const status = body?.status === "applied" || body?.status === "dismissed" ? body.status : null;
  if (!id || !status) return NextResponse.json({ error: "Choose a job." }, { status: 400 });
  const ok = await setAiJobStatus(ctx.auth.sub, id, status);
  if (!ok) return NextResponse.json({ error: "That AI job is already closed." }, { status: 404 });
  return NextResponse.json({ ok: true });
});
