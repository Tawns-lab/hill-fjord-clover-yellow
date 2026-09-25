import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { makeEntry, type ArchiveEntry } from "./archive.ts";
import { buildMemoryContext, emptyMemory, recordExchange } from "./memory.ts";
import {
  answerRecall,
  buildSearchDocs,
  isRecallQuery,
  relevantNote,
  searchDocs,
  tokenize,
  type SearchDoc,
} from "./search.ts";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
// Local noon, so "yesterday"/"today" boundaries are stable in any timezone.
const NOW = new Date(2026, 8, 25, 12, 0).getTime();

function entry(user: string, at: number, session = "s-old", reply = "ok", actions: string[] = []) {
  return makeEntry({ at, session, user, reply, actions, via: "grok" });
}

function doc(text: string, at: number, kind: SearchDoc["kind"] = "exchange"): SearchDoc {
  return { kind, at, text, user: text, reply: "" };
}

describe("tokenize", () => {
  it("lowercases, drops stopwords and light-stems", () => {
    assert.deepEqual(tokenize("What did I ask about the Frost themes yesterday?"), [
      "frost",
      "theme",
    ]);
    assert.deepEqual(tokenize("Switching to glowing embers"), ["switch", "glow", "ember"]);
  });
});

describe("searchDocs ranking", () => {
  it("ranks documents that cover more (and rarer) query terms first", () => {
    const docs = [
      doc("make it warmer please", NOW - 3 * DAY),
      doc("frost theme with wave mode", NOW - 3 * DAY),
      doc("frost theme", NOW - 3 * DAY),
      doc("bars mode", NOW - 3 * DAY),
    ];
    const hits = searchDocs("frost wave", docs, { now: NOW });
    assert.equal(hits[0]!.text, "frost theme with wave mode");
    assert.equal(hits[1]!.text, "frost theme");
    assert.ok(!hits.some((h) => h.text === "bars mode"), "non-matching docs are excluded");
  });

  it("boosts recent matches over equally relevant old ones", () => {
    const docs = [
      doc("ember theme for tonight", NOW - 30 * DAY),
      doc("ember theme for tonight", NOW - HOUR),
    ];
    const hits = searchDocs("ember tonight", docs, { now: NOW });
    assert.equal(hits.length, 2);
    assert.equal(hits[0]!.at, NOW - HOUR);
    assert.ok(hits[0]!.score > hits[1]!.score);
  });

  it("matches word prefixes (sensitive ~ sensitivity) at reduced weight", () => {
    const hits = searchDocs("sensitivity", [doc("make it more sensitive", NOW - DAY)], {
      now: NOW,
      minScore: 0,
    });
    assert.equal(hits.length, 1);
  });

  it("respects limit and returns nothing for stopword-only queries", () => {
    const docs = Array.from({ length: 10 }, (_, i) => doc(`orbit number ${i}`, NOW - i * HOUR));
    assert.equal(searchDocs("orbit", docs, { now: NOW, limit: 3 }).length, 3);
    assert.deepEqual(searchDocs("what did I ask", docs, { now: NOW }), []);
  });
});

describe("buildSearchDocs + relevantNote", () => {
  it("searches archive, digests and lessons but skips turns already sent verbatim", () => {
    let mem = emptyMemory();
    mem = recordExchange(mem, {
      user: "frost please",
      reply: "Frost it is",
      actions: [{ type: "setTheme", theme: "frost" }],
      remember: ["Likes Frost when studying"],
      at: NOW - HOUR,
      session: "s-now",
      via: "grok",
    });
    mem = {
      ...mem,
      sessions: [
        {
          session: "s-x",
          startedAt: NOW - 5 * DAY,
          endedAt: NOW - 5 * DAY,
          exchanges: 2,
          summary: "“frost and wave” → setTheme:frost",
        },
      ],
    };
    const archive: ArchiveEntry[] = [
      entry("frost please", NOW - HOUR, "s-now", "Frost it is", ["setTheme:frost"]),
      entry("icy frost look for studying", NOW - 2 * DAY, "s-old", "Frost on", ["setTheme:frost"]),
    ];
    // Same timestamp/session as the verbatim turn → skipped.
    archive[0] = { ...archive[0]!, at: NOW - HOUR, session: "s-now" };
    const docs = buildSearchDocs(archive, mem);
    assert.equal(docs.filter((d) => d.kind === "exchange").length, 1);
    const hits = searchDocs("frost studying", docs, { now: NOW });
    assert.deepEqual(new Set(hits.map((h) => h.kind)), new Set(["exchange", "lesson", "digest"]));
    const lines = relevantNote(hits);
    assert.match(lines[0]!, /^Relevant past context/);
    assert.ok(
      lines.some((l) =>
        /^- \[\w{3} \w{3} \d+ \d\d:\d\d\] user: “icy frost look for studying” → AURA: “Frost on” \(setTheme:frost\)$/.test(
          l,
        ),
      ),
      lines.join("\n"),
    );
    assert.deepEqual(relevantNote([]), []);
  });

  it("search lines end up in the memory note sent to Grok", () => {
    const ctx = buildMemoryContext(emptyMemory(), {
      now: NOW,
      session: "s1",
      extraLines: [
        "Relevant past context (local search for this request, best first):",
        "- [x] user: “frost”",
      ],
    });
    assert.match(ctx.note, /Memory from past AURA sessions/);
    assert.match(ctx.note, /Relevant past context/);
    assert.equal(buildMemoryContext(emptyMemory(), { now: NOW, session: "s1" }).note, "");
  });
});

describe("offline recall", () => {
  const archive = [
    entry("bars mode", NOW - 30 * HOUR, "s-a"),
    entry("ember theme", NOW - 26 * HOUR, "s-a"),
    entry("frost in 10 minutes", NOW - 2 * HOUR, "s-b"),
    entry("orbit please", NOW - 10 * 60_000, "s-now"),
  ];

  it("recognises recall questions", () => {
    assert.ok(isRecallQuery("What did I ask yesterday?"));
    assert.ok(isRecallQuery("remind me what I said last time"));
    assert.ok(isRecallQuery("search my history for frost"));
    assert.ok(!isRecallQuery("switch to frost"));
  });

  it("lists yesterday's asks in order", () => {
    const r = answerRecall("what did I ask yesterday?", archive, { now: NOW, session: "s-now" });
    assert.match(
      r!,
      /^Yesterday you asked: “bars mode” \(\d\d:\d\d\) and “ember theme” \(\d\d:\d\d\)\.$/,
    );
  });

  it("answers today / last time / topic questions", () => {
    assert.match(
      answerRecall("what did I ask today", archive, { now: NOW, session: "s-now" })!,
      /^Today you asked: “frost in 10 minutes”.*“orbit please”/,
    );
    assert.match(
      answerRecall("what did I say last time?", archive, { now: NOW, session: "s-now" })!,
      /^Last time you asked: “frost in 10 minutes”/,
    );
    assert.match(
      answerRecall("did I ask about ember", archive, { now: NOW, session: "s-now" })!,
      /^About “ember”, you asked: “ember theme”/,
    );
    assert.match(
      answerRecall("search my history for tide", archive, { now: NOW, session: "s-now" })!,
      /couldn't find anything about “tide”/,
    );
  });

  it("says so when nothing is archived, and ignores non-recall text", () => {
    assert.equal(
      answerRecall("what did I ask yesterday", [], { now: NOW, session: "s" }),
      "I don't have anything archived from yesterday.",
    );
    assert.equal(answerRecall("bars", archive, { now: NOW, session: "s" }), null);
  });
});
