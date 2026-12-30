import { planDatabaseMigration } from "./plan-database-migration.js";
import type { TransactionalDatabase } from "./import-staging-snapshot.js";

type Counts = { missing: number; unexpected: number; changed: number };
type Row = { identity: string; content: unknown };

// Canonicalize objects independently of PostgreSQL jsonb's key ordering.
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    return `{${Object.keys(obj).sort().map(key => `${JSON.stringify(key)}:${canonical(obj[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function compare(expected: Row[], actual: Row[]): Counts {
  const a = new Map(expected.map(row => [row.identity, canonical(row.content)]));
  const b = new Map(actual.map(row => [row.identity, canonical(row.content)]));
  const result = { missing: 0, unexpected: 0, changed: 0 };
  for (const [key, value] of a) {
    if (!b.has(key)) result.missing++;
    else if (b.get(key) !== value) result.changed++;
  }
  for (const key of b.keys()) if (!a.has(key)) result.unexpected++;
  return result;
}

/**
 * Compare an already imported, isolated staging database with the source export.
 * Never logs or returns records, IDs, names, contact details, or query parameters.
 * The caller must provide a read-only REPEATABLE READ transaction (and must not
 * allow writes to the source snapshot while comparing). This is not an image,
 * retry-key, backup, synchronization, or cutover verification.
 */
export async function reconcileStagingSnapshot(db: TransactionalDatabase, snapshot: unknown, options: { allowLegacyDuplicateColors?: boolean } = {}) {
  const { plan } = planDatabaseMigration(snapshot, options);
  if (!plan) throw new Error("Snapshot failed migration preflight");
  return db.transaction(async tx => {
    const docs = (await tx.query("SELECT key,value FROM eliah_store.documents")).rows;
    const catalog = (await tx.query("SELECT id,kind,data,position FROM eliah_store.catalog_items")).rows;
    const variants = (await tx.query("SELECT item_id,color,stock,image,position FROM eliah_store.variants")).rows;
    const orders = (await tx.query("SELECT id,status,stock_effect,payload,created_at FROM eliah_store.orders")).rows;
    const items = (await tx.query("SELECT order_id,item_id,color,quantity,snapshot FROM eliah_store.order_items")).rows;
    const extra = (await tx.query("SELECT (SELECT count(*)::int FROM eliah_store.order_retries) AS retries, (SELECT count(*)::int FROM eliah_store.stock_events) AS stock_events")).rows[0];
    const key = (...parts: (string | number)[]) => JSON.stringify(parts);
    const sections = {
      documents: compare(plan.documents.map(d => ({ identity: d.key, content: d.value })), docs.map(d => ({ identity: d.key, content: d.value }))),
      catalog: compare(plan.catalogItems.map(c => ({ identity: c.id, content: [c.kind, c.data, c.position] })), catalog.map(c => ({ identity: c.id, content: [c.kind, c.data, c.position] }))),
      variants: compare(plan.variants.map(v => ({ identity: key(v.itemId, v.position), content: [v.color, v.stock, v.image] })), variants.map(v => ({ identity: key(v.item_id, v.position), content: [v.color, v.stock, v.image] }))),
      orders: compare(plan.orders.map(o => ({ identity: o.id, content: [o.status, o.stockEffect, o.payload, new Date(o.createdAt).toISOString()] })), orders.map(o => ({ identity: o.id, content: [o.status, o.stock_effect, o.payload, new Date(o.created_at).toISOString()] }))),
      orderItems: compare(plan.orderItems.map(i => ({ identity: key(i.orderId, i.itemId, i.color), content: [i.quantity, i.snapshot] })), items.map(i => ({ identity: key(i.order_id, i.item_id, i.color), content: [i.quantity, i.snapshot] }))),
    };
    const differences = Object.values(sections).some(section => Object.values(section).some(count => count !== 0));
    return { sections, unexpectedRetryRecords: extra.retries as number, unexpectedStockEvents: extra.stock_events as number, matchesImportedRecords: !differences && extra.retries === 0 && extra.stock_events === 0 };
  });
}
