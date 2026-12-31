import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { products, settings, defaultDeliveryLocations, type Product } from "../src/data";
import { RequestTimeoutError } from "../src/lib/blobsClient";

const product: Product = { ...products[0], variants: [{ color: "Black", stock: 3, image: "" }] };
function environment() {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#shop" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.scrollTo = () => {};
  dom.window.HTMLElement.prototype.scrollTo = () => {};
  return dom;
}

test("cart survives a reload and successful receipt remains visible without storing contact details locally", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const props = { products: [product], iPhones: [], settings, deliveryLocations: defaultDeliveryLocations, onCreateOrder: async () => ({ orderId: "reference-123" }), onSwitchToOwner: () => {} };
  try {
    let ui = render(<StoreFront {...props} />);
    fireEvent.click(ui.getByRole("button", { name: `Add ${product.name} to cart` }));
    cleanup();
    ui = render(<StoreFront {...props} />);
    fireEvent.click(ui.getByRole("button", { name: "Open cart" }));
    assert.ok(ui.getByText("Your Cart (1)"));
    fireEvent.change(ui.getByPlaceholderText("Full Name"), { target: { value: "Private Customer" } });
    fireEvent.change(ui.getByPlaceholderText("Phone Number"), { target: { value: "0771234567" } });
    fireEvent.change(ui.getByLabelText("Payment preference"), { target: { value: "mobile_money" } });
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    await waitFor(() => assert.ok(ui.getByText("Order reference: reference-123")));
    assert.doesNotMatch(JSON.stringify(dom.window.localStorage), /Private Customer|0771234567/);
    assert.equal(dom.window.sessionStorage.length, 0);
    cleanup();
    ui = render(<StoreFront {...props} />);
    fireEvent.click(ui.getByRole("button", { name: "My orders" }));
    assert.ok(ui.getByText("Reference: reference-123"));
    assert.ok(ui.getByText(/do not show live order status/i));
    fireEvent.click(ui.getByRole("button", { name: "Close my orders" }));
    fireEvent.click(ui.getByRole("button", { name: "Open cart" }));
    assert.ok(ui.getByText("Cart is empty"));
  } finally { cleanup(); dom.window.close(); }
});

test("an uncertain submission survives reload and retries the exact request with the same key", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const attempts: any[] = [];
  const props = { products: [product], iPhones: [], settings, deliveryLocations: defaultDeliveryLocations, onCreateOrder: async (order: any) => { attempts.push(order); if (attempts.length === 1) throw new RequestTimeoutError(); return { orderId: "original-reference" }; }, onSwitchToOwner: () => {} };
  try {
    let ui = render(<StoreFront {...props} />);
    fireEvent.click(ui.getByRole("button", { name: `Add ${product.name} to cart` }));
    fireEvent.click(ui.getByRole("button", { name: "Open cart" }));
    fireEvent.change(ui.getByPlaceholderText("Full Name"), { target: { value: "Jane" } });
    fireEvent.change(ui.getByPlaceholderText("Phone Number"), { target: { value: "0771234567" } });
    fireEvent.change(ui.getByLabelText("Payment preference"), { target: { value: "on_delivery_pickup" } });
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    await waitFor(() => assert.ok(ui.getByText("Order outcome not confirmed")));
    assert.doesNotMatch(JSON.stringify(dom.window.localStorage), /0771234567|Jane/);
    cleanup();
    ui = render(<StoreFront {...props} />);
    assert.ok(ui.getByText("Order outcome not confirmed"));
    fireEvent.click(ui.getByRole("button", { name: "Retry the same order request" }));
    await waitFor(() => assert.ok(ui.getByText("Order reference: original-reference")));
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], attempts[0]);
    assert.equal(dom.window.sessionStorage.length, 0);
    assert.doesNotMatch(JSON.stringify(dom.window.localStorage), /0771234567|Jane/);
  } finally { cleanup(); dom.window.close(); }
});

test("a lost tab warns instead of silently retrying and duplicate variants cannot be ordered", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const duplicate = { ...product, variants: [{ color: "Khaki", stock: 2, image: "https://example.test/one.jpg" }, { color: "Khaki", stock: 2, image: "https://example.test/two.jpg" }] };
  const props = { products: [duplicate], iPhones: [], settings, deliveryLocations: defaultDeliveryLocations, onCreateOrder: async () => ({}), onSwitchToOwner: () => {} };
  try {
    let ui = render(<StoreFront {...props} />);
    fireEvent.click(ui.getByRole("button", { name: "View details" }));
    assert.ok(ui.getByRole("button", { name: "Contact us about this option" }).matches(":disabled"));
    const options = ui.getAllByRole("button", { name: /Khaki.*left/ });
    fireEvent.click(options[1]);
    assert.equal(options[1].getAttribute("aria-pressed"), "true");
    assert.equal(ui.getByRole("img", { name: duplicate.name }).getAttribute("src"), "https://example.test/two.jpg");
    cleanup();
    dom.window.localStorage.setItem("eliah:pending-order-marker:v1", "true");
    ui = render(<StoreFront {...props} />);
    assert.ok(ui.getByText("Previous order outcome not confirmed"));
    assert.ok(ui.getByText(/contact the store before placing another order/i));
  } finally { cleanup(); dom.window.close(); }
});

