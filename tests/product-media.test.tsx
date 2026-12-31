import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { useState } from "react";
import { cleanGallery, validGallery, galleryWithExamples } from "../src/lib/media";
import { products as defaults, iPhones as defaultPhones, settings, defaultDeliveryLocations, type Product, type IPhoneModel } from "../src/data";

test("gallery validation retains safe URLs and rejects unsafe links", () => {
  const gallery = [{ type: "image" as const, url: " https://example.com/photo.jpg " }, { type: "video" as const, url: "https://example.com/demo.mp4" }, { type: "image" as const, url: "  " }];
  assert.deepEqual(cleanGallery(gallery), [{ type: "image", url: "https://example.com/photo.jpg" }, { type: "video", url: "https://example.com/demo.mp4" }]);
  assert.equal(validGallery(gallery), true);
  assert.equal(validGallery([{ type: "video", url: "javascript:alert(1)" }]), false);
  assert.equal(validGallery([{ type: "image", url: "data:image/png;base64,aGVsbG8=" }]), true);
  const examples = galleryWithExamples([], false, "Fashion");
  assert.equal(examples[0].example, true);
  assert.equal(validGallery(examples), true);
  assert.deepEqual(galleryWithExamples([], true, "Fashion"), []);
});

test("owner can save product and phone galleries and shoppers can open them", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, File: dom.window.File, FileReader: dom.window.FileReader });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.HTMLElement.prototype.scrollTo = function() {};
  dom.window.scrollTo = function() {};
  const { render, fireEvent, cleanup, within } = await import("@testing-library/react");
  const { default: OwnerDashboard } = await import("../src/pages/OwnerDashboard");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  let savedProduct: Product | undefined;
  let savedPhone: IPhoneModel | undefined;
  function App() {
    const [products, setProducts] = useState([defaults[0]]);
    const [phones, setPhones] = useState([defaultPhones[0]]);
    savedProduct = products[0]; savedPhone = phones[0];
    return <OwnerDashboard products={products} setProducts={setProducts} iPhones={phones} setIPhones={setPhones} settings={settings} setSettings={() => {}} sales={[]} setSales={() => {}} orders={[]} onUpdateOrder={async () => {}} deliveryLocations={defaultDeliveryLocations} setDeliveryLocations={() => {}} onResetData={() => {}} onSwitchToStore={() => {}} />;
  }
  try {
    const ui = render(<App />);
    fireEvent.click(ui.getByRole("button", { name: "Products" }));
    fireEvent.click(ui.getByRole("button", { name: "Edit" }));
    assert.match((ui.getByLabelText("More product information (optional)") as HTMLTextAreaElement).value, /part of our Fashion collection/);
    assert.ok(ui.getByText(/Illustrative example, not the actual item/));
    fireEvent.click(ui.getByRole("button", { name: "Remove media 1" }));
    fireEvent.change(ui.getByLabelText("More product information (optional)"), { target: { value: "Soft cotton, machine washable" } });
    fireEvent.click(ui.getByRole("button", { name: "Add media" }));
    fireEvent.change(ui.getByLabelText("Image URL"), { target: { value: "https://example.com/photo.jpg" } });
    fireEvent.click(ui.getByRole("button", { name: "Add media" }));
    fireEvent.change(ui.getByLabelText("Media 2 type"), { target: { value: "video" } });
    fireEvent.change(ui.getByLabelText("Direct video URL"), { target: { value: "https://example.com/clip.mp4" } });
    fireEvent.click(ui.getByRole("button", { name: "Save Product" }));
    assert.equal(savedProduct?.details, "Soft cotton, machine washable");
    assert.deepEqual(savedProduct?.gallery, [{ type: "image", url: "https://example.com/photo.jpg" }, { type: "video", url: "https://example.com/clip.mp4" }]);
    fireEvent.click(ui.getByRole("button", { name: "Edit" }));
    assert.equal((ui.getByLabelText("Image URL") as HTMLInputElement).value, "https://example.com/photo.jpg");
    fireEvent.click(ui.getByRole("button", { name: "Close" }));
    fireEvent.click(ui.getByRole("button", { name: "Phones" }));
    fireEvent.click(ui.getByRole("button", { name: "Edit" }));
    assert.ok(ui.getByText(/Illustrative example, not the actual item/));
    fireEvent.click(ui.getByRole("button", { name: "Remove media 1" }));
    fireEvent.change(ui.getByLabelText("More product information"), { target: { value: "Battery health 99%" } });
    fireEvent.click(ui.getByRole("button", { name: "Add media" }));
    fireEvent.change(ui.getByLabelText("Image URL"), { target: { value: "https://example.com/phone.jpg" } });
    fireEvent.click(ui.getByRole("button", { name: "Save Phone" }));
    assert.equal(savedPhone?.details, "Battery health 99%");
    assert.deepEqual(savedPhone?.gallery, [{ type: "image", url: "https://example.com/phone.jpg" }]);
    cleanup();
    const shop = render(<StoreFront products={[savedProduct!]} iPhones={[savedPhone!]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => {}} onSwitchToOwner={() => {}} />);
    assert.equal(shop.getByRole("img", { name: savedProduct!.name }).getAttribute("loading"), "lazy");
    fireEvent.click(shop.getAllByRole("button", { name: "View details" })[0]);
    assert.equal(dom.window.location.hash, `#product/${savedProduct!.id}`);
    assert.equal(shop.queryByRole("dialog"), null);
    let dialog = within(shop.getByRole("main"));
    assert.ok(dialog.getByText("Soft cotton, machine washable"));
    assert.equal(dialog.getByRole("button", { name: "View media 2" }).getAttribute("aria-pressed"), "false");
    fireEvent.click(dialog.getByRole("button", { name: "View media 2" }));
    assert.equal(dialog.getByRole("button", { name: "View media 2" }).getAttribute("aria-pressed"), "true");
    assert.equal(dialog.getByText("Product information").textContent, "Product information");
    assert.equal(shop.container.querySelector("video")?.getAttribute("src"), "https://example.com/clip.mp4");
    const white = dialog.getByRole("button", { name: /White.*left/ });
    fireEvent.click(white);
    assert.equal(white.getAttribute("aria-pressed"), "true");
    assert.ok(dialog.getByRole("button", { name: /Add White to Cart/ }));
    fireEvent.click(dialog.getByRole("button", { name: /Add White to Cart/ }));
    assert.ok(dialog.getByRole("button", { name: "Bag (1)" }));
    fireEvent.click(dialog.getByRole("button", { name: /Back to shop/ }));
    fireEvent.click(shop.getAllByRole("button", { name: "View details" })[1]);
    dialog = within(shop.getByRole("main"));
    assert.ok(dialog.getByText("Battery health 99%"));
    assert.ok(dialog.getByRole("button", { name: "View media 2" }));
    fireEvent.click(dialog.getByRole("button", { name: /Back to shop/ }));
    cleanup();
    dom.window.history.replaceState(null, "", "#product/" + defaults[0].id);
    const starter = render(<StoreFront products={[defaults[0], defaults[1]]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => {}} onSwitchToOwner={() => {}} />);
    const page = within(starter.getByRole("main"));
    assert.match(page.getByText(/part of our Fashion collection/).textContent || "", /contact us/i);
    assert.ok(page.getByText(/Illustrative example · not the actual item/));
    assert.equal(page.getByRole("img", { name: "Fashion illustrative example, not the actual item" }).getAttribute("src"), "/examples/fashion.jpg");
    assert.ok(page.getByRole("button", { name: "View media 2" }));
    fireEvent.click(page.getByRole("button", { name: "View media 2" }));
    assert.equal(page.getByRole("button", { name: "View media 2" }).getAttribute("aria-pressed"), "true");
    dom.window.history.pushState(null, "", "#shop");
    fireEvent(dom.window as unknown as Window, new dom.window.PopStateEvent("popstate"));
    assert.equal(starter.queryByRole("main"), null);
  } finally { cleanup(); dom.window.close(); }
});

