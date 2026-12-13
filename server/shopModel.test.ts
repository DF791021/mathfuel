import { describe, expect, it } from "vitest";
import { modelShopVisit, summarizeShopRecords } from "./shop/model";
import { SHOP_STARTING_STOCK, SHOP_UNIT_COST_CENTS, SHOP_VISITOR_COUNT,
  type ShopSaleLineRow, type ShopVariant, type ShopVisitRow } from "../shared/shop";

function simulate(variant: ShopVariant, unitPriceCents: number) {
  const visits: ShopVisitRow[] = [];
  const sales: ShopSaleLineRow[] = [];
  let remaining = SHOP_STARTING_STOCK;
  for (let visitorNumber = 1; visitorNumber <= SHOP_VISITOR_COUNT; visitorNumber++) {
    const card = modelShopVisit({ variant, unitPriceCents }, remaining, visitorNumber);
    const id = `visit-${visitorNumber}`;
    visits.push({ id, roundId: "round", offerId: "offer", visitorNumber, ...card, createdAt: "2026-11-25T12:00:00.000Z" });
    if (card.outcome === "bought") {
      sales.push({ id: `sale-${visitorNumber}`, visitId: id, offerId: "offer", quantity: card.requestedQuantity,
        unitPriceCents, unitCostCents: SHOP_UNIT_COST_CENTS, createdAt: "2026-11-25T12:00:00.000Z" });
      remaining -= card.requestedQuantity;
    }
  }
  return { visits, sales, summary: summarizeShopRecords(SHOP_STARTING_STOCK, visits, sales) };
}

describe("fictional shop model and meaningful record totals", () => {
  it("distinguishes visitors, buyers and units using independently calculated $10-blue controls", () => {
    const result = simulate("blue", 1000);
    expect(result.visits).toHaveLength(10);
    expect(result.sales).toHaveLength(6);
    expect(result.summary).toEqual({ visitors: 10, buyers: 6, nonBuyers: 4, unitsSold: 9,
      revenueCents: 9000, variableCostCents: 3600, contributionCents: 5400,
      remainingStock: 1, conversionPercent: 60 });
    expect(result.visits.filter(visit => visit.outcome !== "bought").map(visit => visit.visitorNumber)).toEqual([3, 4, 6, 8]);
  });

  it.each([
    ["blue", 500, 7, 10, 5000, 4000, 1000],
    ["blue", 1500, 4, 6, 9000, 2400, 6600],
    ["blue", 2000, 2, 3, 6000, 1200, 4800],
    ["red", 1000, 5, 7, 7000, 2800, 4200],
  ] as const)("reconciles the authored %s/$%i scenario without treating sales as people", (variant, price, buyers, units, revenue, cost, contribution) => {
    expect(simulate(variant, price).summary).toMatchObject({ visitors: 10, buyers, unitsSold: units,
      revenueCents: revenue, variableCostCents: cost, contributionCents: contribution });
  });

  it("keeps the final nonbuyer after stock sells out", () => {
    const { visits, sales, summary } = simulate("blue", 500);
    expect(visits[9]).toMatchObject({ visitorNumber: 10, outcome: "stock", requestedQuantity: 1 });
    expect(sales.some(sale => sale.visitId === visits[9].id)).toBe(false);
    expect(summary.remainingStock).toBe(0);
    expect(summary.visitors).toBe(10);
  });

  it("states the first unmet model condition: color, full-order budget, then stock", () => {
    expect(modelShopVisit({ variant: "blue", unitPriceCents: 2000 }, 0, 3).outcome).toBe("preference");
    expect(modelShopVisit({ variant: "blue", unitPriceCents: 1500 }, 0, 2).outcome).toBe("budget");
    expect(modelShopVisit({ variant: "blue", unitPriceCents: 500 }, 0, 10).outcome).toBe("stock");
    // Card 2 can afford one at $15 but asks for two. This model makes no partial sale.
    expect(modelShopVisit({ variant: "blue", unitPriceCents: 1500 }, 10, 2)).toMatchObject({ budgetCents: 2400, requestedQuantity: 2, outcome: "budget" });
  });

  it("uses null for an unobserved purchase rate and zero for a real non-purchase", () => {
    expect(summarizeShopRecords(10, [], []).conversionPercent).toBeNull();
    const visit = { id: "v", visitorNumber: 1, requestedQuantity: 1, outcome: "budget" as const };
    expect(summarizeShopRecords(10, [visit], [])).toMatchObject({ visitors: 1, buyers: 0, nonBuyers: 1, conversionPercent: 0 });
  });

  it("sums saved sale-price and cost snapshots, with integer money", () => {
    const visits = [1, 2].map(number => ({ id: `v${number}`, visitorNumber: number, requestedQuantity: number, outcome: "bought" as const }));
    const sales = [
      { visitId: "v1", quantity: 1, unitPriceCents: 1000, unitCostCents: 400 },
      { visitId: "v2", quantity: 2, unitPriceCents: 1500, unitCostCents: 450 },
    ];
    expect(summarizeShopRecords(10, visits, sales)).toMatchObject({ buyers: 2, unitsSold: 3, revenueCents: 4000,
      variableCostCents: 1300, contributionCents: 2700 });
  });

  it("rejects missing nonbuyer positions, duplicate sale rows, missing purchases and oversold stock", () => {
    const { visits, sales } = simulate("blue", 1000);
    expect(() => summarizeShopRecords(10, visits.filter(v => v.visitorNumber !== 3), sales)).toThrow("could not be reconciled");
    expect(() => summarizeShopRecords(10, visits, [...sales, sales[0]])).toThrow("could not be reconciled");
    expect(() => summarizeShopRecords(10, visits, sales.slice(1))).toThrow("could not be reconciled");
    expect(() => summarizeShopRecords(8, visits, sales)).toThrow("could not be reconciled");
  });

  it.each([499, 2001, 550, 1000.5, Number.NaN])("rejects unsupported price %s", price => {
    expect(() => modelShopVisit({ variant: "blue", unitPriceCents: price }, 10, 1)).toThrow("whole-dollar price");
  });

  it("does not manufacture an eleventh visitor or accept negative stock", () => {
    expect(() => modelShopVisit({ variant: "blue", unitPriceCents: 1000 }, 10, 11)).toThrow("visitor is unavailable");
    expect(() => modelShopVisit({ variant: "blue", unitPriceCents: 1000 }, -1, 1)).toThrow("visitor is unavailable");
  });
});
