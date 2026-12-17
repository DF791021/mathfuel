// Browser E2E acceptance against a disposable loopback CI-only database.
// No externally hosted preview, payment, AI, analytics, or real user data.
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { once } from "node:events";
import express from "express";
import { createConnection } from "mysql2/promise";
import { disposableCiMysqlOptions, assertDisposableCiMysql } from "./disposable-ci-mysql.mjs";

if (process.env.GITHUB_ACTIONS!=="true" || process.env.NODE_ENV!=="test" || process.env.VERCEL_ENV!=="preview")
  throw Error("Browser acceptance is restricted to isolated CI.");
const options=disposableCiMysqlOptions();
const playwrightPath=process.env.MATHFUEL_PLAYWRIGHT_ENTRY;
assert(playwrightPath && path.isAbsolute(playwrightPath),"Pinned CI Playwright installation is required");
const { chromium } = await import(pathToFileURL(playwrightPath).href);
const control=await createConnection(options);
let server, browser, pool;
const run=randomUUID(), contexts=[];
let phase="setup";
const name = label => "Fictional QA " + label;
const log = label => console.log("PASS browser",label);
try {
  await assertDisposableCiMysql(control);
  const { createApp }=await import("../server/_core/app.ts");
  const {getDb}=await import("../server/db.ts");
  pool=(await getDb()).$client;
  const [[appDb]]=await pool.promise().query("SELECT DATABASE() AS db");
  assert.equal(appDb.db,"mathfuel_test_ci");
  const app=createApp(), root=path.resolve("dist/public");
  app.use(express.static(root));
  app.get("*",(_req,res)=>res.sendFile(path.join(root,"index.html")));
  server=app.listen(0,"127.0.0.1");
  await once(server,"listening");
  const origin="http://127.0.0.1:"+server.address().port;
  browser=await chromium.launch({headless:true});
  async function newPage(mobile=false) {
    const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1280,height:900},
      reducedMotion:"reduce",serviceWorkers:"block"});
    contexts.push(context);
    await context.route("**/*",route=>{
      const url=new URL(route.request().url());
      return url.origin===origin||["data:","blob:"].includes(url.protocol)?route.continue():route.abort();
    });
    const page=await context.newPage();
    page.setDefaultTimeout(30000);
    return {context,page};
  }
  async function actor(label,type,mobile=false) {
    const {page,context}=await newPage(mobile);
    const email="browser-"+run+"-"+label+"@example.test", password=randomBytes(24).toString("base64url");
    await page.goto(origin+"/signup");
    await page.getByRole("button",{name:type==="student"?/I'm a Student/:/I'm a Parent/}).click();
    await page.locator("#name").fill(name(label));
    await page.locator("#email").fill(email);
    await page.locator("#password").fill(password);
    if(type==="student")await page.getByRole("button",{name:"Grade 1",exact:true}).click();
    await Promise.all([page.waitForURL("**/dashboard"),page.getByRole("button",{name:"Create Account",exact:true}).click()]);
    const [[user]]=await control.execute("SELECT id,userType FROM users WHERE email=?",[email]);
    assert.equal(user.userType,type);
    // Real cookie set by the actual registration route, not an injected session.
    const cookies=await context.cookies();
    assert(cookies.some(c=>c.httpOnly),"HTTP-only auth cookie missing");
    return {page,context,email,password,id:user.id};
  }
  phase="fictional signup and authentication";
  const learner=await actor("learner","student",true);
  const adult=await actor("guardian","parent");
  const stranger=await actor("stranger","parent");
  const login=await newPage();
  await login.page.goto(origin+"/login");
  await login.page.locator("#email").fill(adult.email);
  await login.page.locator("#password").fill(adult.password);
  await Promise.all([login.page.waitForURL("**/dashboard"),login.page.getByRole("button",{name:"Log In",exact:true}).click()]);
  await login.context.close();
  log("three isolated fictional accounts and independent browser login with actual auth cookie");

  phase="adaptive practice";
  function findQuestion(v) {
    if(!v||typeof v!=="object")return;
    if(Number.isInteger(v.id)&&typeof v.questionText==="string")return v;
    for(const nested of Object.values(v)){const q=findQuestion(nested);if(q)return q;}
  }
  async function nextQuestion(action) {
    const [response]=await Promise.all([learner.page.waitForResponse(r=>r.ok()&&r.url().includes("practice.getNextProblem")),action()]);
    const q=findQuestion(await response.json());
    assert(q && !("correctAnswer" in q) && !("hintSteps" in q),"private answer/hint data leaked or no question returned");
    await learner.page.getByText(q.questionText,{exact:true}).waitFor({state:"visible"});
    return q;
  }
  await learner.page.goto(origin+"/practice");
  let q=await nextQuestion(()=>learner.page.getByRole("button",{name:"Let's Go!",exact:true}).click());
  const seen=new Set();
  for(let i=0;i<10;i++){
    assert(!seen.has(q.id));seen.add(q.id);
    // Answers are read only from the disposable fixture, never from public API.
    const [[result]]=await control.execute("SELECT correctAnswer FROM mathProblems WHERE id=?",[q.id]);
    const answer=String(result.correctAnswer);
    const input=learner.page.getByPlaceholder("Type your answer...");
    if(await input.count())await input.fill(answer);
    else {
      const matching=learner.page.getByRole("button").filter({hasText:new RegExp("^[A-D]\\s*"+answer.replace(/[.*+?^${}()|[\]\\]/g,"\\$&")+"$")});
      await matching.click();
    }
    await learner.page.getByRole("button",{name:"Submit Answer",exact:true}).click();
    if(i<9)q=await nextQuestion(()=>learner.page.getByRole("button",{name:"Next Problem",exact:true}).click());
    else await learner.page.getByRole("button",{name:"See Results",exact:true}).click();
  }
  await learner.page.getByRole("heading",{name:"Session Complete!",exact:true}).waitFor({state:"visible"});
  const [[session]]=await control.execute("SELECT totalProblems,correctAnswers,status FROM practiceSessions WHERE studentId=? ORDER BY id DESC LIMIT 1",[learner.id]);
  assert.deepEqual([Number(session.totalProblems),Number(session.correctAnswers),session.status],[10,10,"completed"]);
  log("mobile browser completed ten distinct adaptive problems; exact durable score and answer privacy");

  phase="family dashboard authorization";
  await learner.page.goto(origin+"/dashboard");
  await learner.page.getByText("My progress, missions & family link",{exact:true}).click();
  await learner.page.getByRole("button",{name:"Generate Invite Code",exact:true}).click();
  // The DOM's generated-code element is deliberately scoped to the exact code format.
  const codeLocator=learner.page.locator("div.font-mono").filter({hasText:/^[A-HJ-NP-Z2-9]{6}$/});
  await codeLocator.waitFor({state:"visible"});
  const code=(await codeLocator.innerText()).trim();
  assert.match(code,/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
  for(const p of [adult.page,stranger.page]) {
    await p.goto(origin+"/parent");
    await p.getByRole("heading",{name:"No Linked Students",exact:true}).waitFor({state:"visible"});
  }
  await adult.page.getByPlaceholder("e.g. ABC123").fill(code);
  await adult.page.getByRole("button",{name:"Link",exact:true}).click();
  await adult.page.getByRole("heading",{name:name("learner"),exact:true}).waitFor({state:"visible"});
  await stranger.page.getByPlaceholder("e.g. ABC123").fill(code);
  await stranger.page.getByRole("button",{name:"Link",exact:true}).click();
  await stranger.page.getByText(/invite code is invalid, expired or already used/i).waitFor({state:"visible"});
  assert.equal(await stranger.page.getByRole("heading",{name:name("learner"),exact:true}).count(),0);
  const [[linked]]=await control.execute("SELECT COUNT(*) AS n FROM parentStudentLinks WHERE studentId=? AND parentId=?",[learner.id,adult.id]);
  assert.equal(Number(linked.n),1);
  await adult.page.getByRole("button",{name:"Disconnect this learner",exact:true}).click();
  await adult.page.getByRole("button",{name:"Confirm disconnect",exact:true}).click();
  await adult.page.getByRole("heading",{name:"No Linked Students",exact:true}).waitFor({state:"visible"});
  assert.equal(await adult.page.getByRole("heading",{name:name("learner"),exact:true}).count(),0);
  await learner.page.reload();
  await learner.page.getByText("My progress, missions & family link",{exact:true}).click();
  await learner.page.getByText("No parents connected.",{exact:true}).waitFor({state:"visible"});
  const [[unlinked]]=await control.execute("SELECT COUNT(*) AS n FROM parentStudentLinks WHERE studentId=? AND parentId=?",[learner.id,adult.id]);
  assert.equal(Number(unlinked.n),0);
  log("linked guardian sees only intended learner; consumed invite denied; disconnect removes data from both browsers and SQL");

  phase="saved shop";
  await learner.page.goto(origin+"/shop");
  await learner.page.getByRole("button",{name:"Open this shop round",exact:true}).click();
  await learner.page.getByRole("button",{name:"Welcome visitor 1",exact:true}).click();
  await learner.page.getByRole("button",{name:"Welcome visitor 2",exact:true}).waitFor({state:"visible"});
  await learner.page.reload();
  await learner.page.getByRole("button",{name:"Welcome visitor 2",exact:true}).waitFor({state:"visible"});
  const [[visit]]=await control.execute("SELECT COUNT(*) AS n FROM shopVisits v JOIN shopRounds r ON r.id=v.roundId WHERE r.ownerId=?",[learner.id]);
  assert.equal(Number(visit.n),1);
  log("shop opens, saves a visitor, and reloads the same persisted round");

  phase="saved mission";
  await learner.page.goto(origin+"/missions/make-ten");
  await learner.page.getByRole("button",{name:"Open mission",exact:true}).click();
  await learner.page.locator("#mission-answer").waitFor({state:"visible"});
  const equation=(await learner.page.locator(".mf-equation").innerText()).trim();
  const numbers=equation.match(/\d+/g)?.map(Number);
  assert(numbers && numbers.length===2 && numbers.includes(10));
  const other=numbers.find(v=>v!==10);assert(Number.isInteger(other));
  await learner.page.locator("#mission-answer").fill(String(10-other));
  await learner.page.getByRole("button",{name:"Check answer",exact:true}).click();
  await learner.page.getByRole("button",{name:"Next problem",exact:true}).waitFor({state:"visible"});
  await learner.page.reload();
  await learner.page.getByRole("button",{name:"Next problem",exact:true}).waitFor({state:"visible"});
  log("Make Ten mission records the answer and restores solved step after reload");
  console.log("MATHFUEL_BROWSER_ACCEPTANCE_PASS");
} catch(error) {
  // Synthetic-only run. Log the phase and a small diagnostic, never JWTs,
  // passwords, authorization cookies, raw provider payloads or real data.
  console.error("MATHFUEL_BROWSER_ACCEPTANCE_FAIL",phase,error?.message?.slice(0,600));
  process.exitCode=1;
} finally {
  await browser?.close();
  if(server)await new Promise(resolve=>server.close(resolve));
  if(pool)await pool.promise().end();
  await control.end();
}
