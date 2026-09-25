import type { ThemeId, VizMode } from "../visualizer/types.ts";
import { clampSensitivity, type AssistantAction, type ChatTurn } from "./types.ts";

/**
 * Cross-session assistant memory, kept only in this browser (localStorage).
 *
 * Three tiers, so "Forget all hardship, but keep the lessons." can drop the
 * raw record while keeping what was learned:
 * - turns:    recent exchanges, verbatim (the raw transcript)
 * - sessions: one-line digests of older exchanges, per session (detailed log)
 * - lessons + prefs: distilled insights (from Grok's `remember` field and local
 *   heuristics) and tallies of the modes/themes/sensitivity the user chose
 */

export const MEMORY_KEY = "aura-assistant-memory-v1";
/** Verbatim turns kept (user + assistant each count as one). Older ones are digested. */
export const MAX_TURNS = 12;
export const MAX_SESSIONS = 10;
export const MAX_LESSONS = 16;
export const MAX_TURN_CHARS = 360;
export const MAX_DIGEST_CHARS = 300;
export const MAX_LESSON_CHARS = 140;
/** Hard ceiling on the serialized blob; oldest digests, then lessons, go first. */
export const MAX_MEMORY_BYTES = 16_000;

export type StoredTurn = {
  role: "user" | "assistant";
  content: string;
  /** Epoch ms. */
  at: number;
  session: string;
  /** Compact action labels on assistant turns, e.g. "setMode:bars". */
  actions?: string[];
};

export type SessionDigest = {
  session: string;
  startedAt: number;
  endedAt: number;
  /** Exchanges folded into this digest. */
  exchanges: number;
  summary: string;
};

export type Lesson = {
  text: string;
  at: number;
  session: string;
  source: "grok" | "local";
};

type Tally<T extends string> = Partial<Record<T, { count: number; at: number }>>;

export type PreferenceTallies = {
  mode: Tally<VizMode>;
  theme: Tally<ThemeId>;
  sensitivity: { value: number; at: number } | null;
};

export type AssistantMemory = {
  version: 1;
  turns: StoredTurn[];
  sessions: SessionDigest[];
  lessons: Lesson[];
  prefs: PreferenceTallies;
};

export type MemoryCounts = {
  turns: number;
  sessions: number;
  lessons: number;
  prefs: number;
};

