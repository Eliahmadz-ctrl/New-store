import { getVariants, phoneVariants, type Product, type IPhoneModel } from "../src/data.js";

type Issue = { code: string; path: string; message: string };
export type MigrationAssessment = {
  preflightPassed: boolean;
  counts: { products: number; phones: number; orders: number; sales: number; deliveryLocations: number; variants: number; storedImageReferences: number; embeddedImageReferences: number };
  blockers: Issue[];
  warnings: Issue[];
};

/** Read-only preflight. It never writes or returns customer contact information. */
export function assessDatabaseMigration(snapshot: unknown, options: { allowLegacyDuplicateColors?: boolean } = {}): MigrationAssessment {
  const counts = { products: 0, phones: 0, orders: 0, sales: 0, deliveryLocations: 0, variants: 0, storedImageReferences: 0, embeddedImageReferences: 0 };
  const blockers: Issue[] = [];
  const warnings: Issue[] = [];
  const block = (code: string, path: string, message: string) => blockers.push({ code, path, message });
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) {
    block("invalid_snapshot", "$", "Expected an owner dashboard export object.");
    return { preflightPassed: false, counts, blockers, warnings };
  }
  const data = snapshot as Record<string, unknown>;
  function list(key: string): unknown[] {
    if (!Array.isArray(data[key])) { block("missing_collection", key, "A complete owner export must contain this collection."); return []; }
    return data[key] as unknown[];
  }
  const products = list("products"), phones = list("iPhones"), orders = list("orders"), sales = list("sales"), locations = list("deliveryLocations");
  if (!data.settings || typeof data.settings !== "object" || Array.isArray(data.settings)) block("missing_settings", "settings", "A complete owner export must contain store settings.");
  Object.assign(counts, { products: products.length, phones: phones.length, orders: orders.length, sales: sales.length, deliveryLocations: locations.length });
  const itemIds = new Set<string>();
  const variantKeys = new Set<string>();
  const orderIds = new Set<string>();
  const storedImages = new Set<string>();
  let embeddedImages = 0;
  function image(value: unknown) {
    if (typeof value !== "string") return;
    if (/^\/api\/images\?id=[a-f0-9]{64}$/i.test(value)) storedImages.add(value);
    else if (/^data:image\//i.test(value)) embeddedImages++;
  }
  // Image references can also appear in historical order snapshots, sales,
  // settings and future nested fields. Inspect the entire export rather than
  // only the current product gallery, without returning any of the values.
  const pending: unknown[] = [snapshot];
  const visited = new WeakSet<object>();
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === "string") { image(value); continue; }
    if (!value || typeof value !== "object" || visited.has(value)) continue;
    visited.add(value);
    for (const child of Object.values(value)) pending.push(child);
  }
  function item(record: unknown, path: string, phone: boolean) {
    if (!record || typeof record !== "object" || Array.isArray(record)) { block("invalid_item", path, "Item is not an object."); return; }
    const p = record as Record<string, any>;
    if (typeof p.id !== "string" || !p.id.trim()) { block("missing_item_id", path, "Item has no ID."); return; }
    const id = phone ? `iphone-product-${p.id}` : p.id;
    if (itemIds.has(id)) block("duplicate_item_id", path, "Two catalog entries use the same checkout ID.");
    itemIds.add(id);
    if (p.variants !== undefined && !Array.isArray(p.variants)) { block("invalid_variants", path, "Item variants must be an array."); return; }
    const variants = phone ? phoneVariants(p as IPhoneModel) : getVariants(p as Product);
    if (!Array.isArray(variants) || !variants.length) { block("invalid_variants", path, "Item has no usable variants."); return; }
    const names = new Set<string>();
    variants.forEach((v, i) => {
      const variantPath = `${path}.variants[${i}]`;
      if (!v || typeof v.color !== "string" || !v.color.trim()) { block("invalid_color", variantPath, "A colour name is missing."); return; }
      const name = v.color.trim().toLowerCase();
      if (names.has(name)) {
        if (options.allowLegacyDuplicateColors) warnings.push({ code: "duplicate_color", path: variantPath, message: "Duplicate colours are preserved in order; checkout and stock updates must block ambiguous colours until owner review." });
        else block("duplicate_color", variantPath, "Duplicate colour names must be resolved without losing stock or images.");
      }
      names.add(name);
      if (!Number.isSafeInteger(v.stock) || v.stock < 0 || v.stock > 2_147_483_647) block("invalid_stock", variantPath, "Stock must fit in a non-negative PostgreSQL integer.");
      variantKeys.add(JSON.stringify([id, v.color]));
      counts.variants++;
    });
  }
  products.forEach((p, i) => item(p, `products[${i}]`, false));
  phones.forEach((p, i) => item(p, `iPhones[${i}]`, true));
  orders.forEach((o, i) => {
    const path = `orders[${i}]`;
    if (!o || typeof o !== "object" || Array.isArray(o)) { block("invalid_order", path, "Order is not an object."); return; }
    const order = o as Record<string, any>;
    if (typeof order.id !== "string" || !order.id.trim()) block("missing_order_id", path, "Order has no ID.");
    else { if (orderIds.has(order.id)) block("duplicate_order_id", path, "Order ID is duplicated."); orderIds.add(order.id); }
    if (!["New", "Contacted", "Paid", "Delivered", "Cancelled"].includes(order.status)) block("invalid_order_status", path, "Order status requires review.");
    if (typeof order.createdAt !== "string" || !Number.isFinite(Date.parse(order.createdAt))) block("invalid_order_date", path, "Order date requires review.");
    if (!Array.isArray(order.items) || !order.items.length) block("invalid_order_items", path, "Order items require review.");
    else {
      const seen = new Set<string>();
      order.items.forEach((entry: any, j: number) => {
        const itemPath = `${path}.items[${j}]`;
        if (!entry || typeof entry.id !== "string" || !entry.id || typeof entry.color !== "string" || !entry.color.trim() || !Number.isSafeInteger(entry.qty) || entry.qty < 1 || entry.qty > 100) { block("invalid_order_item", itemPath, "Order item ID, colour or quantity requires review."); return; }
        const key = JSON.stringify([entry.id, entry.color]);
        if (seen.has(key)) block("duplicate_order_item", itemPath, "Duplicate order lines must be reconciled.");
        seen.add(key);
        if (!itemIds.has(entry.id)) warnings.push({ code: "missing_catalog_item", path: itemPath, message: "This item is no longer in the catalogue; preserve its order snapshot and review stock before processing." });
        else if (!variantKeys.has(key)) warnings.push({ code: "missing_catalog_variant", path: itemPath, message: "The order colour no longer matches the catalogue; review stock before processing." });
      });
    }
  });
  counts.storedImageReferences = storedImages.size;
  counts.embeddedImageReferences = embeddedImages;
  if (storedImages.size) warnings.push({ code: "stored_images", path: "images", message: "Export contains references, not the stored image files; copy and verify those files separately." });
  if (embeddedImages) warnings.push({ code: "embedded_images", path: "images", message: "Preserve embedded image data when importing." });
  if (orders.some((order: any) => order?.status === "Paid" || order?.status === "Delivered")) warnings.push({ code: "historical_stock", path: "orders", message: "Historical paid orders must not automatically adjust stock because their past inventory effect is unknown." });
  warnings.push({ code: "live_freeze", path: "$", message: "A current export alone is not a safe cutover: freeze writes or capture and reconcile changes before switching." });
  return { preflightPassed: blockers.length === 0, counts, blockers, warnings };
}
