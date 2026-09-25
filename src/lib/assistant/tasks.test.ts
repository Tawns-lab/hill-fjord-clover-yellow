import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  addTask,
  APPLY_OVERDUE_MS,
  dueTasks,
  forgetRequestRecords,
  LIVE_GRACE_MS,
  loadTasks,
  makeRequest,
  makeScheduled,
  markClosed,
  MAX_ATTEMPTS,
  MAX_TASKS,
  removeTask,
  RETRY_WINDOW_MS,
  sanitizeTasks,
  saveTasks,
  scheduledTasks,
  TASKS_KEY,
  triageOnLoad,
} from "./tasks.ts";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

const NOW = Date.UTC(2026, 8, 25, 18, 0);
const MIN = 60_000;

describe("task queue persistence", () => {
  it("round-trips requests and timed changes through storage", () => {
    const store = memoryStore();
    let tasks = addTask([], makeRequest("make it colder", { now: NOW, session: "s1" }));
    tasks = addTask(
      tasks,
      makeScheduled({ type: "setTheme", theme: "frost" }, 600, { now: NOW, session: "s1" }),
    );
    saveTasks(tasks, store);
    const loaded = loadTasks(store);
    assert.equal(loaded.length, 2);
    const sched = scheduledTasks(loaded)[0]!;
    assert.equal(sched.label, "Frost theme");
    assert.equal(sched.dueAt, NOW + 600_000);
    assert.equal(loaded.find((t) => t.kind === "request")!.kind, "request");
    saveTasks(removeTask(removeTask(loaded, loaded[0]!.id), loaded[1]!.id), store);
    assert.equal(store.getItem(TASKS_KEY), null, "empty queue removes the key");
  });

  it("drops malformed tasks and invalid actions", () => {
    const t = sanitizeTasks([
      {
        kind: "scheduled",
        id: "a",
        session: "s",
        createdAt: NOW,
        dueAt: NOW,
        action: { type: "setTheme", theme: "neon" },
      },
      {
        kind: "scheduled",
        id: "b",
        session: "s",
        createdAt: NOW,
        dueAt: NOW,
        action: { type: "setSensitivity", value: 9 },
      },
      { kind: "request", id: "c", session: "s", createdAt: NOW, utterance: "" },
      { kind: "nope" },
      "junk",
    ]);
    assert.equal(t.length, 1);
    assert.deepEqual((t[0] as { action: unknown }).action, { type: "setSensitivity", value: 2.4 });
    assert.deepEqual(sanitizeTasks("junk"), []);
  });

  it("caps the queue at MAX_TASKS, dropping the oldest", () => {
    let tasks = [] as ReturnType<typeof sanitizeTasks>;
    for (let i = 0; i < MAX_TASKS + 3; i++) {
      tasks = addTask(tasks, makeScheduled({ type: "pause" }, 60, { now: NOW + i, session: "s" }));
    }
    assert.equal(tasks.length, MAX_TASKS);
    assert.equal(Math.min(...tasks.map((t) => t.createdAt)), NOW + 3);
  });

  it("dueTasks returns only what is due, soonest first", () => {
    const a = makeScheduled({ type: "setMode", mode: "bars" }, 300, { now: NOW, session: "s" });
    const b = makeScheduled({ type: "setMode", mode: "wave" }, 60, { now: NOW, session: "s" });
    assert.deepEqual(
      dueTasks([a, b], NOW + 120_000).map((t) => t.label),
      ["Wave mode"],
    );
    assert.equal(dueTasks([a, b], NOW + 10 * MIN).length, 2);
  });
});

