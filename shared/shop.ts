/** The shop is a versioned fictional classroom model, not a demand forecast. */
export type ShopVariant = "blue" | "red";
export type ShopPreference = ShopVariant | "any";
export type ShopOutcome = "bought" | "preference" | "budget" | "stock";
export type ShopStatus = "in_progress" | "completed";

export const SHOP_MODEL_VERSION = 1;
export const SHOP_VISITOR_COUNT = 10;
export const SHOP_STARTING_STOCK = 10;
export const SHOP_UNIT_COST_CENTS = 400;
export const SHOP_VARIANTS: Array<{ id: ShopVariant; name: string }> = [
  { id: "blue", name: "Blue T-shirt" },
  { id: "red", name: "Red T-shirt" },
];
export const SHOP_MODEL_RULES = [
  "Each round uses the same ten invented visitor cards. Their budgets, colour preferences, and requested quantities are assumptions supplied by the lesson.",
  "A visitor buys the full requested quantity only when the colour matches (or either colour is acceptable), the total price fits the card's budget, and enough stock remains.",
  "The model checks colour first, then budget, then stock. It records the first unmet condition; it does not infer a real person's motives.",
  "Some visitors request two shirts. Buyers count people in this round; units sold count shirts.",
  "Each shirt sold has an assumed variable cost of $4. Contribution is revenue minus these variable costs, before fixed costs and other expenses.",
  "Changing an assumption changes this model's result. These fictional rounds do not predict real demand or establish a best real-world price.",
];

export type ShopStartInput = { requestId: string; variant: ShopVariant; unitPriceCents: number };
export type ShopAdmitInput = { roundId: string; expectedRevision: number; actionId: string };

export type ShopRoundRow = {
  id: string;
  modelVersion: number;
  status: ShopStatus;
  revision: number;
  totalVisitors: number;
  createdAt: string;
  completedAt: string | null;
};
export type ShopOfferRow = {
  id: string;
  roundId: string;
  variant: ShopVariant;
  unitPriceCents: number;
  unitCostCents: number;
  startingStock: number;
  createdAt: string;
};
export type ShopVisitRow = {
  id: string;
  roundId: string;
  offerId: string;
  visitorNumber: number;
  budgetCents: number;
  preferredVariant: ShopPreference;
  requestedQuantity: number;
  outcome: ShopOutcome;
  reason: string;
  createdAt: string;
};
export type ShopSaleLineRow = {
  id: string;
  visitId: string;
  offerId: string;
  quantity: number;
  unitPriceCents: number;
  unitCostCents: number;
  createdAt: string;
};
export type ShopSummary = {
  visitors: number;
  buyers: number;
  nonBuyers: number;
  unitsSold: number;
  revenueCents: number;
  variableCostCents: number;
  contributionCents: number;
  remainingStock: number;
  conversionPercent: number | null;
};
export type ShopRoundView = {
  round: ShopRoundRow;
  offer: ShopOfferRow;
  visits: ShopVisitRow[];
  saleLines: ShopSaleLineRow[];
  summary: ShopSummary;
  modelRules: string[];
};
export type ShopRoundListItem = {
  id: string;
  status: ShopStatus;
  revision: number;
  variant: ShopVariant;
  unitPriceCents: number;
  createdAt: string;
  completedAt: string | null;
  summary: ShopSummary;
};
export type ShopOverview = { activeRoundId: string | null; rounds: ShopRoundListItem[] };
