// Keeps a recording on this device while it is being made, so a closed tab doesn't lose it.
const DB_NAME = "activity-tracker-recordings";
const STORE = "chunks";

interface Chunk {
  session: string;
  startedAt: number;
  type: string;
  blob: Blob;
}

export interface SavedRecording {
  session: string;
  startedAt: number;
  audio: Blob;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { autoIncrement: true });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request ? request.result : (undefined as T));
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally {
    db.close();
  }
}

export async function saveChunk(chunk: Chunk): Promise<void> {
  await run("readwrite", (store) => store.add(chunk));
}

export async function loadSavedRecording(): Promise<SavedRecording | null> {
  const chunks = await run<Chunk[]>("readonly", (store) => store.getAll());
  if (chunks.length === 0) return null;
  const { session, startedAt, type } = chunks[0];
  const audio = new Blob(chunks.filter((c) => c.session === session).map((c) => c.blob), { type });
  return { session, startedAt, audio };
}

export async function discardRecording(session: string): Promise<void> {
  await run("readwrite", (store) => {
    const cursor = store.openCursor();
    cursor.onsuccess = () => {
      const at = cursor.result;
      if (!at) return;
      if ((at.value as Chunk).session === session) at.delete();
      at.continue();
    };
  });
}
