import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseDelay, parseLocalCommand } from "./local-parser.ts";
import type { AppStateSummary } from "./types.ts";

const base: AppStateSummary = {
  mode: "orbit",
  theme: "aurora",
  sensitivity: 1,
  source: "pulse",
  playing: true,
  fullscreen: false,
  trackTitle: null,
  audio: null,
};

const parse = (text: string, over: Partial<AppStateSummary> = {}) =>
  parseLocalCommand(text, { ...base, ...over });

describe("parseLocalCommand", () => {
  it("switches modes", () => {
    assert.deepEqual(parse("bars").actions, [{ type: "setMode", mode: "bars" }]);
    assert.deepEqual(parse("show me the waveform please").actions, [
      { type: "setMode", mode: "wave" },
    ]);
    assert.deepEqual(parse("Orbit", { mode: "wave" }).actions, [
      { type: "setMode", mode: "orbit" },
    ]);
  });

  it("does not re-apply the current mode and says so", () => {
    const r = parse("orbit");
    assert.deepEqual(r.actions, []);
    assert.match(r.reply, /^Already in Orbit\.$/);
    assert.equal(r.local, true);
  });

  it("switches themes, including synonyms", () => {
    assert.deepEqual(parse("ember theme").actions, [{ type: "setTheme", theme: "ember" }]);
    assert.deepEqual(parse("make it icy").actions, [{ type: "setTheme", theme: "frost" }]);
    assert.deepEqual(parse("ocean colors").actions, [{ type: "setTheme", theme: "tide" }]);
  });

  it("nudges sensitivity up and down within bounds", () => {
    assert.deepEqual(parse("more sensitive").actions, [{ type: "setSensitivity", value: 1.3 }]);
    assert.deepEqual(parse("less sensitive").actions, [{ type: "setSensitivity", value: 0.7 }]);
    assert.deepEqual(parse("turn the sensitivity down").actions, [
      { type: "setSensitivity", value: 0.7 },
    ]);
    assert.deepEqual(parse("more sensitive", { sensitivity: 2.3 }).actions, [
      { type: "setSensitivity", value: 2.4 },
    ]);
    assert.deepEqual(parse("max sensitivity").actions, [{ type: "setSensitivity", value: 2.4 }]);
    assert.deepEqual(parse("set sensitivity to 1.5").actions, [
      { type: "setSensitivity", value: 1.5 },
    ]);
    assert.deepEqual(parse("sensitivity 150 percent").actions, [
      { type: "setSensitivity", value: 1.5 },
    ]);
    assert.deepEqual(parse("reset sensitivity", { sensitivity: 2 }).actions, [
      { type: "setSensitivity", value: 1 },
    ]);
  });

  it("toggles fullscreen only when it changes something", () => {
    assert.deepEqual(parse("fullscreen").actions, [{ type: "toggleFullscreen" }]);
    assert.deepEqual(parse("go full screen").actions, [{ type: "toggleFullscreen" }]);
    assert.deepEqual(parse("exit fullscreen").actions, []);
    assert.deepEqual(parse("exit full-screen", { fullscreen: true }).actions, [
      { type: "toggleFullscreen" },
    ]);
  });

  it("plays and pauses transportable sources", () => {
    assert.deepEqual(parse("pause").actions, [{ type: "pause" }]);
    assert.deepEqual(parse("stop the music").actions, [{ type: "pause" }]);
    assert.deepEqual(parse("play", { playing: false }).actions, [{ type: "play" }]);
    assert.deepEqual(parse("resume", { source: "file", playing: false }).actions, [
      { type: "play" },
    ]);
    const mic = parse("pause", { source: "mic" });
    assert.deepEqual(mic.actions, []);
    assert.match(mic.reply, /microphone can't be paused/);
  });

  it("switches sources without confusing them for transport", () => {
    assert.deepEqual(parse("use the microphone").actions, [{ type: "setSource", source: "mic" }]);
    assert.deepEqual(parse("start the ambient pulse", { source: "mic" }).actions, [
      { type: "setSource", source: "pulse" },
    ]);
    assert.match(parse("upload a song").reply, /upload button/);
  });

  it("handles compound commands", () => {
    const r = parse("bars with the ember theme, max sensitivity and fullscreen");
    assert.deepEqual(r.actions, [
      { type: "setMode", mode: "bars" },
      { type: "setTheme", theme: "ember" },
      { type: "setSensitivity", value: 2.4 },
      { type: "toggleFullscreen" },
    ]);
    assert.match(r.reply, /^Bars mode, Ember theme, sensitivity 2\.4, going fullscreen\.$/);
  });

  it("applies remembered preferences for 'my usual' / 'like last time'", () => {
    const fav = { mode: "bars" as const, theme: "ember" as const, sensitivity: 1.6 };
    const r = parseLocalCommand("set it up like last time", base, fav);
    assert.deepEqual(r.actions, [
      { type: "setMode", mode: "bars" },
      { type: "setTheme", theme: "ember" },
      { type: "setSensitivity", value: 1.6 },
    ]);
    assert.match(r.reply, /^Back to your usual: Bars mode, Ember theme, sensitivity 1\.6\.$/);
    assert.deepEqual(parseLocalCommand("my usual theme", base, fav).actions, [
      { type: "setTheme", theme: "ember" },
    ]);
    const none = parseLocalCommand("my usual", base, null);
    assert.deepEqual(none.actions, []);
    assert.match(none.reply, /don't have any saved preferences/);
  });

  it("returns a nudge for unknown input and empty input", () => {
    const r = parse("what's the weather like");
    assert.deepEqual(r.actions, []);
    assert.match(r.reply, /didn't catch a command/);
    assert.match(parse("   ").reply, /didn't hear anything/);
    assert.match(parse("help").reply, /Try:/);
  });
});

describe("timed commands (offline)", () => {
  it("parses delays in several phrasings", () => {
    assert.deepEqual(parseDelay("switch to frost in 10 minutes"), {
      seconds: 600,
      rest: "switch to frost",
    });
    assert.equal(parseDelay("in half an hour go back to bars")!.seconds, 1800);
    assert.equal(parseDelay("orbit in an hour")!.seconds, 3600);
    assert.equal(parseDelay("pause after thirty seconds")!.seconds, 30);
    assert.equal(parseDelay("bars 5 min from now")!.seconds, 300);
    assert.equal(parseDelay("tide in 1 second")!.seconds, 5, "clamped to the 5 s minimum");
    assert.equal(parseDelay("wave in 3 days"), null);
    assert.equal(parseDelay("bars"), null);
  });

  it("schedules instead of applying now", () => {
    const r = parse("switch to frost in 10 minutes");
    assert.deepEqual(r.actions, [
      { type: "schedule", delaySeconds: 600, action: { type: "setTheme", theme: "frost" } },
    ]);
    assert.equal(r.reply, "Okay, in 10 minutes I'll switch to Frost theme.");
  });

  it("schedules even when the target is the current state ('go back to bars')", () => {
    const r = parse("go back to bars in 5 minutes", { mode: "bars" });
    assert.deepEqual(r.actions, [
      { type: "schedule", delaySeconds: 300, action: { type: "setMode", mode: "bars" } },
    ]);
  });

  it("can schedule several changes and a pause", () => {
    const r = parse("in 2 minutes wave with tide theme and pause");
    assert.deepEqual(
      r.actions.map((a) => (a.type === "schedule" ? a.action.type : a.type)),
      ["setMode", "setTheme", "pause"],
    );
  });

  it("cancels timers", () => {
    assert.deepEqual(
      parseLocalCommand("cancel my timers", base, null, { scheduledCount: 2 }).actions,
      [{ type: "cancelScheduled" }],
    );
    assert.match(
      parseLocalCommand("cancel the timer", base, null, { scheduledCount: 0 }).reply,
      /nothing scheduled/,
    );
  });
});

describe("restore last time (offline)", () => {
  const lastVisit = {
    version: 1 as const,
    session: "s-prev",
    startedAt: 1,
    lastActiveAt: 2,
    visual: { mode: "wave" as const, theme: "frost" as const, sensitivity: 1.6 },
    lastAsk: null,
    asks: 0,
  };

  it("restores the previous visit for 'pick up where I left off' / 'restore last time'", () => {
    for (const text of [
      "pick up where I left off",
      "restore last time",
      "restore my last session",
    ]) {
      const r = parseLocalCommand(text, base, null, { lastVisit });
      assert.deepEqual(r.actions, [{ type: "restoreLastSession" }], text);
      assert.equal(
        r.reply,
        "Picking up where you left off: Wave mode, Frost theme, sensitivity 1.6.",
      );
    }
  });

  it("explains when there is nothing to restore, and keeps 'like last time' as favourites", () => {
    const none = parseLocalCommand("pick up where I left off", base, null, {});
    assert.deepEqual(none.actions, []);
    assert.match(none.reply, /don't have an earlier visit/);
    const fav = parseLocalCommand(
      "like last time",
      base,
      { mode: "bars", theme: null, sensitivity: null },
      { lastVisit },
    );
    assert.deepEqual(fav.actions, [{ type: "setMode", mode: "bars" }]);
  });
});
