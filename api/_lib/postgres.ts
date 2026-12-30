import { Pool, type PoolConfig } from "pg";

// Server-only. Nothing in this module is imported by the browser bundle.
// A connection is created lazily and is never a signal to switch live traffic.
let pool: Pool | undefined;

export function postgresConfig(env: NodeJS.ProcessEnv = process.env): PoolConfig {
  const integration = !env.ELIAH_POSTGRES_URL && env.ELIAH_USE_VERCEL_POSTGRES === "true";
  const raw = env.ELIAH_POSTGRES_URL || (integration ? env.POSTGRES_URL : undefined);
  if (!raw) throw new Error("PostgreSQL is not configured");
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error("Invalid PostgreSQL configuration"); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || !url.pathname || url.pathname === '/' || url.hash) {
    throw new Error("Invalid PostgreSQL configuration");
  }
  if (integration) {
    // Opt-in only. Verify both integration metadata and URL routing before
    // touching a database; never log or return the URL or its credentials.
    const expected = env.ELIAH_EXPECTED_SUPABASE_PROJECT_REF;
    if (!expected || !/^[a-z]{20}$/.test(expected) || env.SUPABASE_PROJECT_REF !== expected) throw new Error("Invalid PostgreSQL configuration");
    const direct = url.hostname === `db.${expected}.supabase.co`;
    const pooler = url.hostname.endsWith('.pooler.supabase.com') && url.username.endsWith(`.${expected}`);
    if (!direct && !pooler) throw new Error("Invalid PostgreSQL configuration");
    // node-postgres connection-string parameters can override the TLS object.
    // Permit the integration's sslmode only, then remove it and enforce full
    // certificate verification ourselves. Unknown/unsafe options fail closed.
    const params = [...url.searchParams.entries()];
    if (params.length > 1 || params.some(([key, value]) => key !== 'sslmode' || !['require', 'verify-full'].includes(value))) throw new Error("Invalid PostgreSQL configuration");
    url.search = '';
  } else if (url.search) {
    throw new Error("Invalid PostgreSQL configuration");
  }
  return {
    connectionString: integration ? url.toString() : raw,
    ssl: { rejectUnauthorized: true, ...(env.ELIAH_POSTGRES_CA ? { ca: env.ELIAH_POSTGRES_CA.replace(/\\n/g, "\n") } : {}) },
    max: 2,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 10000,
    statement_timeout: 5000,
    application_name: "eliah-store-staging",
  };
}

export function postgres(): Pool {
  if (!pool) pool = new Pool(postgresConfig());
  return pool;
}

// Explicitly exported for one-shot tools; application handlers reuse the pool.
export async function closePostgres(): Promise<void> {
  const previous = pool;
  pool = undefined;
  if (previous) await previous.end();
}
