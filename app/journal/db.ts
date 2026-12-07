import type { JournalTag, SavedSession, SessionSummary } from "../types";
import { JOURNAL_DB_NAME } from "~/lib/storageKeys";

// Version 2 only adds SESSION_META_STORE. Not reversible: older app versions cannot open it.
const DB_VERSION = 2;
const SESSIONS_STORE = "sessions";
const TAGS_STORE = "tags";
/** Derived SessionSummary per Session, so the Journal list never reads Recordings. */
const SESSION_META_STORE = "sessionMeta";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(JOURNAL_DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SESSIONS_STORE)) {
        const store = db.createObjectStore(SESSIONS_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(TAGS_STORE)) {
        const store = db.createObjectStore(TAGS_STORE, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
      if (!db.objectStoreNames.contains(SESSION_META_STORE)) {
        db.createObjectStore(SESSION_META_STORE, { keyPath: "id" });
      }
    };
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new JournalUpgradeBlockedError());
    };
    request.onsuccess = () => {
      const db = request.result;
      // Let another tab upgrade instead of blocking it.
      db.onversionchange = () => db.close();
      // The caller already gave up; the upgrade itself still completed.
      if (blocked) db.close();
      else resolve(db);
    };
    request.onerror = () => reject(request.error);
  });
}

/** Another tab still has the Journal open with an older storage version. */
export class JournalUpgradeBlockedError extends Error {
  constructor() {
    super("Journal storage upgrade is blocked by another open tab.");
    this.name = "JournalUpgradeBlockedError";
  }
}

function isBrowser() {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

/**
 * Lists Session summaries newest first. Reads only the index once it covers every
 * Session; until the backfill finishes, reads Sessions one record at a time instead.
 */
export async function listSessionSummaries(): Promise<SessionSummary[]> {
  if (!isBrowser()) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction([SESSIONS_STORE, SESSION_META_STORE], "readonly");
    const items: SessionSummary[] = [];
    const done = () => {
      items.sort((a, b) => b.createdAt - a.createdAt);
      resolve(items);
    };
    // Every write since version 2 keeps both stores paired, so equal counts mean a complete index.
    const sessionCount = tx.objectStore(SESSIONS_STORE).count();
    const metaCount = tx.objectStore(SESSION_META_STORE).count();
    metaCount.onsuccess = () => {
      if (metaCount.result === sessionCount.result) {
        const request = tx.objectStore(SESSION_META_STORE).getAll();
        request.onsuccess = () => {
          items.push(...(request.result as SessionSummary[]));
          done();
        };
        return;
      }
      const request = tx.objectStore(SESSIONS_STORE).openCursor();
      request.onsuccess = () => {
        const cursor = request.result;
        if (!cursor) return done();
        items.push(summarizeRecord(cursor.value as DbSession | SavedSession));
        cursor.continue();
      };
    };
    tx.oncomplete = () => db.close();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/**
 * Adds Sessions saved before version 2 to the index, one record per transaction.
 * Idempotent, so it simply runs again after an interrupted launch.
 */
export async function backfillSessionIndex(): Promise<void> {
  if (!isBrowser()) return;
  const [sessionIds, indexedIds] = await Promise.all([
    listKeys(SESSIONS_STORE),
    listKeys(SESSION_META_STORE),
  ]);
  const indexed = new Set(indexedIds);
  for (const id of sessionIds) {
    if (!indexed.has(id)) await indexSession(id);
  }
}

async function listKeys(storeName: string): Promise<string[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const request = tx.objectStore(storeName).getAllKeys();
    request.onsuccess = () => resolve(request.result as string[]);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

async function indexSession(id: string): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    // Read inside the write transaction, so a concurrent delete or rename cannot be undone.
    const request = tx.objectStore(SESSIONS_STORE).get(id);
    request.onsuccess = () => {
      const raw = request.result as DbSession | SavedSession | undefined;
      if (raw) tx.objectStore(SESSION_META_STORE).put(summarizeRecord(raw));
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Yields full Sessions (all oldest first, or the given ids in order), reading one record at a time. */
export async function* iterateSessions(
  ids?: string[],
): AsyncGenerator<SavedSession> {
  for (const id of ids ?? (await listSessionIds())) {
    const session = await getSession(id);
    if (session) yield session;
  }
}

async function listSessionIds(): Promise<string[]> {
  if (!isBrowser()) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSIONS_STORE, "readonly");
    const store = tx.objectStore(SESSIONS_STORE);
    // The createdAt index skips records without a valid createdAt; append those from the primary keys.
    const sorted = store.index("createdAt").getAllKeys();
    const all = store.getAllKeys();
    all.onsuccess = () => {
      const seen = new Set(sorted.result);
      resolve([
        ...sorted.result,
        ...all.result.filter((id) => !seen.has(id)),
      ] as string[]);
    };
    sorted.onerror = () => reject(sorted.error);
    all.onerror = () => reject(all.error);
    tx.oncomplete = () => db.close();
  });
}

export async function getSession(id: string): Promise<SavedSession | null> {
  if (!isBrowser()) return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SESSIONS_STORE, "readonly");
    const request = tx.objectStore(SESSIONS_STORE).get(id);
    request.onsuccess = () =>
      resolve(
        request.result
          ? dbToSession(request.result as DbSession | SavedSession)
          : null,
      );
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

export async function putSession(session: SavedSession): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  const dbSession = await sessionToDb(session);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    tx.objectStore(SESSIONS_STORE).put(dbSession);
    tx.objectStore(SESSION_META_STORE).put(summarizeRecord(dbSession));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

/** Changes a Session's name or Tags in place, without loading its Recording into a Blob. */
export async function updateSessionMetadata(
  id: string,
  patch: Partial<Pick<SavedSession, "name" | "tagIds">>,
): Promise<SessionSummary> {
  if (!isBrowser()) throw new Error("Journal storage is not available.");
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    const store = tx.objectStore(SESSIONS_STORE);
    let updated: DbSession | SavedSession | null = null;
    const request = store.get(id);
    request.onsuccess = () => {
      const raw = request.result as DbSession | SavedSession | undefined;
      if (!raw) {
        tx.abort();
        return;
      }
      updated = { ...raw, ...patch };
      store.put(updated);
      tx.objectStore(SESSION_META_STORE).put(summarizeRecord(updated));
    };
    tx.oncomplete = () => {
      db.close();
      if (updated) resolve(summarizeRecord(updated));
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => {
      db.close();
      reject(tx.error ?? new Error(`Session ${id} not found.`));
    };
  });
}

