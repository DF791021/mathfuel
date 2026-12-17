import assert from "node:assert/strict";
import { test } from "node:test";
import { disposableCiMysqlOptions } from "./disposable-ci-mysql.mjs";
import { buildProgression } from "./curriculum-progression.mjs";
import { curriculumCounts, seedCurriculum, verifiedStagingConnectionOptions } from "./seed-content.mjs";

const valid = new URL("mysql://stage_runtime:synthetic@staging.invalid:3306/mathfuel_staging");
valid.searchParams.set("ssl", JSON.stringify({ ca: "-----BEGIN CERTIFICATE-----\nTEST FIXTURE\n-----END CERTIFICATE-----", rejectUnauthorized: true }));

test("seed guard rejects absent TLS, administrator, production schema and injected options", () => {
  assert.equal(verifiedStagingConnectionOptions(valid.href).ssl.rejectUnauthorized, true);
  for (const target of [
    "mysql://stage_runtime:synthetic@staging.invalid/mathfuel_staging",
    valid.href.replace("stage_runtime", "root"),
    valid.href.replace("mathfuel_staging", "mathfuel_production"),
    valid.href + "&database=production",
    valid.href.replace("true", "false"),
  ]) assert.throws(() => verifiedStagingConnectionOptions(target));
});

function fake({ database = "mathfuel_staging", tls = "TLS_AES_256_GCM_SHA384", fail = false } = {}) {
  let domains = new Map(), skills = new Map(), problems = new Map();
  let snapshot;
  const status = { locked: false, rolledBack: false, committed: false, writes: 0 };
  return {
    status, counts: () => ({ domains: domains.size, skills: skills.size, problems: problems.size }),
    query: async sql => [[sql.includes("DATABASE()") ? { databaseName: database } : { Value: tls }]],
    beginTransaction: async () => { snapshot = [new Map(domains), new Map(skills), new Map(problems)]; },
    commit: async () => { status.committed = true; },
    rollback: async () => { [domains, skills, problems] = snapshot; status.rolledBack = true; },
    execute: async (sql, params) => {
      if (sql.includes("GET_LOCK")) { status.locked = true; return [[{ acquired: 1 }]]; }
      if (sql.includes("RELEASE_LOCK")) { status.locked = false; return [[{ released: 1 }]]; }
      let map, key;
      if (sql.includes("mathDomains")) { map = domains; key = sql.startsWith("SELECT") ? params[0] : params[1]; }
      if (sql.includes("mathSkills")) { map = skills; key = sql.startsWith("SELECT") ? params[0] : params[2]; }
      if (sql.includes("mathProblems")) { map = problems; key = JSON.stringify([params[0], sql.startsWith("SELECT") ? params[1] : params[3]]); }
      assert.ok(map, "Unexpected statement");
      if (sql.startsWith("SELECT")) return [[...(map.has(key) ? [{ id: map.get(key) }] : [])]];
      assert.ok(sql.startsWith("INSERT"));
      if (map === problems && fail) throw new Error("injected failure");
      assert.ok(!map.has(key));
      const id = map.size + 1; map.set(key, id); status.writes++;
      return [{ insertId: id }];
    },
  };
}
test("reviewed curriculum loads 15 domains, 47 skills, 350 questions; repeat writes zero", async () => {
  const conn = fake();
  const first = await seedCurriculum(conn);
  assert.deepEqual(curriculumCounts, { domains: 15, skills: 47, problems: 350 });
  assert.deepEqual(first, { ...curriculumCounts, expected: curriculumCounts });
  const repeat = await seedCurriculum(conn);
  assert.deepEqual(repeat, { domains: 0, skills: 0, problems: 0, expected: curriculumCounts });
  assert.deepEqual(conn.counts(), curriculumCounts);
  assert.equal(conn.status.locked, false);
});
test("failed writes roll back and release the lock", async () => {
  const conn = fake({ fail: true });
  await assert.rejects(seedCurriculum(conn));
  assert.deepEqual(conn.counts(), { domains: 0, skills: 0, problems: 0 });
  assert.ok(conn.status.rolledBack);
  assert.equal(conn.status.locked, false);
});
test("actual connection must be staging and encrypted before any write", async () => {
  for (const conn of [fake({ database: "production" }), fake({ tls: "" })]) {
    await assert.rejects(seedCurriculum(conn));
    assert.equal(conn.status.writes, 0);
    assert.equal(conn.status.locked, false);
  }
});

test("grades 2–5 progression has ordered prerequisites, distinct prompts and five difficulty tiers", () => {
  const { domains, skills, problems } = buildProgression();
  assert.deepEqual([...new Set(domains.map(x => x.gradeLevel))], [2,3,4,5]);
  const seen = new Set(["hundreds-tens-ones"]);
  for (const skill of skills) {
    assert(seen.has(skill.prerequisite), skill.slug);
    assert(!seen.has(skill.slug));
    seen.add(skill.slug);
    const questions = problems[skill.slug];
    assert.equal(questions.length, 10);
    assert.equal(new Set(questions.map(q=>q.questionText)).size, 10);
    assert.deepEqual([...new Set(questions.map(q=>q.difficulty))], [1,2,3,4,5]);
    assert(questions.every(q=>Number.isFinite(Number(q.correctAnswer)) && JSON.parse(q.hintSteps).length === 2));
  }
  assert.equal(problems["g2-three-digit"][0].correctAnswer, "121");
  assert.equal(problems["g3-multiply"][0].correctAnswer, "12");
  assert.equal(problems["g4-equivalent"][0].correctAnswer, "2");
  assert.equal(problems["g5-decimal-add"][0].correctAnswer, "1.52");
  assert.equal(problems["g5-volume"][0].correctAnswer, "24");
});

test("CI seeder requires exact isolated MySQL fixture; no escape to staging or prod", () => {
  const good={GITHUB_ACTIONS:"true",NODE_ENV:"test",VERCEL_ENV:"preview",MATHFUEL_TEST_DATABASE_NAME:"mathfuel_test_ci",
    DATABASE_URL:"mysql://mf_test:fictional@127.0.0.1:3306/mathfuel_test_ci"};
  assert.equal(disposableCiMysqlOptions(good).uri,good.DATABASE_URL);
  for (const override of [{GITHUB_ACTIONS:"false"},{VERCEL_ENV:"production"},{RAILWAY_ENVIRONMENT_NAME:"production"},
      {DATABASE_URL:good.DATABASE_URL.replace("127.0.0.1","staging.invalid")},
      {DATABASE_URL:good.DATABASE_URL.replace("mf_test","root")},
      {DATABASE_URL:good.DATABASE_URL.replace("mathfuel_test_ci","mathfuel_production")},
      {DATABASE_URL:good.DATABASE_URL+"?database=production"}]) assert.throws(()=>disposableCiMysqlOptions({...good,...override}));
});
