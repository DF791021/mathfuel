// Server-only foundation. No route or account-policy switch enables real accounts.
// The trusted verifier must establish parent/guardian authority and affirmative
// consent after delivering a reviewed notice. Adult identity alone is insufficient.
import { createHash, createPublicKey, randomUUID, verify } from "node:crypto";
import type { KeyObject } from "node:crypto";

export const CONSENT_SCOPES = ["core_learning", "optional_third_party_disclosure"] as const;
export type ConsentScope = typeof CONSENT_SCOPES[number];
export type ConsentChallenge = Readonly<{
  challengeId: string;
  guardianRef: string;
  childRef: string;
  scope: ConsentScope;
  noticeHash: string;
  createdAt: number;
  expiresAt: number;
}>;
export type VerifiedReceipt = Readonly<{
  challengeId: string;
  guardianRef: string;
  childRef: string;
  scope: ConsentScope;
  noticeHash: string;
  provider: string;
  method: string;
  receiptHash: string;
  verifiedAt: number;
  expiresAt: number;
}>;
export type ConsentGrant = Readonly<{
  guardianRef: string;
  childRef: string;
  scope: ConsentScope;
  noticeHash: string;
  verifiedAt: number;
  validUntil: number;
  withdrawnAt: number | null;
}>;
export type TrustedVerifier = Readonly<{
  issuer: string;
  audience: string;
  method: string;
  publicKey: KeyObject;
}>;

const CHALLENGE_TTL = 10 * 60;
const MAX_RECEIPT_AGE = 5 * 60;
const MAX_GRANT_AGE = 365 * 24 * 60 * 60; // Proposed conservative review policy, not a legal deadline.
const REF = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HASH = /^[a-f0-9]{64}$/;
const LABEL = /^[a-zA-Z0-9._:-]{1,100}$/;
const isRef = (v: unknown): v is string => typeof v === "string" && REF.test(v);
const isHash = (v: unknown): v is string => typeof v === "string" && HASH.test(v);
const isScope = (v: unknown): v is ConsentScope => CONSENT_SCOPES.some(s => s === v);
const isTime = (v: unknown): v is number => Number.isSafeInteger(v) && Number(v) >= 0;
const nowSeconds = () => Math.floor(Date.now() / 1000);
const digest = (v: string) => createHash("sha256").update(v, "utf8").digest("hex");

function invalid(): never { throw new Error("Consent verification rejected"); }

// Use immutable, reviewed notice content. Changing it invalidates prior grants.
export function consentNoticeHash(notice: string): string {
  if (typeof notice !== "string" || !notice.trim()) invalid();
  return digest(notice);
}

export function newConsentChallenge(
  guardianRef: string, childRef: string, scope: ConsentScope, noticeHash: string,
  now = nowSeconds()
): ConsentChallenge {
  // Both refs are server-minted opaque UUIDs, not email, name, DOB or a client-selected user ID.
  if (!isRef(guardianRef) || !isRef(childRef) || guardianRef === childRef ||
    !isScope(scope) || !isHash(noticeHash) || !isTime(now)) invalid();
  return Object.freeze({ challengeId: randomUUID(), guardianRef, childRef, scope, noticeHash,
    createdAt: now, expiresAt: now + CHALLENGE_TTL });
}

// Select a single preapproved issuer, audience, method and Ed25519 public key
// from server configuration, never from an incoming receipt.
export function trustedVerifier(config: {
  issuer: string; audience: string; method: string; publicKeyPem: string;
}): TrustedVerifier {
  if (![config.issuer, config.audience, config.method].every(v => typeof v === "string" && LABEL.test(v))) invalid();
  if (typeof config.publicKeyPem !== "string" || !config.publicKeyPem.trim().startsWith("-----BEGIN PUBLIC KEY-----")) invalid();
  const publicKey = createPublicKey(config.publicKeyPem);
  if (publicKey.asymmetricKeyType !== "ed25519") invalid();
  return Object.freeze({ issuer: config.issuer, audience: config.audience, method: config.method, publicKey });
}

const RECEIPT_KEYS = [
  "iss", "aud", "purpose", "jti", "challengeId", "guardianRef", "childRef", "scope",
  "noticeHash", "method", "guardianVerified", "consentGiven", "iat", "exp",
].sort();

function decodePart(part: string): Buffer {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) invalid();
  const decoded = Buffer.from(part, "base64url");
  if (decoded.toString("base64url") !== part) invalid();
  return decoded;
}

