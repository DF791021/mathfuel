// Run exclusively against the ephemeral GitHub Actions MySQL 8.4 fixture.
// No public database, staging user, application or production data is accepted.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createPool } from "mysql2/promise";
import { MysqlConsentLedger } from "../server/_core/mysqlConsentLedger.ts";
import { acceptVerifiedConsent, consentNoticeHash, consentPermits, newConsentChallenge, trustedVerifier } from "../server/_core/parentalConsent.ts";
import { accountsAllowed } from "../server/_core/accountPrivacy.ts";
import { disposableCiMysqlOptions, assertDisposableCiMysql } from "./disposable-ci-mysql.mjs";

const env = process.env;
const pool = createPool({ ...disposableCiMysqlOptions(), connectionLimit: 4 });
const now = Math.floor(Date.now()/1000);
const guardian = randomUUID(), child = randomUUID(), stranger = randomUUID();
const hash = consentNoticeHash("Synthetic test notice v1; optional disclosure independent");
const {publicKey,privateKey} = generateKeyPairSync("ed25519");
const verifier = trustedVerifier({issuer:"synthetic-ci",audience:"mathfuel-ci",method:"synthetic-test-only",
  publicKeyPem:publicKey.export({type:"spki",format:"pem"}).toString()});
const ledger = new MysqlConsentLedger(pool);
const pass = label => console.log("PASS", label);
async function start(scope, parent=guardian, learner=child) {
  const c = newConsentChallenge(parent, learner, scope, hash, now);
  await ledger.insertChallenge(c);
  return c;
}
function proof(c, event=randomUUID(), extra={}) {
  const data = {iss:verifier.issuer,aud:verifier.audience,purpose:"mathfuel-parental-consent",jti:event,
    challengeId:c.challengeId,guardianRef:c.guardianRef,childRef:c.childRef,scope:c.scope,noticeHash:c.noticeHash,
    method:verifier.method,guardianVerified:true,consentGiven:true,iat:now,exp:now+300,...extra};
  const payload=Buffer.from(JSON.stringify(data)).toString("base64url");
  return payload+"."+sign(null,Buffer.from(payload,"ascii"),privateKey).toString("base64url");
}
const accept = (c,t=proof(c)) => acceptVerifiedConsent(ledger,c.challengeId,t,verifier,hash,now);
const permits = scope => consentPermits(ledger,child,scope,hash,now);

try {
  await assertDisposableCiMysql(pool);
  // Never execute DDL against pre-existing consent tables.
  const [[existing]] = await pool.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('consentSubjects','consentGrants','consentChallenges','consentReceipts')");
  assert.equal(Number(existing.n),0);
  const ddl = await readFile(new URL("../docs/sql/parental-consent-ledger.sql",import.meta.url),"utf8");
  for (const sql of ddl.replace(/^--.*$/gm,"").split(";").map(x=>x.trim()).filter(Boolean)) await pool.query(sql);
  pass("isolated MySQL 8.4 fixture and reviewed ledger DDL");
  assert.equal(await permits("core_learning"),false);
  const optionalFirst=await start("optional_third_party_disclosure");
  assert.equal(await accept(optionalFirst),false);
  const core=await start("core_learning");
  const event=randomUUID(), signed=proof(core,event);
  const race=await Promise.all([accept(core,signed),accept(core,signed)]);
  assert.equal(race.filter(Boolean).length,1);
  assert.equal(await accept(core,signed),false);
  assert.equal(await permits("core_learning"),true);
  assert.equal(await permits("optional_third_party_disclosure"),false);
  pass("atomic one-use consent grant, concurrent replay denied; core does not grant disclosure");
  assert.equal(await accept(optionalFirst),false);
  const optional=await start("optional_third_party_disclosure");
  assert.equal(await accept(optional,proof(optional,event)),false);
  assert.equal(await accept(optional),true);
  assert.equal(await permits("optional_third_party_disclosure"),true);
  await assert.rejects(start("core_learning",stranger));
  assert.equal(await ledger.withdraw(stranger,child,"core_learning",now),false);
  assert.equal(await permits("core_learning"),true);
  assert.equal(await consentPermits(ledger,randomUUID(),"core_learning",hash,now),false);
  pass("cross-scope event replay, unrelated guardian, cross-child read denied");
  const pending=await start("core_learning");
  assert.equal(await ledger.withdraw(guardian,child,"core_learning",now),true);
  assert.equal(await accept(pending),false);
  assert.equal(await permits("core_learning"),false);
  assert.equal(await permits("optional_third_party_disclosure"),false);
  const renewal=await start("core_learning");
  assert.equal(await accept(renewal),true);
  assert.equal(await permits("optional_third_party_disclosure"),false);
  assert.equal(await consentPermits(ledger,child,"core_learning",consentNoticeHash("different notice"),now),false);
  const optional2=await start("optional_third_party_disclosure");
  assert.equal(await accept(optional2),true);
  assert.equal(await ledger.withdraw(guardian,child,"optional_third_party_disclosure",now),true);
  assert.equal(await permits("core_learning"),true);
  assert.equal(await permits("optional_third_party_disclosure"),false);
  pass("withdrawal cancels pending callbacks, renewal does not resurrect disclosure, notice changes deny");
  assert.equal(accountsAllowed({...env,VERCEL_ENV:"production",MATHCOOL_RELEASE:"1"}),false);
  pass("production account guard remains closed with consent architecture present");
  console.log("CONSENT_MYSQL_INTEGRATION_PASS");
} finally {
  // The entire runner's ephemeral DB is discarded by Actions. Never drop tables.
  await pool.end();
}