export async function deleteSession(id: string): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    tx.objectStore(SESSIONS_STORE).delete(id);
    tx.objectStore(SESSION_META_STORE).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function clearSessions(): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    tx.objectStore(SESSIONS_STORE).clear();
    tx.objectStore(SESSION_META_STORE).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function bulkPut(sessions: SavedSession[]): Promise<void> {
  if (!isBrowser() || sessions.length === 0) return;
  const db = await openDb();
  const dbSessions = await Promise.all(sessions.map(sessionToDb));
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    for (const session of dbSessions) {
      tx.objectStore(SESSIONS_STORE).put(session);
      tx.objectStore(SESSION_META_STORE).put(summarizeRecord(session));
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function listTags(): Promise<JournalTag[]> {
  if (!isBrowser()) return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TAGS_STORE, "readonly");
    const request = tx.objectStore(TAGS_STORE).getAll();
    request.onsuccess = () => {
      const items = (request.result as JournalTag[]).slice();
      items.sort((a, b) => a.createdAt - b.createdAt);
      resolve(items);
    };
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  });
}

export async function putTag(tag: JournalTag): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TAGS_STORE, "readwrite");
    tx.objectStore(TAGS_STORE).put(tag);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function bulkPutTags(tags: JournalTag[]): Promise<void> {
  if (!isBrowser() || tags.length === 0) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(TAGS_STORE, "readwrite");
    const store = tx.objectStore(TAGS_STORE);
    for (const tag of tags) {
      store.put(tag);
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export async function deleteTag(id: string): Promise<void> {
  if (!isBrowser()) return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [TAGS_STORE, SESSIONS_STORE, SESSION_META_STORE],
      "readwrite",
    );
    tx.objectStore(TAGS_STORE).delete(id);
    // Cursor, not getAll(): one record in memory at a time.
    const request = tx.objectStore(SESSIONS_STORE).openCursor();
    request.onsuccess = () => {
      const cursor = request.result;
      if (!cursor) return;
      const session = normalizeSession(cursor.value as SavedSession);
      if (session.tagIds.includes(id)) {
        const updated = {
          ...session,
          tagIds: session.tagIds.filter((tagId) => tagId !== id),
        };
        cursor.update(updated);
        tx.objectStore(SESSION_META_STORE).put(summarizeRecord(updated));
      }
      cursor.continue();
    };
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

// Safari cannot serialize Blob into IndexedDB — store as ArrayBuffer instead.
type DbSession = Omit<SavedSession, "audioBlob"> & { audioData: ArrayBuffer };

async function sessionToDb(session: SavedSession): Promise<DbSession> {
  const { audioBlob, ...rest } = session;
  const audioData = await audioBlob.arrayBuffer();
  return {
    ...rest,
    tagIds: Array.isArray(rest.tagIds) ? rest.tagIds : [],
    audioData,
  };
}

function dbToSession(raw: DbSession | SavedSession): SavedSession {
  // Handle both new ArrayBuffer format and legacy Blob format (Chrome/Firefox).
  if ("audioData" in raw && raw.audioData instanceof ArrayBuffer) {
    const { audioData, ...rest } = raw as DbSession;
    return {
      ...rest,
      tagIds: Array.isArray(rest.tagIds) ? rest.tagIds : [],
      audioBlob: new Blob([audioData], {
        type: rest.audioMimeType || "audio/webm",
      }),
    };
  }
  const s = raw as SavedSession;
  return { ...s, tagIds: Array.isArray(s.tagIds) ? s.tagIds : [] };
}

export function summarizeSession(session: SavedSession): SessionSummary {
  return summarizeRecord(session);
}

function summarizeRecord(raw: DbSession | SavedSession): SessionSummary {
  const audioSizeBytes =
    "audioData" in raw && raw.audioData instanceof ArrayBuffer
      ? raw.audioData.byteLength
      : ((raw as SavedSession).audioBlob?.size ?? 0);
  return {
    id: raw.id,
    name: raw.name,
    createdAt: raw.createdAt,
    durationMs: raw.durationMs,
    tagIds: Array.isArray(raw.tagIds) ? raw.tagIds : [],
    audioSizeBytes,
    sampleCount: Array.isArray(raw.samples) ? raw.samples.length : 0,
  };
}

function normalizeSession(session: SavedSession): SavedSession {
  return {
    ...session,
    tagIds: Array.isArray(session.tagIds) ? session.tagIds : [],
  };
}
