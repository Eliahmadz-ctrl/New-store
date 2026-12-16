import { test } from 'node:test';
import assert from 'node:assert/strict';
import { productUpdates, phoneUpdates, updateCopy } from '../scripts/product-copy.mjs';
import { applyProductCopy } from '../scripts/apply-product-copy.mjs';

const fixtures = (updates: string[][]) => updates.map(([id, name, description, details]) => ({ id, name, description, details, unitPrice: 42, variants: [], gallery: [{ type: 'image', url: '/image' }] }));
function fakeClient() {
  const data = new Map<string, string>([['products', JSON.stringify(fixtures(productUpdates))], ['iphones', JSON.stringify(fixtures(phoneUpdates))]]);
  return {
    data, attempts: 0, interfere: false,
    async get(key: string) { return data.get(key) ?? null; },
    async eval(_script: string, keys: string[], args: string[]) {
      this.attempts++;
      if (data.has(keys[2])) return 2;
      if (this.interfere) { this.interfere = false; const item = JSON.parse(data.get('products')!); item[0].unitPrice = 99; data.set('products', JSON.stringify(item)); }
      if (data.get(keys[0]) !== args[0] || data.get(keys[1]) !== args[1]) return 0;
      data.set(keys[0], args[2]); data.set(keys[1], args[3]); data.set(keys[2], 'done'); return 1;
    },
  };
}

test('new descriptions cover every known product without changing other data', () => {
  const items = fixtures(productUpdates);
  const result = updateCopy(items, productUpdates);
  assert.equal(result.length, 16);
  assert.equal(phoneUpdates.length, 2);
  for (let i = 0; i < items.length; i++) {
    assert.notEqual(result[i].description, items[i].description);
    assert.ok(result[i].details);
    assert.deepEqual(result[i].variants, []);
    assert.deepEqual(result[i].gallery, items[i].gallery);
    assert.equal(result[i].unitPrice, 42);
  }
  assert.match(result.find((item: any) => item.name === 'Casio Watches')!.description, /watch/i);
});

test('catalogue changes are atomic, retry on concurrent edits, and never repeat', async () => {
  const client = fakeClient(); client.interfere = true;
  assert.equal(await applyProductCopy(client), 'updated');
  assert.equal(client.attempts, 2);
  assert.equal(JSON.parse(client.data.get('products')!)[0].unitPrice, 99);
  assert.equal(await applyProductCopy(client), 'already applied');
  assert.equal(client.attempts, 2);
});

test('changed or missing copy aborts without writing any data', async () => {
  const client = fakeClient();
  const products = JSON.parse(client.data.get('products')!);
  products[0].description = 'An owner edit';
  client.data.set('products', JSON.stringify(products));
  const before = new Map(client.data);
  await assert.rejects(applyProductCopy(client), /No product data was updated/);
  assert.deepEqual(client.data, before);
  assert.equal(client.attempts, 0);
});
