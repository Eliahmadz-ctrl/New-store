import type { CustomerOrder } from "../data";

export type CartSelection = { id: string; color: string; qty: number; unitPrice?: number };
export type OrderReceipt = {
  reference: string;
  createdAt: string;
  items: { name: string; color: string; qty: number; price: number }[];
  deliveryFee: number;
  total: number;
};
export type PendingOrder = { order: CustomerOrder; key: string; startedAt: number };
const CART = "eliah:customer-cart:v1";
const RECEIPTS = "eliah:customer-receipts:v1";
const PENDING = "eliah:pending-order:v1";
const PENDING_MARKER = "eliah:pending-order-marker:v1";

function read(storage: Storage, key: string): unknown {
  try { return JSON.parse(storage.getItem(key) || "null"); } catch { return null; }
}
function write(storage: Storage, key: string, value: unknown): boolean {
  try { storage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function remove(storage: Storage, key: string): void { try { storage.removeItem(key); } catch { /* storage may be disabled */ } }

export function readCart(storage: Storage): CartSelection[] {
  const value = read(storage, CART);
  if (!Array.isArray(value)) return [];
  return value.slice(0, 50).filter((v): v is CartSelection => v && typeof v.id === "string" && typeof v.color === "string" && Number.isInteger(v.qty) && v.qty > 0 && v.qty <= 100 && (v.unitPrice === undefined || (typeof v.unitPrice === "number" && Number.isFinite(v.unitPrice) && v.unitPrice >= 0)));
}
export function writeCart(storage: Storage, items: CartSelection[]): boolean { return write(storage, CART, items); }
export function clearCart(storage: Storage): void { remove(storage, CART); }
export function readReceipts(storage: Storage): OrderReceipt[] {
  const value = read(storage, RECEIPTS);
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is OrderReceipt => v && typeof v.reference === "string" && typeof v.createdAt === "string" && typeof v.total === "number" && Number.isFinite(v.total) && typeof v.deliveryFee === "number" && Number.isFinite(v.deliveryFee) && Array.isArray(v.items) && v.items.every((item: any) => item && typeof item.name === "string" && typeof item.color === "string" && Number.isInteger(item.qty) && item.qty > 0 && typeof item.price === "number" && Number.isFinite(item.price)));
}
export function writeReceipts(storage: Storage, receipts: OrderReceipt[]): boolean { return write(storage, RECEIPTS, receipts); }
export function readPending(storage: Storage): PendingOrder | null {
  const value = read(storage, PENDING) as PendingOrder | null;
  if (!value || typeof value.key !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.key) || !Number.isFinite(value.startedAt) || !value.order || !Array.isArray(value.order.items) || !value.order.items.length || typeof value.order.customerName !== "string" || typeof value.order.phone !== "string") return null;
  return value;
}
export function writePending(storage: Storage, pending: PendingOrder): boolean { return write(storage, PENDING, pending); }
export function clearPending(storage: Storage): void { remove(storage, PENDING); }
// A marker contains no customer details. If the tab was closed before an
// uncertain outcome resolved, warn rather than silently creating a new order.
export function hasPendingMarker(storage: Storage): boolean { return read(storage, PENDING_MARKER) === true; }
export function writePendingMarker(storage: Storage): boolean { return write(storage, PENDING_MARKER, true); }
export function clearPendingMarker(storage: Storage): void { remove(storage, PENDING_MARKER); }
export function receiptFromOrder(order: CustomerOrder, reference: string): OrderReceipt {
  return { reference, createdAt: order.createdAt, total: order.total, deliveryFee: order.deliveryFee ?? 0,
    items: order.items.map(({ name, color, qty, price }) => ({ name, color, qty, price })) };
}
