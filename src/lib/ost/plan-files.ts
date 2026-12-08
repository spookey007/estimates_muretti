import { query } from "@/lib/db/client";

const MAX_BYTES = 40 * 1024 * 1024;

const visible = `(
  user_id = $1
  OR EXISTS (
    SELECT 1
    FROM ost_documents d, jsonb_array_elements(COALESCE(d.payload->'bids', '[]'::jsonb)) AS bid
    WHERE d.user_id = $1 AND bid->>'id' = ost_plan_files.bid_id
  )
)`;

export function planBidId(value: string | null): string | null {
  const id = value?.trim() ?? "";
  return /^[A-Za-z0-9_-]{8,80}$/.test(id) ? id : null;
}

export function planFileName(value: string | null): string {
  const name = (value ?? "").replace(/[/\\]/g, " ").replace(/[^\w.\- ()[\]]+/g, "").trim();
  return (name || "plan.pdf").slice(0, 180);
}

export function isPdf(bytes: Uint8Array): boolean {
  const head = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  return head.includes("%PDF-");
}

export async function planFileInfo(userId: string, bidId: string): Promise<{ stored: false } | { stored: true; bytes: number; fileName: string }> {
  const found = await query<{ file_name: string; size: string | number }>(
    `SELECT file_name, octet_length(bytes)::int AS size
     FROM ost_plan_files
     WHERE bid_id = $2 AND ${visible}`,
    [userId, bidId],
  );
  const row = found.rows[0];
  if (!row) return { stored: false };
  return { stored: true, bytes: Number(row.size) || 0, fileName: row.file_name };
}

export async function readPlanFile(userId: string, bidId: string): Promise<{ fileName: string; bytes: Uint8Array } | null> {
  const found = await query<{ file_name: string; bytes: Buffer }>(
    `SELECT file_name, bytes FROM ost_plan_files WHERE bid_id = $2 AND ${visible}`,
    [userId, bidId],
  );
  const row = found.rows[0];
  if (!row?.bytes) return null;
  return { fileName: row.file_name || "plan.pdf", bytes: new Uint8Array(row.bytes) };
}

export async function savePlanFile(userId: string, bidId: string, fileName: string, bytes: Uint8Array): Promise<void> {
  if (bytes.byteLength < 5 || bytes.byteLength > MAX_BYTES) {
    throw new Error(bytes.byteLength > MAX_BYTES ? "That PDF is larger than 40 MB." : "That file is not a PDF.");
  }
  if (!isPdf(bytes)) throw new Error("That file is not a PDF.");
  const saved = await query(
    `INSERT INTO ost_plan_files (bid_id, user_id, file_name, bytes, updated_at)
     VALUES ($1, $2, $3, $4, NOW())
     ON CONFLICT (bid_id) DO UPDATE
     SET file_name = EXCLUDED.file_name, bytes = EXCLUDED.bytes, updated_at = NOW()
     WHERE ost_plan_files.user_id = $2
        OR EXISTS (
          SELECT 1
          FROM ost_documents d, jsonb_array_elements(COALESCE(d.payload->'bids', '[]'::jsonb)) AS bid
          WHERE d.user_id = $2 AND bid->>'id' = ost_plan_files.bid_id
        )`,
    [bidId, userId, fileName, Buffer.from(bytes)],
  );
  if (saved.rowCount) return;
  const existing = await query("SELECT bid_id FROM ost_plan_files WHERE bid_id = $1", [bidId]);
  if (existing.rows[0]) throw new Error("This plan belongs to another account.");
  throw new Error("The plan could not be saved.");
}

export async function deletePlanFile(userId: string, bidId: string): Promise<void> {
  await query(`DELETE FROM ost_plan_files WHERE bid_id = $2 AND ${visible}`, [userId, bidId]);
}