test("owner can upload a large gallery photo and cannot save before upload completes", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example" });
  const original = { fetch: globalThis.fetch, Image: globalThis.Image, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement, File: dom.window.File, FileReader: dom.window.FileReader });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  class FakeImage {
    naturalWidth = 4000; naturalHeight = 3000;
    onload: (() => void) | null = null;
    set src(_value: string) { queueMicrotask(() => this.onload?.()); }
  }
  Object.assign(globalThis, { Image: FakeImage });
  URL.createObjectURL = () => "blob:photo"; URL.revokeObjectURL = () => {};
  dom.window.HTMLCanvasElement.prototype.getContext = (() => ({ drawImage: () => {} })) as any;
  dom.window.HTMLCanvasElement.prototype.toDataURL = () => "data:image/jpeg;base64,/9j/4AA=";
  let resolveRequest: ((response: Response) => void) | undefined;
  globalThis.fetch = (() => new Promise<Response>(resolve => { resolveRequest = resolve; })) as typeof fetch;
  const { render, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
  const { default: OwnerDashboard } = await import("../src/pages/OwnerDashboard");
  let saved: Product | undefined;
  function App() {
    const [products, setProducts] = useState([defaults[0]]);
    saved = products[0];
    return <OwnerDashboard products={products} setProducts={setProducts} iPhones={[]} setIPhones={() => {}} settings={settings} setSettings={() => {}} sales={[]} setSales={() => {}} orders={[]} onUpdateOrder={async () => {}} deliveryLocations={defaultDeliveryLocations} setDeliveryLocations={() => {}} onResetData={() => {}} onSwitchToStore={() => {}} />;
  }
  try {
    const ui = render(<App />);
    fireEvent.click(ui.getByRole("button", { name: "Products" }));
    fireEvent.click(ui.getByRole("button", { name: "Edit" }));
    const file = new dom.window.File([new Uint8Array(2 * 1024 * 1024)], "large.jpg", { type: "image/jpeg" });
    fireEvent.change(ui.getByLabelText("Upload image 1"), { target: { files: [file] } });
    assert.ok(ui.getByRole("status"));
    assert.ok(ui.getByRole("button", { name: "Save Product" }).matches(":disabled"));
    await waitFor(() => assert.ok(resolveRequest));
    const url = `/api/images?id=${"b".repeat(64)}`;
    resolveRequest!(new Response(JSON.stringify({ url }), { status: 200 }));
    await waitFor(() => assert.equal((ui.getByLabelText("Image URL") as HTMLInputElement).value, url));
    assert.equal(ui.queryByRole("status"), null);
    fireEvent.click(ui.getByRole("button", { name: "Save Product" }));
    assert.deepEqual(saved?.gallery, [{ type: "image", url }]);
  } finally {
    cleanup(); Object.assign(globalThis, { fetch: original.fetch, Image: original.Image });
    URL.createObjectURL = original.create; URL.revokeObjectURL = original.revoke; dom.window.close();
  }
});


