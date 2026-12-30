import { test } from "node:test";
import assert from "node:assert/strict";
import { newCookie, isOwner, sameOrigin } from "../api/_lib/security";
import save from "../api/save-data";
import load from "../api/load-data";
import session from "../api/owner-session";
import orders from "../api/orders";
import images from "../api/images";

process.env.KV_REST_API_URL = "https://example.invalid";
process.env.KV_REST_API_TOKEN = "test-token";
process.env.OWNER_PASSWORD = "a".repeat(40);
process.env.OWNER_SESSION_SECRET = "b".repeat(40);
process.env.UPSTASH_DISABLE_TELEMETRY = "1";

const values: Record<string, unknown> = {
  products: [{ id: "one", name: "Hat", unitCost: 5, shipping: 4, unitPrice: 25, inStock: 4, variants: [{ color: "Black", stock: 4, image: "" }] }],
  iphones: [], deliveryLocations: [{ id: "pickup", name: "Pickup", fee: 0, province: "Pickup" }],
  sales: [{ id: "private-sale" }], orders: [{ id: "private-order", phone: "private" }],
};
const hits: Record<string, number> = {};
let simulateConcurrentOrder = false;
let failConcurrentReferenceLookup = false;
globalThis.fetch = (async (_url: any, init?: RequestInit) => {
  if (String(_url).includes("api.resend.com") || String(_url).includes("api.twilio.com")) return new Response(null, { status: 503 });
  const cmds = JSON.parse(String(init?.body));
  function run(cmd: any[]) {
    const [name, key, value] = cmd;
    switch (String(name).toLowerCase()) {
      case "get": {
        if (failConcurrentReferenceLookup && String(key).startsWith("order-retry:") && values[key]) {
          failConcurrentReferenceLookup = false;
          return { error: "Lookup unavailable" };
        }
        return { result: values[key] === undefined ? null : JSON.stringify(values[key]) };
      }
      case "incr": hits[key] = (hits[key] || 0) + 1; return { result: hits[key] };
      case "expire": return { result: 1 };
      case "set": try { values[key] = JSON.parse(value); } catch { values[key] = value; } return { result: "OK" };
      case "eval": {
        if (String(key).includes("INCR")) { const rateKey = cmd[3]; hits[rateKey] = (hits[rateKey] || 0) + 1; return { result: hits[rateKey] }; }
        if (String(key).includes("KEYS[2]")) {
          const [, , , ordersKey, retryKey, rawOrder, digest, metadata] = cmd;
          if (simulateConcurrentOrder) {
            simulateConcurrentOrder = false;
            const winner = { ...JSON.parse(rawOrder), id: "concurrent-winner" };
            values[ordersKey] = [winner, ...((values[ordersKey] as unknown[]) || [])];
            values[retryKey] = { digest, id: winner.id };
            return { result: 0 };
          }
          const saved = values[retryKey] as { digest: string } | undefined;
          if (saved) return { result: saved.digest === digest ? 0 : -1 };
          values[ordersKey] = [JSON.parse(rawOrder), ...((values[ordersKey] as unknown[]) || [])];
          values[retryKey] = JSON.parse(metadata); return { result: 1 };
        }
        if (String(key).includes("order.notifications")) {
          const [, , , ordersKey, id, notification] = cmd;
          const order = (values[ordersKey] as any[] || []).find(item => item.id === id);
          if (order) order.notifications = JSON.parse(notification);
          return { result: order ? 1 : 0 };
        }
        if (String(key).includes("order.status")) {
          const [, , , ordersKey, id, status] = cmd;
          const all = values[ordersKey] as any[] || [];
          const found = all.some(item => item.id === id);
          values[ordersKey] = status === "delete" ? all.filter(item => item.id !== id) : all.map(item => item.id === id ? { ...item, status } : item);
          return { result: found ? 1 : 0 };
        }
        throw new Error("Unexpected Lua script");
      }
      default: throw new Error(`Unexpected command: ${name}`);
    }
  }
  return new Response(JSON.stringify(Array.isArray(cmds[0]) ? cmds.map(run) : run(cmds)), { status: 200, headers: { "Content-Type": "application/json" } });
}) as typeof fetch;
function req(method: string, body?: unknown, cookie?: string, origin = "https://shop.example") {
  return { method, body, headers: { host: "shop.example", origin, cookie, "x-vercel-forwarded-for": "1.2.3.4" } } as any;
}
function response() {
  const r: any = { code: 200, headers: {}, body: undefined };
  r.status = (code: number) => { r.code = code; return r; };
  r.setHeader = (key: string, value: string) => { r.headers[key] = value; return r; };
  r.json = (value: unknown) => { r.body = value; return r; };
  r.send = (value: unknown) => { r.body = value; return r; };
  return r;
}

