import { createHash } from "node:crypto";
import type { DatabaseQuery } from "./postgres-store.js";

const MAX_IMAGE_BYTES = 300 * 1024;
const ID = /^[a-f0-9]{64}$/;

/** Parse the format used by the existing Redis image endpoint. */
export function decodeStoredImage(value: unknown): { bytes: Buffer; type: string; id: string } | undefined {
  if (typeof value !== "string" || value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64) return;
  const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if (!match) return;
  const bytes = Buffer.from(match[2], "base64"), type = match[1];
  if (!bytes.length || bytes.length > MAX_IMAGE_BYTES || bytes.toString("base64") !== match[2]) return;
  const valid = type === "jpeg" ? bytes.length >= 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
    : type === "png" ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    : type === "webp" ? bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP"
    : bytes.subarray(0, 6).toString() === "GIF87a" || bytes.subarray(0, 6).toString() === "GIF89a";
  if (!valid) return;
  return { bytes, type, id: createHash("sha256").update(type).update(bytes).digest("hex") };
}

/** Copy without overwriting an existing object. Never returns image contents. */
export async function copyImageToPostgres(db: DatabaseQuery, id: string, stored: unknown): Promise<void> {
  const image = decodeStoredImage(stored);
  if (!ID.test(id) || !image || image.id !== id) throw new Error("Missing or invalid source image");
  await db.query("INSERT INTO eliah_store.images(id,content_type,data) VALUES ($1,$2,$3) ON CONFLICT (id) DO NOTHING", [id, `image/${image.type}`, image.bytes]);
  const row = (await db.query("SELECT content_type,data FROM eliah_store.images WHERE id=$1", [id])).rows[0];
  if (!row || row.content_type !== `image/${image.type}` || !Buffer.from(row.data).equals(image.bytes)) throw new Error("Image copy failed");
}

/** Serve only valid, content-addressed data, without returning server credentials. */
export async function readPostgresImage(db: DatabaseQuery, id: string): Promise<{ bytes: Buffer; type: string } | undefined> {
  if (!ID.test(id)) return;
  const row = (await db.query("SELECT content_type,data FROM eliah_store.images WHERE id=$1", [id])).rows[0];
  if (!row || typeof row.content_type !== "string" || !Buffer.isBuffer(row.data)) return;
  const data = `data:${row.content_type};base64,${row.data.toString("base64")}`;
  const image = decodeStoredImage(data);
  if (!image || image.id !== id) return;
  return { bytes: image.bytes, type: image.type };
}
