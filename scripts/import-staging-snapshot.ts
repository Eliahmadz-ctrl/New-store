import { planDatabaseMigration } from "./plan-database-migration.js";

// Staging-only library. A local opt-in preview handler can call this, but it
// is not deployed or ready for production use. The caller must supply an
// isolated database transaction implementation. This is not a cutover tool and
// does not fetch, copy or delete production data.
interface Transaction {
  query(sql: string, params?: any[]): Promise<{ rows: any[] }>;
}
export interface TransactionalDatabase {
  transaction<T>(work: (tx: Transaction) => Promise<T>): Promise<T>;
}

export class StagingImportError extends Error {
  constructor(public readonly reason: "preflight" | "not-empty") {
    super(reason === "preflight" ? "Snapshot failed migration preflight" : "Staging database is not empty");
  }
}

/**
 * Import a complete snapshot into an empty, isolated staging schema atomically.
 * The transaction provider MUST commit only after the callback succeeds and
 * roll back on error. The snapshot and SQL parameters contain private data;
 * never log them. No part of this function is a production cutover procedure.
 */
export async function importStagingSnapshot(db: TransactionalDatabase, snapshot: unknown, options: { allowLegacyDuplicateColors?: boolean } = {}) {
  const { assessment, plan } = planDatabaseMigration(snapshot, options);
  if (!plan) throw new StagingImportError("preflight");

  await db.transaction(async tx => {
    // Hold locks through commit so two imports, or writes during an import,
    // cannot both pass the empty check. This is intended for isolated staging.
    await tx.query(`LOCK TABLE eliah_store.documents, eliah_store.catalog_items,
      eliah_store.variants, eliah_store.orders, eliah_store.order_items,
      eliah_store.order_retries, eliah_store.stock_events IN ACCESS EXCLUSIVE MODE`);
    const empty = await tx.query(`SELECT NOT (
      EXISTS (SELECT 1 FROM eliah_store.documents) OR
      EXISTS (SELECT 1 FROM eliah_store.catalog_items) OR
      EXISTS (SELECT 1 FROM eliah_store.variants) OR
      EXISTS (SELECT 1 FROM eliah_store.orders) OR
      EXISTS (SELECT 1 FROM eliah_store.order_items) OR
      EXISTS (SELECT 1 FROM eliah_store.order_retries) OR
      EXISTS (SELECT 1 FROM eliah_store.stock_events)) AS is_empty`);
    if (empty.rows[0]?.is_empty !== true) throw new StagingImportError("not-empty");
    for (const doc of plan.documents) {
      await tx.query("INSERT INTO eliah_store.documents(key,value) VALUES ($1,$2::jsonb)", [doc.key, JSON.stringify(doc.value)]);
    }
    for (const item of plan.catalogItems) {
      await tx.query("INSERT INTO eliah_store.catalog_items(id,kind,data,position) VALUES ($1,$2,$3::jsonb,$4)", [item.id, item.kind, JSON.stringify(item.data), item.position]);
    }
    for (const variant of plan.variants) {
      await tx.query("INSERT INTO eliah_store.variants(item_id,color,stock,image,position) VALUES ($1,$2,$3,$4,$5)", [variant.itemId, variant.color, variant.stock, variant.image, variant.position]);
    }
    for (const order of plan.orders) {
      await tx.query("INSERT INTO eliah_store.orders(id,status,stock_effect,payload,created_at) VALUES ($1,$2,$3,$4::jsonb,$5::timestamptz)", [order.id, order.status, order.stockEffect, JSON.stringify(order.payload), order.createdAt]);
    }
    for (const item of plan.orderItems) {
      await tx.query("INSERT INTO eliah_store.order_items(order_id,item_id,color,quantity,snapshot) VALUES ($1,$2,$3,$4,$5::jsonb)", [item.orderId, item.itemId, item.color, item.quantity, JSON.stringify(item.snapshot)]);
    }
  });
  // Counts only; no customer details are returned.
  return assessment.counts;
}
