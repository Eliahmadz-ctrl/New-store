import { createHash, randomUUID } from "node:crypto";
import { expandDeliveryLocations, LEGACY_IPHONE_PRODUCT_ID, type DeliveryLocation } from "../../src/data.js";
import type { NotificationStates } from "./notifications.js";
import type { DatabaseQuery } from "./postgres-store.js";

// Staging-only. This is not wired to the live API. The eventual HTTP handler
// must enforce same-origin requests and rate limits and send notifications only
// after commit. The transaction provider MUST use READ COMMITTED and roll back
// on any thrown error; do not combine this adapter with Redis writes.
export interface CheckoutDatabase {
  transaction<T>(work: (tx: DatabaseQuery) => Promise<T>): Promise<T>;
}
export class StagedCheckoutError extends Error {
  constructor(public readonly status: 400 | 409, message: string) { super(message); }
}
const text = (value: unknown, max: number) => typeof value === "string" ? value.trim().slice(0, max) : "";
const bad = (message: string): never => { throw new StagedCheckoutError(400, message); };
const conflict = (message: string): never => { throw new StagedCheckoutError(409, message); };

type Item = { id: string; color: string; qty: number; price: number };
type Request = { customerName?: unknown; phone?: unknown; email?: unknown; note?: unknown; idempotencyKey?: unknown; paymentPreference?: unknown; deliveryLocationId?: unknown; deliveryFee?: unknown; items?: unknown };

