import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { chooseMission } from "../shared/mathCool";
import {
  applyMissionAction,
  createMissionState,
  missionView,
  summarizeMission,
  type MissionRecord,
} from "./missions/engine";
import {
  MISSION_DEFINITIONS,
  type MissionId,
  type MissionOverview,
} from "../shared/missions";
import { aiTutorRouter } from "./routers/aiTutor";
import { invokeLLM } from "./_core/llm";

vi.mock("./_core/llm", () => ({ invokeLLM: vi.fn() }));
vi.mock("./db", () => ({
  getProblemById: async () => ({
    questionText: "8 + 2",
    difficulty: 1,
    problemType: "addition",
    hintSteps: ["Count on."],
  }),
}));

beforeEach(() => {
  vi.stubEnv("VERCEL_ENV", "preview");
  vi.stubEnv("MATHCOOL_RELEASE", undefined);
  vi.stubEnv("VERCEL_GIT_COMMIT_REF", "feature/mathcool-intelligence-foundation");
  vi.stubEnv("DATABASE_URL", "mysql://fixture:fictional@staging.invalid/mathfuel_staging");
});
afterEach(() => vi.unstubAllEnvs());
function create(missionId: MissionId = "make-ten") {
  const state = createMissionState(missionId);
  Object.assign(state.problems[0], {
    a: 8,
    b: missionId === "make-ten" ? 2 : 5,
  });
  let run: MissionRecord = {
    id: randomUUID(),
    studentId: 1,
    missionId,
    state,
    createdAt: new Date(),
    completedAt: null,
    status: "in_progress",
    revision: 0,
    contentVersion: 1,
  };
  const view = () => missionView(run);
  function act(action: "answer" | "hint" | "next", answer?: number) {
    run = applyMissionAction(run, {
      runId: run.id,
      expectedRevision: run.revision,
      actionId: randomUUID(),
      action,
      answer: answer?.toString(),
    });
    return view().question?.guidance;
  }
  function solve() {
    const q = view().question!;
    return act(
      "answer",
      q.kind === "bridge-total"
        ? q.a + q.b
        : q.kind === "bridge-rest"
          ? q.b - (10 - q.a)
          : 10 - q.a
    );
  }
  function finish() {
    while (run.status !== "completed") {
      if (!view().question?.solved) solve();
      act("next");
    }
    return summarizeMission(run)!;
  }
  return { act, view, solve, finish };
}
it("offers hands-on help only after recorded support and fades it on a new problem", () => {
  const m = create();
  expect(m.view().question?.guidance?.interactive).toBe(false);
  expect(m.act("answer", 8)?.message).toMatch(/started/);
  expect(m.act("answer", 9)?.message).toMatch(/counting up/);
  expect(m.view().question?.guidance?.interactive).toBe(true);
  m.solve();
  expect(m.act("next")).toMatchObject({ repeat: true, interactive: false });
  expect(m.solve()?.message).toMatch(/on your own/);
  expect(m.finish()).toMatchObject({
    independent: 4,
    wrongAnswers: 2,
    afterSupport: { opportunities: 1, independent: 1 },
  });
});
it.each([
  [1, "leave a gap"],
  [4, "more than will fit"],
] as const)("distinguishes wrong guesses %i", (guess, words) => {
  expect(create().act("answer", guess)?.message).toContain(words);
});
it("separates transferred fuel, remainder and total", () => {
  const m = create("bridge-ten");
  m.solve();
  m.act("next");
  expect(m.act("answer", 2)?.message).toMatch(/moved/);
  m.solve();
  m.act("next");
  expect(m.act("answer", 3)?.message).toMatch(/spares/);
  expect(m.finish().afterSupport).toEqual({ opportunities: 1, independent: 1 });
});
it("requires all steps of the next problem to be independent and excludes a final hint without a follow-up", () => {
  const m = create("bridge-ten");
  for (let i = 0; i < 5; i++) {
    for (let step = 0; step < 3; step++) {
      if (
        (i === 0 && step === 0) ||
        (i === 1 && step === 2) ||
        (i === 4 && step === 2)
      )
        m.act("hint");
      m.solve();
      m.act("next");
    }
  }
  expect(m.finish()).toMatchObject({
    independent: 2,
    hintsUsed: 3,
    afterSupport: { opportunities: 2, independent: 1 },
  });
});
it("reports no opportunities when no help was needed", () => {
  expect(create().finish().afterSupport).toEqual({
    opportunities: 0,
    independent: 0,
  });
});
it("leaves an unflagged production deployment unchanged", () => {
  vi.stubEnv("VERCEL_ENV", "production");
  const m = create();
  expect(m.act("hint")).toBeUndefined();
  expect(m.finish()).not.toHaveProperty("afterSupport");
});
it("resumes a saved mission before choosing a challenge from readiness", () => {
  const overview: MissionOverview = {
    missions: MISSION_DEFINITIONS.map(m => ({
      ...m,
      readiness: { status: "new", label: "", explanation: "" },
      activeRunId: null,
      latest: null,
    })),
  };
  const [first, bridge] = overview.missions;
  expect(chooseMission(overview)?.mission).toBe(first);
  first.latest = create().finish();
  expect(chooseMission(overview)?.mission).toBe(first);
  first.readiness.status = "ready";
  expect(chooseMission(overview)?.mission).toBe(bridge);
  first.activeRunId = "resume";
  expect(chooseMission(overview)?.mission).toBe(first);
});
it("uses the reviewed lesson hint without calling a model on preview", async () => {
  const caller = aiTutorRouter.createCaller({ user: { id: 1, email: "learner@example.test" } } as any);
  const result = await caller.getAIHint({
    problemId: 1,
    hintsUsed: 0,
    previousHints: [],
  });
  expect(result).toEqual({ hint: "Count on.", isAI: false });
  expect(invokeLLM).not.toHaveBeenCalled();
});

it("enables recorded mission guidance in an explicitly released production build", () => {
  vi.stubEnv("VERCEL_ENV", "production");
  vi.stubEnv("MATHCOOL_RELEASE", "1");
  const m = create();
  expect(m.act("hint")).toBeDefined();
  expect(m.finish()).toHaveProperty("afterSupport");
});
it.each(["preview"])(
  "uses reviewed lesson content without calling a model in %s even with the release flag enabled",
  async (environment) => {
    vi.stubEnv("VERCEL_ENV", environment);
    vi.stubEnv("MATHCOOL_RELEASE", "1");
    const caller = aiTutorRouter.createCaller({ user: { id: 1, email: "learner@example.test" } } as any);
    expect(await caller.getAIHint({ problemId: 1, hintsUsed: 0, previousHints: [] }))
      .toEqual({ hint: "Count on.", isAI: false });
    expect((await caller.getAIExplanation({ problemId: 1, studentAnswer: "10", isCorrect: true })).isAI).toBe(false);
    expect((await caller.getSessionSummary({ totalProblems: 1, correctAnswers: 1, hintsUsed: 0, streak: 1 })).isAI).toBe(false);
    expect(invokeLLM).not.toHaveBeenCalled();
  }
);


it.each(["production", "development"])("denies learner tutor endpoints in %s even with the release flag", async environment => {
  vi.stubEnv("VERCEL_ENV", environment);
  vi.stubEnv("MATHCOOL_RELEASE", "1");
  const caller = aiTutorRouter.createCaller({ user: { id: 1, email: "learner@example.test" } } as any);
  await expect(caller.getAIHint({ problemId: 1, hintsUsed: 0, previousHints: [] })).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  expect(invokeLLM).not.toHaveBeenCalled();
});
