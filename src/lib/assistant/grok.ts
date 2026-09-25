import type { ThemeId, VizMode } from "../visualizer/types.ts";
import { sanitizeSchedulable } from "./tasks.ts";
import {
  clampDelaySeconds,
  clampSensitivity,
  SCHEDULE_MAX_SECONDS,
  SCHEDULE_MIN_SECONDS,
  SENSITIVITY_MAX,
  SENSITIVITY_MIN,
  type AppStateSummary,
  type AssistantAction,
  type AssistantReply,
  type ChatTurn,
} from "./types.ts";

export const XAI_CHAT_URL = "https://api.x.ai/v1/chat/completions";
/** Verbatim turns sent per request (matches the stored memory window). */
export const HISTORY_TURNS = 12;
const TIMEOUT_MS = 25_000;

const MODES: VizMode[] = ["bars", "orbit", "wave"];
const THEMES: ThemeId[] = ["aurora", "ember", "tide", "frost"];

export const SYSTEM_PROMPT = `You are the voice assistant inside AURA, a full-screen music visualizer. The user speaks to you by holding a key; your reply is read aloud, so keep it to one or two short, natural sentences (under 40 words). No markdown, no emoji, no lists.

What AURA can do (and the only actions you may return):
- setMode: "bars" (spectrum bars — best for punchy, bass-heavy or rhythmic music), "orbit" (radial ring — good all-rounder, ambient, vocals), "wave" (oscilloscope line — calm, sparse, melodic, spoken word).
- setTheme: "aurora" (cool mint/teal), "ember" (warm orange/red), "tide" (deep blue), "frost" (pale icy white-blue).
- setSensitivity: number ${SENSITIVITY_MIN}–${SENSITIVITY_MAX} (1 is default; raise for quiet sources, lower when the visuals clip or look frantic).
- toggleFullscreen.
- play / pause: only for an uploaded track or the ambient pulse; the microphone is always live.
- setSource: "mic" or "pulse". You cannot open an uploaded file yourself; tell the user to tap Upload in the dock.
- schedule: run one setMode / setTheme / setSensitivity / play / pause later, after delaySeconds (${SCHEDULE_MIN_SECONDS}–${SCHEDULE_MAX_SECONDS}). E.g. "switch to frost in 10 minutes" → {"type":"schedule","delaySeconds":600,"action":{"type":"setTheme","theme":"frost"}}. Use one schedule action per change; don't also apply it now. Timed changes survive reloads.
- cancelScheduled: cancel every pending timed change.
- restoreLastSession: bring back the mode, theme and sensitivity from the user's previous visit ("restore last time", "pick up where I left off"). AURA fills in the values itself.

Each request includes the current app state and a summary of the live audio (level, bass/mid/treble 0–1, character, trend, rough tempo). Rules:
- Confirm what you understood, say what you changed and briefly why. You may comment on the audio when relevant (e.g. "It's bass-heavy, so I switched to Bars").
- Only return actions that change something; never repeat the current state.
- If the request is ambiguous or you are unsure, ask one short clarifying question and return no actions.
- If the user asks about something outside AURA, answer very briefly and steer back.
- You may be given memory from earlier sessions (preferences, lessons, digests, timestamped turns, the last visit, pending timed changes, and "Relevant past context" found by a local search of the full history for this request). Use it for requests like "like last time" or "what did I ask yesterday?"; quote dates when recalling.
- "remember": usually empty. Add 0–2 short, durable lessons only when you learn something worth keeping across sessions (a preference, dislike, tone preference, recurring goal), e.g. "Prefers Ember for late-night listening". Third person, under 15 words, no transient requests.
- Respond only with the JSON object required by the schema.`;

const schedulableSchemas = [
  {
    type: "object",
    properties: {
      type: { type: "string", const: "setMode" },
      mode: { type: "string", enum: MODES },
    },
    required: ["type", "mode"],
    additionalProperties: false,
  },
  {
    type: "object",
    properties: {
      type: { type: "string", const: "setTheme" },
      theme: { type: "string", enum: THEMES },
    },
    required: ["type", "theme"],
    additionalProperties: false,
  },
  {
    type: "object",
    properties: {
      type: { type: "string", const: "setSensitivity" },
      value: { type: "number", minimum: SENSITIVITY_MIN, maximum: SENSITIVITY_MAX },
    },
    required: ["type", "value"],
    additionalProperties: false,
  },
  ...(["play", "pause"] as const).map((type) => ({
    type: "object",
    properties: { type: { type: "string", const: type } },
    required: ["type"],
    additionalProperties: false,
  })),
];

