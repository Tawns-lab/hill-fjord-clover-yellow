import type { SourceKind, ThemeId, VizMode } from "../visualizer/types.ts";

/** Sources the assistant can switch to on its own. A file needs the picker (a user gesture). */
export type AssistantSource = "mic" | "pulse";

/** Actions that can run later (timed / deferred commands). */
export type SchedulableAction =
  | { type: "setMode"; mode: VizMode }
  | { type: "setTheme"; theme: ThemeId }
  | { type: "setSensitivity"; value: number }
  | { type: "play" }
  | { type: "pause" };

/** Actions the host app applies directly. */
export type ImmediateAction =
  SchedulableAction | { type: "toggleFullscreen" } | { type: "setSource"; source: AssistantSource };

/**
 * Everything Grok (or the offline parser) may return. `schedule`,
 * `restoreLastSession` and `cancelScheduled` are resolved by the assistant
 * itself (task queue / continuity state) before anything reaches the host.
 */
export type AssistantAction =
  | ImmediateAction
  | { type: "schedule"; delaySeconds: number; action: SchedulableAction }
  | { type: "restoreLastSession" }
  | { type: "cancelScheduled" };

/** Timed commands: at least 5 seconds, at most a day ahead. */
export const SCHEDULE_MIN_SECONDS = 5;
export const SCHEDULE_MAX_SECONDS = 86_400;

export function clampDelaySeconds(s: number): number {
  return Math.min(SCHEDULE_MAX_SECONDS, Math.max(SCHEDULE_MIN_SECONDS, Math.round(s)));
}

/** The look AURA was left in: what "restore last time" brings back. */
export type VisualSnapshot = { mode: VizMode; theme: ThemeId; sensitivity: number };

export type AudioFeatureSummary = {
  /** 0–1 overall loudness over the last few seconds. */
  level: number;
  bass: number;
  mid: number;
  treble: number;
  /** Which band dominates, or "balanced". */
  character: "bass-heavy" | "mid-forward" | "bright" | "balanced" | "silent";
  /** Energy of the last ~2s vs the window before it. */
  trend: "rising" | "falling" | "steady";
  /** Rough beats-per-minute from bass onsets, null when unclear. */
  tempoBpm: number | null;
};

export type AppStateSummary = {
  mode: VizMode;
  theme: ThemeId;
  sensitivity: number;
  source: SourceKind;
  playing: boolean;
  fullscreen: boolean;
  trackTitle: string | null;
  audio: AudioFeatureSummary | null;
};

export type AssistantReply = {
  reply: string;
  actions: AssistantAction[];
  /** Durable lessons Grok wants kept across sessions. */
  remember?: string[];
  /** Set when the reply came from the local parser rather than Grok. */
  local?: boolean;
};

export type ChatTurn = { role: "user" | "assistant"; content: string };

export const SENSITIVITY_MIN = 0.4;
export const SENSITIVITY_MAX = 2.4;

export function clampSensitivity(v: number): number {
  return Math.min(SENSITIVITY_MAX, Math.max(SENSITIVITY_MIN, Math.round(v * 100) / 100));
}
