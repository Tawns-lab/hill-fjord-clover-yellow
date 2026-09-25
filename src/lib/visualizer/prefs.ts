import { DEFAULT_PREFS, PREFS_KEY, type Prefs, type ThemeId, type VizMode } from "./types";

function isMode(v: unknown): v is VizMode {
  return v === "bars" || v === "orbit" || v === "wave";
}

function isTheme(v: unknown): v is ThemeId {
  return v === "aurora" || v === "ember" || v === "tide" || v === "frost";
}

export function loadPrefs(): Prefs {
  if (typeof window === "undefined") return DEFAULT_PREFS;
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    const sensitivity =
      typeof parsed.sensitivity === "number" && Number.isFinite(parsed.sensitivity)
        ? Math.min(2.4, Math.max(0.4, parsed.sensitivity))
        : DEFAULT_PREFS.sensitivity;
    return {
      mode: isMode(parsed.mode) ? parsed.mode : DEFAULT_PREFS.mode,
      theme: isTheme(parsed.theme) ? parsed.theme : DEFAULT_PREFS.theme,
      sensitivity,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* quota / private mode */
  }
}
