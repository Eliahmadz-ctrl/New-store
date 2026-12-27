import { createHash } from "node:crypto";

// Snapshot data is already restricted to public fields. Move embedded photos
// out of the initial JavaScript into immutable build assets, without changing
// the saved catalog. Shared values are emitted only once.
export function externalizeSnapshotImages(snapshot, emit) {
  const emitted = new Set();
  const extensions = { jpeg: "jpg", png: "png", webp: "webp", gif: "gif" };
  function visit(value) {
    if (typeof value === "string") {
      const match = /^data:image\/(jpeg|png|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
      if (!match) return value;
      const bytes = Buffer.from(match[2], "base64");
      if (!bytes.length || bytes.toString("base64") !== match[2]) return value;
      const hash = createHash("sha256").update(match[1]).update(bytes).digest("hex");
      const fileName = `assets/snapshot-${hash}.${extensions[match[1]]}`;
      if (!emitted.has(fileName)) { emit(fileName, bytes); emitted.add(fileName); }
      return `/${fileName}`;
    }
    if (Array.isArray(value)) return value.map(visit);
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, visit(item)]));
    return value;
  }
  return visit(snapshot);
}
