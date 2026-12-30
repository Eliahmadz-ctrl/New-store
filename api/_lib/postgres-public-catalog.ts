import { readStagedOwnerCatalog, type DatabaseQuery } from "./postgres-store.js";

// Staging-only projection. This module is not connected to an HTTP handler or
// the live store. New owner fields must not become public by default.
const productFields = ["id", "name", "category", "unitPrice", "image", "inStock", "description", "details", "badge", "galleryCustomized"] as const;
const phoneFields = ["id", "name", "condition", "total", "image", "description", "details", "galleryCustomized"] as const;

function projectItem(item: Record<string, unknown>, fields: readonly string[]) {
  const result: Record<string, unknown> = {};
  for (const key of fields) {
    const value = item[key];
    // Only primitive values can cross this boundary. Nested objects in an
    // unexpected owner field must never be copied into a public response.
    if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") result[key] = value;
  }
  if (Array.isArray(item.gallery)) {
    result.gallery = item.gallery.map((value: unknown) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid staged gallery");
      const media = value as Record<string, unknown>;
      if ((media.type !== "image" && media.type !== "video") || typeof media.url !== "string") throw new Error("Invalid staged gallery");
      return { type: media.type, url: media.url, ...(typeof media.example === "boolean" ? { example: media.example } : {}) };
    });
  }
  if (!Array.isArray(item.variants)) throw new Error("Invalid staged variants");
  result.variants = item.variants.map((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid staged variant");
    const variant = value as Record<string, unknown>;
    if (typeof variant.color !== "string" || typeof variant.image !== "string" || typeof variant.stock !== "number" || !Number.isInteger(variant.stock) || variant.stock < 0) throw new Error("Invalid staged variant");
    return { color: variant.color, image: variant.image, stock: variant.stock };
  });
  return result;
}

/** Public catalog projection with normalized stock; never includes owner costs. */
export async function readStagedPublicCatalog(db: DatabaseQuery): Promise<{ products: Record<string, unknown>[]; iPhones: Record<string, unknown>[] }> {
  const owner = await readStagedOwnerCatalog(db);
  return {
    products: owner.products.map(item => ({ ...projectItem(item, productFields), unitCost: 0, shipping: 0 })),
    iPhones: owner.iPhones.map(item => ({ ...projectItem(item, phoneFields), yuanPrice: 0, zmwPrice: 0, shipping: 0 })),
  };
}
