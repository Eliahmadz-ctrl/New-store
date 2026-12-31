import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequestId } from "../src/lib/requestId";

const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, "crypto");
function setCrypto(value: unknown) { Object.defineProperty(globalThis, "crypto", { value, configurable: true }); }
function restoreCrypto() {
  if (originalCrypto) Object.defineProperty(globalThis, "crypto", originalCrypto);
  else Reflect.deleteProperty(globalThis, "crypto");
}

test("request IDs support secure browsers without randomUUID", () => {
  try {
    setCrypto({ getRandomValues: (bytes: Uint8Array) => { bytes.fill(255); return bytes; } });
    assert.equal(createRequestId(), "ffffffff-ffff-4fff-bfff-ffffffffffff");
  } finally { restoreCrypto(); }
});

test("request IDs fail closed without secure randomness", () => {
  try {
    setCrypto(undefined);
    assert.throws(() => createRequestId(), /secure request IDs/i);
  } finally { restoreCrypto(); }
});
