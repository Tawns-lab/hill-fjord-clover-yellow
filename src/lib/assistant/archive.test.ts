import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ARCHIVE_FALLBACK_KEY,
  capArchive,
  LocalStorageArchive,
  makeEntry,
  MAX_ARCHIVE,
  MAX_ARCHIVE_FIELD_CHARS,
  MAX_FALLBACK_ARCHIVE,
  MemoryArchive,
  openArchive,
  sanitizeEntry,
  wipeArchive,
} from "./archive.ts";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const T0 = Date.UTC(2026, 8, 20, 12, 0);
const e = (i: number) =>
  makeEntry({
    at: T0 + i * 1000,
    session: `s${Math.floor(i / 10)}`,
    user: `ask ${i}`,
    reply: `reply ${i}`,
    actions: [],
    via: "grok",
  });

describe("archive caps", () => {
  it("keeps only the newest MAX_ARCHIVE (500) entries, oldest first", () => {
    const many = Array.from({ length: 520 }, (_, i) => e(i)).reverse();
    const kept = capArchive(many);
    assert.equal(MAX_ARCHIVE, 500);
    assert.equal(kept.length, 500);
    assert.equal(kept[0]!.user, "ask 20");
    assert.equal(kept.at(-1)!.user, "ask 519");
  });

  it("MemoryArchive prunes on append", async () => {
    const a = new MemoryArchive(5);
    for (let i = 0; i < 8; i++) await a.append(e(i));
    const all = await a.load();
    assert.deepEqual(
      all.map((x) => x.user),
      ["ask 3", "ask 4", "ask 5", "ask 6", "ask 7"],
    );
    await a.clear();
    assert.equal((await a.load()).length, 0);
  });

  it("clips long fields and drops malformed stored entries", () => {
    const long = makeEntry({
      at: T0,
      session: "s",
      user: "x".repeat(1000),
      reply: "y",
      actions: ["a", "b", "c", "d", "e", "f", "g"],
      via: "local",
    });
    assert.equal(long.user.length, MAX_ARCHIVE_FIELD_CHARS);
    assert.equal(long.actions.length, 6);
    assert.equal(sanitizeEntry({ id: "x", at: "nope", session: "s", user: "u", reply: "r" }), null);
    assert.equal(sanitizeEntry(null), null);
    assert.equal(sanitizeEntry({ ...long, via: "weird" })!.via, "grok");
  });
});

describe("fallback when IndexedDB is unavailable", () => {
  it("openArchive falls back to a localStorage ring, then to memory", async () => {
    const store = memoryStore();
    const ls = await openArchive({ indexedDB: null, localStorage: store });
    assert.equal(ls.kind, "localStorage");
    const mem = await openArchive({ indexedDB: null, localStorage: null });
    assert.equal(mem.kind, "memory");
    const broken = {
      getItem: () => null,
      setItem: () => {
        throw new Error("SecurityError");
      },
      removeItem: () => undefined,
    };
    assert.equal((await openArchive({ indexedDB: null, localStorage: broken })).kind, "memory");
  });

  it("a failing IndexedDB open also falls back", async () => {
    const factory = {
      open() {
        throw new Error("InvalidStateError");
      },
    } as unknown as IDBFactory;
    const a = await openArchive({ indexedDB: factory, localStorage: memoryStore() });
    assert.equal(a.kind, "localStorage");
  });

  it("LocalStorageArchive persists across instances with a smaller cap", async () => {
    const store = memoryStore();
    const a = new LocalStorageArchive(store);
    for (let i = 0; i < MAX_FALLBACK_ARCHIVE + 5; i++) await a.append(e(i));
    const b = new LocalStorageArchive(store);
    const all = await b.load();
    assert.equal(all.length, MAX_FALLBACK_ARCHIVE);
    assert.equal(all[0]!.user, "ask 5");
  });

  it("LocalStorageArchive sheds old entries when the quota is hit", async () => {
    const store = memoryStore();
    let writes = 0;
    const tight = {
      ...store,
      setItem: (k: string, v: string) => {
        writes++;
        if (v.length > 2000) throw new Error("QuotaExceededError");
        store.setItem(k, v);
      },
    };
    const a = new LocalStorageArchive(tight, 100);
    for (let i = 0; i < 40; i++) await a.append(e(i));
    const all = await a.load();
    assert.ok(all.length > 0 && all.length < 40, String(all.length));
    assert.equal(all.at(-1)!.user, "ask 39");
    assert.ok(writes > 40);
  });

  it("wipeArchive clears the backend and any stale fallback ring", async () => {
    const store = memoryStore();
    store.setItem(ARCHIVE_FALLBACK_KEY, "[]");
    const a = new MemoryArchive();
    await a.append(e(1));
    await wipeArchive(a, store);
    assert.equal((await a.load()).length, 0);
    assert.equal(store.getItem(ARCHIVE_FALLBACK_KEY), null);
  });
});
