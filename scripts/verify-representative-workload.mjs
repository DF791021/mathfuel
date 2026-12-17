// Bounded representative app workload: exact disposable CI DB only. Never a
// production connection, external provider, or load against deployed Vercel.
import assert from "node:assert/strict";
import {randomUUID,randomBytes} from "node:crypto";
import {performance} from "node:perf_hooks";
import {createConnection} from "mysql2/promise";
import {disposableCiMysqlOptions,assertDisposableCiMysql} from "./disposable-ci-mysql.mjs";
import {seedCurriculum} from "./seed-content.mjs";
const familyCount=24, concurrency=8, sessionsPerLearner=2, run=randomUUID();
const control=await createConnection(disposableCiMysqlOptions());
const durations=new Map(), ids=[], sessionIds=[], shopIds=[], missionIds=[], emails=[];
let pool, phase="preflight";
const startTime=performance.now();
async function timed(name, fn) {
  const begin=performance.now();
  try {
    const result=await fn();
    const a=durations.get(name)||[];a.push(performance.now()-begin);durations.set(name,a);
    return result;
  } catch (error) {
    // Only the fixed operation label and a safe code; never emit SQL, secrets or payloads.
    const code = String(error?.code||error?.name||"UNKNOWN").replace(/[^A-Za-z0-9_]/g,"").slice(0,50);
    const chain = [];
    for (let e=error?.cause, depth=0; e&&depth<5; e=e.cause, depth++) {
      chain.push(String(e.code||e.name||"UNKNOWN").replace(/[^A-Za-z0-9_]/g,"").slice(0,50));
    }
    throw new Error([name,code,...chain].join(":"),{cause:error});
  }
}
async function rejected(promise,code){ await assert.rejects(promise,e=>e?.code===code); }
function stats(values) {
  const sorted=[...values].sort((a,b)=>a-b);
  const x=p=>Math.round(sorted[Math.max(0,Math.ceil(p*sorted.length)-1)]*100)/100;
  return {count:sorted.length,p50Ms:x(.5),p95Ms:x(.95),maxMs:x(1)};
}
try {
  await assertDisposableCiMysql(control);
  await seedCurriculum(control,"ci");
  const [{appRouter},{createContext},{getDb},{COOKIE_NAME}]=await Promise.all([
    import("../server/routers.ts"),import("../server/_core/context.ts"),import("../server/db.ts"),import("../shared/const.ts")
  ]);
  pool=(await getDb()).$client;
  const [[db]]=await pool.promise().query("SELECT DATABASE() AS db,@@session.time_zone AS tz");
  assert.equal(db.db,"mathfuel_test_ci");assert.equal(db.tz,"+00:00");
  const req=cookie=>({protocol:"https",headers:cookie?{cookie}:{}});
  const guest=appRouter.createCaller({req:req(),res:{},user:null});
  async function actor(i,type,grade=1) {
    const email="workload-"+run+"-"+i+"-"+type+"@example.test", password=randomBytes(24).toString("base64url");
    emails.push(email);
    let cookie="";
    const headers=new Map();
    const res={cookie(name,value){cookie=name+"="+value;},clearCookie(){},
      setHeader(name,value){headers.set(name.toLowerCase(),value);}};

    const publicCaller=appRouter.createCaller({req:req(),res,user:null});
    const registered=await timed("auth.register",()=>publicCaller.auth.register({email,password,name:"Fictional workload "+i,userType:type,...(type==="student"?{gradeLevel:grade}:{})}));
    ids.push(registered.user.id);
    cookie="";
    await timed("auth.login",()=>publicCaller.auth.login({email,password}));
    assert(cookie.startsWith(COOKIE_NAME+"="));
    const context=await createContext({req:req(cookie),res,info:{}});
    assert.equal(context.user?.id,registered.user.id);
    return {id:registered.user.id,caller:appRouter.createCaller(context),headers};
  }
  const skills=new Map();
  for(const gradeLevel of [2,3,4,5]){
    const all=await guest.mathContent.getSkillsByGrade({gradeLevel});
    const skill=all.find(r=>r.slug.startsWith("g"+gradeLevel+"-")&&r.prerequisiteSkillId);
    assert(skill);skills.set(gradeLevel,skill.id);
  }
  const answers=new Map((await control.query("SELECT id,correctAnswer FROM mathProblems"))[0].map(r=>[r.id,String(r.correctAnswer)]));
  phase="bounded mixed-family workload";
  const familyStart=performance.now();
  async function family(i) {
    const gradeLevel=i%5+1;
    const learner=await actor(i,"student",gradeLevel),parent=await actor(i,"parent");
    const invite=await timed("family.invite",()=>learner.caller.parent.generateInviteCode());
    await timed("family.redeem",()=>parent.caller.parent.redeemInviteCode({code:invite.code}));
    for(let session=0;session<sessionsPerLearner;session++){
      const {sessionId}=await timed("practice.start",()=>learner.caller.practice.startSession({gradeLevel,...(gradeLevel===1?{}:{skillIds:[skills.get(gradeLevel)]})}));
      sessionIds.push(sessionId);
      const seen=new Set();
      for(let j=0;j<10;j++) {
        const q=await timed("practice.next",()=>learner.caller.practice.getNextProblem({sessionId,gradeLevel}));
        assert(q&&!seen.has(q.id)&&!Object.hasOwn(q,"correctAnswer")&&!Object.hasOwn(q,"hintSteps"));seen.add(q.id);
        assert(answers.has(q.id));
        const result=await timed("practice.submit",()=>learner.caller.practice.submitAnswer({sessionId,problemId:q.id,answer:answers.get(q.id),timeSpentSeconds:2}));
        assert(result.isCorrect);
        if(j===0)await rejected(learner.caller.practice.submitAnswer({sessionId,problemId:q.id,answer:answers.get(q.id)}),"CONFLICT");
      }
      const result=await timed("practice.complete",()=>learner.caller.practice.completeSession({sessionId}));
      assert.equal(result.totalProblems,10);assert.equal(result.correctAnswers,10);
      const details=await timed("family.progress",()=>parent.caller.parent.getChildProgress({childId:learner.id}));
      assert(details.sessions.some(row=>row.id===sessionId&&row.correctAnswers===10));
    }
    let shop=await timed("shop.start",()=>learner.caller.shop.start({requestId:randomUUID(),variant:"blue",unitPriceCents:1000}));
    assert.equal(learner.headers.get("cache-control"),"private, no-store");
    shopIds.push(shop.round.id);
    for(let v=0;v<10;v++){
      const action={roundId:shop.round.id,expectedRevision:shop.round.revision,actionId:randomUUID()};
      shop=await timed("shop.visitor",()=>learner.caller.shop.admitVisitor(action));
      if(v===0)assert.deepEqual(await learner.caller.shop.admitVisitor(action),shop);
    }
    assert.equal(shop.round.status,"completed");assert.equal(shop.summary.visitors,10);
    let mission=await timed("mission.start",()=>learner.caller.mission.start({missionId:"make-ten"}));
    missionIds.push(mission.id);
    let steps=0;
    while(mission.status!=="completed"){
      assert(++steps<=12&&mission.question);
      const q=mission.question;
      if(!q.solved)mission=await timed("mission.answer",()=>learner.caller.mission.act({runId:mission.id,expectedRevision:mission.revision,actionId:randomUUID(),action:"answer",answer:String(10-q.a)}));
      mission=await timed("mission.next",()=>learner.caller.mission.act({runId:mission.id,expectedRevision:mission.revision,actionId:randomUUID(),action:"next"}));
    }
    const children=await timed("family.children",()=>parent.caller.parent.getChildren());
    assert.deepEqual(children.map(c=>c.id),[learner.id]);
    await timed("family.missions",()=>parent.caller.parent.getMissionProgress({childId:learner.id}));
    await timed("family.disconnect",()=>parent.caller.parent.unlinkChild({childId:learner.id}));
    await rejected(parent.caller.parent.getChildProgress({childId:learner.id}),"FORBIDDEN");
  }
  // Each wave waits for every worker, even on an error. No unbounded fanout.
  for(let i=0;i<familyCount;i+=concurrency){
    const work=await Promise.allSettled(Array.from({length:Math.min(concurrency,familyCount-i)},(_,j)=>family(i+j)));
    assert(work.every(x=>x.status==="fulfilled"),"Mixed-workload wave failed: "+work.filter(x=>x.status==="rejected").map(x=>x.reason?.cause?x.reason.message:x.reason?.code||x.reason?.name||"error").join(","));
  }
  const elapsed=performance.now()-familyStart;
  phase="independent SQL reconciliation";
  const marks=values=>values.map(()=>"?").join(",");
  async function count(sql,values){const [[row]]=await control.execute(sql,values);return Number(row.n);}
  assert.equal(ids.length,familyCount*2);assert.equal(sessionIds.length,familyCount*sessionsPerLearner);
  assert.equal(await count("SELECT COUNT(*) n FROM practiceSessions WHERE id IN ("+marks(sessionIds)+") AND status='completed' AND totalProblems=10 AND correctAnswers=10",sessionIds),sessionIds.length);
  assert.equal(await count("SELECT COUNT(*) n FROM problemAttempts WHERE sessionId IN ("+marks(sessionIds)+")",sessionIds),sessionIds.length*10);
  assert.equal(await count("SELECT COUNT(*) n FROM shopVisits WHERE roundId IN ("+marks(shopIds)+")",shopIds),familyCount*10);
  assert.equal(await count("SELECT COUNT(*) n FROM shopRounds WHERE id IN ("+marks(shopIds)+") AND status='completed'",shopIds),familyCount);
  assert.equal(await count("SELECT COUNT(*) n FROM missionRuns WHERE id IN ("+marks(missionIds)+") AND status='completed'",missionIds),familyCount);
  assert.equal(await count("SELECT COUNT(*) n FROM parentStudentLinks WHERE studentId IN ("+marks(ids)+")",ids),0);
  const report={scope:"disposable-ci-mysql-only",familyCount,concurrency,accounts:ids.length,completedSessions:sessionIds.length,
    attempts:sessionIds.length*10,shopVisits:familyCount*10,missions:missionIds.length,elapsedMs:Math.round(elapsed),
    operations:Object.fromEntries([...durations].map(([key,val])=>[key,stats(val)]))};
  console.log("MATHFUEL_WORKLOAD_METRICS",JSON.stringify(report));
  console.log("MATHFUEL_REPRESENTATIVE_WORKLOAD_PASS");
} catch(error) {
  console.error("MATHFUEL_REPRESENTATIVE_WORKLOAD_FAIL",phase,error?.code||error?.name||"error",String(error?.message||"").slice(0,200));process.exitCode=1;
} finally {
  // Exact disposable CI DB; no real accounts. Keep the rows for remaining CI
  // acceptance and engine disposal at job exit; no broad deletes.
  if(pool)await pool.promise().end();await control.end();
  console.log("workload elapsed ms",Math.round(performance.now()-startTime));
}
