/* Thin wrappers over the Web Speech API (recognition + synthesis). */

type RecognitionAlternative = { transcript: string };
type RecognitionResult = { isFinal: boolean; 0: RecognitionAlternative; length: number };
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> };
type RecognitionErrorEvent = { error: string; message?: string };

export type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: RecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onstart: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type RecognitionCtor = new () => SpeechRecognitionLike;

export function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: RecognitionCtor;
    webkitSpeechRecognition?: RecognitionCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function speechSupport(): { recognition: boolean; synthesis: boolean } {
  return {
    recognition: recognitionCtor() !== null,
    synthesis: typeof window !== "undefined" && "speechSynthesis" in window,
  };
}

export function recognitionErrorMessage(code: string): string | null {
  switch (code) {
    case "no-speech":
      return "I didn't hear anything. Hold V (or the talk button) and speak.";
    case "aborted":
      return null;
    case "audio-capture":
      return "No microphone is available for voice commands.";
    case "not-allowed":
    case "service-not-allowed":
      return "Microphone access for voice commands was blocked. Allow it in the browser to talk to AURA.";
    case "network":
      return "Speech recognition needs a network connection in this browser.";
    case "language-not-supported":
      return "Speech recognition doesn't support this language here.";
    default:
      return "Speech recognition stopped unexpectedly. Try again.";
  }
}

export type ListenHandlers = {
  onInterim: (text: string) => void;
  onFinal: (text: string) => void;
  onError: (message: string) => void;
  onEnd: () => void;
};

/**
 * Push-to-talk session. `start()` on key/button down, `stop()` on release;
 * the final transcript arrives through `onFinal` once the engine flushes.
 * Recognition opens its own capture of the microphone inside the browser,
 * so it never touches (or stops) the visualizer's getUserMedia stream.
 */
export class PushToTalk {
  private rec: SpeechRecognitionLike | null = null;
  private finalText = "";
  private interimText = "";
  private handlers: ListenHandlers;
  private active = false;

  constructor(handlers: ListenHandlers) {
    this.handlers = handlers;
  }

  get listening(): boolean {
    return this.active;
  }

  start(lang = typeof navigator !== "undefined" ? navigator.language : "en-US"): boolean {
    const Ctor = recognitionCtor();
    if (!Ctor || this.active) return false;
    const rec = new Ctor();
    rec.lang = lang || "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    this.finalText = "";
    this.interimText = "";
    rec.onresult = (e) => {
      let interim = "";
      let final = "";
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i]!;
        if (r.isFinal) final += r[0].transcript;
        else interim += r[0].transcript;
      }
      this.finalText = final;
      this.interimText = interim;
      this.handlers.onInterim(`${final}${interim}`.trim());
    };
    rec.onerror = (e) => {
      const msg = recognitionErrorMessage(e.error);
      if (msg && !(e.error === "no-speech" && this.combined())) this.handlers.onError(msg);
    };
    rec.onend = () => {
      const text = this.combined();
      this.active = false;
      this.rec = null;
      if (text) this.handlers.onFinal(text);
      this.handlers.onEnd();
    };
    try {
      rec.start();
    } catch {
      return false;
    }
    this.rec = rec;
    this.active = true;
    return true;
  }

  /** Release: let the engine finish the last phrase, then onend fires. */
  stop(): void {
    try {
      this.rec?.stop();
    } catch {
      /* already stopped */
    }
  }

  cancel(): void {
    if (!this.rec) return;
    const rec = this.rec;
    rec.onresult = null;
    rec.onend = null;
    rec.onerror = null;
    try {
      rec.abort();
    } catch {
      /* already stopped */
    }
    this.rec = null;
    this.active = false;
    this.handlers.onEnd();
  }

  private combined(): string {
    return `${this.finalText}${this.interimText}`.trim();
  }
}

let cachedVoice: SpeechSynthesisVoice | null = null;

function pickVoice(): SpeechSynthesisVoice | null {
  if (cachedVoice) return cachedVoice;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  const lang = (navigator.language || "en").slice(0, 2);
  cachedVoice =
    voices.find(
      (v) => v.lang.startsWith(lang) && /natural|google|samantha|aria|jenny/i.test(v.name),
    ) ??
    voices.find((v) => v.lang.startsWith(lang)) ??
    voices[0] ??
    null;
  return cachedVoice;
}

export function speak(text: string, onDone?: () => void): void {
  if (typeof window === "undefined" || !("speechSynthesis" in window) || !text.trim()) {
    onDone?.();
    return;
  }
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  const voice = pickVoice();
  if (voice) u.voice = voice;
  u.rate = 1.04;
  u.pitch = 1;
  u.onend = () => onDone?.();
  u.onerror = () => onDone?.();
  synth.speak(u);
}

export function stopSpeaking(): void {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