export type FavoritePrefs = {
  mode: VizMode | null;
  theme: ThemeId | null;
  sensitivity: number | null;
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function emptyMemory(): AssistantMemory {
  return {
    version: 1,
    turns: [],
    sessions: [],
    lessons: [],
    prefs: { mode: {}, theme: {}, sensitivity: null },
  };
}

function defaultStore(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function newSessionId(now = Date.now()): string {
  return `s${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

function clip(text: string, max: number): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

const MODES: VizMode[] = ["bars", "orbit", "wave"];
const THEMES: ThemeId[] = ["aurora", "ember", "tide", "frost"];

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** Validate whatever is in storage; anything malformed is dropped, not trusted. */
export function sanitizeMemory(raw: unknown): AssistantMemory {
  const m = emptyMemory();
  if (!isObj(raw) || raw.version !== 1) return m;
  if (Array.isArray(raw.turns)) {
    for (const t of raw.turns) {
      if (!isObj(t) || (t.role !== "user" && t.role !== "assistant")) continue;
      if (typeof t.content !== "string" || typeof t.session !== "string" || num(t.at) === null)
        continue;
      m.turns.push({
        role: t.role,
        content: clip(t.content, MAX_TURN_CHARS),
        at: t.at as number,
        session: t.session,
        ...(Array.isArray(t.actions)
          ? { actions: t.actions.filter((a): a is string => typeof a === "string").slice(0, 6) }
          : {}),
      });
    }
  }
  if (Array.isArray(raw.sessions)) {
    for (const s of raw.sessions) {
      if (!isObj(s) || typeof s.session !== "string" || typeof s.summary !== "string") continue;
      const startedAt = num(s.startedAt);
      const endedAt = num(s.endedAt);
      if (startedAt === null || endedAt === null) continue;
      m.sessions.push({
        session: s.session,
        startedAt,
        endedAt,
        exchanges: num(s.exchanges) ?? 1,
        summary: clip(s.summary, MAX_DIGEST_CHARS),
      });
    }
  }
  if (Array.isArray(raw.lessons)) {
    for (const l of raw.lessons) {
      if (!isObj(l) || typeof l.text !== "string" || num(l.at) === null) continue;
      m.lessons.push({
        text: clip(l.text, MAX_LESSON_CHARS),
        at: l.at as number,
        session: typeof l.session === "string" ? l.session : "",
        source: l.source === "grok" ? "grok" : "local",
      });
    }
  }
  if (isObj(raw.prefs)) {
    const p = raw.prefs;
    const tally = <T extends string>(src: unknown, allowed: T[]): Tally<T> => {
      const out: Tally<T> = {};
      if (!isObj(src)) return out;
      for (const k of allowed) {
        const e = src[k];
        if (isObj(e) && num(e.count) !== null && num(e.at) !== null) {
          out[k] = { count: e.count as number, at: e.at as number };
        }
      }
      return out;
    };
    m.prefs.mode = tally(p.mode, MODES);
    m.prefs.theme = tally(p.theme, THEMES);
    if (
      isObj(p.sensitivity) &&
      num(p.sensitivity.value) !== null &&
      num(p.sensitivity.at) !== null
    ) {
      m.prefs.sensitivity = {
        value: clampSensitivity(p.sensitivity.value as number),
        at: p.sensitivity.at as number,
      };
    }
  }
  return enforceCaps(m);
}

export function loadMemory(store: StorageLike | null = defaultStore()): AssistantMemory {
  try {
    const raw = store?.getItem(MEMORY_KEY);
    return raw ? sanitizeMemory(JSON.parse(raw)) : emptyMemory();
  } catch {
    return emptyMemory();
  }
}

export function saveMemory(memory: AssistantMemory, store: StorageLike | null = defaultStore()) {
  try {
    store?.setItem(MEMORY_KEY, JSON.stringify(enforceCaps(memory)));
  } catch {
    /* quota / private mode — memory simply won't persist */
  }
}

/** "Forget history": wipe every tier. */
export function forgetEverything(store: StorageLike | null = defaultStore()): AssistantMemory {
  try {
    store?.removeItem(MEMORY_KEY);
  } catch {
    /* private mode */
  }
  return emptyMemory();
}

/** "Forget all hardship, but keep the lessons.": drop transcripts and session logs only. */
export function forgetHardship(memory: AssistantMemory): AssistantMemory {
  return { ...memory, turns: [], sessions: [] };
}

export function memoryCounts(memory: AssistantMemory): MemoryCounts {
  const prefs =
    Object.keys(memory.prefs.mode).length +
    Object.keys(memory.prefs.theme).length +
    (memory.prefs.sensitivity ? 1 : 0);
  return {
    turns: memory.turns.length,
    sessions: memory.sessions.length,
    lessons: memory.lessons.length,
    prefs,
  };
}

export function actionLabel(a: AssistantAction): string {
  switch (a.type) {
    case "schedule":
      return `schedule@${a.delaySeconds}:${actionLabel(a.action)}`;
    case "setMode":
      return `setMode:${a.mode}`;
    case "setTheme":
      return `setTheme:${a.theme}`;
    case "setSensitivity":
      return `setSensitivity:${a.value}`;
    case "setSource":
      return `setSource:${a.source}`;
    default:
      return a.type;
  }
}

function labelToAction(label: string): AssistantAction | null {
  const sched = label.match(/^schedule@(\d+):(.+)$/);
  if (sched) {
    const inner = labelToAction(sched[2]!);
    if (!inner || !["setMode", "setTheme", "setSensitivity", "play", "pause"].includes(inner.type))
      return null;
    return {
      type: "schedule",
      delaySeconds: Number(sched[1]),
      action: inner as Extract<AssistantAction, { type: "schedule" }>["action"],
    };
  }
  const [type, value] = label.split(":");
  switch (type) {
    case "setMode":
      return MODES.includes(value as VizMode) ? { type, mode: value as VizMode } : null;
    case "setTheme":
      return THEMES.includes(value as ThemeId) ? { type, theme: value as ThemeId } : null;
    case "setSensitivity": {
      const n = Number(value);
      return Number.isFinite(n) ? { type, value: clampSensitivity(n) } : null;
    }
    case "setSource":
      return value === "mic" || value === "pulse" ? { type, source: value } : null;
    case "toggleFullscreen":
    case "play":
    case "pause":
    case "restoreLastSession":
    case "cancelScheduled":
      return { type };
    default:
      return null;
  }
}

function normLesson(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Add or refresh lessons; near-duplicates replace the older wording. */
export function addLessons(
  memory: AssistantMemory,
  texts: string[],
  meta: { at: number; session: string; source: Lesson["source"] },
): AssistantMemory {
  let lessons = [...memory.lessons];
  for (const raw of texts) {
    const text = clip(raw, MAX_LESSON_CHARS);
    const n = normLesson(text);
    if (n.length < 4) continue;
    lessons = lessons.filter((l) => {
      const o = normLesson(l.text);
      return o !== n && !o.includes(n) && !n.includes(o);
    });
    lessons.push({ text, ...meta });
  }
  return { ...memory, lessons: lessons.slice(-MAX_LESSONS) };
}

/**
 * Local backup to Grok's `remember`: turn explicit "I like / prefer / my
 * favorite …" statements into a short third-person lesson, tagged with the
 * look that was on screen so "this" still means something later.
 */
export function heuristicLessons(
  transcript: string,
  context?: { mode: VizMode; theme: ThemeId },
): string[] {
  const t = transcript
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.!?]+$/, "");
  const rules: [RegExp, string][] = [
    [/\bi (?:really |just )?(?:love|adore)\s+(.+)/i, "Loves"],
    [/\bi (?:really |just )?(?:like|enjoy)\s+(.+)/i, "Likes"],
    [/\bi (?:really )?prefer\s+(.+)/i, "Prefers"],
    [/\bi (?:really )?(?:hate|dislike|don't like|do not like)\s+(.+)/i, "Dislikes"],
    [/\bmy favou?rite(?: \w+)? is\s+(.+)/i, "Favorite:"],
    [/\bi usually\s+(.+)/i, "Usually"],
    [/\bi'?m (?:trying|going|hoping) to\s+(.+)/i, "Goal: to"],
  ];
  for (const [re, verb] of rules) {
    const m = t.match(re);
    if (!m) continue;
    const what = clip(m[1]!, 70);
    const where = context ? ` (on ${context.theme} / ${context.mode})` : "";
    return [clip(`${verb} ${what}${where}`, MAX_LESSON_CHARS)];
  }
  return [];
}

function tallyPrefs(prefs: PreferenceTallies, actions: AssistantAction[], at: number) {
  const next: PreferenceTallies = {
    mode: { ...prefs.mode },
    theme: { ...prefs.theme },
    sensitivity: prefs.sensitivity,
  };
  for (const a of actions) {
    if (a.type === "setMode") {
      next.mode[a.mode] = { count: (next.mode[a.mode]?.count ?? 0) + 1, at };
    } else if (a.type === "setTheme") {
      next.theme[a.theme] = { count: (next.theme[a.theme]?.count ?? 0) + 1, at };
    } else if (a.type === "setSensitivity") {
      next.sensitivity = { value: clampSensitivity(a.value), at };
    }
  }
  return next;
}

function favorite<T extends string>(tally: Tally<T>): T | null {
  let best: T | null = null;
  let bestScore = -1;
  let bestAt = -1;
  for (const [k, v] of Object.entries(tally) as [T, { count: number; at: number }][]) {
    if (v.count > bestScore || (v.count === bestScore && v.at > bestAt)) {
      best = k;
      bestScore = v.count;
      bestAt = v.at;
    }
  }
  return best;
}

export function favoritePrefs(memory: AssistantMemory): FavoritePrefs {
  return {
    mode: favorite(memory.prefs.mode),
    theme: favorite(memory.prefs.theme),
    sensitivity: memory.prefs.sensitivity?.value ?? null,
  };
}

function digestLine(user: StoredTurn, reply?: StoredTurn): string {
  const acts = reply?.actions?.length ? ` → ${reply.actions.join(", ")}` : "";
  return `“${clip(user.content, 60)}”${acts}`;
}

/** Fold turns beyond MAX_TURNS into per-session digests, then apply size caps. */
export function enforceCaps(memory: AssistantMemory): AssistantMemory {
  let turns = memory.turns;
  let sessions = [...memory.sessions];
  if (turns.length > MAX_TURNS) {
    let cut = turns.length - MAX_TURNS;
    // Keep pairs together: never start the verbatim window on an assistant turn.
    while (cut < turns.length && turns[cut]!.role === "assistant") cut++;
    const old = turns.slice(0, cut);
    turns = turns.slice(cut);
    for (let i = 0; i < old.length; i++) {
      const t = old[i]!;
      if (t.role !== "user") continue;
      const reply = old[i + 1]?.role === "assistant" ? old[i + 1] : undefined;
      const line = digestLine(t, reply);
      const end = reply?.at ?? t.at;
      const idx = sessions.findIndex((s) => s.session === t.session);
      if (idx >= 0) {
        const s = sessions[idx]!;
        sessions[idx] = {
          ...s,
          endedAt: Math.max(s.endedAt, end),
          exchanges: s.exchanges + 1,
          summary: clip(`${s.summary}; ${line}`, MAX_DIGEST_CHARS),
        };
      } else {
        sessions.push({
          session: t.session,
          startedAt: t.at,
          endedAt: end,
          exchanges: 1,
          summary: line,
        });
      }
    }
  }
  sessions = sessions.sort((a, b) => a.startedAt - b.startedAt).slice(-MAX_SESSIONS);
  let out: AssistantMemory = {
    ...memory,
    turns,
    sessions,
    lessons: memory.lessons.slice(-MAX_LESSONS),
  };
  while (JSON.stringify(out).length > MAX_MEMORY_BYTES) {
    if (out.sessions.length) out = { ...out, sessions: out.sessions.slice(1) };
    else if (out.turns.length > 2) out = { ...out, turns: out.turns.slice(2) };
    else if (out.lessons.length) out = { ...out, lessons: out.lessons.slice(1) };
    else break;
  }
  return out;
}

/** Record one exchange (user utterance + assistant reply) and learn from it. */
export function recordExchange(
  memory: AssistantMemory,
  ex: {
    user: string;
    reply: string;
    actions: AssistantAction[];
    remember?: string[];
    at: number;
    session: string;
    via: "grok" | "local";
    /** Look before the actions ran; used to give local lessons context. */
    state?: { mode: VizMode; theme: ThemeId };
  },
): AssistantMemory {
  const turns: StoredTurn[] = [
    ...memory.turns,
    { role: "user", content: clip(ex.user, MAX_TURN_CHARS), at: ex.at, session: ex.session },
    {
      role: "assistant",
      content: clip(ex.reply, MAX_TURN_CHARS),
      at: ex.at,
      session: ex.session,
      ...(ex.actions.length ? { actions: ex.actions.map(actionLabel) } : {}),
    },
  ];
  let next: AssistantMemory = {
    ...memory,
    turns,
    prefs: tallyPrefs(memory.prefs, ex.actions, ex.at),
  };
  const meta = { at: ex.at, session: ex.session };
  if (ex.remember?.length) next = addLessons(next, ex.remember, { ...meta, source: "grok" });
  else {
    let context = ex.state;
    if (context) {
      for (const a of ex.actions) {
        if (a.type === "setMode") context = { ...context, mode: a.mode };
        if (a.type === "setTheme") context = { ...context, theme: a.theme };
      }
    }
    const local = heuristicLessons(ex.user, context);
    if (local.length) next = addLessons(next, local, { ...meta, source: "local" });
  }
  return enforceCaps(next);
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Compact local timestamp, e.g. "Thu Sep 24 21:02". */
export function stamp(ms: number): string {
  const d = new Date(ms);
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${DAYS[d.getDay()]} ${MONTHS[d.getMonth()]} ${d.getDate()} ${hh}:${mm}`;
}

/**
 * Compact memory block for the Grok system context, plus the verbatim turns
 * as chat messages. Turns from earlier sessions are tagged with their time.
 * Returns an empty note when there is nothing to remember.
 */
export function buildMemoryContext(
  memory: AssistantMemory,
  opts: {
    now: number;
    session: string;
    /**
     * Extra pre-formatted lines: last visit, pending timed changes, and the
     * local search results for this request (see search.ts / continuity.ts).
     */
    extraLines?: string[];
  },
): { note: string; history: ChatTurn[] } {
  const lines: string[] = [];
  const fav = favoritePrefs(memory);
  const prefBits: string[] = [];
  if (fav.theme) {
    const e = memory.prefs.theme[fav.theme]!;
    prefBits.push(`theme ${fav.theme} (${e.count}×, last ${stamp(e.at)})`);
  }
  if (fav.mode) {
    const e = memory.prefs.mode[fav.mode]!;
    prefBits.push(`mode ${fav.mode} (${e.count}×, last ${stamp(e.at)})`);
  }
  if (memory.prefs.sensitivity) {
    prefBits.push(
      `sensitivity ${memory.prefs.sensitivity.value} (last set ${stamp(memory.prefs.sensitivity.at)})`,
    );
  }
  if (prefBits.length) lines.push(`Preferences: ${prefBits.join("; ")}.`);
  if (memory.lessons.length) {
    lines.push("Lessons:");
    for (const l of memory.lessons) lines.push(`- ${l.text} [${stamp(l.at)}]`);
  }
  const pastSessions = memory.sessions.filter((s) => s.session !== opts.session);
  const current = memory.sessions.find((s) => s.session === opts.session);
  if (pastSessions.length || current) {
    lines.push("Earlier exchanges (digest):");
    for (const s of pastSessions) lines.push(`- ${stamp(s.startedAt)} session: ${s.summary}`);
    if (current) lines.push(`- earlier this session: ${current.summary}`);
  }
  if (opts.extraLines?.length) lines.push(...opts.extraLines);

  const history: ChatTurn[] = memory.turns.map((t) => {
    if (t.role === "assistant") {
      const actions = (t.actions ?? []).map(labelToAction).filter(Boolean);
      return { role: "assistant", content: JSON.stringify({ reply: t.content, actions }) };
    }
    const tag = t.session === opts.session ? "" : `[${stamp(t.at)}, previous session] `;
    return { role: "user", content: `${tag}${t.content}` };
  });

  const hasPrior = lines.length > 0 || memory.turns.some((t) => t.session !== opts.session);
  const note = hasPrior
    ? [
        `Memory from past AURA sessions, stored locally in the user's browser. Now: ${stamp(opts.now)}. Use it for "like last time", "what did I ask yesterday?", and preferences; don't recite it unprompted.`,
        ...lines,
      ].join("\n")
    : "";
  return { note, history };
}
