import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { createConnection } from "mysql2/promise";
import { verifiedStagingConnectionOptions, curriculumCounts, seedCurriculum } from "./seed-content.mjs";
import { disposableCiMysqlOptions, assertDisposableCiMysql } from "./disposable-ci-mysql.mjs";

// Explicit TLS staging or exact disposable loopback CI integration suite. Synthetic users are created by
// actual auth routes and removed by their exact per-run account IDs.
const ci = process.argv[2] === "--ci";
if (process.argv.length !== 3 || (!ci && process.argv[2] !== "--staging") ||
    process.env.VERCEL_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_NAME === "production") {
  throw new Error("Refusing to run outside explicitly requested isolated verification.");
}
const options = ci ? disposableCiMysqlOptions() : verifiedStagingConnectionOptions(process.env.DATABASE_URL);
const expectedDatabase = ci ? "mathfuel_test_ci" : "mathfuel_staging";
assert((process.env.JWT_SECRET ?? "").length >= 32, "A dedicated staging JWT secret is required");
assert(process.env.VITE_APP_ID, "VITE_APP_ID is required");
const control = await createConnection(options);
const emails = [];
const run = randomUUID();
let pool;
let phase = "staging connection";
let success = false;
const passed = label => console.log("PASS", label);
const denied = (promise, code) => assert.rejects(promise, error => error?.code === code, "Expected " + code);
const request = cookie => ({ protocol: "https", headers: cookie ? { cookie } : {} });
try {
  const [[db]] = await control.query("SELECT DATABASE() AS db");
  assert.equal(db.db, expectedDatabase);
  if (ci) {
    await assertDisposableCiMysql(control);
    await seedCurriculum(control, "ci");
    const repeat=await seedCurriculum(control, "ci");
    assert.equal(repeat.domains+repeat.skills+repeat.problems,0);
    passed("MySQL 8.4 seeded curriculum idempotently in a disposable CI fixture");
  } else {
    const [[tls]] = await control.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    assert(tls.Value);
  }
  for (const [table, expected] of Object.entries({ mathDomains: curriculumCounts.domains, mathSkills: curriculumCounts.skills, mathProblems: curriculumCounts.problems })) {
    const [[row]] = await control.query("SELECT COUNT(*) AS total FROM " + table);
    assert(Number(row.total) >= expected);
  }
  passed(ci ? "exact isolated CI schema and curriculum present" : "exact staging schema, encrypted transport, curriculum present");

  const [{ appRouter }, { createContext }, { getDb }, { COOKIE_NAME }] = await Promise.all([
    import("../server/routers.ts"), import("../server/_core/context.ts"), import("../server/db.ts"), import("../shared/const.ts"),
  ]);
  pool = (await getDb()).$client;
  const [[appDb]] = await pool.promise().query("SELECT DATABASE() AS db, @@session.time_zone AS tz");
  assert.equal(appDb.db, expectedDatabase); assert.equal(appDb.tz, "+00:00");
  if (!ci) {
    const [[appTls]] = await pool.promise().query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
    assert(appTls.Value);
  }

  phase = "registration and authenticated accounts";
  async function actor(label, userType) {
    const email = "release-" + run + "-" + label + "@example.test";
    emails.push(email);
    const password = randomBytes(24).toString("base64url");
    let cookie = "";
    const res = { cookie(name, value) { cookie = name + "=" + value; }, clearCookie() {} };
    const guest = appRouter.createCaller({ req: request(), res, user: null });
    const registered = await guest.auth.register({ email, password, name: "Release QA " + label, userType, ...(userType === "student" ? { gradeLevel: 1 } : {}) });
    assert(registered.user?.id); assert(!("passwordHash" in registered.user));
    cookie = "";
    const login = await guest.auth.login({ email, password });
    assert(login.success && cookie.startsWith(COOKIE_NAME + "="));
    const context = await createContext({ req: request(cookie), res, info: {} });
    assert.equal(context.user?.id, registered.user.id); assert.equal(context.user?.userType, userType);
    return { id: registered.user.id, caller: appRouter.createCaller(context) };
  }
  const student = await actor("learner", "student");
  const other = await actor("other-learner", "student");
  const parentA = await actor("parent-a", "parent");
  const parentB = await actor("parent-b", "parent");
  const guest = appRouter.createCaller({ req: request(), res: {}, user: null });
  passed("four synthetic accounts through actual registration, login, JWT and MySQL");
  assert.equal((await guest.auth.getAccountPolicy()).accountsEnabled, true);
  const originalEnv = process.env.VERCEL_ENV;
  try {
    process.env.VERCEL_ENV = "production";
    assert.equal((await guest.auth.getAccountPolicy()).accountsEnabled, false);
    assert.equal(await student.caller.auth.me(), null);
    await denied(student.caller.parent.getMyParents(), "UNAUTHORIZED");
    await denied(guest.auth.register({ email: "blocked@example.test", password: "fake-invalid", name: "Synthetic", userType: "student" }), "FORBIDDEN");
  } finally {
    if (originalEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalEnv;
  }
  await denied(student.caller.auth.setUserType({ userType: "parent" }), "FORBIDDEN");
  await denied(parentA.caller.auth.setUserType({ userType: "student" }), "FORBIDDEN");
  passed("production accounts fail closed; authenticated self-service role escalation denied");

  phase = "empty curriculum and role boundaries";
  await denied(student.caller.practice.startSession({ gradeLevel: 12 }), "PRECONDITION_FAILED");
  await denied(guest.practice.startSession({ gradeLevel: 1 }), "UNAUTHORIZED");
  await denied(guest.parent.getChildren(), "UNAUTHORIZED");
  await denied(student.caller.parent.getChildren(), "FORBIDDEN");
  await denied(student.caller.parent.getChildProgress({ childId: other.id }), "FORBIDDEN");
  await denied(parentA.caller.parent.generateInviteCode(), "FORBIDDEN");
  assert.deepEqual(await parentA.caller.parent.getChildren(), []);
  await denied(parentA.caller.parent.getChildProgress({ childId: student.id }), "FORBIDDEN");
  await denied(parentA.caller.parent.getMissionProgress({ childId: student.id }), "FORBIDDEN");
  passed("unavailable grade cannot complete; guest, student and unrelated parent blocked");

  phase = "invite expiry, role and atomic one-time redemption";
  const expired = await student.caller.parent.generateInviteCode();
  await control.execute("UPDATE inviteCodes SET expiresAt = DATE_SUB(NOW(), INTERVAL 1 DAY) WHERE studentId = ? AND code = ?", [student.id, expired.code]);
  await denied(parentA.caller.parent.redeemInviteCode({ code: expired.code }), "BAD_REQUEST");
  const simultaneous = await Promise.all([student.caller.parent.generateInviteCode(), student.caller.parent.generateInviteCode()]);
  assert.equal(simultaneous[0].code, simultaneous[1].code);
  const invite = simultaneous[0];
  assert.notEqual(invite.code, expired.code);
  await denied(other.caller.parent.redeemInviteCode({ code: invite.code }), "FORBIDDEN");
  const competing = await Promise.allSettled([parentA.caller.parent.redeemInviteCode({ code: invite.code }), parentB.caller.parent.redeemInviteCode({ code: invite.code })]);
  assert.equal(competing.filter(x => x.status === "fulfilled").length, 1);
  const parent = competing[0].status === "fulfilled" ? parentA : parentB;
  const unrelated = parent === parentA ? parentB : parentA;
  const [[links]] = await control.execute("SELECT COUNT(*) AS n FROM parentStudentLinks WHERE studentId = ?", [student.id]);
  assert.equal(Number(links.n), 1);
  await denied(unrelated.caller.parent.redeemInviteCode({ code: invite.code }), "BAD_REQUEST");
  assert.equal((await parent.caller.parent.getChildren())[0].id, student.id);
  assert.deepEqual(await unrelated.caller.parent.getChildren(), []);
  await denied(parent.caller.parent.getChildProgress({ childId: other.id }), "FORBIDDEN");
  passed("expired code denied, student denied, concurrent redemption produces only one link, reuse denied");

  phase = "real ten-question adaptive session";
  const empty = await student.caller.practice.startSession({ gradeLevel: 1 });
  await denied(student.caller.practice.completeSession({ sessionId: empty.sessionId }), "PRECONDITION_FAILED");
  const { sessionId } = await student.caller.practice.startSession({ gradeLevel: 1 });
  await denied(other.caller.practice.getNextProblem({ sessionId, gradeLevel: 1 }), "NOT_FOUND");
  const seen = new Set(), difficulties = [];
  for (let i = 0; i < 10; i++) {
    const question = await student.caller.practice.getNextProblem({ sessionId, gradeLevel: 1 });
    assert(question); assert(!seen.has(question.id)); assert(!("correctAnswer" in question)); assert(!("hintSteps" in question));
    seen.add(question.id); difficulties.push(question.difficulty);
    const [[answer]] = await control.execute("SELECT correctAnswer FROM mathProblems WHERE id = ?", [question.id]);
    const response = await student.caller.practice.submitAnswer({
      sessionId, problemId: question.id, answer: i === 0 ? "intentionally incorrect" : String(answer.correctAnswer),
      hintsViewed: i === 0 ? 1 : 0, timeSpentSeconds: 1,
    });
    assert.equal(response.isCorrect, i !== 0);
    if (i === 0) await denied(student.caller.practice.submitAnswer({ sessionId, problemId: question.id, answer: String(answer.correctAnswer) }), "CONFLICT");
  }
  const results = await student.caller.practice.completeSession({ sessionId });
  assert.equal(results.totalProblems, 10); assert.equal(results.correctAnswers, 9); assert.equal(results.accuracy, 90);
  await denied(student.caller.practice.completeSession({ sessionId }), "PRECONDITION_FAILED");
  const [[saved]] = await control.execute("SELECT totalProblems,correctAnswers,hintsUsed,status FROM practiceSessions WHERE id = ? AND studentId = ?", [sessionId, student.id]);
  assert.deepEqual([saved.totalProblems, saved.correctAnswers, saved.hintsUsed, saved.status], [10, 9, 1, "completed"]);
  const [[attempts]] = await control.execute("SELECT COUNT(*) AS n,COUNT(DISTINCT problemId) AS uniqueN FROM problemAttempts WHERE sessionId = ?", [sessionId]);
  assert.equal(Number(attempts.n), 10); assert.equal(Number(attempts.uniqueN), 10);
  passed("10 distinct questions, nine correct, one hint, 90% accuracy, exact durable session, difficulty sequence " + difficulties.join(","));

  phase = "grades 2–5 structured curriculum and answer privacy";
  for (const gradeLevel of [2,3,4,5]) {
    const skills = await guest.mathContent.getSkillsByGrade({ gradeLevel });
    const skill = skills.find(s => s.slug.startsWith("g" + gradeLevel + "-") && s.prerequisiteSkillId);
    assert(skill);
    const publicQuestions = await guest.mathContent.getProblemsBySkill({ skillId: skill.id });
    assert.equal(publicQuestions.length,10);
    assert(publicQuestions.every(q => !("correctAnswer" in q) && !("hintSteps" in q) && !("explanation" in q)));
    const { sessionId: sid } = await student.caller.practice.startSession({ gradeLevel, skillIds: [skill.id] });
    const seenIds = new Set();
    for (let i=0;i<10;i++) {
      const question=await student.caller.practice.getNextProblem({ sessionId:sid,gradeLevel });
      assert(question && !seenIds.has(question.id)); seenIds.add(question.id);
      const [[answer]]=await control.execute("SELECT correctAnswer FROM mathProblems WHERE id=?",[question.id]);
      const result=await student.caller.practice.submitAnswer({ sessionId:sid,problemId:question.id,answer:String(answer.correctAnswer) });
      assert(result.isCorrect);
    }
    const result=await student.caller.practice.completeSession({sessionId:sid});
    assert.equal(result.accuracy,100); assert.equal(result.totalProblems,10);
    passed("grade " + gradeLevel + " focused 10-question session persisted; no public answer leakage");
  }
  await denied(other.caller.aiTutor.getSessionFeedback({sessionId}),"NOT_FOUND");
  await denied(other.caller.aiTutor.submitFeedback({sessionId,responseType:"hint",rating:"up"}),"NOT_FOUND");
  await denied(other.caller.aiTutor.getFeedbackStats(),"FORBIDDEN");
  const feedback=await student.caller.aiTutor.submitFeedback({sessionId,responseType:"hint",rating:"up",comment:"synthetic free text",aiResponseText:"synthetic free text"});
  assert(feedback.success);
  const [[feedbackRow]]=await control.execute("SELECT comment,aiResponseText FROM aiFeedback WHERE id=?",[feedback.id]);
  assert.equal(feedbackRow.comment,null); assert.equal(feedbackRow.aiResponseText,null);
  const savedFeedback=await student.caller.aiTutor.getSessionFeedback({sessionId});
  assert(savedFeedback.some(f=>f.id===feedback.id));
  assert(savedFeedback.every(f=>!("aiResponseText" in f) && !("comment" in f) && !("studentId" in f)));
  passed("AI feedback scoped to its owner; free text discarded");

  phase = "linked parent dashboard and revocation";
  phase = "family overview and recent session ordering";
  const [child] = await parent.caller.parent.getChildren();
  assert.equal(child.id, student.id);
  assert(child.recentSessions.some(row => row.id === sessionId && row.totalProblems === 10 && row.correctAnswers === 9));
  const details = await parent.caller.parent.getChildProgress({ childId: student.id });
  assert(details.sessions.some(row => row.id === sessionId && row.correctAnswers === 9));
  assert(details.mastery.length > 0);
  await parent.caller.parent.getMissionProgress({ childId: student.id });
  await denied(unrelated.caller.parent.getChildProgress({ childId: student.id }), "FORBIDDEN");
  await denied(unrelated.caller.parent.getMissionProgress({ childId: student.id }), "FORBIDDEN");
  await denied(unrelated.caller.parent.unlinkChild({ childId: student.id }), "FORBIDDEN");
  phase = "student disconnect and pending invitation expiry";
  assert.deepEqual((await student.caller.parent.getMyParents()).map(p=>p.id),[parent.id]);
  await denied(other.caller.parent.disconnectParent({parentId:parent.id}),"FORBIDDEN");
  const pending=await student.caller.parent.generateInviteCode();
  await student.caller.parent.disconnectParent({parentId:parent.id});
  assert.deepEqual(await student.caller.parent.getMyParents(),[]);
  assert.deepEqual(await student.caller.parent.getMyInviteCodes(),[]);
  await denied(parent.caller.parent.getChildProgress({childId:student.id}),"FORBIDDEN");
  await denied(parent.caller.parent.getMissionProgress({childId:student.id}),"FORBIDDEN");
  await denied(parent.caller.parent.redeemInviteCode({code:pending.code}),"BAD_REQUEST");
  phase = "student invitation cancellation";
  const cancelled=await student.caller.parent.generateInviteCode();
  await student.caller.parent.cancelMyInvites();
  await denied(unrelated.caller.parent.redeemInviteCode({code:cancelled.code}),"BAD_REQUEST");
  // Explicitly clear *only* fixture attempt counters to test a fresh sliding window.
  await control.execute("DELETE FROM auditLog WHERE adminId IN (?,?) AND action='family_invite_attempt'",[parent.id,unrelated.id]);
  phase = "parent unlink and durable rate limit";
  const fresh=await student.caller.parent.generateInviteCode();
  await parent.caller.parent.redeemInviteCode({code:fresh.code});
  await parent.caller.parent.unlinkChild({ childId: student.id });
  const another=await student.caller.parent.generateInviteCode();
  const bad=another.code.slice(0,5)+(another.code.endsWith("A")?"B":"A");
  for(let i=0;i<5;i++) await denied(unrelated.caller.parent.redeemInviteCode({code:bad}),"BAD_REQUEST");
  await denied(unrelated.caller.parent.redeemInviteCode({code:another.code}),"TOO_MANY_REQUESTS");
  assert.deepEqual(await unrelated.caller.parent.getChildren(),[]);
  passed("student cancellation and disconnect immediately revoke links and pending codes; five attempts throttle sixth");
  phase = "revoked parent session denied on all reads";
  assert.deepEqual(await parent.caller.parent.getChildren(), []);
  await denied(parent.caller.parent.getChildProgress({ childId: student.id }), "FORBIDDEN");
  await denied(parent.caller.parent.getMissionProgress({ childId: student.id }), "FORBIDDEN");
  passed("parent sees linked progress only; unrelated account cannot read or unlink; existing session loses access on disconnect");
  success = true;
} catch (error) {
  const line = String(error?.stack || "").match(/verify-staging-release\.mjs:(\d+):(\d+)/);
  console.error("FAIL", phase, typeof error?.code === "string" ? error.code : error?.name ?? "ERROR", line ? "assertion line " + line[1] : "");
  process.exitCode = 1;
} finally {
  try {
    if (emails.length) {
      const marks = emails.map(() => "?").join(",");
      const [rows] = await control.execute("SELECT id FROM users WHERE email IN (" + marks + ")", emails);
      const ids = rows.map(r => Number(r.id));
      if (ids.length) {
        const placeholders = ids.map(() => "?").join(",");
        await control.beginTransaction();
        for (const table of ["problemAttempts","practiceSessions","studentSkillMastery","studentDailyStats","studentStreaks","studentBadges","missionRuns","aiFeedback"]) {
          await control.execute("DELETE FROM " + table + " WHERE studentId IN (" + placeholders + ")", ids);
        }
        await control.execute("DELETE FROM inviteCodes WHERE studentId IN (" + placeholders + ") OR usedBy IN (" + placeholders + ")", [...ids,...ids]);
        await control.execute("DELETE FROM parentStudentLinks WHERE parentId IN (" + placeholders + ") OR studentId IN (" + placeholders + ")", [...ids,...ids]);
        await control.execute("DELETE FROM passwordResetTokens WHERE userId IN (" + placeholders + ")", ids);
        await control.execute("DELETE FROM auditLog WHERE adminId IN (" + placeholders + ") AND action='family_invite_attempt'", ids);
        await control.execute("DELETE FROM users WHERE id IN (" + placeholders + ") AND email IN (" + marks + ")", [...ids,...emails]);
        await control.commit();
        passed("only per-run synthetic accounts and their records cleaned up");
      }
    }
  } catch (error) {
    await control.rollback().catch(() => {});
    console.error("FAIL fixture cleanup", error?.code ?? "ERROR");
    success = false;
    process.exitCode = 1;
  }
  if (pool) await pool.promise().end();
  await control.end();
}
if (success) console.log(ci ? "CI_PLATFORM_INTEGRATION_PASS" : "STAGING_RELEASE_INTEGRATION_PASS");
