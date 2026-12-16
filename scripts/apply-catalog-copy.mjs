import { Redis } from '@upstash/redis';
import { products as changes, phones as phoneChanges } from './catalog-copy.mjs';

const marker = 'migration:catalog-descriptions:2026-12-16-v2';
export const swap = `
  if redis.call('GET', KEYS[3]) then return 2 end
  if redis.call('GET', KEYS[1]) ~= ARGV[1] or redis.call('GET', KEYS[2]) ~= ARGV[2] then return 0 end
  redis.call('SET', KEYS[1], ARGV[3])
  redis.call('SET', KEYS[2], ARGV[4])
  redis.call('SET', KEYS[3], 'done')
  return 1`;

export function updateDescriptions(items, updates) {
  if (!Array.isArray(items)) throw new Error('Catalogue is missing or invalid');
  const byId = new Map(items.map((item, index) => [item.id, index]));
  const updated = items.map(item => ({ ...item }));
  for (const change of updates) {
    const index = byId.get(change.id);
    const current = index === undefined ? undefined : updated[index];
    if (!current || current.name !== change.name || (current.description || '') !== change.previous) {
      throw new Error(`Catalogue description changed or product missing: ${change.id}. No descriptions were written.`);
    }
    updated[index] = { ...current, description: change.description };
  }
  return updated;
}

export async function applyCatalogCopy(client) {
  if (await client.get(marker)) return 'already applied';
  for (let attempt = 0; attempt < 3; attempt++) {
    const [rawProducts, rawPhones] = await Promise.all([client.get('products'), client.get('iphones')]);
    if (typeof rawProducts !== 'string' || typeof rawPhones !== 'string') throw new Error('Shared catalogue is missing or invalid');
    const products = updateDescriptions(JSON.parse(rawProducts), changes);
    const phones = updateDescriptions(JSON.parse(rawPhones), phoneChanges);
    const result = Number(await client.eval(swap, ['products', 'iphones', marker], [rawProducts, rawPhones, JSON.stringify(products), JSON.stringify(phones)]));
    if (result === 1) return 'updated';
    if (result === 2) return 'already applied';
  }
  throw new Error('Catalogue changed during update; no descriptions were written');
}

export async function applyProductionCatalogCopy() {
  const url = process.env.KV_REST_API_URL || process.env.ELIAH_KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.ELIAH_KV_REST_API_TOKEN;
  if (!url || !token) throw new Error('Shared catalogue is not configured');
  const client = new Redis({ url, token, automaticDeserialization: false });
  const result = await applyCatalogCopy(client);
  console.info(`Catalogue descriptions ${result}`);
}
