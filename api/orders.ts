import type { VercelRequest, VercelResponse } from "@vercel/node";
import { kv } from "./_lib/kv.js";
import { createHash, randomUUID } from "node:crypto";
import { products as defaultProducts, iPhones as defaultPhones, defaultDeliveryLocations, expandDeliveryLocations, getVariants, phoneVariants, LEGACY_IPHONE_PRODUCT_ID, type Product, type IPhoneModel, type DeliveryLocation } from "../src/data.js";
import { isOwner, json, rateLimit, sameOrigin } from "./_lib/security.js";
import { initialNotificationStates, sendOrderNotifications } from "./_lib/notifications.js";

// One atomic operation, so a dashboard status edit cannot erase a concurrent order.
export const INSERT = `local saved=redis.call('GET', KEYS[2]); if saved then local item=cjson.decode(saved); if item.digest == ARGV[2] then return 0 else return -1 end end; local raw=redis.call('GET', KEYS[1]); local orders={}; if raw then orders=cjson.decode(raw) end; table.insert(orders, 1, cjson.decode(ARGV[1])); redis.call('SET', KEYS[1], cjson.encode(orders)); redis.call('SET', KEYS[2], ARGV[3], 'EX', 604800); return 1`;
export const EDIT = `local raw=redis.call('GET', KEYS[1]); if not raw then return 0 end; local orders=cjson.decode(raw); local out={}; local found=0; for _,order in ipairs(orders) do if order.id == ARGV[1] then found=1; if ARGV[2] ~= 'delete' then order.status=ARGV[2]; table.insert(out,order) end else table.insert(out,order) end end; if #out == 0 then redis.call('SET',KEYS[1],'[]') else redis.call('SET',KEYS[1],cjson.encode(out)) end; return found`;
export const UPDATE_NOTIFICATIONS = `local raw=redis.call('GET', KEYS[1]); if not raw then return 0 end; local orders=cjson.decode(raw); for _,order in ipairs(orders) do if order.id == ARGV[1] then order.notifications=cjson.decode(ARGV[2]); redis.call('SET',KEYS[1],cjson.encode(orders)); return 1 end end; return 0`;
const text = (v: unknown, n: number) => typeof v === "string" ? v.trim().slice(0, n) : "";
export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== "POST" && req.method !== "PATCH") return json(res, 405, { error: "Method not allowed" });
  if (!sameOrigin(req)) return json(res, 403, { error: "Invalid origin" });
  try {
    if (req.method === "PATCH") {
      if (!isOwner(req)) return json(res, 401, { error: "Owner authentication required" });
      const { id, status } = req.body || {};
      if (typeof id !== "string" || id.length > 100 || !["New", "Contacted", "Paid", "Delivered", "Cancelled", "delete"].includes(status)) return json(res, 400, { error: "Invalid update" });
      const found = await kv.eval(EDIT, ["orders"], [id, status]);
      return json(res, found ? 200 : 404, found ? { ok: true } : { error: "Order not found" });
    }
    const o = req.body;
    if (!o || !text(o.customerName, 100) || !text(o.phone, 40) || !Array.isArray(o.items) || !o.items.length || o.items.length > 50) return json(res, 400, { error: "Name, phone and order items are required" });
    if (o.idempotencyKey !== undefined && (typeof o.idempotencyKey !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(o.idempotencyKey))) return json(res, 400, { error: "Invalid order retry key" });
    const key = `order-retry:${o.idempotencyKey || randomUUID()}`;
    const digest = createHash("sha256").update(JSON.stringify([text(o.customerName, 100), text(o.phone, 40), text(o.email, 200), text(o.note, 1000), o.deliveryLocationId, o.deliveryFee, o.items.map((i: any) => [i?.id, i?.color, i?.qty, i?.price])])).digest("hex");
    if (o.idempotencyKey) {
      const saved = await kv.get<{ digest: string; id?: string }>(key);
      if (saved) return saved.digest === digest ? json(res, 201, { ok: true, orderId: saved.id }) : json(res, 409, { error: "Order details changed. Please try again." });
    }
    if (!(await rateLimit(req, "order", 20, 3600))) return json(res, 429, { error: "Too many orders. Try again later." });
    const [storedProducts, storedPhones, storedLocations] = await Promise.all([
      kv.get<Product[]>("products"), kv.get<IPhoneModel[]>("iphones"), kv.get<DeliveryLocation[]>("deliveryLocations")
    ]);
    const products = storedProducts ?? defaultProducts;
    const phones = storedPhones ?? defaultPhones;
    const locations = storedLocations ? expandDeliveryLocations(storedLocations) : defaultDeliveryLocations;
    const location = locations.find(l => l.id === o.deliveryLocationId);
    if (!location || !Number.isFinite(location.fee) || location.fee < 0 || location.fee !== o.deliveryFee) return json(res, 409, { error: "Delivery options changed. Refresh and try again." });
    const items: { id: string; name: string; color: string; qty: number; price: number }[] = [];
    const seen = new Set<string>();
    for (const item of o.items) {
      if (!item || typeof item.id !== "string" || typeof item.color !== "string" || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 100) return json(res, 400, { error: "Invalid order items" });
      const unique = `${item.id}:${item.color}`;
      if (seen.has(unique)) return json(res, 400, { error: "Duplicate order items" });
      seen.add(unique);
      const phone = phones.find(p => `iphone-product-${p.id}` === item.id);
      const product = products.find(p => p.id === item.id && p.id !== LEGACY_IPHONE_PRODUCT_ID);
      let name: string, price: number, stock: number;
      if (phone) {
        name = `${phone.name} ${phone.condition}`; price = phone.total;
        stock = phoneVariants(phone).find(v => v.color === item.color)?.stock ?? 0;
      } else if (product) {
        name = product.name; price = product.unitPrice;
        stock = getVariants(product).find(v => v.color === item.color)?.stock ?? 0;
      } else return json(res, 409, { error: "An item is no longer available. Refresh and try again." });
      if (!Number.isFinite(price) || price < 0 || item.price !== price || item.qty > stock) return json(res, 409, { error: "Price or stock changed. Refresh and try again." });
      items.push({ id: item.id, name, color: item.color, qty: item.qty, price });
    }
    const notifications = initialNotificationStates();
    const order = { id: randomUUID(), notifications, customerName: text(o.customerName, 100), phone: text(o.phone, 40), email: text(o.email, 200), deliveryArea: location.name, note: text(o.note, 1000), createdAt: new Date().toISOString(), status: "New", items, deliveryLocationName: location.name, deliveryLocationId: location.id, deliveryFee: location.fee, total: items.reduce((sum, i) => sum + i.qty * i.price, location.fee) };
    const inserted = await kv.eval<string[], number>(INSERT, ["orders", key], [JSON.stringify(order), digest, JSON.stringify({ digest, id: order.id })]);
    if (inserted === 0) {
      // A concurrent identical request won the insert. Return its reference,
      // never the ID generated by this request, which was not saved.
      // The insert script already confirmed an identical order was saved. A
      // failed follow-up lookup must not turn that success into a failed order.
      try {
        const saved = await kv.get<{ id?: string }>(key);
        return json(res, 201, { ok: true, orderId: saved?.id });
      } catch {
        return json(res, 201, { ok: true });
      }
    }
    if (inserted !== 1) return json(res, 409, { error: "Order details changed. Please try again." });
    // Once saved, a provider failure must not cause the customer to retry and
    // accidentally create another order. Record the outcome for the owner.
    try {
      const result = await sendOrderNotifications(order, notifications);
      await kv.eval(UPDATE_NOTIFICATIONS, ["orders"], [order.id, JSON.stringify(result)]);
      if (["failed", "unknown"].includes(result.email) || ["failed", "unknown"].includes(result.sms)) console.error("Order notification provider failed");
    } catch { console.error("Could not record order notification status"); }
    return json(res, 201, { ok: true, orderId: order.id });
  } catch { return json(res, 503, { error: "Orders are temporarily unavailable" }); }
}
