import { NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { listEstimateJobs } from "@/lib/ost/estimate-jobs";

export const runtime = "nodejs";

export const GET = withSecureApi(async (req, ctx) => {
  const bidId = new URL(req.url).searchParams.get("bidId")?.trim().slice(0, 80) || "";
  const jobs = await listEstimateJobs(ctx.auth.sub, bidId || undefined);
  const response = NextResponse.json({ jobs });
  response.headers.set("Cache-Control", "no-store");
  return response;
}, { requireCsrf: false });
