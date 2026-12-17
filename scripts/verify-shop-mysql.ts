/**
 * Exercise shop routes, transactions and saved-record projections against real
 * MySQL. Fixtures are explicitly scoped to one random run and always cleaned up.
 * This verifies backend/database behavior, not a browser interaction or HTTP UI.
 */
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import mysql, { type Connection } from "mysql2/promise";
import type { Pool, RowDataPacket } from "mysql2";
import type { Request, Response } from "express";
import { readMigrationFiles } from "drizzle-orm/migrator";
import type { AppRouter } from "../server/routers";
import type { ShopAdmitInput, ShopOverview, ShopRoundView, ShopStartInput, ShopSummary } from "../shared/shop";
import { describeFailure, requireDisposableMySql } from "./mysql-verification/guard";

const target = requireDisposableMySql();
assert(target.databaseName.startsWith("mathfuel_test_"),
  "The shop write harness requires an explicitly named mathfuel_test_* database.");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const workerPath = path.join(root, "scripts/mysql-verification/shop-worker.ts");
const reportPath = path.resolve(process.env.MATHFUEL_SHOP_MYSQL_REPORT_PATH || path.join(root, "tmp/shop-mysql-verification.json"));
const fixtureToken = randomUUID();
const fixtureEmails: string[] = [];
const workers: ShopWorker[] = [];
let control: Connection | undefined;
let lock: Connection | undefined;
let locked = false;
let applicationPool: Pool | undefined;
let currentCheck = "guarded database preflight";
const report: Record<string, unknown> & { checks: Array<{ name: string; passed: boolean; details?: unknown }> } = {
  startedAt: new Date().toISOString(),
  database: target.databaseName,
  harness: "Actual authenticated shop tRPC routes, MySQL persistence, independent SQL reads and separate Node/MySQL workers. No mocked persistence; browser and HTTP UI are not exercised.",
  checks: [],
};
const pass = (name: string, details?: unknown) => {
  report.checks.push({ name, passed: true, ...(details === undefined ? {} : { details }) });
  process.stdout.write("PASS " + name + "\n");
};

type WorkerCommand = {
  operation: "start" | "get" | "admit" | "overview" | "close";
  start?: ShopStartInput;
  roundId?: string;
  action?: ShopAdmitInput;
};
class ShopWorker {
  process: ChildProcessWithoutNullStreams;
  connectionId = 0;
  private sequence = 0;
  private failure: Error | null = null;
  private closed = false;
  private pending = new Map<number, { resolve: (value: any) => void; reject: (error: Error) => void; timer: NodeJS.Timeout }>();
  private readyResolve!: () => void;
  private readyReject!: (error: Error) => void;
  ready: Promise<void>;
  exited: Promise<void>;
  constructor(cookie: string, expectedUserId: number) {
    this.ready = new Promise((resolve, reject) => { this.readyResolve = resolve; this.readyReject = reject; });
    this.process = spawn(process.execPath, ["--import", "tsx", workerPath], {
      cwd: root, env: process.env, stdio: ["pipe", "pipe", "pipe"],
    });
    const timer = setTimeout(() => this.fail(new Error("Shop worker initialization timed out.")), 30_000);
    const lines = createInterface({ input: this.process.stdout });
    lines.on("line", line => {
      if (!line.startsWith("SHOP_VERIFY:")) return;
      const message = JSON.parse(line.slice("SHOP_VERIFY:".length));
      if (message.event === "ready") {
        clearTimeout(timer); this.connectionId = message.connectionId; this.readyResolve();
      } else if (message.event === "fatal") {
        clearTimeout(timer);
        this.fail(Object.assign(new Error(message.error.message), { code: message.error.code }));
      } else if (message.event === "result") {
        const item = this.pending.get(message.id);
        if (!item) return;
        clearTimeout(item.timer); this.pending.delete(message.id);
        if (message.ok) item.resolve(message.value);
        else item.reject(Object.assign(new Error(message.error.message), { code: message.error.code }));
      }
    });
    // Drain initialization/driver diagnostics without publishing credentials.
    this.process.stderr.resume();
    this.process.stdin.on("error", error => this.fail(error));
    this.process.on("error", error => { clearTimeout(timer); this.fail(error); });
    this.exited = new Promise(resolve => this.process.once("close", code => {
      clearTimeout(timer); this.closed = true;
      if (code !== 0 || this.pending.size) this.fail(new Error("Shop worker exited before its request finished."));
      resolve();
    }));
    this.process.stdin.write(JSON.stringify({ cookie, expectedUserId }) + "\n");
  }
  private fail(error: Error) {
    this.failure ??= error; this.readyReject(error);
    for (const item of this.pending.values()) { clearTimeout(item.timer); item.reject(error); }
    this.pending.clear();
  }
  async call<T = unknown>(command: WorkerCommand): Promise<T> {
    if (this.failure) throw this.failure;
    if (this.closed || this.process.stdin.destroyed) throw new Error("Shop worker is closed.");
    await this.ready;
    if (this.failure) throw this.failure;
    const id = ++this.sequence;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id); reject(new Error("Shop worker request timed out."));
      }, 30_000);
      this.pending.set(id, { resolve, reject, timer });
      this.process.stdin.write(JSON.stringify({ ...command, id }) + "\n", error => { if (error) this.fail(error); });
    });
  }
  async close() {
    if (this.closed || this.process.exitCode !== null) return;
    const timer = setTimeout(() => this.process.kill("SIGKILL"), 2000);
    if (this.failure) this.process.kill("SIGTERM");
    else void this.call({ operation: "close" }).then(() => this.process.stdin.end()).catch(() => this.process.kill("SIGTERM"));
    await this.exited; clearTimeout(timer);
  }
}

