import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { products, settings, defaultDeliveryLocations } from "../src/data";

test("storefront motion respects reduced motion and cleans up its scroll observer", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example", pretendToBeVisual: true });
  Object.assign(globalThis, {
    window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  let reduced = true;
  const listeners = new Set<() => void>();
  dom.window.matchMedia = ((query: string) => ({
    media: query,
    get matches() { return query.includes("no-preference") ? !reduced : reduced; },
    onchange: null,
    addListener: (listener: () => void) => listeners.add(listener),
    removeListener: (listener: () => void) => listeners.delete(listener),
    addEventListener: (_type: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: () => void) => listeners.delete(listener),
    dispatchEvent: () => true,
  })) as unknown as typeof dom.window.matchMedia;
  let observed = 0;
  let disconnected = 0;
  let observerCallback: IntersectionObserverCallback | undefined;
  class Observer {
    constructor(callback: IntersectionObserverCallback) { observerCallback = callback; }
    observe() { observed++; }
    unobserve() {}
    disconnect() { disconnected++; }
  }
  dom.window.scrollTo = () => {};
  dom.window.IntersectionObserver = Observer as unknown as typeof IntersectionObserver;
  const { render, cleanup, fireEvent } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  try {
    const ui = render(<StoreFront products={products.slice(0, 2)} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => {}} onSwitchToOwner={() => {}} />);
    const card = ui.container.querySelector<HTMLElement>("[data-product-card]")!;
    assert.ok(card);
    assert.equal(observed, 0);
    assert.equal(card.style.opacity, "");
    assert.equal(ui.getByRole("heading", { level: 1 }).style.opacity, "");
    reduced = false;
    for (const listener of listeners) listener();
    // GSAP batches media-query changes before creating the animations.
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(observed, 2);
    assert.ok(observerCallback);
    observerCallback([{ target: card, isIntersecting: true } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
    assert.notEqual(card.style.opacity, "");
    reduced = true;
    for (const listener of listeners) listener();
    await new Promise(resolve => setTimeout(resolve, 30));
    assert.equal(card.style.opacity, "");
    assert.ok(disconnected > 0);
    fireEvent.click(ui.getAllByRole("button", { name: "View details" })[0]);
    assert.ok(ui.getByRole("main"));
  } finally {
    cleanup();
    dom.window.close();
  }
});