const actionSchemas = [
  ...schedulableSchemas,
  ...(["toggleFullscreen", "restoreLastSession", "cancelScheduled"] as const).map((type) => ({
    type: "object",
    properties: { type: { type: "string", const: type } },
    required: ["type"],
    additionalProperties: false,
  })),
  {
    type: "object",
    properties: {
      type: { type: "string", const: "schedule" },
      delaySeconds: {
        type: "number",
        minimum: SCHEDULE_MIN_SECONDS,
        maximum: SCHEDULE_MAX_SECONDS,
      },
      action: { anyOf: schedulableSchemas },
    },
    required: ["type", "delaySeconds", "action"],
    additionalProperties: false,
  },
  {
    type: "object",
    properties: {
      type: { type: "string", const: "setSource" },
      source: { type: "string", enum: ["mic", "pulse"] },
    },
    required: ["type", "source"],
    additionalProperties: false,
  },
];

export const RESPONSE_SCHEMA = {
  type: "object",
  properties: {
    reply: {
      type: "string",
      description:
        "Short spoken reply: what you understood, what you changed and why, or a clarifying question.",
    },
    actions: {
      type: "array",
      description: "App changes to apply, in order. Empty when asking a question.",
      items: { anyOf: actionSchemas },
      maxItems: 6,
    },
    remember: {
      type: "array",
      description: "0–2 durable lessons about the user to keep across sessions. Usually empty.",
      items: { type: "string", maxLength: 140 },
      maxItems: 2,
    },
  },
  required: ["reply", "actions", "remember"],
  additionalProperties: false,
} as const;

/** Models that accept `reasoning_effort`; kept low so voice replies feel snappy. */
function supportsReasoningEffort(model: string): boolean {
  return /^grok-4\.(5|6|7)\b|^grok-3-mini\b/.test(model);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function describeState(state: AppStateSummary): Record<string, unknown> {
  return {
    mode: state.mode,
    theme: state.theme,
    sensitivity: round2(state.sensitivity),
    source: state.source,
    playing: state.playing,
    fullscreen: state.fullscreen,
    track: state.trackTitle,
    audio: state.audio
      ? {
          level: round2(state.audio.level),
          bass: round2(state.audio.bass),
          mid: round2(state.audio.mid),
          treble: round2(state.audio.treble),
          character: state.audio.character,
          trend: state.audio.trend,
          tempoBpm: state.audio.tempoBpm,
        }
      : null,
  };
}

export type GrokRequest = {
  url: string;
  init: RequestInit & { headers: Record<string, string>; body: string };
};

export function buildGrokRequest(opts: {
  apiKey: string;
  model: string;
  transcript: string;
  state: AppStateSummary;
  history: ChatTurn[];
  /** Compact cross-session memory block (see memory.ts), sent as a second system message. */
  memoryNote?: string;
}): GrokRequest {
  const model = opts.model.trim();
  const history = opts.history.slice(-HISTORY_TURNS);
  const user = `App state: ${JSON.stringify(describeState(opts.state))}\nUser said: "${opts.transcript.trim()}"`;
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      ...(opts.memoryNote ? [{ role: "system", content: opts.memoryNote }] : []),
      ...history.map((t) => ({ role: t.role, content: t.content })),
      { role: "user", content: user },
    ],
    response_format: {
      type: "json_schema",
      json_schema: { name: "aura_assistant_reply", strict: true, schema: RESPONSE_SCHEMA },
    },
    temperature: 0.4,
    max_tokens: 1200,
    stream: false,
  };
  if (supportsReasoningEffort(model)) body.reasoning_effort = "low";
  return {
    url: XAI_CHAT_URL,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${opts.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
    },
  };
}

export type GrokErrorKind =
  "no-key" | "auth" | "rate-limit" | "model" | "network" | "timeout" | "server" | "bad-response";

export class GrokError extends Error {
  readonly kind: GrokErrorKind;
  readonly status?: number;
  constructor(kind: GrokErrorKind, message: string, status?: number) {
    super(message);
    this.name = "GrokError";
    this.kind = kind;
    this.status = status;
  }
}

function sanitizeAction(raw: unknown): AssistantAction | null {
  if (!raw || typeof raw !== "object") return null;
  const a = raw as Record<string, unknown>;
  switch (a.type) {
    case "setMode":
      return MODES.includes(a.mode as VizMode)
        ? { type: "setMode", mode: a.mode as VizMode }
        : null;
    case "setTheme":
      return THEMES.includes(a.theme as ThemeId)
        ? { type: "setTheme", theme: a.theme as ThemeId }
        : null;
    case "setSensitivity": {
      const v = typeof a.value === "string" ? Number(a.value) : a.value;
      return typeof v === "number" && Number.isFinite(v)
        ? { type: "setSensitivity", value: clampSensitivity(v) }
        : null;
    }
    case "toggleFullscreen":
    case "play":
    case "pause":
    case "restoreLastSession":
    case "cancelScheduled":
      return { type: a.type };
    case "schedule": {
      const inner = sanitizeSchedulable(a.action);
      const d = typeof a.delaySeconds === "string" ? Number(a.delaySeconds) : a.delaySeconds;
      if (!inner || typeof d !== "number" || !Number.isFinite(d) || d <= 0) return null;
      return { type: "schedule", delaySeconds: clampDelaySeconds(d), action: inner };
    }
    case "setSource":
      return a.source === "mic" || a.source === "pulse"
        ? { type: "setSource", source: a.source }
        : null;
    default:
      return null;
  }
}

