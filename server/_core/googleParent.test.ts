import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { createHash } from "node:crypto";
import express from "express";
import bcrypt from "bcryptjs";
import { drizzle } from "drizzle-orm/mysql-proxy";
import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type JWTPayload,
} from "jose";
import { registerGoogleParent } from "./googleParent.js";
import { sdk } from "./sdk.js";
import { COOKIE_NAME } from "../../shared/const.js";

vi.mock("./env.js", () => ({
  ENV: {
    appId: "test-app",
    cookieSecret: "fixture-only-secret-never-use-for-a-real-session",
    databaseUrl: "fixture",
    oAuthServerUrl: "",
  },
}));
vi.mock("../db.js", () => ({
  getDb: async () => db,
  getUserByOpenId: async (id: string) =>
    id === parent.openId ? parent : undefined,
  getUserById: async (id: number) => (id === parent.id ? parent : undefined),
}));

const parent = {
  id: 42,
  openId: "local_42",
  name: "Test Parent",
  role: "user",
  userType: "parent",
  email: "Parent@example.test",
  passwordHash: bcrypt.hashSync("fixture-password", 4),
};
const links = new Map<number, string>();
// Exercise Drizzle's MySQL query generation with an isolated in-memory identity store.
const db = drizzle(async (sql, params) => {
  if (!sql.includes("`googleParentIdentities`"))
    throw Error("Unexpected table");
  if (sql.startsWith("insert")) {
    const [id, subject] = params;
    if (links.has(id) || Array.from(links.values()).includes(subject))
      throw Error("Duplicate key");
    links.set(id, subject);
    return { rows: [{ insertId: 0, affectedRows: 1 }] };
  }
  if (sql.includes("where `googleParentIdentities`.`userId` = ?"))
    return { rows: links.has(params[0]) ? [[params[0]]] : [] };
  if (sql.includes("where `googleParentIdentities`.`subjectHash` = ?"))
    return {
      rows: Array.from(links)
        .filter(([, hash]) => hash === params[0])
        .map(([id, hash]) => [id, hash, "2026-01-01 00:00:00"]),
    };
  throw Error("Unexpected query");
});

const app = express();
const server = createServer(app);
const clientId = "12345-fixture.apps.googleusercontent.com";
let base: string, origin: string, session: string;
let keys: Awaited<ReturnType<typeof generateKeyPair>>;
beforeAll(async () => {
  keys = await generateKeyPair("RS256");
  const resolver = createLocalJWKSet({
    keys: [
      { ...(await exportJWK(keys.publicKey)), kid: "fixture", alg: "RS256" },
    ],
  });
  app.use(express.json());
  registerGoogleParent(app, resolver);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw Error("Missing port");
  base = "http://127.0.0.1:" + address.port;
  origin = base.replace("http:", "https:");
  session =
    COOKIE_NAME +
    "=" +
    (await sdk.createSessionToken(parent.openId, { name: parent.name }));
});
beforeEach(() => {
  links.clear();
  parent.userType = "parent";
  parent.role = "user";
  vi.stubEnv("GOOGLE_CLIENT_ID", clientId);
  vi.stubEnv("PUBLIC_APP_URL", origin);
  vi.stubEnv("VERCEL_ENV", "preview");
});
afterAll(() => {
  vi.unstubAllEnvs();
  server.close();
});

async function request(
  path: string,
  body?: object,
  cookie = "",
  source = origin
) {
  const response = await fetch(base + "/api/google/" + path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", cookie, origin: source },
    body: JSON.stringify(body),
  });
  const cookies = response.headers.getSetCookie();
  return {
    status: response.status,
    data: await response.json(),
    cookies,
    pair: cookies[0]?.split(";")[0],
  };
}
async function signed(
  nonce: string,
  claims: JWTPayload = {},
  key = keys.privateKey
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({
    iss: "https://accounts.google.com",
    aud: clientId,
    sub: "google-42",
    iat: now,
    exp: now + 3600,
    email_verified: true,
    email: "parent@example.test",
    nonce,
    ...claims,
  })
    .setProtectedHeader({ kid: "fixture", alg: "RS256" })
    .sign(key);
}
async function start(link = false) {
  const response = await request(
    "start",
    link
      ? { intent: "link", password: "fixture-password" }
      : { intent: "login" },
    link ? session : ""
  );
  expect(response.status).toBe(200);
  expect(response.data.clientId).toBe(clientId);
  expect(response.cookies[0]).toMatch(/HttpOnly; Secure; SameSite=Lax/);
  return {
    nonce: response.data.nonce,
    cookie: link ? session + "; " + response.pair : response.pair,
  };
}
async function complete(link = false, claims: JWTPayload = {}) {
  const { nonce, cookie } = await start(link);
  return request("finish", { credential: await signed(nonce, claims) }, cookie);
}