type Caller = ReturnType<AppRouter["createCaller"]>;
type Actor = { id: number; cookie: string; caller: Caller };
const request = (cookie?: string) => ({ protocol: "https", headers: { ...(cookie ? { cookie } : {}) } }) as Request;
const actionFor = (view: ShopRoundView): ShopAdmitInput =>
  ({ roundId: view.round.id, expectedRevision: view.round.revision, actionId: randomUUID() });
const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const denied = (promise: Promise<unknown>, code: string) =>
  assert.rejects(promise, error => (error as { code?: string }).code === code, "Expected " + code + ".");

async function workerFor(actor: Actor) {
  const worker = new ShopWorker(actor.cookie, actor.id);
  workers.push(worker); await worker.ready;
  return worker;
}

async function rawRound(roundId: string) {
  const [rounds] = await control!.execute<RowDataPacket[]>(
    "SELECT id, modelVersion, status, revision, createdAt, completedAt, UNIX_TIMESTAMP(createdAt) AS createdEpoch, UNIX_TIMESTAMP(completedAt) AS completedEpoch FROM shopRounds WHERE id = ?", [roundId]);
  const [offers] = await control!.execute<RowDataPacket[]>(
    "SELECT id, roundId, variant, unitPriceCents, unitCostCents, startingStock, createdAt FROM shopOffers WHERE roundId = ?", [roundId]);
  const [visits] = await control!.execute<RowDataPacket[]>(
    "SELECT id, roundId, offerId, visitorNumber, budgetCents, preferredVariant, requestedQuantity, outcome, reason, createdAt FROM shopVisits WHERE roundId = ? ORDER BY visitorNumber", [roundId]);
  const [sales] = await control!.execute<RowDataPacket[]>(
    "SELECT s.id, s.visitId, s.offerId, s.quantity, s.unitPriceCents, s.unitCostCents, s.createdAt FROM shopSaleLines s JOIN shopVisits v ON v.id = s.visitId WHERE v.roundId = ? ORDER BY v.visitorNumber", [roundId]);
  assert.equal(rounds.length, 1); assert.equal(offers.length, 1);
  return { round: rounds[0], offer: offers[0], visits, sales };
}

