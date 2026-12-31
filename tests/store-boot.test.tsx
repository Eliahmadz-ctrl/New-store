import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createServer } from "vite";

test("a stalled session and catalog show an inline retry without hiding contact", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#contact" });
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  const originalWindow = globalThis.window;
  const originalDocument = globalThis.document;
  const originalHTMLElement = globalThis.HTMLElement;
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const timers: (() => void)[] = [];
  globalThis.setTimeout = ((callback: (...args: any[]) => void, ms?: number, ...args: any[]) => {
    if (ms === 9000) {
      timers.push(() => callback(...args));
      return originalSetTimeout(() => {}, 60000);
    }
    return originalSetTimeout(callback, ms, ...args);
  }) as typeof setTimeout;
  let catalogCalls = 0;
  globalThis.fetch = (async (url: string | URL | Request) => {
    if (String(url).includes("load-data")) {
      catalogCalls++;
      if (catalogCalls > 1) return Response.json({ products: [], iphones: [], settings: {}, deliveryLocations: [] });
    }
    return new Promise<Response>(() => {});
  }) as typeof fetch;
  let vite: Awaited<ReturnType<typeof createServer>> | undefined;
  try {
    vite = await createServer({ server: { middlewareMode: true }, appType: "custom", logLevel: "silent" });
    const { default: App } = await vite.ssrLoadModule("/src/App.tsx");
    const { render, act, fireEvent, waitFor, cleanup } = await import("@testing-library/react");
    try {
      const ui = render(<App />);
      await waitFor(() => assert.equal(timers.length, 2));
      assert.match(ui.container.querySelector("#contact")?.textContent || "", /776 070 758/);
      assert.match(ui.container.querySelector("#contact")?.textContent || "", /Eliahmadz@icloud\.com/i);
      assert.match(ui.getByRole("status").textContent || "", /Updating catalog/);
      await act(async () => { for (const timer of timers.splice(0)) timer(); });
      assert.match(ui.getByRole("alert").textContent || "", /Could not reach the catalog/);
      assert.ok(ui.container.querySelector("#contact"));
      fireEvent.click(ui.getByRole("button", { name: "Retry" }));
      await waitFor(() => assert.equal(catalogCalls, 2));
      await waitFor(() => assert.equal(ui.queryByRole("alert"), null));
    } finally {
      // Let React flush work scheduled by the retry before removing its DOM globals.
      await act(async () => { cleanup(); await new Promise(resolve => originalSetTimeout(resolve, 25)); });
    }
  } finally {
    await vite?.close();
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
    Object.assign(globalThis, { window: originalWindow, document: originalDocument, HTMLElement: originalHTMLElement });
    if (originalNavigator) Object.defineProperty(globalThis, "navigator", originalNavigator);
    dom.window.close();
  }
});
