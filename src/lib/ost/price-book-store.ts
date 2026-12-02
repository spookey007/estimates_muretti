import { query } from "@/lib/db/client";
import { bundledPriceBook, PRICE_BOOK_VERSION, type PriceBook } from "@/ost/price-book";

type BookRow = { payload: PriceBook & { version?: number } };

const cache = globalThis as { __ostPriceBook?: PriceBook };

/** The catalog lives in Postgres. The bundled file fills the table the first time, and again when the version changes. */
export async function loadPriceBook(): Promise<PriceBook> {
  const hit = cache.__ostPriceBook;
  if (hit && hit.version === PRICE_BOOK_VERSION && hit.items.length > 0) return hit;
  const bundled = bundledPriceBook();
  const stored = await query<BookRow>(`SELECT payload FROM ost_price_book WHERE id = 'default'`);
  const current = stored.rows[0]?.payload;
  if (current && current.version === PRICE_BOOK_VERSION && Array.isArray(current.items) && current.items.length > 0) {
    cache.__ostPriceBook = current;
    return current;
  }
  const payload = { ...bundled, version: PRICE_BOOK_VERSION };
  await query(
    `INSERT INTO ost_price_book (id, payload, updated_at)
     VALUES ('default', $1::jsonb, NOW())
     ON CONFLICT (id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()`,
    [JSON.stringify(payload)],
  );
  cache.__ostPriceBook = payload;
  return payload;
}
