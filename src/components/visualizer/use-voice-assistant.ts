import { useCallback, useEffect, useRef, useState } from "react";
import {
  makeEntry,
  MAX_ARCHIVE,
  openArchive,
  wipeArchive,
  type ArchiveBackend,
  type ArchiveEntry,
  type ArchiveKind,
} from "@/lib/assistant/archive";
import {
  clearContinuity,
  continuityNote,
  forgetContinuityHardship,
  loadContinuity,
  restoreActions,
  saveContinuity,
  sameSnapshot,
  touchContinuity,
  welcomeMessage,
  type ContinuityRecord,
} from "@/lib/assistant/continuity";
import { askGrok, GrokError } from "@/lib/assistant/grok";
import { describeSnapshot } from "@/lib/assistant/labels";
import { LOCAL_HINT, parseLocalCommand } from "@/lib/assistant/local-parser";
import {
  clearApiKey,
  DEFAULT_ASSISTANT_PREFS,
  loadApiKey,
  loadAssistantPrefs,
  saveApiKey,
  saveAssistantPrefs,
} from "@/lib/assistant/settings";
import {
  actionLabel,
  buildMemoryContext,
  emptyMemory,
  favoritePrefs,
  forgetEverything,
  forgetHardship,
  loadMemory,
  memoryCounts,
  newSessionId,
  recordExchange,
  saveMemory,
  stamp,
  type AssistantMemory,
} from "@/lib/assistant/memory";
import {
  answerRecall,
  buildSearchDocs,
  isRecallQuery,
  relevantNote,
  searchDocs,
  type SearchHit,
} from "@/lib/assistant/search";
import {
  addTask,
  dueTasks,
  forgetRequestRecords,
  loadTasks,
  makeRequest,
  makeScheduled,
  markClosed,
  removeTask,
  saveTasks,
  scheduledTasks,
  triageOnLoad,
  type PendingRequest,
  type ScheduledTask,
  type Task,
} from "@/lib/assistant/tasks";
import { PushToTalk, speak, speechSupport, stopSpeaking } from "@/lib/assistant/speech";
import type {
  AppStateSummary,
  AssistantAction,
  AssistantReply,
  ImmediateAction,
  VisualSnapshot,
} from "@/lib/assistant/types";

export type AssistantPhase = "idle" | "listening" | "thinking" | "speaking";

export type AssistantCaption = {
  tone: "reply" | "error";
  text: string;
  /** What the user said, echoed above the reply. */
  heard?: string;
  hint?: string;
  via?: "grok" | "local" | "system";
  /** Header override, e.g. "Welcome back". */
  label?: string;
};

type Options = {
  getState: () => AppStateSummary;
  /** Apply one action; resolve with a note when it could not be applied. */
  apply: (action: ImmediateAction) => Promise<string | null>;
  /** Called on key/button down, inside the user gesture. */
  onGesture: () => void;
  onDuck: (on: boolean) => void;
  /** Called after listening ends so the host can re-check the visualizer mic. */
  onListenEnd: () => void;
};

const CAPTION_HOLD_MS = 6500;
const STARTUP_CAPTION_HOLD_MS = 11_000;
/** The welcome line may be spoken on the first interaction within this window. */
const WELCOME_SPEAK_WINDOW_MS = 60_000;

function snapshotOf(s: AppStateSummary): VisualSnapshot {
  return { mode: s.mode, theme: s.theme, sensitivity: s.sensitivity };
}

