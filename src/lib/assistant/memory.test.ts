import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addLessons,
  buildMemoryContext,
  emptyMemory,
  favoritePrefs,
  forgetEverything,
  forgetHardship,
  heuristicLessons,
  loadMemory,
  MAX_LESSONS,
  MAX_MEMORY_BYTES,
  MAX_SESSIONS,
  MAX_TURN_CHARS,
  MAX_TURNS,
  MEMORY_KEY,
  memoryCounts,
  recordExchange,
  sanitizeMemory,
  saveMemory,
  stamp,
  type AssistantMemory,
} from "./memory.ts";
import { buildGrokRequest } from "./grok.ts";
import type { AppStateSummary } from "./types.ts";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const DAY = 86_400_000;
const T0 = Date.UTC(2026, 8, 24, 21, 0);

function ex(
  mem: AssistantMemory,
  user: string,
  session: string,
  at: number,
  extra: Partial<Parameters<typeof recordExchange>[1]> = {},
) {
  return recordExchange(mem, {
    user,
    reply: `ok: ${user}`,
    actions: [],
    at,
    session,
    via: "grok",
    ...extra,
  });
}

const state: AppStateSummary = {
  mode: "orbit",
  theme: "aurora",
  sensitivity: 1,
  source: "pulse",
  playing: true,
  fullscreen: false,
  trackTitle: null,
  audio: null,
};

