import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  askGrok,
  buildGrokRequest,
  GrokError,
  HISTORY_TURNS,
  parseGrokResponse,
  RESPONSE_SCHEMA,
  XAI_CHAT_URL,
} from "./grok.ts";
import type { AppStateSummary, ChatTurn } from "./types.ts";

const state: AppStateSummary = {
  mode: "orbit",
  theme: "aurora",
  sensitivity: 1.23456,
  source: "file",
  playing: true,
  fullscreen: false,
  trackTitle: "Night Drive",
  audio: {
    level: 0.61234,
    bass: 0.8,
    mid: 0.4,
    treble: 0.2,
    character: "bass-heavy",
    trend: "rising",
    tempoBpm: 124,
  },
};

function completion(content: unknown) {
  return {
    id: "x",
    choices: [
      {
        index: 0,
        message: {
          role: "assistant",
          content: typeof content === "string" ? content : JSON.stringify(content),
        },
      },
    ],
  };
}

function mockFetch(status: number, body: unknown, capture?: { url?: string; init?: RequestInit }) {
  return (async (url: string, init?: RequestInit) => {
    if (capture) {
      capture.url = url;
      capture.init = init;
    }
    return new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    });
  }) as unknown as typeof fetch;
}

describe("buildGrokRequest", () => {
  it("targets chat completions with a bearer key and strict JSON schema", () => {
    const req = buildGrokRequest({
      apiKey: "  xai-test  ",
      model: "grok-4.7",
      transcript: " make it punchier ",
      state,
      history: [],
    });
    assert.equal(req.url, XAI_CHAT_URL);
    assert.equal(req.url, "https://api.x.ai/v1/chat/completions");
    assert.equal(req.init.method, "POST");
    assert.equal(req.init.headers.Authorization, "Bearer xai-test");
    const body = JSON.parse(req.init.body);
    assert.equal(body.model, "grok-4.7");
    assert.equal(body.stream, false);
    assert.equal(body.reasoning_effort, "low");
    assert.equal(body.response_format.type, "json_schema");
    assert.equal(body.response_format.json_schema.strict, true);
    assert.deepEqual(body.response_format.json_schema.schema, RESPONSE_SCHEMA);
    assert.deepEqual(RESPONSE_SCHEMA.required, ["reply", "actions", "remember"]);
    assert.equal(body.messages.filter((m: { role: string }) => m.role === "system").length, 1);
    assert.equal(body.messages[0].role, "system");
    const last = body.messages.at(-1);
    assert.equal(last.role, "user");
    assert.match(last.content, /User said: "make it punchier"/);
    const ctx = JSON.parse(last.content.match(/App state: (\{.*\})/)[1]);
    assert.equal(ctx.sensitivity, 1.23);
    assert.equal(ctx.source, "file");
    assert.equal(ctx.track, "Night Drive");
    assert.deepEqual(ctx.audio, {
      level: 0.61,
      bass: 0.8,
      mid: 0.4,
      treble: 0.2,
      character: "bass-heavy",
      trend: "rising",
      tempoBpm: 124,
    });
  });

  it("omits reasoning_effort for models that do not take it", () => {
    const req = buildGrokRequest({
      apiKey: "k",
      model: "grok-4.20-0309-non-reasoning",
      transcript: "hi",
      state,
      history: [],
    });
    assert.equal(JSON.parse(req.init.body).reasoning_effort, undefined);
  });

  it("keeps only the recent conversation history", () => {
    const history: ChatTurn[] = Array.from({ length: 20 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: `turn ${i}`,
    }));
    const body = JSON.parse(
      buildGrokRequest({ apiKey: "k", model: "grok-4.7", transcript: "x", state, history }).init
        .body,
    );
    assert.equal(body.messages.length, HISTORY_TURNS + 2);
    assert.equal(body.messages[1].content, `turn ${20 - HISTORY_TURNS}`);
  });
});

