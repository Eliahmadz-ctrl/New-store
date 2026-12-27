import { test } from "node:test";
import assert from "node:assert/strict";
import { externalizeSnapshotImages } from "../scripts/snapshot-assets.mjs";

test("embedded snapshot photos become deduplicated assets without modifying the original catalog", () => {
  const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 1, 2]);
  const photo = `data:image/png;base64,${bytes.toString("base64")}`;
  const original = { products: [{ image: photo, gallery: [{ url: photo }, { url: "https://example.test/a.jpg" }], variants: [{ image: photo }] }], settings: { heroImage: photo } };
  const files = new Map<string, Buffer>();
  const result = externalizeSnapshotImages(original, (name, data) => files.set(name, data));
  assert.equal(files.size, 1);
  const [path, content] = [...files][0];
  assert.match(path, /^assets\/snapshot-[a-f0-9]{64}\.png$/);
  assert.deepEqual(content, bytes);
  assert.equal(result.products[0].image, `/${path}`);
  assert.equal(result.products[0].gallery[0].url, `/${path}`);
  assert.equal(result.products[0].gallery[1].url, "https://example.test/a.jpg");
  assert.equal(result.settings.heroImage, `/${path}`);
  assert.equal(original.products[0].image, photo);
});

test("snapshot asset conversion leaves unsupported or malformed values untouched", () => {
  const input = ["data:image/svg+xml;base64,YQ==", "data:image/png;base64,not*base64", "/api/images?id=abc", 42, null];
  assert.deepEqual(externalizeSnapshotImages(input, () => assert.fail("should not emit")), input);
});