test("home cards limit colors and full photo viewer slides between images", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#shop" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.HTMLElement.prototype.scrollTo = function() {};
  dom.window.scrollTo = function() {};
  const { render, fireEvent, cleanup, within } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const product: Product = { ...defaults[0], variants: ["Black", "White", "Blue", "Red", "Green"].map(color => ({ color, stock: 1, image: "" })), galleryCustomized: true, gallery: [{ type: "video", url: "https://example.com/video.mp4" }, { type: "image", url: "https://example.com/second.jpg" }] };
  try {
    const ui = render(<StoreFront products={[product]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => {}} onSwitchToOwner={() => {}} />);
    assert.ok(ui.getByText("Black, White, Blue, Red +1 more"));
    assert.ok(ui.getByRole("img", { name: product.name }).classList.contains("object-contain"));
    fireEvent.click(ui.getByRole("button", { name: "View details" }));
    assert.ok(ui.getByRole("button", { name: /Green.*left/ }));
    assert.ok(within(ui.getByRole("main")).getByRole("img", { name: product.name }).classList.contains("object-contain"));
    const trigger = ui.getByRole("button", { name: `View ${product.name} photo in full` });
    fireEvent.click(trigger);
    let viewer = within(ui.getByRole("dialog", { name: `${product.name} full photos` }));
    assert.ok(viewer.getByText("Swipe or use the arrows to see photos"));
    assert.ok(viewer.getByText("1 / 2"));
    assert.equal(viewer.getAllByRole("img").length, 2);
    assert.equal(viewer.getAllByRole("img")[1].getAttribute("src"), "https://example.com/second.jpg");
    assert.ok(viewer.getAllByRole("img").every(img => img.classList.contains("object-contain")));
    assert.equal(document.body.style.overflow, "hidden");
    const slides = viewer.getByLabelText("Full photo slides");
    Object.defineProperty(slides, "clientWidth", { value: 300 });
    fireEvent.click(viewer.getByRole("button", { name: "Next full photo" }));
    assert.ok(viewer.getByText("2 / 2"));
    fireEvent.keyDown(ui.getByRole("dialog"), { key: "ArrowLeft" });
    assert.ok(viewer.getByText("1 / 2"));
    slides.scrollLeft = 300;
    fireEvent.scroll(slides);
    assert.ok(viewer.getByText("2 / 2"));
    fireEvent.keyDown(ui.getByRole("dialog"), { key: "Escape" });
    assert.equal(ui.queryByRole("dialog"), null);
    assert.equal(document.body.style.overflow, "");
    assert.equal(document.activeElement, trigger);
    fireEvent.click(ui.getByRole("button", { name: "View photo 3 in full" }));
    viewer = within(ui.getByRole("dialog"));
    assert.ok(viewer.getByText("2 / 2"));
    fireEvent.click(viewer.getByRole("button", { name: "Close full photos" }));
    assert.equal(ui.queryByRole("dialog"), null);
  } finally { cleanup(); dom.window.close(); }
});


