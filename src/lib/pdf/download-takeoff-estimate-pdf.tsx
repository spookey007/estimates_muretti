import { apiFetch } from "@/lib/client/api-fetch";
import type { TakeoffEstimatePdfRequest } from "./render-takeoff-estimate-pdf";

export async function downloadTakeoffEstimatePdf(data: TakeoffEstimatePdfRequest): Promise<void> {
  const tab = window.open("", "_blank");
  if (!tab) throw new Error("Allow pop-ups to open the PDF, then try again.");
  tab.document.title = "Preparing PDF";
  tab.document.body.innerHTML = "<p style=\"margin:24px;font-family:Helvetica,Arial,sans-serif;color:#17324d\">Preparing the estimate PDF…</p>";
  try {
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
    tab.location.href = url;
    window.setTimeout(() => URL.revokeObjectURL(url), 120_000);
  } catch (error) {
    tab.close();
    throw error;
  }
}