describe("parseGrokResponse", () => {
  it("returns reply and validated actions", () => {
    const r = parseGrokResponse(
      completion({
        reply: "It's bass-heavy, so I switched to Bars and warmed it up with Ember.",
        actions: [
          { type: "setMode", mode: "bars" },
          { type: "setTheme", theme: "ember" },
          { type: "setSensitivity", value: 9 },
          { type: "setMode", mode: "spiral" },
          { type: "launchRockets" },
          { type: "setSource", source: "file" },
          { type: "toggleFullscreen" },
          { type: "pause" },
        ],
      }),
    );
    assert.match(r.reply, /bass-heavy/);
    assert.deepEqual(r.actions, [
      { type: "setMode", mode: "bars" },
      { type: "setTheme", theme: "ember" },
      { type: "setSensitivity", value: 2.4 },
      { type: "toggleFullscreen" },
      { type: "pause" },
    ]);
  });

  it("returns durable lessons from `remember`", () => {
    const r = parseGrokResponse(
      completion({
        reply: "Ember again.",
        actions: [{ type: "setTheme", theme: "ember" }],
        remember: ["Likes Ember at night", "", 7, "Prefers short replies", "third"],
      }),
    );
    assert.deepEqual(r.remember, ["Likes Ember at night", "Prefers short replies"]);
    const none = parseGrokResponse(completion({ reply: "Hi.", actions: [], remember: [] }));
    assert.equal(none.remember, undefined);
  });

  it("accepts fenced JSON and plain text", () => {
    const fenced = parseGrokResponse(
      completion(
        '```json\n{"reply":"Orbit it is.","actions":[{"type":"setMode","mode":"orbit"}]}\n```',
      ),
    );
    assert.deepEqual(fenced.actions, [{ type: "setMode", mode: "orbit" }]);
    const plain = parseGrokResponse(completion("Do you mean the colors or the shape?"));
    assert.equal(plain.reply, "Do you mean the colors or the shape?");
    assert.deepEqual(plain.actions, []);
  });

  it("reads tool-call arguments when content is empty", () => {
    const r = parseGrokResponse({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [
              {
                function: {
                  arguments: '{"reply":"Frost.","actions":[{"type":"setTheme","theme":"frost"}]}',
                },
              },
            ],
          },
        },
      ],
    });
    assert.deepEqual(r.actions, [{ type: "setTheme", theme: "frost" }]);
  });

  it("throws on empty or shapeless responses", () => {
    assert.throws(
      () => parseGrokResponse({}),
      (e: unknown) => e instanceof GrokError,
    );
    assert.throws(() => parseGrokResponse(completion("")), /empty/);
    assert.throws(() => parseGrokResponse(completion({ foo: 1 })), /expected format/);
  });
});

