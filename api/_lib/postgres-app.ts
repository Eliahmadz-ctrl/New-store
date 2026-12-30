import type { Pool } from "pg";
import { getVariants, phoneVariants, type IPhoneModel, type Product } from "../../src/data.js";
import { validSharedData } from "./validate.js";
import { readStagedOwnerCatalog } from "./postgres-store.js";
import { readStagedPublicCatalog } from "./postgres-public-catalog.js";
import { stagedCheckoutTransaction } from "./postgres-transaction.js";
import { readonlyPostgresTransaction } from "../../scripts/postgres-readonly-transaction.js";

export const postgresBackend = () => process.env.ELIAH_STORE_BACKEND === "postgres";

/** Read one consistent database snapshot. The caller enforces owner authentication. */
export async function readPostgresData(pool: Pool, owner: boolean): Promise<Record<string, unknown>> {
  return readonlyPostgresTransaction(pool).transaction(async tx => {
    const catalog = owner ? await readStagedOwnerCatalog(tx) : await readStagedPublicCatalog(tx);
    const result: Record<string, unknown> = { products: catalog.products, iphones: catalog.iPhones };
    const docs = await tx.query("SELECT key,value FROM eliah_store.documents WHERE key = ANY($1::text[])", [owner ? ["settings", "deliveryLocations", "sales"] : ["settings", "deliveryLocations"]]);
    for (const row of docs.rows) result[row.key] = row.value;
    if (owner) {
      const orders = await tx.query("SELECT payload || jsonb_build_object('status',status) AS value FROM eliah_store.orders ORDER BY created_at DESC, id DESC");
      result.orders = orders.rows.map(row => row.value);
      const revision = await tx.query("SELECT COALESCE(max(id),0)::text AS revision FROM eliah_store.stock_events");
      result.inventoryRevision = revision.rows[0].revision;
    }
    return result;
  });
}

/** Replace one owner document under database locks; never writes to Redis. */
export async function savePostgresData(pool: Pool, key: string, value: unknown, inventoryRevision?: unknown): Promise<boolean> {
  return stagedCheckoutTransaction(pool).transaction(async tx => {
    if (key === "products" || key === "iphones") {
      // The status function takes the variant lock as well. Catalog changes
      // cannot interleave with a stock transition while the transaction runs.
      await tx.query("LOCK TABLE eliah_store.variants, eliah_store.catalog_items IN SHARE ROW EXCLUSIVE MODE");
      const revision = (await tx.query("SELECT COALESCE(max(id),0)::text AS revision FROM eliah_store.stock_events")).rows[0].revision;
      if (typeof inventoryRevision !== "string" || inventoryRevision !== revision) return false;
      const old = await readStagedOwnerCatalog(tx);
      if (!validSharedData(key, value, key === "products" ? old.products : undefined)) return false;
      const kind = key === "products" ? "product" : "phone";
      const records = value as Array<Product | IPhoneModel>;
      // Paid orders with stock debited need their exact variant to remain
      // available for any later cancellation and restoration.
      const outstanding = await tx.query(`SELECT i.item_id, i.color FROM eliah_store.order_items i
        JOIN eliah_store.orders o ON o.id=i.order_id JOIN eliah_store.catalog_items c ON c.id=i.item_id
        WHERE o.stock_effect='debited' AND c.kind=$1`, [kind]);
      for (const row of outstanding.rows) {
        const found = records.find(item => (kind === "phone" ? `iphone-product-${item.id}` : item.id) === row.item_id);
        const variants = found ? (kind === "phone" ? phoneVariants(found as IPhoneModel) : getVariants(found as Product)) : [];
        if (variants.filter(v => v.color === row.color).length !== 1) return false;
      }
      await tx.query("DELETE FROM eliah_store.variants WHERE item_id IN (SELECT id FROM eliah_store.catalog_items WHERE kind=$1)", [kind]);
      await tx.query("DELETE FROM eliah_store.catalog_items WHERE kind=$1", [kind]);
      for (const [position, item] of records.entries()) {
        const id = kind === "phone" ? `iphone-product-${item.id}` : item.id;
        await tx.query("INSERT INTO eliah_store.catalog_items(id,kind,data,position) VALUES ($1,$2,$3::jsonb,$4)", [id, kind, JSON.stringify(item), position]);
        const variants = kind === "phone" ? phoneVariants(item as IPhoneModel) : getVariants(item as Product);
        for (const [variantPosition, v] of variants.entries()) await tx.query("INSERT INTO eliah_store.variants(item_id,color,stock,image,position) VALUES ($1,$2,$3,$4,$5)", [id, v.color, v.stock, v.image || "", variantPosition]);
      }
      return true;
    }
    if (!["settings", "sales", "deliveryLocations"].includes(key) || !validSharedData(key, value)) return false;
    await tx.query("INSERT INTO eliah_store.documents(key,value) VALUES ($1,$2::jsonb) ON CONFLICT (key) DO UPDATE SET value=excluded.value,updated_at=now()", [key, JSON.stringify(value)]);
    return true;
  });
}