async function assertStored(view: ShopRoundView) {
  const raw = await rawRound(view.round.id);
  const { createdEpoch, completedEpoch, ...round } = raw.round;
  const { totalVisitors, ...visibleRound } = view.round;
  assert.equal(totalVisitors, 10);
  assert.deepEqual(plain(round), visibleRound, "Visible round fields must match independently read SQL.");
  assert.deepEqual(plain(raw.offer), view.offer, "Visible offer fields must match independently read SQL.");
  assert.deepEqual(plain(raw.visits), view.visits, "Every displayed visit must be a stored row.");
  assert.deepEqual(plain(raw.sales), view.saleLines, "Every displayed sale line must be a stored row.");
  const buyers = new Set(raw.sales.map(row => String(row.visitId))).size;
  const unitsSold = raw.sales.reduce((total, row) => total + Number(row.quantity), 0);
  const revenueCents = raw.sales.reduce((total, row) => total + Number(row.quantity) * Number(row.unitPriceCents), 0);
  const variableCostCents = raw.sales.reduce((total, row) => total + Number(row.quantity) * Number(row.unitCostCents), 0);
  const expected: Omit<ShopSummary, "conversionPercent"> = {
    visitors: raw.visits.length, buyers, nonBuyers: raw.visits.length - buyers, unitsSold,
    revenueCents, variableCostCents, contributionCents: revenueCents - variableCostCents,
    remainingStock: Number(raw.offer.startingStock) - unitsSold,
  };
  const { conversionPercent, ...summary } = view.summary;
  assert.deepEqual(summary, expected, "Summary must be computed from the persisted rows.");
  if (!raw.visits.length) assert.equal(conversionPercent, null);
  else {
    assert.equal(typeof conversionPercent, "number");
    assert(Math.abs(conversionPercent! - buyers / raw.visits.length * 100) <= 0.05,
      "Conversion must represent buying visitors, within a single decimal rounding tolerance.");
  }
  assert(raw.sales.every(sale => raw.visits.some(visit =>
    visit.id === sale.visitId && visit.offerId === sale.offerId && visit.outcome === "bought")));
  assert.equal(raw.visits.filter(visit => visit.outcome === "bought").length, buyers);
  assert(unitsSold <= Number(raw.offer.startingStock));
  assert.equal(Date.parse(view.round.createdAt), Math.round(Number(createdEpoch) * 1000));
  if (completedEpoch === null) assert.equal(view.round.completedAt, null);
  else assert.equal(Date.parse(view.round.completedAt!), Math.round(Number(completedEpoch) * 1000));
  assert(!/"(?:ownerId|activeKey|startRequestId|passwordHash|email|openId|actionId)"\s*:/.test(JSON.stringify(view)),
    "The inspectable payload must omit account/authentication and write-deduplication fields.");
  return raw;
}

