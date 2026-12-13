import { randomUUID } from "node:crypto";
import { and, asc, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { shopOffers, shopRounds, shopSaleLines, shopVisits, users } from "../../drizzle/schema.js";
import { getDb } from "../db.js";
import {
  SHOP_MODEL_RULES, SHOP_MODEL_VERSION, SHOP_STARTING_STOCK, SHOP_UNIT_COST_CENTS, SHOP_VISITOR_COUNT,
  type ShopAdmitInput, type ShopOverview, type ShopRoundView, type ShopStartInput,
} from "../../shared/shop.js";
import { modelShopVisit, summarizeShopRecords, validateShopOffer } from "./model.js";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Reader = Pick<Database, "select">;
// The first ownership SELECT establishes the snapshot for every following row
// read, regardless of the deployment's default isolation level.
const READ_TRANSACTION = { isolationLevel: "repeatable read", accessMode: "read only" } as const;
const WRITE_TRANSACTION = { isolationLevel: "repeatable read" } as const;

async function database() {
  const connection = await getDb();
  if (!connection) throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "Shop saving is unavailable. Please retry before opening a round." });
  return connection;
}

function assertCurrentModel(version: number) {
  if (version !== SHOP_MODEL_VERSION) throw new TRPCError({ code: "CONFLICT", message: "This round uses a different lesson model. Please reload the application." });
}

/** Read a coherent snapshot. Call inside a transaction, and establish ownership first. */
async function readView(reader: Reader, ownerId: number, roundId: string): Promise<ShopRoundView> {
  const [round] = await reader.select().from(shopRounds).where(and(eq(shopRounds.id, roundId), eq(shopRounds.ownerId, ownerId))).limit(1);
  if (!round) throw new TRPCError({ code: "NOT_FOUND", message: "Shop round not found." });
  assertCurrentModel(round.modelVersion);
  const [offer] = await reader.select().from(shopOffers).where(eq(shopOffers.roundId, round.id)).limit(1);
  if (!offer) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The saved offer is unavailable." });
  const visits = await reader.select().from(shopVisits).where(eq(shopVisits.roundId, round.id)).orderBy(asc(shopVisits.visitorNumber));
  const lines = await reader.select({
    id: shopSaleLines.id, visitId: shopSaleLines.visitId, offerId: shopSaleLines.offerId,
    quantity: shopSaleLines.quantity, unitPriceCents: shopSaleLines.unitPriceCents,
    unitCostCents: shopSaleLines.unitCostCents, createdAt: shopSaleLines.createdAt,
  }).from(shopSaleLines).innerJoin(shopVisits, eq(shopVisits.id, shopSaleLines.visitId))
    .where(eq(shopVisits.roundId, round.id)).orderBy(asc(shopVisits.visitorNumber));
  const summary = summarizeShopRecords(offer.startingStock, visits, lines);
  if (round.revision !== visits.length || (round.status === "completed") !== (visits.length === SHOP_VISITOR_COUNT) ||
    (round.status === "completed") !== (round.completedAt !== null)) {
    throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The saved round and visit records do not agree." });
  }
  return {
    round: { id: round.id, modelVersion: round.modelVersion, status: round.status, revision: round.revision,
      totalVisitors: SHOP_VISITOR_COUNT, createdAt: round.createdAt.toISOString(), completedAt: round.completedAt?.toISOString() ?? null },
    offer: { id: offer.id, roundId: offer.roundId, variant: offer.variant, unitPriceCents: offer.unitPriceCents,
      unitCostCents: offer.unitCostCents, startingStock: offer.startingStock, createdAt: offer.createdAt.toISOString() },
    visits: visits.map(visit => ({ id: visit.id, roundId: visit.roundId, offerId: visit.offerId, visitorNumber: visit.visitorNumber,
      budgetCents: visit.budgetCents, preferredVariant: visit.preferredVariant, requestedQuantity: visit.requestedQuantity,
      outcome: visit.outcome, reason: visit.reason, createdAt: visit.createdAt.toISOString() })),
    saleLines: lines.map(line => ({ ...line, createdAt: line.createdAt.toISOString() })),
    summary, modelRules: [...SHOP_MODEL_RULES],
  };
}

export async function getShopRound(ownerId: number, roundId: string): Promise<ShopRoundView> {
  const connection = await database();
  return connection.transaction(transaction => readView(transaction, ownerId, roundId), READ_TRANSACTION);
}