function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function clip(text: string, max = 60): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function useVoiceAssistant(opts: Options) {
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const [support, setSupport] = useState({ recognition: false, synthesis: false });
  const [phase, setPhase] = useState<AssistantPhase>("idle");
  const [transcript, setTranscript] = useState("");
  const [caption, setCaption] = useState<AssistantCaption | null>(null);
  const [captionVisible, setCaptionVisible] = useState(false);
  const [apiKey, setApiKeyState] = useState("");
  const [model, setModelState] = useState(DEFAULT_ASSISTANT_PREFS.model);
  const [muted, setMuted] = useState(DEFAULT_ASSISTANT_PREFS.muted);
  const [ready, setReady] = useState(false);

  const pttRef = useRef<PushToTalk | null>(null);
  /** Cross-session memory (localStorage); a fresh session id per page load. */
  const memoryRef = useRef<AssistantMemory>(emptyMemory());
  const sessionRef = useRef("");
  const [memory, setMemory] = useState<AssistantMemory>(emptyMemory());
  /** Searchable archive (IndexedDB, with fallbacks) and its in-memory mirror. */
  const archiveRef = useRef<ArchiveBackend | null>(null);
  const archiveReady = useRef<Promise<void> | null>(null);
  const archiveEntries = useRef<ArchiveEntry[]>([]);
  const [archiveCount, setArchiveCount] = useState(0);
  const [archiveKind, setArchiveKind] = useState<ArchiveKind | null>(null);
  /** Persisted background work (localStorage). */
  const tasksRef = useRef<Task[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const taskTimer = useRef<number>(0);
  /** Continuity: the previous visit, and this visit's record as it is written. */
  const lastVisitRef = useRef<ContinuityRecord | null>(null);
  const [lastVisit, setLastVisit] = useState<ContinuityRecord | null>(null);
  const visitRef = useRef<ContinuityRecord | null>(null);
  const visualRef = useRef<VisualSnapshot | null>(null);
  const startedRef = useRef(false);
  const welcomeSpeech = useRef<{ text: string; until: number } | null>(null);
  /** Set on pagehide: an in-flight request failing now is the close, not a real error. */
  const closingRef = useRef(false);

  const abortRef = useRef<AbortController | null>(null);
  const hideTimer = useRef<number>(0);
  const hintSpoken = useRef(false);
  const heardRef = useRef(false);
  /** Bumped per push-to-talk press so a stale reply can't clobber a new session. */
  const genRef = useRef(0);
  const phaseRef = useRef<AssistantPhase>("idle");
  phaseRef.current = phase;
  const settingsRef = useRef({ apiKey, model, muted });
  settingsRef.current = { apiKey, model, muted };

  useEffect(() => {
    setSupport(speechSupport());
    const prefs = loadAssistantPrefs();
    setApiKeyState(loadApiKey());
    setModelState(prefs.model);
    setMuted(prefs.muted);
    sessionRef.current = newSessionId();
    memoryRef.current = loadMemory();
    setMemory(memoryRef.current);
    archiveReady.current = openArchive()
      .then(async (backend) => {
        archiveRef.current = backend;
        setArchiveKind(backend.kind);
        const loaded = await backend.load().catch(() => []);
        // Keep anything recorded while the archive was opening.
        const seen = new Set(loaded.map((e) => e.id));
        archiveEntries.current = [
          ...loaded,
          ...archiveEntries.current.filter((e) => !seen.has(e.id)),
        ];
        setArchiveCount(archiveEntries.current.length);
      })
      .catch(() => undefined);
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveAssistantPrefs({ model, muted });
  }, [model, muted, ready]);

  const holdCaption = useCallback((ms = CAPTION_HOLD_MS) => {
    window.clearTimeout(hideTimer.current);
    setCaptionVisible(true);
    hideTimer.current = window.setTimeout(() => {
      if (phaseRef.current === "idle") setCaptionVisible(false);
    }, ms);
  }, []);

  const finish = useCallback(
    (reply: string, silent = false) => {
      const gen = genRef.current;
      const done = () => {
        if (gen !== genRef.current) return;
        setPhase("idle");
        phaseRef.current = "idle";
        optsRef.current.onDuck(false);
        holdCaption();
      };
      if (silent || settingsRef.current.muted || !speechSupport().synthesis) {
        done();
        return;
      }
      setPhase("speaking");
      phaseRef.current = "speaking";
      speak(reply, done);
    },
    [holdCaption],
  );

  // ------------------------------------------------------------ tasks

  const commitTasks = useCallback((next: Task[]) => {
    tasksRef.current = next;
    saveTasks(next);
    setTasks(next);
  }, []);

  const fireDueRef = useRef<() => void>(() => undefined);

  const armTimer = useCallback(() => {
    window.clearTimeout(taskTimer.current);
    const next = scheduledTasks(tasksRef.current)[0];
    if (!next) return;
    const wait = Math.min(Math.max(0, next.dueAt - Date.now()), 2 ** 31 - 1);
    taskTimer.current = window.setTimeout(() => fireDueRef.current(), wait + 20);
  }, []);

  // ------------------------------------------------------------ continuity

  const writeVisit = useCallback((ask?: string) => {
    const visual = visualRef.current ?? snapshotOf(optsRef.current.getState());
    const next = touchContinuity(visitRef.current, {
      session: sessionRef.current,
      now: Date.now(),
      visual,
      ask,
    });
    visitRef.current = next;
    saveContinuity(next);
  }, []);

  /** Apply actions in order, resolving timed / restore / cancel ones here. */
  const runActions = useCallback(
    async (actions: AssistantAction[]) => {
      const notes: string[] = [];
      for (const action of actions) {
        if (action.type === "schedule") {
          const task = makeScheduled(action.action, action.delaySeconds, {
            now: Date.now(),
            session: sessionRef.current,
          });
          commitTasks(addTask(tasksRef.current, task));
          armTimer();
          continue;
        }
        if (action.type === "cancelScheduled") {
          commitTasks(tasksRef.current.filter((t) => t.kind !== "scheduled"));
          armTimer();
          continue;
        }
        if (action.type === "restoreLastSession") {
          const prev = lastVisitRef.current;
          if (!prev) {
            notes.push("There's no earlier visit to restore yet.");
            continue;
          }
          const current = snapshotOf(optsRef.current.getState());
          for (const a of restoreActions(prev.visual, current)) {
            const note = await optsRef.current.apply(a);
            if (note) notes.push(note);
          }
          continue;
        }
        const note = await optsRef.current.apply(action);
        if (note) notes.push(note);
      }
      return notes;
    },
    [armTimer, commitTasks],
  );

  fireDueRef.current = () => {
    const now = Date.now();
    const due = dueTasks(tasksRef.current, now);
    if (!due.length) {
      armTimer();
      return;
    }
    commitTasks(tasksRef.current.filter((t) => !due.some((d) => d.id === t.id)));
    armTimer();
    void (async () => {
      const notes = await runActions(due.map((t) => t.action));
      const what = due.map((t) => t.label).join(", ");
      const set = due.map((t) => hhmm(t.createdAt)).filter((v, i, a) => a.indexOf(v) === i);
      setCaption({
        tone: "reply",
        text: `Timed change: switched to ${what}.${notes.length ? ` ${notes.join(" ")}` : ""}`,
        hint: `You asked for this at ${set.join(", ")}.`,
        via: "system",
        label: "Assistant · timed change",
      });
      holdCaption();
    })();
  };

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible" && startedRef.current) fireDueRef.current();
    };
    const onHide = () => {
      closingRef.current = true;
      // Anything still in flight is being cut off by the close / reload.
      if (!tasksRef.current.some((t) => t.kind === "request")) return;
      tasksRef.current = markClosed(tasksRef.current, sessionRef.current, Date.now());
      saveTasks(tasksRef.current);
    };
    const onShow = (ev: PageTransitionEvent) => {
      // Back from the back/forward cache: the page lives on.
      if (ev.persisted) closingRef.current = false;
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", onShow);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", onShow);
      window.clearTimeout(taskTimer.current);
    };
  }, []);

  // ------------------------------------------------------------ memory

  const commitMemory = useCallback((next: AssistantMemory) => {
    memoryRef.current = next;
    saveMemory(next);
    setMemory(next);
  }, []);

  const archive = useCallback((entry: ArchiveEntry) => {
    archiveEntries.current = [...archiveEntries.current, entry].slice(-MAX_ARCHIVE);
    setArchiveCount(archiveEntries.current.length);
    const write = () => archiveRef.current?.append(entry).catch(() => undefined);
    if (archiveRef.current) void write();
    else void archiveReady.current?.then(write);
  }, []);

  const remember = useCallback(
    (user: string, reply: AssistantReply, via: "grok" | "local", state: AppStateSummary) => {
      const at = Date.now();
      commitMemory(
        recordExchange(memoryRef.current, {
          user,
          reply: reply.reply,
          actions: reply.actions,
          remember: reply.remember,
          at,
          session: sessionRef.current,
          via,
          state: { mode: state.mode, theme: state.theme },
        }),
      );
      archive(
        makeEntry({
          at,
          session: sessionRef.current,
          user,
          reply: reply.reply,
          actions: reply.actions.map(actionLabel),
          via,
        }),
      );
      writeVisit(user);
    },
    [archive, commitMemory, writeVisit],
  );

  const localContext = useCallback(
    () => ({
      lastVisit: lastVisitRef.current,
      scheduledCount: scheduledTasks(tasksRef.current).length,
    }),
    [],
  );

  /** Offline handling: recall questions from the archive, else the command parser. */
  const localReply = useCallback(
    (heard: string, state: AppStateSummary): AssistantReply => {
      const recall = answerRecall(heard, archiveEntries.current, {
        now: Date.now(),
        session: sessionRef.current,
      });
      if (recall) return { reply: recall, actions: [], local: true };
      return parseLocalCommand(heard, state, favoritePrefs(memoryRef.current), localContext());
    },
    [localContext],
  );

  const searchContext = useCallback((query: string): string[] => {
    const lines: string[] = [];
    const visit = continuityNote(lastVisitRef.current);
    if (visit) lines.push(visit);
    const sched = scheduledTasks(tasksRef.current);
    if (sched.length) {
      lines.push(
        `Pending timed changes: ${sched.map((t) => `${t.label} at ${stamp(t.dueAt)}`).join("; ")}.`,
      );
    }
    const hits = searchDocs(query, buildSearchDocs(archiveEntries.current, memoryRef.current), {
      now: Date.now(),
      limit: 4,
    });
    lines.push(...relevantNote(hits));
    return lines;
  }, []);

  const handleUtterance = useCallback(
    async (text: string, resumed?: PendingRequest) => {
      const heard = text.trim();
      const state = optsRef.current.getState();
      const { apiKey: key, model: m } = settingsRef.current;
      const resumedHint = resumed
        ? `Resumed: this request (${hhmm(resumed.createdAt)}) was interrupted when the page closed.`
        : undefined;

      if (!key) {
        const local = localReply(heard, state);
        const notes = await runActions(local.actions);
        remember(heard, local, "local", state);
        const reply = [local.reply, ...notes].join(" ");
        const speakHint = !hintSpoken.current;
        hintSpoken.current = true;
        setCaption({ tone: "reply", text: reply, heard, hint: LOCAL_HINT, via: "local" });
        finish(speakHint ? `${reply} Tip: add a Grok key in settings for smarter replies.` : reply);
        return;
      }

      setPhase("thinking");
      phaseRef.current = "thinking";
      setCaption({ tone: "reply", text: "", heard });
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      // Record the request before sending, so a reload / close mid-flight can be resumed.
      const pending = makeRequest(heard, {
        now: Date.now(),
        session: sessionRef.current,
        attempts: resumed ? resumed.attempts + 1 : 1,
      });
      commitTasks(addTask(tasksRef.current, pending));
      const context = buildMemoryContext(memoryRef.current, {
        now: Date.now(),
        session: sessionRef.current,
        extraLines: searchContext(heard),
      });
      try {
        const result = await askGrok({
          apiKey: key,
          model: m,
          transcript: heard,
          state,
          history: context.history,
          memoryNote: context.note,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        const notes = await runActions(result.actions);
        remember(heard, result, "grok", state);
        const reply = [result.reply, ...notes].join(" ");
        setCaption({
          tone: "reply",
          text: reply,
          heard,
          via: "grok",
          ...(resumedHint ? { hint: resumedHint, label: "Assistant · Grok · resumed" } : {}),
        });
        finish(reply, Boolean(resumed));
      } catch (err) {
        if (controller.signal.aborted || closingRef.current) return;
        const message =
          err instanceof GrokError ? err.message : "Something went wrong talking to Grok.";
        // Keep basic commands (and recall) working when Grok is unreachable.
        const local = localReply(heard, state);
        const recalled = isRecallQuery(heard) && !local.actions.length;
        if (local.actions.length || recalled) {
          const notes = await runActions(local.actions);
          remember(heard, local, "local", state);
          const reply = [local.reply, ...notes].join(" ");
          setCaption({ tone: "error", text: message, heard, hint: `Handled locally: ${reply}` });
          finish(reply, Boolean(resumed));
        } else {
          setCaption({ tone: "error", text: message, heard, hint: resumedHint });
          finish(message, Boolean(resumed));
        }
      } finally {
        // Leave the record in place if the page is closing: the next load resumes it.
        if (!closingRef.current) commitTasks(removeTask(tasksRef.current, pending.id));
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [commitTasks, finish, localReply, remember, runActions, searchContext],
  );

  const handleRef = useRef(handleUtterance);
  handleRef.current = handleUtterance;

  // ------------------------------------------------------------ startup

  /** Runs once, on the first visual snapshot (after the host loaded its prefs). */
  const startup = useCallback(
    async (visual: VisualSnapshot) => {
      const now = Date.now();
      const session = sessionRef.current;
      const prev = loadContinuity();
      if (prev && prev.session !== session) {
        lastVisitRef.current = prev;
        setLastVisit(prev);
      }

      const triage = triageOnLoad(loadTasks(), { now, hasKey: Boolean(loadApiKey()), session });
      commitTasks(triage.remaining);
      armTimer();

      const notes: string[] = [];
      let after = visual;
      if (triage.apply.length) {
        const applyNotes = await runActions(triage.apply.map((t) => t.action));
        for (const t of triage.apply) {
          if (t.action.type === "setMode") after = { ...after, mode: t.action.mode };
          if (t.action.type === "setTheme") after = { ...after, theme: t.action.theme };
          if (t.action.type === "setSensitivity") after = { ...after, sensitivity: t.action.value };
        }
        notes.push(
          `While you were away: switched to ${triage.apply.map((t) => `${t.label} (due ${hhmm(t.dueAt)})`).join(", ")}.`,
          ...applyNotes,
        );
      }
      for (const t of triage.missed) {
        notes.push(
          `Skipped a timed change that was due ${stamp(t.dueAt)} (${t.label}); it was over an hour late.`,
        );
      }
      for (const r of triage.interrupted) {
        notes.push(
          `Your request “${clip(r.utterance)}” (${stamp(r.createdAt)}) was interrupted when the page closed. Ask again if you still want it.`,
        );
      }
      if (triage.upcoming.length) {
        const n = triage.upcoming.length;
        notes.push(
          `${n === 1 ? "1 timed change is" : `${n} timed changes are`} still scheduled: ${triage.upcoming.map((t) => `${t.label} at ${hhmm(t.dueAt)}`).join(", ")}.`,
        );
      }

      const welcome = lastVisitRef.current ? welcomeMessage(lastVisitRef.current, after) : null;
      if (welcome || notes.length) {
        setCaption({
          tone: "reply",
          text: welcome ?? notes[0]!,
          hint: (welcome ? notes : notes.slice(1)).join(" ") || undefined,
          via: "system",
          label: welcome ? "Welcome back" : "Assistant · background",
        });
        holdCaption(STARTUP_CAPTION_HOLD_MS);
      }
      // Browsers block speech without a user gesture: speak on the first interaction.
      if (welcome) welcomeSpeech.current = { text: welcome, until: now + WELCOME_SPEAK_WINDOW_MS };

      if (triage.retry) {
        const r = triage.retry;
        void handleRef.current(r.utterance, r);
      }
    },
    [armTimer, commitTasks, holdCaption, runActions],
  );

  /** Host reports the look (mode/theme/sensitivity) whenever it changes. */
  const noteVisual = useCallback(
    (visual: VisualSnapshot) => {
      const prev = visualRef.current;
      visualRef.current = visual;
      if (!startedRef.current) {
        startedRef.current = true;
        void startup(visual);
        return;
      }
      if (prev && !sameSnapshot(prev, visual)) writeVisit();
    },
    [startup, writeVisit],
  );

  useEffect(() => {
    const onInteract = (ev: Event) => {
      const w = welcomeSpeech.current;
      if (!w) return;
      if (ev instanceof KeyboardEvent && (ev.code === "KeyV" || ev.code === "KeyM")) {
        welcomeSpeech.current = null;
        return;
      }
      welcomeSpeech.current = null;
      if (Date.now() > w.until || settingsRef.current.muted || !speechSupport().synthesis) return;
      if (phaseRef.current !== "idle") return;
      speak(w.text, () => undefined);
    };
    window.addEventListener("pointerdown", onInteract);
    window.addEventListener("keydown", onInteract);
    return () => {
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("keydown", onInteract);
    };
  }, []);

  // ------------------------------------------------------------ push-to-talk

  const ensurePtt = useCallback(() => {
    if (pttRef.current) return pttRef.current;
    pttRef.current = new PushToTalk({
      onInterim: (t) => {
        setTranscript(t);
      },
      onFinal: (t) => {
        heardRef.current = true;
        setTranscript(t);
        void handleRef.current(t);
      },
      onError: (message) => {
        setCaption({ tone: "error", text: message });
        holdCaption();
      },
      onEnd: () => {
        if (!heardRef.current && phaseRef.current === "listening") {
          setPhase("idle");
          phaseRef.current = "idle";
          optsRef.current.onDuck(false);
          holdCaption();
        }
        optsRef.current.onListenEnd();
      },
    });
    return pttRef.current;
  }, [holdCaption]);

  const startListening = useCallback(() => {
    welcomeSpeech.current = null;
    if (!speechSupport().recognition) {
      setCaption({
        tone: "error",
        text: "Voice input isn't supported in this browser. Try Chrome, Edge, or Safari.",
      });
      holdCaption();
      return;
    }
    const ptt = ensurePtt();
    if (ptt.listening) return;
    optsRef.current.onGesture();
    genRef.current += 1;
    abortRef.current?.abort();
    stopSpeaking();
    heardRef.current = false;
    setTranscript("");
    setCaption(null);
    window.clearTimeout(hideTimer.current);
    setCaptionVisible(true);
    if (ptt.start()) {
      setPhase("listening");
      phaseRef.current = "listening";
      optsRef.current.onDuck(true);
    } else {
      setCaption({ tone: "error", text: "Couldn't start listening. Try again." });
      holdCaption();
    }
  }, [ensurePtt, holdCaption]);

  const stopListening = useCallback(() => {
    pttRef.current?.stop();
  }, []);

  useEffect(() => {
    return () => {
      pttRef.current?.cancel();
      abortRef.current?.abort();
      window.clearTimeout(hideTimer.current);
      stopSpeaking();
    };
  }, []);

  const saveKey = useCallback((key: string) => {
    saveApiKey(key);
    setApiKeyState(loadApiKey());
  }, []);

  const removeKey = useCallback(() => {
    clearApiKey();
    setApiKeyState("");
  }, []);

  // ------------------------------------------------------------ forgetting

  /**
   * "Forget history": wipe transcripts, digests, lessons, preferences, the
   * searchable archive, every background task (interrupted requests and timed
   * changes) and the continuity record (last visit / last ask / last look).
   */
  const forgetHistory = useCallback(() => {
    const next = forgetEverything();
    memoryRef.current = next;
    setMemory(next);
    archiveEntries.current = [];
    setArchiveCount(0);
    void wipeArchive(archiveRef.current);
    commitTasks([]);
    armTimer();
    clearContinuity();
    visitRef.current = null;
    lastVisitRef.current = null;
    setLastVisit(null);
    welcomeSpeech.current = null;
  }, [armTimer, commitTasks]);

  /**
   * "Forget all hardship, but keep the lessons.": drop raw logs — transcripts,
   * digests, the archive, interrupted-request records and the last-ask text —
   * but keep lessons, preferences, the last look (mode/theme/sensitivity) and
   * pending timed changes (future intent, stored as labels, not transcripts).
   */
  const forgetHardshipKeepLessons = useCallback(() => {
    commitMemory(forgetHardship(memoryRef.current));
    archiveEntries.current = [];
    setArchiveCount(0);
    void wipeArchive(archiveRef.current);
    commitTasks(forgetRequestRecords(tasksRef.current));
    const stored = forgetContinuityHardship(loadContinuity());
    if (stored) saveContinuity(stored);
    visitRef.current = forgetContinuityHardship(visitRef.current);
    lastVisitRef.current = forgetContinuityHardship(lastVisitRef.current);
    setLastVisit(lastVisitRef.current);
    welcomeSpeech.current = null;
  }, [commitMemory, commitTasks]);

  const cancelTask = useCallback(
    (id: string) => {
      commitTasks(removeTask(tasksRef.current, id));
      armTimer();
    },
    [armTimer, commitTasks],
  );

  /** Settings search box: same ranking as the pre-request search. */
  const searchHistory = useCallback(
    (query: string): SearchHit[] =>
      searchDocs(query, buildSearchDocs(archiveEntries.current, memoryRef.current), {
        now: Date.now(),
        limit: 6,
        minScore: 0.5,
      }),
    [],
  );

  const setModel = useCallback((next: string) => {
    setModelState(next.trim() || DEFAULT_ASSISTANT_PREFS.model);
  }, []);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      if (!m) stopSpeaking();
      return !m;
    });
  }, []);

  const dismiss = useCallback(() => {
    window.clearTimeout(hideTimer.current);
    setCaptionVisible(false);
  }, []);

  return {
    support,
    phase,
    transcript,
    caption,
    captionVisible,
    apiKey,
    model,
    muted,
    startListening,
    stopListening,
    saveKey,
    removeKey,
    memoryCounts: memoryCounts(memory),
    lessons: memory.lessons,
    archiveCount,
    archiveKind,
    scheduled: scheduledTasks(tasks) as ScheduledTask[],
    lastVisitSummary: lastVisit ? describeSnapshot(lastVisit.visual) : null,
    noteVisual,
    cancelTask,
    searchHistory,
    forgetHistory,
    forgetHardshipKeepLessons,
    setModel,
    toggleMute,
    dismiss,
  };
}

export type VoiceAssistant = ReturnType<typeof useVoiceAssistant>;