/** Save one new order, or return a prior matching order. Never sends alerts. */
export async function createStagedOrder(db: CheckoutDatabase, input: unknown, notifications: NotificationStates): Promise<{ inserted: boolean; orderId: string; total?: number }> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return bad("Invalid order");
  const o = input as Request;
  if (!text(o.customerName, 100) || !text(o.phone, 40) || !Array.isArray(o.items) || !o.items.length || o.items.length > 50) return bad("Name, phone and order items are required");
  if (o.idempotencyKey !== undefined && (typeof o.idempotencyKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(o.idempotencyKey))) return bad("Invalid order retry key");
  if (o.paymentPreference !== undefined && !["mobile_money", "on_delivery_pickup"].includes(o.paymentPreference as string)) return bad("Invalid payment preference");
  const lines: Item[] = [];
  const seen = new Set<string>();
  for (const item of o.items) {
    if (!item || typeof item !== "object" || typeof item.id !== "string" || typeof item.color !== "string" || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 100 || typeof item.price !== "number" || !Number.isFinite(item.price)) return bad("Invalid order items");
    const key = JSON.stringify([item.id, item.color]);
    if (seen.has(key)) return bad("Duplicate order items");
    seen.add(key); lines.push({ id: item.id, color: item.color, qty: item.qty, price: item.price });
  }
  // Preserve the existing Redis digest format for old storefront clients.
  const digestFields = [text(o.customerName, 100), text(o.phone, 40), text(o.email, 200), text(o.note, 1000), o.deliveryLocationId, o.deliveryFee, lines.map(i => [i.id, i.color, i.qty, i.price])];
  if (o.paymentPreference !== undefined) digestFields.push(o.paymentPreference);
  const digest = createHash("sha256").update(JSON.stringify(digestFields)).digest("hex");
  const retryKey = `order-retry:${o.idempotencyKey || randomUUID()}`;
  return db.transaction(async tx => {
    // Concurrent conflicts on the same retry key are resolved by the unique
    // constraint. Expired keys are removed inside the same transaction.
    await tx.query("DELETE FROM eliah_store.order_retries WHERE retry_key=$1 AND expires_at <= now()", [retryKey]);
    const previous = await tx.query("SELECT digest,order_id FROM eliah_store.order_retries WHERE retry_key=$1", [retryKey]);
    if (previous.rows.length) {
      if (previous.rows[0].digest !== digest) return conflict("Order details changed. Please try again.");
      return { inserted: false, orderId: previous.rows[0].order_id as string };
    }
    const doc = await tx.query("SELECT value FROM eliah_store.documents WHERE key='deliveryLocations' FOR SHARE");
    if (!Array.isArray(doc.rows[0]?.value)) return conflict("Delivery options unavailable. Please contact the store.");
    const locations = expandDeliveryLocations(doc.rows[0].value as DeliveryLocation[]);
    const location = locations.find(l => l.id === o.deliveryLocationId);
    if (!location || !Number.isFinite(location.fee) || location.fee < 0 || location.fee !== o.deliveryFee) return conflict("Delivery options changed. Refresh and try again.");
    const resolved = new Map<string, { id: string; name: string; color: string; qty: number; price: number }>();
    // Lock rows in a stable order to avoid deadlocks with other multi-item work.
    const sorted = [...lines].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : a.color < b.color ? -1 : a.color > b.color ? 1 : 0);
    for (const line of sorted) {
      if (line.id === LEGACY_IPHONE_PRODUCT_ID) return conflict("An item is no longer available. Refresh and try again.");
      const match = await tx.query(`SELECT c.kind,c.data,v.stock,
          (SELECT count(*)::int FROM eliah_store.variants candidate
           WHERE candidate.item_id=c.id AND lower(btrim(candidate.color))=lower(btrim($2))) AS normalized_matches
        FROM eliah_store.catalog_items c
        JOIN eliah_store.variants v ON v.item_id=c.id WHERE c.id=$1 AND v.color=$2 FOR SHARE OF c,v`, [line.id, line.color]);
      const row = match.rows[0];
      if (match.rows.length !== 1 || !row || row.normalized_matches !== 1 || !row.data || typeof row.data !== "object") return conflict("An item is unavailable or requires owner review. Please contact the store.");
      const price = row.kind === "phone" ? row.data.total : row.data.unitPrice;
      const name = row.kind === "phone" ? `${row.data.name} ${row.data.condition}` : row.data.name;
      if (typeof name !== "string" || typeof price !== "number" || !Number.isFinite(price) || price < 0 || line.price !== price || line.qty > row.stock) return conflict("Price or stock changed. Refresh and try again.");
      resolved.set(JSON.stringify([line.id, line.color]), { id: line.id, name, color: line.color, qty: line.qty, price });
    }
    const items = lines.map(line => resolved.get(JSON.stringify([line.id, line.color]))!);
    const total = items.reduce((sum, i) => sum + i.qty * i.price, location.fee);
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const order = { id, notifications, customerName: text(o.customerName, 100), phone: text(o.phone, 40), email: text(o.email, 200), deliveryArea: location.name, note: text(o.note, 1000), createdAt, status: "New", items, deliveryLocationName: location.name, deliveryLocationId: location.id, deliveryFee: location.fee, ...(o.paymentPreference !== undefined ? { paymentPreference: o.paymentPreference } : {}), total };
    await tx.query("INSERT INTO eliah_store.orders(id,status,payload,created_at) VALUES ($1,'New',$2::jsonb,$3::timestamptz)", [id, JSON.stringify(order), createdAt]);
    for (const item of items) await tx.query("INSERT INTO eliah_store.order_items(order_id,item_id,color,quantity,snapshot) VALUES ($1,$2,$3,$4,$5::jsonb)", [id, item.id, item.color, item.qty, JSON.stringify(item)]);
    const inserted = await tx.query("INSERT INTO eliah_store.order_retries(retry_key,digest,order_id,expires_at) VALUES ($1,$2,$3,now()+interval '7 days') ON CONFLICT (retry_key) DO NOTHING RETURNING order_id", [retryKey, digest, id]);
    if (!inserted.rows.length) {
      const winner = (await tx.query("SELECT digest,order_id FROM eliah_store.order_retries WHERE retry_key=$1", [retryKey])).rows[0];
      if (!winner || winner.digest !== digest) return conflict("Order details changed. Please try again.");
      await tx.query("DELETE FROM eliah_store.orders WHERE id=$1", [id]);
      return { inserted: false, orderId: winner.order_id as string };
    }
    return { inserted: true, orderId: id, total };
  });
}
