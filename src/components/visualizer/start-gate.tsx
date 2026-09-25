import { Mic, Upload, AudioLines } from "lucide-react";
import { Button } from "@/components/ui/button";

type StartGateProps = {
  visible: boolean;
  busy: boolean;
  error: string | null;
  onMic: () => void;
  onUpload: () => void;
  onPulse: () => void;
};

export function StartGate({ visible, busy, error, onMic, onUpload, onPulse }: StartGateProps) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center px-5 pb-28 pt-16"
      aria-hidden={!visible}
    >
      <div
        className="flex max-w-lg flex-col items-center text-center transition-[opacity,transform,filter] duration-(--motion-slow) ease-[var(--ease-smooth-out)]"
        style={{
          opacity: visible ? 1 : 0,
          transform: visible ? "translateY(0)" : "translateY(-8px)",
          filter: visible ? "blur(0)" : "blur(4px)",
          pointerEvents: visible ? "auto" : "none",
        }}
      >
        <p className="gate-item text-xs font-medium tracking-[0.28em] text-muted uppercase">
          Visualizer
        </p>
        <h1 className="gate-item mt-3 font-display text-3xl leading-tight tracking-(--tracking-display) text-balance italic">
          AURA
        </h1>
        <p className="gate-item mt-3 max-w-sm text-sm leading-normal text-pretty text-muted">
          Sound, made visible. Use your microphone, drop in a track, or play a quiet ambient pulse.
        </p>
        <div className="gate-item mt-8 flex w-full max-w-md flex-col gap-2 sm:flex-row">
          <Button
            variant="primary"
            className="h-12 flex-1 rounded-xl"
            onClick={onMic}
            disabled={busy}
          >
            <Mic className="size-4" strokeWidth={1.75} />
            Microphone
          </Button>
          <Button
            variant="outline"
            className="h-12 flex-1 rounded-xl"
            onClick={onUpload}
            disabled={busy}
          >
            <Upload className="size-4" strokeWidth={1.75} />
            Upload
          </Button>
          <Button
            variant="outline"
            className="h-12 flex-1 rounded-xl"
            onClick={onPulse}
            disabled={busy}
          >
            <AudioLines className="size-4" strokeWidth={1.75} />
            Ambient
          </Button>
        </div>
        {error ? (
          <p className="mt-4 text-sm text-danger" role="alert">
            {error}
          </p>
        ) : (
          <p className="mt-4 text-xs text-subtle">
            Drop an audio file anywhere. Space plays and pauses. Hold V to talk to AURA.
          </p>
        )}
      </div>
    </div>
  );
}
