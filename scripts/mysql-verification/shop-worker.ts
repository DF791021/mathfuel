import assert from "node:assert/strict";
import { createInterface } from "node:readline";
import type { Request, Response } from "express";
import type { Pool, RowDataPacket } from "mysql2";
import type { ShopAdmitInput, ShopStartInput } from "../../shared/shop";
import { describeFailure, requireDisposableMySql } from "./guard";

const PREFIX = "SHOP_VERIFY:";
const emit = (value: unknown) => process.stdout.write(PREFIX + JSON.stringify(value) + "\n");
const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
let pool: Pool | undefined;

type Command = {
  id: number;
  operation: "start" | "get" | "admit" | "overview" | "close";
  start?: ShopStartInput;
  roundId?: string;
  action?: ShopAdmitInput;
};

try {
  const target = requireDisposableMySql();
  assert(target.databaseName.startsWith("mathfuel_test_"), "Shop verification workers require a mathfuel_test_* database.");
  const iterator = lines[Symbol.asyncIterator]();
  const first = await iterator.next();
  assert(!first.done, "Worker initialization is missing.");
  const init = JSON.parse(first.value) as { cookie: string; expectedUserId: number };
  assert(init.cookie && Number.isSafeInteger(init.expectedUserId));
  const [{ appRouter }, { createContext }, { getDb }] = await Promise.all([
    import("../../server/routers"), import("../../server/_core/context"), import("../../server/db"),
  ]);
  const req = { protocol: "https", headers: { cookie: init.cookie } } as Request;
  const res = { cookie() {}, clearCookie() {}, setHeader() {} } as unknown as Response;
  const context = await createContext({ req, res, info: {} as never });
  assert.equal(context.user?.id, init.expectedUserId, "Fresh-process authentication selected the wrong user.");
  const caller = appRouter.createCaller(context);
  const database = await getDb();
  assert(database);
  pool = (database as unknown as { $client: Pool }).$client;
  const [sessions] = await pool.promise().query<RowDataPacket[]>(
    "SELECT CONNECTION_ID() AS connectionId, @@session.time_zone AS sessionTimeZone");
  assert.equal(sessions[0].sessionTimeZone, "+00:00");
  emit({ event: "ready", connectionId: Number(sessions[0].connectionId) });
  for (;;) {
    const next = await iterator.next();
    if (next.done) break;
    const command = JSON.parse(next.value) as Command;
    if (command.operation === "close") {
      emit({ event: "result", id: command.id, ok: true, value: null });
      break;
    }
    try {
      let value: unknown;
      switch (command.operation) {
        case "start": value = await caller.shop.start(command.start!); break;
        case "get": value = await caller.shop.getRound({ roundId: command.roundId! }); break;
        case "admit": value = await caller.shop.admitVisitor(command.action!); break;
        case "overview": value = await caller.shop.getOverview(); break;
        default: throw new Error("Unknown shop verification operation.");
      }
      emit({ event: "result", id: command.id, ok: true, value });
    } catch (error) {
      emit({ event: "result", id: command.id, ok: false, error: describeFailure(error) });
    }
  }
} catch (error) {
  emit({ event: "fatal", error: describeFailure(error) });
  process.exitCode = 1;
} finally {
  if (pool) await pool.promise().end();
  lines.close();
  process.stdin.pause();
}
