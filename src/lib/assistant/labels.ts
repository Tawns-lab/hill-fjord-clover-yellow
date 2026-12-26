import type { ThemeId, VizMode } from "../visualizer/types.ts";
import type { SchedulableAction, VisualSnapshot } from "./types.ts";

export const MODE_LABEL: Record<VizMode, string> = { bars: "Bars", orbit: "Orbit", wave: "Wave" };
export const THEME_LABEL: Record<ThemeId, string> = {
  aurora: "Aurora",
  ember: "Ember",
  tide: "Tide",
  frost: "Frost",
};

/** Short human label for a timed action, e.g. "Frost theme" or "sensitivity 1.5". */
export function describeAction(a: SchedulableAction): string {
  switch (a.type) {
    case "setMode":
      return `${MODE_LABEL[a.mode]} mode`;
    case "setTheme":
      return `${THEME_LABEL[a.theme]} theme`;
    case "setSensitivity":
      return `sensitivity ${a.value.toFixed(1)}`;
    case "play":
      return "play";
    case "pause":
      return "pause";
  }
}

/** "30 seconds", "10 minutes", "1 hour 30 minutes". */
export function formatDelay(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const unit = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
  if (s < 60) return unit(s, "second");
  const h = Math.floor(s / 3600);
  const m = Math.round((s % 3600) / 60);
  if (h === 0) return unit(m, "minute");
  return m ? `${unit(h, "hour")} ${unit(m, "minute")}` : unit(h, "hour");
}

export function describeSnapshot(v: VisualSnapshot): string {
  return `${MODE_LABEL[v.mode]} · ${THEME_LABEL[v.theme]} · sensitivity ${v.sensitivity.toFixed(1)}`;
}
