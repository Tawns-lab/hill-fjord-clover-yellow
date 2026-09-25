import type { Theme, ThemeId } from "./types";

export const THEMES: Record<ThemeId, Theme> = {
  aurora: {
    id: "aurora",
    name: "Aurora",
    bg: [7, 8, 12],
    stops: [
      [126, 231, 208],
      [91, 159, 212],
      [197, 246, 232],
    ],
    glow: [126, 231, 208],
  },
  ember: {
    id: "ember",
    name: "Ember",
    bg: [12, 8, 7],
    stops: [
      [232, 168, 124],
      [196, 84, 68],
      [240, 213, 184],
    ],
    glow: [232, 168, 124],
  },
  tide: {
    id: "tide",
    name: "Tide",
    bg: [7, 9, 12],
    stops: [
      [126, 184, 232],
      [61, 110, 168],
      [197, 224, 246],
    ],
    glow: [126, 184, 232],
  },
  frost: {
    id: "frost",
    name: "Frost",
    bg: [8, 8, 8],
    stops: [
      [232, 230, 225],
      [168, 166, 161],
      [255, 255, 255],
    ],
    glow: [232, 230, 225],
  },
};

export const THEME_LIST: Theme[] = [
  THEMES.aurora,
  THEMES.ember,
  THEMES.tide,
  THEMES.frost,
];

export function rgb(c: [number, number, number], a = 1): string {
  if (a >= 1) return `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  return `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
}

export function mix(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const k = Math.max(0, Math.min(1, t));
  return [
    a[0] + (b[0] - a[0]) * k,
    a[1] + (b[1] - a[1]) * k,
    a[2] + (b[2] - a[2]) * k,
  ];
}

export function themeColor(theme: Theme, t: number): [number, number, number] {
  const x = Math.max(0, Math.min(1, t));
  if (x <= 0.5) return mix(theme.stops[0], theme.stops[1], x * 2);
  return mix(theme.stops[1], theme.stops[2], (x - 0.5) * 2);
}
