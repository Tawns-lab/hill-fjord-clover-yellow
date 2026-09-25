/**
 * Searchable conversation archive: every exchange, kept much longer than the
 * 12-turn verbatim memory window. Stored in IndexedDB (capped at
 * MAX_ARCHIVE exchanges, oldest dropped first). If IndexedDB is unavailable
 * (old/locked-down browsers, some private modes) it falls back to a smaller
 * localStorage ring, and failing that to memory for the current page only.
 */

export const ARCHIVE_DB = "aura-assistant-archive";
export const ARCHIVE_STORE = "exchanges";
export const ARCHIVE_FALLBACK_KEY = "aura-assistant-archive-fallback-v1";
export const MAX_ARCHIVE = 500;
export const MAX_FALLBACK_ARCHIVE = 120;
export const MAX_ARCHIVE_FIELD_CHARS = 360;

export type ArchiveEntry = {
  id: string;
  /** Epoch ms. */
  at: number;
  session: string;
  user: string;
  reply: string;
  /** Compact action labels, e.g. "setTheme:frost". */
  actions: string[];
  via: "grok" | "local";
};

export type ArchiveKind = "indexeddb" | "localStorage" | "memory";

export interface ArchiveBackend {
  readonly kind: ArchiveKind;
  load(): Promise<ArchiveEntry[]>;
  /** Append, then prune the oldest entries beyond the backend's cap. */
  append(entry: ArchiveEntry): Promise<void>;
  clear(): Promise<void>;
}

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

export function sanitizeEntry(raw: unknown): ArchiveEntry | null {
  if (!isObj(raw)) return null;
  const { id, at, session, user, reply } = raw;
  if (typeof id !== "string" || typeof session !== "string") return null;
  if (typeof at !== "number" || !Number.isFinite(at)) return null;
  if (typeof user !== "string" || typeof reply !== "string") return null;
  return {
    id,
    at,
    session,
    user: clip(user, MAX_ARCHIVE_FIELD_CHARS),
    reply: clip(reply, MAX_ARCHIVE_FIELD_CHARS),
    actions: Array.isArray(raw.actions)
      ? raw.actions.filter((a): a is string => typeof a === "string").slice(0, 6)
      : [],
    via: raw.via === "local" ? "local" : "grok",
  };
}

