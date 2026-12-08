import { apiFetch } from "@/lib/client/api-fetch";

export async function storePlanFile(bidId: string, bytes: Uint8Array, fileName: string, force = false): Promise<void> {
  if (!force) {
    const meta = await apiFetch(`/api/ost/plan-file?bidId=${encodeURIComponent(bidId)}&meta=1`, { cache: "no-store" });
    if (meta.ok) {
      const body = (await meta.json()) as { stored?: boolean };
      if (body.stored) return;
    }
  }
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const response = await apiFetch(
    `/api/ost/plan-file?bidId=${encodeURIComponent(bidId)}&fileName=${encodeURIComponent(fileName || "plan.pdf")}`,
    { method: "PUT", headers: { "Content-Type": "application/pdf" }, body: copy },
  );
  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(payload?.error || "The plan could not be saved");
  }
}

export async function fetchPlanFile(bidId: string): Promise<Uint8Array | null> {
  const response = await apiFetch(`/api/ost/plan-file?bidId=${encodeURIComponent(bidId)}`, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("The plan could not be loaded");
  return new Uint8Array(await response.arrayBuffer());
}

export async function removePlanFile(bidId: string): Promise<void> {
  await apiFetch(`/api/ost/plan-file?bidId=${encodeURIComponent(bidId)}`, { method: "DELETE" }).catch(() => undefined);
}
