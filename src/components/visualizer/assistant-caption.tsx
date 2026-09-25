import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import type { AssistantCaption as Caption, AssistantPhase } from "./use-voice-assistant";

type AssistantCaptionProps = {
  visible: boolean;
  phase: AssistantPhase;
  transcript: string;
  caption: Caption | null;
  /** Distance from the bottom edge, so the bubble sits just above the dock. */
  bottom: number;
  onDismiss: () => void;
};

export function AssistantCaption({
  visible,
  phase,
  transcript,
  caption,
  bottom,
  onDismiss,
}: AssistantCaptionProps) {
  const listening = phase === "listening";
  const thinking = phase === "thinking";
  const heard = listening ? transcript : (caption?.heard ?? "");
  const show = visible && (listening || thinking || caption !== null);

  return (
    <div
      className="caption-shell pointer-events-none absolute inset-x-0 z-20 flex justify-center px-3"
      style={{ bottom }}
      data-hidden={show ? "false" : "true"}
      aria-live="polite"
    >
      <div className="pointer-events-auto relative flex w-full max-w-xl flex-col gap-1.5 rounded-2xl bg-surface/95 px-4 py-3 pr-10 shadow-[var(--shadow-border)]">
        <div className="flex items-center gap-2 text-xs text-subtle">
          <StatusDot phase={phase} error={caption?.tone === "error" && !listening && !thinking} />
          <span>
            {listening
              ? "Listening"
              : thinking
                ? "Thinking"
                : phase === "speaking"
                  ? "Speaking"
                  : caption?.label
                    ? caption.label
                    : caption?.tone === "error"
                      ? "Assistant"
                      : caption?.via === "local"
                        ? "Assistant · offline commands"
                        : "Assistant · Grok"}
          </span>
        </div>

        {heard ? (
          <p
            className={cn(
              "text-sm leading-snug text-pretty",
              listening ? "text-fg" : "text-muted italic",
            )}
          >
            {listening ? heard : `“${heard}”`}
          </p>
        ) : listening ? (
          <p className="text-sm text-muted">Speak now. Release V to send.</p>
        ) : null}

        {thinking ? (
          <div className="flex h-5 items-center gap-1" aria-label="Thinking">
            <span className="thinking-dot" />
            <span className="thinking-dot" />
            <span className="thinking-dot" />
          </div>
        ) : null}

        {!listening && !thinking && caption?.text ? (
          <p
            className={cn(
              "text-base leading-snug text-pretty",
              caption.tone === "error" ? "text-danger" : "text-fg",
            )}
            role={caption.tone === "error" ? "alert" : undefined}
          >
            {caption.text}
          </p>
        ) : null}

        {!listening && !thinking && caption?.hint ? (
          <p className="text-xs leading-normal text-subtle">{caption.hint}</p>
        ) : null}

        <button
          type="button"
          aria-label="Dismiss caption"
          onClick={onDismiss}
          className="absolute top-2 right-2 inline-flex size-7 items-center justify-center rounded-md text-subtle transition-colors duration-(--motion-quick) ease-[var(--ease-out)] hover:bg-surface-hover hover:text-fg"
        >
          <X className="size-3.5" strokeWidth={1.75} />
        </button>
      </div>
    </div>
  );
}

function StatusDot({ phase, error }: { phase: AssistantPhase; error: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "inline-block size-1.5 rounded-full",
        error ? "bg-danger" : phase === "idle" ? "bg-subtle" : "bg-accent",
        phase === "listening" && "listening-dot",
      )}
    />
  );
}
