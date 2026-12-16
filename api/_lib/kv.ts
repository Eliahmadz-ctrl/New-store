import { Redis } from "@upstash/redis";

// Resolve at request time, so importing handlers doesn't require credentials.
// Vercel's integration may inject the project-prefixed names instead.
let current: Redis | undefined;
let config = "";
function client(): Redis {
  const url = process.env.KV_REST_API_URL || process.env.ELIAH_KV_REST_API_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.ELIAH_KV_REST_API_TOKEN;
  if (!url || !token) throw new Error("Redis is not configured");
  const next = `${url}\n${token}`;
  if (!current || config !== next) { current = new Redis({ url, token }); config = next; }
  return current;
}
export const kv = new Proxy({} as Redis, {
  get(_target, key) {
    const instance = client();
    const value = Reflect.get(instance, key, instance);
    return typeof value === "function" ? value.bind(instance) : value;
  },
});
