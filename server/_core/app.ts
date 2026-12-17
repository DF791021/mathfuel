import { accountsAllowed } from "./accountPrivacy.js";
import { registerRoverLab } from "../roverLab.js";
import { registerGoogleParent } from "./googleParent.js";
import express from "express";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { appRouter } from "../routers.js";
import { createContext } from "./context.js";
import { registerOAuthRoutes } from "./oauth.js";
import { handleStripeWebhook } from "./stripeWebhook.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use("/api", (_req, res, next) => {
    res.set("Cache-Control", "private, no-store");
    next();
  });
  registerRoverLab(app);
  // Stripe verifies the exact raw bytes signed by the sender.
  app.post("/api/stripe/webhook", express.raw({ type: "application/json" }), handleStripeWebhook);
  app.use(express.json({ limit: "128kb" }));
  app.use(express.urlencoded({ limit: "128kb", extended: true }));

  app.use(["/api/google", "/api/oauth"], (_req, res, next) => {
    if (!accountsAllowed() || process.env.VERCEL_ENV === "preview") { res.status(403).json({ error: "Account access is not enabled." }); return; }
    next();
  });
  registerGoogleParent(app);
  registerOAuthRoutes(app);
  app.use("/api/trpc", createExpressMiddleware({ router: appRouter, createContext }));
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API route not found" });
  });

  return app;
}