test("signed owner cookies reject tampering and expire", () => {
  const cookie = newCookie().split(";")[0];
  assert.equal(isOwner(req("GET", undefined, cookie)), true);
  assert.equal(isOwner(req("GET", undefined, cookie + "x")), false);
  assert.equal(isOwner(req("GET", undefined, "eliah_owner=1.invalid")), false);
  assert.equal(sameOrigin(req("POST", {}, cookie, "https://evil.example")), false);
});

test("owner login fails closed, limits guesses, and sets a secure cookie", async () => {
  let res = response(); await session(req("POST", { password: "wrong" }), res); assert.equal(res.code, 401);
  res = response(); await session(req("POST", { password: "a".repeat(40) }), res);
  assert.equal(res.code, 200); assert.match(res.headers["Set-Cookie"], /HttpOnly; Secure; SameSite=Strict/);
  res = response(); await session(req("POST", { password: "a".repeat(40) }, undefined, "https://evil.example"), res); assert.equal(res.code, 403);
  for (let i = 0; i < 8; i++) { res = response(); await session(req("POST", { password: "wrong" }), res); }
  res = response(); await session(req("POST", { password: "wrong" }), res); assert.equal(res.code, 429);
});

test("public data excludes private records and costs, writes require an owner", async () => {
  let res = response(); await load(req("GET"), res); assert.equal(res.code, 200);
  assert.equal(res.body.orders, undefined); assert.equal(res.body.sales, undefined); assert.equal(res.body.products[0].unitCost, 0);
  res = response(); await save(req("POST", { key: "products", value: [] }), res); assert.equal(res.code, 401);
  const cookie = newCookie().split(";")[0];
  res = response(); await load({ ...req("GET", undefined, cookie), query: { view: "owner" } }, res); assert.equal(res.body.orders[0].phone, "private"); assert.equal(res.body.products[0].unitCost, 5);
  res = response(); await save(req("POST", { key: "orders", value: [] }, cookie), res); assert.equal(res.code, 400);
  res = response(); await save(req("POST", { key: "products", value: [] }, cookie, "https://evil.example"), res); assert.equal(res.code, 403);
});

test("orders check server-side price, stock, delivery and owner-only edits", async () => {
  const order = { customerName: "Test", phone: "123", deliveryLocationId: "pickup", deliveryFee: 0, items: [{ id: "one", color: "Black", qty: 1, price: 25 }] };
  let res = response(); await orders(req("POST", order), res); assert.equal(res.code, 201);
  res = response(); await orders(req("POST", { ...order, items: [{ ...order.items[0], price: 1 }] }), res); assert.equal(res.code, 409);
  res = response(); await orders(req("POST", { ...order, items: [{ ...order.items[0], qty: 5 }] }), res); assert.equal(res.code, 409);
  res = response(); await orders(req("PATCH", { id: "private-order", status: "delete" }), res); assert.equal(res.code, 401);
  res = response(); await orders(req("PATCH", { id: "private-order", status: "delete" }, newCookie().split(";")[0]), res); assert.equal(res.code, 200);
});


test("expanded legacy delivery is available for orders and alert rejection does not reject a saved order", async () => {
  const prior = values.deliveryLocations;
  const keys = ["RESEND_API_KEY", "ORDER_EMAIL_FROM", "ORDER_EMAIL_TO", "TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER", "ORDER_SMS_TO"];
  const env = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  try {
    values.deliveryLocations = [{ id: "cb-kalulushi", name: "Kalulushi & Chambishi", fee: 35, province: "Copperbelt" }];
    keys.forEach(k => { process.env[k] = `test-${k}`; });
    let res = response(); await load(req("GET"), res);
    assert.deepEqual(res.body.deliveryLocations.map((v: any) => [v.name, v.fee]), [["Kalulushi", 35], ["Chambishi", 35]]);
    const order = { customerName: "Test", phone: "123", deliveryLocationId: "cb-kalulushi--chambishi", deliveryFee: 35, items: [{ id: "one", color: "Black", qty: 1, price: 25 }] };
    res = response(); await orders(req("POST", order), res); assert.equal(res.code, 201);
    res = response(); await orders(req("POST", { ...order, deliveryFee: 20 }), res); assert.equal(res.code, 409);
  } finally {
    values.deliveryLocations = prior;
    keys.forEach(k => { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; });
  }
});


