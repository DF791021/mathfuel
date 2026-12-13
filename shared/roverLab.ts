export type Build = { stride: number; hops: number };
export type Example = Build & { landing: number };
export type Selection = "all" | "first" | "latest";
export type Experiment = {
  examples: Example[];
  challenge: Build;
  select: Selection;
};
export type Prediction = {
  database: {
    engine: string;
    create: string;
    insert: string;
    bindings: number[][];
    select: string;
    rows: (Example & { id: number })[];
  };
  model: "MathCool · rule learner v1";
  candidates: { rule: string; prediction: number }[];
  next: Build | null;
};
export const query = {
  all: "SELECT * FROM runs ORDER BY id;",
  first: "SELECT * FROM runs ORDER BY id LIMIT 1;",
  latest: "SELECT * FROM runs ORDER BY id DESC LIMIT 1;",
};
