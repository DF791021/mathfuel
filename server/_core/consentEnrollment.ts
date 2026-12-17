// Provider-neutral, server-only orchestration. No public route or real provider
// is enabled. Only pass the principal from authenticated server context, never
// a client-supplied account id or self-asserted role.
import { randomUUID } from "node:crypto";
import { acceptVerifiedConsent, consentNoticeHash, consentPermits, newConsentChallenge } from "./parentalConsent.ts";
import type { ConsentChallenge, ConsentLedger, ConsentScope, TrustedVerifier } from "./parentalConsent.ts";

export type ServerPrincipal = Readonly<{ id: number; userType: string; role?: string }>;
export interface ConsentIdentityDirectory {
  ensureGuardian(accountId: number, candidateRef: string): Promise<string | null>;
  findGuardian(accountId: number): Promise<string | null>;
  isBoundGuardian(guardianRef: string): Promise<boolean>;
  ownsChild(guardianRef: string, childRef: string): Promise<boolean>;
}

// Must use a separately durable, authenticated revocation/deletion registry;
// a restored copy of the primary DB cannot attest that a subject is clear.
// No allow-all, in-memory deployment implementation or fallback is supplied.
export interface ConsentSuppressionFence {
  status(childRef: string): Promise<"clear" | "suppressed" | "unavailable">;
}

export const isGuardianPrincipal = (p: ServerPrincipal | null | undefined): p is ServerPrincipal =>
  !!p && Number.isSafeInteger(p.id) && p.id > 0 && p.userType === "parent" && p.role === "user";

export async function suppressionClear(fence: ConsentSuppressionFence, childRef: string): Promise<boolean> {
  try { return await fence.status(childRef) === "clear"; } catch { return false; }
}

export class ConsentEnrollment {
  readonly noticeHash: string;
  private readonly directory: ConsentIdentityDirectory;
  private readonly ledger: ConsentLedger;
  private readonly verifier: TrustedVerifier;
  private readonly fence: ConsentSuppressionFence;
  constructor(directory: ConsentIdentityDirectory, ledger: ConsentLedger,
    verifier: TrustedVerifier, fence: ConsentSuppressionFence, notice: string) {
    this.directory = directory;
    this.ledger = ledger;
    this.verifier = verifier;
    this.fence = fence;
    this.noticeHash = consentNoticeHash(notice);
  }

  // Mint the child reference on the server before any child profile exists.
  // A guardian account is NOT proof of guardianship or affirmative consent.
  // A reviewed provider must deliver the actual direct notice and verify
  // the guardian before signing the receipt. This returns a server-side
  // challenge for that adapter, not a browser-facing verification token.
  async beginNewChild(principal: ServerPrincipal | null, now?: number): Promise<ConsentChallenge | null> {
    try {
      if (!isGuardianPrincipal(principal)) return null;
      const guardianRef = await this.directory.ensureGuardian(principal.id, randomUUID());
      if (!guardianRef) return null;
      const childRef = randomUUID();
      if (!await suppressionClear(this.fence, childRef)) return null;
      const challenge = newConsentChallenge(guardianRef, childRef, "core_learning", this.noticeHash, now);
      await this.ledger.insertChallenge(challenge);
      return challenge;
    } catch { return null; }
  }

  private async owner(principal: ServerPrincipal | null, childRef: string): Promise<string | null> {
    if (!isGuardianPrincipal(principal)) return null;
    const guardianRef = await this.directory.findGuardian(principal.id);
    return guardianRef && await this.directory.ownsChild(guardianRef, childRef) ? guardianRef : null;
  }

  async beginForChild(principal: ServerPrincipal | null, childRef: string, scope: ConsentScope, now?: number): Promise<ConsentChallenge | null> {
    try {
      const guardianRef = await this.owner(principal, childRef);
      if (!guardianRef || !await suppressionClear(this.fence, childRef)) return null;
      if (scope === "optional_third_party_disclosure" &&
          !await consentPermits(this.ledger, childRef, "core_learning", this.noticeHash, now)) return null;
      const c = newConsentChallenge(guardianRef, childRef, scope, this.noticeHash, now);
      await this.ledger.insertChallenge(c);
      return c;
    } catch { return null; }
  }

  // Invoke only from a reviewed provider adapter after transport authentication.
  // Signature and all bindings are still verified; callbacks cannot adopt an
  // unbound challenge or authorize a different child/guardian/notice/scope.
  async acceptProviderCallback(challengeId: string, receipt: unknown, now?: number): Promise<boolean> {
    try {
      const challenge = await this.ledger.findChallenge(challengeId);
      if (!challenge || !await this.directory.isBoundGuardian(challenge.guardianRef) ||
          !await this.directory.ownsChild(challenge.guardianRef, challenge.childRef) ||
          !await suppressionClear(this.fence, challenge.childRef)) return false;
      return await acceptVerifiedConsent(this.ledger, challengeId, receipt, this.verifier, this.noticeHash, now);
    } catch { return false; }
  }

  // Withdrawal must remain possible during a suppression registry outage.
  // Local withdrawal is durable and cancels pending callbacks. Deployment still
  // requires a separately durable restore-suppression update and reconciliation.
  async withdraw(principal: ServerPrincipal | null, childRef: string, scope: ConsentScope, now = Math.floor(Date.now()/1000)): Promise<boolean> {
    try {
      const guardianRef = await this.owner(principal, childRef);
      return !!guardianRef && await this.ledger.withdraw(guardianRef, childRef, scope, now);
    } catch { return false; }
  }
}