describe("resume on load", () => {
  const opts = { now: NOW, hasKey: true, session: "s-new" };

  it("retries a recent interrupted request when a key exists", () => {
    const r = markClosed(
      [makeRequest("frost please", { now: NOW - 2 * MIN, session: "s-old" })],
      "s-old",
      NOW - MIN,
    );
    const t = triageOnLoad(r, opts);
    assert.equal(t.retry?.utterance, "frost please");
    assert.deepEqual(t.interrupted, []);
    assert.deepEqual(t.remaining, []);
  });

  it("only reports it without a key, when too old, or after too many attempts", () => {
    const recent = markClosed(
      [makeRequest("frost", { now: NOW - MIN, session: "s-old" })],
      "s-old",
      NOW,
    );
    assert.equal(triageOnLoad(recent, { ...opts, hasKey: false }).interrupted.length, 1);
    const old = markClosed(
      [makeRequest("frost", { now: NOW - RETRY_WINDOW_MS - 1, session: "s-old" })],
      "s-old",
      NOW,
    );
    const t = triageOnLoad(old, opts);
    assert.equal(t.retry, null);
    assert.equal(t.interrupted[0]!.utterance, "frost");
    const tired = markClosed(
      [makeRequest("frost", { now: NOW - MIN, session: "s-old", attempts: MAX_ATTEMPTS })],
      "s-old",
      NOW,
    );
    assert.equal(triageOnLoad(tired, opts).retry, null);
  });

  it("retries only the newest of several interrupted requests", () => {
    const tasks = markClosed(
      [
        makeRequest("first", { now: NOW - 3 * MIN, session: "s-old" }),
        makeRequest("second", { now: NOW - 2 * MIN, session: "s-old" }),
      ],
      "s-old",
      NOW,
    );
    const t = triageOnLoad(tasks, opts);
    assert.equal(t.retry?.utterance, "second");
    assert.deepEqual(
      t.interrupted.map((r) => r.utterance),
      ["first"],
    );
  });

  it("leaves a young, unclosed request alone (another tab may still be waiting)", () => {
    const live = [makeRequest("other tab", { now: NOW - 5000, session: "s-tab2" })];
    const t = triageOnLoad(live, opts);
    assert.equal(t.retry, null);
    assert.deepEqual(t.interrupted, []);
    assert.equal(t.remaining.length, 1);
    // …but an unclosed one older than the grace period was cut off (crash / killed tab).
    const stale = [makeRequest("crashed", { now: NOW - LIVE_GRACE_MS - 1, session: "s-tab2" })];
    assert.equal(triageOnLoad(stale, opts).retry?.utterance, "crashed");
  });

  it("markClosed only stamps this page's requests", () => {
    const tasks = [
      makeRequest("mine", { now: NOW, session: "s1" }),
      makeRequest("theirs", { now: NOW, session: "s2" }),
      makeScheduled({ type: "pause" }, 60, { now: NOW, session: "s1" }),
    ];
    const marked = markClosed(tasks, "s1", NOW + 5);
    assert.equal((marked[0] as { closedAt?: number }).closedAt, NOW + 5);
    assert.equal((marked[1] as { closedAt?: number }).closedAt, undefined);
    assert.ok(!("closedAt" in marked[2]!));
  });
});

describe("overdue timed changes on load", () => {
  it("applies slightly overdue ones, reports long-overdue ones, re-arms future ones", () => {
    const mk = (delayS: number, mode: "bars" | "orbit" | "wave", createdAgo: number) =>
      makeScheduled({ type: "setMode", mode }, delayS, { now: NOW - createdAgo, session: "s-old" });
    const overdue = mk(300, "bars", 10 * MIN); // due 5 min ago
    const missed = mk(60, "orbit", APPLY_OVERDUE_MS + 2 * MIN); // due > 1 h ago
    const future = mk(900, "wave", MIN); // due in 14 min
    const t = triageOnLoad([overdue, missed, future], {
      now: NOW,
      hasKey: false,
      session: "s-new",
    });
    assert.deepEqual(
      t.apply.map((x) => x.label),
      ["Bars mode"],
    );
    assert.deepEqual(
      t.missed.map((x) => x.label),
      ["Orbit mode"],
    );
    assert.deepEqual(
      t.upcoming.map((x) => x.label),
      ["Wave mode"],
    );
    assert.deepEqual(
      t.remaining.map((x) => x.id),
      [future.id],
    );
  });

  it("a timed change survives a reload: saved, reloaded, still due at the same time", () => {
    const store = memoryStore();
    const task = makeScheduled({ type: "setTheme", theme: "frost" }, 600, {
      now: NOW,
      session: "s1",
    });
    saveTasks([task], store);
    const reloaded = loadTasks(store);
    const t = triageOnLoad(reloaded, { now: NOW + 60_000, hasKey: true, session: "s2" });
    assert.equal(t.upcoming[0]!.dueAt, NOW + 600_000);
    assert.equal(dueTasks(t.remaining, NOW + 600_000)[0]!.label, "Frost theme");
  });
});

describe("forget semantics for tasks", () => {
  it("'Forget all hardship' drops interrupted-request records but keeps timed changes", () => {
    const tasks = [
      makeRequest("secret words", { now: NOW, session: "s" }),
      makeScheduled({ type: "setTheme", theme: "frost" }, 600, { now: NOW, session: "s" }),
    ];
    const kept = forgetRequestRecords(tasks);
    assert.equal(kept.length, 1);
    assert.equal(kept[0]!.kind, "scheduled");
    assert.ok(
      !JSON.stringify(kept).includes("secret words"),
      "timed changes store labels, not transcripts",
    );
  });
});
