import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  clearContinuity,
  CONTINUITY_KEY,
  continuityNote,
  forgetContinuityHardship,
  loadContinuity,
  restoreActions,
  restoreReply,
  saveContinuity,
  touchContinuity,
  welcomeMessage,
} from "./continuity.ts";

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
const wave = { mode: "wave", theme: "frost", sensitivity: 1.6 } as const;
const bars = { mode: "bars", theme: "ember", sensitivity: 1 } as const;

describe("continuity record", () => {
  it("tracks the visit's look and last ask, and persists", () => {
    const store = memoryStore();
    let rec = touchContinuity(null, { session: "s1", now: NOW, visual: bars });
    rec = touchContinuity(rec, {
      session: "s1",
      now: NOW + 1000,
      visual: wave,
      ask: "  make it   colder ",
    });
    rec = touchContinuity(rec, { session: "s1", now: NOW + 2000, visual: wave });
    assert.equal(rec.startedAt, NOW);
    assert.equal(rec.lastActiveAt, NOW + 2000);
    assert.deepEqual(rec.lastAsk, { text: "make it colder", at: NOW + 1000 });
    assert.equal(rec.asks, 1);
    saveContinuity(rec, store);
    assert.deepEqual(loadContinuity(store), rec);
    // A new session starts a fresh record.
    const next = touchContinuity(rec, { session: "s2", now: NOW + 9000, visual: bars });
    assert.equal(next.startedAt, NOW + 9000);
    assert.equal(next.lastAsk, null);
    clearContinuity(store);
    assert.equal(store.getItem(CONTINUITY_KEY), null);
  });

  it("rejects malformed stored records", () => {
    const store = memoryStore();
    store.setItem(
      CONTINUITY_KEY,
      JSON.stringify({
        version: 1,
        session: "s",
        startedAt: 1,
        lastActiveAt: 2,
        visual: { mode: "disco", theme: "frost", sensitivity: 1 },
      }),
    );
    assert.equal(loadContinuity(store), null);
    store.setItem(CONTINUITY_KEY, "{not json");
    assert.equal(loadContinuity(store), null);
  });
});

describe("restore last time", () => {
  it("returns only the settings that differ", () => {
    assert.deepEqual(restoreActions(wave, bars), [
      { type: "setMode", mode: "wave" },
      { type: "setTheme", theme: "frost" },
      { type: "setSensitivity", value: 1.6 },
    ]);
    assert.deepEqual(restoreActions(wave, { ...wave, theme: "tide" }), [
      { type: "setTheme", theme: "frost" },
    ]);
    assert.deepEqual(restoreActions(wave, wave), []);
  });

  it("replies sensibly with and without a previous visit", () => {
    const prev = touchContinuity(null, { session: "s1", now: NOW, visual: wave });
    assert.equal(
      restoreReply(prev, bars),
      "Picking up where you left off: Wave mode, Frost theme, sensitivity 1.6.",
    );
    assert.match(
      restoreReply(prev, wave),
      /^You're already where you left off: Wave · Frost · sensitivity 1\.6\.$/,
    );
    assert.equal(restoreReply(null, bars), "I don't have an earlier visit to restore yet.");
  });
});

describe("welcome back", () => {
  it("summarises mode, theme and last ask", () => {
    const prev = touchContinuity(null, {
      session: "s1",
      now: NOW,
      visual: wave,
      ask: "make it colder",
    });
    const msg = welcomeMessage(prev, bars);
    assert.match(
      msg,
      /^Welcome back\. Last time \(\w{3} \w{3} \d+ \d\d:\d\d\) you were on Wave · Frost · sensitivity 1\.6, and your last ask was “make it colder”\. Say “pick up where I left off” to restore it\.$/,
    );
    assert.match(welcomeMessage(prev, wave), /Everything is still set that way\.$/);
    assert.match(
      continuityNote(prev)!,
      /^Last visit \(ended .*\): mode wave, theme frost, sensitivity 1\.6; last ask “make it colder”/,
    );
    assert.equal(continuityNote(null), null);
  });

  it("'Forget all hardship' keeps the look but drops the last ask", () => {
    const prev = touchContinuity(null, {
      session: "s1",
      now: NOW,
      visual: wave,
      ask: "secret words",
    });
    const scrubbed = forgetContinuityHardship(prev)!;
    assert.deepEqual(scrubbed.visual, wave);
    assert.equal(scrubbed.lastAsk, null);
    assert.ok(!JSON.stringify(scrubbed).includes("secret"));
    assert.doesNotMatch(welcomeMessage(scrubbed, bars), /last ask/);
    assert.equal(forgetContinuityHardship(null), null);
  });
});
