// No production consent mechanism has been approved. Never substitute a role
// selection, invite code, OAuth login, or a checkbox for parental consent.
export function accountsAllowed(env: NodeJS.ProcessEnv = process.env): boolean {
  // GitHub's isolated MySQL service executes preview behavior on loopback.
  // This exception cannot enable deployed production account access.
  if (env.GITHUB_ACTIONS === "true" && env.NODE_ENV === "test" && env.VERCEL_ENV === "preview") {
    try {
      const url = new URL(env.DATABASE_URL || "");
      if (url.protocol === "mysql:" && url.hostname === "127.0.0.1" && url.pathname === "/mathfuel_test_ci"
        && url.username === "mf_test" && env.MATHFUEL_TEST_DATABASE_NAME === "mathfuel_test_ci") return true;
    } catch { /* fall through to fail-closed preview checks */ }
  }
  if (env.VERCEL_ENV) {
    if (env.VERCEL_ENV !== "preview" || env.VERCEL_GIT_COMMIT_REF !== "feature/mathcool-intelligence-foundation") return false;
    try {
      const url = new URL(env.DATABASE_URL || "");
      return url.protocol === "mysql:" && url.pathname === "/mathfuel_staging";
    } catch { return false; }
  }
  if (env.NODE_ENV === "test") return true;
  // Local development only; an unknown or deployed environment fails closed.
  if (env.NODE_ENV !== "development") return false;
  try {
    const url = new URL(env.DATABASE_URL || "");
    return ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) && /test|dev|staging/.test(url.pathname);
  } catch { return false; }
}
