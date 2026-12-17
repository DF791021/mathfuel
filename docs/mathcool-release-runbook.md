# Controlled MathCool release — PR #9

Status: **candidate only**. Do not merge or promote based on an available preview alone.

## Required evidence

- Exact PR #9 head: green Vercel preview with no TypeScript errors and green
  MathCool release checks (application and isolated-mysql jobs). The CI MySQL
  service migrates an empty loopback-only database, runs the real authenticated
  mission and shop harnesses, and disappears with the runner. No deployed or
  production database secrets are used. Both jobs must pass.
- Hosted preview: verify exact Git SHA, main navigation, all seven guide contexts,
  rover predictions, garden, Teach, workshop, and keyboard/mobile. Check that
  the same production-enabled code can be built without an external tutor.
- Hosted account checks are separate from CI. Configure dedicated, disposable
  MySQL credentials only for Preview / feature/mathcool-intelligence-foundation;
  use a unique JWT_SECRET (32+ random characters), VITE_APP_ID, and exact
  PUBLIC_APP_URL. Apply the reviewed seven Drizzle migrations to that isolated
  database only. Do not copy unverified credentials or learner data. Test
  fictional student/parent sessions, mission persistence, shop transactions and
  unauthorized access; verify refresh and logout. No real Stripe charges or email.
- The legacy generative tutor remains offline in all environments. Google parent
  sign-in remains separately preview-gated; it is not enabled by this release.

## Production release sequence (requires approval)

1. Confirm Vercel project mathfuel-preview and the verified live deployment
   `dpl_3y6T8dvrM5Z2Mu7RQsA9UD8Kj1Cv` (recheck immediately before release).
   It is an uploaded guest artifact without a confirmed Git commit. Preserve it
   as the rollback target and reconcile its functionality against the candidate
   before choosing the Git-linked production branch.
2. Review PR #8 against develop/v3 and PR #9 against PR #8 as a stacked release;
   resolve any divergence before merging. Do not bypass draft/checks or merge
   either PR until the evidence above is recorded and explicit approval given.
3. Verify production database identity, migration plan, backups, rollback/restore
   and auth configuration independently. Never run the disposable test harness
   against production. Keep Stripe, email, OAuth and remote model opt-ins off
   unless independently reviewed and intended.
4. Stage the reviewed immutable source SHA as a production-target deployment
   without assigning production domains (Vercel CLI `vercel deploy --prod --skip-domain`).
   Set `MATHCOOL_RELEASE=1` consistently for the approved production build and
   runtime, not merely the browser. Verify staged deployment, guest and API
   behavior, and approved non-destructive checks.
5. Only after a separate go decision, promote that inspected deployment.
   Verify mathfuel.org / www routing, HTTPS, health, logs, account access and
   mission/shop persistence. Abort if regressions, errors or privacy exposure
   occur. Roll back domains to the exact preserved deployment; database rollback
   is separate and requires the reviewed recovery plan.

Changing the flag requires a fresh build/deployment. Keep production untouched
until the release is approved. A green CI database job is not evidence that the
hosted preview has valid credentials.
