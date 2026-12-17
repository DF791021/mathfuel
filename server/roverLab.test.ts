import { afterEach, describe, it, expect, vi } from "vitest";
import express from "express";
import { once } from "node:events";
import { registerRoverLab, experiment } from "./roverLab";
import { suggest, recall, days30 } from "../client/src/moon/notebook";
import { labUrl, type Experiment } from "../shared/roverLab";
const first = { stride: 2, hops: 2, landing: 4 };
const second = { stride: 2, hops: 3, landing: 6 };
const input: Experiment = {
  examples: [first, second],
  challenge: { stride: 3, hops: 3 },
  select: "all",
};
async function get(env: string, path: string, release?: string) {
  vi.stubEnv("VERCEL_ENV", env);
  vi.stubEnv("MATHCOOL_RELEASE", release);
  const app = express();
  registerRoverLab(app);
  const server = app.listen(0, "127.0.0.1");
  try {
    await once(server, "listening");
    const addr = server.address();
    if (!addr || typeof addr === "string") throw Error("no port");
    const response = await fetch("http://127.0.0.1:" + addr.port + path);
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
  it("serves the prediction route only when MathCool is enabled", async () => {
    expect(await get("preview", labUrl(input))).toBe(200);
    expect(
      await get("preview", labUrl(input) + "?path=mathcool%2Fpredict")
    ).toBe(200);
    for (const env of ["production", "development", ""])
      expect(await get(env, labUrl(input))).toBe(404);
    expect(await get("production", labUrl(input), "1")).toBe(200);
    expect(await get("preview", labUrl(input), "0")).toBe(404);
    expect(await get("production", labUrl(input), "true")).toBe(404);
  });
  it("rejects free text, invalid observations, duplicate runs and large requests", async () => {
    const url = labUrl(input);
    for (const bad of [
      url + "&name=example",
      url.replace("all", "SELECT%201"),
      url.replace("2x2-4,2x3-6", "none"),
      url.replace("2x3-6", "2x2-4"),
      url.replace("2x2-4", "2x2-7"),
      url.replace("3x3", "1.1x2"),
      url.replace("3x3", "2x10"),
      url + "&runs=1x2-2",
      url + "x".repeat(5000),
    ]) {
      expect(await get("preview", bad)).toBe(400);
    }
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
