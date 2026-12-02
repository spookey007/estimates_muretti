import { apiFetch } from "@/lib/client/api-fetch";
import type { TakeoffEstimatePdfRequest } from "./render-takeoff-estimate-pdf";

export async function downloadTakeoffEstimatePdf(data: TakeoffEstimatePdfRequest): Promise<void> {
  const response = await apiFetch("/api/ost/estimate-pdf", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(60_000),
  });
  if (!response.ok) {
    const payload = await response.json().catch(() => null) as { error?: string } | null;
    throw new Error(payload?.error || "The PDF could not be prepared");
  }
  const blob = await response.blob();
  if (!blob.size || blob.type.includes("json")) throw new Error("The PDF could not be prepared");
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename(data.bidName, data.pageLabel);
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function filename(bidName: string, pageLabel: string): string {
  const slug = `${bidName} ${pageLabel}`
    .replace(/[^a-zA-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "estimate";
  return `Muretti-${slug}.pdf`;
}
