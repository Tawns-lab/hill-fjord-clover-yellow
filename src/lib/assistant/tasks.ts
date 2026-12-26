import type { ThemeId, VizMode } from "../visualizer/types.ts";
import { describeAction } from "./labels.ts";
import { clampSensitivity, type SchedulableAction } from "./types.ts";

/**
 * Persisted background work (localStorage), so it survives reloads and closed tabs:
 * - "request":   a Grok request recorded *before* it is sent and removed when it
 *                settles. One still present on the next load was interrupted.
 * - "scheduled": a timed command ("switch to frost in 10 minutes") with a due time.
 */

export const TASKS_KEY = "aura-assistant-tasks-v1";
/** Interrupted requests younger than this are retried automatically (if a key exists). */
export const RETRY_WINDOW_MS = 10 * 60_000;
/** Overdue timed commands up to this late are applied on load; older ones are only reported. */
export const APPLY_OVERDUE_MS = 60 * 60_000;
/** A request is retried at most this many times in total, so a crash can't loop. */
export const MAX_ATTEMPTS = 2;
export const MAX_TASKS = 24;
/**
 * A request record with no `closedAt` that is younger than this may belong to
 * another open AURA tab that is still waiting on Grok, so it is left alone.
 */
export const LIVE_GRACE_MS = 30_000;
const MAX_UTTERANCE_CHARS = 360;

export type PendingRequest = {
  kind: "request";
  id: string;
  utterance: string;
  createdAt: number;
  session: string;
  /** How many times it has been sent (1 on the first try). */
  attempts: number;
  /** Set on `pagehide` while the request was still in flight. */
  closedAt?: number;
};

export type ScheduledTask = {
  kind: "scheduled";
  id: string;
  action: SchedulableAction;
  /** Human label, e.g. "Frost theme". No transcript text is kept. */
  label: string;
  createdAt: number;
  dueAt: number;
  session: string;
};

