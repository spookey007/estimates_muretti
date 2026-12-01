const DB = "muretti-ost";
const STORE = "plans";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

const memory = new Map<string, Uint8Array>();

export function rememberPdf(bidId: string, bytes: Uint8Array): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  memory.set(bidId, copy);
  void openDb()
    .then(
      (db) =>
        new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE, "readwrite");
          tx.objectStore(STORE).put(copy.buffer, bidId);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error);
        }),
    )
    .catch(() => undefined);
}

export async function recallPdf(bidId: string): Promise<Uint8Array | null> {
  const cached = memory.get(bidId);
  if (cached) return cached;
  try {
    const db = await openDb();
    const stored = await new Promise<ArrayBuffer | null>((resolve, reject) => {
      const tx = db.transaction(STORE, "readonly");
      const request = tx.objectStore(STORE).get(bidId);
      request.onsuccess = () => resolve((request.result as ArrayBuffer | undefined) ?? null);
      request.onerror = () => reject(request.error);
    });
    if (!stored) return null;
    const bytes = new Uint8Array(stored);
    memory.set(bidId, bytes);
    return bytes;
  } catch {
    return null;
  }
}

export async function forgetPdf(bidId: string): Promise<void> {
  memory.delete(bidId);
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, "readwrite");
      tx.objectStore(STORE).delete(bidId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    /* the drawing can be imported again */
  }
}
