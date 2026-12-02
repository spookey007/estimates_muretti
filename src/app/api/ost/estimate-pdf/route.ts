import { NextResponse } from "next/server";
import { withSecureApi } from "@/lib/api/secure-route";
import { parseTakeoffEstimatePdfRequest, renderTakeoffEstimatePdf } from "@/lib/pdf/render-takeoff-estimate-pdf";

export const runtime = "nodejs";
export const maxDuration = 60;

export const POST = withSecureApi(async (req) => {
  const body = await req.json().catch(() => null);
  let data;
  try {
    data = parseTakeoffEstimatePdfRequest(body);
  } catch (error) {
    const message = error instanceof Error ? error.message : "The estimate could not be read.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
  const bytes = await renderTakeoffEstimatePdf(data);
  const name = filename(data.bidName, data.pageLabel);
  return new NextResponse(new Blob([Buffer.from(bytes)], { type: "application/pdf" }), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "no-store",
    },
  });
});

function filename(bidName: string, pageLabel: string): string {
  const slug = `${bidName} ${pageLabel}`
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "estimate";
  return `Muretti-${slug}.pdf`;
}
