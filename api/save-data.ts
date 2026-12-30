import type { VercelRequest, VercelResponse } from "@vercel/node";
import { kv } from "./_lib/kv.js";
import { validSharedData } from "./_lib/validate.js";
import { isOwner, json, sameOrigin } from "./_lib/security.js";
import { postgres } from "./_lib/postgres.js";
import { postgresBackend, savePostgresData } from "./_lib/postgres-app.js";
const ALLOWED = new Set(["products", "iphones", "settings", "sales", "deliveryLocations"]);
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST") return json(res, 405, { error: "Method not allowed" });
  if (process.env.ELIAH_MIGRATION_FREEZE === "true") return json(res, 503, { error: "Store updates are temporarily paused for migration. Please try again shortly." });
  if (!sameOrigin(req)) return json(res, 403, { error: "Invalid origin" });
  if (!isOwner(req)) return json(res, 401, { error: "Owner authentication required" });
  const { key, value } = req.body || {};
  if (typeof key !== "string" || !ALLOWED.has(key)) return json(res, 400, { error: "Invalid data" });
  try {
    if (postgresBackend()) {
      const saved = await savePostgresData(postgres(), key, value, req.body?.inventoryRevision);
      return json(res, saved ? 200 : 409, saved ? { ok: true } : { error: "Data changed, is invalid, or a paid order depends on this variant. Export unsaved changes and reload." });
    }
    if (!validSharedData(key, value)) {
      // Only consult storage when duplicate product variants are the sole
      // validation issue; do not permit new duplicates or relax other checks.
      if (key !== "products" || !validSharedData(key, value, value) || !validSharedData(key, value, await kv.get("products"))) {
        return json(res, 400, { error: "Invalid data" });
      }
    }
    await kv.set(key, value); return json(res, 200, { ok: true });
  } catch { return json(res, 503, { error: "Shared storage unavailable" }); }
}
