// Explicit synthetic CI only. No staging URL, administrator or production can match.
export function disposableCiMysqlOptions(env = process.env) {
  let uri;
  try { uri = new URL(env.DATABASE_URL || "invalid:"); } catch { throw new Error("Refusing non-disposable CI database"); }
  if (env.GITHUB_ACTIONS !== "true" || env.NODE_ENV !== "test" || env.VERCEL_ENV !== "preview" ||
    env.RAILWAY_ENVIRONMENT_NAME === "production" || env.MATHFUEL_TEST_DATABASE_NAME !== "mathfuel_test_ci" ||
    uri.protocol !== "mysql:" || uri.hostname !== "127.0.0.1" || uri.port !== "3306" ||
    uri.pathname !== "/mathfuel_test_ci" || uri.username !== "mf_test" || !uri.password || uri.search || uri.hash) {
    throw new Error("Refusing non-disposable CI database");
  }
  return { uri:uri.href, timezone:"Z" };
}
export async function assertDisposableCiMysql(conn) {
  disposableCiMysqlOptions();
  const [[row]] = await conn.query("SELECT DATABASE() AS db, CURRENT_USER() AS actor, VERSION() AS version");
  if (row?.db !== "mathfuel_test_ci" || !String(row.actor).startsWith("mf_test@") || !/^8\.4\./.test(String(row.version))) {
    throw new Error("Wrong CI database, credential or MySQL version");
  }
}
