import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import {newConsentChallenge,consentNoticeHash} from "../server/_core/parentalConsent.ts";
import {KidConsentSandbox} from "../server/_core/kidConsentSandbox.ts";
const now=1900000000;
const driverEnv={NODE_ENV:"test",VERCEL_ENV:"preview",MATHFUEL_KID_SANDBOX:"1"};
const local=()=>newConsentChallenge(randomUUID(),randomUUID(),"core_learning",consentNoticeHash("fictional test notice"),now);
const parent="fictional-parent@example.test";
const challenge=randomUUID(), session=randomUUID();
const begin={status:"CHALLENGE",challenge:{challengeId:challenge,type:"CHALLENGE_PARENTAL_CONSENT",url:"https://family.k-id.com/authorize?otp=fictional"}};
const success={status:"PASS",sessionId:session,approverEmail:parent,id:challenge};
const active={sessionId:session,status:"ACTIVE",ageStatus:"DIGITAL_MINOR",jurisdiction:"US-CA",hasApproverEmail:true,managedBy:"GUARDIAN",kuid:randomUUID(),permissions:[],requiredDataProcessingConsentFor:[]};
function driver(rows) {
  const requests=[];
  const service=new KidConsentSandbox("fictional-test-key",async (url,opts)=>{
    const parsed=new URL(url); assert.equal(parsed.origin,"https://game-api.test.k-id.com"); assert.equal(opts.redirect,"error"); assert.equal(opts.headers.Authorization,"Bearer fictional-test-key");
    requests.push({path:parsed.pathname+parsed.search,body:opts.body?JSON.parse(opts.body):undefined});
    const next=rows.shift(); if(next instanceof Error)throw next;
    return next instanceof Response?next:new Response(JSON.stringify(next),{headers:{"Content-Type":"application/json"}});
  },driverEnv);
  return {service,requests};
}
test("explicit test environment, never production",()=>{
  assert.throws(()=>new KidConsentSandbox("x",fetch,{...driverEnv,VERCEL_ENV:"production"}));
  assert.throws(()=>new KidConsentSandbox("x",fetch,{NODE_ENV:"test"}));
  assert.throws(()=>new KidConsentSandbox("x\n",fetch,driverEnv));
});
test("documented test host, minimal fictional age, exact challenge and provider requery",async()=>{
  const {service,requests}=driver([begin,success,active]); const c=local();
  const started=await service.begin(c,parent,now); assert(started);
  assert.equal(started.binding.localChallenge.challengeId,c.challengeId);
  assert.equal(started.binding.providerChallengeId,challenge);
  assert(!JSON.stringify(started.binding).includes(parent));
  assert.deepEqual(requests[0],{path:"/api/v1/age-gate/check",body:{jurisdiction:"US-CA",age:9}});
  assert.deepEqual(await service.observe(started.binding,now+5),{state:"observed_test_approval",providerChallengeId:challenge,providerSessionId:session});
  assert.equal(requests[1].path,"/api/v1/challenge/get-status?challengeId="+challenge);
  assert.equal(requests[2].path,"/api/v1/session/get?sessionId="+session);
});
test("rejects direct age gate pass, wrong challenge, unsafe portal, non-fictional email, and optional disclosure",async()=>{
  for(const response of [{status:"PASS",session:active},{...begin,challenge:{...begin.challenge,type:"CHALLENGE_PARENT_INVITE"}},{...begin,challenge:{...begin.challenge,url:"https://evil.invalid/authorize?otp=fictional"}},{...begin,challenge:{...begin.challenge,url:"https://family.k-id.com/other?otp=fictional"}}]) {
    assert.equal(await driver([response]).service.begin(local(),parent,now),null);
  }
  const {service,requests}=driver([]);
  assert.equal(await service.begin(local(),"not-fictional@invalid.example",now),null);
  assert.equal(await service.begin({...local(),scope:"optional_third_party_disclosure"},parent,now),null);
  assert.equal(requests.length,0);
});
test("pending, denial, mismatched approver and cross-challenge are never approvals",async()=>{
  for(const [response,expected] of [[{status:"PENDING"},"pending"],[{status:"FAIL"},"denied"],[{...success,approverEmail:"another@example.test"},"denied"],[{...success,id:randomUUID()},"denied"]]){
    const {service}=driver([begin,response]);const {binding}=await service.begin(local(),parent,now);
    assert.equal((await service.observe(binding,now+5)).state,expected);
  }
});
test("session revocation, incorrect session, no guardian, age, jurisdiction, outstanding notice all deny",async()=>{
  for(const patch of [{status:"REVOKED"},{sessionId:randomUUID()},{hasApproverEmail:false},{managedBy:"PLAYER"},{ageStatus:"LEGAL_ADULT"},{jurisdiction:"US-TX"},{requiredDataProcessingConsentFor:["notice"]}]){
    const {service}=driver([begin,success,{...active,...patch}]);const {binding}=await service.begin(local(),parent,now);
    assert.equal((await service.observe(binding,now+5)).state,"denied");
  }
});
test("timeout, HTTP rate limits, malformed or oversized response, and expired local challenge fail closed",async()=>{
  for(const response of [new Error("network"),new Response("{}",{status:429,headers:{"Content-Type":"application/json"}}),new Response("{",{headers:{"Content-Type":"application/json"}}),new Response(" ".repeat(65537),{headers:{"Content-Type":"application/json"}})]){
    const {service}=driver([begin,response]),{binding}=await service.begin(local(),parent,now);
    assert.equal((await service.observe(binding,now+5)).state,"unavailable");
  }
  const {service,requests}=driver([begin]),{binding}=await service.begin(local(),parent,now);
  assert.equal((await service.observe(binding,now+1)).state,"unavailable");
  assert.equal((await service.observe(binding,now+600)).state,"unavailable");
  assert.equal(requests.length,1);
});
