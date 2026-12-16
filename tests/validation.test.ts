import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validSharedData } from '../api/_lib/validate';
import { products, iPhones, settings, sales, defaultDeliveryLocations } from '../src/data';

test('starter documents and legacy phones can be saved without schema regressions', () => {
  for (const [key, value] of Object.entries({ products, iphones: iPhones, settings, sales, deliveryLocations: defaultDeliveryLocations })) {
    assert.equal(validSharedData(key, value), true, key);
  }
});
