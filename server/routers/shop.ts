import { z } from "zod";
import { protectedProcedure, router } from "../_core/trpc.js";
import { admitShopVisitor, getShopOverview, getShopRound, startShopRound } from "../shop/store.js";

const ownedShopProcedure = protectedProcedure.use(({ ctx, next }) => {
  ctx.res.setHeader("Cache-Control", "private, no-store");
  return next({ ctx });
});

/** Fictional classroom records owned by the current signed-in account. */
export const shopRouter = router({
  getOverview: ownedShopProcedure.input(z.void()).query(({ ctx }) => getShopOverview(ctx.user.id)),
  start: ownedShopProcedure.input(z.object({
    requestId: z.string().uuid(), variant: z.enum(["blue", "red"]),
    unitPriceCents: z.number().int().min(500).max(2000).multipleOf(100),
  }).strict()).mutation(({ ctx, input }) => startShopRound(ctx.user.id, input)),
  getRound: ownedShopProcedure.input(z.object({ roundId: z.string().uuid() }).strict())
    .query(({ ctx, input }) => getShopRound(ctx.user.id, input.roundId)),
  admitVisitor: ownedShopProcedure.input(z.object({
    roundId: z.string().uuid(), expectedRevision: z.number().int().min(0).max(10), actionId: z.string().uuid(),
  }).strict()).mutation(({ ctx, input }) => admitShopVisitor(ctx.user.id, input)),
});
