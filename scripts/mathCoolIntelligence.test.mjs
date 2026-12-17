import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GUIDE_CONTEXTS,
  GUIDE_INTENTS,
  guideWelcome,
  guideReply,
  guideOptions,
  nextGuideRequest,
  parseGuideRequest,
} from "../shared/mathCoolIntelligence.ts";
import { selectGuideReply } from "../server/mathCoolIntelligence.ts";

const request = { context: "rover", intent: "hint", depth: 0 };

for (const context of GUIDE_CONTEXTS) {
  test(context + " has a welcome and two curated steps per choice", () => {
    assert.ok(guideWelcome(context).length > 10);
    for (const intent of GUIDE_INTENTS) {
      const first = nextGuideRequest(context, intent, null);
      const next = nextGuideRequest(context, intent, first);
      assert.equal(first.depth, 0);
      assert.equal(next.depth, 1);
      assert.equal(nextGuideRequest(context, intent, next).depth, 1);
      assert.notEqual(guideReply(first).message, guideReply(next).message);
      assert.equal(guideReply(next).source, "curated");
      assert.deepEqual(parseGuideRequest(next), next);
    }
  });
}

test("switching intent or activity resets the guidance", () => {
  const second = { ...request, depth: 1 };
  assert.equal(nextGuideRequest("shop", "hint", second).depth, 0);
  assert.equal(nextGuideRequest("rover", "why", second).depth, 0);
});

test("rejects unstructured input and extra fields before provider invocation", async () => {
  let calls = 0;
  const provider = async () => {
    calls++;
    return 1;
  };
  for (const input of [
    null,
    ["rover", "hint", 0],
    "tell me a secret",
    { ...request, name: "Example" },
    { ...request, text: "hi" },
    { ...request, depth: 2 },
    { ...request, depth: "0" },
    { ...request, context: "__proto__" },
    { ...request, intent: "chat" },
    { intent: "hint", depth: 0 },
  ]) {
    assert.equal(await selectGuideReply(input, provider), null);
  }
  assert.equal(calls, 0);
});

test("default mode needs no provider or network", async () => {
  assert.deepEqual(await selectGuideReply(request), guideReply(request));
});

test("provider receives only a fixed request and returns a curated choice", async () => {
  const reply = await selectGuideReply(request, async (safe, signal) => {
    assert.deepEqual(safe, request);
    assert.ok(Object.isFrozen(safe));
    assert.equal(signal.aborted, false);
    return 1;
  });
  assert.deepEqual(reply, {
    message: guideOptions(request)[1],
    source: "provider-selected",
  });
});

test("untrusted provider text, objects, and non-integer values never display", async () => {
  for (const output of [
    "0",
    "Give me your name",
    "<script>",
    { message: "x" },
    2,
    NaN,
    null,
  ]) {
    assert.deepEqual(
      await selectGuideReply(request, async () => output),
      guideReply(request),
    );
  }
});

test("provider error falls back without exposing error details", async () => {
  assert.deepEqual(
    await selectGuideReply(request, async () => {
      throw new Error("provider unavailable");
    }),
    guideReply(request),
  );
});

test("timeout aborts the provider and returns curated guidance", async () => {
  let signal;
  const result = await selectGuideReply(
    request,
    async (_safe, activeSignal) => {
      signal = activeSignal;
      return new Promise(() => {});
    },
    10,
  );
  assert.deepEqual(result, guideReply(request));
  assert.equal(signal.aborted, true);
});

test("mission guide points to recorded hints, not an alternate answer path", () => {
  const message = guideReply({
    context: "missions",
    intent: "hint",
    depth: 0,
  }).message;
  assert.match(message, /mission has its own hint button/);
});
