/**
 * One release predicate for the Vite build and the server at runtime.
 * Preview is on by default; production and local are off unless explicitly enabled.
 * An explicit 0 (or any unrecognized value) fails closed.
 * Set the same value at build and runtime, then redeploy to change it.
 */
export function isMathCoolEnabled(env: Record<string, string | undefined>): boolean {
  return env.MATHCOOL_RELEASE === undefined
    ? env.VERCEL_ENV === "preview"
    : env.MATHCOOL_RELEASE === "1";
}
