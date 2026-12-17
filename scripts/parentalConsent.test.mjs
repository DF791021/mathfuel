import assert from "node:assert/strict";
import { test } from "node:test";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import {
  acceptVerifiedConsent, consentNoticeHash, consentPermits, newConsentChallenge,
  trustedVerifier, verifyConsentReceipt,
} from "../server/_core/parentalConsent.ts";
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const verifier = trustedVerifier({ issuer:"fictional-ci-verifier", audience:"mathfuel-consent-test",
  method:"fictional-test-only", publicKeyPem:publicKey.export({type:"spki",format:"pem"}).toString() });
const now = 1797480000;
const hash = consentNoticeHash("Fictional notice: core learning; optional disclosure is separate.");
const differentHash = consentNoticeHash("Materially changed notice.");
const guardian = randomUUID(), child = randomUUID();
const challenge = newConsentChallenge(guardian, child, "core_learning", hash, now);
function token(c = challenge, overrides = {}, key = privateKey) {
  const payload = Buffer.from(JSON.stringify({
    iss:verifier.issuer, aud:verifier.audience, purpose:"mathfuel-parental-consent", jti:randomUUID(),
    challengeId:c.challengeId, guardianRef:c.guardianRef, childRef:c.childRef, scope:c.scope,
    noticeHash:c.noticeHash, method:verifier.method, guardianVerified:true, consentGiven:true,
    iat:now, exp:now+180, ...overrides,
  })).toString("base64url");
  return payload + "." + sign(null, Buffer.from(payload,"ascii"), key).toString("base64url");
}

test("valid signed receipt binds guardian, child, challenge, scope, notice and expiry; raw token not returned", () => {
  const receipt = verifyConsentReceipt(token(), challenge, verifier, now);
  assert.equal(receipt.guardianRef, guardian);
  assert.equal(receipt.childRef, child);
  assert.equal(receipt.scope, "core_learning");
  assert.equal(receipt.noticeHash, hash);
  assert.match(receipt.receiptHash,/^[a-f0-9]{64}$/);
  assert.equal(receipt.verifiedAt, now);
  assert(!("rawToken" in receipt) && !("jti" in receipt));
});
test("unverified guardian, consent checkbox, wrong identity, scope, notice, issuer, audience or method rejected", () => {
  for (const override of [
    {guardianVerified:false},{consentGiven:false},{childRef:randomUUID()},{guardianRef:randomUUID()},
    {challengeId:randomUUID()},{scope:"optional_third_party_disclosure"},{noticeHash:differentHash},
    {iss:"impostor"},{aud:"wrong"},{method:"email-only"},{purpose:"login"},{childName:"Do not retain"},
    {iat:now+1},{iat:now-1},{exp:now},{exp:now+301},{jti:"not-opaque"},
  ]) assert.throws(() => verifyConsentReceipt(token(challenge,override),challenge,verifier,now));
});
test("forgery, malformed and expired input fail closed", () => {
  const other = generateKeyPairSync("ed25519");
  for (const value of [null, {}, "", "a.b.c", "a.".repeat(3000), token(challenge,{},other.privateKey), token()+"="]) {
    assert.throws(() => verifyConsentReceipt(value,challenge,verifier,now));
  }
  assert.throws(() => verifyConsentReceipt(token(),challenge,verifier,now+181));
  assert.throws(() => verifyConsentReceipt(token(),challenge,verifier,now+600));
  assert.throws(() => newConsentChallenge("child@example.test", child, "core_learning", hash, now));
  assert.throws(() => trustedVerifier({issuer:"example",audience:"test",method:"test",publicKeyPem:
    generateKeyPairSync("rsa",{modulusLength:2048}).publicKey.export({type:"spki",format:"pem"}).toString()}));
});
test("acceptance requires a persisted challenge and current notice; backend failure denies", async () => {
  let writes=0;
  const ledger={findChallenge:async()=>challenge, consumeAndGrant:async(r,until,at)=>{
    writes++; assert.equal(r.challengeId,challenge.challengeId); assert(until>at); return true;
  }};
  assert.equal(await acceptVerifiedConsent(ledger,challenge.challengeId,token(),verifier,differentHash,now),false);
  assert.equal(await acceptVerifiedConsent({...ledger,findChallenge:async()=>null},challenge.challengeId,token(),verifier,hash,now),false);
  assert.equal(await acceptVerifiedConsent(ledger,challenge.challengeId,token(challenge,{guardianVerified:false}),verifier,hash,now),false);
  assert.equal(writes,0);
  assert.equal(await acceptVerifiedConsent(ledger,challenge.challengeId,token(),verifier,hash,now),true);
  assert.equal(writes,1);
  assert.equal(await acceptVerifiedConsent({...ledger,consumeAndGrant:async()=>{throw Error("db down")}},challenge.challengeId,token(),verifier,hash,now),false);
});
test("core grant and separately granted disclosure must both be current; withdrawal, expiry and new notice deny", async () => {
  const core={guardianRef:guardian,childRef:child,scope:"core_learning",noticeHash:hash,verifiedAt:now-10,validUntil:now+500,withdrawnAt:null};
  const optional={...core,scope:"optional_third_party_disclosure"};
  let grants=[core];
  const ledger={findGrants:async()=>grants};
  assert.equal(await consentPermits(ledger,child,"core_learning",hash,now),true);
  assert.equal(await consentPermits(ledger,child,"optional_third_party_disclosure",hash,now),false);
  grants=[core,optional];
  assert.equal(await consentPermits(ledger,child,"optional_third_party_disclosure",hash,now),true);
  assert.equal(await consentPermits(ledger,child,"core_learning",differentHash,now),false);
  assert.equal(await consentPermits(ledger,child,"core_learning",hash,now+501),false);
  grants=[{...core,withdrawnAt:now},optional];
  assert.equal(await consentPermits(ledger,child,"core_learning",hash,now),false);
  assert.equal(await consentPermits(ledger,child,"optional_third_party_disclosure",hash,now),false);
  grants=[optional];
  assert.equal(await consentPermits(ledger,child,"optional_third_party_disclosure",hash,now),false);
  assert.equal(await consentPermits({findGrants:async()=>{throw Error("db down")}},child,"core_learning",hash,now),false);
});
