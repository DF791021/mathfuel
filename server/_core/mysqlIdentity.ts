import { X509Certificate } from "node:crypto";
import { isIP } from "node:net";
import type { PoolOptions } from "mysql2";

// Production identity is configured independently of the DSN. Never accept a
// URI-provided SSL object in this mode, an IP address, or a certificate fetched
// from the peer as a trust anchor.
const fail = (): never => { throw new Error("MySQL authenticated TLS configuration rejected"); };
const dns = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

export function requiresMysqlIdentity(env: NodeJS.ProcessEnv = process.env): boolean {
  // Preview's existing staging transport is intentionally not represented as
  // production identity-qualified. A test may opt into the exact same policy.
  return env.VERCEL_ENV === "production" ||
    (env.NODE_ENV === "production" && env.VERCEL_ENV !== "preview") ||
    env.MATHFUEL_DB_TLS_IDENTITY === "required";
}

export function verifiedMysqlOptions(uri: string, env: NodeJS.ProcessEnv = process.env): PoolOptions {
  try {
    const url = new URL(uri);
    const host = String(env.MATHFUEL_DB_EXPECTED_HOST ?? "");
    const user = decodeURIComponent(url.username);
    const database = decodeURIComponent(url.pathname.slice(1));
    const password = decodeURIComponent(url.password);
    const port = url.port ? Number(url.port) : 3306;
    if (url.protocol !== "mysql:" || url.search || url.hash || !dns.test(host) ||
        isIP(host) || url.hostname !== host || !user || !password ||
        user !== env.MATHFUEL_DB_EXPECTED_USER || /^(root|admin|administrator|mysql)$/i.test(user) ||
        !/^[A-Za-z0-9_]{1,64}$/.test(database) || database !== env.MATHFUEL_DB_EXPECTED_SCHEMA ||
        !Number.isInteger(port) || port < 1 || port > 65535 ||
        env.NODE_TLS_REJECT_UNAUTHORIZED === "0") fail();
    const pem = (env.MATHFUEL_DB_TLS_CA_PEM ?? "").replace(/\\n/g, "\n").trim();
    const certificates = pem.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g);
    if (!certificates || certificates.length > 8 ||
        pem.replace(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g, "").trim()) fail();
    const now = Date.now();
    for (const certificate of certificates!) {
      const ca = new X509Certificate(certificate);
      if (!ca.ca || now < Date.parse(ca.validFrom) || now >= Date.parse(ca.validTo)) fail();
    }
    return {
      host, port, user, password, database, timezone: "Z",
      multipleStatements: false,
      ssl: { ca: certificates!, rejectUnauthorized: true, verifyIdentity: true, minVersion: "TLSv1.2" },
    };
  } catch { return fail(); } // Never log the URL, credentials or trust material.
}
