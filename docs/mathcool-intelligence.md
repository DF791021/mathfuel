# MathCool: the central learning personality

MathCool is a curious co-explorer, not an answer machine or a substitute for a teacher.
Mathematics is the entry point; experimentation, reasoning, evidence, and real-world
problem solving are the destination. The learner takes the wheel.

## This foundation

- Shared personality and curated draft language in `shared/mathCoolIntelligence.ts`.
- Existing rover introduction becomes a small, choice-driven conversation. The same
  three choices are available in Teach MathCool, Moon Garden, My Shop, the two
  workshop stages, and the mission chooser. Choices reveal a second scaffold on
  repeat; switching activities resets the current conversation.
- The coach never derives or changes scores, progresses missions, opens the workshop,
  or writes a shop record. Active mission hints remain part of the recorded mission
  engine. This avoids creating a second, unrecorded route to answers.
- The existing tutor prompt adopts the shared purpose and teaching rules. The tutor
  uses reviewed lesson hints in every environment, not a network model.
- The shared release policy controls the existing `MF_ROVER_PREVIEW` UI gate, rover
  API and mission coach. Preview defaults on; production requires `MATHCOOL_RELEASE=1`
  at build and runtime. The curated guide works without an account, external API,
  key, database, or additional dependencies.

## Provider boundary and child safety

The preview's interactive guide is deterministic, not a live generative chat.
The server-only `selectGuideReply` adapter is deliberately not exposed as a route
or wired to a remote model. A future trusted provider can select only one of two
curated replies for each context and intent. It cannot supply text to render,
and receives only context, intent, and depth. Unknown fields and invalid inputs
are rejected; invalid output, failure, and timeout fall back to curated guidance.
No free-text input, conversation logs, cross-session memory, learner identifiers,
analytics, new telemetry, external calls, or new data schema are introduced.

Production generative tutoring is outside this foundation: the existing legacy
provider is not invoked in any environment. Feedback persistence is unchanged.
Both paths require a separate authorization, retention, child-data and model-output
review before making this guide generative. Do not
interpret the adapter as consent, a completed safety audit, or a compliance claim.

## Review and verification

Run `pnpm test:mathcool` with Node 24. It exercises every activity and choice,
follow-up state, strict inputs, approved output, fallback and timeout. Also run
`pnpm test`, `pnpm check`, and `VERCEL_ENV=preview pnpm build` in a complete
checkout. Walk through the existing rover modal, garden, teach, shop, workshop,
mission chooser and scored mission hints using fictional accounts; check mobile,
keyboard navigation, reader announcements, and existing save behavior.

Do not merge or promote this draft until the combined v3 preview and its
production-source discrepancy have been resolved. Do not connect a remote model
until a separately reviewed privacy and safety plan, provider budget/rate limits,
and a tested operational fallback are in place.
