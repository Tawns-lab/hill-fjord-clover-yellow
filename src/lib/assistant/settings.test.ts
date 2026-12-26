import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  ASSISTANT_PREFS_KEY,
  clearApiKey,
  DEFAULT_GROK_MODEL,
  loadApiKey,
  loadAssistantPrefs,
  maskKey,
  saveApiKey,
  saveAssistantPrefs,
  XAI_KEY_STORAGE,
} from "./settings.ts";

function memoryStore() {
  const m = new Map<string, string>();
  return {
    map: m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe("assistant settings", () => {
  it("saves, loads, and clears the key under its own storage entry", () => {
    const s = memoryStore();
    assert.equal(loadApiKey(s), "");
    saveApiKey("  xai-secret-1234  ", s);
    assert.equal(s.map.get(XAI_KEY_STORAGE), "xai-secret-1234");
    assert.equal(loadApiKey(s), "xai-secret-1234");
    clearApiKey(s);
    assert.equal(s.map.has(XAI_KEY_STORAGE), false);
    saveApiKey("x", s);
    saveApiKey("   ", s);
    assert.equal(s.map.has(XAI_KEY_STORAGE), false, "blank save removes the key");
  });

  it("keeps the key out of the prefs blob", () => {
    const s = memoryStore();
    saveApiKey("xai-secret", s);
    saveAssistantPrefs({ model: "grok-4.7", muted: true }, s);
    assert.doesNotMatch(s.map.get(ASSISTANT_PREFS_KEY)!, /secret/);
    assert.deepEqual(loadAssistantPrefs(s), { model: "grok-4.7", muted: true });
  });

  it("falls back to defaults on bad prefs", () => {
    const s = memoryStore();
    s.setItem(ASSISTANT_PREFS_KEY, "{not json");
    assert.equal(loadAssistantPrefs(s).model, DEFAULT_GROK_MODEL);
    s.setItem(ASSISTANT_PREFS_KEY, JSON.stringify({ model: "  ", muted: "yes" }));
    assert.deepEqual(loadAssistantPrefs(s), { model: DEFAULT_GROK_MODEL, muted: false });
  });

  it("masks keys for display", () => {
    assert.equal(maskKey("xai-abcdefgh1234"), "xai-…1234");
    assert.equal(maskKey("short"), "••••");
    assert.equal(maskKey(""), "");
  });
});
