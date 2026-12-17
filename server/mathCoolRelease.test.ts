import { describe, expect, it } from "vitest";
import { isMathCoolEnabled } from "../shared/mathCoolRelease";
describe("MathCool release policy", () => {
  it.each([
    ["preview", undefined, true],
    ["production", undefined, false],
    ["development", undefined, false],
    [undefined, undefined, false],
    ["production", "1", true],
    ["development", "1", true],
    ["preview", "0", false],
    ["production", "0", false],
    ["preview", "true", false],
    ["production", "", false],
  ] as const)("%s / %s -> %s", (VERCEL_ENV, MATHCOOL_RELEASE, enabled) => {
    expect(isMathCoolEnabled({ VERCEL_ENV, MATHCOOL_RELEASE })).toBe(enabled);
  });
});
