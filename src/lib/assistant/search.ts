import type { ArchiveEntry } from "./archive.ts";
import { stamp, type AssistantMemory } from "./memory.ts";

/**
 * Local relevance search over the archive, session digests and lessons:
 * token overlap weighted by rarity (IDF), a coverage bonus, a light recency
 * boost, and a small per-kind weight. Runs in the browser before each Grok
 * request and for offline recall questions; nothing leaves the device.
 */

export type SearchDoc = {
  kind: "exchange" | "digest" | "lesson";
  at: number;
  /** Text that is searched. */
  text: string;
  /** Exchange details for display. */
  user?: string;
  reply?: string;
  actions?: string[];
  session?: string;
};

export type SearchHit = SearchDoc & { score: number };

const STOPWORDS = new Set(
  (
    "a an and are as at be been but by can could did do does doing for from had has have " +
    "he her him his how i i'm im in into is it its it's just let me my of on or our please " +
    "she so some than that the their them then there these they this those to too up us " +
    "was we were what when where which who why will with would you your yours about again " +
    "ask asked asking say said tell told thing things want wanted make made get got like " +
    "yesterday today earlier time last previous before ago remind"
  ).split(" "),
);

function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  if (w.length > 4 && /(ss|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  return w;
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[“”"']/g, "")
    .split(/[^\p{L}\p{N}.]+/u)
    .map((w) => w.replace(/^\.+|\.+$/g, ""))
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .map(stem);
}

const KIND_WEIGHT: Record<SearchDoc["kind"], number> = { exchange: 1, lesson: 1.1, digest: 0.8 };
const HOUR = 3_600_000;

export type SearchOptions = {
  now: number;
  limit?: number;
  /** Hits scoring below this are dropped. */
  minScore?: number;
};

export function searchDocs(query: string, docs: SearchDoc[], opts: SearchOptions): SearchHit[] {
  const q = [...new Set(tokenize(query))];
  if (!q.length || !docs.length) return [];
  const docTokens = docs.map((d) => new Set(tokenize(d.text)));
  const n = docs.length;
  const df = new Map<string, number>();
  for (const term of q) {
    let c = 0;
    for (const toks of docTokens) if (hasTerm(toks, term)) c++;
    df.set(term, c);
  }
  const hits: SearchHit[] = [];
  docs.forEach((doc, i) => {
    const toks = docTokens[i]!;
    let base = 0;
    let matched = 0;
    for (const term of q) {
      const idf = 1 + Math.log((n + 1) / ((df.get(term) ?? 0) + 1));
      if (toks.has(term)) {
        base += idf;
        matched++;
      } else if (term.length >= 4 && hasPrefix(toks, term)) {
        base += idf * 0.5;
        matched++;
      }
    }
    if (base <= 0) return;
    const coverage = matched / q.length;
    const ageHours = Math.max(0, (opts.now - doc.at) / HOUR);
    const recency = 1 + 0.6 * Math.exp(-ageHours / 72);
    const score = base * (0.5 + coverage) * recency * KIND_WEIGHT[doc.kind];
    hits.push({ ...doc, score: Math.round(score * 1000) / 1000 });
  });
  const min = opts.minScore ?? 0.6;
  return hits
    .filter((h) => h.score >= min)
    .sort((a, b) => b.score - a.score || b.at - a.at)
    .slice(0, opts.limit ?? 4);
}

function hasTerm(toks: Set<string>, term: string): boolean {
  return toks.has(term) || (term.length >= 4 && hasPrefix(toks, term));
}

function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
}

/** Loose match: one word prefixes the other, or they share most of a long stem (sensitive ~ sensitivity). */
function hasPrefix(toks: Set<string>, term: string): boolean {
  for (const t of toks) {
    if (t.length < 4) continue;
    if (t.startsWith(term) || term.startsWith(t)) return true;
    const p = commonPrefix(t, term);
    if (p >= 6 && p >= 0.75 * Math.min(t.length, term.length)) return true;
  }
  return false;
}

/**
 * Build the searchable corpus. Exchanges still in the verbatim memory window
 * are skipped — they are already sent to Grok as chat turns.
 */
export function buildSearchDocs(archive: ArchiveEntry[], memory: AssistantMemory): SearchDoc[] {
  const verbatim = new Set(
    memory.turns.filter((t) => t.role === "user").map((t) => `${t.session}|${t.at}`),
  );
  const docs: SearchDoc[] = [];
  for (const e of archive) {
    if (verbatim.has(`${e.session}|${e.at}`)) continue;
    docs.push({
      kind: "exchange",
      at: e.at,
      text: `${e.user} ${e.reply} ${e.actions.join(" ").replace(/[:]/g, " ")}`,
      user: e.user,
      reply: e.reply,
      actions: e.actions,
      session: e.session,
    });
  }
  for (const s of memory.sessions) {
    docs.push({ kind: "digest", at: s.endedAt, text: s.summary, session: s.session });
  }
  for (const l of memory.lessons) docs.push({ kind: "lesson", at: l.at, text: l.text });
  return docs;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

export function formatHit(h: SearchHit): string {
  const when = stamp(h.at);
  if (h.kind === "exchange") {
    const acts = h.actions?.length ? ` (${h.actions.join(", ")})` : "";
    return `- [${when}] user: “${clip(h.user ?? "", 120)}” → AURA: “${clip(h.reply ?? "", 120)}”${acts}`;
  }
  if (h.kind === "digest") return `- [${when}] session digest: ${clip(h.text, 200)}`;
  return `- [${when}] lesson: ${h.text}`;
}

/** Lines for the Grok memory note; empty when nothing relevant was found. */
export function relevantNote(hits: SearchHit[]): string[] {
  if (!hits.length) return [];
  return [
    "Relevant past context (local search for this request, best first):",
    ...hits.map(formatHit),
  ];
}

// ---------------------------------------------------------------- recall

const RECALL_RE =
  /\b(what (did|have|had|was) (i|we) (just )?(ask|say|said|request|want|talk|chat|do|doing|listen)\w*|what were we (talking|doing)|remind me what (i|we)|what was my (last|previous) (question|request|ask)|(my|the) (recent|last|previous) (questions|requests|asks)|search (my )?(history|memory) for|did i (ever )?ask (about|for))\b/;

export function isRecallQuery(text: string): boolean {
  return RECALL_RE.test(text.toLowerCase());
}

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function hhmm(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

function quoteList(items: ArchiveEntry[], withDay: boolean): string {
  const parts = items.map((e) => `“${clip(e.user, 60)}” (${withDay ? stamp(e.at) : hhmm(e.at)})`);
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}

/**
 * Offline answer to "what did I ask yesterday?" and friends, from the archive.
 * Returns null when the utterance isn't a recall question.
 */
export function answerRecall(
  text: string,
  archive: ArchiveEntry[],
  opts: { now: number; session: string; max?: number },
): string | null {
  const t = text.toLowerCase();
  if (!isRecallQuery(t)) return null;
  const max = opts.max ?? 4;
  const sorted = [...archive].sort((a, b) => a.at - b.at);
  const topic = t.match(/\b(?:about|for|regarding)\s+(.+?)[?.!]*$/)?.[1];
  if (topic && !/^(yesterday|today|last time|earlier)$/.test(topic.trim())) {
    const hits = searchDocs(
      topic,
      sorted.map((e) => ({
        kind: "exchange" as const,
        at: e.at,
        text: `${e.user} ${e.reply} ${e.actions.join(" ").replace(/:/g, " ")}`,
        user: e.user,
        reply: e.reply,
      })),
      { now: opts.now, limit: max, minScore: 0.5 },
    );
    if (!hits.length) return `I couldn't find anything about “${clip(topic, 40)}” in your history.`;
    const byTime = [...hits].sort((a, b) => a.at - b.at);
    const list = byTime.map((h) => `“${clip(h.user ?? "", 60)}” (${stamp(h.at)})`).join(", ");
    return `About “${clip(topic, 40)}”, you asked: ${list}.`;
  }

  let label: string;
  let items: ArchiveEntry[];
  let withDay = false;
  const today = startOfDay(opts.now);
  if (/\byesterday\b/.test(t)) {
    label = "Yesterday";
    const from = startOfDay(today - 12 * HOUR);
    items = sorted.filter((e) => e.at >= from && e.at < today);
  } else if (/\b(today|this morning|this afternoon|this evening|tonight)\b/.test(t)) {
    label = "Today";
    items = sorted.filter((e) => e.at >= today);
  } else if (/\blast week\b|\bthis week\b/.test(t)) {
    label = "This past week";
    withDay = true;
    items = sorted.filter((e) => e.at >= opts.now - 7 * 24 * HOUR);
  } else if (/\b(last time|last session|last visit|previous session|before)\b/.test(t)) {
    label = "Last time";
    const earlier = sorted.filter((e) => e.session !== opts.session);
    const lastSession = earlier.at(-1)?.session;
    items = earlier.filter((e) => e.session === lastSession);
    withDay = true;
  } else {
    label = "Recently";
    withDay = true;
    items = sorted;
  }
  if (!items.length) {
    const scope =
      label === "Recently"
        ? "yet"
        : label === "Last time"
          ? "from an earlier visit"
          : `from ${label.toLowerCase()}`;
    return `I don't have anything archived ${scope}.`;
  }
  const recent = items.slice(-max);
  const more =
    items.length > recent.length
      ? ` (${items.length} in all; showing the latest ${recent.length})`
      : "";
  return `${label} you asked: ${quoteList(recent, withDay)}${more}.`;
}
