import { query } from "../shared/roverLab.js";
import { isMathCoolEnabled } from "../shared/mathCoolRelease.js";
import type express from "express";
import { z } from "zod";
import type { Build, Prediction, Experiment } from "../shared/roverLab.js";

const dimensions = {
  stride: z.int().min(1).max(3),
  hops: z.int().min(1).max(6),
};
const input = z
  .strictObject({
    examples: z
      .array(z.strictObject({ ...dimensions, landing: z.int().min(1).max(18) }))
      .min(1)
      .max(18),
    challenge: z.strictObject(dimensions),
    select: z.enum(["all", "first", "latest"]),
  })
  .refine(
    ({ examples }) =>
      new Set(examples.map(e => e.stride * 10 + e.hops)).size ===
        examples.length && examples.every(e => e.landing === e.stride * e.hops)
  );

// The rover simulator validates observations before learning. The learner
// itself sees only the records returned by SELECT, never the target label.
const rules = [
  { rule: "stride + hops", run: (x: Build) => x.stride + x.hops },
  { rule: "stride × hops", run: (x: Build) => x.stride * x.hops },
  { rule: "stride alone", run: (x: Build) => x.stride },
  { rule: "hops alone", run: (x: Build) => x.hops },
];
function learn(rows: Prediction["database"]["rows"], challenge: Build) {
  const fits = rules.filter(r => rows.every(row => r.run(row) === row.landing));
  // Active learning: choose the unseen run that separates the most rule
  // pairs. Prefer a small change from this experiment when scores tie.
  let next: Build | null = null;
  let best = -Infinity;
  for (let stride = 1; stride <= 3; stride++)
    for (let hops = 1; hops <= 6; hops++) {
      if (rows.some(r => r.stride === stride && r.hops === hops)) continue;
      const guesses = fits.map(r => r.run({ stride, hops }));
      const pairs = guesses.reduce(
        (n, g, i) => n + guesses.slice(i + 1).filter(v => v !== g).length,
        0
      );
      const distance =
        Math.abs(stride - challenge.stride) + Math.abs(hops - challenge.hops);
      const score =
        pairs * 100 -
        distance * 10 +
        (hops > challenge.hops ? 2 : 0) +
        (stride > challenge.stride ? 1 : 0);
      if (score > best) {
        next = { stride, hops };
        best = score;
      }
    }
  return {
    candidates: fits.map(r => ({ rule: r.rule, prediction: r.run(challenge) })),
    next,
  };
}

export async function experiment({
  examples,
  challenge,
  select,
}: Experiment): Promise<Prediction> {
  const { DatabaseSync } = process.getBuiltinModule(
    "node:sqlite"
  ) as typeof import("node:sqlite");
  const db = new DatabaseSync(":memory:");
  try {
    const create =
      "CREATE TABLE runs (id INTEGER PRIMARY KEY, stride INTEGER, hops INTEGER, landing INTEGER);";
    const insert = "INSERT INTO runs (stride, hops, landing) VALUES (?, ?, ?);";
    db.exec(create);
    const statement = db.prepare(insert);
    const bindings = examples.map(e => [e.stride, e.hops, e.landing]);
    for (const values of bindings) statement.run(...values);
    const rows = db
      .prepare(query[select])
      .all() as Prediction["database"]["rows"];
    const version = db.prepare("SELECT sqlite_version() AS version").get()!
      .version;
    return {
      database: {
        engine: "SQLite " + version,
        create,
        insert,
        bindings,
        select: query[select],
        rows,
      },
      model: "MathCool · rule learner v1",
      ...learn(rows, challenge),
    };
  } finally {
    db.close();
  }
}

export function registerRoverLab(app: express.Express) {
  if (!isMathCoolEnabled(process.env)) return;
  // A read-only, reproducible experiment. Validate only named path parameters before
  // creating a database. No arbitrary SQL or caller-defined column names.
  app.get("/api/mathcool/predict/:runs/:test/:select", async (req, res) => {
    const fields = z
      .strictObject({
        runs: z
          .string()
          .max(130)
          .regex(/^[1-3]x[1-6]-[1-9][0-9]?(,[1-3]x[1-6]-[1-9][0-9]?){0,17}$/),
        test: z.string().regex(/^[1-3]x[1-6]$/),
        select: z.enum(["all", "first", "latest"]),
      })
      .safeParse(req.params);
    if (!fields.success)
      return void res.status(400).json({ error: "Invalid run format" });
    const build = (key: string) => ({
      stride: Number(key[0]),
      hops: Number(key[2]),
    });
    const { runs, test, select } = fields.data;
    const data = input.safeParse({
      examples: runs
        .split(",")
        .map(key => ({ ...build(key), landing: Number(key.slice(4)) })),
      challenge: build(test),
      select,
    });
    if (!data.success)
      return void res.status(400).json({ error: "Invalid rover experiment" });
    try {
      res.json(await experiment(data.data));
    } catch {
      res.status(503).json({ error: "Lab unavailable" });
    }
  });
}