describe("memory storage", () => {
  it("round-trips through storage (simulated reload)", () => {
    const store = memoryStore();
    let m = ex(emptyMemory(), "ember theme please", "s1", T0, {
      actions: [{ type: "setTheme", theme: "ember" }],
      remember: ["Likes Ember for late-night listening"],
    });
    saveMemory(m, store);
    assert.ok(store.map.has(MEMORY_KEY));
    const loaded = loadMemory(store);
    assert.deepEqual(loaded, m);
    assert.equal(loaded.turns.length, 2);
    assert.deepEqual(loaded.turns[1]!.actions, ["setTheme:ember"]);
    assert.equal(loaded.lessons[0]!.text, "Likes Ember for late-night listening");
    assert.equal(loaded.lessons[0]!.source, "grok");
    assert.equal(loaded.prefs.theme.ember?.count, 1);
    m = ex(loaded, "bars", "s2", T0 + DAY);
    assert.equal(m.turns.length, 4);
  });

  it("returns empty memory for missing, corrupt, or foreign data", () => {
    const store = memoryStore();
    assert.deepEqual(loadMemory(store), emptyMemory());
    store.setItem(MEMORY_KEY, "{nope");
    assert.deepEqual(loadMemory(store), emptyMemory());
    store.setItem(MEMORY_KEY, JSON.stringify({ version: 99, turns: [{}] }));
    assert.deepEqual(loadMemory(store), emptyMemory());
    const cleaned = sanitizeMemory({
      version: 1,
      turns: [
        { role: "user", content: "hi", at: 1, session: "a" },
        { role: "system", content: "evil", at: 1, session: "a" },
        { role: "user", content: 5, at: 1, session: "a" },
      ],
      lessons: [{ text: "x".repeat(500), at: 2 }],
      prefs: {
        theme: { ember: { count: 2, at: 3 }, plaid: { count: 9, at: 3 } },
        sensitivity: { value: 99, at: 1 },
      },
    });
    assert.equal(cleaned.turns.length, 1);
    assert.ok(cleaned.lessons[0]!.text.length <= 140);
    assert.deepEqual(Object.keys(cleaned.prefs.theme), ["ember"]);
    assert.equal(cleaned.prefs.sensitivity?.value, 2.4);
  });

  it("caps verbatim turns and folds older ones into per-session digests", () => {
    let m = emptyMemory();
    for (let i = 0; i < 10; i++) {
      m = ex(m, `request ${i}`, i < 5 ? "s1" : "s2", T0 + i * 60_000, {
        actions: i === 0 ? [{ type: "setMode", mode: "bars" }] : [],
      });
    }
    assert.equal(m.turns.length, MAX_TURNS);
    assert.equal(m.turns[0]!.role, "user", "window starts on a user turn");
    assert.equal(m.turns[0]!.content, "request 4");
    assert.equal(m.sessions.length, 1);
    assert.equal(m.sessions[0]!.session, "s1");
    assert.equal(m.sessions[0]!.exchanges, 4);
    assert.match(m.sessions[0]!.summary, /“request 0” → setMode:bars; “request 1”/);
  });

  it("caps sessions, lessons, turn length, and total bytes", () => {
    let m = emptyMemory();
    for (let s = 0; s < MAX_SESSIONS + 5; s++) {
      for (let i = 0; i < 8; i++) {
        m = ex(m, `session ${s} ask ${i} ${"lorem ipsum ".repeat(40)}`, `s${s}`, T0 + s * DAY + i, {
          remember: [`Lesson number ${s}-${i} about the user ${"x".repeat(30)}`],
        });
      }
    }
    assert.ok(m.sessions.length <= MAX_SESSIONS);
    assert.ok(m.lessons.length <= MAX_LESSONS);
    assert.ok(m.turns.every((t) => t.content.length <= MAX_TURN_CHARS));
    assert.ok(JSON.stringify(m).length <= MAX_MEMORY_BYTES);
    assert.equal(m.lessons.at(-1)!.text.startsWith(`Lesson number ${MAX_SESSIONS + 4}-7`), true);
  });

  it("dedupes near-identical lessons, keeping the newest wording", () => {
    let m = addLessons(emptyMemory(), ["Likes Ember"], { at: 1, session: "a", source: "grok" });
    m = addLessons(m, ["likes ember!"], { at: 2, session: "b", source: "grok" });
    m = addLessons(m, ["Likes Ember for late nights"], { at: 3, session: "c", source: "grok" });
    assert.equal(m.lessons.length, 1);
    assert.equal(m.lessons[0]!.text, "Likes Ember for late nights");
    assert.equal(m.lessons[0]!.at, 3);
  });

  it("learns lessons locally when Grok gives none", () => {
    assert.deepEqual(heuristicLessons("orbit please"), []);
    assert.deepEqual(heuristicLessons("I really like the warm colors at night."), [
      "Likes the warm colors at night",
    ]);
    assert.deepEqual(
      heuristicLessons("I don't like frantic visuals", { mode: "bars", theme: "tide" }),
      ["Dislikes frantic visuals (on tide / bars)"],
    );
    assert.deepEqual(heuristicLessons("I'm trying to wind down"), ["Goal: to wind down"]);
    assert.deepEqual(heuristicLessons("My favorite theme is frost"), ["Favorite: frost"]);
    const m = ex(emptyMemory(), "I love this look, ember please", "s1", T0, {
      via: "local",
      actions: [{ type: "setTheme", theme: "ember" }],
      state: { mode: "orbit", theme: "aurora" },
    });
    assert.equal(m.lessons.length, 1);
    assert.equal(m.lessons[0]!.text, "Loves this look, ember please (on ember / orbit)");
    assert.equal(m.lessons[0]!.source, "local");
    const g = ex(emptyMemory(), "I love this", "s1", T0, { remember: ["Enjoys warm palettes"] });
    assert.deepEqual(
      g.lessons.map((l) => l.text),
      ["Enjoys warm palettes"],
      "Grok lessons win over heuristics",
    );
  });

  it("tallies preferences and picks favorites", () => {
    let m = emptyMemory();
    m = ex(m, "a", "s1", T0, {
      actions: [
        { type: "setTheme", theme: "ember" },
        { type: "setMode", mode: "bars" },
      ],
    });
    m = ex(m, "b", "s1", T0 + 1, { actions: [{ type: "setTheme", theme: "tide" }] });
    m = ex(m, "c", "s2", T0 + 2, {
      actions: [
        { type: "setTheme", theme: "ember" },
        { type: "setSensitivity", value: 1.6 },
      ],
    });
    assert.deepEqual(favoritePrefs(m), { mode: "bars", theme: "ember", sensitivity: 1.6 });
    assert.deepEqual(memoryCounts(m), { turns: 6, sessions: 0, lessons: 0, prefs: 4 });
  });
});

