// Run exclusively against the ephemeral GitHub Actions MySQL 8.4 fixture.
// No public database, staging user, application or production data is accepted.
import assert from "node:assert/strict";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createPool } from "mysql2/promise";
import { MysqlConsentLedger } from "../server/_core/mysqlConsentLedger.ts";
import { MysqlConsentDirectory } from "../server/_core/mysqlConsentDirectory.ts";
import { ConsentEnrollment } from "../server/_core/consentEnrollment.ts";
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
  const [[existing]] = await pool.query("SELECT COUNT(*) AS n FROM information_schema.tables WHERE table_schema=DATABASE() AND table_name IN ('consentSubjects','consentGrants','consentChallenges','consentReceipts','consentGuardianAccounts','consentLearnerAccounts')");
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
  // Full synthetic identity-binding lifecycle against migrated users + actual ledger.
  const directory = new MysqlConsentDirectory(pool);
  let fenceState = "clear";
  const fence = {status:async () => {if(fenceState==="throw")throw Error("offline");return fenceState;}};
  const enrollment = new ConsentEnrollment(directory,ledger,verifier,fence,"Synthetic test notice v1; optional disclosure independent");
  async function fixtureAccount(type, connection=pool) {
    const [result] = await connection.execute("INSERT INTO users (openId,name,userType,role) VALUES (?,?,?,'user')",
      ["consent-ci-"+randomUUID(),"Fictional Consent QA",type]);
    return {id:Number(result.insertId),userType:type,role:"user"};
  }
  const guardianAccount=await fixtureAccount("parent"), unrelatedAccount=await fixtureAccount("parent"),
    studentAccount=await fixtureAccount("student");
  assert.equal(await enrollment.beginNewChild(studentAccount,now),null);
  assert.equal(await enrollment.beginNewChild({...studentAccount,userType:"parent"},now),null);
  const binding=await enrollment.beginNewChild(guardianAccount,now);
  assert(binding);
  const sibling=await enrollment.beginNewChild(guardianAccount,now);
  assert(sibling && sibling.childRef!==binding.childRef && sibling.guardianRef===binding.guardianRef);
  assert.equal(await enrollment.beginForChild(unrelatedAccount,binding.childRef,"core_learning",now),null);
  assert.equal(await enrollment.beginForChild(guardianAccount,binding.childRef,"optional_third_party_disclosure",now),null);
  const readGuardian=(account=guardianAccount,scope="core_learning",notice=hash)=>ledger.withGuardianConsent(account.id,binding.childRef,scope,notice,fence,async()=> "authorized",now);
  let created=0;
  const createLearner=async conn=>{created++;return (await fixtureAccount("student",conn)).id;};
  const provision=()=>ledger.provisionLearnerAfterConsent(guardianAccount.id,binding.childRef,hash,fence,createLearner,now);
  assert.deepEqual(await readGuardian(),{allowed:false});
  assert.deepEqual(await provision(),{allowed:false});
  assert.equal(created,0);
  assert.equal(await enrollment.acceptProviderCallback(binding.challengeId,proof(binding,randomUUID(),{guardianVerified:false}),now),false);
  assert.equal(await enrollment.acceptProviderCallback(binding.challengeId,proof(binding),now),true);
  assert.deepEqual(await readGuardian(),{allowed:true,value:"authorized"});
  assert.deepEqual(await readGuardian(unrelatedAccount),{allowed:false});
  assert.deepEqual(await readGuardian(guardianAccount,"optional_third_party_disclosure"),{allowed:false});
  assert.deepEqual(await readGuardian(guardianAccount,"core_learning",consentNoticeHash("changed")),{allowed:false});
  const learner=await provision();assert(learner.allowed);assert.equal(created,1);
  assert.deepEqual(await provision(),{allowed:false});assert.equal(created,1);
  const readLearner=(id=learner.value,scope="core_learning")=>ledger.withLearnerConsent(id,scope,hash,fence,async(_conn,ref)=>ref,now);
  assert.deepEqual(await readLearner(),{allowed:true,value:binding.childRef});
  assert.deepEqual(await readLearner(studentAccount.id),{allowed:false});
  assert.deepEqual(await readLearner(guardianAccount.id),{allowed:false});
  pass("authenticated guardian binding, no pre-consent child provisioning, atomic one learner per subject, unrelated accounts denied");
  for(const state of ["suppressed","unavailable","throw"]) {
    fenceState=state;
    assert.deepEqual(await readGuardian(),{allowed:false});
    assert.deepEqual(await readLearner(),{allowed:false});
  }
  fenceState="clear";
  const disclosure=await enrollment.beginForChild(guardianAccount,binding.childRef,"optional_third_party_disclosure",now);
  assert(disclosure && await enrollment.acceptProviderCallback(disclosure.challengeId,proof(disclosure),now));
  assert.deepEqual(await readLearner(learner.value,"optional_third_party_disclosure"),{allowed:true,value:binding.childRef});
  await pool.execute("UPDATE users SET userType='teacher' WHERE id=?",[guardianAccount.id]);
  assert.deepEqual(await readGuardian(),{allowed:false});
  assert.deepEqual(await readLearner(),{allowed:false});
  await pool.execute("UPDATE users SET userType='parent' WHERE id=?",[guardianAccount.id]);
  pass("independent disclosure, suppression registry unavailable or denied, live account roles rechecked inside transaction");

  // Hold an authorized operation while withdrawal competes for the same
  // subject lock. Withdrawal must serialize behind the SQL operation.
  let enter, release;
  const entered=new Promise(resolve=>{enter=resolve;});
  const unblock=new Promise(resolve=>{release=resolve;});
  const holder=ledger.withGuardianConsent(guardianAccount.id,binding.childRef,"core_learning",hash,fence,async()=>{
    enter();await unblock;return "locked";
  },now);
  await Promise.race([entered,holder.then(()=>{throw Error("authorization unexpectedly ended before transaction lock");})]);
  let withdrew=false;
  const withdrawal=enrollment.withdraw(guardianAccount,binding.childRef,"core_learning",now).then(result=>{withdrew=true;return result;});
  try {
    await new Promise(resolve=>setTimeout(resolve,100));
    assert.equal(withdrew,false,"withdrawal cannot complete while the subject transaction is active");
  } finally {release();}
  assert.deepEqual(await holder,{allowed:true,value:"locked"});
  assert.equal(await withdrawal,true);
  assert.deepEqual(await readGuardian(),{allowed:false});
  assert.deepEqual(await readLearner(),{allowed:false});
  assert.deepEqual(await readLearner(learner.value,"optional_third_party_disclosure"),{allowed:false});
  pass("transactional permission gate serializes local withdrawal; all subsequent learner/guardian access denied");
  assert.equal(accountsAllowed({...env,VERCEL_ENV:"production",MATHCOOL_RELEASE:"1"}),false);
  pass("production account guard remains closed with consent architecture present");
  console.log("CONSENT_MYSQL_INTEGRATION_PASS");
} finally {
  // The entire runner's ephemeral DB is discarded by Actions. Never drop tables.
  await pool.end();
}
