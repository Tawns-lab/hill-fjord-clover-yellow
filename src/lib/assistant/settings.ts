export const XAI_KEY_STORAGE = "aura-xai-key";
export const ASSISTANT_PREFS_KEY = "aura-assistant-v1";
/** Grok 4.7 is xAI's current flagship chat model (docs.x.ai/docs/models). */
export const DEFAULT_GROK_MODEL = "grok-4.7";

export type AssistantPrefs = {
  model: string;
  muted: boolean;
};

export const DEFAULT_ASSISTANT_PREFS: AssistantPrefs = {
  model: DEFAULT_GROK_MODEL,
  muted: false,
};

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function storage(): StorageLike | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The key never leaves this browser except in the Authorization header sent to api.x.ai. */
export function loadApiKey(store: StorageLike | null = storage()): string {
  try {
    return store?.getItem(XAI_KEY_STORAGE)?.trim() ?? "";
  } catch {
    return "";
  }
}

export function saveApiKey(key: string, store: StorageLike | null = storage()): void {
  const trimmed = key.trim();
  try {
    if (trimmed) store?.setItem(XAI_KEY_STORAGE, trimmed);
    else store?.removeItem(XAI_KEY_STORAGE);
  } catch {
    /* quota / private mode */
  }
}

export function clearApiKey(store: StorageLike | null = storage()): void {
  try {
    store?.removeItem(XAI_KEY_STORAGE);
  } catch {
    /* private mode */
  }
}

export function loadAssistantPrefs(store: StorageLike | null = storage()): AssistantPrefs {
  try {
    const raw = store?.getItem(ASSISTANT_PREFS_KEY);
    if (!raw) return DEFAULT_ASSISTANT_PREFS;
    const parsed = JSON.parse(raw) as Partial<AssistantPrefs>;
    return {
      model:
        typeof parsed.model === "string" && parsed.model.trim()
          ? parsed.model.trim()
          : DEFAULT_GROK_MODEL,
      muted: parsed.muted === true,
    };
  } catch {
    return DEFAULT_ASSISTANT_PREFS;
  }
}

export function saveAssistantPrefs(
  prefs: AssistantPrefs,
  store: StorageLike | null = storage(),
): void {
  try {
    store?.setItem(ASSISTANT_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* quota / private mode */
  }
}

/** Show only the tail of a stored key, e.g. "xai-…9f2c". */
export function maskKey(key: string): string {
  const k = key.trim();
  if (!k) return "";
  if (k.length <= 8) return "••••";
  return `${k.slice(0, 4)}…${k.slice(-4)}`;
}
