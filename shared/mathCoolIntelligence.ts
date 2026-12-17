// MathCool's public, curated conversation library. No account or learner data.
export const MATHCOOL_PERSONA = {
  name: "MathCool",
  purpose:
    "Help learners discover how things work, one small experiment at a time.",
  teachingRules: [
    "Let the learner lead. Ask a small question before offering another step.",
    "Celebrate effort, curiosity, and evidence rather than speed or scores.",
    "Own mistakes and invite learners to test ideas instead of trusting guesses.",
    "Never ask for names, contact details, secrets, or personal information.",
    "Encourage a trusted grown-up or teacher when the learner needs more help.",
  ],
} as const;

export const GUIDE_INTENTS = ["next", "hint", "why"] as const;
export type GuideIntent = (typeof GUIDE_INTENTS)[number];
export const GUIDE_LABELS: Record<GuideIntent, string> = {
  next: "What can I try?",
  hint: "Give me a hint",
  why: "Why does it work?",
};

type Conversation = {
  welcome: string;
  replies: Record<GuideIntent, readonly [string, string]>;
};

const conversations = {
  rover: {
    welcome:
      "You're driving. I'm counting. I added 3 and 2 to get 5. Does a rover work that way? Let's find out.",
    replies: {
      next: [
        "Pick a landing spot before we ride. Then watch each hop.",
        "Try a new ride. Does your first rule still work?",
      ],
      hint: [
        "Draw one mark for each hop.",
        "Start at zero. Count the same number on each hop.",
      ],
      why: [
        "A guess is an idea. A test gives us evidence.",
        "Two rules can fit one ride. Try a ride that tells them apart.",
      ],
    },
  },
  teach: {
    welcome: "You are the teacher! Show me a run. Then we can test my rule.",
    replies: {
      next: [
        "Build a rover. Predict where it will land before you run it.",
        "Change one part of the build and compare the two runs.",
      ],
      hint: [
        "Look for two rules that fit the same run.",
        "Pick a run where those rules predict different landings.",
      ],
      why: [
        "I can learn a rule from examples. One example can fool me.",
        "A new test can show which rule works. Even a good guess can be wrong.",
      ],
    },
  },
  garden: {
    welcome: "Let's plan a path to the flower. Can you find more than one way?",
    replies: {
      next: [
        "Choose a hop size. Predict the landing before you drive.",
        "Try a different hop size. Can you reach the same flag?",
      ],
      hint: [
        "Trace the hops with your finger. Start at zero.",
        "Check the distance to the flag. Think about equal jumps.",
      ],
      why: [
        "Equal hops make a pattern we can count.",
        "Different builds can reach the same place. Compare their hops.",
      ],
    },
  },
  shop: {
    welcome:
      "You're the shopkeeper! Let's see what happens when you make choices.",
    replies: {
      next: [
        "Pick an offer. Guess how many pretend visitors might buy.",
        "After this round, compare it with a different offer.",
      ],
      hint: [
        "Count the shirts sold and the shirts left.",
        "Look at each sale record. Add the sale amounts to find the total.",
      ],
      why: [
        "A sale changes the stock and the money records.",
        "Price alone does not tell the whole story. Compare costs and sales.",
      ],
    },
  },
  "workshop-door": {
    welcome: "This door has two clues. You can explore at your own pace.",
    replies: {
      next: [
        "Try the number clue first. Then think about the word clue.",
        "Ask a teacher or grown-up to explore the clues with you.",
      ],
      hint: [
        "Draw ten spaces. Fill six, then count the empty spaces.",
        "Think about the first sound of the word a database stores.",
      ],
      why: [
        "Clues let us practice thinking before we see how things work.",
        "The workshop shows how a small action becomes a record.",
      ],
    },
  },
  workshop: {
    welcome:
      "Let's look behind the screen. Every record tells part of a story.",
    replies: {
      next: [
        "Follow one sample answer from the screen into a record.",
        "Look at a sample query. What rows do you think it will find?",
      ],
      hint: [
        "Each row describes one event. Each column describes a part of it.",
        "Try reading the column names before looking at the values.",
      ],
      why: [
        "A database keeps facts in a form we can find again.",
        "A query asks a question about records. The result helps us check our idea.",
      ],
    },
  },
  missions: {
    welcome: "Small steps build big ideas. Pick a mission when you're ready.",
    replies: {
      next: [
        "Choose a mission, try it at your own pace, and use its hint if you need one.",
        "Try again after a break. See what you can work out on your own.",
      ],
      hint: [
        "The mission has its own hint button. Use it when you get stuck.",
        "Try drawing the idea on paper. Use the mission's help for a problem.",
      ],
      why: [
        "Practice helps us find a way to think, not just an answer.",
        "We can learn from a mistake. A teacher can help you choose what to practice.",
      ],
    },
  },
} as const satisfies Record<string, Conversation>;

export type GuideContext = keyof typeof conversations;
export const GUIDE_CONTEXTS = Object.keys(conversations) as GuideContext[];

export type GuideRequest = {
  context: GuideContext;
  intent: GuideIntent;
  depth: 0 | 1;
};
export type GuideReply = {
  message: string;
  source: "curated" | "provider-selected";
};

// Reject anything except the exact, closed request format at a trust boundary.
export function parseGuideRequest(value: unknown): GuideRequest | null {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return null;
  const input = value as Record<string, unknown>;
  const keys = Object.keys(input);
  if (
    keys.length !== 3 ||
    !keys.every((k) => ["context", "intent", "depth"].includes(k))
  )
    return null;
  const { context, intent, depth } = input;
  if (
    !GUIDE_CONTEXTS.includes(context as GuideContext) ||
    !GUIDE_INTENTS.includes(intent as GuideIntent) ||
    (depth !== 0 && depth !== 1)
  )
    return null;
  return {
    context: context as GuideContext,
    intent: intent as GuideIntent,
    depth,
  };
}

export function guideWelcome(context: GuideContext): string {
  return conversations[context].welcome;
}

export function guideOptions(request: GuideRequest): readonly [string, string] {
  return conversations[request.context].replies[request.intent];
}

export function nextGuideRequest(
  context: GuideContext,
  intent: GuideIntent,
  previous: GuideRequest | null,
): GuideRequest {
  return {
    context,
    intent,
    depth: previous?.context === context && previous.intent === intent ? 1 : 0,
  };
}

export function guideReply(request: GuideRequest): GuideReply {
  return { message: guideOptions(request)[request.depth], source: "curated" };
}
