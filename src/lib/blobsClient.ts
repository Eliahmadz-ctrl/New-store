const BASE = "/api";
export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); this.name = "ApiError"; }
}
async function request(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`${BASE}/${path}`, { ...init, headers: { Accept: "application/json", ...(init?.body ? { "Content-Type": "application/json" } : {}) } });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.error || `Request failed (${res.status})`, res.status);
  }
  return res.json();
}
// AbortSignal.timeout is missing in some browsers. Calling it during initial
// rendering used to throw synchronously and could leave a blank page. Keep a
// timeout even on older browsers without AbortController.
async function timedRead(path: string) {
  const controller = typeof AbortController === "function" ? new AbortController() : undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      controller?.abort();
      reject(new Error("Request timed out"));
    }, 10000);
  });
  try {
    return await Promise.race([request(path, { cache: "no-store", ...(controller ? { signal: controller.signal } : {}) }), deadline]);
  } finally { if (timeout) clearTimeout(timeout); }
}
export async function loadAllBlobs(owner = false) {
  return timedRead(owner ? "load-data?view=owner" : "load-data?view=public");
}
export const getSession = () => timedRead("owner-session");
export const login = (password: string) => request("owner-session", { method: "POST", body: JSON.stringify({ password }) });
export const logout = () => request("owner-session", { method: "DELETE" });
export const createOrder = (order: unknown) => request("orders", { method: "POST", body: JSON.stringify(order) });
export const editOrder = (id: string, status: string) => request("orders", { method: "PATCH", body: JSON.stringify({ id, status }) });
const timers = new Map<string, number>();
const pending = new Map<string, unknown>();
const inflight = new Map<string, Promise<void>>();
function send(key: string, value: unknown): Promise<void> {
  const previous = inflight.get(key) || Promise.resolve();
  const task = previous.catch(() => {}).then(async () => {
    await request("save-data", { method: "POST", body: JSON.stringify({ key, value }) });
    if (pending.get(key) === value) pending.delete(key);
  });
  inflight.set(key, task);
  task.then(() => { if (inflight.get(key) === task) inflight.delete(key); }, () => { if (inflight.get(key) === task) inflight.delete(key); });
  return task;
}
export function cancelSaves() { timers.forEach(clearTimeout); timers.clear(); pending.clear(); }
export async function flushSaves() {
  timers.forEach(clearTimeout); timers.clear();
  // Wait for existing requests before sending any newer queued values. This
  // avoids posting an in-flight value twice while retaining failed changes.
  await Promise.all(inflight.values());
  await Promise.all(Array.from(pending.entries(), ([key, value]) => send(key, value)));
}
export function debouncedSave(key: string, value: unknown, onError: (message: string) => void) {
  pending.set(key, value);
  const existing = timers.get(key);
  if (existing) window.clearTimeout(existing);
  timers.set(key, window.setTimeout(() => {
    timers.delete(key);
    send(key, value).catch((err) => {
      const detail = err instanceof Error ? err.message : "Connection error";
      const advice = err instanceof ApiError && err.status === 401
        ? "Your session expired. Export your changes before signing in again."
        : err instanceof ApiError && err.status === 400
          ? "Check the data and export your changes before reloading."
          : "Check your connection and export your changes before reloading.";
      onError(`Could not save ${key}: ${detail}. ${advice}`);
    });
  }, 600));
}
