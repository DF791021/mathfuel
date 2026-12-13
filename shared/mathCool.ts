import type { MissionOverview, MissionView } from "./missions.js";

type Question = NonNullable<MissionView["question"]>;
type Evidence = {
  wrongAnswers: number[];
  hintsUsed: number;
  answer: number | null;
};
export type Guidance = {
  message: string;
  interactive: boolean;
  repeat: boolean;
};

// Scores and eligibility stay with the existing mission engine. No separate profile.
export function coach(
  q: Question,
  step: Evidence,
  previous?: Evidence
): Guidance {
  const gap = 10 - q.a;
  const rest = q.b - gap;
  const last = step.wrongAnswers.at(-1);
  const repeat =
    !!previous && (previous.wrongAnswers.length > 0 || previous.hintsUsed > 0);
  const interactive = !q.solved && (last !== undefined || step.hintsUsed > 0);
  let message: string;
  if (q.solved) {
    const math =
      q.kind === "bridge-rest"
        ? `You moved ${gap}. That left ${rest} in reserve.`
        : q.kind === "bridge-total"
          ? `One full ten and ${rest} more make ${q.a + q.b}.`
          : `${q.a} blue and ${gap} gold make ten.`;
    const own = repeat && last === undefined && !step.hintsUsed;
    message = (own ? "You did this step on your own this time! " : "") + math;
  } else if (interactive) {
    const switchStrategy = step.wrongAnswers.length + step.hintsUsed >= 2;
    if (q.kind === "bridge-rest") {
      message = switchStrategy
        ? "Cover the full tank. Tap each spare cell once. How many did you tap?"
        : last === gap
          ? "That’s how many you moved. Count just the ones left below."
          : `The tank took ${gap} of your ${q.b} cells. Tap only the ones left in reserve.`;
    } else if (q.kind === "bridge-total") {
      message = switchStrategy
        ? "Say ten. Tap a spare cell and say the next number. Keep going."
        : last === rest
          ? "You counted the spares. Include the full tank too. Start at ten."
          : "Hold ten in your head. Count on as you tap the spares.";
    } else {
      message = switchStrategy
        ? `Try counting up from ${q.a}. Tap one empty spot for each new number until ten.`
        : last === q.a
          ? "That’s what we started with. Tap the empty spots instead."
          : last !== undefined
            ? (last < gap
                ? "That would leave a gap."
                : "That’s more than will fit.") + " Tap each empty spot once."
            : "Fill each empty spot with a tap. How many did you add?";
    }
  } else if (repeat) {
    message = "New problem. Same step. Can you do it on your own?";
  } else {
    message =
      q.kind === "bridge-rest"
        ? "The tank is full. What’s left for later?"
        : q.kind === "bridge-total"
          ? "Your tank and the spares go together. How many in all?"
          : "Our rocket holds ten fuel cells. How many more will fit?";
  }
  return { message, interactive, repeat };
}

export function chooseMission(overview: MissionOverview) {
  const list = overview.missions;
  const active = list.find(m => m.activeRunId);
  const first = list.find(m => m.id === "make-ten");
  const bridge = list.find(m => m.id === "bridge-ten");
  if (active)
    return {
      mission: active,
      message: `Your ${active.title} flight is saved. Let’s pick up where you stopped.`,
    };
  if (!first || !bridge) return null;
  if (!first.latest)
    return {
      mission: first,
      message: "Let’s fuel a rocket. Can you fill ten spaces with two groups?",
    };
  const mostRecent =
    bridge.latest &&
    Date.parse(bridge.latest.completedAt) > Date.parse(first.latest.completedAt)
      ? bridge
      : first;
  if (mostRecent.latest && mostRecent.latest.independent < 4) {
    const r = mostRecent.latest;
    return {
      mission: mostRecent,
      message: `Last flight you solved ${r.independent} of ${r.problemCount} on your own. Let’s try ${mostRecent.title} with new numbers.`,
    };
  }
  if (first.readiness.status === "ready") {
    return {
      mission: bridge,
      message:
        "You made ten in two strong flights. Now let’s use ten to add bigger numbers.",
    };
  }
  return {
    mission: first,
    message: `You solved ${first.latest.independent} of ${first.latest.problemCount} on your own in Make Ten. Try a fresh set after a break.`,
  };
}