it("links explicitly and signs the same parent back in by subject even if the provider email changes", async () => {
  expect((await complete(true)).data).toEqual({ linked: true });
  expect(links.get(42)).toBe(
    createHash("sha256").update("google-42").digest("hex")
  );
  expect((await request("status", undefined, session)).data.linked).toBe(true);
  const response = await complete(false, { email: "updated@example.test" });
  expect(response.data).toEqual({ signedIn: true });
  expect(response.cookies[0]).toMatch(/Expires=Thu, 01 Jan 1970/);
  const result = response.cookies.find((c: string) =>
    c.startsWith(COOKIE_NAME + "=")
  )!;
  expect(result).toContain("HttpOnly; Secure; SameSite=Lax");
  expect(
    await sdk.verifySession(result.split(";")[0].slice(COOKIE_NAME.length + 1))
  ).toMatchObject({ openId: parent.openId, appId: "test-app" });
});
it("does not create a user or link from matching email", async () => {
  expect((await complete()).status).toBe(403);
  expect(links.size).toBe(0);
});
it("requires the same verified address at link time", async () => {
  expect((await complete(true, { email: "other@example.test" })).status).toBe(
    403
  );
  expect(links.size).toBe(0);
});
it("rejects a different subject with the same email and prevents replacement", async () => {
  expect((await complete(true)).status).toBe(200);
  expect((await complete(false, { sub: "different" })).status).toBe(403);
  expect(
    (
      await request(
        "start",
        { intent: "link", password: "fixture-password" },
        session
      )
    ).status
  ).toBe(403);
});
it("rechecks parent eligibility at later login", async () => {
  expect((await complete(true)).status).toBe(200);
  parent.userType = "student";
  expect((await complete()).status).toBe(403);
});
it.each([
  ["student", "user"],
  ["teacher", "user"],
  ["parent", "admin"],
])("excludes %s with role %s", async (userType, role) => {
  Object.assign(parent, { userType, role });
  expect((await request("status", undefined, session)).data.enabled).toBe(
    false
  );
  expect(
    (
      await request(
        "start",
        { intent: "link", password: "fixture-password" },
        session
      )
    ).status
  ).toBe(403);
});
it("requires fresh password confirmation and the original parent session", async () => {
  expect(
    (await request("start", { intent: "link", password: "wrong" }, session))
      .status
  ).toBe(403);
  const { nonce, cookie } = await start(true);
  expect(
    (
      await request(
        "finish",
        { credential: await signed(nonce) },
        cookie.split("; ")[1]
      )
    ).status
  ).toBe(403);
});
it.each([
  ["VERCEL_ENV", "production"],
  ["GOOGLE_CLIENT_ID", ""],
  ["PUBLIC_APP_URL", "https://other.example.test"],
])("stays off with invalid %s", async (key, value) => {
  vi.stubEnv(key, value);
  expect((await request("status")).data.enabled).toBe(false);
  expect((await request("start", { intent: "login" })).status).toBe(403);
});
it("requires same-origin requests", async () => {
  expect(
    (
      await request(
        "start",
        { intent: "login" },
        "",
        "https://other.example.test"
      )
    ).status
  ).toBe(403);
});
it.each([
  { iss: "untrusted" },
  { aud: "other-client" },
  { azp: "other-client" },
  { nonce: "unrelated" },
  { exp: 1 },
  { iat: 1 },
  { email_verified: false },
  { sub: "" },
])("rejects invalid claims %j", async claims => {
  expect((await complete(true, claims)).status).toBe(403);
  expect(links.size).toBe(0);
});
it("checks the signature against the trusted keys", async () => {
  const { nonce, cookie } = await start(true);
  const other = await generateKeyPair("RS256");
  expect(
    (
      await request(
        "finish",
        { credential: await signed(nonce, {}, other.privateKey) },
        cookie
      )
    ).status
  ).toBe(403);
  expect(links.size).toBe(0);
});
