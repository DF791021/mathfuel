import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TrpcContext } from "./_core/context";
import type { ShopStartInput } from "../shared/shop";

const store = vi.hoisted(() => ({ start: vi.fn(), get: vi.fn(), overview: vi.fn(), admit: vi.fn() }));
vi.mock("./shop/store", () => ({ startShopRound: store.start, getShopRound: store.get,
  getShopOverview: store.overview, admitShopVisitor: store.admit }));
import { shopRouter } from "./routers/shop";

function context(id: number, userType = "student"): TrpcContext {
  return { req: {}, res: { setHeader: vi.fn() }, user: { id, userType, role: "user" } } as unknown as TrpcContext;
}
const start = (): ShopStartInput => ({ requestId: randomUUID(), variant: "blue", unitPriceCents: 1000 });

describe("shop API ownership boundary and input validation", () => {
  beforeEach(() => { vi.clearAllMocks(); store.overview.mockResolvedValue({ activeRoundId: null, rounds: [] }); });

  it.each(["student", "parent", "teacher", "admin"])("lets a signed-in %s use only their own lab identity", async userType => {
    const ctx = context(63, userType);
    const caller = shopRouter.createCaller(ctx);
    const input = start();
    await caller.start(input);
    await caller.getOverview();
    const roundId = randomUUID();
    await caller.getRound({ roundId });
    const action = { roundId, expectedRevision: 0, actionId: randomUUID() };
    await caller.admitVisitor(action);
    expect(store.start).toHaveBeenCalledWith(63, input);
    expect(store.overview).toHaveBeenCalledWith(63);
    expect(store.get).toHaveBeenCalledWith(63, roundId);
    expect(store.admit).toHaveBeenCalledWith(63, action);
    expect(ctx.res.setHeader).toHaveBeenCalledWith("Cache-Control", "private, no-store");
  });

  it("rejects every anonymous endpoint before persistence", async () => {
    const guest = shopRouter.createCaller({ req: {}, res: {}, user: null } as TrpcContext);
    const roundId = randomUUID();
    for (const call of [() => guest.getOverview(), () => guest.start(start()),
      () => guest.getRound({ roundId }), () => guest.admitVisitor({ roundId, expectedRevision: 0, actionId: randomUUID() })]) {
      await expect(call()).rejects.toMatchObject({ code: "UNAUTHORIZED" });
    }
    expect(Object.values(store).every(mock => mock.mock.calls.length === 0)).toBe(true);
  });

  it.each([499, 2001, 550, 1000.5, "1000", null])("rejects invalid price %s before creating records", async price => {
    const caller = shopRouter.createCaller(context(63));
    await expect(caller.start({ ...start(), unitPriceCents: price } as ShopStartInput)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(store.start).not.toHaveBeenCalled();
  });

  it("rejects supplied owners, scores, arbitrary SQL and changed inventory assumptions", async () => {
    const caller = shopRouter.createCaller(context(63));
    for (const extra of [{ ownerId: 99 }, { startingStock: 100 }, { unitCostCents: 0 }, { sql: "SELECT * FROM users" }, { buyers: 10 }]) {
      await expect(caller.start({ ...start(), ...extra } as ShopStartInput)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    await expect(caller.getRound({ roundId: randomUUID(), ownerId: 99 } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.getOverview({ sql: "SELECT * FROM users" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.admitVisitor({ roundId: randomUUID(), expectedRevision: 0, actionId: randomUUID(), outcome: "bought" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(store.start).not.toHaveBeenCalled(); expect(store.get).not.toHaveBeenCalled(); expect(store.admit).not.toHaveBeenCalled();
  });

  it("requires stable UUID requests, supported variants and valid revision values", async () => {
    const caller = shopRouter.createCaller(context(63));
    await expect(caller.start({ ...start(), requestId: "again" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.start({ ...start(), variant: "green" } as never)).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.getRound({ roundId: "1" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    for (const expectedRevision of [-1, 0.5, 11]) {
      await expect(caller.admitVisitor({ roundId: randomUUID(), expectedRevision, actionId: randomUUID() })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
    expect(Object.values(store).every(mock => mock.mock.calls.length === 0)).toBe(true);
  });
});
