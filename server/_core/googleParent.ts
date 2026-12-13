import type { Express, Request, Response } from "express";
import { createHash, randomBytes } from "node:crypto";
import { parse } from "cookie";
import bcrypt from "bcryptjs";
import {
  createRemoteJWKSet,
  jwtVerify,
  SignJWT,
  type JWTVerifyGetKey,
} from "jose";
import { eq } from "drizzle-orm";
import { googleParentIdentities, type User } from "../../drizzle/schema.js";
import { COOKIE_NAME } from "../../shared/const.js";
import { getDb, getUserById, getUserByOpenId } from "../db.js";
import { sdk } from "./sdk.js";
import { ENV } from "./env.js";

const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs")
);
const challengeCookie = "__Host-mfGoogle";
const cookie = {
  path: "/",
  secure: true,
  httpOnly: true,
  sameSite: "lax" as const,
};
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const issuers = ["accounts.google.com", "https://accounts.google.com"];
const ttl = 300;
const audience = "mathfuel-parent-google-challenge";

function client(req: Request) {
  const id = process.env.GOOGLE_CLIENT_ID;
  if (
    process.env.VERCEL_ENV !== "preview" ||
    !id ||
    !/^[0-9]+-[a-z0-9-]+\.apps\.googleusercontent\.com$/i.test(id) ||
    !ENV.appId ||
    ENV.cookieSecret.length < 32 ||
    !ENV.databaseUrl ||
    process.env.PUBLIC_APP_URL !== "https://" + req.get("host")
  )
    return null;
  return id;
}

export async function googleSubject(
  token: string,
  clientId: string,
  nonce: string,
  resolver: JWTVerifyGetKey = keys
) {
  const { payload } = await jwtVerify(token, resolver, {
    algorithms: ["RS256"],
    issuer: issuers,
    audience: clientId,
    requiredClaims: ["sub", "iat", "exp", "nonce"],
    maxTokenAge: "5m",
    clockTolerance: 10,
  });
  if (
    payload.nonce !== nonce ||
    payload.aud !== clientId ||
    (payload.azp !== undefined && payload.azp !== clientId) ||
    payload.email_verified !== true ||
    typeof payload.email !== "string" ||
    !payload.email.trim() ||
    typeof payload.sub !== "string" ||
    !payload.sub.trim() ||
    payload.sub.length > 255
  )
    throw Error("Invalid Google identity");
  return {
    subjectHash: hash(payload.sub),
    email: payload.email.trim().toLowerCase(),
  };
}

function eligible(user: User | undefined): user is User {
  return (
    !!user &&
    user.userType === "parent" &&
    user.role === "user" &&
    !!user.passwordHash
  );
}

async function current(req: Request) {
  const session = parse(req.headers.cookie || "")[COOKIE_NAME];
  if (!session) return;
  const identity = await sdk.verifySession(session);
  if (!identity || identity.appId !== ENV.appId) return;
  return getUserByOpenId(identity.openId);
}

async function database() {
  const db = await getDb();
  if (!db) throw Error("No database");
  return db;
}

async function linked(userId: number) {
  const db = await database();
  const [row] = await db
    .select({ id: googleParentIdentities.userId })
    .from(googleParentIdentities)
    .where(eq(googleParentIdentities.userId, userId))
    .limit(1);
  return !!row;
}

const reject = (res: Response) =>
  res
    .status(403)
    .json({
      error:
        "Google sign-in could not be completed. Use your MathFuel password.",
    });

export function registerGoogleParent(
  app: Express,
  resolver: JWTVerifyGetKey = keys
) {
  app.get("/api/google/status", async (req, res) => {
    try {
      if (!client(req)) return res.json({ enabled: false });
      const user = await current(req);
      if (user && !eligible(user)) return res.json({ enabled: false });
      // Suppress the entry point until the preview migration is available.
      const hasLink = await linked(user?.id ?? -1);
      return res.json({
        enabled: true,
        signedIn: !!user,
        linked: !!user && hasLink,
      });
    } catch {
      return res.json({ enabled: false });
    }
  });

  app.post("/api/google/start", async (req, res) => {
    try {
      const id = client(req);
      if (
        !id ||
        req.get("origin") !== process.env.PUBLIC_APP_URL ||
        !req.is("application/json")
      )
        return reject(res);
      const user = await current(req);
      const { intent, password } = req.body;
      if (intent === "link") {
        if (
          !eligible(user) ||
          typeof password !== "string" ||
          password.length > 128 ||
          !(await bcrypt.compare(password, user.passwordHash!)) ||
          (await linked(user.id))
        )
          return reject(res);
      } else if (intent !== "login" || user) return reject(res);
      const nonce = randomBytes(32).toString("base64url");
      const session = parse(req.headers.cookie || "")[COOKIE_NAME] || "";
      const challenge = await new SignJWT({
        intent,
        nonce,
        clientId: id,
        userId: user?.id ?? null,
        sessionHash: hash(session),
      })
        .setProtectedHeader({ alg: "HS256", typ: "mf-google-challenge" })
        .setAudience(audience)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(new TextEncoder().encode(ENV.cookieSecret));
      res.cookie(challengeCookie, challenge, { ...cookie, maxAge: ttl * 1000 });
      return res.json({ clientId: id, nonce });
    } catch {
      return reject(res);
    }
  });

  app.post("/api/google/finish", async (req, res) => {
    try {
      const id = client(req);
      if (
        !id ||
        req.get("origin") !== process.env.PUBLIC_APP_URL ||
        !req.is("application/json")
      )
        return reject(res);
      const cookies = parse(req.headers.cookie || "");
      res.clearCookie(challengeCookie, cookie);
      const signed = cookies[challengeCookie];
      const token = req.body.credential;
      if (!signed || typeof token !== "string" || token.length > 8192)
        return reject(res);
      const { payload } = await jwtVerify(
        signed,
        new TextEncoder().encode(ENV.cookieSecret),
        {
          algorithms: ["HS256"],
          typ: "mf-google-challenge",
          audience,
          maxTokenAge: ttl,
          requiredClaims: ["exp", "iat"],
        }
      );
      if (
        payload.sessionHash !== hash(cookies[COOKIE_NAME] || "") ||
        payload.clientId !== id ||
        typeof payload.nonce !== "string"
      )
        return reject(res);
      const identity = await googleSubject(token, id, payload.nonce, resolver);
      const db = await database();
      if (payload.intent === "link") {
        const parent = await current(req);
        if (
          !eligible(parent) ||
          parent.id !== payload.userId ||
          parent.email?.trim().toLowerCase() !== identity.email
        )
          return reject(res);
        // Unique keys prevent reassignment in either direction. Never upsert here.
        await db
          .insert(googleParentIdentities)
          .values({ userId: parent.id, subjectHash: identity.subjectHash });
        return res.json({ linked: true });
      }
      if (payload.intent !== "login" || payload.userId !== null)
        return reject(res);
      const [link] = await db
        .select()
        .from(googleParentIdentities)
        .where(eq(googleParentIdentities.subjectHash, identity.subjectHash))
        .limit(1);
      if (!link) return reject(res);
      const parent = await getUserById(link.userId);
      if (!eligible(parent)) return reject(res);
      const maxAge = 8 * 60 * 60 * 1000;
      const session = await sdk.createSessionToken(parent.openId, {
        name: parent.name || "Parent",
        expiresInMs: maxAge,
      });
      res.cookie(COOKIE_NAME, session, { ...cookie, maxAge });
      return res.json({ signedIn: true });
    } catch {
      return reject(res);
    }
  });
}
