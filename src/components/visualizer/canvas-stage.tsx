import { useEffect, useRef, type RefObject } from "react";
import { VisualizerRenderer } from "@/lib/visualizer/renderer";
import { THEMES } from "@/lib/visualizer/themes";
import { BAR_COUNT, WAVE_COUNT, type ThemeId, type VizMode } from "@/lib/visualizer/types";
import type { AudioEngine, EngineSnapshot } from "@/lib/visualizer/audio-engine";
import type { FeatureTracker } from "@/lib/assistant/audio-features";

type CanvasStageProps = {
  engineRef: RefObject<AudioEngine | null>;
  mode: VizMode;
  theme: ThemeId;
  sensitivity: number;
  /** Optional rolling feature window fed from the same per-frame sample. */
  trackerRef?: RefObject<FeatureTracker | null>;
};

export function CanvasStage({ engineRef, mode, theme, sensitivity, trackerRef }: CanvasStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const settingsRef = useRef({ mode, theme, sensitivity });
  settingsRef.current = { mode, theme, sensitivity };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const renderer = new VisualizerRenderer();
    const snapshot: EngineSnapshot = {
      freq: new Float32Array(BAR_COUNT),
      wave: new Float32Array(WAVE_COUNT),
      bass: 0,
      mid: 0,
      high: 0,
      energy: 0,
      active: false,
    };

    let raf = 0;
    let last = performance.now();
    const maxDpr = 2;

    const loop = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const parent = canvas.parentElement;
      const cssW = parent?.clientWidth ?? window.innerWidth;
      const cssH = parent?.clientHeight ?? window.innerHeight;
      const dpr = Math.min(maxDpr, window.devicePixelRatio || 1);
      const pw = Math.max(1, Math.floor(cssW * dpr));
      const ph = Math.max(1, Math.floor(cssH * dpr));
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const { mode: m, theme: themeId, sensitivity: sense } = settingsRef.current;
      const audio = engineRef.current;
      if (audio && audio.source !== "none") {
        audio.sample(snapshot);
        trackerRef?.current?.push({
          t: now,
          bass: snapshot.bass,
          mid: snapshot.mid,
          high: snapshot.high,
          energy: snapshot.energy,
        });
      } else snapshot.active = false;

      renderer.tick(dt, snapshot.active ? snapshot : null, sense);
      renderer.draw(ctx, cssW, cssH, dt, m, THEMES[themeId], snapshot.active ? snapshot : null);
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engineRef, trackerRef]);

  return <canvas ref={canvasRef} className="absolute inset-0 size-full" aria-hidden="true" />;
}