test("large-photo storage accepts only owner uploads and serves validated images independently", async () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
  const data = `data:image/png;base64,${png.toString("base64")}`;
  const cookie = newCookie().split(";")[0];
  let res = response(); await images(req("POST", { image: data }), res); assert.equal(res.code, 401);
  res = response(); await images(req("POST", { image: data }, cookie, "https://evil.example"), res); assert.equal(res.code, 403);
  res = response(); await images(req("POST", { image: "data:image/png;base64,aGVsbG8=" }, cookie), res); assert.equal(res.code, 400);
  res = response(); await images(req("POST", { image: `data:image/png;base64,${Buffer.alloc(301 * 1024).toString("base64")}` }, cookie), res); assert.equal(res.code, 400);
  res = response(); await images(req("POST", { image: data }, cookie), res); assert.equal(res.code, 200);
  const id = res.body.url.split("=")[1];
  assert.match(id, /^[a-f0-9]{64}$/);
  const query = { ...req("GET"), query: { id } };
  res = response(); await images(query, res); assert.equal(res.code, 200);
  assert.equal(res.headers["Content-Type"], "image/png"); assert.deepEqual(res.body, png);
  assert.match(res.headers["Cache-Control"], /immutable/);
  res = response(); await images({ ...req("GET"), query: { id: "bad" } }, res); assert.equal(res.code, 400);
  res = response(); await images({ ...req("GET"), query: { id: "0".repeat(64) } }, res); assert.equal(res.code, 404);
});

test("owner writes reject invalid documents, negative values and unsafe image URLs", async () => {
  const cookie = newCookie().split(";")[0];
  const product = { id: "valid", name: "Hat", category: "Fashion", unitCost: 1, shipping: 1, unitPrice: 25, inStock: 1, description: "Hat", image: "https://example.com/photo.jpg", variants: [{ color: "Black", stock: 1, image: "" }] };
  let res = response(); await save(req("POST", { key: "products", value: {} }, cookie), res); assert.equal(res.code, 400);
  res = response(); await save(req("POST", { key: "products", value: [{ ...product, image: "javascript:alert(1)" }] }, cookie), res); assert.equal(res.code, 400);
  res = response(); await save(req("POST", { key: "products", value: [{ ...product, unitPrice: -1 }] }, cookie), res); assert.equal(res.code, 400);
  res = response(); await save(req("POST", { key: "deliveryLocations", value: [{ id: "x", name: "X", province: "X", fee: -5 }] }, cookie), res); assert.equal(res.code, 400);
  res = response(); await save(req("POST", { key: "products", value: [product] }, cookie), res); assert.equal(res.code, 200);
});

test("legacy duplicate variant names do not block other product saves or allow new duplicates", async () => {
  const cookie = newCookie().split(";")[0];
  const oldProducts = values.products;
  const legacy = { id: "durags", name: "Silk Durags", category: "Fashion", unitCost: 1, shipping: 0, unitPrice: 50, inStock: 4, variants: [{ color: "Khaki", stock: 2, image: "" }, { color: "Khaki", stock: 2, image: "" }] };
  const other = { id: "hat", name: "Hat", category: "Fashion", unitCost: 1, shipping: 0, unitPrice: 20, inStock: 1, variants: [{ color: "Black", stock: 1, image: "" }] };
  values.products = [legacy, other];
  try {
    let res = response(); await save(req("POST", { key: "products", value: [legacy, { ...other, unitPrice: 25 }] }, cookie), res); assert.equal(res.code, 200);
    res = response(); await save(req("POST", { key: "products", value: [{ ...legacy, variants: [...legacy.variants, { color: " KHAKI ", stock: 1, image: "" }] }, other] }, cookie), res); assert.equal(res.code, 400);
    res = response(); await save(req("POST", { key: "products", value: [legacy, { ...other, variants: [...other.variants, { color: "black", stock: 1, image: "" }] }] }, cookie), res); assert.equal(res.code, 400);
    res = response(); await save(req("POST", { key: "products", value: [legacy, { ...legacy, id: "copy" }, other] }, cookie), res); assert.equal(res.code, 400);
    res = response(); await save(req("POST", { key: "products", value: [legacy, { ...other, image: "javascript:alert(1)" }] }, cookie), res); assert.equal(res.code, 400);
    assert.equal((values.products as any[])[1].unitPrice, 25);
  } finally { values.products = oldProducts; }
});

test("public reads never disclose owner data even with an owner cookie", async () => {
  const cookie = newCookie().split(";")[0];
  let res = response(); await load({ ...req("GET", undefined, cookie), query: { view: "public" } }, res);
  assert.equal(res.body.orders, undefined);
  res = response(); await load(req("GET", undefined, cookie), res); assert.equal(res.code, 409);
  res = response(); await load({ ...req("GET"), query: { view: "owner" } }, res);
  assert.equal(res.code, 401);
});

