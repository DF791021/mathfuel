import { spawnSync } from "node:child_process";
import assert from "node:assert/strict";

// Ordinary builds, especially production, do not connect to or write a database.
// A one-time, branch-scoped Vercel Preview flag is required: 1 seed + verify; 2 verify existing seeded content only.
const mode = process.env.MATHFUEL_STAGING_VERIFY;
if (mode === "1" || mode === "2") {
  assert.equal(process.env.VERCEL_ENV, "preview", "Staging verification requires Vercel Preview");
  assert.equal(process.env.VERCEL_GIT_COMMIT_REF, "feature/mathcool-intelligence-foundation", "Staging verification requires PR #9's exact branch");
  for (const args of [
    ...(mode === "1" ? [["scripts/seed-content.mjs", "--staging"]] : []),
    ["--import", "tsx", "scripts/verify-staging-release.mjs", "--staging"],
  ]) {
    const result = spawnSync(process.execPath, args, { stdio: "inherit", timeout: 240000 });
    if (result.error || result.status !== 0) process.exit(1);
  }
} else {
  console.log("Staging database verification not requested; no database writes.");
}
