# Google sign-in for existing parents on PR 8

This optional preview feature is off unless the deployment is a Vercel preview with the exact configured host, valid app settings, and a Google web client ID. No signup, account merge, student sign-in, or production rollout is included.

## Scope and setup

- Target only the isolated mathfuel-preview deployment for feature/v3-learning-preview. Review the patch against f7193bdd9bcc0af0197a5a556d575d64c1c738dc. Keep Vercel access protection in place.
- Verify the disposable database and its migration history before applying just the new journaled migration, 0006_google_parent_identity. It adds one table. The older 0006_optimal_komodo file is unrelated. Do not run a migration glob. Keep schema privileges away from the runtime user.
- Use a dedicated test [Google web application client](https://console.cloud.google.com/auth/clients). Register this exact authorized JavaScript origin with no path or trailing slash.

  `https://mathfuel-preview-git-feature-v3-learnin-efc812-capvens-projects.vercel.app`

- Scope GOOGLE_CLIENT_ID to the preview branch only. Keep PUBLIC_APP_URL equal to that origin. VITE_APP_ID remains MathFuel’s app identifier. This Google Identity Services popup returns an ID token to JavaScript, so there is no client secret or legacy OAuth callback to configure. Use a designated adult test account. No student information is needed.
- After approval, rebuild only the branch preview and check the exact authorized alias. Other deployment hostnames should hide the option. If the ID is missing, the database is unavailable, or the table is missing, the sign-in entry should stay hidden.

## Acceptance check before calling it live

Use a fictional learner and a disposable adult parent account whose email matches the designated Google test account. Record the parent ID, linked learner IDs, and a saved progress result privately. Never paste tokens, passwords or cookie values into a report.

1. Before linking, Google sign-in must fail without creating an account. Password sign-in must still work.
2. Sign in with the parent password. Open Parent, choose Link Google, confirm the password again and select the matching Google account. Check that the dashboard confirms the link.
3. Sign out. In a fresh session, choose Parent sign-in with Google. Confirm the same parent ID, same learners, same progress, and unchanged account count. Verify sign-out and password sign-in again.
4. Verify students receive no link option. Confirm the preview shop and teaching activities still open with the same saved data.

## Data and limits

The link stores a hash of the Google subject, the parent user ID and a timestamp. The first link requires a signed-in eligible parent, fresh password confirmation and a matching verified Google email. Subsequent sign-in uses the subject. The app checks signed Google tokens with Google’s keys and binds the challenge to the browser session and origin. No Google access or refresh token is requested.

The local tests use disposable signing keys and an in-memory identity store. A live provider, the hosted migration, and existing learner data need the separate acceptance check above. The feature has no self-service unlink or recovery flow. Removing GOOGLE_CLIENT_ID and rebuilding the isolated preview disables new Google logins. Existing MathFuel sessions retain their normal validity. Review revocation, recovery, privacy and abuse controls before any separate production decision.

[Google setup](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid) · [ID token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)
