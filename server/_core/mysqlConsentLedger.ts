// Standalone server-only adapter. Deliberately not wired to auth or API routes.
// SQL in docs/sql/parental-consent-ledger.sql is for isolated CI/review only;
// production requires a reviewed migration, retention/deletion and access policy.
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";
import type { ConsentChallenge, ConsentGrant, ConsentLedger, ConsentScope, VerifiedReceipt } from "./parentalConsent.js";

type ChallengeRow = RowDataPacket & ConsentChallenge & { state: "pending" | "used" | "cancelled" };
type GrantRow = RowDataPacket & ConsentGrant;
type SubjectRow = RowDataPacket & { guardianRef: string };

export class MysqlConsentLedger implements ConsentLedger {
  private readonly pool: Pool;

  constructor(pool: Pool) { this.pool = pool; }

  private async tx<T>(fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
    const conn = await this.pool.getConnection();
    try {
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (error) {
      try { await conn.rollback(); } catch { conn.destroy(); }
      throw error;
    } finally { conn.release(); }
  }

  // All mutation paths lock the same subject first; no concurrent callback can
  // reinstate a cancelled challenge after withdrawal.
  private async owns(conn: PoolConnection, childRef: string, guardianRef: string) {
    const [rows] = await conn.execute<SubjectRow[]>(
      "SELECT guardianRef FROM consentSubjects WHERE childRef=? FOR UPDATE", [childRef]);
    return rows.length === 1 && rows[0].guardianRef === guardianRef;
  }

  async insertChallenge(c: ConsentChallenge): Promise<void> {
    await this.tx(async conn => {
      await conn.execute(
        "INSERT INTO consentSubjects (childRef,guardianRef) VALUES (?,?) ON DUPLICATE KEY UPDATE childRef=childRef",
        [c.childRef, c.guardianRef]);
      if (!await this.owns(conn, c.childRef, c.guardianRef)) throw new Error("Consent challenge rejected");
      // Replace outstanding challenges for the same scope, without erasing a current grant.
      await conn.execute("UPDATE consentChallenges SET state='cancelled' WHERE childRef=? AND scope=? AND state='pending'", [c.childRef,c.scope]);
      await conn.execute(
        "INSERT INTO consentChallenges (challengeId,childRef,guardianRef,scope,noticeHash,createdAt,expiresAt) VALUES (?,?,?,?,?,?,?)",
        [c.challengeId,c.childRef,c.guardianRef,c.scope,c.noticeHash,c.createdAt,c.expiresAt]);
    });
  }

  async findChallenge(challengeId: string): Promise<ConsentChallenge | null> {
    const [rows] = await this.pool.execute<ChallengeRow[]>(
      "SELECT challengeId,childRef,guardianRef,scope,noticeHash,createdAt,expiresAt,state FROM consentChallenges WHERE challengeId=? AND state='pending'",
      [challengeId]);
    const c = rows[0];
    return c ? { challengeId:c.challengeId, childRef:c.childRef, guardianRef:c.guardianRef, scope:c.scope,
      noticeHash:c.noticeHash, createdAt:Number(c.createdAt), expiresAt:Number(c.expiresAt) } : null;
  }

  async consumeAndGrant(r: VerifiedReceipt, validUntil: number, now: number): Promise<boolean> {
    return this.tx(async conn => {
      if (!await this.owns(conn, r.childRef, r.guardianRef) || r.expiresAt <= now ||
        validUntil <= now || r.verifiedAt > now) return false;
      const [rows] = await conn.execute<ChallengeRow[]>(
        "SELECT * FROM consentChallenges WHERE challengeId=? FOR UPDATE", [r.challengeId]);
      const c = rows[0];
      if (!c || c.state !== "pending" || c.childRef !== r.childRef || c.guardianRef !== r.guardianRef ||
        c.scope !== r.scope || c.noticeHash !== r.noticeHash || Number(c.expiresAt) <= now ||
        Number(c.createdAt) > r.verifiedAt) return false;
      // Optional disclosure is not an alternative to core consent.
      if (r.scope === "optional_third_party_disclosure") {
        const [grants] = await conn.execute<GrantRow[]>(
          "SELECT * FROM consentGrants WHERE childRef=? AND scope='core_learning' FOR UPDATE", [r.childRef]);
        const core = grants[0];
        if (!core || core.guardianRef !== r.guardianRef || core.noticeHash !== r.noticeHash ||
          core.withdrawnAt !== null || Number(core.validUntil) <= now) return false;
      }
      // Unique constraints on event digest AND challenge prevent replay even across processes.
      await conn.execute("INSERT INTO consentReceipts (receiptHash,challengeId,provider,method,verifiedAt) VALUES (?,?,?,?,?)",
        [r.receiptHash,r.challengeId,r.provider,r.method,r.verifiedAt]);
      await conn.execute("UPDATE consentChallenges SET state='used' WHERE challengeId=?", [r.challengeId]);
      await conn.execute(
        "INSERT INTO consentGrants (childRef,scope,guardianRef,noticeHash,receiptHash,verifiedAt,validUntil,withdrawnAt) VALUES (?,?,?,?,?,?,?,NULL) " +
        "ON DUPLICATE KEY UPDATE guardianRef=?,noticeHash=?,receiptHash=?,verifiedAt=?,validUntil=?,withdrawnAt=NULL",
        [r.childRef,r.scope,r.guardianRef,r.noticeHash,r.receiptHash,r.verifiedAt,validUntil,
          r.guardianRef,r.noticeHash,r.receiptHash,r.verifiedAt,validUntil]);
      // Renewal of core consent requires an independent new disclosure decision.
      if (r.scope === "core_learning") {
        await conn.execute("UPDATE consentChallenges SET state='cancelled' WHERE childRef=? AND scope='optional_third_party_disclosure' AND state='pending'", [r.childRef]);
        await conn.execute("UPDATE consentGrants SET withdrawnAt=? WHERE childRef=? AND scope='optional_third_party_disclosure' AND withdrawnAt IS NULL", [now,r.childRef]);
      }
      return true;
    });
  }

  async findGrants(childRef: string): Promise<ConsentGrant[]> {
    // One statement yields a coherent snapshot of both scopes.
    const [rows] = await this.pool.execute<GrantRow[]>(
      "SELECT childRef,scope,guardianRef,noticeHash,verifiedAt,validUntil,withdrawnAt FROM consentGrants WHERE childRef=?",
      [childRef]);
    return rows.map(g => ({ childRef:g.childRef, scope:g.scope, guardianRef:g.guardianRef,
      noticeHash:g.noticeHash, verifiedAt:Number(g.verifiedAt), validUntil:Number(g.validUntil),
      withdrawnAt:g.withdrawnAt === null ? null : Number(g.withdrawnAt) }));
  }

  async withdraw(guardianRef: string, childRef: string, scope: ConsentScope, now: number): Promise<boolean> {
    if (scope !== "core_learning" && scope !== "optional_third_party_disclosure") return false;
    return this.tx(async conn => {
      if (!await this.owns(conn, childRef, guardianRef)) return false;
      const scopes = scope === "core_learning" ? ["core_learning", "optional_third_party_disclosure"] : [scope];
      for (const s of scopes) {
        await conn.execute("UPDATE consentChallenges SET state='cancelled' WHERE childRef=? AND scope=? AND state='pending'",[childRef,s]);
        await conn.execute("UPDATE consentGrants SET withdrawnAt=? WHERE childRef=? AND scope=? AND withdrawnAt IS NULL",[now,childRef,s]);
      }
      return true;
    });
  }
}
