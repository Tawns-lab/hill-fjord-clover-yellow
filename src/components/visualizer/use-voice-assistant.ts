import { useCallback, useEffect, useRef, useState } from "react";
import { askGrok, GrokError } from "@/lib/assistant/grok";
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
  type AssistantMemory,
} from "@/lib/assistant/memory";
import { PushToTalk, speak, speechSupport, stopSpeaking } from "@/lib/assistant/speech";
import type { AppStateSummary, AssistantAction, AssistantReply } from "@/lib/assistant/types";

export type AssistantPhase = "idle" | "listening" | "thinking" | "speaking";

export type AssistantCaption = {
  tone: "reply" | "error";
  text: string;
  /** What the user said, echoed above the reply. */
  heard?: string;
  hint?: string;
  via?: "grok" | "local";
};

type Options = {
  getState: () => AppStateSummary;
  /** Apply one action; resolve with a note when it could not be applied. */
  apply: (action: AssistantAction) => Promise<string | null>;
  /** Called on key/button down, inside the user gesture. */
  onGesture: () => void;
  onDuck: (on: boolean) => void;
  /** Called after listening ends so the host can re-check the visualizer mic. */
  onListenEnd: () => void;
};

const CAPTION_HOLD_MS = 6500;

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
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveAssistantPrefs({ model, muted });
  }, [model, muted, ready]);

  const holdCaption = useCallback(() => {
    window.clearTimeout(hideTimer.current);
    setCaptionVisible(true);
    hideTimer.current = window.setTimeout(() => {
      if (phaseRef.current === "idle") setCaptionVisible(false);
    }, CAPTION_HOLD_MS);
  }, []);

  const finish = useCallback(
    (reply: string) => {
      const gen = genRef.current;
      const done = () => {
        if (gen !== genRef.current) return;
        setPhase("idle");
        phaseRef.current = "idle";
        optsRef.current.onDuck(false);
        holdCaption();
      };
      if (settingsRef.current.muted || !speechSupport().synthesis) {
        done();
        return;
      }
      setPhase("speaking");
      phaseRef.current = "speaking";
      speak(reply, done);
    },
    [holdCaption],
  );

  const runActions = useCallback(async (actions: AssistantAction[]) => {
    const notes: string[] = [];
    for (const action of actions) {
      const note = await optsRef.current.apply(action);
      if (note) notes.push(note);
    }
    return notes;
  }, []);

  const commitMemory = useCallback((next: AssistantMemory) => {
    memoryRef.current = next;
    saveMemory(next);
    setMemory(next);
  }, []);

  const remember = useCallback(
    (user: string, reply: AssistantReply, via: "grok" | "local", state: AppStateSummary) => {
      commitMemory(
        recordExchange(memoryRef.current, {
          user,
          reply: reply.reply,
          actions: reply.actions,
          remember: reply.remember,
          at: Date.now(),
          session: sessionRef.current,
          via,
          state: { mode: state.mode, theme: state.theme },
        }),
      );
    },
    [commitMemory],
  );

  const handleUtterance = useCallback(
    async (text: string) => {
      const heard = text.trim();
      const state = optsRef.current.getState();
      const { apiKey: key, model: m } = settingsRef.current;

      if (!key) {
        const local = parseLocalCommand(heard, state, favoritePrefs(memoryRef.current));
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
      const context = buildMemoryContext(memoryRef.current, {
        now: Date.now(),
        session: sessionRef.current,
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
        setCaption({ tone: "reply", text: reply, heard, via: "grok" });
        finish(reply);
      } catch (err) {
        if (controller.signal.aborted) return;
        const message =
          err instanceof GrokError ? err.message : "Something went wrong talking to Grok.";
        // Keep basic commands working when Grok is unreachable.
        const local = parseLocalCommand(heard, state, favoritePrefs(memoryRef.current));
        if (local.actions.length) {
          const notes = await runActions(local.actions);
          remember(heard, local, "local", state);
          const reply = [local.reply, ...notes].join(" ");
          setCaption({ tone: "error", text: message, heard, hint: `Handled locally: ${reply}` });
          finish(reply);
        } else {
          setCaption({ tone: "error", text: message, heard });
          finish(message);
        }
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [finish, remember, runActions],
  );

  const handleRef = useRef(handleUtterance);
  handleRef.current = handleUtterance;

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

  /** "Forget history": wipe transcripts, session digests, lessons, and preferences. */
  const forgetHistory = useCallback(() => {
    const next = forgetEverything();
    memoryRef.current = next;
    setMemory(next);
  }, []);

  /** "Forget all hardship, but keep the lessons.": drop raw logs, keep distilled lessons. */
  const forgetHardshipKeepLessons = useCallback(() => {
    commitMemory(forgetHardship(memoryRef.current));
  }, [commitMemory]);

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
    forgetHistory,
    forgetHardshipKeepLessons,
    setModel,
    toggleMute,
    dismiss,
  };
}

export type VoiceAssistant = ReturnType<typeof useVoiceAssistant>;