// Detached receipt contract: base64url(UTF-8 JSON) + "." + base64url(Ed25519
// signature over the ASCII encoded payload). No algorithm or key selectors from users.
// This is our adapter contract, NOT a claim that any vendor implements it as-is.
export function verifyConsentReceipt(
  token: unknown, challenge: ConsentChallenge, verifier: TrustedVerifier, now = nowSeconds()
): VerifiedReceipt {
  if (typeof token !== "string" || token.length > 4096 || !isTime(now) ||
      !isTime(challenge.createdAt) || !isTime(challenge.expiresAt) ||
      now < challenge.createdAt || now >= challenge.expiresAt) invalid();
  const parts = token.split(".");
  if (parts.length !== 2) invalid();
  const [payload, sig] = parts;
  const bytes = decodePart(payload), signature = decodePart(sig);
  if (signature.length !== 64 ||
      !verify(null, Buffer.from(payload, "ascii"), verifier.publicKey, signature)) invalid();
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch { return invalid(); }
  if (!data || typeof data !== "object" || Array.isArray(data) ||
    JSON.stringify(Object.keys(data).sort()) !== JSON.stringify(RECEIPT_KEYS) ||
    data.iss !== verifier.issuer || data.aud !== verifier.audience ||
    data.purpose !== "mathfuel-parental-consent" || !isRef(data.jti) ||
    data.guardianVerified !== true || data.consentGiven !== true || data.method !== verifier.method ||
    data.challengeId !== challenge.challengeId || data.guardianRef !== challenge.guardianRef ||
    data.childRef !== challenge.childRef || data.scope !== challenge.scope ||
    data.noticeHash !== challenge.noticeHash ||
    !isTime(data.iat) || !isTime(data.exp) || data.iat < challenge.createdAt ||
    data.iat > now || now - data.iat > MAX_RECEIPT_AGE || data.exp <= now ||
    data.exp <= data.iat || data.exp - data.iat > MAX_RECEIPT_AGE) invalid();
  // Store only an issuer-namespaced digest of the opaque event reference, not the signed token or ID artifacts.
  return Object.freeze({ challengeId: challenge.challengeId, guardianRef: challenge.guardianRef,
    childRef: challenge.childRef, scope: challenge.scope, noticeHash: challenge.noticeHash,
    provider: verifier.issuer, method: verifier.method,
    receiptHash: digest(JSON.stringify([verifier.issuer, data.jti])),
    verifiedAt: data.iat, expiresAt: Math.min(data.exp, challenge.expiresAt) });
}

// The store must serialize all operations for a child reference, enforce a
// globally unique receiptHash, consume the persisted challenge exactly once,
// and commit the grant atomically. Withdrawal cancels any outstanding challenges
// and removes the effect of older grants. Never use a process-local store in deployment.
export interface ConsentLedger {
  insertChallenge(challenge: ConsentChallenge): Promise<void>;
  findChallenge(challengeId: string): Promise<ConsentChallenge | null>;
  consumeAndGrant(receipt: VerifiedReceipt, validUntil: number, now: number): Promise<boolean>;
  findGrants(childRef: string): Promise<ConsentGrant[]>;
  withdraw(guardianRef: string, childRef: string, scope: ConsentScope, now: number): Promise<boolean>;
}

export async function acceptVerifiedConsent(
  ledger: ConsentLedger, challengeId: string, signedReceipt: unknown, verifier: TrustedVerifier,
  currentNoticeHash: string, now = nowSeconds()
): Promise<boolean> {
  try {
    if (!isRef(challengeId) || !isHash(currentNoticeHash) || !isTime(now)) return false;
    const challenge = await ledger.findChallenge(challengeId);
    if (!challenge || challenge.noticeHash !== currentNoticeHash) return false;
    const receipt = verifyConsentReceipt(signedReceipt, challenge, verifier, now);
    return await ledger.consumeAndGrant(receipt, receipt.verifiedAt + MAX_GRANT_AGE, now);
  } catch { return false; } // Fail closed; no identity payload or verification token in logs.
}

function current(grant: ConsentGrant | null, childRef: string, scope: ConsentScope, noticeHash: string, now: number) {
  return !!grant && grant.childRef === childRef && grant.scope === scope &&
    grant.noticeHash === noticeHash && grant.withdrawnAt === null &&
    isTime(grant.verifiedAt) && grant.verifiedAt <= now &&
    isTime(grant.validUntil) && grant.validUntil > now;
}

// Call at each protected read/write and before external processing, not just at login.
// Optional disclosure requires the independent current core and disclosure grants.
export async function consentPermits(
  ledger: ConsentLedger, childRef: string, scope: ConsentScope, currentNoticeHash: string,
  now = nowSeconds()
): Promise<boolean> {
  try {
    if (!isRef(childRef) || !isScope(scope) || !isHash(currentNoticeHash) || !isTime(now)) return false;
    return consentGrantsPermit(await ledger.findGrants(childRef), childRef, scope, currentNoticeHash, now);
  } catch { return false; }
}


// Pure evaluator also used by the locked MySQL boundary; never substitute a
// cached grant, user role, or family-link status for the current ledger snapshot.
export function consentGrantsPermit(
  grants: readonly ConsentGrant[], childRef: string, scope: ConsentScope,
  noticeHash: string, now: number, guardianRef?: string
): boolean {
  if (!isRef(childRef) || !isScope(scope) || !isHash(noticeHash) || !isTime(now) ||
      (guardianRef !== undefined && !isRef(guardianRef))) return false;
  const core = grants.filter(g => g.scope === "core_learning");
  if (core.length !== 1 || !isRef(core[0].guardianRef) || !current(core[0], childRef, "core_learning", noticeHash, now) ||
      (guardianRef !== undefined && core[0].guardianRef !== guardianRef)) return false;
  if (scope === "core_learning") return true;
  const disclosure = grants.filter(g => g.scope === scope);
  return disclosure.length === 1 && disclosure[0].guardianRef === core[0].guardianRef &&
    current(disclosure[0], childRef, scope, noticeHash, now);
}
