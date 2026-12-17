// Direct k-ID test-mode contract. Deliberately NOT a live consent grant issuer,
// account route, or substitute for a reviewed VPC method and direct notice.
// Only a synthetic age and US test jurisdiction reach the provider.
import { createHash, timingSafeEqual } from "node:crypto";
import type { ConsentChallenge } from "./parentalConsent.ts";
const ORIGIN = "https://game-api.test.k-id.com/api/v1";
const PORTAL = "https://family.k-id.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BODY = 64 * 1024;
const TEST_EMAIL = /^[a-z0-9._+-]{1,64}@example\.test$/;
const sha = (v: string) => createHash("sha256").update(v).digest();
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isUuid = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
function rejected(): never { throw new Error("k-ID test verification rejected"); }
export type SandboxBinding = Readonly<{
  localChallenge: ConsentChallenge;
  providerChallengeId: string;
  approverEmailDigest: string;
  createdAt: number;
}>;
export type SandboxObservation =
  | { state: "pending" | "denied" | "unavailable" }
  | { state: "observed_test_approval"; providerSessionId: string; providerChallengeId: string };
// Fabricated approval is never transformed into a live grant. The only use of
// an approver email is a constant-time match against the in-memory test digest.
export class KidConsentSandbox {
  private readonly key: string;
  private readonly http: typeof fetch;
  constructor(key: string, http: typeof fetch = fetch, env: NodeJS.ProcessEnv = process.env) {
    if (env.NODE_ENV !== "test" || env.VERCEL_ENV === "production" ||
        env.MATHFUEL_KID_SANDBOX !== "1" || typeof key !== "string" || !key.trim() ||
        key.length > 4096 || /[\r\n]/.test(key)) rejected();
    this.key = key;
    this.http = http;
  }
  private async request(path: string, body?: Record<string, unknown>): Promise<Record<string, unknown>> {
    // Paths are constructed internally from the documented endpoints. Never
    // follow a redirect, which could transmit the API key to a different host.
    const response = await this.http(ORIGIN + path, {
      method: body ? "POST" : "GET",
      redirect: "error",
      headers: { Authorization: "Bearer " + this.key, Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok || !response.headers.get("content-type")?.toLowerCase().includes("application/json") || !response.body) rejected();
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = []; let len = 0;
    try {
      for (;;) { const r = await reader.read(); if (r.done) break;
        len += r.value.byteLength; if (len > MAX_BODY) { await reader.cancel(); rejected(); }
        chunks.push(r.value); }
    } finally { reader.releaseLock(); }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!record(result)) rejected();
    return result;
  }
  async begin(challenge: ConsentChallenge, syntheticParentEmail: string, now = Math.floor(Date.now()/1000)):
      Promise<{ binding: SandboxBinding; portalUrl: string } | null> {
    try {
      // Fixed fictional fixture; no child name, DOB, account ID, or email
      // goes to k-ID. The real product's method and minimum-data policy are
      // not yet approved. Optional disclosure must have its OWN verified flow.
      if (challenge.scope !== "core_learning" || !isUuid(challenge.challengeId) ||
          !isUuid(challenge.guardianRef) || !isUuid(challenge.childRef) ||
          !/^[a-f0-9]{64}$/.test(challenge.noticeHash) ||
          !Number.isSafeInteger(now) || now < challenge.createdAt || now >= challenge.expiresAt ||
          !TEST_EMAIL.test(syntheticParentEmail)) return null;
      const row = await this.request("/age-gate/check", { jurisdiction: "US-CA", age: 9 });
      if (row.status !== "CHALLENGE" || !record(row.challenge) ||
          row.challenge.type !== "CHALLENGE_PARENTAL_CONSENT" ||
          !isUuid(row.challenge.challengeId) || typeof row.challenge.url !== "string") return null;
      const url = new URL(row.challenge.url);
      if (url.origin !== PORTAL || url.pathname !== "/authorize" || url.username || url.password ||
          url.hash || !url.searchParams.get("otp")) return null;
      return { binding: Object.freeze({ localChallenge: Object.freeze({...challenge}),
        providerChallengeId: row.challenge.challengeId, approverEmailDigest: sha(syntheticParentEmail).toString("hex"),
        createdAt: now }), portalUrl: url.href };
    } catch { return null; }
  }
  // Server-side only: callers must use a persisted, one-use mapping, not
  // accept this binding or a sessionId from a browser. Poll ≥5s apart.
  // This observation is never an Ed25519 receipt or permission to provision.
  async observe(binding: SandboxBinding, now = Math.floor(Date.now()/1000)): Promise<SandboxObservation> {
    try {
      const c = binding.localChallenge;
      if (!isUuid(binding.providerChallengeId) || c.scope !== "core_learning" ||
          !Number.isSafeInteger(now) || now < binding.createdAt || now >= c.expiresAt ||
          now - binding.createdAt < 5 || !/^[a-f0-9]{64}$/.test(binding.approverEmailDigest)) return {state:"unavailable"};
      const status = await this.request("/challenge/get-status?challengeId=" + encodeURIComponent(binding.providerChallengeId));
      if (status.id !== undefined && status.id !== binding.providerChallengeId) return {state:"denied"};
      if (["PENDING","IN_PROGRESS","POLL_TIMEOUT"].includes(String(status.status))) return {state:"pending"};
      if (status.status !== "PASS" || !isUuid(status.sessionId) ||
          typeof status.approverEmail !== "string" || !TEST_EMAIL.test(status.approverEmail) ||
          !timingSafeEqual(sha(status.approverEmail), Buffer.from(binding.approverEmailDigest, "hex"))) return {state:"denied"};
      const session = await this.request("/session/get?sessionId=" + encodeURIComponent(status.sessionId));
      if (session.sessionId !== status.sessionId || session.status !== "ACTIVE" ||
          session.ageStatus !== "DIGITAL_MINOR" || session.jurisdiction !== "US-CA" ||
          session.hasApproverEmail !== true || session.managedBy !== "GUARDIAN" ||
          !isUuid(session.kuid) || !Array.isArray(session.permissions) ||
          (session.requiredDataProcessingConsentFor !== undefined &&
            (!Array.isArray(session.requiredDataProcessingConsentFor) || session.requiredDataProcessingConsentFor.length !== 0))) return {state:"denied"};
      return {state:"observed_test_approval",providerSessionId:status.sessionId,providerChallengeId:binding.providerChallengeId};
    } catch { return {state:"unavailable"}; }
  }
}
