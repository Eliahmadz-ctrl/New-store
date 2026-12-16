import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicSnapshot } from '../src/lib/storefrontSnapshot.mjs';

test('snapshot contains only public storefront fields, including galleries and variants', () => {
  const snapshot = publicSnapshot({
    products: [{ id: 'one', name: 'One', unitPrice: 15, unitCost: 7, shipping: 4, internal: 'secret',
      variants: [{ color: 'Black', stock: 2, image: '/one.jpg', cost: 123 }], gallery: [{ type: 'image', url: '/one.jpg', internal: 'secret' }] }],
    iphones: [{ id: 'p', name: 'Phone', total: 400, yuanPrice: 50, zmwPrice: 300, shipping: 50, internal: 'secret' }],
    settings: { businessName: 'Store', ownerPassword: 'secret' },
    deliveryLocations: [{ id: 'pickup', name: 'Pickup', fee: 0, internal: 'secret' }],
    orders: [{ customerName: 'secret' }], sales: [{ cost: 'secret' }],
  });
  const json = JSON.stringify(snapshot);
  assert.doesNotMatch(json, /secret|ownerPassword|"cost":123/);
  assert.match(json, /"unitCost":0/);
  assert.match(json, /"yuanPrice":0/);
  assert.match(json, /"color":"Black"/);
  assert.ok(json.includes('"url":"/one.jpg"'));
  assert.throws(() => publicSnapshot({ products: [] }), /incomplete/);
});
