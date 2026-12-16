import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Redis } from '@upstash/redis';
import { products, phones } from '../scripts/catalog-copy.mjs';
import { applyCatalogCopy, updateDescriptions } from '../scripts/apply-catalog-copy.mjs';

function fixture(changes: typeof products) {
  return changes.map(({ id, name, previous }) => ({ id, name, description: previous, details: 'Preserve my details', unitPrice: 99, gallery: [{ url: 'keep-me' }] }));
}

test('description update is specific to each reviewed item and preserves other fields', () => {
  const before = fixture(products);
  const after = updateDescriptions(before, products);
  assert.equal(products.length, 16); assert.equal(phones.length, 2);
  assert.equal(new Set(products.map(p => p.description)).size, products.length);
  after.forEach((item, i) => assert.deepEqual(item, { ...before[i], description: products[i].description }));
  assert.throws(() => updateDescriptions([{ ...before[0], description: 'Edited by owner' }, ...before.slice(1)], products), /No descriptions were written/);
  assert.equal(before[0].description, products[0].previous);
});

test('migration compares both original documents and never overwrites an intervening edit', async () => {
  const rawProducts = JSON.stringify(fixture(products));
  const rawPhones = JSON.stringify(fixture(phones));
  let marker: string | null = null, writes = 0, calls = 0;
  const client = {
    async get(key: string) { return key === 'products' ? rawProducts : key === 'iphones' ? rawPhones : marker; },
    async eval(_script: string, keys: string[], args: string[]) {
      assert.deepEqual(keys.slice(0, 2), ['products', 'iphones']);
      assert.equal(args[0], rawProducts); assert.equal(args[1], rawPhones);
      calls++;
      if (calls === 1) return 0; // concurrent owner edit: retry, not overwrite
      writes++;
      assert.equal(JSON.parse(args[2])[0].description, products[0].description);
      marker = 'done'; return 1;
    },
  };
  assert.equal(await applyCatalogCopy(client), 'updated');
  assert.equal(calls, 2); assert.equal(writes, 1);
  assert.equal(await applyCatalogCopy(client), 'already applied');
  assert.equal(writes, 1);
});

test('upstash client sends raw catalogue strings to the atomic script', async () => {
  const original = globalThis.fetch;
  const requests: any[] = [];
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const request = JSON.parse(String(init?.body));
    requests.push(request);
    return Response.json(Array.isArray(request[0]) ? request.map(() => ({ result: 1 })) : { result: 1 });
  }) as typeof fetch;
  try {
    const client = new Redis({ url: 'https://example.invalid', token: 'test', automaticDeserialization: false });
    const raw = JSON.stringify([{ id: 'one', description: 'Original' }]);
    await client.eval('return 1', ['products'], [raw]);
    const command = Array.isArray(requests[0][0]) ? requests[0][0] : requests[0];
    assert.equal(command[3], 'products');
    assert.equal(command[4], raw);
  } finally { globalThis.fetch = original; }
});