try {
  control = await mysql.createConnection({ uri: target.connectionString, timezone: "Z" });
  await control.query("SET SESSION time_zone = '+00:00'");
  const [server] = await control.query<RowDataPacket[]>(
    "SELECT DATABASE() AS databaseName, VERSION() AS version, @@version_comment AS versionComment, CONNECTION_ID() AS connectionId");
  assert.equal(server[0].databaseName, target.databaseName);
  assert(!/mariadb/i.test(String(server[0].version) + String(server[0].versionComment)));
  report.server = server[0];
  const [tables] = await control.execute<RowDataPacket[]>(
    "SELECT TABLE_NAME AS name, ENGINE AS engine FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME IN ('users','shopRounds','shopOffers','shopVisits','shopSaleLines')", [target.databaseName]);
  assert.equal(tables.length, 5, "Apply the current Drizzle migrations before shop verification.");
  assert(tables.every(table => table.engine === "InnoDB"));
  const expectedMigrations = readMigrationFiles({ migrationsFolder: path.join(root, "drizzle") });
  assert.equal(expectedMigrations.length, 7, "Expected the reviewed seven-entry migration journal.");
  const [migrations] = await control.query<RowDataPacket[]>("SELECT hash, created_at FROM __drizzle_migrations ORDER BY created_at");
  assert.deepEqual(migrations.map(row => ({ hash: row.hash, timestamp: Number(row.created_at) })),
    expectedMigrations.map(migration => ({ hash: migration.hash, timestamp: migration.folderMillis })));
  pass("real MySQL, transactional shop tables and the seven reviewed migrations are present", { tables });

  const [{ appRouter }, { createContext }, { getDb }, { COOKIE_NAME }] = await Promise.all([
    import("../server/routers"), import("../server/_core/context"), import("../server/db"), import("../shared/const"),
  ]);
  const database = await getDb();
  assert(database);
  applicationPool = (database as unknown as { $client: Pool }).$client;
  const [session] = await applicationPool.promise().query<RowDataPacket[]>("SELECT @@session.time_zone AS zone");
  assert.equal(session[0].zone, "+00:00");

  async function actor(label: string, userType: "student" | "teacher"): Promise<Actor> {
    const email = "shop-mysql-" + fixtureToken + "-" + label + "@example.test";
    fixtureEmails.push(email);
    const password = randomBytes(24).toString("base64url");
    let cookie = "";
    const res = { cookie(name: string, value: string) { cookie = name + "=" + value; }, clearCookie() {}, setHeader() {} } as unknown as Response;
    const anonymous = appRouter.createCaller({ req: request(), res, user: null });
    const registered = await anonymous.auth.register({
      email, password, name: "Shop verification " + label, userType,
      ...(userType === "student" ? { gradeLevel: 1 } : {}),
    });
    assert(registered.user?.id);
    cookie = "";
    await anonymous.auth.login({ email, password });
    assert(cookie.startsWith(COOKIE_NAME + "="));
    const context = await createContext({ req: request(cookie), res, info: {} as never });
    assert.equal(context.user?.id, registered.user.id);
    return { id: registered.user.id, cookie, caller: appRouter.createCaller(context) };
  }

  currentCheck = "authenticated fixture setup and guest denial";
  const learner = await actor("learner", "student");
  const teacher = await actor("teacher", "teacher");
  report.fixtureUserIds = { learner: learner.id, teacher: teacher.id };
  const guest = appRouter.createCaller({ req: request(), res: { cookie() {}, clearCookie() {}, setHeader() {} } as unknown as Response, user: null });
  await denied(guest.shop.getOverview(), "UNAUTHORIZED");
  await denied(guest.shop.start({ requestId: randomUUID(), variant: "blue", unitPriceCents: 1000 }), "UNAUTHORIZED");
  assert.deepEqual(await learner.caller.shop.getOverview(), { activeRoundId: null, rounds: [] });
  pass("authenticated fictional learner and teacher fixtures; guests cannot open saved shop records");

  const workerA = await workerFor(learner);
  const workerB = await workerFor(learner);
  assert.notEqual(workerA.connectionId, workerB.connectionId);
  assert(![workerA.connectionId, workerB.connectionId].includes(Number(server[0].connectionId)));
  report.workerConnectionIds = [workerA.connectionId, workerB.connectionId];
  const originalStart: ShopStartInput = { requestId: randomUUID(), variant: "blue", unitPriceCents: 1000 };

  currentCheck = "concurrent identical starts and immutable start request";
  const starts = await Promise.all([
    workerA.call<ShopRoundView>({ operation: "start", start: originalStart }),
    workerB.call<ShopRoundView>({ operation: "start", start: originalStart }),
  ]);
  assert.deepEqual(starts[0], starts[1]);
  let view = starts[0];
  assert.equal(view.round.revision, 0);
  assert.equal(view.summary.visitors, 0);
  assert.equal(view.summary.conversionPercent, null);
  await assertStored(view);
  await denied(learner.caller.shop.start({ ...originalStart, unitPriceCents: 1500 }), "CONFLICT");
  await denied(learner.caller.shop.start({ ...originalStart, requestId: randomUUID() }), "CONFLICT");
  const [active] = await control.execute<RowDataPacket[]>(
    "SELECT COUNT(*) AS n FROM shopRounds WHERE ownerId = ? AND status = 'in_progress'", [learner.id]);
  assert.equal(Number(active[0].n), 1);
  pass("concurrent identical starts create one round and offer; changed or competing start requests cannot reset it");

  currentCheck = "validation and owner boundaries";
  for (const invalid of [
    { requestId: randomUUID(), variant: "blue", unitPriceCents: 501 },
    { requestId: randomUUID(), variant: "blue", unitPriceCents: 2001 },
    { requestId: randomUUID(), variant: "blue", unitPriceCents: 1000, sql: "SELECT * FROM users" },
  ]) await denied(learner.caller.shop.start(invalid as never), "BAD_REQUEST");
  await denied(learner.caller.shop.admitVisitor({ ...actionFor(view), expectedRevision: -1 }), "BAD_REQUEST");
  await denied(learner.caller.shop.admitVisitor({ ...actionFor(view), quantity: 100 } as never), "BAD_REQUEST");
  await denied(guest.shop.getRound({ roundId: view.round.id }), "UNAUTHORIZED");
  await denied(teacher.caller.shop.getRound({ roundId: view.round.id }), "NOT_FOUND");
  await denied(teacher.caller.shop.admitVisitor(actionFor(view)), "NOT_FOUND");
  assert.deepEqual(await teacher.caller.shop.getOverview(), { activeRoundId: null, rounds: [] });
  assert.deepEqual(await learner.caller.shop.getRound({ roundId: view.round.id }), view);
  await assertStored(view);
  pass("invalid or extra input writes nothing; another owner cannot inspect or advance the round");

  currentCheck = "concurrent retry of the same visitor";
  const firstAction = actionFor(view);
  const firstStarted = Date.now();
  const firstResults = await Promise.all([
    workerA.call<ShopRoundView>({ operation: "admit", action: firstAction }),
    workerB.call<ShopRoundView>({ operation: "admit", action: firstAction }),
  ]);
  assert.deepEqual(firstResults[0], firstResults[1]);
  view = firstResults[0];
  assert.equal(view.round.revision, 1);
  assert.equal(view.summary.visitors, 1);
  assert.equal(view.saleLines.length, 1);
  assert.equal(view.summary.revenueCents, 1000);
  assert(Date.parse(view.visits[0].createdAt) >= firstStarted - 2000);
  assert(Date.parse(view.visits[0].createdAt) <= Date.now() + 2000);
  await assertStored(view);
  const reloadWorker = await workerFor(learner);
  assert(![workerA.connectionId, workerB.connectionId].includes(reloadWorker.connectionId));
  assert.deepEqual(await reloadWorker.call<ShopRoundView>({ operation: "get", roundId: view.round.id }), view);
  await reloadWorker.close();
  pass("one retried visitor creates one visit and sale, surviving independent SQL and fresh-process reload");

  currentCheck = "competing revisions queued behind an actual database lock";
  lock = await mysql.createConnection({ uri: target.connectionString, timezone: "Z" });
  await lock.query("SET SESSION time_zone = '+00:00'");
  await lock.beginTransaction(); locked = true;
  await lock.execute("SELECT id FROM shopRounds WHERE id = ? FOR UPDATE", [view.round.id]);
  const contenderA = workerA.call<ShopRoundView>({ operation: "admit", action: actionFor(view) });
  const contenderB = workerB.call<ShopRoundView>({ operation: "admit", action: actionFor(view) });
  const settled = Promise.allSettled([contenderA, contenderB]);
  const deadline = Date.now() + 10_000;
  let bothWaiting = false;
  while (Date.now() < deadline) {
    const [processes] = await control.query<RowDataPacket[]>("SHOW FULL PROCESSLIST");
    bothWaiting = [workerA.connectionId, workerB.connectionId].every(id =>
      processes.some(row => Number(row.Id) === id && /shopRounds/i.test(String(row.Info || ""))));
    if (bothWaiting) break;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  assert(bothWaiting, "Both independent workers must reach the locked round before its lock is released.");
  await lock.commit(); locked = false;
  const outcomes = await settled;
  const winners = outcomes.filter(result => result.status === "fulfilled") as PromiseFulfilledResult<ShopRoundView>[];
  const losers = outcomes.filter(result => result.status === "rejected") as PromiseRejectedResult[];
  assert.equal(winners.length, 1); assert.equal(losers.length, 1);
  assert.equal(losers[0].reason.code, "CONFLICT");
  view = winners[0].value;
  assert.equal(view.round.revision, 2);
  assert.equal(view.summary.visitors, 2);
  assert.equal(view.summary.buyers, 2);
  assert.equal(view.summary.unitsSold, 3);
  await assertStored(view);
  pass("real row locking permits one next visitor and rejects the stale competing revision");

  currentCheck = "ten visitors and independently calculated totals";
  let lastAction: ShopAdmitInput | undefined;
  let completionStarted = Date.now();
  while (view.round.status !== "completed") {
    assert(view.round.revision < 10, "A round did not complete after ten visitors.");
    lastAction = actionFor(view);
    completionStarted = Date.now();
    view = await learner.caller.shop.admitVisitor(lastAction);
    await assertStored(view);
  }
  assert(lastAction);
  assert.deepEqual(view.summary, {
    visitors: 10, buyers: 6, nonBuyers: 4, unitsSold: 9,
    revenueCents: 9000, variableCostCents: 3600, contributionCents: 5400,
    remainingStock: 1, conversionPercent: 60,
  });
  assert.equal(view.visits.length, 10);
  assert.equal(view.saleLines.length, 6);
  assert.equal(new Set(view.visits.map(visit => visit.visitorNumber)).size, 10);
  assert(view.visits.filter(visit => visit.outcome !== "bought").every(visit =>
    !view.saleLines.some(sale => sale.visitId === visit.id)));
  assert(Date.parse(view.round.completedAt!) >= completionStarted - 2000);
  assert(Date.parse(view.round.completedAt!) <= Date.now() + 2000);
  assert.deepEqual(await workerA.call<ShopRoundView>({ operation: "admit", action: lastAction }), view);
  const completed = view;
  const originalRows = plain(await rawRound(view.round.id));
  pass("ten persisted visits include nonbuyers; six buyers and nine units produce independently verified money totals");

  currentCheck = "completed rounds cannot gain an eleventh visitor";
  await denied(learner.caller.shop.admitVisitor(actionFor(completed)), "BAD_REQUEST");
  assert.deepEqual(await learner.caller.shop.getRound({ roundId: completed.round.id }), completed);
  const [roundState] = await control.execute<RowDataPacket[]>(
    "SELECT activeKey FROM shopRounds WHERE id = ?", [completed.round.id]);
  assert.equal(roundState[0].activeKey, null);
  pass("completion retry is durable and a new action cannot create an eleventh visit");

  currentCheck = "historical offers and sale prices remain unchanged";
  let next = await learner.caller.shop.start({ requestId: randomUUID(), variant: "red", unitPriceCents: 1500 });
  assert.notEqual(next.round.id, completed.round.id);
  assert.notEqual(next.offer.id, completed.offer.id);
  next = await learner.caller.shop.admitVisitor(actionFor(next));
  assert.equal(next.saleLines[0].unitPriceCents, 1500);
  assert.equal(next.offer.variant, "red");
  await assertStored(next);
  assert.deepEqual(plain(await rawRound(completed.round.id)), originalRows);
  assert.deepEqual(await learner.caller.shop.start(originalStart), completed);
  const overview = await workerB.call<ShopOverview>({ operation: "overview" });
  assert.equal(overview.activeRoundId, next.round.id);
  assert.equal(overview.rounds.length, 2);
  assert.deepEqual(overview.rounds.find(round => round.id === completed.round.id)?.summary, completed.summary);
  assert.deepEqual(overview.rounds.find(round => round.id === next.round.id)?.summary, next.summary);
  pass("new offers preserve historical price/cost snapshots; old request replay and owned round history remain stable");

  currentCheck = "teacher-owned round and stock limit";
  const teacherStarts = await Promise.allSettled([
    teacher.caller.shop.start({ requestId: randomUUID(), variant: "blue", unitPriceCents: 500 }),
    teacher.caller.shop.start({ requestId: randomUUID(), variant: "blue", unitPriceCents: 500 }),
  ]);
  const teacherWinners = teacherStarts.filter(result => result.status === "fulfilled") as PromiseFulfilledResult<ShopRoundView>[];
  const teacherLosers = teacherStarts.filter(result => result.status === "rejected") as PromiseRejectedResult[];
  assert.equal(teacherWinners.length, 1); assert.equal(teacherLosers.length, 1);
  assert.equal(teacherLosers[0].reason.code, "CONFLICT");
  let teacherRound = teacherWinners[0].value;
  while (teacherRound.round.status !== "completed") {
    teacherRound = await teacher.caller.shop.admitVisitor(actionFor(teacherRound));
  }
  await assertStored(teacherRound);
  assert.equal(teacherRound.summary.buyers, 7);
  assert.equal(teacherRound.summary.unitsSold, 10);
  assert.equal(teacherRound.summary.remainingStock, 0);
  assert.equal(teacherRound.visits[9].outcome, "stock");
  assert.equal(teacherRound.summary.revenueCents, 5000);
  assert.equal(teacherRound.summary.variableCostCents, 4000);
  assert.equal(teacherRound.summary.contributionCents, 1000);
  await denied(learner.caller.shop.getRound({ roundId: teacherRound.round.id }), "NOT_FOUND");
  assert.equal((await teacher.caller.shop.getOverview()).rounds.length, 1);
  pass("distinct concurrent starts create one teacher-owned round; stock limits prevent overselling");

  currentCheck = "database relationship and one-sale-per-visit constraints";
  const sale = completed.saleLines[0];
  await assert.rejects(control.execute(
    "INSERT INTO shopSaleLines (id, visitId, offerId, quantity, unitPriceCents, unitCostCents) VALUES (?, ?, ?, 1, 1000, 400)",
    [randomUUID(), randomUUID(), completed.offer.id]),
    error => (error as { code?: string }).code === "ER_NO_REFERENCED_ROW_2");
  await assert.rejects(control.execute(
    "INSERT INTO shopSaleLines (id, visitId, offerId, quantity, unitPriceCents, unitCostCents) VALUES (?, ?, ?, 1, 1000, 400)",
    [randomUUID(), sale.visitId, sale.offerId]),
    error => (error as { code?: string }).code === "ER_DUP_ENTRY");
  await assert.rejects(control.execute(
    "INSERT INTO shopVisits (id, roundId, offerId, actionId, visitorNumber, budgetCents, preferredVariant, requestedQuantity, outcome, reason) VALUES (?, ?, ?, ?, 2, 1000, 'any', 1, 'budget', 'Rejected verification relationship')",
    [randomUUID(), next.round.id, completed.offer.id, randomUUID()]),
    error => (error as { code?: string }).code === "ER_NO_REFERENCED_ROW_2");
  const nonBuyer = completed.visits.find(visit => visit.outcome !== "bought")!;
  await assert.rejects(control.execute(
    "INSERT INTO shopSaleLines (id, visitId, offerId, quantity, unitPriceCents, unitCostCents) VALUES (?, ?, ?, 1, 1000, 400)",
    [randomUUID(), nonBuyer.id, next.offer.id]),
    error => (error as { code?: string }).code === "ER_NO_REFERENCED_ROW_2");
  assert.deepEqual(plain(await rawRound(completed.round.id)), originalRows);
  await assertStored(next);
  pass("foreign keys and unique keys reject orphaned, duplicate and cross-round visit/sale relationships");
  report.scenarios = [
    { variant: completed.offer.variant, unitPriceCents: completed.offer.unitPriceCents, summary: completed.summary },
    { variant: teacherRound.offer.variant, unitPriceCents: teacherRound.offer.unitPriceCents, summary: teacherRound.summary },
  ];
  report.passed = true;
} catch (error) {
  report.passed = false;
  const failure = describeFailure(error);
  report.checks.push({ name: currentCheck, passed: false, details: failure });
  process.stderr.write("FAIL " + currentCheck + ": " + failure.code + ": " + failure.message + "\n");
  process.exitCode = 1;
} finally {
  if (locked && lock) await lock.rollback().catch(() => undefined);
  await Promise.allSettled(workers.map(worker => worker.close()));
  if (lock) await lock.end();
  if (control) {
    try {
      if (fixtureEmails.length) {
        const marks = fixtureEmails.map(() => "?").join(",");
        const [fixtures] = await control.execute<RowDataPacket[]>(
          "SELECT id FROM users WHERE email IN (" + marks + ")", fixtureEmails);
        const ids = fixtures.map(row => Number(row.id));
        if (ids.length) {
          const idMarks = ids.map(() => "?").join(",");
          const [fixtureRounds] = await control.execute<RowDataPacket[]>(
            "SELECT id FROM shopRounds WHERE ownerId IN (" + idMarks + ")", ids);
          const roundIds = fixtureRounds.map(row => String(row.id));
          const roundMarks = roundIds.map(() => "?").join(",");
          const [fixtureVisits] = roundIds.length ? await control.execute<RowDataPacket[]>(
            "SELECT id FROM shopVisits WHERE roundId IN (" + roundMarks + ")", roundIds) : [[]];
          const visitIds = fixtureVisits.map(row => String(row.id));
          await control.beginTransaction();
          // The new schema cascades only these fixture owners' shop rows.
          await control.execute(
            "DELETE FROM users WHERE id IN (" + idMarks + ") AND email IN (" + marks + ")", [...ids, ...fixtureEmails]);
          const [remaining] = await control.execute<RowDataPacket[]>(
            "SELECT COUNT(*) AS n FROM shopRounds WHERE ownerId IN (" + idMarks + ")", ids);
          assert.equal(Number(remaining[0].n), 0, "Fixture owner deletion left shop rounds behind.");
          if (roundIds.length) {
            for (const table of ["shopOffers", "shopVisits"]) {
              const [children]: [RowDataPacket[], unknown] = await control.execute<RowDataPacket[]>(
                "SELECT COUNT(*) AS n FROM " + table + " WHERE roundId IN (" + roundMarks + ")", roundIds);
              assert.equal(Number(children[0].n), 0, "Fixture cleanup left " + table + " rows behind.");
            }
          }
          if (visitIds.length) {
            const visitMarks = visitIds.map(() => "?").join(",");
            const [sales] = await control.execute<RowDataPacket[]>(
              "SELECT COUNT(*) AS n FROM shopSaleLines WHERE visitId IN (" + visitMarks + ")", visitIds);
            assert.equal(Number(sales[0].n), 0, "Fixture cleanup left sale rows behind.");
          }
          await control.commit();
        }
        report.cleanup = { deletedFixtureUsers: ids.length, scope: "Only this run's exact random fixture emails and corresponding owner IDs." };
      }
    } catch (error) {
      await control.rollback().catch(() => undefined);
      report.cleanup = { error: describeFailure(error) };
      report.passed = false; process.exitCode = 1;
    }
    await control.end();
  }
  if (applicationPool) await applicationPool.promise().end();
  report.finishedAt = new Date().toISOString();
  await mkdir(path.dirname(reportPath), { recursive: true });
  await writeFile(reportPath, JSON.stringify(report, null, 2) + "\n");
  process.stdout.write("Report: " + reportPath + "\n");
}
