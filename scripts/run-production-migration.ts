import { kv } from "../api/_lib/kv.js";
import { postgres, closePostgres } from "../api/_lib/postgres.js";
import { copyImageToPostgres } from "../api/_lib/postgres-images.js";
import { stagedCheckoutTransaction } from "../api/_lib/postgres-transaction.js";
import { products, iPhones, settings, defaultDeliveryLocations } from "../src/data.js";
import { starterProductCosts, starterPhoneCosts } from "../api/_lib/starter-costs.js";
import { importStagingSnapshot, StagingImportError } from "./import-staging-snapshot.js";
import { reconcileStagingSnapshot } from "./reconcile-staging-snapshot.js";
import { readonlyPostgresTransaction } from "./postgres-readonly-transaction.js";

// This is an opt-in production build step, never a browser endpoint. It reads
// the currently configured Redis source without removing or mutating its data.
async function migrate() {
  if (process.env.ELIAH_MIGRATION_RUN !== "true") return;
  if (process.env.VERCEL_ENV !== "production" || process.env.ELIAH_MIGRATION_FREEZE !== "true" || process.env.ELIAH_STORE_BACKEND === "postgres" || process.env.ELIAH_EXPECTED_SUPABASE_PROJECT_REF !== "lensclsblcpyigdqmtrw") throw new Error("Migration configuration rejected");
  const [storedProducts, storedPhones, storedSettings, storedSales, storedOrders, storedLocations] = await Promise.all([
    kv.get("products"), kv.get("iphones"), kv.get("settings"), kv.get("sales"), kv.get("orders"), kv.get("deliveryLocations"),
  ]);
  const snapshot = {
    products: storedProducts ?? products.map(p => ({ ...p, ...starterProductCosts[p.id] })),
    iPhones: storedPhones ?? iPhones.map(p => ({ ...p, ...starterPhoneCosts[p.id] })),
    settings: storedSettings ?? settings, sales: storedSales ?? [], orders: storedOrders ?? [],
    deliveryLocations: storedLocations ?? defaultDeliveryLocations,
  };
  const pool = postgres();
  try {
    try {
      await importStagingSnapshot(stagedCheckoutTransaction(pool), snapshot, { allowLegacyDuplicateColors: true });
    } catch (error) {
      if (!(error instanceof StagingImportError) || error.reason !== "not-empty") throw error;
      // Resume only when the existing base records match this same frozen source.
      const result = await reconcileStagingSnapshot(readonlyPostgresTransaction(pool), snapshot, { allowLegacyDuplicateColors: true });
      if (result.unexpectedStockEvents || Object.values(result.sections).some(section => Object.values(section).some(count => count !== 0))) throw new Error("Existing destination differs from migration source");
    }
    const imageIds = new Set<string>();
    const todo: unknown[] = [snapshot];
    while (todo.length) {
      const value = todo.pop();
      if (typeof value === "string") {
        const match = /^\/api\/images\?id=([a-f0-9]{64})$/.exec(value);
        if (match) imageIds.add(match[1]);
        else if (value.startsWith("/api/images?")) throw new Error("Invalid image reference in migration source");
      } else if (value && typeof value === "object") for (const child of Object.values(value)) todo.push(child);
    }
    const ids = [...imageIds];
    for (let i = 0; i < ids.length; i += 8) await Promise.all(ids.slice(i, i + 8).map(async id => copyImageToPostgres(pool, id, await kv.get(`image:${id}`))));
    let cursor = "0", retries = 0, skippedRetries = 0;
    do {
      const [next, keys] = await kv.scan(cursor, { match: "order-retry:*", count: 100 });
      cursor = String(next);
      for (const key of keys) {
        const [record, ttl] = await Promise.all([kv.get<{ digest?: string; id?: string }>(key), kv.pttl(key)]);
        if (!record || ttl === -2 || typeof record.digest !== "string" || typeof record.id !== "string") { skippedRetries++; continue; }
        const result = await pool.query(`INSERT INTO eliah_store.order_retries(retry_key,digest,order_id,expires_at)
          SELECT $1,$2,id,CASE WHEN $4::bigint < 0 THEN now()+interval '7 days' ELSE now()+($4::bigint * interval '1 millisecond') END
          FROM eliah_store.orders WHERE id=$3 ON CONFLICT (retry_key) DO NOTHING`, [key, record.digest, record.id, ttl]);
        if (result.rowCount) retries++; else skippedRetries++;
      }
    } while (cursor !== "0");
    console.log(`Migration copied store records, ${ids.length} referenced images and ${retries} retry keys (${skippedRetries} expired, incomplete, previously copied or orphaned keys skipped).`);
  } finally { await closePostgres(); }
}

await migrate();