export type Task = PendingRequest | ScheduledTask;

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function defaultStore(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function newTaskId(now = Date.now()): string {
  return `t${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

const MODES: VizMode[] = ["bars", "orbit", "wave"];
const THEMES: ThemeId[] = ["aurora", "ember", "tide", "frost"];

export function sanitizeSchedulable(raw: unknown): SchedulableAction | null {
  if (!isObj(raw)) return null;
  switch (raw.type) {
    case "setMode":
      return MODES.includes(raw.mode as VizMode)
        ? { type: "setMode", mode: raw.mode as VizMode }
        : null;
    case "setTheme":
      return THEMES.includes(raw.theme as ThemeId)
        ? { type: "setTheme", theme: raw.theme as ThemeId }
        : null;
    case "setSensitivity": {
      const v = typeof raw.value === "string" ? Number(raw.value) : raw.value;
      return typeof v === "number" && Number.isFinite(v)
        ? { type: "setSensitivity", value: clampSensitivity(v) }
        : null;
    }
    case "play":
    case "pause":
      return { type: raw.type };
    default:
      return null;
  }
}

export function sanitizeTasks(raw: unknown): Task[] {
  if (!Array.isArray(raw)) return [];
  const out: Task[] = [];
  for (const t of raw) {
    if (!isObj(t) || typeof t.id !== "string" || typeof t.session !== "string") continue;
    const createdAt = num(t.createdAt);
    if (createdAt === null) continue;
    if (t.kind === "request" && typeof t.utterance === "string" && t.utterance.trim()) {
      out.push({
        kind: "request",
        id: t.id,
        utterance: t.utterance.slice(0, MAX_UTTERANCE_CHARS),
        createdAt,
        session: t.session,
        attempts: Math.max(1, num(t.attempts) ?? 1),
        ...(num(t.closedAt) !== null ? { closedAt: t.closedAt as number } : {}),
      });
    } else if (t.kind === "scheduled") {
      const action = sanitizeSchedulable(t.action);
      const dueAt = num(t.dueAt);
      if (!action || dueAt === null) continue;
      out.push({
        kind: "scheduled",
        id: t.id,
        action,
        label:
          typeof t.label === "string" && t.label ? t.label.slice(0, 80) : describeAction(action),
        createdAt,
        dueAt,
        session: t.session,
      });
    }
  }
  return capTasks(out);
}

/** Keep at most MAX_TASKS, dropping the oldest first. */
export function capTasks(tasks: Task[]): Task[] {
  if (tasks.length <= MAX_TASKS) return tasks;
  return [...tasks].sort((a, b) => a.createdAt - b.createdAt).slice(-MAX_TASKS);
}

export function loadTasks(store: StorageLike | null = defaultStore()): Task[] {
  try {
    const raw = store?.getItem(TASKS_KEY);
    return raw ? sanitizeTasks(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

export function saveTasks(tasks: Task[], store: StorageLike | null = defaultStore()): void {
  try {
    if (tasks.length) store?.setItem(TASKS_KEY, JSON.stringify(capTasks(tasks)));
    else store?.removeItem(TASKS_KEY);
  } catch {
    /* quota / private mode — background work just won't survive a reload */
  }
}

export function addTask(tasks: Task[], task: Task): Task[] {
  return capTasks([...tasks.filter((t) => t.id !== task.id), task]);
}

export function removeTask(tasks: Task[], id: string): Task[] {
  return tasks.filter((t) => t.id !== id);
}

export function scheduledTasks(tasks: Task[]): ScheduledTask[] {
  return tasks
    .filter((t): t is ScheduledTask => t.kind === "scheduled")
    .sort((a, b) => a.dueAt - b.dueAt);
}

export function pendingRequests(tasks: Task[]): PendingRequest[] {
  return tasks.filter((t): t is PendingRequest => t.kind === "request");
}

export function makeScheduled(
  action: SchedulableAction,
  delaySeconds: number,
  meta: { now: number; session: string },
): ScheduledTask {
  return {
    kind: "scheduled",
    id: newTaskId(meta.now),
    action,
    label: describeAction(action),
    createdAt: meta.now,
    dueAt: meta.now + delaySeconds * 1000,
    session: meta.session,
  };
}

export function makeRequest(
  utterance: string,
  meta: { now: number; session: string; attempts?: number },
): PendingRequest {
  return {
    kind: "request",
    id: newTaskId(meta.now),
    utterance: utterance.trim().slice(0, MAX_UTTERANCE_CHARS),
    createdAt: meta.now,
    session: meta.session,
    attempts: meta.attempts ?? 1,
  };
}

/** Scheduled tasks whose time has come. */
export function dueTasks(tasks: Task[], now: number): ScheduledTask[] {
  return scheduledTasks(tasks).filter((t) => t.dueAt <= now);
}

export type LoadTriage = {
  /** The one interrupted request to send again, if recent and a key exists. */
  retry: PendingRequest | null;
  /** Interrupted requests that will only be reported. */
  interrupted: PendingRequest[];
  /** Overdue timed commands to apply now (a little late). */
  apply: ScheduledTask[];
  /** Timed commands that are too far overdue; reported, not applied. */
  missed: ScheduledTask[];
  /** Timed commands still in the future; they get re-armed. */
  upcoming: ScheduledTask[];
  /** What stays in storage after triage (`upcoming`, plus other live tabs' requests). */
  remaining: Task[];
};

/** Mark this page's in-flight requests as cut off (called from `pagehide`). */
export function markClosed(tasks: Task[], session: string, now: number): Task[] {
  return tasks.map((t) =>
    t.kind === "request" && t.session === session && t.closedAt === undefined
      ? { ...t, closedAt: now }
      : t,
  );
}

/**
 * Decide what to do with persisted work on page load. A request record from
 * an earlier page was interrupted mid-flight if that page reported closing
 * (`closedAt`), or if it is too old to still be pending anywhere. Young,
 * unclosed records may belong to another live tab and are kept as-is.
 */
export function triageOnLoad(
  tasks: Task[],
  opts: { now: number; hasKey: boolean; session: string },
): LoadTriage {
  const others = pendingRequests(tasks).filter((r) => r.session !== opts.session);
  const live = others.filter(
    (r) => r.closedAt === undefined && opts.now - r.createdAt < LIVE_GRACE_MS,
  );
  const requests = others
    .filter((r) => !live.includes(r))
    .sort((a, b) => b.createdAt - a.createdAt);
  let retry: PendingRequest | null = null;
  const interrupted: PendingRequest[] = [];
  for (const r of requests) {
    const recent = opts.now - r.createdAt < RETRY_WINDOW_MS;
    if (!retry && recent && opts.hasKey && r.attempts < MAX_ATTEMPTS) retry = r;
    else interrupted.push(r);
  }
  const apply: ScheduledTask[] = [];
  const missed: ScheduledTask[] = [];
  const upcoming: ScheduledTask[] = [];
  for (const t of scheduledTasks(tasks)) {
    if (t.dueAt > opts.now) upcoming.push(t);
    else if (opts.now - t.dueAt <= APPLY_OVERDUE_MS) apply.push(t);
    else missed.push(t);
  }
  return { retry, interrupted, apply, missed, upcoming, remaining: [...live, ...upcoming] };
}

/** Drop interrupted-request records ("Forget all hardship…"); timed commands stay. */
export function forgetRequestRecords(tasks: Task[]): Task[] {
  return tasks.filter((t) => t.kind !== "request");
}
