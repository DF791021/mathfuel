import { describe, it, expect } from "vitest";
import { accountsAllowed } from "./accountPrivacy";

describe("account privacy release boundary", () => {
  const fixture = { VERCEL_ENV: "preview", VERCEL_GIT_COMMIT_REF: "feature/mathcool-intelligence-foundation",
    DATABASE_URL: "mysql://fixture:fake@staging.invalid/mathfuel_staging" };
  it("permits only the intended preview branch and staging database", () => {
    expect(accountsAllowed(fixture)).toBe(true);
    expect(accountsAllowed({ ...fixture, VERCEL_GIT_COMMIT_REF: "main" })).toBe(false);
    expect(accountsAllowed({ ...fixture, DATABASE_URL: "mysql://fixture:fake@host/mathfuel_production" })).toBe(false);
    expect(accountsAllowed({ ...fixture, DATABASE_URL: "bad" })).toBe(false);
  });
  it("production cannot open accounts even if release and CI/test flags are set", () => {
    expect(accountsAllowed({ ...fixture, VERCEL_ENV: "production", MATHCOOL_RELEASE: "1", NODE_ENV: "test", GITHUB_ACTIONS: "true" })).toBe(false);
    expect(accountsAllowed({ NODE_ENV: "production" })).toBe(false);
    expect(accountsAllowed({})).toBe(false);
  });
  it("CI exception is limited to the named loopback fixture", () => {
    const ci = { VERCEL_ENV: "preview", NODE_ENV: "test", GITHUB_ACTIONS: "true",
      MATHFUEL_TEST_DATABASE_NAME: "mathfuel_test_ci", DATABASE_URL: "mysql://mf_test:fake@127.0.0.1/mathfuel_test_ci" };
    expect(accountsAllowed(ci)).toBe(true);
    expect(accountsAllowed({ ...ci, DATABASE_URL: ci.DATABASE_URL.replace("127.0.0.1", "staging.invalid") })).toBe(false);
    expect(accountsAllowed({ ...ci, DATABASE_URL: ci.DATABASE_URL.replace("mathfuel_test_ci", "production") })).toBe(false);
  });
});
