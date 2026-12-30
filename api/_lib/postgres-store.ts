// An intentionally small staging adapter. It is not wired into live store
// reads or writes: mixing Redis and PostgreSQL would lose concurrent changes.
export interface DatabaseQuery {
  query(sql: string, params?: any[]): Promise<{ rows: any[] }>;
}

/** Checks schema objects without reading store records or exposing connection details. */
export async function checkStagedDatabase(db: DatabaseQuery): Promise<boolean> {
  const result = await db.query(`SELECT
    to_regclass('eliah_store.documents') IS NOT NULL AND
    to_regclass('eliah_store.catalog_items') IS NOT NULL AND
    to_regclass('eliah_store.variants') IS NOT NULL AND
    to_regclass('eliah_store.orders') IS NOT NULL AND
    to_regclass('eliah_store.order_items') IS NOT NULL AND
    to_regclass('eliah_store.order_retries') IS NOT NULL AND
    to_regclass('eliah_store.stock_events') IS NOT NULL AND
    to_regprocedure('eliah_store.change_order_status(text,text)') IS NOT NULL AND
    EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('eliah_store.catalog_items') AND attname = 'position' AND attnotnull AND NOT attisdropped) AND
    EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid = to_regclass('eliah_store.variants') AND attname = 'position' AND attnotnull AND NOT attisdropped) AND
    to_regclass('eliah_store.catalog_kind_position_idx') IS NOT NULL AND
    to_regclass('eliah_store.variants_item_position_idx') IS NOT NULL
    AS present`);
  return result.rows[0]?.present === true;
}

/**
 * Owner-only staging catalog reader. Inventory comes from the normalized
 * variants, never from the potentially stale JSON snapshot. A single SQL
 * statement reads items and their variants from one consistent snapshot.
 * This is NOT an API endpoint or a public-safe response.
 */
export async function readStagedOwnerCatalog(db: DatabaseQuery): Promise<{ products: Record<string, unknown>[]; iPhones: Record<string, unknown>[] }> {
  const result = await db.query(`SELECT c.kind, c.data,
      COALESCE(jsonb_agg(jsonb_build_object('color', v.color, 'stock', v.stock, 'image', v.image) ORDER BY v.position)
        FILTER (WHERE v.item_id IS NOT NULL), '[]'::jsonb) AS variants
    FROM eliah_store.catalog_items c
    LEFT JOIN eliah_store.variants v ON v.item_id = c.id
    GROUP BY c.id ORDER BY c.kind, c.position`);
  const products: Record<string, unknown>[] = [], iPhones: Record<string, unknown>[] = [];
  for (const row of result.rows) {
    if (!row.data || typeof row.data !== "object" || Array.isArray(row.data) || !Array.isArray(row.variants) || row.variants.length === 0) throw new Error("Invalid staged catalog");
    const item = { ...row.data, variants: row.variants };
    if (row.kind === "product") {
      item.inStock = row.variants.reduce((total: number, variant: { stock: number }) => total + variant.stock, 0);
      products.push(item);
    } else if (row.kind === "phone") iPhones.push(item);
    else throw new Error("Invalid staged catalog");
  }
  return { products, iPhones };
}

export type OrderStatus = "New" | "Contacted" | "Paid" | "Delivered" | "Cancelled";

/** Atomic stock transition, for staging only until the full backend is ready. */
export async function changePostgresOrderStatus(db: DatabaseQuery, id: string, status: OrderStatus): Promise<void> {
  if (!id || id.length > 100 || !["New", "Contacted", "Paid", "Delivered", "Cancelled"].includes(status)) throw new Error("Invalid order update");
  await db.query("SELECT eliah_store.change_order_status($1, $2)", [id, status]);
}
