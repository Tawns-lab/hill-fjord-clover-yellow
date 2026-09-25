import { useEffect, useRef, useState } from "react";
import { KeyRound, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DEFAULT_GROK_MODEL, maskKey } from "@/lib/assistant/settings";
import { cn } from "@/lib/utils";

type AssistantSettingsProps = {
  open: boolean;
  bottom: number;
  apiKey: string;
  model: string;
  muted: boolean;
  recognitionSupported: boolean;
  synthesisSupported: boolean;
  onSaveKey: (key: string) => void;
  onRemoveKey: () => void;
  onModel: (model: string) => void;
  onToggleMute: () => void;
  onClose: () => void;
};

export function AssistantSettings(props: AssistantSettingsProps) {
  const [draft, setDraft] = useState("");
  const [modelDraft, setModelDraft] = useState(props.model);
  const panelRef = useRef<HTMLDivElement>(null);
  const { open, onClose } = props;

  useEffect(() => {
    if (open) setModelDraft(props.model);
  }, [open, props.model]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target || panelRef.current?.contains(target)) return;
      if (target.closest("[data-assistant-settings-toggle]")) return;
      onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [open, onClose]);

  const hasKey = props.apiKey.length > 0;
  const commitModel = () => props.onModel(modelDraft);

  return (
    <div
      className="caption-shell pointer-events-none absolute inset-x-0 z-30 flex justify-center px-3"
      style={{ bottom: props.bottom }}
      data-hidden={open ? "false" : "true"}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-label="Voice assistant settings"
        aria-hidden={!open}
        className="pointer-events-auto relative flex w-full max-w-md flex-col gap-4 rounded-2xl bg-surface/95 p-4 shadow-[var(--shadow-border)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="font-display text-xl italic tracking-(--tracking-display)">
              Voice assistant
            </p>
            <p className="mt-0.5 text-xs text-subtle">
              Hold <Kbd>V</Kbd> or the talk button, speak, release.
            </p>
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close settings"
            onClick={onClose}
            tabIndex={open ? 0 : -1}
          >
            <X className="size-4" strokeWidth={1.75} />
          </Button>
        </div>

        <section className="flex flex-col gap-2">
          <label htmlFor="aura-xai-key" className="text-xs font-medium text-muted">
            xAI API key
          </label>
          {hasKey ? (
            <div className="flex items-center gap-2">
              <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md px-3 font-mono text-sm text-fg shadow-[var(--shadow-border)]">
                <KeyRound className="size-3.5 shrink-0 text-subtle" strokeWidth={1.75} />
                <span className="truncate" data-testid="masked-key">
                  {maskKey(props.apiKey)}
                </span>
              </div>
              <Button
                variant="outline"
                size="sm"
                onClick={props.onRemoveKey}
                tabIndex={open ? 0 : -1}
              >
                <Trash2 className="size-3.5" strokeWidth={1.75} />
                Remove
              </Button>
            </div>
          ) : (
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                props.onSaveKey(draft);
                setDraft("");
              }}
            >
              <input
                id="aura-xai-key"
                type="password"
                autoComplete="off"
                spellCheck={false}
                placeholder="xai-…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                tabIndex={open ? 0 : -1}
                className="h-9 min-w-0 flex-1 rounded-md bg-bg/60 px-3 font-mono text-sm text-fg shadow-[var(--shadow-border)] outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent/70"
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={!draft.trim()}
                tabIndex={open ? 0 : -1}
              >
                Save
              </Button>
            </form>
          )}
          <p className="text-xs leading-normal text-subtle">
            Stored only in this browser (localStorage) and sent straight to api.x.ai, never to AURA.
            Usage is billed to your xAI account. Without a key, simple commands still work offline.
          </p>
        </section>

        <section className="flex flex-col gap-2">
          <label htmlFor="aura-grok-model" className="text-xs font-medium text-muted">
            Model
          </label>
          <div className="flex items-center gap-2">
            <input
              id="aura-grok-model"
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={modelDraft}
              onChange={(e) => setModelDraft(e.target.value)}
              onBlur={commitModel}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitModel();
              }}
              tabIndex={open ? 0 : -1}
              className="h-9 min-w-0 flex-1 rounded-md bg-bg/60 px-3 font-mono text-sm text-fg shadow-[var(--shadow-border)] outline-none focus-visible:ring-2 focus-visible:ring-accent/70"
            />
            {modelDraft.trim() !== DEFAULT_GROK_MODEL ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setModelDraft(DEFAULT_GROK_MODEL);
                  props.onModel(DEFAULT_GROK_MODEL);
                }}
                tabIndex={open ? 0 : -1}
              >
                Reset
              </Button>
            ) : null}
          </div>
        </section>

        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            role="switch"
            aria-checked={!props.muted}
            onClick={props.onToggleMute}
            disabled={!props.synthesisSupported}
            tabIndex={open ? 0 : -1}
            className="inline-flex items-center gap-2 rounded-md py-1 text-sm text-fg disabled:opacity-40"
          >
            <span
              className={cn(
                "relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-(--motion-quick) ease-[var(--ease-out)]",
                props.muted ? "bg-fg/15" : "bg-accent",
              )}
            >
              <span
                className={cn(
                  "absolute size-4 rounded-full bg-fg transition-transform duration-(--motion-quick) ease-[var(--ease-out)]",
                  props.muted ? "translate-x-0.5 bg-muted" : "translate-x-[18px] bg-accent-fg",
                )}
              />
            </span>
            {props.muted ? (
              <VolumeX className="size-4 text-subtle" strokeWidth={1.75} />
            ) : (
              <Volume2 className="size-4 text-subtle" strokeWidth={1.75} />
            )}
            Speak replies
          </button>
          <span className="text-xs text-subtle">
            <Kbd>M</Kbd> mutes
          </span>
        </div>

        {!props.recognitionSupported ? (
          <p className="text-xs leading-normal text-danger">
            This browser has no speech recognition, so voice input is off. Chrome, Edge, and Safari
            support it.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded-xs px-1 font-mono text-[0.7rem] text-muted shadow-[var(--shadow-border)]">
      {children}
    </kbd>
  );
}