export async function getShopOverview(ownerId: number): Promise<ShopOverview> {
  const connection = await database();
  return connection.transaction(async transaction => {
    const recent = await transaction.select({ id: shopRounds.id }).from(shopRounds)
      .where(eq(shopRounds.ownerId, ownerId)).orderBy(desc(shopRounds.createdAt), desc(shopRounds.id)).limit(10);
    const [active] = await transaction.select({ id: shopRounds.id }).from(shopRounds)
      .where(and(eq(shopRounds.ownerId, ownerId), eq(shopRounds.status, "in_progress"))).limit(1);
    const ids = recent.map(round => round.id);
    if (active && !ids.includes(active.id)) { ids.unshift(active.id); ids.splice(10); }
    const rounds: ShopOverview["rounds"] = [];
    for (const id of ids) {
      const view = await readView(transaction, ownerId, id);
      rounds.push({ id, status: view.round.status, revision: view.round.revision, variant: view.offer.variant,
        unitPriceCents: view.offer.unitPriceCents, createdAt: view.round.createdAt, completedAt: view.round.completedAt, summary: view.summary });
    }
    return { activeRoundId: active?.id ?? null, rounds };
  }, READ_TRANSACTION);
}

export async function startShopRound(ownerId: number, input: ShopStartInput): Promise<ShopRoundView> {
  validateShopOffer(input.variant, input.unitPriceCents);
  const connection = await database();
  return connection.transaction(async transaction => {
    // Serialize starts per owner. Each accepted request ID is permanently tied
    // to its original round; retries cannot open a new round after completion.
    const [owner] = await transaction.select({ id: users.id }).from(users).where(eq(users.id, ownerId)).limit(1).for("update");
    if (!owner) throw new TRPCError({ code: "UNAUTHORIZED", message: "Sign in again to open your shop." });
    const [replay] = await transaction.select({ id: shopRounds.id }).from(shopRounds)
      .where(and(eq(shopRounds.ownerId, ownerId), eq(shopRounds.startRequestId, input.requestId))).limit(1);
    if (replay) {
      const view = await readView(transaction, ownerId, replay.id);
      if (view.offer.variant !== input.variant || view.offer.unitPriceCents !== input.unitPriceCents) {
        throw new TRPCError({ code: "CONFLICT", message: "That start request already belongs to a different offer. Resume its saved round." });
      }
      return view;
    }
    const [active] = await transaction.select({ id: shopRounds.id }).from(shopRounds)
      .where(and(eq(shopRounds.ownerId, ownerId), eq(shopRounds.status, "in_progress"))).limit(1);
    if (active) throw new TRPCError({ code: "CONFLICT", message: "Resume your current round before opening another." });
    const id = randomUUID();
    await transaction.insert(shopRounds).values({ id, ownerId, activeKey: `shop:${ownerId}`, startRequestId: input.requestId,
      modelVersion: SHOP_MODEL_VERSION, status: "in_progress", revision: 0 });
    await transaction.insert(shopOffers).values({ id: randomUUID(), roundId: id, variant: input.variant,
      unitPriceCents: input.unitPriceCents, unitCostCents: SHOP_UNIT_COST_CENTS, startingStock: SHOP_STARTING_STOCK });
    return readView(transaction, ownerId, id);
  }, WRITE_TRANSACTION);
}

export async function admitShopVisitor(ownerId: number, input: ShopAdmitInput): Promise<ShopRoundView> {
  const connection = await database();
  return connection.transaction(async transaction => {
    const [round] = await transaction.select().from(shopRounds)
      .where(and(eq(shopRounds.id, input.roundId), eq(shopRounds.ownerId, ownerId))).limit(1).for("update");
    if (!round) throw new TRPCError({ code: "NOT_FOUND", message: "Shop round not found." });
    assertCurrentModel(round.modelVersion);
    const [replay] = await transaction.select({ id: shopVisits.id }).from(shopVisits)
      .where(and(eq(shopVisits.roundId, round.id), eq(shopVisits.actionId, input.actionId))).limit(1);
    if (replay) return readView(transaction, ownerId, round.id);
    if (round.status === "completed") throw new TRPCError({ code: "BAD_REQUEST", message: "All ten visitors have been recorded. Open a new round to try another offer." });
    if (round.revision !== input.expectedRevision) throw new TRPCError({ code: "CONFLICT", message: "This round changed in another request. Reload the saved records before continuing." });
    const current = await readView(transaction, ownerId, round.id);
    const visitorNumber = current.visits.length + 1;
    const visit = modelShopVisit(current.offer, current.summary.remainingStock, visitorNumber);
    const visitId = randomUUID();
    await transaction.insert(shopVisits).values({ id: visitId, roundId: round.id, offerId: current.offer.id,
      actionId: input.actionId, visitorNumber, ...visit });
    if (visit.outcome === "bought") {
      await transaction.insert(shopSaleLines).values({ id: randomUUID(), visitId, offerId: current.offer.id,
        quantity: visit.requestedQuantity, unitPriceCents: current.offer.unitPriceCents, unitCostCents: current.offer.unitCostCents });
    }
    const complete = visitorNumber === SHOP_VISITOR_COUNT;
    await transaction.update(shopRounds).set({ revision: visitorNumber, status: complete ? "completed" : "in_progress",
      completedAt: complete ? new Date() : null, activeKey: complete ? null : `shop:${ownerId}` }).where(eq(shopRounds.id, round.id));
    return readView(transaction, ownerId, round.id);
  }, WRITE_TRANSACTION);
}
