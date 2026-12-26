import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  estimateTempo,
  FeatureTracker,
  summarizeFeatures,
  type FeatureFrame,
} from "./audio-features.ts";

/** 60 fps frames with a bass kick every `beatMs`. */
function kicks(beatMs: number, seconds: number, extra: Partial<FeatureFrame> = {}): FeatureFrame[] {
  const frames: FeatureFrame[] = [];
  for (let t = 0; t < seconds * 1000; t += 1000 / 60) {
    const phase = (t % beatMs) / beatMs;
    const bass = 0.3 + 0.6 * Math.exp(-phase * 8);
    frames.push({ t, bass, mid: 0.25, high: 0.1, energy: bass * 0.5 + 0.1, ...extra });
  }
  return frames;
}

describe("audio features", () => {
  it("estimates tempo from bass onsets", () => {
    const bpm = estimateTempo(kicks(500, 8));
    assert.ok(bpm !== null && Math.abs(bpm - 120) <= 3, `got ${bpm}`);
    const slow = estimateTempo(kicks(1000, 8));
    assert.ok(slow !== null && Math.abs(slow - 120) <= 3, `folds 60 → 120, got ${slow}`);
  });

  it("returns null tempo for flat input", () => {
    const flat = Array.from({ length: 200 }, (_, i) => ({
      t: i * 16,
      bass: 0.4,
      mid: 0.4,
      high: 0.4,
      energy: 0.4,
    }));
    assert.equal(estimateTempo(flat), null);
  });

  it("labels bass-heavy audio and silence", () => {
    const s = summarizeFeatures(kicks(500, 6));
    assert.equal(s?.character, "bass-heavy");
    assert.ok(s && s.bass > s.mid && s.mid > s.treble);
    const silent = summarizeFeatures(
      Array.from({ length: 60 }, (_, i) => ({ t: i * 16, bass: 0, mid: 0, high: 0, energy: 0 })),
    );
    assert.equal(silent?.character, "silent");
    assert.equal(silent?.tempoBpm, null);
    assert.equal(summarizeFeatures([]), null);
  });

  it("detects a rising energy trend", () => {
    const frames: FeatureFrame[] = [];
    for (let t = 0; t < 6000; t += 50) {
      const e = t < 4000 ? 0.2 : 0.6;
      frames.push({ t, bass: e, mid: e, high: e, energy: e });
    }
    assert.equal(summarizeFeatures(frames)?.trend, "rising");
  });

  it("keeps a bounded rolling window", () => {
    const tracker = new FeatureTracker();
    for (let t = 0; t < 20000; t += 16)
      tracker.push({ t, bass: 0.5, mid: 0.2, high: 0.1, energy: 0.3 });
    const frames = (tracker as unknown as { frames: FeatureFrame[] }).frames;
    assert.ok(frames[0]!.t >= 20000 - 8000 - 16);
    tracker.reset();
    assert.equal(tracker.summary(), null);
  });
});
