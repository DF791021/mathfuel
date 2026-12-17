# TLS and privacy gate — draft only

No production account access, production promotion, database mutation or live provider is approved by this change.

## Verified database certificate finding (2026-12-17 UTC)

An authorized temporary private Railway probe did a MySQL TLS handshake without authenticating or issuing SQL. Source isolated MySQL-PkHC (service 034ae237-f283-4ee1-9143-48458bc8ae96; deployment a9400122-a08a-4b96-a54d-6d01379d2380). The leaf subject was CN=MySQL_Server_8.4.13_Auto_Generated_Server_Certificate; issuer CN=MySQL_Server_8.4.13_Auto_Generated_CA_Certificate. No SAN extension. OpenSSL verified that mysql-pkhc.railway.internal does NOT match the certificate. SHA-256 leaf fingerprint 72:21:12:82:14:C5:69:DC:C8:B5:64:08:FC:1C:82:B8:3F:20:E4:34:8F:56:B2:22:A6:89:BF:4C:56:E1:7E:5B. Encryption is not identity qualification. Temporary verifier was deleted; original source, volumes and archive remain intact. No private keys were obtained.

## Conditions for production TLS

- Confirm Railway-supported certificate installation/rotation and application network route. Private Railway DNS is not directly reachable from Vercel. Do not expose a TCP endpoint until specifically approved.
- Qualify a new recovered isolated service, not the preserved backup-qualified source. Issue leaf certificate for exact chosen DNS SAN, signed by an independently validated trusted CA; keep server key in approved secret storage. Never trust a certificate solely because the network peer supplied it. Re-evaluate managed-service support and PITR before any change; no unsupported source changes.
- Production application pool now rejects missing/malformed CA, DSN search/hash, mismatched host/schema/user, IP and obvious administrator usernames. Expected host, schema and user and CA PEM must be independently configured server-side via MATHFUEL_DB_EXPECTED_HOST, MATHFUEL_DB_EXPECTED_SCHEMA, MATHFUEL_DB_EXPECTED_USER and MATHFUEL_DB_TLS_CA_PEM. DATABASE_URL must be a clean mysql URI without parameters. mysql2 3.15.3 uses explicit rejectUnauthorized and verifyIdentity; TLS 1.2 minimum. Never set NODE_TLS_REJECT_UNAUTHORIZED=0. Explicit MATHFUEL_DB_TLS_IDENTITY=required permits testing this policy on a separate preview.
- Existing synthetic staging preview is intentionally not represented as identity-qualified. Its existing connection behavior stays unchanged until a hostname-correct staging certificate is commissioned. CI fixture is on disposable runner; positive encrypted/UTC and wrong SAN, wrong CA and plaintext rejection are required.
- Once cert and route are qualified, demonstrate same checks from the exact release runtime with restricted DML-only credential, separately scoped migrations, expiration/rotation and backup/recovery drill. Production account guard remains closed regardless of TLS success.

## Privacy work and remaining gates

Synthetic preview blocks non-example.test identities at login, registration, authenticated context and protected/admin procedure layer; rejects preview password-reset verification/mutation. Tests must confirm fixture accounts continue to work. This is not an invitation for real learner data or proof that free-text input is synthetic.

Standalone core withdrawal tombstone adapter uses a dedicated HMAC key and a separately identified, independently recoverable database. It permits no runtime updates/deletes; checks live store identity on every read; never trusts missing/unavailable/wrong store; core withdrawal reports recorded only when both primary cancellation and independent suppression are confirmed. Optional disclosure lifecycle is separate and not enabled. Neither adapter nor SQL is wired to live routes. A store identity marker alone does not prove recovery currency. Require separate infrastructure, restricted credentials, store monotonicity and reconciliation across primary restore, HMAC-key retention/rotation, durable outage journal and alerting, and operations review before deploying. No real parent/child records are stored in this work.

Still open: real k-ID test organization/product and provider contract tests, legal/privacy review of notice and VPC method, approved data-processing terms, operational independent suppression and deletion/export workflows, restore and outage reconciliation, retention/backup deletion schedules, independent security/abuse review, no unauthorized external AI/advertising/analytics, accessibility, final representative sustained workload and end-to-end deployment acceptance. Production account access stays disabled; review this list before any launch authorization.

References: https://dev.mysql.com/doc/refman/8.4/en/connection-options.html ; https://github.com/sidorares/node-mysql2/blob/v3.15.3/lib/base/connection.js ; https://docs.k-id.com/compliance-studio/getting-started ; https://docs.k-id.com/compliance-studio/developer-settings ; https://www.ftc.gov/legal-library/browse/federal-register-notices/16-cfr-part-312-coppa-final-rule-amendments
