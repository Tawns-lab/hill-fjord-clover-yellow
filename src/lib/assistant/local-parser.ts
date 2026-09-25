import type { ThemeId, VizMode } from "../visualizer/types.ts";
import type { FavoritePrefs } from "./memory.ts";
import {
  clampSensitivity,
  type AppStateSummary,
  type AssistantAction,
  type AssistantReply,
} from "./types.ts";

export const LOCAL_HINT =
  "Add a Grok key in assistant settings for smarter, conversational replies.";

const MODE_WORDS: [RegExp, VizMode][] = [
  [/\b(bars?|bar graph|equali[sz]er|spectrum)\b/, "bars"],
  [/\b(orbit|circle|circular|ring|radial)\b/, "orbit"],
  [/\b(wave|waves|waveform|oscilloscope|line)\b/, "wave"],
];

const THEME_WORDS: [RegExp, ThemeId][] = [
  [/\b(aurora|green|teal|northern lights?)\b/, "aurora"],
  [/\b(ember|embers|fire|warm|orange|red|amber)\b/, "ember"],
  [/\b(tide|ocean|sea|blue|navy)\b/, "tide"],
  [/\b(frost|ice|icy|cold|white|snow)\b/, "frost"],
];

const MODE_LABEL: Record<VizMode, string> = { bars: "Bars", orbit: "Orbit", wave: "Wave" };
const THEME_LABEL: Record<ThemeId, string> = {
  aurora: "Aurora",
  ember: "Ember",
  tide: "Tide",
  frost: "Frost",
};

