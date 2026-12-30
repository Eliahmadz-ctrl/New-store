import type { VercelRequest, VercelResponse } from "@vercel/node";
import { kv } from "./_lib/kv.js";
import { products as defaultProducts, iPhones as defaultPhones, expandDeliveryLocations, type DeliveryLocation } from "../src/data.js";
import { starterProductCosts, starterPhoneCosts } from "./_lib/starter-costs.js";
import { initialNotificationStates } from "./_lib/notifications.js";
import { isOwner, json } from "./_lib/security.js";
import { postgres } from "./_lib/postgres.js";
import { postgresBackend, readPostgresData } from "./_lib/postgres-app.js";

const PUBLIC_KEYS = ["products", "iphones", "settings", "deliveryLocations"];
const PRIVATE_KEYS = ["sales", "orders"];

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "GET") return json(res, 405, { error: "Method not allowed" });
  const authenticated = isOwner(req);
  // Old owner clients omit view and would treat a public, cost-scrubbed payload
  // as private data. Fail closed so they cannot overwrite costs with zeroes.
  if (authenticated && req.query?.view !== "owner" && req.query?.view !== "public") return json(res, 409, { error: "The owner dashboard was updated. Reload it before continuing." });
  const owner = req.query?.view === "owner" && authenticated;
  if (req.query?.view === "owner" && !owner) return json(res, 401, { error: "Owner authentication required" });
  res.setHeader("Cache-Control", "no-store");
  try {
    let data: Record<string, unknown>;
    if (postgresBackend()) data = await readPostgresData(postgres(), owner);
    else {
      const keys = owner ? [...PUBLIC_KEYS, ...PRIVATE_KEYS] : PUBLIC_KEYS;
      const entries = await Promise.all(keys.map(async (key) => [key, await kv.get<unknown>(key)] as const));
      data = {};
      for (const [key, value] of entries) if (value != null) data[key] = value;
    }
    if (Array.isArray(data.deliveryLocations)) data.deliveryLocations = expandDeliveryLocations(data.deliveryLocations as DeliveryLocation[]);
    if (owner && !data.products) data.products = defaultProducts.map(p => ({ ...p, ...starterProductCosts[p.id] }));
    if (owner && !data.iphones) data.iphones = defaultPhones.map(p => ({ ...p, ...starterPhoneCosts[p.id] }));
    if (owner) { const state = initialNotificationStates(); data.notificationsConfigured = { email: state.email === "pending", sms: state.sms === "pending" }; }
    // Keep purchase costs out of the public API response.
    if (!owner && Array.isArray(data.products)) data.products = data.products.map((p: any) => ({ ...p, unitCost: 0, shipping: 0 }));
    if (!owner && Array.isArray(data.iphones)) data.iphones = data.iphones.map((p: any) => ({ ...p, yuanPrice: 0, zmwPrice: 0, shipping: 0 }));
    return json(res, 200, data);
  } catch { return json(res, 503, { error: "Shared storage unavailable" }); }
}