test("order retry keys prevent duplicate orders, and changed payloads are rejected", async () => {
  const beforeProducts = values.products;
  const beforeOrders = values.orders;
  values.products = [{ id: "one", name: "Hat", unitPrice: 25, variants: [{ color: "Black", stock: 4 }] }];
  values.orders = [];
  const order = { idempotencyKey: "d338e43a-8f7c-4e74-9104-39655b81e512", customerName: "Test", phone: "123", deliveryLocationId: "pickup", deliveryFee: 0, items: [{ id: "one", color: "Black", qty: 1, price: 25 }] };
  try {
    let res = response(); await orders(req("POST", order), res); assert.equal(res.code, 201);
    const reference = res.body.orderId;
    assert.equal(reference, (values.orders as any[])[0].id);
    assert.match(reference, /^[0-9a-f-]{36}$/i);
    values.products = []; // a retry after a lost response must succeed even if stock changed
    res = response(); await orders(req("POST", order), res); assert.equal(res.code, 201);
    assert.equal(res.body.orderId, reference);
    assert.equal((values.orders as unknown[]).length, 1);
    // Older metadata may not include a reference, but the retry remains successful.
    const metadata = values[`order-retry:${order.idempotencyKey}`] as { digest: string; id?: string };
    delete metadata.id;
    res = response(); await orders(req("POST", order), res);
    assert.equal(res.code, 201);
    assert.equal(res.body.orderId, undefined);
    res = response(); await orders(req("POST", { ...order, phone: "999" }), res); assert.equal(res.code, 409);
    assert.equal((values.orders as unknown[]).length, 1);
  } finally { values.products = beforeProducts; values.orders = beforeOrders; }
});

test("concurrent duplicate checkout returns the stored order reference", async () => {
  const beforeProducts = values.products, beforeOrders = values.orders;
  values.products = [{ id: "one", name: "Hat", unitPrice: 25, variants: [{ color: "Black", stock: 4 }] }];
  values.orders = [];
  const order = { idempotencyKey: "a149e43a-8f7c-4e74-9104-39655b81e512", customerName: "Test", phone: "123", deliveryLocationId: "pickup", deliveryFee: 0, items: [{ id: "one", color: "Black", qty: 1, price: 25 }] };
  try {
    simulateConcurrentOrder = true;
    const res = response(); await orders(req("POST", order), res);
    assert.equal(res.code, 201);
    assert.equal(res.body.orderId, "concurrent-winner");
    assert.equal((values.orders as unknown[]).length, 1);
  } finally { simulateConcurrentOrder = false; values.products = beforeProducts; values.orders = beforeOrders; }
});

test("a failed reference lookup after a concurrent save does not reject the order", async () => {
  const beforeProducts = values.products, beforeOrders = values.orders;
  values.products = [{ id: "one", name: "Hat", unitPrice: 25, variants: [{ color: "Black", stock: 4 }] }];
  values.orders = [];
  const order = { idempotencyKey: "b149e43a-8f7c-4e74-9104-39655b81e512", customerName: "Test", phone: "123", deliveryLocationId: "pickup", deliveryFee: 0, items: [{ id: "one", color: "Black", qty: 1, price: 25 }] };
  try {
    simulateConcurrentOrder = true;
    failConcurrentReferenceLookup = true;
    const res = response(); await orders(req("POST", order), res);
    assert.equal(res.code, 201);
    assert.equal(res.body.orderId, undefined);
    assert.equal((values.orders as unknown[]).length, 1);
  } finally { simulateConcurrentOrder = false; failConcurrentReferenceLookup = false; values.products = beforeProducts; values.orders = beforeOrders; }
});

test('phone checkout uses saved colour stock and rejects duplicate items and negative delivery', async () => {
  const beforePhones = values.iphones, beforeLocations = values.deliveryLocations;
  values.iphones = [{ id: 'sample', name: 'iPhone', condition: 'NEW', total: 500, variants: [{ color: 'Blue', stock: 2, image: '' }] }];
  values.deliveryLocations = [{ id: 'pickup', name: 'Pickup', province: 'Pickup', fee: 0 }];
  const item = { id: 'iphone-product-sample', color: 'Blue', qty: 1, price: 500 };
  const order = { customerName: 'Test', phone: '123', deliveryLocationId: 'pickup', deliveryFee: 0, items: [item] };
  try {
    let res = response(); await orders(req('POST', order), res); assert.equal(res.code, 201);
    res = response(); await orders(req('POST', { ...order, items: [{ ...item, qty: 3 }] }), res); assert.equal(res.code, 409);
    res = response(); await orders(req('POST', { ...order, items: [item, item] }), res); assert.equal(res.code, 400);
    values.deliveryLocations = [{ id: 'pickup', name: 'Pickup', province: 'Pickup', fee: -10 }];
    res = response(); await orders(req('POST', { ...order, deliveryFee: -10 }), res); assert.equal(res.code, 409);
  } finally { values.iphones = beforePhones; values.deliveryLocations = beforeLocations; }
});
