import type { SourceKind, ThemeId, VizMode } from "../visualizer/types.ts";

/** Sources the assistant can switch to on its own. A file needs the picker (a user gesture). */
export type AssistantSource = "mic" | "pulse";

export type AssistantAction =
  | { type: "setMode"; mode: VizMode }
  | { type: "setTheme"; theme: ThemeId }
  | { type: "setSensitivity"; value: number }
  | { type: "toggleFullscreen" }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setSource"; source: AssistantSource };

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
