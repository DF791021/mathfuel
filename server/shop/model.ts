import { TRPCError } from "@trpc/server";
import {
  SHOP_VISITOR_COUNT, type ShopOfferRow, type ShopOutcome, type ShopPreference,
  type ShopSaleLineRow, type ShopSummary, type ShopVariant, type ShopVisitRow,
} from "../../shared/shop.js";

type VisitorCard = { budgetCents: number; preferredVariant: ShopPreference; requestedQuantity: number };
/** Version 1's authored assumptions. Never replace these under the same version. */
export const SHOP_VISITOR_CARDS_V1: readonly Readonly<VisitorCard>[] = [
  { budgetCents: 1800, preferredVariant: "any", requestedQuantity: 1 },
  { budgetCents: 2400, preferredVariant: "blue", requestedQuantity: 2 },
  { budgetCents: 1500, preferredVariant: "red", requestedQuantity: 1 },
  { budgetCents: 900, preferredVariant: "blue", requestedQuantity: 1 },
  { budgetCents: 3500, preferredVariant: "any", requestedQuantity: 2 },
  { budgetCents: 3000, preferredVariant: "red", requestedQuantity: 2 },
  { budgetCents: 2000, preferredVariant: "blue", requestedQuantity: 1 },
  { budgetCents: 600, preferredVariant: "any", requestedQuantity: 1 },
  { budgetCents: 5000, preferredVariant: "blue", requestedQuantity: 2 },
  { budgetCents: 1200, preferredVariant: "any", requestedQuantity: 1 },
];

export function validateShopOffer(variant: ShopVariant, price: number) {
  if (!["blue", "red"].includes(variant) || !Number.isSafeInteger(price) || price < 500 || price > 2000 || price % 100 !== 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Choose a blue or red shirt and a whole-dollar price from $5 to $20." });
  }
}

export function modelShopVisit(offer: Pick<ShopOfferRow, "variant" | "unitPriceCents">, remainingStock: number, visitorNumber: number): VisitorCard & { outcome: ShopOutcome; reason: string } {
  validateShopOffer(offer.variant, offer.unitPriceCents);
  if (!Number.isInteger(visitorNumber) || visitorNumber < 1 || visitorNumber > SHOP_VISITOR_COUNT || !Number.isInteger(remainingStock) || remainingStock < 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The next fictional visitor is unavailable." });
  }
  const card = SHOP_VISITOR_CARDS_V1[visitorNumber - 1];
  const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`;
  if (card.preferredVariant !== "any" && card.preferredVariant !== offer.variant) {
    return { ...card, outcome: "preference", reason: `The card requests ${card.preferredVariant}; this offer is ${offer.variant}.` };
  }
  if (card.budgetCents < offer.unitPriceCents * card.requestedQuantity) {
    return { ...card, outcome: "budget", reason: `The requested ${card.requestedQuantity} shirt(s) cost ${dollars(offer.unitPriceCents * card.requestedQuantity)}; the card's budget is ${dollars(card.budgetCents)}.` };
  }
  if (remainingStock < card.requestedQuantity) {
    return { ...card, outcome: "stock", reason: `This card requests ${card.requestedQuantity} shirt(s), but ${remainingStock} remain.` };
  }
  return { ...card, outcome: "bought", reason: `The card accepts this color, its budget covers ${card.requestedQuantity} shirt(s), and enough stock remains.` };
}

/** Calculate from saved facts; do not infer purchases from visitors or use a current catalog price. */
export function summarizeShopRecords(
  startingStock: number,
  visits: Pick<ShopVisitRow, "id" | "visitorNumber" | "outcome" | "requestedQuantity">[],
  saleLines: Pick<ShopSaleLineRow, "visitId" | "quantity" | "unitPriceCents" | "unitCostCents">[],
): ShopSummary {
  const invalid = () => { throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The saved shop records could not be reconciled." }); };
  if (!Number.isSafeInteger(startingStock) || startingStock < 0 || visits.length > SHOP_VISITOR_COUNT) invalid();
  const byVisit = new Map(visits.map(visit => [visit.id, visit]));
  if (byVisit.size !== visits.length) invalid();
  const numbers = [...visits.map(visit => visit.visitorNumber)].sort((a, b) => a - b);
  if (numbers.some((number, index) => number !== index + 1)) invalid();
  const buyers = new Set<string>();
  let unitsSold = 0, revenueCents = 0, variableCostCents = 0;
  for (const sale of saleLines) {
    const visit = byVisit.get(sale.visitId);
    if (!visit || visit.outcome !== "bought" || buyers.has(sale.visitId) || sale.quantity !== visit.requestedQuantity ||
      !Number.isSafeInteger(sale.quantity) || sale.quantity < 1 || sale.quantity > 2 ||
      !Number.isSafeInteger(sale.unitPriceCents) || sale.unitPriceCents < 0 ||
      !Number.isSafeInteger(sale.unitCostCents) || sale.unitCostCents < 0) invalid();
    buyers.add(sale.visitId);
    unitsSold += sale.quantity;
    revenueCents += sale.quantity * sale.unitPriceCents;
    variableCostCents += sale.quantity * sale.unitCostCents;
  }
  if (visits.some(visit => (visit.outcome === "bought") !== buyers.has(visit.id)) || unitsSold > startingStock ||
    !Number.isSafeInteger(revenueCents) || !Number.isSafeInteger(variableCostCents)) invalid();
  return {
    visitors: visits.length, buyers: buyers.size, nonBuyers: visits.length - buyers.size, unitsSold,
    revenueCents, variableCostCents, contributionCents: revenueCents - variableCostCents,
    remainingStock: startingStock - unitsSold,
    conversionPercent: visits.length === 0 ? null : Math.round(buyers.size / visits.length * 10000) / 100,
  };
}