function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/);
  const candidate = fenced ? fenced[1]! : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf("{");
    const end = candidate.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(candidate.slice(start, end + 1));
    throw new Error("not json");
  }
}

/** Turn a chat-completions response body into a reply + validated actions. */
export function parseGrokResponse(body: unknown): AssistantReply {
  const choice = (body as { choices?: { message?: Record<string, unknown> }[] } | null)
    ?.choices?.[0];
  const message = choice?.message;
  if (!message) throw new GrokError("bad-response", "Grok sent back an empty response.");

  if (typeof message.refusal === "string" && message.refusal) {
    return { reply: message.refusal, actions: [] };
  }

  // Tolerate a tool-call style answer too, in case a model prefers it.
  const toolCalls = message.tool_calls as { function?: { arguments?: string } }[] | undefined;
  const content =
    typeof message.content === "string" && message.content.trim()
      ? message.content
      : (toolCalls?.[0]?.function?.arguments ?? "");
  if (!content.trim()) throw new GrokError("bad-response", "Grok sent back an empty response.");

  let parsed: unknown;
  try {
    parsed = extractJson(content);
  } catch {
    // Plain text still makes a usable spoken reply.
    return { reply: content.trim().slice(0, 400), actions: [] };
  }
  const obj = (parsed ?? {}) as { reply?: unknown; actions?: unknown; remember?: unknown };
  const reply = typeof obj.reply === "string" ? obj.reply.trim() : "";
  const actions = Array.isArray(obj.actions)
    ? obj.actions.map(sanitizeAction).filter((a): a is AssistantAction => a !== null)
    : [];
  if (!reply && actions.length === 0) {
    throw new GrokError("bad-response", "Grok's reply didn't match the expected format.");
  }
  const remember = Array.isArray(obj.remember)
    ? obj.remember
        .filter((r): r is string => typeof r === "string" && r.trim().length > 0)
        .map((r) => r.trim().slice(0, 140))
        .slice(0, 2)
    : [];
  return { reply: reply || "Done.", actions, ...(remember.length ? { remember } : {}) };
}

function apiErrorText(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  const b = body as { error?: unknown; message?: unknown; code?: unknown };
  if (typeof b.error === "string") return b.error;
  if (b.error && typeof b.error === "object") {
    const m = (b.error as { message?: unknown }).message;
    if (typeof m === "string") return m;
  }
  if (typeof b.message === "string") return b.message;
  return "";
}

export function classifyHttpError(status: number, body: unknown): GrokError {
  const text = apiErrorText(body);
  const lower = text.toLowerCase();
  if (status === 401 || status === 403 || /api key|unauthori[sz]ed|permission/.test(lower)) {
    return new GrokError(
      "auth",
      "Grok rejected the API key. Check it in assistant settings (keys start with “xai-”).",
      status,
    );
  }
  if (status === 429) {
    return new GrokError(
      "rate-limit",
      "Grok is rate-limiting this key (or credits ran out). Wait a moment and try again.",
      status,
    );
  }
  if (status === 404 || /model/.test(lower)) {
    return new GrokError(
      "model",
      `Grok couldn't use that model${text ? `: ${text}` : ""}. Check the model name in settings.`,
      status,
    );
  }
  if (status >= 500) {
    return new GrokError(
      "server",
      `xAI is having trouble right now (${status}). Try again shortly.`,
      status,
    );
  }
  return new GrokError(
    "bad-response",
    `Grok request failed (${status})${text ? `: ${text}` : ""}.`,
    status,
  );
}

export async function askGrok(opts: {
  apiKey: string;
  model: string;
  transcript: string;
  state: AppStateSummary;
  history: ChatTurn[];
  memoryNote?: string;
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}): Promise<AssistantReply> {
  if (!opts.apiKey.trim()) {
    throw new GrokError("no-key", "Add your xAI API key in assistant settings to use Grok.");
  }
  const doFetch = opts.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const req = buildGrokRequest(opts);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener("abort", onAbort);

  let res: Response;
  try {
    res = await doFetch(req.url, { ...req.init, signal: controller.signal });
  } catch (err) {
    if (controller.signal.aborted && !opts.signal?.aborted) {
      throw new GrokError("timeout", "Grok took too long to answer. Try again.");
    }
    if (opts.signal?.aborted) throw err;
    throw new GrokError(
      "network",
      "Couldn't reach xAI. Check your connection (an ad blocker or network policy may also be blocking api.x.ai).",
    );
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }

  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  if (!res.ok) throw classifyHttpError(res.status, body);
  return parseGrokResponse(body);
}