const NUMBER_WORDS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  half: 0.5,
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/full[\s-]+screen/g, "fullscreen")
    .replace(/[^\p{L}\p{N}.\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function parseSensitivity(t: string, current: number): number | null {
  if (!/\b(sensitiv\w*|sense|gain|reactive|reactivity|responsive)\b/.test(t)) {
    if (/\b(more|extra) (intense|reactive|jumpy)\b/.test(t)) return current + 0.3;
    if (/\b(calmer|calm down|less (intense|jumpy|reactive)|chill)\b/.test(t)) return current - 0.3;
    return null;
  }
  const num = t.match(/\b(\d+(?:\.\d+)?)\b/);
  if (num) {
    const n = Number(num[1]);
    // "sensitivity 150" / "150 percent" → 1.5
    return n > 3 ? n / 100 : n;
  }
  for (const [word, value] of Object.entries(NUMBER_WORDS)) {
    if (new RegExp(`\\b(to|at) ${word}\\b`).test(t)) return value;
  }
  if (/\b(max|maximum|all the way up|highest)\b/.test(t)) return 2.4;
  if (/\b(min|minimum|lowest|all the way down)\b/.test(t)) return 0.4;
  if (/\b(reset|default|normal)\b/.test(t)) return 1;
  if (/\b(less|lower|decrease|reduce|down|drop|turn down|softer)\b/.test(t)) return current - 0.3;
  if (/\b(more|higher|increase|raise|up|boost|turn up|bump)\b/.test(t)) return current + 0.3;
  return null;
}

/**
 * Offline command parser used when no Grok key is set (or as a fallback).
 * Returns a short confirmation and the actions to apply, or a nudge when
 * nothing matched.
 */
export function parseLocalCommand(
  transcript: string,
  state: AppStateSummary,
  favorites?: FavoritePrefs | null,
): AssistantReply {
  const t = normalize(transcript);
  const actions: AssistantAction[] = [];
  const said: string[] = [];

  // Remembered preferences from earlier sessions: "my usual", "like last time".
  if (/\b(usual|last time|my favou?rites?|as before|same as before)\b/.test(t)) {
    const fav = favorites ?? { mode: null, theme: null, sensitivity: null };
    const onlyTheme = /\b(theme|colou?rs?|palette)\b/.test(t) && !/\b(mode|view)\b/.test(t);
    const onlyMode = /\b(mode|view)\b/.test(t) && !/\b(theme|colou?rs?|palette)\b/.test(t);
    if (fav.mode && !onlyTheme && fav.mode !== state.mode) {
      actions.push({ type: "setMode", mode: fav.mode });
      said.push(`${MODE_LABEL[fav.mode]} mode`);
    }
    if (fav.theme && !onlyMode && fav.theme !== state.theme) {
      actions.push({ type: "setTheme", theme: fav.theme });
      said.push(`${THEME_LABEL[fav.theme]} theme`);
    }
    if (
      fav.sensitivity !== null &&
      !onlyMode &&
      !onlyTheme &&
      Math.abs(fav.sensitivity - state.sensitivity) > 0.001
    ) {
      actions.push({ type: "setSensitivity", value: clampSensitivity(fav.sensitivity) });
      said.push(`sensitivity ${fav.sensitivity.toFixed(1)}`);
    }
    if (!fav.mode && !fav.theme && fav.sensitivity === null) {
      return {
        reply: "I don't have any saved preferences yet. Pick a mode or theme and I'll remember it.",
        actions,
        local: true,
      };
    }
    const sentence = said.length
      ? `Back to your usual: ${said.join(", ")}.`
      : "You're already on your usual setup.";
    return { reply: sentence, actions, local: true };
  }

  if (!t) {
    return { reply: "I didn't hear anything. Hold V and try again.", actions, local: true };
  }

  if (/\b(help|what can you do|commands)\b/.test(t)) {
    return {
      reply:
        "Try: orbit, bars, or wave. Ember, tide, frost, or aurora theme. More or less sensitive. Fullscreen. Play or pause. Microphone or ambient.",
      actions,
      local: true,
    };
  }

  // Source first — "use the microphone" should not also match a mode word.
  if (/\b(microphone|mic|listen to me|listen to the room)\b/.test(t) && !/\bsensitiv/.test(t)) {
    if (state.source !== "mic") {
      actions.push({ type: "setSource", source: "mic" });
      said.push("switching to the microphone");
    } else said.push("already on the microphone");
  } else if (/\b(ambient|pulse|generated|tone)\b/.test(t)) {
    if (state.source !== "pulse") {
      actions.push({ type: "setSource", source: "pulse" });
      said.push("starting the ambient pulse");
    } else said.push("the ambient pulse is already on");
  } else if (
    /\b(upload|file|track|song)\b/.test(t) &&
    /\b(upload|open|load|choose|pick)\b/.test(t)
  ) {
    said.push("tap the upload button in the dock to pick a track");
  }

  const modeHit = MODE_WORDS.find(([re]) => re.test(t));
  if (modeHit) {
    const mode = modeHit[1];
    if (mode !== state.mode) {
      actions.push({ type: "setMode", mode });
      said.push(`${MODE_LABEL[mode]} mode`);
    } else said.push(`already in ${MODE_LABEL[mode]}`);
  } else if (/\bnext (mode|view|visual)\b/.test(t)) {
    const order: VizMode[] = ["bars", "orbit", "wave"];
    const mode = order[(order.indexOf(state.mode) + 1) % order.length]!;
    actions.push({ type: "setMode", mode });
    said.push(`${MODE_LABEL[mode]} mode`);
  }

  const themeHit = THEME_WORDS.find(([re]) => re.test(t));
  if (themeHit) {
    const theme = themeHit[1];
    if (theme !== state.theme) {
      actions.push({ type: "setTheme", theme });
      said.push(`${THEME_LABEL[theme]} theme`);
    } else said.push(`already on ${THEME_LABEL[theme]}`);
  } else if (/\bnext (theme|color|colour|palette)\b/.test(t)) {
    const order: ThemeId[] = ["aurora", "ember", "tide", "frost"];
    const theme = order[(order.indexOf(state.theme) + 1) % order.length]!;
    actions.push({ type: "setTheme", theme });
    said.push(`${THEME_LABEL[theme]} theme`);
  }

  const sense = parseSensitivity(t, state.sensitivity);
  if (sense !== null) {
    const value = clampSensitivity(sense);
    if (Math.abs(value - state.sensitivity) > 0.001) {
      actions.push({ type: "setSensitivity", value });
      said.push(`sensitivity ${value.toFixed(1)}`);
    } else said.push(`sensitivity is already ${value.toFixed(1)}`);
  }

  if (/\bfullscreen\b/.test(t) || /\b(go big|maximi[sz]e)\b/.test(t)) {
    const exit = /\b(exit|leave|close|quit|out of|no|stop|minimi[sz]e)\b/.test(t);
    if (exit ? state.fullscreen : !state.fullscreen) {
      actions.push({ type: "toggleFullscreen" });
      said.push(exit ? "leaving fullscreen" : "going fullscreen");
    } else said.push(exit ? "not in fullscreen" : "already fullscreen");
  }

  const wantsPause = /\b(pause|stop|freeze|hold on|quiet|silence)\b/.test(t);
  const wantsPlay = !wantsPause && /\b(play|resume|unpause|continue)\b/.test(t);
  const switchingSource = actions.some((a) => a.type === "setSource");
  if ((wantsPause || wantsPlay) && !switchingSource) {
    const canTransport = state.source === "file" || state.source === "pulse";
    if (!canTransport) {
      said.push(state.source === "mic" ? "the microphone can't be paused" : "pick a source first");
    } else if (wantsPause && state.playing) {
      actions.push({ type: "pause" });
      said.push("paused");
    } else if (wantsPlay && !state.playing) {
      actions.push({ type: "play" });
      said.push("playing");
    } else said.push(wantsPause ? "already paused" : "already playing");
  }

  if (said.length === 0) {
    return {
      reply: `I didn't catch a command in “${transcript.trim()}”. Try “orbit”, “ember theme”, or “more sensitive”.`,
      actions,
      local: true,
    };
  }

  const sentence = said.join(", ");
  return {
    reply: sentence.charAt(0).toUpperCase() + sentence.slice(1) + ".",
    actions,
    local: true,
  };
}
