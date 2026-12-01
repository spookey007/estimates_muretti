import { NextResponse } from "next/server";
import { requireAuth, requireAuthWithCsrf } from "@/lib/auth/require-auth";
import { query } from "@/lib/db/client";

export const runtime = "nodejs";

const MAX_BYTES = 6_000_000;

export async function GET() {
  const result = await requireAuth();
  if (!result.ok) return result.response;
  const found = await query<{ payload: unknown }>(
    "SELECT payload FROM ost_documents WHERE user_id = $1",
    [result.auth.sub],
  );
  return NextResponse.json({ payload: found.rows[0]?.payload ?? null });
}

export async function PUT(req: Request) {
  const result = await requireAuthWithCsrf(req);
  if (!result.ok) return result.response;
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || !Array.isArray((body as { bids?: unknown }).bids)) {
    return NextResponse.json({ error: "Takeoff payload is missing bids" }, { status: 400 });
  }
  const text = JSON.stringify(body);
  if (text.length > MAX_BYTES) {
    return NextResponse.json({ error: "Takeoff data is too large to store" }, { status: 413 });
  }
  await query(
    `INSERT INTO ost_documents (user_id, payload, updated_at)
     VALUES ($1, $2::jsonb, NOW())
     ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [result.auth.sub, text],
  );
  return NextResponse.json({ ok: true });
}
