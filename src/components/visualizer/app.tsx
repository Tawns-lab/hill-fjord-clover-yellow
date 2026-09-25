import { useCallback, useEffect, useRef, useState } from "react";
import { AudioEngine } from "@/lib/visualizer/audio-engine";
import { loadPrefs, savePrefs } from "@/lib/visualizer/prefs";
import { DEFAULT_PREFS, type SourceKind, type ThemeId, type VizMode } from "@/lib/visualizer/types";
import { CanvasStage } from "./canvas-stage";
import { ControlDock } from "./control-dock";
import { StartGate } from "./start-gate";

function micErrorMessage(err: unknown): string {
  if (err && typeof err === "object" && "name" in err) {
    const name = String((err as { name: string }).name);
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      return "Microphone access was blocked. Allow it in the browser, or upload a track instead.";
    }
    if (name === "NotFoundError") return "No microphone found. Upload a track or play the ambient pulse.";
    if (name === "NotSupportedError" || name === "SecurityError") {
      return "Microphone needs a secure context. Try uploading a track instead.";
    }
  }
  if (err instanceof Error && err.message) return err.message;
  return "Could not open the microphone.";
}

export function VisualizerApp() {
  const engineRef = useRef<AudioEngine | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const idleTimer = useRef<number>(0);
  const unsubTime = useRef<(() => void) | null>(null);

  const [mode, setMode] = useState<VizMode>(DEFAULT_PREFS.mode);
  const [theme, setTheme] = useState<ThemeId>(DEFAULT_PREFS.theme);
  const [sensitivity, setSensitivity] = useState(DEFAULT_PREFS.sensitivity);
  const [prefsReady, setPrefsReady] = useState(false);
  const [source, setSource] = useState<SourceKind>("none");
  const [playing, setPlaying] = useState(false);
  const [title, setTitle] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dockHidden, setDockHidden] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [cursorHidden, setCursorHidden] = useState(false);

  const engine = () => {
    if (!engineRef.current) engineRef.current = new AudioEngine();
    return engineRef.current;
  };

  const syncFromEngine = useCallback(() => {
    const e = engineRef.current;
    if (!e) return;
    setSource(e.source);
    setPlaying(e.playing);
    setTitle(e.title);
    setCurrentTime(e.currentTime);
    setDuration(e.duration);
  }, []);

  useEffect(() => {
    return () => {
      unsubTime.current?.();
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const p = loadPrefs();
    setMode(p.mode);
    setTheme(p.theme);
    setSensitivity(p.sensitivity);
    setPrefsReady(true);
  }, []);

  useEffect(() => {
    if (!prefsReady) return;
    savePrefs({ mode, theme, sensitivity });
  }, [mode, theme, sensitivity, prefsReady]);

  useEffect(() => {
    const onVis = () => {
      if (document.visibilityState === "visible") engineRef.current?.resume();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    const onFs = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  const bumpIdle = useCallback(() => {
    setDockHidden(false);
    setCursorHidden(false);
    window.clearTimeout(idleTimer.current);
    const live = engineRef.current?.playing;
    idleTimer.current = window.setTimeout(() => {
      if (!engineRef.current?.playing) return;
      setDockHidden(true);
      setCursorHidden(true);
    }, 2800);
    return live;
  }, []);

  useEffect(() => {
    const onMove = () => {
      bumpIdle();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerdown", onMove);
    window.addEventListener("keydown", onMove);
    bumpIdle();
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onMove);
      window.removeEventListener("keydown", onMove);
      window.clearTimeout(idleTimer.current);
    };
  }, [bumpIdle, source, playing]);

  const startMic = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const e = engine();
      e.ensureContext();
      await e.startMic();
      syncFromEngine();
    } catch (err) {
      setError(micErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }, [syncFromEngine]);

  const applyFile = useCallback(
    async (file: File) => {
      if (!file.type.startsWith("audio/") && !/\.(mp3|wav|ogg|flac|m4a|aac|webm)$/i.test(file.name)) {
        setError("That file does not look like audio. Try an mp3, wav, or m4a.");
        return;
      }
      setBusy(true);
      setError(null);
      try {
        const e = engine();
        e.ensureContext();
        await e.startFile(file);
        unsubTime.current?.();
        unsubTime.current = e.onFileTime(syncFromEngine);
        syncFromEngine();
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not load that track.");
      } finally {
        setBusy(false);
      }
    },
    [syncFromEngine],
  );

  const startPulse = useCallback(() => {
    setBusy(true);
    setError(null);
    try {
      const e = engine();
      e.ensureContext();
      e.startPulse();
      syncFromEngine();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the ambient pulse.");
    } finally {
      setBusy(false);
    }
  }, [syncFromEngine]);

  const onPlayPause = useCallback(() => {
    const e = engineRef.current;
    if (!e) return;
    if (e.playing) e.pause();
    else void e.play();
    syncFromEngine();
  }, [syncFromEngine]);

  const onFullscreen = useCallback(() => {
    const root = document.documentElement;
    if (!document.fullscreenElement) {
      void root.requestFullscreen?.().catch(() => {
        /* iframe / permission — chrome already auto-hides */
      });
    } else {
      void document.exitFullscreen?.();
    }
  }, []);

  useEffect(() => {
    const onKey = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable);
      if (typing) return;
      if (ev.code === "Space") {
        ev.preventDefault();
        onPlayPause();
      } else if (ev.key === "f" || ev.key === "F") {
        ev.preventDefault();
        onFullscreen();
      } else if (ev.key === "1") setMode("bars");
      else if (ev.key === "2") setMode("orbit");
      else if (ev.key === "3") setMode("wave");
      else if (ev.key === "[") setSensitivity((s) => Math.max(0.4, s - 0.1));
      else if (ev.key === "]") setSensitivity((s) => Math.min(2.4, s + 0.1));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPlayPause, onFullscreen]);

  useEffect(() => {
    const hasFiles = (e: DragEvent) =>
      Boolean(e.dataTransfer?.types && [...e.dataTransfer.types].includes("Files"));

    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(true);
    };
    const onLeave = (e: DragEvent) => {
      if (e.relatedTarget) return;
      setDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setDragging(false);
      const file = e.dataTransfer?.files[0];
      if (file) void applyFile(file);
    };
    window.addEventListener("dragover", onOver);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("drop", onDrop);
    return () => {
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("drop", onDrop);
    };
  }, [applyFile]);

  const openFile = () => {
    engine().ensureContext();
    fileRef.current?.click();
  };

  const gateOpen = source === "none";

  return (
    <main
      className="relative h-dvh w-full overflow-hidden bg-bg text-fg"
      style={{ cursor: cursorHidden && !gateOpen ? "none" : "auto" }}
    >
      <h1 className="sr-only">AURA music visualizer</h1>
      <CanvasStage
        engineRef={engineRef}
        mode={mode}
        theme={theme}
        sensitivity={sensitivity}
      />
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background:
            "radial-gradient(ellipse at center, transparent 42%, color-mix(in oklab, var(--color-bg) 72%, transparent) 100%)",
        }}
      />
      <div
        className="pointer-events-none absolute inset-0 z-[2] opacity-[0.045] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='0.85' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)' opacity='0.55'/></svg>\")",
        }}
      />

      {!gateOpen ? (
        <p className="pointer-events-none absolute top-[max(1.25rem,env(safe-area-inset-top))] left-5 z-10 font-display text-xl italic tracking-(--tracking-display) text-fg/80 transition-opacity duration-(--motion-fast) ease-[var(--ease-out)]">
          <span className={dockHidden ? "opacity-0" : "opacity-100"}>AURA</span>
        </p>
      ) : null}

      <StartGate
        visible={gateOpen}
        busy={busy}
        error={error}
        onMic={() => void startMic()}
        onUpload={openFile}
        onPulse={startPulse}
      />

      <ControlDock
        hidden={dockHidden && !gateOpen}
        source={source}
        playing={playing}
        title={title}
        currentTime={currentTime}
        duration={duration}
        mode={mode}
        theme={theme}
        sensitivity={sensitivity}
        fullscreen={fullscreen}
        onMic={() => void startMic()}
        onUpload={openFile}
        onPulse={startPulse}
        onPlayPause={onPlayPause}
        onSeek={(t) => {
          engineRef.current?.seek(t);
          setCurrentTime(t);
        }}
        onMode={setMode}
        onTheme={setTheme}
        onSensitivity={setSensitivity}
        onFullscreen={onFullscreen}
      />

      {error && !gateOpen ? (
        <p
          className="absolute top-[max(1.25rem,env(safe-area-inset-top))] right-5 left-24 z-10 text-right text-sm text-danger"
          role="alert"
        >
          {error}
        </p>
      ) : null}

      <div
        className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-bg/55 transition-opacity duration-(--motion-fast) ease-[var(--ease-out)]"
        style={{ opacity: dragging ? 1 : 0 }}
        aria-hidden={!dragging}
      >
        <p className="font-display text-2xl italic tracking-(--tracking-display)">Drop audio to visualize</p>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="audio/*,.mp3,.wav,.ogg,.flac,.m4a,.aac,.webm"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void applyFile(file);
          e.target.value = "";
        }}
      />
    </main>
  );
}
