# MathFuel Guest SQL Lab v1.0 — isolated release candidate, NOT a merge candidate

Source review baseline: DF791021/mathfuel PR #9, commit `0bc0f738c973cd71539473224e5aec7deb855241`. Inherits its exact bounded rule learner, real SQLite CREATE/INSERT/predefined SELECTs and curated Teach MathCool responses, adapted to a standalone dependency-free guest web app. Not a copy of the full production application.

## Scope and isolation

This candidate tree is intentionally a standalone deployment root; **never merge this branch into the existing MathFuel application, never promote it to the existing apex deployment.** The source baseline is the parent for provenance, not a request to remove the original files on another branch. No account/auth/consent/payment/email/MySQL/LLM/analytics modules, dependencies or environment credentials. No persistent browser storage; each request constructs and closes an in-memory SQLite database; POST bodies contain only bounded numeric observations and predefined query selection. Production client credentials omitted; server does not read cookies or personal fields. On Vercel Preview only, build emits a separate gateway module permitting same-origin credentials solely to reach Vercel's existing protected deployment gateway. No MathFuel account or login exists. The production build must emit previewGateway=false; verify immutable build and do not promote a preview artifact. Transport infrastructure may still record network metadata: verify provider logging, analytics and access policies before public launch.

- UI: `/sql-lab/`, no existing root site replacement intended.
- API: `POST /api/guest-sql/predict`, strict JSON, no arbitrary SQL.
- Explicit guest-only gate: `MATHCOOL_GUEST_SQL_RELEASE=1` required in production build AND server runtime. Preview defaults enabled; unknown/false values fail closed. Existing `MATHCOOL_RELEASE` cannot enable this candidate.
- A production build with no dedicated flag emits no guest assets. API returns 404 when off.
- No production credentials, migrations or data access, and no permission to change production infrastructure.

## Verification

Node 24, no runtime package dependencies:
```
npm ci --ignore-scripts --no-audit --no-fund
npm test
VERCEL_ENV=preview npm run build
VERCEL_ENV=preview npm start
```
Loopback test uses the same API handler; browser CI exercises desktop/mobile, learner predictions, exact SQL output, no persistent browser state, third-party request isolation and reset/reload. Vercel hosting requires separately verified runtime, route mapping and headers; localhost tests do not establish hosted acceptance.

## Proposed next release (not authorized)

Use a separate deployment project or isolated path-mounted application with the candidate immutable SHA, no inherited production environment variables, Node 24+, and only the two above namespaces routed. Preserve current MathFuel root, domains, existing guest functionality, deployment ID and data; do not attach the existing production alias to this standalone tree. Production config changes, any public traffic switch and rollback require explicit owner approval. Reconcile existing production artifact first; verify actual host runtime, request limits/rate controls, privacy/processor/log inventory including infrastructure metadata, CSP, HTTPS, and domain routing. Stage without assigning live domains. Inspect staged desktop/mobile/keyboard walkthrough, malformed requests, guest route and existing root regressions, no unexpected external network calls. Record approved scope-specific production gate disposition, exact SHA, immutable deployment, rollback target and monitoring thresholds. Rollback is removal of only the guest path mapping, not a database restore. No accounts or provider qualification claimed.

Prior gate: https://github.com/DF791021/mathfuel/blob/0bc0f738c973cd71539473224e5aec7deb855241/docs/production-release-gate.md
