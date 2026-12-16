import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, createOrder, loadAllBlobs } from '../src/lib/blobsClient';

test('catalogue reload bypasses cache and order conflicts preserve HTTP status', async () => {
  const original = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return String(url).endsWith('load-data')
      ? Response.json({ products: [] })
      : Response.json({ error: 'Price or stock changed. Refresh and try again.' }, { status: 409 });
  }) as typeof fetch;
  try {
    assert.deepEqual(await loadAllBlobs(), { products: [] });
    assert.equal(calls[0].init?.cache, 'no-store');
    assert.ok(calls[0].init?.signal);
    await assert.rejects(createOrder({}), error => error instanceof ApiError && error.status === 409);
  } finally { globalThis.fetch = original; }
});
