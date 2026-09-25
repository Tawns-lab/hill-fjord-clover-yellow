import type { ThemeId, VizMode } from "../visualizer/types.ts";
import { describeSnapshot, MODE_LABEL, THEME_LABEL } from "./labels.ts";
import { stamp } from "./memory.ts";
import { clampSensitivity, type ImmediateAction, type VisualSnapshot } from "./types.ts";

/**
 * Continuity between visits (localStorage): the look AURA was left in and the
 * last thing the user asked, written as the session goes. On the next load the
 * stored record describes the *previous* visit: it powers the welcome-back
 * caption and "restore last time" / "pick up where I left off".
 */

export const CONTINUITY_KEY = "aura-continuity-v1";
const MAX_ASK_CHARS = 160;

export type ContinuityRecord = {
  version: 1;
  session: string;
  startedAt: number;
  lastActiveAt: number;
  visual: VisualSnapshot;
  /** Last utterance of that visit (a transcript, so "Forget all hardship…" clears it). */
  lastAsk: { text: string; at: number } | null;
  asks: number;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStore(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const MODES: VizMode[] = ["bars", "orbit", "wave"];
const THEMES: ThemeId[] = ["aurora", "ember", "tide", "frost"];

export function sanitizeSnapshot(raw: unknown): VisualSnapshot | null {
  if (!isObj(raw)) return null;
  const s = num(raw.sensitivity);
  if (!MODES.includes(raw.mode as VizMode) || !THEMES.includes(raw.theme as ThemeId) || s === null)
    return null;
  return {
    mode: raw.mode as VizMode,
    theme: raw.theme as ThemeId,
    sensitivity: clampSensitivity(s),
  };
}

export function sanitizeContinuity(raw: unknown): ContinuityRecord | null {
  if (!isObj(raw) || raw.version !== 1 || typeof raw.session !== "string") return null;
  const visual = sanitizeSnapshot(raw.visual);
  const startedAt = num(raw.startedAt);
  const lastActiveAt = num(raw.lastActiveAt);
  if (!visual || startedAt === null || lastActiveAt === null) return null;
  let lastAsk: ContinuityRecord["lastAsk"] = null;
  if (isObj(raw.lastAsk) && typeof raw.lastAsk.text === "string" && num(raw.lastAsk.at) !== null) {
    lastAsk = { text: raw.lastAsk.text.slice(0, MAX_ASK_CHARS), at: raw.lastAsk.at as number };
  }
  return {
    version: 1,
    session: raw.session,
    startedAt,
    lastActiveAt,
    visual,
    lastAsk,
    asks: num(raw.asks) ?? 0,
  };
}

export function loadContinuity(
  store: StorageLike | null = defaultStore(),
): ContinuityRecord | null {
  try {
    const raw = store?.getItem(CONTINUITY_KEY);
    return raw ? sanitizeContinuity(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

export function saveContinuity(
  rec: ContinuityRecord,
  store: StorageLike | null = defaultStore(),
): void {
  try {
    store?.setItem(CONTINUITY_KEY, JSON.stringify(rec));
  } catch {
    /* quota / private mode */
  }
}

export function clearContinuity(store: StorageLike | null = defaultStore()): void {
  try {
    store?.removeItem(CONTINUITY_KEY);
  } catch {
    /* private mode */
  }
}

/** Update (or start) the current visit's record. */
export function touchContinuity(
  prev: ContinuityRecord | null,
  update: {
    session: string;
    now: number;
    visual: VisualSnapshot;
    ask?: string;
  },
): ContinuityRecord {
  const same = prev && prev.session === update.session ? prev : null;
  const ask = update.ask?.replace(/\s+/g, " ").trim();
  return {
    version: 1,
    session: update.session,
    startedAt: same?.startedAt ?? update.now,
    lastActiveAt: update.now,
    visual: { ...update.visual, sensitivity: clampSensitivity(update.visual.sensitivity) },
    lastAsk: ask ? { text: ask.slice(0, MAX_ASK_CHARS), at: update.now } : (same?.lastAsk ?? null),
    asks: (same?.asks ?? 0) + (ask ? 1 : 0),
  };
}

/** "Forget all hardship…": keep the look (a preference), drop the transcript. */
export function forgetContinuityHardship(rec: ContinuityRecord | null): ContinuityRecord | null {
  return rec ? { ...rec, lastAsk: null, asks: 0 } : null;
}

export function sameSnapshot(a: VisualSnapshot, b: VisualSnapshot): boolean {
  return (
    a.mode === b.mode && a.theme === b.theme && Math.abs(a.sensitivity - b.sensitivity) < 0.001
  );
}

/** Actions that bring `current` back to the previous visit's look (only what differs). */
export function restoreActions(prev: VisualSnapshot, current: VisualSnapshot): ImmediateAction[] {
  const out: ImmediateAction[] = [];
  if (prev.mode !== current.mode) out.push({ type: "setMode", mode: prev.mode });
  if (prev.theme !== current.theme) out.push({ type: "setTheme", theme: prev.theme });
  if (Math.abs(prev.sensitivity - current.sensitivity) > 0.001)
    out.push({ type: "setSensitivity", value: prev.sensitivity });
  return out;
}

export function restoreReply(prev: ContinuityRecord | null, current: VisualSnapshot): string {
  if (!prev) return "I don't have an earlier visit to restore yet.";
  const acts = restoreActions(prev.visual, current);
  if (!acts.length) return `You're already where you left off: ${describeSnapshot(prev.visual)}.`;
  const bits = acts.map((a) =>
    a.type === "setMode"
      ? `${MODE_LABEL[a.mode]} mode`
      : a.type === "setTheme"
        ? `${THEME_LABEL[a.theme]} theme`
        : a.type === "setSensitivity"
          ? `sensitivity ${a.value.toFixed(1)}`
          : "",
  );
  return `Picking up where you left off: ${bits.join(", ")}.`;
}

function clipAsk(text: string, max = 70): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/** One-line summary for the welcome-back caption. */
export function welcomeMessage(prev: ContinuityRecord, current: VisualSnapshot): string {
  const ask = prev.lastAsk ? `, and your last ask was “${clipAsk(prev.lastAsk.text)}”` : "";
  const tail = sameSnapshot(prev.visual, current)
    ? " Everything is still set that way."
    : " Say “pick up where I left off” to restore it.";
  return `Welcome back. Last time (${stamp(prev.lastActiveAt)}) you were on ${describeSnapshot(prev.visual)}${ask}.${tail}`;
}

/** Line for the Grok memory note so it can answer "what was I doing last time?". */
export function continuityNote(prev: ContinuityRecord | null): string | null {
  if (!prev) return null;
  const ask = prev.lastAsk ? `; last ask “${clipAsk(prev.lastAsk.text, 100)}”` : "";
  return `Last visit (ended ${stamp(prev.lastActiveAt)}): mode ${prev.visual.mode}, theme ${prev.visual.theme}, sensitivity ${prev.visual.sensitivity}${ask}. "restoreLastSession" brings that look back.`;
}
