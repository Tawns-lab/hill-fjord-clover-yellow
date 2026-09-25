export type VizMode = "bars" | "orbit" | "wave";
export type ThemeId = "aurora" | "ember" | "tide" | "frost";
export type SourceKind = "none" | "mic" | "file" | "pulse";

export type Theme = {
  id: ThemeId;
  name: string;
  bg: [number, number, number];
  stops: [[number, number, number], [number, number, number], [number, number, number]];
  glow: [number, number, number];
};

export type Prefs = {
  mode: VizMode;
  theme: ThemeId;
  sensitivity: number;
};

export const MODES: { id: VizMode; label: string }[] = [
  { id: "bars", label: "Bars" },
  { id: "orbit", label: "Orbit" },
  { id: "wave", label: "Wave" },
];

export const DEFAULT_PREFS: Prefs = {
  mode: "orbit",
  theme: "aurora",
  sensitivity: 1,
};

export const PREFS_KEY = "aura-prefs-v1";
export const BAR_COUNT = 96;
export const WAVE_COUNT = 256;