test("a product with one photo does not create a cropped duplicate", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#shop" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.HTMLElement.prototype.scrollTo = function() {};
  dom.window.scrollTo = function() {};
  const { render, fireEvent, cleanup, within } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const product: Product = { ...defaults[0], galleryCustomized: true, gallery: [] };
  try {
    const ui = render(<StoreFront products={[product]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => {}} onSwitchToOwner={() => {}} />);
    fireEvent.click(ui.getByRole("button", { name: "View details" }));
    assert.equal(ui.queryByRole("button", { name: "View media 2" }), null);
    fireEvent.click(ui.getByRole("button", { name: `View ${product.name} photo in full` }));
    const viewer = within(ui.getByRole("dialog"));
    assert.equal(viewer.getAllByRole("img").length, 1);
    assert.equal(viewer.queryByRole("button", { name: "Next full photo" }), null);
  } finally { cleanup(); dom.window.close(); }
});

test("ordering is disabled for the snapshot and enabled when shared data is ready", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#shop" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.HTMLElement.prototype.scrollTo = function() {};
  dom.window.scrollTo = function() {};
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const props = { products: [defaults[0]], iPhones: [], settings, deliveryLocations: defaultDeliveryLocations, onCreateOrder: async () => {}, onSwitchToOwner: () => {} };
  try {
    const ui = render(<StoreFront {...props} orderingAvailable={false} loadingShared />);
    assert.ok(ui.getByRole("button", { name: `Add ${defaults[0].name} to cart` }).matches(':disabled'));
    fireEvent.click(ui.getByRole("button", { name: "View details" }));
    assert.ok(ui.getByRole("button", { name: "Updating availability…" }).matches(':disabled'));
    ui.rerender(<StoreFront {...props} orderingAvailable loadingShared={false} />);
    assert.ok(!ui.getByRole("button", { name: /Add .* to Cart/ }).matches(':disabled'));
  } finally { cleanup(); dom.window.close(); }
});

test("catalog failure keeps contact visible and offers a working retry", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#contact" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  const { render, fireEvent, cleanup } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  let retried = 0;
  try {
    const ui = render(<StoreFront products={[defaults[0]]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations} onCreateOrder={async () => {}} onSwitchToOwner={() => {}} orderingAvailable={false} loadingShared={false} onRetryCatalog={() => retried++} />);
    assert.match(ui.getByRole("alert").textContent || "", /Could not reach the catalog.*Orders are paused/);
    assert.ok(ui.container.querySelector("#contact"));
    fireEvent.click(ui.getByRole("button", { name: "Retry" }));
    assert.equal(retried, 1);
  } finally { cleanup(); dom.window.close(); }
});

