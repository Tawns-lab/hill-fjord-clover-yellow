import { useEffect, useRef, type ReactNode } from "react";
import {
  Activity,
  AudioLines,
  BarChart3,
  Circle,
  Maximize2,
  Mic,
  Minimize2,
  Pause,
  Play,
  Settings2,
  Sparkles,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { THEME_LIST } from "@/lib/visualizer/themes";
import { MODES, type SourceKind, type ThemeId, type VizMode } from "@/lib/visualizer/types";
import type { AssistantPhase } from "./use-voice-assistant";

type ControlDockProps = {
  hidden: boolean;
  source: SourceKind;
  playing: boolean;
  title: string | null;
  currentTime: number;
  duration: number;
  mode: VizMode;
  theme: ThemeId;
  sensitivity: number;
  fullscreen: boolean;
  onMic: () => void;
  onUpload: () => void;
  onPulse: () => void;
  onPlayPause: () => void;
  onSeek: (t: number) => void;
  onMode: (mode: VizMode) => void;
  onTheme: (theme: ThemeId) => void;
  onSensitivity: (value: number) => void;
  onFullscreen: () => void;
  assistantPhase: AssistantPhase;
  talkSupported: boolean;
  settingsOpen: boolean;
  onTalkStart: () => void;
  onTalkEnd: () => void;
  onSettings: () => void;
  /** Reports the dock card's height so captions can sit just above it. */
  onHeight?: (px: number) => void;
};

const MODE_ICON = {
  bars: BarChart3,
  orbit: Circle,
  wave: Activity,
} as const;

export function ControlDock(props: ControlDockProps) {
  const file = props.source === "file";
  const canTransport = props.source === "file" || props.source === "pulse";
  const showTime = file && props.duration > 0;
  const shellRef = useRef<HTMLDivElement>(null);
  const { onHeight } = props;

  useEffect(() => {
    const el = shellRef.current;
    if (!el || !onHeight || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => onHeight(el.offsetHeight));
    ro.observe(el);
    onHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, [onHeight]);

  return (
    <div
      ref={shellRef}
      className="dock-shell absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[max(1rem,env(safe-area-inset-bottom))] pt-4"
      data-hidden={props.hidden ? "true" : "false"}
    >
      <div className="flex w-full max-w-4xl flex-col gap-1 rounded-2xl bg-surface/95 p-2 shadow-[var(--shadow-border)]">
        {file && props.duration > 0 ? (
          <div className="px-2">
            <Slider
              aria-label="Seek"
              min={0}
              max={props.duration}
              step={0.1}
              value={Math.min(props.currentTime, props.duration)}
              onValueChange={props.onSeek}
              className="w-full"
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <SourceButton
              label="Microphone"
              active={props.source === "mic"}
              onClick={props.onMic}
            >
              <Mic className="size-4" strokeWidth={1.75} />
            </SourceButton>
            <SourceButton
              label="Upload a track"
              active={props.source === "file"}
              onClick={props.onUpload}
            >
              <Upload className="size-4" strokeWidth={1.75} />
            </SourceButton>
            <SourceButton
              label="Ambient pulse"
              active={props.source === "pulse"}
              onClick={props.onPulse}
            >
              <AudioLines className="size-4" strokeWidth={1.75} />
            </SourceButton>

            {canTransport ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={props.playing ? "Pause" : "Play"}
                onClick={props.onPlayPause}
              >
                <span className="relative size-4">
                  <Play
                    className={cn(
                      "absolute inset-0 size-4 origin-center ml-px transition-[opacity,transform,filter] duration-(--motion-fast) ease-[var(--ease-out)]",
                      props.playing
                        ? "scale-[0.25] opacity-0 blur-[4px]"
                        : "scale-100 opacity-100 blur-0",
                    )}
                    strokeWidth={1.75}
                    fill="currentColor"
                  />
                  <Pause
                    className={cn(
                      "absolute inset-0 size-4 origin-center transition-[opacity,transform,filter] duration-(--motion-fast) ease-[var(--ease-out)]",
                      props.playing
                        ? "scale-100 opacity-100 blur-0"
                        : "scale-[0.25] opacity-0 blur-[4px]",
                    )}
                    strokeWidth={1.75}
                    fill="currentColor"
                  />
                </span>
              </Button>
            ) : null}

            <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-fg/10" />
            <TalkButton
              phase={props.assistantPhase}
              supported={props.talkSupported}
              onStart={props.onTalkStart}
              onEnd={props.onTalkEnd}
            />
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Voice assistant settings"
              aria-expanded={props.settingsOpen}
              title="Voice assistant settings"
              data-assistant-settings-toggle=""
              onClick={props.onSettings}
              className={cn(props.settingsOpen && "bg-surface-hover text-fg")}
            >
              <Settings2 className="size-4" strokeWidth={1.75} />
            </Button>

            <div className="min-w-0 flex-1 px-1">
              <p className="truncate text-sm text-fg">{props.title ?? "No source"}</p>
              {showTime ? (
                <p className="truncate font-mono text-xs tabular-nums text-subtle">
                  {formatTime(props.currentTime)} / {formatTime(props.duration)}
                </p>
              ) : props.source === "mic" ? (
                <p className="truncate text-xs text-subtle">Listening</p>
              ) : props.source === "pulse" ? (
                <p className="truncate text-xs text-subtle">Generated tone</p>
              ) : (
                <p className="truncate text-xs text-subtle">Choose a source</p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-1 sm:justify-end">
            <div className="flex items-center gap-0.5">
              {MODES.map((m) => {
                const Icon = MODE_ICON[m.id];
                const active = props.mode === m.id;
                return (
                  <Button
                    key={m.id}
                    variant="ghost"
                    size="icon-sm"
                    aria-label={m.label}
                    aria-pressed={active}
                    onClick={() => props.onMode(m.id)}
                    className={cn(active && "bg-surface-hover text-fg")}
                  >
                    <Icon className="size-4" strokeWidth={1.75} />
                  </Button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 px-1" role="radiogroup" aria-label="Color theme">
              {THEME_LIST.map((t) => {
                const active = props.theme === t.id;
                const [r, g, b] = t.glow;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-label={t.name}
                    onClick={() => props.onTheme(t.id)}
                    className={cn(
                      "relative size-7 rounded-full transition-[box-shadow,transform] duration-(--motion-quick) ease-[var(--ease-out)] after:absolute after:inset-[-8px] after:content-[''] active:scale-[0.96]",
                      active ? "shadow-[0_0_0_2px_var(--color-fg)]" : "shadow-[var(--shadow-border)]",
                    )}
                    style={{ backgroundColor: `rgb(${r},${g},${b})` }}
                  />
                );
              })}
            </div>

            <div className="flex items-center gap-1 pl-1">
              <span className="hidden text-xs text-subtle lg:inline">Sense</span>
              <Slider
                aria-label="Sensitivity"
                min={0.4}
                max={2.4}
                step={0.05}
                value={props.sensitivity}
                onValueChange={props.onSensitivity}
                className="w-20 sm:w-28"
              />
            </div>

            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={props.fullscreen ? "Exit fullscreen" : "Enter fullscreen"}
              onClick={props.onFullscreen}
            >
              {props.fullscreen ? (
                <Minimize2 className="size-4" strokeWidth={1.75} />
              ) : (
                <Maximize2 className="size-4" strokeWidth={1.75} />
              )}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function SourceButton({
  active,
  label,
  onClick,
  children,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant={active ? "primary" : "ghost"}
      size="icon-sm"
      aria-label={label}
      aria-pressed={active}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

const TAP_MS = 320;

/**
 * Push-to-talk: press and hold to speak, release to send. A quick tap
 * latches listening on instead (handy on touch screens); tap again to send.
 */
function TalkButton({
  phase,
  supported,
  onStart,
  onEnd,
}: {
  phase: AssistantPhase;
  supported: boolean;
  onStart: () => void;
  onEnd: () => void;
}) {
  const downAt = useRef(0);
  const latched = useRef(false);
  const listening = phase === "listening";
  const busy = phase === "thinking";

  useEffect(() => {
    if (!listening) latched.current = false;
  }, [listening]);
  const label = !supported
    ? "Voice input isn't supported in this browser (try Chrome, Edge, or Safari)"
    : listening
      ? "Listening… release to send"
      : "Hold to talk to AURA (V)";

  const release = () => {
    if (!downAt.current) return;
    const held = performance.now() - downAt.current;
    downAt.current = 0;
    if (held < TAP_MS && !latched.current) {
      latched.current = true;
      return;
    }
    latched.current = false;
    onEnd();
  };

  return (
    <span title={label} className="inline-flex">
      <Button
        variant={listening ? "primary" : "ghost"}
        size="icon-sm"
        aria-label={label}
        aria-pressed={listening}
        disabled={!supported}
        data-testid="talk-button"
        className={cn("touch-none", listening && "talk-live", busy && "animate-pulse")}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          if (latched.current) {
            latched.current = false;
            downAt.current = 0;
            onEnd();
            return;
          }
          downAt.current = performance.now();
          onStart();
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onPointerLeave={() => {
          if (downAt.current && performance.now() - downAt.current >= TAP_MS) release();
        }}
        onContextMenu={(e) => e.preventDefault()}
        onClick={(e) => {
          // Keyboard activation (Enter) toggles; pointer handled above.
          if (e.detail !== 0) return;
          if (listening) onEnd();
          else onStart();
        }}
      >
        <Sparkles className="size-4" strokeWidth={1.75} />
      </Button>
    </span>
  );
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const s = Math.floor(seconds);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}
