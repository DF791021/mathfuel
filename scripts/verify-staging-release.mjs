import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { createConnection } from "mysql2/promise";
import { verifiedStagingConnectionOptions, curriculumCounts } from "./seed-content.mjs";

// Explicit, staging-only integration suite. Synthetic users are created by
// actual auth routes and removed by their exact per-run account IDs.
if (process.argv.length !== 3 || process.argv[2] !== "--staging" ||
    process.env.VERCEL_ENV === "production" || process.env.RAILWAY_ENVIRONMENT_NAME === "production") {
  throw new Error("Refusing to run outside explicitly requested staging verification.");
}
const options = verifiedStagingConnectionOptions(process.env.DATABASE_URL);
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
  assert.equal(db.db, "mathfuel_staging");
  const [[tls]] = await control.query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  assert(tls.Value);
  for (const [table, expected] of Object.entries({ mathDomains: curriculumCounts.domains, mathSkills: curriculumCounts.skills, mathProblems: curriculumCounts.problems })) {
    const [[row]] = await control.query("SELECT COUNT(*) AS total FROM " + table);
    assert(Number(row.total) >= expected);
  }
  passed("exact staging schema, encrypted transport, curriculum present");

  const [{ appRouter }, { createContext }, { getDb }, { COOKIE_NAME }] = await Promise.all([
    import("../server/routers.ts"), import("../server/_core/context.ts"), import("../server/db.ts"), import("../shared/const.ts"),
  ]);
  pool = (await getDb()).$client;
  const [[appDb]] = await pool.promise().query("SELECT DATABASE() AS db, @@session.time_zone AS tz");
  assert.equal(appDb.db, "mathfuel_staging"); assert.equal(appDb.tz, "+00:00");
  const [[appTls]] = await pool.promise().query("SHOW SESSION STATUS LIKE 'Ssl_cipher'");
  assert(appTls.Value);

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
  const invite = await student.caller.parent.generateInviteCode();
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

  phase = "linked parent dashboard and revocation";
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
  await parent.caller.parent.unlinkChild({ childId: student.id });
  assert.deepEqual(await parent.caller.parent.getChildren(), []);
  await denied(parent.caller.parent.getChildProgress({ childId: student.id }), "FORBIDDEN");
  await denied(parent.caller.parent.getMissionProgress({ childId: student.id }), "FORBIDDEN");
  passed("parent sees linked progress only; unrelated account cannot read or unlink; existing session loses access on disconnect");
  success = true;
} catch (error) {
  console.error("FAIL", phase, typeof error?.code === "string" ? error.code : error?.name ?? "ERROR");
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
if (success) console.log("STAGING_RELEASE_INTEGRATION_PASS");