describe("askGrok (mocked fetch)", () => {
  const base = { apiKey: "xai-abc", model: "grok-4.7", transcript: "bars", state, history: [] };

  it("sends the built request and parses the reply", async () => {
    const capture: { url?: string; init?: RequestInit } = {};
    const r = await askGrok({
      ...base,
      fetchImpl: mockFetch(
        200,
        completion({ reply: "Bars.", actions: [{ type: "setMode", mode: "bars" }] }),
        capture,
      ),
    });
    assert.equal(capture.url, XAI_CHAT_URL);
    assert.equal((capture.init?.headers as Record<string, string>).Authorization, "Bearer xai-abc");
    assert.ok(capture.init?.signal);
    assert.deepEqual(r, { reply: "Bars.", actions: [{ type: "setMode", mode: "bars" }] });
  });

  it("refuses to call without a key", async () => {
    let called = false;
    await assert.rejects(
      askGrok({
        ...base,
        apiKey: " ",
        fetchImpl: (async () => {
          called = true;
          return new Response("{}");
        }) as unknown as typeof fetch,
      }),
      (e: unknown) => e instanceof GrokError && e.kind === "no-key",
    );
    assert.equal(called, false);
  });

  const cases: [number, unknown, string][] = [
    [401, { error: "Unauthorized" }, "auth"],
    [
      400,
      {
        code: "invalid-argument",
        error: "Incorrect API key provided. You can obtain an API key from https://console.x.ai.",
      },
      "auth",
    ],
    [429, { error: "Too many requests" }, "rate-limit"],
    [404, { error: "The model grok-9 does not exist" }, "model"],
    [503, { error: "overloaded" }, "server"],
    [400, { error: { message: "Bad thing" } }, "bad-response"],
  ];
  for (const [status, body, kind] of cases) {
    it(`maps HTTP ${status} to ${kind}`, async () => {
      await assert.rejects(
        askGrok({ ...base, fetchImpl: mockFetch(status, body) }),
        (e: unknown) => e instanceof GrokError && e.kind === kind && e.status === status,
      );
    });
  }

  it("maps fetch failures (offline / blocked) to a network error", async () => {
    await assert.rejects(
      askGrok({
        ...base,
        fetchImpl: (async () => {
          throw new TypeError("Failed to fetch");
        }) as unknown as typeof fetch,
      }),
      (e: unknown) => e instanceof GrokError && e.kind === "network" && /reach xAI/.test(e.message),
    );
  });

  it("times out slow responses", async () => {
    const hang = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () =>
          reject(new DOMException("aborted", "AbortError")),
        );
      })) as unknown as typeof fetch;
    await assert.rejects(
      askGrok({ ...base, fetchImpl: hang, timeoutMs: 30 }),
      (e: unknown) => e instanceof GrokError && e.kind === "timeout",
    );
  });
});

describe("background + continuity actions", () => {
  it("schema offers schedule / restoreLastSession / cancelScheduled", () => {
    const items = RESPONSE_SCHEMA.properties.actions.items.anyOf as {
      properties: { type: { const: string } };
    }[];
    const types = items.map((s) => s.properties.type.const);
    for (const t of ["schedule", "restoreLastSession", "cancelScheduled"])
      assert.ok(types.includes(t), t);
    const sched = items.find((s) => s.properties.type.const === "schedule") as unknown as {
      properties: { action: { anyOf: { properties: { type: { const: string } } }[] } };
    };
    assert.deepEqual(
      sched.properties.action.anyOf.map((s) => s.properties.type.const),
      ["setMode", "setTheme", "setSensitivity", "play", "pause"],
    );
  });

  it("sanitizes timed actions from Grok", () => {
    const r = parseGrokResponse(
      completion({
        reply: "In ten minutes it goes Frost.",
        actions: [
          { type: "schedule", delaySeconds: 600, action: { type: "setTheme", theme: "frost" } },
          { type: "schedule", delaySeconds: "2", action: { type: "setMode", mode: "bars" } },
          { type: "schedule", delaySeconds: 60, action: { type: "toggleFullscreen" } },
          { type: "schedule", delaySeconds: -5, action: { type: "pause" } },
          { type: "restoreLastSession" },
          { type: "cancelScheduled" },
        ],
        remember: [],
      }),
    );
    assert.deepEqual(r.actions, [
      { type: "schedule", delaySeconds: 600, action: { type: "setTheme", theme: "frost" } },
      { type: "schedule", delaySeconds: 5, action: { type: "setMode", mode: "bars" } },
      { type: "restoreLastSession" },
      { type: "cancelScheduled" },
    ]);
  });

  it("system prompt documents the new actions and local search context", () => {
    const req = buildGrokRequest({
      apiKey: "k",
      model: "grok-4.7",
      transcript: "x",
      state,
      history: [],
    });
    const sys = JSON.parse(req.init.body).messages[0].content as string;
    assert.match(sys, /schedule: run one setMode/);
    assert.match(sys, /restoreLastSession/);
    assert.match(sys, /Relevant past context/);
  });
});
