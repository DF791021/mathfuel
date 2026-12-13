import { afterEach, describe, it, expect, vi } from "vitest";
import express from "express";
import { once } from "node:events";
import { registerRoverLab, experiment } from "./roverLab";
import { suggest, recall, days30 } from "../client/src/moon/notebook";
import type { Experiment } from "../shared/roverLab";
const first = { stride: 2, hops: 2, landing: 4 };
const second = { stride: 2, hops: 3, landing: 6 };
const input: Experiment = {
  examples: [first, second],
  challenge: { stride: 3, hops: 3 },
  select: "all",
};
async function post(env: string, body: unknown) {
  vi.stubEnv("VERCEL_ENV", env);
  const app = express();
  registerRoverLab(app);
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("no port");
    const response = await fetch(
      "http://127.0.0.1:" + addr.port + "/api/mathcool/predict",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    );
    await response.text();
    return response.status;
  } finally {
    server.close();
  }
}
afterEach(() => {
  vi.unstubAllEnvs();
});
describe("MathCool preview", () => {
  it("uses actual SQLite rows with bound numbers and changes hypotheses with selection", async () => {
    const firstOnly = await experiment({ ...input, select: "first" });
    expect(firstOnly.database.engine).toMatch(/^SQLite 3/);
    expect(firstOnly.database.rows).toEqual([{ id: 1, ...first }]);
    expect(firstOnly.database.bindings).toEqual([
      [2, 2, 4],
      [2, 3, 6],
    ]);
    expect(firstOnly.candidates.map(r => r.prediction)).toEqual([6, 9]);
    const both = await experiment(input);
    expect(both.database.rows).toHaveLength(2);
    expect(both.candidates).toEqual([{ rule: "stride × hops", prediction: 9 }]);
    expect(
      (await experiment({ ...input, select: "latest" })).database.rows
    ).toEqual([{ id: 2, ...second }]);
    const again = await experiment({
      ...input,
      examples: [first],
      challenge: { stride: 2, hops: 2 },
    });
    expect(again.database.rows).toEqual([{ id: 1, ...first }]);
    expect(again.next).toEqual({ stride: 2, hops: 3 });
  });
  it("keeps the correct hypothesis for all legal builds", async () => {
    for (let stride = 1; stride <= 3; stride++)
      for (let hops = 1; hops <= 6; hops++) {
        const out = await experiment({ ...input, challenge: { stride, hops } });
        expect(out.candidates.map(r => r.prediction)).toEqual([stride * hops]);
      }
  });
  it("serves the prediction route only in preview", async () => {
    expect(await post("preview", input)).toBe(200);
    for (const env of ["production", "development", ""])
      expect(await post(env, input)).toBe(404);
  });
  it("rejects free text, invalid observations, duplicate runs and large requests", async () => {
    for (const bad of [
      { ...input, name: "example" },
      { ...input, select: "SELECT 1" },
      { ...input, examples: [] },
      { ...input, examples: [first, first] },
      { ...input, examples: [{ ...first, landing: 7 }] },
      { ...input, challenge: { stride: 1.1, hops: 2 } },
      { ...input, challenge: { stride: 2, hops: 10 } },
    ]) {
      expect(await post("preview", bad)).toBe(400);
    }
    expect(await post("preview", { extra: "x".repeat(5000) })).toBe(413);
  });
  it("expires and sanitizes optional device notes, adapts the next test", () => {
    const notes = [{ ...second, assisted: true }];
    const raw = JSON.stringify({
      time: 10,
      notes: [{ ...notes[0], other: "ignore" }],
    });
    expect(recall(raw, 12)).toEqual(notes);
    expect(recall(raw, 10 + days30)).toBeNull();
    expect(recall("broken", 12)).toBeNull();
    expect(recall(JSON.stringify({ time: 10, notes: [null] }), 12)).toBeNull();
    expect(suggest(notes)).toEqual({ stride: 2, hops: 4 });
    expect(suggest([{ ...second, assisted: false }])).toEqual({
      stride: 2,
      hops: 2,
    });
  });
});