describe("forgetting", () => {
  const full = () => {
    let m = emptyMemory();
    for (let i = 0; i < 9; i++) {
      m = ex(m, `ask ${i}`, i < 4 ? "s1" : "s2", T0 + i, {
        actions: [{ type: "setTheme", theme: "ember" }],
        remember: i === 2 ? ["Prefers calm visuals"] : undefined,
      });
    }
    return m;
  };

  it("Forget history wipes every tier and storage", () => {
    const store = memoryStore();
    saveMemory(full(), store);
    const m = forgetEverything(store);
    assert.deepEqual(m, emptyMemory());
    assert.equal(store.map.has(MEMORY_KEY), false);
    assert.deepEqual(loadMemory(store), emptyMemory());
  });

  it("Forget all hardship keeps lessons and preferences, survives reload", () => {
    const store = memoryStore();
    const before = full();
    assert.ok(before.sessions.length > 0 && before.turns.length > 0);
    const after = forgetHardship(before);
    saveMemory(after, store);
    const reloaded = loadMemory(store);
    assert.equal(reloaded.turns.length, 0);
    assert.equal(reloaded.sessions.length, 0);
    assert.deepEqual(reloaded.lessons, before.lessons);
    assert.deepEqual(reloaded.prefs, before.prefs);
    const raw = store.map.get(MEMORY_KEY)!;
    assert.doesNotMatch(raw, /ask \d/, "no raw transcript text left in storage");
    const ctx = buildMemoryContext(reloaded, { now: T0 + DAY, session: "s3" });
    assert.match(ctx.note, /Prefers calm visuals/);
    assert.match(ctx.note, /theme ember \(9×/);
    assert.deepEqual(ctx.history, []);
  });
});

describe("memory in the Grok request", () => {
  it("is empty on a first-ever session", () => {
    const ctx = buildMemoryContext(emptyMemory(), { now: T0, session: "s1" });
    assert.equal(ctx.note, "");
    const body = JSON.parse(
      buildGrokRequest({
        apiKey: "k",
        model: "grok-4.7",
        transcript: "hi",
        state,
        history: ctx.history,
        memoryNote: ctx.note,
      }).init.body,
    );
    assert.equal(body.messages.length, 2);
  });

  it("includes prior-session turns (timestamped), digests, lessons, and prefs", () => {
    let m = emptyMemory();
    for (let i = 0; i < 8; i++) {
      m = ex(m, `old ask ${i}`, "yesterday", T0 + i * 1000, {
        actions: i === 1 ? [{ type: "setTheme", theme: "ember" }] : [],
        remember: i === 1 ? ["Likes Ember for late-night listening"] : undefined,
      });
    }
    m = ex(m, "wave please", "today", T0 + DAY, { actions: [{ type: "setMode", mode: "wave" }] });
    const ctx = buildMemoryContext(m, { now: T0 + DAY + 5000, session: "today" });
    assert.match(ctx.note, new RegExp(`Now: ${stamp(T0 + DAY + 5000)}`));
    assert.match(ctx.note, /Preferences: theme ember \(1×/);
    assert.match(ctx.note, /Lessons:\n- Likes Ember for late-night listening \[/);
    assert.match(
      ctx.note,
      new RegExp(`- ${stamp(T0)} session: “old ask 0”; “old ask 1” → setTheme:ember`),
    );

    const prior = ctx.history.find((t) => t.role === "user" && t.content.includes("old ask 7"))!;
    assert.equal(prior.content, `[${stamp(T0 + 7000)}, previous session] old ask 7`);
    const current = ctx.history.find((t) => t.content === "wave please");
    assert.ok(current, "current-session turns are untagged");
    const lastAssistant = JSON.parse(ctx.history.at(-1)!.content);
    assert.deepEqual(lastAssistant, {
      reply: "ok: wave please",
      actions: [{ type: "setMode", mode: "wave" }],
    });

    const req = buildGrokRequest({
      apiKey: "k",
      model: "grok-4.7",
      transcript: "like last time",
      state,
      history: ctx.history,
      memoryNote: ctx.note,
    });
    const body = JSON.parse(req.init.body);
    assert.equal(body.messages[0].role, "system");
    assert.equal(body.messages[1].role, "system");
    assert.equal(body.messages[1].content, ctx.note);
    assert.equal(body.messages.length, 2 + ctx.history.length + 1);
    assert.match(body.messages.at(-1).content, /User said: "like last time"/);
    assert.ok(req.init.body.length < 9000, `request stays compact (${req.init.body.length} bytes)`);
  });
});

describe("new action labels in memory", () => {
  it("round-trips timed / restore actions through stored turns", () => {
    const mem = recordExchange(emptyMemory(), {
      user: "frost in 10 minutes then restore",
      reply: "Scheduled.",
      actions: [
        { type: "schedule", delaySeconds: 600, action: { type: "setTheme", theme: "frost" } },
        { type: "restoreLastSession" },
      ],
      at: T0,
      session: "s1",
      via: "grok",
    });
    assert.deepEqual(mem.turns[1]!.actions, ["schedule@600:setTheme:frost", "restoreLastSession"]);
    assert.deepEqual(mem.prefs.theme, {}, "a timed change is not a preference until it runs");
    const ctx = buildMemoryContext(mem, { now: T0 + DAY, session: "s2" });
    const replay = JSON.parse(ctx.history[1]!.content);
    assert.deepEqual(replay.actions, [
      { type: "schedule", delaySeconds: 600, action: { type: "setTheme", theme: "frost" } },
      { type: "restoreLastSession" },
    ]);
  });
});