test("checkout updates a changed cart without refreshing or submitting twice", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#shop" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.HTMLElement.prototype.scrollTo = function() {};
  dom.window.scrollTo = function() {};
  const { render, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const { ApiError } = await import("../src/lib/blobsClient");
  const product: Product = { ...defaults[0], unitPrice: 55, variants: [{ color: "Black", stock: 2, image: "" }] };
  const updated: Product = { ...product, unitPrice: 65, variants: [{ color: "Black", stock: 1, image: "" }] };
  const locations = defaultDeliveryLocations.map(location => location.id === "pickup-kitwe" ? { ...location, fee: 5 } : location);
  const orders: any[] = [];
  let refreshes = 0;
  try {
    function Shop() {
      const [catalog, setCatalog] = useState({ products: [product], deliveryLocations: defaultDeliveryLocations });
      return <StoreFront products={catalog.products} iPhones={[]} settings={settings} deliveryLocations={catalog.deliveryLocations}
        onCreateOrder={async order => { orders.push(order); if (orders.length === 1) throw new ApiError("Price or stock changed. Refresh and try again.", 409); return { orderId: "saved-order-reference" }; }}
        onRefreshCatalog={async () => { refreshes++; setCatalog({ products: [updated], deliveryLocations: locations }); return { products: [updated], iPhones: [], deliveryLocations: locations }; }} onSwitchToOwner={() => {}} />;
    }
    const ui = render(<Shop />);
    fireEvent.click(ui.getByRole("button", { name: "View details" }));
    fireEvent.click(ui.getByRole("button", { name: /Add Black to Cart/ }));
    fireEvent.click(ui.getByRole("button", { name: /Add Black to Cart/ }));
    assert.ok(ui.getByRole("button", { name: "Maximum available in cart" }).matches(":disabled"));
    fireEvent.click(ui.getByRole("button", { name: "Bag (2)" }));
    assert.ok(ui.getByRole("button", { name: `Increase ${product.name} quantity` }).matches(":disabled"));
    fireEvent.change(ui.getByPlaceholderText("Full Name"), { target: { value: "Jane" } });
    fireEvent.change(ui.getByPlaceholderText("Phone Number"), { target: { value: "12345" } });
    assert.ok(ui.getByText(/no payment is collected here/i));
    assert.ok(ui.getByText(/stock is not reserved/i));
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    assert.match(ui.getByRole("alert").textContent || "", /choose a payment preference/i);
    assert.equal(orders.length, 0);
    fireEvent.change(ui.getByLabelText("Payment preference"), { target: { value: "mobile_money" } });
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    await waitFor(() => assert.match(ui.getByRole("alert").textContent || "", /review the details/i));
    assert.equal(orders.length, 1);
    assert.equal(refreshes, 1);
    assert.equal((ui.getByPlaceholderText("Full Name") as HTMLInputElement).value, "Jane");
    assert.match(ui.getByText(/K65\.00 \| Black/).textContent || "", /K65/);
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    await waitFor(() => assert.match(ui.getByText(/Order sent!/).textContent || "", /not a payment.*stock is not reserved/i));
    assert.ok(ui.getByText("Order reference: saved-order-reference"));
    assert.match(decodeURIComponent(ui.getByRole("link", { name: "WhatsApp" }).getAttribute("href") || ""), /Order reference:\* saved-order-reference/);
    assert.equal(orders.length, 2);
    assert.equal(orders[1].items[0].price, 65);
    assert.equal(orders[1].items[0].qty, 1);
    assert.equal(orders[1].deliveryFee, 5);
    assert.equal(orders[1].paymentPreference, "mobile_money");
    assert.match(decodeURIComponent(ui.getByRole("link", { name: "WhatsApp" }).getAttribute("href") || ""), /Manual mobile money transfer/);
    assert.equal(orders[1].total, 70);
    fireEvent.click(ui.getByRole("button", { name: "Start another order" }));
    assert.ok(ui.getByRole("button", { name: "Bag (0)" }));
  } finally { cleanup(); dom.window.close(); }
});

test("checkout keeps the customer informed when all cart items disappear", async () => {
  const dom = new JSDOM("<!doctype html><html><body></body></html>", { url: "https://shop.example/#shop" });
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, HTMLElement: dom.window.HTMLElement });
  Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator, configurable: true });
  dom.window.HTMLElement.prototype.scrollTo = function() {};
  dom.window.scrollTo = function() {};
  const { render, fireEvent, cleanup, waitFor } = await import("@testing-library/react");
  const { default: StoreFront } = await import("../src/pages/StoreFront");
  const { ApiError } = await import("../src/lib/blobsClient");
  try {
    const ui = render(<StoreFront products={[defaults[0]]} iPhones={[]} settings={settings} deliveryLocations={defaultDeliveryLocations}
      onCreateOrder={async () => { throw new ApiError("No longer available", 409); }}
      onRefreshCatalog={async () => ({ products: [], iPhones: [], deliveryLocations: defaultDeliveryLocations })} onSwitchToOwner={() => {}} />);
    fireEvent.click(ui.getByRole("button", { name: "View details" }));
    fireEvent.click(ui.getByRole("button", { name: /Add .* to Cart/ }));
    fireEvent.click(ui.getByRole("button", { name: "Bag (1)" }));
    fireEvent.change(ui.getByPlaceholderText("Full Name"), { target: { value: "Jane" } });
    fireEvent.change(ui.getByPlaceholderText("Phone Number"), { target: { value: "12345" } });
    fireEvent.change(ui.getByLabelText("Payment preference"), { target: { value: "on_delivery_pickup" } });
    fireEvent.click(ui.getByRole("button", { name: "Submit Order to Owner" }));
    await waitFor(() => assert.match(ui.getByRole("alert").textContent || "", /updated/i));
    assert.ok(ui.getByText("Cart is empty"));
  } finally { cleanup(); dom.window.close(); }
});
