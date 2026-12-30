import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiError, RequestTimeoutError, createOrder, getSession, loadAllBlobs } from '../src/lib/blobsClient';

test('catalogue reload bypasses cache and order conflicts preserve HTTP status', async () => {
  const original = globalThis.fetch;
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    return String(url).includes('load-data')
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

test('session and catalog reads work on browsers without AbortSignal.timeout or AbortController', async () => {
  const originalFetch = globalThis.fetch;
  const originalTimeout = AbortSignal.timeout;
  const originalController = globalThis.AbortController;
  globalThis.fetch = (async (url: string | URL | Request) => Response.json(String(url).includes('owner-session') ? { authenticated: false } : { products: [] })) as typeof fetch;
  try {
    Object.defineProperty(AbortSignal, 'timeout', { value: undefined, configurable: true, writable: true });
    assert.deepEqual(await getSession(), { authenticated: false });
    Object.assign(globalThis, { AbortController: undefined });
    assert.deepEqual(await getSession(), { authenticated: false });
    assert.deepEqual(await loadAllBlobs(), { products: [] });
  } finally {
    Object.defineProperty(AbortSignal, 'timeout', { value: originalTimeout, configurable: true, writable: true });
    Object.assign(globalThis, { fetch: originalFetch, AbortController: originalController });
  }
});

test('blocked reads and writes time out, abort and never automatically repeat a write', async () => {
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  let trigger!: () => void;
  let interval = 0;
  let signal: AbortSignal | null | undefined;
  let calls = 0;
  globalThis.setTimeout = ((callback: () => void, ms?: number) => {
    interval = Number(ms);
    trigger = callback;
    return originalSetTimeout(() => {}, 60000);
  }) as typeof setTimeout;
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    calls++;
    signal = init?.signal;
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  try {
    const read = loadAllBlobs();
    assert.equal(interval, 9000);
    trigger();
    await assert.rejects(read, RequestTimeoutError);
    assert.equal(signal?.aborted, true);
    const write = createOrder({ idempotencyKey: 'test' });
    trigger();
    await assert.rejects(write, RequestTimeoutError);
    assert.equal(calls, 2);
  } finally { globalThis.fetch = originalFetch; globalThis.setTimeout = originalSetTimeout; }
});

test('flushing a save waits for the in-flight request instead of posting it twice', async () => {
  const { debouncedSave, flushSaves, cancelSaves } = await import('../src/lib/blobsClient');
  const originalFetch = globalThis.fetch;
  const originalWindow = globalThis.window;
  let release!: () => void;
  let started!: () => void;
  const requestStarted = new Promise<void>(resolve => { started = resolve; });
  const requestDone = new Promise<void>(resolve => { release = resolve; });
  const bodies: unknown[] = [];
  Object.assign(globalThis, { window: globalThis });
  globalThis.fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body))); started(); await requestDone;
    return Response.json({ ok: true });
  }) as typeof fetch;
  try {
    debouncedSave('products', [{ id: 'one' }], () => assert.fail('save failed'));
    await requestStarted;
    const flushed = flushSaves();
    release();
    await flushed;
    assert.equal(bodies.length, 1);
  } finally { cancelSaves(); globalThis.fetch = originalFetch; Object.assign(globalThis, { window: originalWindow }); }
});
