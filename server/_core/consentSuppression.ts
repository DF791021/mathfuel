// Standalone restore-suppression contract; not a public route. The store MUST
// have its own independently managed durable database, network and credentials.
// Never pass the primary application pool or restore this store to an app cutoff.
import { createHmac } from "node:crypto";
import type { Pool, RowDataPacket } from "mysql2/promise";
import type { ConsentSuppressionFence, ConsentIdentityDirectory, ServerPrincipal } from "./consentEnrollment.ts";
import { isGuardianPrincipal } from "./consentEnrollment.ts";
import type { ConsentLedger } from "./parentalConsent.ts";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
type Row = RowDataPacket & { storeId: string; n: number };

// A distinct domain-separated HMAC sentinel binds the independent store to its
// high-entropy key. A wrong/rotated key must not return a false clear result.
export function suppressionKeyCheck(storeId: string, key: Buffer): string {
  if (!uuid.test(storeId) || key.length !== 32) throw Error("Suppression configuration rejected");
  return createHmac("sha256", key).update("mathfuel-suppression-key-check-v1\0" + storeId).digest("hex");
}
export interface WritableSuppressionFence extends ConsentSuppressionFence {
  suppressCore(childRef: string): Promise<boolean>;
}

export class MysqlIndependentSuppressionFence implements WritableSuppressionFence {
  private readonly pool: Pool;
  private readonly storeId: string;
  private readonly digestKey: Buffer;
  private readonly keyCheck: string;
  constructor(pool: Pool, expectedStoreId: string, digestKey: Buffer) {
    if (!uuid.test(expectedStoreId) || digestKey.length !== 32) throw Error("Suppression configuration rejected");
    this.pool=pool; this.storeId=expectedStoreId; this.digestKey=Buffer.from(digestKey);
    this.keyCheck=suppressionKeyCheck(this.storeId,this.digestKey);
  }
  private digest(childRef: string) {
    if (!uuid.test(childRef)) throw Error("Invalid suppression reference");
    return createHmac("sha256",this.digestKey).update("mathfuel-core-suppression-v1\0"+childRef).digest("hex");
  }
  async status(childRef: string): Promise<"clear"|"suppressed"|"unavailable"> {
    try {
      const digest=this.digest(childRef);
      // A missing singleton, wrong instance, stale connection, DB outage,
      // or malformed value cannot be interpreted as a clear subject.
      const [rows]=await this.pool.execute<Row[]>(
        "SELECT i.storeId, (SELECT COUNT(*) FROM consentCoreSuppression WHERE subjectDigest=?) AS n FROM consentSuppressionIdentity i WHERE i.singleton=1 AND i.storeId=? AND i.keyCheck=?",
        [digest,this.storeId,this.keyCheck]);
      if(rows.length!==1 || rows[0].storeId!==this.storeId) return "unavailable";
      const n=rows[0].n;
      return n===1 || String(n)==="1" ? "suppressed" : n===0 || String(n)==="0" ? "clear" : "unavailable";
    } catch {return "unavailable";}
  }
  async suppressCore(childRef: string): Promise<boolean> {
    try {
      const digest=this.digest(childRef);
      // Only insert permitted; no UPDATE/DELETE, no REPLACE. Duplicate is
      // safe only after a fresh matching-store read confirms the tombstone.
      await this.pool.execute(
        "INSERT INTO consentCoreSuppression(subjectDigest) SELECT ? FROM consentSuppressionIdentity WHERE singleton=1 AND storeId=? AND keyCheck=?",
        [digest,this.storeId,this.keyCheck]);
    } catch(e) {
      if ((e as {code?:string})?.code!=="ER_DUP_ENTRY") return false;
    }
    return await this.status(childRef)==="suppressed";
  }
}

// A core withdrawal is acknowledged as complete only when the independent
// deny record and local cancellation are both confirmed. Local withdrawal is
// attempted even during a registry outage; incomplete results demand durable
// reconciliation and keep real accounts disabled. This is not deletion itself.
export async function recordCoreWithdrawal(principal: ServerPrincipal|null, childRef:string,
  directory:ConsentIdentityDirectory, ledger:ConsentLedger, fence:WritableSuppressionFence,
  now=Math.floor(Date.now()/1000)):Promise<"recorded"|"incomplete"|"denied"> {
  let guardianRef:string|null;
  try {
    if(!isGuardianPrincipal(principal)||!uuid.test(childRef))return "denied";
    guardianRef=await directory.findGuardian(principal.id);
    if(!guardianRef||!await directory.ownsChild(guardianRef,childRef))return "denied";
  } catch {return "denied";}
  let independent=false,local=false;
  try {independent=await fence.suppressCore(childRef);}catch{/* never claim complete */}
  try {local=await ledger.withdraw(guardianRef,childRef,"core_learning",now);}catch{/* never claim complete */}
  return independent&&local?"recorded":"incomplete";
}