export function makeEntry(ex: {
  at: number;
  session: string;
  user: string;
  reply: string;
  actions: string[];
  via: "grok" | "local";
}): ArchiveEntry {
  return {
    id: `a${ex.at.toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    at: ex.at,
    session: ex.session,
    user: clip(ex.user, MAX_ARCHIVE_FIELD_CHARS),
    reply: clip(ex.reply, MAX_ARCHIVE_FIELD_CHARS),
    actions: ex.actions.slice(0, 6),
    via: ex.via,
  };
}

/** Oldest-first, newest `max` kept. */
export function capArchive(entries: ArchiveEntry[], max = MAX_ARCHIVE): ArchiveEntry[] {
  const sorted = [...entries].sort((a, b) => a.at - b.at);
  return sorted.length > max ? sorted.slice(sorted.length - max) : sorted;
}

/** Page-lifetime archive; also the test double. */
export class MemoryArchive implements ArchiveBackend {
  readonly kind: ArchiveKind = "memory";
  private entries: ArchiveEntry[] = [];
  private readonly max: number;
  constructor(max = MAX_ARCHIVE) {
    this.max = max;
  }
  async load() {
    return [...this.entries];
  }
  async append(entry: ArchiveEntry) {
    this.entries = capArchive([...this.entries, entry], this.max);
  }
  async clear() {
    this.entries = [];
  }
}

/** Fallback when IndexedDB is missing: a smaller ring in localStorage. */
export class LocalStorageArchive implements ArchiveBackend {
  readonly kind: ArchiveKind = "localStorage";
  private readonly store: StorageLike;
  private readonly max: number;
  constructor(store: StorageLike, max = MAX_FALLBACK_ARCHIVE) {
    this.store = store;
    this.max = max;
  }
  private read(): ArchiveEntry[] {
    try {
      const raw = this.store.getItem(ARCHIVE_FALLBACK_KEY);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.map(sanitizeEntry).filter((e): e is ArchiveEntry => e !== null)
        : [];
    } catch {
      return [];
    }
  }
  async load() {
    return capArchive(this.read(), this.max);
  }
  async append(entry: ArchiveEntry) {
    let next = capArchive([...this.read(), entry], this.max);
    // Quota: shed the oldest until it fits (or give up quietly).
    while (next.length) {
      try {
        this.store.setItem(ARCHIVE_FALLBACK_KEY, JSON.stringify(next));
        return;
      } catch {
        next = next.slice(Math.max(1, Math.floor(next.length / 4)));
      }
    }
  }
  async clear() {
    try {
      this.store.removeItem(ARCHIVE_FALLBACK_KEY);
    } catch {
      /* private mode */
    }
  }
}

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

export class IndexedDbArchive implements ArchiveBackend {
  readonly kind: ArchiveKind = "indexeddb";
  private readonly db: IDBDatabase;
  private readonly max: number;
  constructor(db: IDBDatabase, max = MAX_ARCHIVE) {
    this.db = db;
    this.max = max;
  }

  static open(factory: IDBFactory, max = MAX_ARCHIVE): Promise<IndexedDbArchive> {
    return new Promise((resolve, reject) => {
      let open: IDBOpenDBRequest;
      try {
        open = factory.open(ARCHIVE_DB, 1);
      } catch (err) {
        reject(err);
        return;
      }
      open.onupgradeneeded = () => {
        const db = open.result;
        if (!db.objectStoreNames.contains(ARCHIVE_STORE)) {
          const store = db.createObjectStore(ARCHIVE_STORE, { keyPath: "id" });
          store.createIndex("at", "at");
        }
      };
      open.onsuccess = () => resolve(new IndexedDbArchive(open.result, max));
      open.onerror = () => reject(open.error);
      open.onblocked = () => reject(new Error("IndexedDB blocked"));
    });
  }

  async load() {
    const tx = this.db.transaction(ARCHIVE_STORE, "readonly");
    const all = await req(tx.objectStore(ARCHIVE_STORE).getAll());
    return capArchive(
      (all as unknown[]).map(sanitizeEntry).filter((e): e is ArchiveEntry => e !== null),
      this.max,
    );
  }

  async append(entry: ArchiveEntry) {
    const tx = this.db.transaction(ARCHIVE_STORE, "readwrite");
    const store = tx.objectStore(ARCHIVE_STORE);
    store.put(entry);
    const count = await req(store.count());
    let extra = count - this.max;
    if (extra > 0) {
      const cursorReq = store.index("at").openCursor();
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor || extra <= 0) return;
        cursor.delete();
        extra -= 1;
        cursor.continue();
      };
    }
    await done(tx);
  }

  async clear() {
    const tx = this.db.transaction(ARCHIVE_STORE, "readwrite");
    tx.objectStore(ARCHIVE_STORE).clear();
    await done(tx);
  }
}

/** Best available backend: IndexedDB → localStorage ring → memory. */
export async function openArchive(
  env: {
    indexedDB?: IDBFactory | null;
    localStorage?: StorageLike | null;
  } = defaultEnv(),
): Promise<ArchiveBackend> {
  if (env.indexedDB) {
    try {
      return await IndexedDbArchive.open(env.indexedDB);
    } catch {
      /* fall through */
    }
  }
  if (env.localStorage) {
    try {
      const probe = "aura-archive-probe";
      env.localStorage.setItem(probe, "1");
      env.localStorage.removeItem(probe);
      return new LocalStorageArchive(env.localStorage);
    } catch {
      /* fall through */
    }
  }
  return new MemoryArchive();
}

function defaultEnv(): { indexedDB: IDBFactory | null; localStorage: StorageLike | null } {
  if (typeof window === "undefined") return { indexedDB: null, localStorage: null };
  let idb: IDBFactory | null = null;
  let ls: StorageLike | null = null;
  try {
    idb = window.indexedDB ?? null;
  } catch {
    idb = null;
  }
  try {
    ls = window.localStorage;
  } catch {
    ls = null;
  }
  return { indexedDB: idb, localStorage: ls };
}

/**
 * "Forget history" / "Forget all hardship…": clear the live backend and any
 * other store the archive may have used before (e.g. the localStorage ring).
 */
export async function wipeArchive(
  backend: ArchiveBackend | null,
  store: StorageLike | null = defaultEnv().localStorage,
): Promise<void> {
  try {
    await backend?.clear();
  } catch {
    /* ignore */
  }
  try {
    store?.removeItem(ARCHIVE_FALLBACK_KEY);
  } catch {
    /* ignore */
  }
}
