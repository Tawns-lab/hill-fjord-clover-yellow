import { useEffect, useRef, useState } from "react";
import { Brain, Clock, KeyRound, Search, Trash2, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ArchiveKind } from "@/lib/assistant/archive";
import { stamp, type Lesson, type MemoryCounts } from "@/lib/assistant/memory";
import type { SearchHit } from "@/lib/assistant/search";
import type { ScheduledTask } from "@/lib/assistant/tasks";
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
  memoryCounts: MemoryCounts;
  lessons: Lesson[];
  onForgetHistory: () => void;
  onForgetHardship: () => void;
  archiveCount: number;
  archiveKind: ArchiveKind | null;
  scheduled: ScheduledTask[];
  onCancelTask: (id: string) => void;
  onSearch: (query: string) => SearchHit[];
  lastVisitSummary: string | null;
};

const ARCHIVE_WHERE: Record<ArchiveKind, string> = {
  indexeddb: "IndexedDB",
  localStorage: "localStorage (IndexedDB unavailable)",
  memory: "this tab only (browser storage unavailable)",
};

function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function untilText(dueAt: number, now: number): string {
  const s = Math.max(0, Math.round((dueAt - now) / 1000));
  if (s < 60) return `in ${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `in ${m} min`;
  const h = Math.floor(m / 60);
  return `in ${h} h ${m % 60} min`;
}

function hitText(h: SearchHit): string {
  if (h.kind === "exchange") return `“${h.user ?? ""}” → ${h.reply ?? ""}`;
  if (h.kind === "digest") return `Session digest: ${h.text}`;
  return `Lesson: ${h.text}`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

export function AssistantSettings(props: AssistantSettingsProps) {
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const [modelDraft, setModelDraft] = useState(props.model);
  const panelRef = useRef<HTMLDivElement>(null);
  const { open, onClose } = props;

  useEffect(() => {
    if (open) setModelDraft(props.model);
  }, [open, props.model]);

  // Don't leave focus in a hidden field (it would swallow the V push-to-talk key).
  useEffect(() => {
    if (open) return;
    const active = document.activeElement as HTMLElement | null;
    if (active && panelRef.current?.contains(active)) active.blur();
  }, [open]);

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

  // Keep "in N min" labels fresh while the panel is open.
  useEffect(() => {
    if (!open) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, [open, props.scheduled]);

  const hasKey = props.apiKey.length > 0;
  const hits = query.trim().length >= 2 ? props.onSearch(query) : [];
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
        className="pointer-events-auto relative flex max-h-[calc(100dvh-9rem)] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-2xl bg-surface/95 p-4 shadow-[var(--shadow-border)]"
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

        <section className="flex flex-col gap-2" aria-labelledby="aura-memory-label">
          <div className="flex flex-col gap-1">
            <p id="aura-memory-label" className="text-xs font-medium text-muted">
              Memory
            </p>
            <p
              className="flex items-start gap-1.5 text-xs text-subtle tabular-nums"
              data-testid="memory-count"
            >
              <Brain className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
              <span>
                {plural(props.memoryCounts.turns, "turn")} ·{" "}
                {plural(props.memoryCounts.sessions, "earlier session")} ·{" "}
                {plural(props.memoryCounts.lessons, "lesson")} ·{" "}
                {plural(props.memoryCounts.prefs, "preference")} · {props.archiveCount} archived
              </span>
            </p>
          </div>
          <div className="relative">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-subtle"
              strokeWidth={1.75}
            />
            <input
              type="search"
              aria-label="Search conversation history"
              placeholder="Search history…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              tabIndex={open ? 0 : -1}
              data-testid="history-search"
              className="h-9 w-full min-w-0 rounded-md bg-bg/60 pr-3 pl-8 text-sm text-fg shadow-[var(--shadow-border)] outline-none placeholder:text-subtle focus-visible:ring-2 focus-visible:ring-accent/70"
            />
          </div>
          {query.trim().length >= 2 ? (
            hits.length ? (
              <ul
                className="flex flex-col gap-1.5 rounded-md px-3 py-2 shadow-[var(--shadow-border)]"
                data-testid="history-results"
              >
                {hits.map((h) => (
                  <li key={`${h.kind}-${h.at}-${h.text.slice(0, 20)}`} className="text-xs">
                    <span className="mr-1.5 font-mono text-subtle tabular-nums">{stamp(h.at)}</span>
                    <span className="text-muted">{hitText(h)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-subtle" data-testid="history-results">
                Nothing in your history matches “{query.trim()}”.
              </p>
            )
          ) : null}
          {props.lessons.length ? (
            <ul
              className="flex flex-col gap-1 rounded-md px-3 py-2 shadow-[var(--shadow-border)]"
              data-testid="memory-lessons"
            >
              {props.lessons.slice(-4).map((l) => (
                <li
                  key={`${l.at}-${l.text}`}
                  className="truncate text-xs text-muted"
                  title={l.text}
                >
                  {l.text}
                </li>
              ))}
            </ul>
          ) : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="outline"
              size="sm"
              className="h-auto min-h-9 shrink-0 py-2"
              onClick={props.onForgetHistory}
              tabIndex={open ? 0 : -1}
            >
              <Trash2 className="size-3.5" strokeWidth={1.75} />
              Forget history
            </Button>
            <Button
              variant="ghost"
              size="sm"
              className="h-auto min-h-9 flex-1 py-2 text-left whitespace-normal shadow-[var(--shadow-border)]"
              onClick={props.onForgetHardship}
              tabIndex={open ? 0 : -1}
            >
              Forget all hardship, but keep the lessons.
            </Button>
          </div>
          <p className="text-xs leading-normal text-subtle">
            AURA remembers recent exchanges, short digests of older sessions, and distilled lessons
            and preferences across reloads, only in this browser (localStorage), plus a searchable
            archive of up to 500 exchanges in{" "}
            {props.archiveKind ? ARCHIVE_WHERE[props.archiveKind] : "IndexedDB"}. It&apos;s sent to
            xAI only inside your Grok requests (the few most relevant matches each time). Forget
            history wipes all of it, timed changes and the last visit; the second button drops
            transcripts, logs, the archive and interrupted requests but keeps lessons, preferences,
            your last look and timed changes.
          </p>
        </section>

        <section className="flex flex-col gap-2" aria-labelledby="aura-tasks-label">
          <div className="flex items-center justify-between gap-2">
            <p id="aura-tasks-label" className="text-xs font-medium text-muted">
              Timed changes
            </p>
            {props.lastVisitSummary ? (
              <p className="truncate text-xs text-subtle" data-testid="last-visit">
                Last visit: {props.lastVisitSummary}
              </p>
            ) : null}
          </div>
          {props.scheduled.length ? (
            <ul className="flex flex-col gap-1" data-testid="scheduled-tasks">
              {props.scheduled.map((t) => (
                <li
                  key={t.id}
                  className="flex items-center gap-2 rounded-md py-1 pr-1 pl-3 text-sm shadow-[var(--shadow-border)]"
                >
                  <Clock className="size-3.5 shrink-0 text-subtle" strokeWidth={1.75} />
                  <span className="min-w-0 flex-1 truncate">{t.label}</span>
                  <span className="text-xs text-subtle tabular-nums">
                    {hhmm(t.dueAt)} · {untilText(t.dueAt, now)}
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Cancel ${t.label} at ${hhmm(t.dueAt)}`}
                    onClick={() => props.onCancelTask(t.id)}
                    tabIndex={open ? 0 : -1}
                  >
                    Cancel
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-subtle" data-testid="scheduled-empty">
              Nothing scheduled. Try “switch to Frost in 10 minutes”; timed changes survive reloads.
            </p>
          )}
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
