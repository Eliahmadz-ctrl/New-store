import { variantNamesAllowed } from "../../src/lib/variantNames.js";

// Validate before replacing an entire shared document. Existing image uploads
// may be referenced by a content-addressed URL or legacy image data URLs.
const record = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown, max = 10000) => typeof v === "string" && v.length <= max;
const amount = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1_000_000_000;
const optionalText = (v: unknown) => v === undefined || text(v);
const mediaUrl = (v: unknown) => {
  if (v === undefined || v === "") return true;
  if (!text(v, 410_000)) return false;
  const s = v as string;
  if (/^\/api\/images\?id=[a-f0-9]{64}$/.test(s) || /^\/examples\/(fashion|beauty|accessories|electronics|footwear|phones)\.jpg$/.test(s)) return true;
  if (/^data:image\/(jpeg|png|webp|gif);base64,[a-z0-9+/]+={0,2}$/i.test(s)) return true;
  try { const u = new URL(s); return ["http:", "https:"].includes(u.protocol) && !!u.hostname && !u.username && !u.password; } catch { return false; }
};
const gallery = (v: unknown) => v === undefined || (Array.isArray(v) && v.length <= 100 && v.every(item => record(item) && ["image", "video"].includes(item.type) && mediaUrl(item.url) && item.url !== ""));
const uniqueIds = (items: Record<string, any>[]) => new Set(items.map(x => x.id)).size === items.length;
const product = (p: unknown, previous?: unknown) => record(p) && text(p.id, 200) && !!p.id && text(p.name, 500) && text(p.category, 200) && amount(p.unitCost) && amount(p.shipping) && amount(p.unitPrice) && amount(p.inStock) && mediaUrl(p.image) && optionalText(p.description) && gallery(p.gallery) && Array.isArray(p.variants) && p.variants.length <= 100 && p.variants.every((v: unknown) => record(v) && text(v.color, 200) && !!v.color.trim() && amount(v.stock) && Number.isInteger(v.stock) && mediaUrl(v.image)) && variantNamesAllowed(p.variants, record(previous) ? previous.variants : undefined);
const phone = (p: unknown) => record(p) && text(p.id, 200) && !!p.id && text(p.name, 500) && ["NEW", "99%"].includes(p.condition) && amount(p.yuanPrice) && amount(p.zmwPrice) && amount(p.shipping) && amount(p.total) && mediaUrl(p.image) && gallery(p.gallery) && (p.variants === undefined || (Array.isArray(p.variants) && p.variants.length <= 100 && p.variants.every((v: unknown) => record(v) && text(v.color, 200) && !!v.color.trim() && amount(v.stock) && Number.isInteger(v.stock) && mediaUrl(v.image)) && new Set(p.variants.map((v: Record<string, any>) => v.color.trim().toLowerCase())).size === p.variants.length));
const location = (v: unknown) => record(v) && text(v.id, 200) && !!v.id && text(v.name, 500) && amount(v.fee) && text(v.province, 200);
const social = (v: unknown) => {
  if (!text(v, 2048)) return false;
  const s = (v as string).trim();
  if (!s) return true;
  if (!s.includes(":")) return /^[\w@.\-/]+$/.test(s);
  try { const u = new URL(s); return ["https:", "http:"].includes(u.protocol) && !!u.hostname && !u.username && !u.password; } catch { return false; }
};
const settings = (s: unknown) => record(s) && Object.entries(s).every(([, v]) => text(v, 410_000)) && mediaUrl(s.heroImage) && mediaUrl(s.aboutImage) && social(s.instagram) && social(s.facebook);
const sale = (s: unknown) => record(s) && text(s.id, 200) && !!s.id && amount(s.discount) && Array.isArray(s.items) && s.items.length <= 100 && s.items.every((i: unknown) => record(i) && text(i.id, 200) && text(i.name, 500) && amount(i.qty) && Number.isInteger(i.qty) && i.qty > 0 && amount(i.price) && amount(i.cost));
export function validSharedData(key: string, value: unknown, previousProducts?: unknown): boolean {
  try {
    const serialized = JSON.stringify(value);
    if (!serialized || Buffer.byteLength(serialized, "utf8") > 3_500_000) return false;
    if (key === "settings") return settings(value);
    if (!Array.isArray(value) || value.length > 5000 || !value.every(record) || !uniqueIds(value)) return false;
    if (key === "products") {
      const previous = new Map<string, unknown>();
      if (Array.isArray(previousProducts)) for (const item of previousProducts) {
        if (record(item) && typeof item.id === "string") previous.set(item.id, item);
      }
      return value.every(item => product(item, previous.get(item.id)));
    }
    if (key === "iphones") return value.every(phone);
    if (key === "deliveryLocations") return value.every(location);
    if (key === "sales") return value.every(sale);
    return false;
  } catch { return false; }
}
