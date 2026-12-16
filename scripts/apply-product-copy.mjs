import { createClient } from '@vercel/kv';
import { productUpdates, phoneUpdates, updateCopy } from './product-copy.mjs';

const marker = 'migration:product-copy:2026-12-16-v1';
const swap = `
  if redis.call('GET', KEYS[3]) then return 2 end
  if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[2] then return 0 end
  redis.call('SET', KEYS[1], ARGV[3])
  redis.call('SET', KEYS[2], ARGV[4])
  redis.call('SET', KEYS[3], 'done')
  return 1`;

// Atomic compare-and-swap avoids overwriting an owner edit or an order-related
// catalogue update occurring while the new descriptions are prepared.
export async function applyProductCopy(client) {
  if (await client.get(marker)) return 'already applied';
  for (let attempt = 0; attempt < 3; attempt++) {
    const [products, phones] = await Promise.all([client.get('products'), client.get('iphones')]);
    if (typeof products !== 'string' || typeof phones !== 'string') throw new Error('Could not read shared catalogue');
    const updatedProducts = updateCopy(JSON.parse(products), productUpdates);
    const updatedPhones = updateCopy(JSON.parse(phones), phoneUpdates);
    const result = Number(await client.eval(swap, ['products', 'iphones', marker], [products, phones, JSON.stringify(updatedProducts), JSON.stringify(updatedPhones)]));
    if (result === 1) return 'updated';
    if (result === 2) return 'already applied';
  }
  throw new Error('Catalogue changed during update; no product data was overwritten');
}

export async function applyProductionProductCopy() {
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) throw new Error('Shared catalogue is not configured');
  const client = createClient({ url: process.env.KV_REST_API_URL, token: process.env.KV_REST_API_TOKEN, automaticDeserialization: false });
  const result = await applyProductCopy(client);
  console.info(`Product information ${result}`);
}