test("an old pending request cannot be retried after the server retry key may have expired", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  let attempts = 0;
  const pending = { key: "c149e43a-8f7c-4e74-9104-39655b81e512", startedAt: Date.now() - 8 * 24 * 60 * 60 * 1000, order: { id: "o", customerName: "Customer", phone: "123", email: "", note: "", deliveryArea: "Pickup", deliveryLocationName: "Pickup", deliveryLocationId: "pickup-kitwe", deliveryFee: 0, paymentPreference: "mobile_money", createdAt: new Date().toISOString(), status: "New", total: 55, items: [{ id: product.id, name: product.name, color: "Black", qty: 1, price: 55 }] } };
  dom.window.sessionStorage.setItem("eliah:pending-order:v1", JSON.stringify(pending));
  try {
    const ui = render(<StoreFront products={[product]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => { attempts++; return {}; }} onSwitchToOwner={() => {}} />);
    fireEvent.click(ui.getByRole("button", { name: "Retry the same order request" }));
    assert.ok(ui.getByRole("alert").textContent?.includes("too old to retry safely"));
    assert.equal(attempts, 0);
  } finally { cleanup(); dom.window.close(); }
});

test("a restored bag warns about changed prices and uses the current price", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const props = { products: [{ ...product, unitPrice: 70 }], iPhones: [], settings, deliveryLocations: defaultDeliveryLocations, onCreateOrder: async () => ({}), onSwitchToOwner: () => {} };
  dom.window.localStorage.setItem("eliah:customer-cart:v1", JSON.stringify([{ id: product.id, color: "Black", qty: 1, unitPrice: 55 }]));
  try {
    const ui = render(<StoreFront {...props} />);
    fireEvent.click(ui.getByRole("button", { name: "Open cart" }));
    assert.ok(ui.getByText(/saved bag items are unavailable or have changed/i));
    assert.ok(ui.getByText(/K70\.00 \| Black/));
  } finally { cleanup(); dom.window.close(); }
});

test("checkout reports unavailable secure request IDs without sending or getting stuck", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  let attempts = 0;
  try {
    const ui = render(<StoreFront products={[product]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => { attempts++; return {}; }} onSwitchToOwner={() => {}} />);
    fireEvent.click(ui.getByRole("button", { name: `Add ${product.name} to cart` }));
    fireEvent.click(ui.getByRole("button", { name: "Open cart" }));
    fireEvent.change(ui.getByPlaceholderText("Full Name"), { target: { value: "Jane" } });
    fireEvent.change(ui.getByPlaceholderText("Phone Number"), { target: { value: "0771234567" } });
    fireEvent.change(ui.getByLabelText("Payment preference"), { target: { value: "on_delivery_pickup" } });
    Object.defineProperty(globalThis, "crypto", { value: undefined, configurable: true });
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    assert.match(ui.getByRole("alert").textContent || "", /cannot create a secure order request/i);
    assert.equal(attempts, 0);
    assert.equal((ui.getByRole("button", { name: "Submit Order to Owner" }) as HTMLButtonElement).disabled, false);
    assert.equal(dom.window.sessionStorage.length, 0);
  } finally {
    if (cryptoDescriptor) Object.defineProperty(globalThis, "crypto", cryptoDescriptor);
    else Reflect.deleteProperty(globalThis, "crypto");
    cleanup(); dom.window.close();
  }
});

test("checkout sends and retries the same secure ID when randomUUID is unavailable", async () => {
  const dom = environment();
  const { render, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const cryptoDescriptor = Object.getOwnPropertyDescriptor(globalThis, "crypto");
  const attempts: any[] = [];
  try {
    const ui = render(<StoreFront products={[product]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async order => { attempts.push(order); if (attempts.length === 1) throw new RequestTimeoutError(); return { orderId: "reference" }; }} onSwitchToOwner={() => {}} />);
    fireEvent.click(ui.getByRole("button", { name: `Add ${product.name} to cart` }));
    fireEvent.click(ui.getByRole("button", { name: "Open cart" }));
    fireEvent.change(ui.getByPlaceholderText("Full Name"), { target: { value: "Jane" } });
    fireEvent.change(ui.getByPlaceholderText("Phone Number"), { target: { value: "0771234567" } });
    fireEvent.change(ui.getByLabelText("Payment preference"), { target: { value: "on_delivery_pickup" } });
    Object.defineProperty(globalThis, "crypto", { value: { getRandomValues: (bytes: Uint8Array) => { bytes.fill(0x12); return bytes; } }, configurable: true });
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    await waitFor(() => assert.ok(ui.getByText("Order outcome not confirmed")));
    assert.equal(attempts[0].idempotencyKey, "12121212-1212-4212-9212-121212121212");
    fireEvent.click(ui.getByRole("button", { name: "Retry the same order request" }));
    await waitFor(() => assert.ok(ui.getByText("Order reference: reference")));
    assert.deepEqual(attempts[1], attempts[0]);
  } finally {
    if (cryptoDescriptor) Object.defineProperty(globalThis, "crypto", cryptoDescriptor);
    else Reflect.deleteProperty(globalThis, "crypto");
    cleanup(); dom.window.close();
  }
});
