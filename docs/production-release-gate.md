# MathFuel release control — draft PR #9

**HOLD. No production deployment, merge, DNS/alias alteration, or production-account integration without a separate explicit release decision.** CI success, a working preview, or a successful database seed is not promotion authorization.

## Candidate and environment
- [ ] Pin PR #9 exact reviewed head SHA and immutable preview URL; match build metadata and check GitHub Actions.
- [ ] Confirm production mathfuel.org and all existing production aliases still point to the pre-release deployment.
- [ ] Staging MySQL is separate, all seven reviewed migrations match, dedicated CRUD-only credential, REQUIRE SSL, trusted CA, encrypted session. No root credentials in Vercel. Verify certificate identity/hostname through proxy, access limits and credential rotation plan.
- [ ] Preview-only branch env variables, independent JWT secret, exact URL, no production secrets. Verify no outbound payment/email/provider calls during synthetic tests.

## Learning and family acceptance
- [ ] Curriculum seed explicit staging-only invocation; 15 domains, 47 skills, 350 questions (includes the original 7/24/120); rerun inserts zero. Preserve learner records and authored content. Confirm grade 1–5 focused pilot availability; do not claim full coverage or grades 6–12.
- [ ] Practice: correct and incorrect answers, hints, no repeated question in a session, closest available difficulty, 10 answered questions persist; unavailable grade/empty content produces clear message and no completed session or streak; existing session cannot be completed twice. Verify via browser and actual MySQL-backed authenticated integration tests.
- [ ] Parent: registration/login, empty state; valid invite links exactly one parent; wrong, expired, reused and simultaneous redemption tested; linked parent sees only linked child's progress; guest, student and unrelated parent denied; disconnect immediately revokes existing parent session's API access; browser reload/new session confirms. Exercise student-side revocation and durable invitation throttling; production remains guest-only until verified consent is approved.
- [ ] Confirm mission overview displayed to parent, including completed Make Ten and Bridge Through Ten, without raw answers or secrets. Verify accurate metrics, account switching, cache invalidation, password/reset and Google-parent identity flow; do not claim untested providers.
- [ ] Rover tasks, Moon Garden, Teach MathCool, secret SQL door, workshop, shop ledger, mission reload/persistence, auth boundaries and MathCool contextual replies pass regression on final exact preview.
- [ ] Validate MathCool default curated guidance and fallback; live external AI provider only after independently configured, approved and verified. Check privacy policy, age/parent consent, data retention/deletion, log redaction and reporting procedures.

## Controlled release
- [ ] Approve scoped production migration/seed plan, backups and tested restore, production-specific databases/credentials/host identity; never reuse staging credentials or test records.
- [ ] Record current production deployment/commit and rollback target. Promote only the exact accepted candidate after explicit owner approval; do not merge as a shortcut to promotion.
- [ ] Smoke-test live domain, www redirect, TLS, guest paths, registration/login (synthetic only), database health and errors; monitor and rollback against agreed triggers. Record final deployment, migration checks, change window and owner approval.
