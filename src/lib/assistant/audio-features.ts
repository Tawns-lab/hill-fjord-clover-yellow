import type { AudioFeatureSummary } from "./types.ts";

export type FeatureFrame = {
  /** Milliseconds, monotonic. */
  t: number;
  bass: number;
  mid: number;
  high: number;
  energy: number;
};

const WINDOW_MS = 8000;
const TREND_MS = 2000;

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}

/**
 * Rough tempo from bass onsets: positive jumps in bass energy above an
 * adaptive threshold, then the median gap between them folded into 70–180 BPM.
 */
export function estimateTempo(frames: FeatureFrame[]): number | null {
  if (frames.length < 20) return null;
  const onsets: number[] = [];
  const flux: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    flux.push(Math.max(0, frames[i]!.bass - frames[i - 1]!.bass));
  }
  const avg = mean(flux);
  const sd = Math.sqrt(mean(flux.map((f) => (f - avg) ** 2)));
  const threshold = avg + sd * 1.2;
  if (threshold < 0.015) return null;
  let lastOnset = -Infinity;
  for (let i = 0; i < flux.length; i++) {
    const t = frames[i + 1]!.t;
    if (flux[i]! >= threshold && t - lastOnset > 250) {
      onsets.push(t);
      lastOnset = t;
    }
  }
  if (onsets.length < 4) return null;
  const gaps: number[] = [];
  for (let i = 1; i < onsets.length; i++) gaps.push(onsets[i]! - onsets[i - 1]!);
  let bpm = 60000 / median(gaps);
  while (bpm < 70) bpm *= 2;
  while (bpm > 180) bpm /= 2;
  return Math.round(bpm);
}

export function summarizeFeatures(frames: FeatureFrame[]): AudioFeatureSummary | null {
  if (frames.length === 0) return null;
  const last = frames[frames.length - 1]!.t;
  const bass = mean(frames.map((f) => f.bass));
  const mid = mean(frames.map((f) => f.mid));
  const treble = mean(frames.map((f) => f.high));
  const level = mean(frames.map((f) => f.energy));

  const recent = frames.filter((f) => f.t > last - TREND_MS).map((f) => f.energy);
  const before = frames.filter((f) => f.t <= last - TREND_MS).map((f) => f.energy);
  let trend: AudioFeatureSummary["trend"] = "steady";
  if (recent.length && before.length) {
    const r = mean(recent);
    const b = mean(before);
    const delta = r - b;
    if (delta > Math.max(0.03, b * 0.15)) trend = "rising";
    else if (delta < -Math.max(0.03, b * 0.15)) trend = "falling";
  }

  let character: AudioFeatureSummary["character"] = "balanced";
  const total = bass + mid + treble;
  if (level < 0.03 || total < 0.05) character = "silent";
  else if (bass / total > 0.5) character = "bass-heavy";
  else if (treble / total > 0.36) character = "bright";
  else if (mid / total > 0.45) character = "mid-forward";

  return {
    level,
    bass,
    mid,
    treble,
    character,
    trend,
    tempoBpm: character === "silent" ? null : estimateTempo(frames),
  };
}

/** Rolling window of analyser readings, sampled a few times a second. */
export class FeatureTracker {
  private frames: FeatureFrame[] = [];

  push(frame: FeatureFrame): void {
    this.frames.push(frame);
    const cutoff = frame.t - WINDOW_MS;
    let drop = 0;
    while (drop < this.frames.length && this.frames[drop]!.t < cutoff) drop++;
    if (drop) this.frames.splice(0, drop);
  }

  reset(): void {
    this.frames = [];
  }

  summary(): AudioFeatureSummary | null {
    return summarizeFeatures(this.frames);
  }
}
