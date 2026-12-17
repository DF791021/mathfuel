// Review/CI-only; not connected to public routes. These bindings are not
// verification of family authority; signed consent remains mandatory.
import type { Pool, RowDataPacket } from "mysql2/promise";
import type { ConsentIdentityDirectory } from "./consentEnrollment.ts";

type GuardianRow = RowDataPacket & { guardianRef: string };
type CountRow = RowDataPacket & { n: number };
const validAccount = (id: number) => Number.isSafeInteger(id) && id > 0;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export class MysqlConsentDirectory implements ConsentIdentityDirectory {
  private readonly pool: Pool;
  constructor(pool: Pool) { this.pool = pool; }

  async ensureGuardian(accountId: number, candidateRef: string): Promise<string | null> {
    if (!validAccount(accountId) || !uuid.test(candidateRef)) return null;
    // Use the live account role, not a caller's assertion. Concurrent starts
    // for the same account keep the first randomly generated guardian ref.
    await this.pool.execute(
      "INSERT INTO consentGuardianAccounts (accountId,guardianRef) SELECT id,? FROM users WHERE id=? AND userType='parent' AND role='user' " +
      "ON DUPLICATE KEY UPDATE guardianRef=consentGuardianAccounts.guardianRef",
      [candidateRef, accountId]);
    return this.findGuardian(accountId);
  }

  async findGuardian(accountId: number): Promise<string | null> {
    if (!validAccount(accountId)) return null;
    const [rows] = await this.pool.execute<GuardianRow[]>(
      "SELECT a.guardianRef FROM consentGuardianAccounts a JOIN users u ON u.id=a.accountId WHERE a.accountId=? AND u.userType='parent' AND u.role='user'", [accountId]);
    return rows.length === 1 ? rows[0].guardianRef : null;
  }

  async isBoundGuardian(guardianRef: string): Promise<boolean> {
    if (!uuid.test(guardianRef)) return false;
    const [[row]] = await this.pool.execute<CountRow[]>(
      "SELECT COUNT(*) AS n FROM consentGuardianAccounts a JOIN users u ON u.id=a.accountId WHERE a.guardianRef=? AND u.userType='parent' AND u.role='user'",[guardianRef]);
    return Number(row?.n) === 1;
  }

  async ownsChild(guardianRef: string, childRef: string): Promise<boolean> {
    if (!uuid.test(guardianRef) || !uuid.test(childRef)) return false;
    const [[row]] = await this.pool.execute<CountRow[]>(
      "SELECT COUNT(*) AS n FROM consentSubjects WHERE guardianRef=? AND childRef=?",[guardianRef,childRef]);
    return Number(row?.n) === 1;
  }
}
