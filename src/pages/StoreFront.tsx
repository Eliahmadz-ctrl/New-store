import { useState, useMemo, useRef, useEffect } from "react";
import {
  type BusinessSettings,
  type CustomerOrder,
  type IPhoneModel,
  type Product,
  type DeliveryLocation,
  getVariants,
  phoneVariants,
  LEGACY_IPHONE_PRODUCT_ID,
  totalStock,
  variantImage,
  variantStock,
} from "../data";
import { galleryWithExamples } from "../lib/media";
import { ApiError } from "../lib/blobsClient";
import { createRequestId } from "../lib/requestId";
import { starterProductDetails, starterPhoneDetails } from "../lib/productDetails";
import { clearCart, clearPending, clearPendingMarker, hasPendingMarker, readCart, readPending, readReceipts, receiptFromOrder, writeCart, writePending, writePendingMarker, writeReceipts, type OrderReceipt, type PendingOrder } from "../lib/customerStorage";

function K(n: number) {
  return `K${n.toLocaleString("en-ZM", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

type CartItem = { product: Product; qty: number; color: string };

function ambiguousVariant(product: Product, color: string) {
  return getVariants(product).filter(v => v.color.trim().toLowerCase() === color.trim().toLowerCase()).length !== 1;
}
function stored<T>(storage: "localStorage" | "sessionStorage", action: (s: Storage) => T, fallback: T): T {
  try { return action(window[storage]); } catch { return fallback; }
}

function safeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 7)}`;
}

function socialUrl(platform: "instagram" | "facebook", value: string) {
  const cleaned = value.trim().replace(/^@/, "");
  if (!cleaned) return platform === "instagram" ? "https://instagram.com" : "https://facebook.com";
  if (/^https?:\/\//i.test(cleaned)) return cleaned;
  return platform === "instagram"
    ? `https://instagram.com/${cleaned.replace(/^instagram\.com\//i, "")}`
    : `https://facebook.com/${cleaned.replace(/^facebook\.com\//i, "")}`;
}

function phoneProductFromIPhone(phone: IPhoneModel): Product {
  return {
    id: `iphone-product-${phone.id}`,
    name: `${phone.name} ${phone.condition}`,
    category: "Phones",
    unitCost: phone.total,
    shipping: phone.shipping,
    unitPrice: phone.total,
    image: phone.image || "https://images.pexels.com/photos/788946/pexels-photo-788946.jpeg?auto=compress&cs=tinysrgb&fit=crop&h=600&w=600",
    inStock: phoneVariants(phone).reduce((sum, variant) => sum + variant.stock, 0),
    description: phone.description || `${phone.name} in ${phone.condition} condition.`,
    details: phone.details ?? starterPhoneDetails(phone),
    gallery: phone.gallery,
    galleryCustomized: phone.galleryCustomized,
    badge: phone.condition,
    variants: phoneVariants(phone),
  };
}

function swatchFor(name: string): string | undefined {
  const colors: Record<string, string> = {
    black: "#252322", white: "#f9f7f2", grey: "#929290", gray: "#929290", red: "#b93c3a",
    blue: "#496a8c", navy: "#283b59", pink: "#e8b3b7", purple: "#8b6f94", silver: "#c7c8ca",
    gold: "#c5a469", brown: "#8a5c45", cherry: "#84373e", clear: "#e7e7e1",
  };
  return colors[name.trim().toLowerCase()];
}

function ProductPhoto({ src, alt, loading = "lazy" }: { src: string; alt: string; loading?: "lazy" | "eager" }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => { setFailed(false); }, [src]);
  if (!src || failed) return <span className="flex h-full w-full items-center justify-center bg-[#eeeae5] p-4 text-center text-xs text-gray-500">Image unavailable</span>;
  return <img src={src} alt={alt} loading={loading} decoding="async" onError={() => setFailed(true)} className="h-full w-full object-contain" />;
}

export default function StoreFront({
  products,
  iPhones,
  settings,
  deliveryLocations,
  onCreateOrder,
  onSwitchToOwner,
  orderingAvailable = true,
  loadingShared = false,
  onRetryCatalog,
  onRefreshCatalog,
}: {
  products: Product[];
  iPhones: IPhoneModel[];
  settings: BusinessSettings;
  deliveryLocations: DeliveryLocation[];
  onCreateOrder: (order: CustomerOrder & { idempotencyKey?: string }) => Promise<{ orderId?: string } | void>;
  onSwitchToOwner: () => void;
  orderingAvailable?: boolean;
  loadingShared?: boolean;
  onRetryCatalog?: () => void;
  onRefreshCatalog?: () => Promise<{ products: Product[]; iPhones: IPhoneModel[]; deliveryLocations: DeliveryLocation[] }>;
}) {
  useEffect(() => {
    // The static shell may already have scrolled here before React replaced it.
    if (window.location.hash === "#contact") document.getElementById("contact")?.scrollIntoView?.();
  }, []);
  const [activeCat, setActiveCat] = useState("All");
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [cartRestored, setCartRestored] = useState(false);
  const [cartNotice, setCartNotice] = useState("");
  const [ordersOpen, setOrdersOpen] = useState(false);
  const ordersDialogRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!ordersOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    ordersDialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOrdersOpen(false); return; }
      if (event.key !== "Tab") return;
      const elements = Array.from(ordersDialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href]') ?? []);
      if (!elements.length) { event.preventDefault(); return; }
      if (event.shiftKey && (document.activeElement === elements[0] || document.activeElement === ordersDialogRef.current)) { event.preventDefault(); elements[elements.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === elements[elements.length - 1]) { event.preventDefault(); elements[0].focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [ordersOpen]);
  const [receipts, setReceipts] = useState<OrderReceipt[]>(() => stored("localStorage", readReceipts, []));
  const [receiptStored, setReceiptStored] = useState(true);
  const [pendingOrder, setPendingOrder] = useState<PendingOrder | null>(() => stored("sessionStorage", readPending, null));
  const [pendingStored, setPendingStored] = useState(true);
  const [orphanPending, setOrphanPending] = useState(() => stored("localStorage", hasPendingMarker, false) && !stored("sessionStorage", readPending, null));
  useEffect(() => {
    const sync = (event: StorageEvent) => { if (event.key === "eliah:pending-order-marker:v1") setOrphanPending(stored("localStorage", hasPendingMarker, false) && !pendingOrder); };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [pendingOrder]);
  const cartDialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!cartOpen) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    cartDialogRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setCartOpen(false); return; }
      if (event.key !== "Tab") return;
      const elements = Array.from(cartDialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]') ?? []);
      if (!elements.length) { event.preventDefault(); return; }
      const first = elements[0], last = elements[elements.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === cartDialogRef.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener("keydown", onKey); previous?.focus(); };
  }, [cartOpen]);
  const [mobileMenu, setMobileMenu] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [selectedColor, setSelectedColor] = useState("Default");
  const [selectedVariantIndex, setSelectedVariantIndex] = useState(0);
  const [mediaIndex, setMediaIndex] = useState(0);
  const mediaRef = useRef<HTMLDivElement>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const lightboxRef = useRef<HTMLDivElement>(null);
  const lightboxScrollRef = useRef<HTMLDivElement>(null);
  const lightboxTriggerRef = useRef<HTMLElement | null>(null);

  const lightboxOpen = lightboxIndex !== null;
  useEffect(() => {
    if (!lightboxOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    lightboxRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const scrollArea = lightboxScrollRef.current;
    if (scrollArea) scrollArea.scrollLeft = (lightboxIndex ?? 0) * scrollArea.clientWidth;
    return () => {
      document.body.style.overflow = previousOverflow;
      lightboxTriggerRef.current?.focus();
    };
  }, [lightboxOpen]);

  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerEmail, setCustomerEmail] = useState("");
  const [orderNote, setOrderNote] = useState("");
  const [paymentPreference, setPaymentPreference] = useState<"" | NonNullable<CustomerOrder["paymentPreference"]>>("");
  const [orderSuccess, setOrderSuccess] = useState("");
  const [orderReference, setOrderReference] = useState("");
  const [confirmedOrder, setConfirmedOrder] = useState<CustomerOrder | null>(null);
  const [orderError, setOrderError] = useState("");
  const [orderPending, setOrderPending] = useState(false);
  useEffect(() => { if (pendingOrder || orphanPending) setCartOpen(true); }, []); // resume an interrupted request on page reload
  const [deliveryLocationId, setDeliveryLocationId] = useState("pickup-kitwe");
  const shopRef = useRef<HTMLElement>(null);
  const ownerClicks = useRef(0);
  const ownerClickTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(ownerClickTimer.current), []);

  const storefrontProducts = useMemo(() => {
    const editableProducts = products.filter((p) => p.id !== LEGACY_IPHONE_PRODUCT_ID);
    return [...editableProducts, ...iPhones.map(phoneProductFromIPhone)];
  }, [iPhones, products]);

  // Restore only against the current live catalog; never silently reuse stale
  // prices or claim that an unavailable selection is still purchasable.
  useEffect(() => {
    if (cartRestored || !orderingAvailable) return;
    const saved = stored("localStorage", readCart, []);
    let changed = false;
    const restored = saved.flatMap(item => {
      const product = storefrontProducts.find(p => p.id === item.id);
      const available = product && !ambiguousVariant(product, item.color) ? Math.min(100, variantStock(product, item.color)) : 0;
      if (!product || available <= 0) { changed = true; return []; }
      const qty = Math.min(item.qty, available);
      if (qty !== item.qty || (item.unitPrice !== undefined && item.unitPrice !== product.unitPrice)) changed = true;
      return [{ product, color: item.color, qty }];
    });
    if (saved.length) setCart(restored);
    if (changed) setCartNotice("Some saved bag items are unavailable or have changed. Please review your bag before ordering.");
    setCartRestored(true);
  }, [cartRestored, orderingAvailable, storefrontProducts]);
  useEffect(() => {
    if (!cartRestored) return;
    if (orderSuccess) { stored("localStorage", s => { clearCart(s); return true; }, false); return; }
    const ok = stored("localStorage", s => writeCart(s, cart.map(({ product, color, qty }) => ({ id: product.id, color, qty, unitPrice: product.unitPrice }))), false);
    if (!ok && cart.length) setCartNotice("Your bag could not be saved on this device and may disappear if you reload.");
  }, [cart, cartRestored, orderSuccess]);

  useEffect(() => {
    function syncProductFromAddress() {
      if (!window.location.hash.startsWith("#product/")) { setLightboxIndex(null); setSelectedProduct(null); return; }
      let id: string;
      try { id = decodeURIComponent(window.location.hash.slice("#product/".length)); } catch { return; }
      const product = storefrontProducts.find(item => item.id === id);
      if (product) { setSelectedProduct(product); setSelectedColor(getVariants(product)[0].color); setSelectedVariantIndex(0); setMediaIndex(0); }
      else setSelectedProduct(null);
    }
    syncProductFromAddress();
    window.addEventListener("popstate", syncProductFromAddress);
    window.addEventListener("hashchange", syncProductFromAddress);
    return () => { window.removeEventListener("popstate", syncProductFromAddress); window.removeEventListener("hashchange", syncProductFromAddress); };
  }, [storefrontProducts]);

  const categories = useMemo(
    () => ["All", ...Array.from(new Set(storefrontProducts.map((p) => p.category))).sort()],
    [storefrontProducts]
  );

  const filtered = useMemo(() => {
    return storefrontProducts.filter((p) => {
      const catMatch = activeCat === "All" || p.category === activeCat;
      const searchMatch =
        search.trim() === "" ||
        p.name.toLowerCase().includes(search.toLowerCase()) ||
        p.category.toLowerCase().includes(search.toLowerCase());
      return catMatch && searchMatch;
    });
  }, [activeCat, search, storefrontProducts]);

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const cartTotal = cart.reduce((s, i) => s + i.qty * i.product.unitPrice, 0);
  const selectedDelivery = deliveryLocations.find((d) => d.id === deliveryLocationId) || deliveryLocations[0];
  const deliveryFee = selectedDelivery?.fee ?? 0;
  const grandTotal = cartTotal + deliveryFee;
  const accent = settings.accentColor || "#b08d57";
  const cleanWhatsapp = settings.whatsapp.replace(/[^0-9]/g, "");
  const phoneHref = `tel:${settings.phone.replace(/\s/g, "")}`;
  const instagramHref = socialUrl("instagram", settings.instagram);
  const facebookHref = socialUrl("facebook", settings.facebook);
  function buildOrderMessage() {
    const current = orderSuccess && confirmedOrder ? confirmedOrder : null;
    const messageItems = current?.items ?? cart.map(item => ({ name: item.product.name, color: item.color, qty: item.qty, price: item.product.unitPrice }));
    const items = messageItems.map(item => `• ${item.qty} x ${item.name} (${item.color}) — ${K(item.price * item.qty)}`).join("\n");
    const fee = current?.deliveryFee ?? deliveryFee;
    const preference = current?.paymentPreference ?? paymentPreference;
    const name = current?.customerName ?? customerName.trim();
    const phone = current?.phone ?? customerPhone.trim();
    const email = current?.email ?? customerEmail.trim();
    const note = current?.note ?? orderNote.trim();
    const subtotal = messageItems.reduce((sum, item) => sum + item.price * item.qty, 0);
    return encodeURIComponent(
      `*New Order for ${settings.businessName}*\n\n` +
      `${orderSuccess && orderReference ? `*Order reference:* ${orderReference}\n` : ""}` +
      `*Customer:* ${name || "Not provided"}\n` +
      `*Phone:* ${phone || "Not provided"}\n` +
      `*Email:* ${email || "Not provided"}\n` +
      `*Delivery:* ${current?.deliveryLocationName ?? selectedDelivery?.name ?? "Unavailable"}${fee > 0 ? ` (K${fee})` : " (Free)"}\n` +
      `*Payment preference:* ${preference === "mobile_money" ? "Manual mobile money transfer" : preference === "on_delivery_pickup" ? "Pay on delivery or pickup" : "Not selected"}\n` +
      `${note ? `*Note:* ${note}\n` : ""}\n` +
      `*Items:*\n${items}\n\n` +
      `*Subtotal:* ${K(subtotal)}\n` +
      `${fee > 0 ? `*Delivery:* K${fee}\n` : ""}` +
      `*Grand Total:* ${K(current?.total ?? grandTotal)}`
    );
  }

  const checkoutUrl = `https://wa.me/${cleanWhatsapp}?text=${buildOrderMessage()}`;
  const emailSubject = encodeURIComponent(`New order from ${customerName.trim() || "Website customer"} — ${settings.businessName}`);
  const emailUrl = `mailto:${settings.email}?subject=${emailSubject}&body=${buildOrderMessage()}`;
  const smsUrl = `sms:${settings.phone.replace(/\s/g, "")}?body=${buildOrderMessage()}`;

  function addToCart(product: Product, color: string) {
    if (!orderingAvailable || orderPending || pendingOrder || orphanPending || ambiguousVariant(product, color)) return;
    const startFresh = !!orderSuccess;
    setOrderSuccess("");
    setCart((previous) => {
      const prev = startFresh ? [] : previous;
      const existing = prev.find((i) => i.product.id === product.id && i.color === color);
      const limit = Math.min(100, variantStock(product, color));
      if (limit <= (existing?.qty ?? 0)) return prev;
      if (existing)
        return prev.map((i) =>
          i.product.id === product.id && i.color === color ? { ...i, qty: i.qty + 1 } : i
        );
      return [...prev, { product, qty: 1, color }];
    });
  }

  function removeFromCart(id: string, color: string) {
    setOrderSuccess("");
    setCart((prev) => prev.filter((i) => !(i.product.id === id && i.color === color)));
  }

  function updateQty(id: string, color: string, delta: number) {
    setOrderSuccess("");
    setCart((prev) =>
      prev
        .map((i) =>
          i.product.id === id && i.color === color ? { ...i, qty: Math.max(0, Math.min(100, variantStock(i.product, i.color), i.qty + delta)) } : i
        )
        .filter((i) => i.qty > 0)
    );
  }

  function openProduct(product: Product) {
    setLightboxIndex(null);
    setMediaIndex(0);
    mediaRef.current?.scrollTo({ left: 0 });
    setSelectedProduct(product);
    setSelectedColor(getVariants(product)[0].color);
    setSelectedVariantIndex(0);
    window.history.pushState(null, "", `#product/${encodeURIComponent(product.id)}`);
    window.scrollTo({ top: 0 });
  }

  function closeProduct() {
    setLightboxIndex(null);
    setSelectedProduct(null);
    window.history.pushState(null, "", "#shop");
    window.setTimeout(() => shopRef.current?.scrollIntoView?.(), 0);
  }

  async function submitOrder() {
    if (!orderingAvailable || !cart.length || orderSuccess || orderPending || pendingOrder || orphanPending) return;
    if (!selectedDelivery) { setOrderError("No delivery options are available. Please contact the store."); return; }
    if (!customerName.trim() || !customerPhone.trim()) { setOrderError("Please provide your name and phone number."); return; }
    if (!paymentPreference) { setOrderError("Please choose a payment preference."); return; }
    let requestId: string;
    try { requestId = createRequestId(); }
    catch { setOrderError("This browser cannot create a secure order request. Please update your browser or contact the store directly."); return; }
    setOrderError(""); setOrderPending(true);
    const order: CustomerOrder = {
      id: safeId("order"),
      customerName: customerName.trim() || "Website customer",
      phone: customerPhone.trim(),
      email: customerEmail.trim(),
      deliveryArea: (selectedDelivery?.name ?? "Unavailable"),
      note: orderNote.trim(),
      createdAt: new Date().toISOString(),
      status: "New",
      total: grandTotal,
      deliveryLocationName: (selectedDelivery?.name ?? "Unavailable"),
      deliveryLocationId: selectedDelivery.id,
      deliveryFee: deliveryFee,
      paymentPreference,
      items: cart.map((item) => ({
        id: item.product.id,
        name: item.product.name,
        qty: item.qty,
        color: item.color,
        price: item.product.unitPrice,
      })),
    };
    const pending = { order, key: requestId, startedAt: Date.now() };
    setPendingOrder(pending);
    setPendingStored(stored("sessionStorage", storage => writePending(storage, pending), false));
    stored("localStorage", writePendingMarker, false);
    await sendOrder(pending, false);
  }

  async function sendOrder(pending: PendingOrder, retry: boolean) {
    // Retry keys expire on the server after seven days. Refuse old retries;
    // sending them after expiry could create a second order.
    const age = Date.now() - pending.startedAt;
    if (retry && (age < 0 || age >= 6 * 24 * 60 * 60 * 1000)) { setOrderError("This request is too old to retry safely. Please contact the store before ordering again."); return; }
    setOrderError(""); setOrderPending(true);
    try {
      const result = await onCreateOrder({ ...pending.order, idempotencyKey: pending.key });
      const reference = result?.orderId || "";
      const receipt = receiptFromOrder(pending.order, reference);
      const existing = [...receipts, ...stored("localStorage", readReceipts, [])];
      const seen = new Set<string>();
      const next = [receipt, ...existing].filter(item => {
        const key = item.reference || JSON.stringify(item);
        if (seen.has(key)) return false;
        seen.add(key); return true;
      });
      setReceipts(next);
      setReceiptStored(stored("localStorage", storage => writeReceipts(storage, next), false));
      setOrderReference(reference);
      setConfirmedOrder(pending.order);
      stored("sessionStorage", storage => { clearPending(storage); return true; }, false);
      stored("localStorage", storage => { clearPendingMarker(storage); return true; }, false);
      stored("localStorage", storage => { clearCart(storage); return true; }, false);
      setPendingOrder(null);
      setOrderSuccess("Order sent! This is an order request, not a payment. Stock is not reserved; the owner will confirm availability.");
    } catch (err) {
      // A retry may refer to an already accepted order; even a later rejection
      // cannot prove the earlier request failed. Keep its original retry key.
      if (!retry && err instanceof ApiError && err.status === 409 && onRefreshCatalog) {
        stored("sessionStorage", storage => { clearPending(storage); return true; }, false);
        stored("localStorage", storage => { clearPendingMarker(storage); return true; }, false);
        setPendingOrder(null);
        try {
          const latest = await onRefreshCatalog();
          const available = [...latest.products.filter(p => p.id !== LEGACY_IPHONE_PRODUCT_ID), ...latest.iPhones.map(phoneProductFromIPhone)];
          let changed = false;
          const updated = cart.flatMap(item => {
            const product = available.find(p => p.id === item.product.id);
            const stock = product && !ambiguousVariant(product, item.color) ? Math.min(100, variantStock(product, item.color)) : 0;
            if (!product || stock <= 0) { changed = true; return []; }
            const qty = Math.min(item.qty, stock);
            if (qty !== item.qty || product.unitPrice !== item.product.unitPrice || product.name !== item.product.name) changed = true;
            return [{ ...item, product, qty }];
          });
          const delivery = latest.deliveryLocations.find(location => location.id === pending.order.deliveryLocationId);
          if (!delivery || delivery.fee !== pending.order.deliveryFee || delivery.name !== pending.order.deliveryLocationName) changed = true;
          if (!delivery) setDeliveryLocationId(latest.deliveryLocations[0]?.id ?? "");
          setCart(updated);
          setOrderError(changed
            ? "Your cart or delivery options changed. We updated them; please review the details before placing your order again."
            : "We checked the latest availability but could not place the order. Please try again or contact the store.");
        } catch {
          setOrderError("We could not check the latest availability. Your cart is still here; please try again or contact the store.");
        }
      } else if (!retry && err instanceof ApiError && err.status >= 400 && err.status < 500) {
        stored("sessionStorage", storage => { clearPending(storage); return true; }, false);
        stored("localStorage", storage => { clearPendingMarker(storage); return true; }, false);
        setPendingOrder(null);
        setOrderError(err.message);
      } else {
        setOrderError("We could not confirm whether your order was received. Retry this same request or contact the store before placing another order.");
      }
    } finally { setOrderPending(false); }
  }

  function startAnotherOrder() {
    setCart([]);
    setOrderSuccess("");
    setOrderReference("");
    setConfirmedOrder(null);
    setOrderError("");
    setCustomerName("");
    setCustomerPhone("");
    setCustomerEmail("");
    setOrderNote("");
    setPaymentPreference("");
    setCartOpen(false);
  }

  function handleLogoClick() {
    ownerClicks.current += 1;
    clearTimeout(ownerClickTimer.current);
    if (ownerClicks.current >= 5) {
      ownerClicks.current = 0;
      onSwitchToOwner();
      return;
    }
    ownerClickTimer.current = setTimeout(() => { ownerClicks.current = 0; }, 3000);
  }

  function goToMedia(index: number) {
    const element = mediaRef.current;
    if (element) element.scrollTo({ left: index * element.clientWidth, behavior: "smooth" });
    setMediaIndex(index);
  }
  const gallery = selectedProduct ? galleryWithExamples(selectedProduct.gallery, selectedProduct.galleryCustomized, selectedProduct.category) : [];
  const displayGallery = gallery;
  const selectedVariants = selectedProduct ? getVariants(selectedProduct) : [];
  const selectedVariant = selectedVariants[selectedVariantIndex]?.color === selectedColor ? selectedVariants[selectedVariantIndex] : selectedVariants.find(v => v.color === selectedColor);
  const modalImage = selectedProduct
    ? selectedVariant?.image || variantImage(selectedProduct, selectedColor)
    : "";
  const lightboxPhotos = [{ type: "image" as const, url: modalImage }, ...displayGallery]
    .map((media, mediaIndex) => ({ media, mediaIndex }))
    .filter(({ media }) => media.type === "image");

  function openLightbox(mediaIndex: number, trigger: HTMLElement) {
    lightboxTriggerRef.current = trigger;
    setLightboxIndex(Math.max(0, lightboxPhotos.findIndex(photo => photo.mediaIndex === mediaIndex)));
  }

  function goToLightboxPhoto(index: number) {
    const next = Math.max(0, Math.min(index, lightboxPhotos.length - 1));
    setLightboxIndex(next);
    const element = lightboxScrollRef.current;
    element?.scrollTo({ left: next * element.clientWidth, behavior: "smooth" });
  }

  const colorStock = selectedProduct ? variantStock(selectedProduct, selectedColor) : 0;
  const selectedAmbiguous = selectedProduct ? ambiguousVariant(selectedProduct, selectedColor) : false;
  const cartQtyForColor = selectedProduct
    ? cart.find((i) => i.product.id === selectedProduct.id && i.color === selectedColor)?.qty ?? 0
    : 0;

  return (
    <div className="min-h-screen bg-[#fafafa] text-[#1a1a1a]">
      {!selectedProduct && <>
      <header className="sticky top-0 z-50 bg-white/85 backdrop-blur-xl border-b border-black/5">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16 sm:h-20">
            <button onClick={handleLogoClick} className="flex items-center gap-2 select-none">
              <span className="text-xl sm:text-2xl font-light tracking-[0.25em] text-[#1a1a1a]">
                {settings.businessName.toUpperCase()}
              </span>
            </button>
            <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-gray-500">
              <a href="#shop" className="hover:text-[#1a1a1a] transition-colors">Shop</a>
              <a href="#about" className="hover:text-[#1a1a1a] transition-colors">About</a>
              <a href="#contact" className="hover:text-[#1a1a1a] transition-colors">Contact</a>
            </nav>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => setOrdersOpen(true)} className="text-xs font-bold text-gray-700 sm:text-sm">My orders</button>
              <button aria-label="Open cart" onClick={() => setCartOpen(true)} className="relative p-2 hover:bg-gray-100 rounded-full transition-colors">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M15.75 10.5V6a3.75 3.75 0 1 0-7.5 0v4.5m11.356-1.993 1.263 12c.07.665-.45 1.243-1.119 1.243H4.25a1.125 1.125 0 0 1-1.12-1.243l1.264-12A1.125 1.125 0 0 1 5.513 7.5h12.974c.576 0 1.059.435 1.119 1.007ZM8.625 10.5a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Zm7.5 0a.375.375 0 1 1-.75 0 .375.375 0 0 1 .75 0Z" /></svg>
                {cartCount > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 text-white text-[10px] font-bold flex items-center justify-center rounded-full" style={{ backgroundColor: accent }}>{cartCount}</span>}
              </button>
              <button aria-label={mobileMenu ? "Close menu" : "Open menu"} aria-expanded={mobileMenu} onClick={() => setMobileMenu(!mobileMenu)} className="md:hidden p-2 hover:bg-gray-100 rounded-full transition-colors">
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}>{mobileMenu ? <path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /> : <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 9h16.5m-16.5 6.75h16.5" />}</svg>
              </button>
            </div>
          </div>
        </div>
        {mobileMenu && (
          <div className="md:hidden border-t border-black/5 bg-white px-4 py-4">
            <nav className="flex flex-col gap-3 text-base font-medium text-gray-600">
              <a href="#shop" onClick={() => setMobileMenu(false)} className="py-2">Shop</a>
              <a href="#about" onClick={() => setMobileMenu(false)} className="py-2">About</a>
              <a href="#contact" onClick={() => setMobileMenu(false)} className="py-2">Contact</a>
            </nav>
          </div>
        )}
      </header>

      {/* HERO */}
      <section className="relative overflow-hidden bg-[#1a1a1a] text-white">
        <div className="absolute inset-0"><img src={settings.heroImage} alt="" className="w-full h-full object-cover opacity-40" /></div>
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-24 sm:py-32 lg:py-44">
          <div className="max-w-2xl">
            <p className="text-sm font-medium tracking-[0.3em] uppercase mb-4 sm:mb-6" style={{ color: accent }}>{settings.tagline}</p>
            <h1 className="text-4xl sm:text-5xl lg:text-7xl font-light leading-[0.95] tracking-tight">{settings.heroTitle}</h1>
            <p className="mt-6 text-lg sm:text-xl text-white/60 max-w-lg leading-relaxed">{settings.heroSubtitle}</p>
            <div className="mt-8 flex flex-wrap gap-4">
              <a href="#shop" className="inline-flex items-center px-8 py-4 text-white text-sm font-semibold tracking-wider uppercase rounded-full" style={{ backgroundColor: accent }}>Shop Now</a>
              <a href="#about" className="inline-flex items-center px-8 py-4 border border-white/25 text-white text-sm font-semibold tracking-wider uppercase rounded-full hover:bg-white/10 transition-colors">Our Story</a>
            </div>
          </div>
        </div>
      </section>

      {/* SHOP */}
      <section ref={shopRef} id="shop" className="scroll-mt-20 py-16 sm:py-24 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center mb-12">
          <p className="text-sm font-medium tracking-[0.3em] uppercase mb-3" style={{ color: accent }}>Collection</p>
          <h2 className="text-3xl sm:text-4xl lg:text-5xl font-light tracking-tight">Shop Our Range</h2>
        </div>
        {!orderingAvailable && <div role={loadingShared ? "status" : "alert"} className="mb-6 rounded-2xl bg-amber-50 p-4 text-sm text-amber-900">
          {loadingShared ? "Updating catalog availability…" : "Could not reach the catalog on this connection. Orders are paused."} The preview may be out of date.
          {!loadingShared && onRetryCatalog && <button type="button" onClick={onRetryCatalog} className="ml-2 font-bold underline">Retry</button>}
        </div>}
        <div className="mb-10 space-y-6">
          <div className="max-w-md mx-auto relative">
            <svg className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" /></svg>
            <input type="text" placeholder="Search products..." value={search} onChange={(e) => setSearch(e.target.value)} className="w-full pl-12 pr-4 py-3 border border-gray-200 rounded-full bg-white text-sm focus:outline-none transition-colors" />
          </div>
          <div className="flex flex-wrap justify-center gap-2 sm:gap-3">
            {categories.map((cat) => (
              <button key={cat} onClick={() => setActiveCat(cat)} className={`px-5 py-2.5 rounded-full text-sm font-medium transition-all ${activeCat === cat ? "bg-[#1a1a1a] text-white" : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"}`}>{cat}</button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
          {filtered.map((product) => {
            const stock = totalStock(product);
            const vars = getVariants(product);
            return (
              <div key={product.id} className="group bg-white rounded-2xl sm:rounded-3xl overflow-hidden border border-gray-100 hover:shadow-xl hover:shadow-black/5 transition-all duration-300 cursor-pointer" onClick={() => openProduct(product)}>
                <div className="relative aspect-square overflow-hidden bg-gray-100">
                  <ProductPhoto src={product.image} alt={product.name} />
                  {product.badge && <span className="absolute top-3 left-3 px-3 py-1 text-white text-[10px] sm:text-xs font-bold uppercase tracking-wider rounded-full" style={{ backgroundColor: accent }}>{product.badge}</span>}
                  <span className="absolute bottom-3 right-3 px-2 py-1 bg-white/90 backdrop-blur rounded-full text-[10px] font-bold text-gray-600">{stock} in stock</span>
                </div>
                <div className="p-3 sm:p-5">
                  <p className="text-[10px] sm:text-xs text-gray-400 uppercase tracking-wider">{product.category}</p>
                  <h3 className="mt-1 text-sm sm:text-base font-semibold text-[#1a1a1a] leading-tight">{product.name}</h3>
                  <p className="mt-1 text-[11px] font-medium text-gray-400">{vars.slice(0, 4).map((v) => v.color).join(", ")}{vars.length > 4 && ` +${vars.length - 4} more`}</p>
                  <button type="button" onClick={(e) => { e.stopPropagation(); openProduct(product); }} className="mt-2 text-xs font-semibold underline text-gray-500">View details</button>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="text-base sm:text-lg font-bold text-[#1a1a1a]">{K(product.unitPrice)}</span>
                    <button aria-label={`Add ${product.name} to cart`} disabled={!orderingAvailable || orderPending || !!pendingOrder || orphanPending || ambiguousVariant(product, vars[0].color) || Math.min(100, variantStock(product, vars[0].color)) <= (cart.find(i => i.product.id === product.id && i.color === vars[0].color)?.qty ?? 0)} onClick={(e) => { e.stopPropagation(); addToCart(product, vars[0].color); }} className="disabled:opacity-40 w-8 h-8 sm:w-10 sm:h-10 flex items-center justify-center bg-[#1a1a1a] text-white rounded-full hover:opacity-80 transition-colors">
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" /></svg>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        {filtered.length === 0 && <div className="text-center py-20"><p className="text-4xl mb-4">🔍</p><p className="text-xl font-semibold">No products found</p></div>}
      </section>

      {/* ABOUT */}
      <section id="about" className="scroll-mt-20 bg-[#1a1a1a] text-white py-20 sm:py-28">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="grid lg:grid-cols-2 gap-12 lg:gap-20 items-center">
            <div>
              <p className="text-sm font-medium tracking-[0.3em] uppercase mb-4" style={{ color: accent }}>About Us</p>
              <h2 className="text-3xl sm:text-4xl lg:text-5xl font-light tracking-tight leading-tight">{settings.businessName}</h2>
              <div className="mt-6 space-y-4 text-white/60 text-base sm:text-lg leading-relaxed">
                <p>Born in Zambia, built for style. We curate the best in streetwear, accessories, beauty, and electronics, sourced globally and priced fairly in Kwacha.</p>
                <p>From Mea Culpa tees to designer perfumes, every item in our range is hand-picked for quality and value.</p>
              </div>
            </div>
            <div className="relative aspect-[4/5] rounded-3xl overflow-hidden"><img src={settings.aboutImage} alt="" loading="lazy" decoding="async" className="w-full h-full object-cover" /></div>
          </div>
        </div>
      </section>

      {/* CONTACT */}
      <section id="contact" className="scroll-mt-20 py-20 sm:py-28 bg-[#f5f0eb]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 text-center">
          <p className="text-sm font-medium tracking-[0.3em] uppercase mb-4" style={{ color: accent }}>Get In Touch</p>
          <h2 className="text-3xl sm:text-4xl font-light tracking-tight mb-8">Let's Connect</h2>
          <div className="grid sm:grid-cols-3 gap-6 mb-12">
            {[
              ["📍", settings.location, `https://maps.google.com/?q=${encodeURIComponent(settings.location)}`],
              ["📞", settings.phone, phoneHref],
              ["✉️", settings.email, `mailto:${settings.email}`],
            ].map(([icon, text, href]) => (
              <a key={text} href={href} target="_blank" rel="noreferrer" className="bg-white rounded-2xl p-6 shadow-sm transition hover:-translate-y-1 hover:shadow-lg">
                <p className="text-2xl mb-2">{icon}</p>
                <p className="text-sm font-medium text-gray-700">{text}</p>
              </a>
            ))}
          </div>
          <div className="flex flex-wrap justify-center gap-3">
            <a href={phoneHref} className="px-6 py-3 bg-[#1a1a1a] text-white text-sm font-medium rounded-full">📞 Call</a>
            <a href={`https://wa.me/${cleanWhatsapp}`} target="_blank" rel="noreferrer" className="px-6 py-3 bg-[#25D366] text-white text-sm font-medium rounded-full">WhatsApp</a>
            <a href={instagramHref} target="_blank" rel="noreferrer" className="px-6 py-3 bg-gradient-to-r from-purple-500 to-pink-500 text-white text-sm font-medium rounded-full">Instagram</a>
            <a href={facebookHref} target="_blank" rel="noreferrer" className="px-6 py-3 bg-[#1877F2] text-white text-sm font-medium rounded-full">Facebook</a>
            <a href={`mailto:${settings.email}`} className="px-6 py-3 bg-[#1a1a1a] text-white text-sm font-medium rounded-full">✉️ Email</a>
          </div>
        </div>
      </section>

      <footer className="bg-[#1a1a1a] text-white/40 py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-sm font-light tracking-[0.25em]">{settings.businessName.toUpperCase().replace(" & ", "&")}</p>
          <p className="text-xs">© {new Date().getFullYear()} {settings.businessName} All rights reserved. {settings.location}.</p>
        </div>
      </footer>

      </>}

      {selectedProduct && lightboxIndex !== null && (
        <div ref={lightboxRef} role="dialog" aria-modal="true" aria-label={`${selectedProduct.name} full photos`} tabIndex={-1}
          onKeyDown={(event) => {
            if (event.key === "Escape") { event.preventDefault(); setLightboxIndex(null); }
            if (event.key === "ArrowLeft") { event.preventDefault(); goToLightboxPhoto(lightboxIndex - 1); }
            if (event.key === "ArrowRight") { event.preventDefault(); goToLightboxPhoto(lightboxIndex + 1); }
            if (event.key === "Tab") {
              const buttons = Array.from(lightboxRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
              const first = buttons[0], last = buttons[buttons.length - 1];
              if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
              else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
            }
          }} className="fixed inset-0 z-[100] flex flex-col bg-[#151310]/95 text-white outline-none">
          <div className="flex items-center justify-between gap-4 px-4 py-3 sm:px-8">
            <div><p className="font-semibold">{selectedProduct.name}</p><p className="text-xs text-white/70">Swipe or use the arrows to see photos</p></div>
            <button type="button" aria-label="Close full photos" onClick={() => setLightboxIndex(null)} className="rounded-full bg-white/15 px-4 py-2 text-sm font-semibold hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-white">Close ✕</button>
          </div>
          <div className="relative min-h-0 flex-1">
            <div ref={lightboxScrollRef} aria-label="Full photo slides" onScroll={(event) => {
              const el = event.currentTarget;
              if (el.clientWidth) setLightboxIndex(Math.max(0, Math.min(lightboxPhotos.length - 1, Math.round(el.scrollLeft / el.clientWidth))));
            }} className="flex h-full snap-x snap-mandatory overflow-x-auto overscroll-x-contain scrollbar-hide">
              {lightboxPhotos.map(({ media, mediaIndex }, index) => (
                <figure key={mediaIndex} className="m-0 flex h-full w-full flex-shrink-0 snap-start flex-col items-center justify-center px-2 pb-12">
                  <img draggable={false} src={media.url} alt={"example" in media && media.example ? `${selectedProduct.category} illustrative example, not the actual item` : `${selectedProduct.name} full photo ${index + 1}`} className="min-h-0 w-full flex-1 object-contain" />
                  {"example" in media && media.example && <figcaption className="mt-3 text-center text-sm text-white/80">Illustrative example · not the actual item</figcaption>}
                </figure>
              ))}
            </div>
            {lightboxPhotos.length > 1 && <button type="button" aria-disabled={lightboxIndex === 0} aria-label="Previous full photo" onClick={() => goToLightboxPhoto(lightboxIndex - 1)} className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-white/20 w-10 h-10 text-2xl hover:bg-white/30 aria-disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-white sm:left-5">‹</button>}
            {lightboxPhotos.length > 1 && <button type="button" aria-disabled={lightboxIndex === lightboxPhotos.length - 1} aria-label="Next full photo" onClick={() => goToLightboxPhoto(lightboxIndex + 1)} className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-white/20 w-10 h-10 text-2xl hover:bg-white/30 aria-disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-white sm:right-5">›</button>}
            <p aria-live="polite" className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-xs">{lightboxIndex + 1} / {lightboxPhotos.length}</p>
          </div>
        </div>
      )}

      {/* PRODUCT DETAILS PAGE */}
      {selectedProduct && (
        <main aria-label={`${selectedProduct.name} details`} className="min-h-screen bg-[#faf8f5]">
          <div className="sticky top-0 z-40 border-b border-[#eae4dc] bg-white/90 backdrop-blur-xl">
            <div className="mx-auto flex max-w-7xl items-center justify-between gap-2 px-4 py-3 sm:px-8 sm:py-4">
              <button type="button" onClick={closeProduct} className="group flex items-center gap-2 rounded-full border border-[#e8e1d8] bg-white px-3 py-2.5 text-xs font-semibold transition hover:border-[#b08d57] hover:bg-[#faf5ef] sm:px-5 sm:text-sm"><span aria-hidden="true" className="text-base transition-transform group-hover:-translate-x-1">←</span> Back to shop</button>
              <span className="hidden text-sm font-light tracking-[0.24em] sm:block">{settings.businessName.toUpperCase()}</span>
              <div className="flex items-center gap-3"><button type="button" onClick={() => setOrdersOpen(true)} className="text-xs font-bold">My orders</button><button type="button" onClick={() => setCartOpen(true)} className="rounded-full bg-[#1a1a1a] px-5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#5c4a38] sm:text-sm">Bag ({cartCount})</button></div>
            </div>
          </div>
          <div className="detail-entrance mx-auto max-w-7xl px-4 pb-20 pt-6 sm:px-8 sm:pt-9">
            <p className="mb-6 text-[10px] font-semibold uppercase tracking-[0.18em] text-[#a49b90] sm:mb-8 sm:text-xs">Shop <span className="mx-1 text-[#d1c4b1]">/</span> {selectedProduct.category} <span className="mx-1 text-[#d1c4b1]">/</span> <span className="text-[#6d5d4c]">{selectedProduct.name}</span></p>
            <div className="grid gap-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-12 xl:gap-16">
              <div className="min-w-0 lg:sticky lg:top-24">
                <div className="relative aspect-square overflow-hidden rounded-[1.75rem] bg-[#eeeae5] shadow-[0_18px_50px_rgba(56,39,22,0.10)] sm:rounded-[2.25rem] sm:aspect-[4/3]">
                  <div ref={mediaRef} onScroll={(e) => { const el = e.currentTarget; if (el.clientWidth) setMediaIndex(Math.round(el.scrollLeft / el.clientWidth)); }} className="flex h-full overflow-x-auto snap-x snap-mandatory scrollbar-hide">
                    <button type="button" aria-label={`View ${selectedProduct.name} photo in full`} onClick={(e) => openLightbox(0, e.currentTarget)} className="snap-start w-full flex-shrink-0 h-full cursor-zoom-in"><ProductPhoto src={modalImage} alt={selectedProduct.name} loading="eager" /></button>
                    {displayGallery.map((media, idx) => (
                      <div key={idx} className="relative snap-start w-full flex-shrink-0 h-full overflow-hidden">
                        {media.type === "video" ? <video src={media.url} controls playsInline preload="metadata" aria-label={`${selectedProduct.name} video`} className="w-full h-full object-contain bg-[#eeeae5]" /> : <button type="button" aria-label={`View photo ${idx + 2} in full`} onClick={(e) => openLightbox(idx + 1, e.currentTarget)} className="h-full w-full cursor-zoom-in"><ProductPhoto src={media.url} alt={media.example ? `${selectedProduct.category} illustrative example, not the actual item` : `${selectedProduct.name} photo ${idx + 2}`} /></button>}
                        {"example" in media && media.example && <span className="absolute bottom-3 left-3 max-w-[70%] rounded-full bg-white/95 px-3 py-2 text-[10px] font-semibold text-gray-700 sm:text-xs">Illustrative example · not the actual item</span>}
                      </div>
                    ))}
                  </div>
                  {selectedProduct.badge && <span className="absolute top-4 left-4 rounded-full px-4 py-2 text-[10px] font-bold uppercase tracking-[0.14em] text-white shadow-lg sm:top-6 sm:left-6" style={{ backgroundColor: accent }}>{selectedProduct.badge}</span>}
                  {mediaIndex > 0 && <button type="button" aria-label="Previous photo or video" onClick={() => goToMedia(mediaIndex - 1)} className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-white/95 w-10 h-10 font-bold text-xl shadow transition hover:scale-110 sm:left-5">‹</button>}
                  {mediaIndex < displayGallery.length && <button type="button" aria-label="Next photo or video" onClick={() => goToMedia(mediaIndex + 1)} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-white/95 w-10 h-10 font-bold text-xl shadow transition hover:scale-110 sm:right-5">›</button>}
                  <span aria-hidden="true" className="pointer-events-none absolute bottom-4 right-4 rounded-full bg-[#1a1a1a]/70 px-3 py-1.5 text-[10px] font-semibold tracking-wider text-white backdrop-blur-sm">{String(mediaIndex + 1).padStart(2, "0")} / {String(displayGallery.length + 1).padStart(2, "0")}</span>
                </div>
                <div className="mt-5 flex items-center justify-between gap-4"><p className="text-[10px] font-bold uppercase tracking-[0.2em] text-[#97836c]">A closer look</p><p className="text-xs text-[#a49b90]">Tap a photo to view in full · swipe to explore</p></div>
                <div className="mt-3 flex gap-3 overflow-x-auto pb-2" aria-label="Product media">
                  {[{ type: "image" as const, url: modalImage }, ...displayGallery].map((media, index) => (
                    <button key={index} type="button" aria-label={`View media ${index + 1}`} aria-pressed={mediaIndex === index} onClick={() => goToMedia(index)} className={`relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-2xl border-2 transition hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b08d57] ${mediaIndex === index ? "border-[#1a1a1a] shadow-md" : "border-transparent opacity-75 hover:opacity-100"}`}>
                      {media.type === "video" ? <span className="flex h-full w-full items-center justify-center bg-[#e8e2da] text-2xl">▶</span> : <ProductPhoto src={media.url} alt="" />}
                      {"example" in media && media.example && <span className="absolute bottom-0 left-0 right-0 bg-white/95 text-[9px] font-bold text-gray-700">Example</span>}
                    </button>
                  ))}
                </div>
              </div>

              <div className="min-w-0 rounded-[1.75rem] border border-white bg-white p-6 shadow-[0_14px_55px_rgba(76,53,27,0.06)] sm:rounded-[2.25rem] sm:p-9">
                <div className="flex items-center gap-3"><span className="h-px w-8" style={{ backgroundColor: accent }} /><p className="text-[10px] font-bold uppercase tracking-[0.25em]" style={{ color: accent }}>{selectedProduct.category} · {settings.businessName}</p></div>
                <h1 className="mt-5 font-serif text-4xl leading-[1.05] tracking-tight text-[#24201c] sm:text-5xl">{selectedProduct.name}</h1>
                <div className="mt-5 flex flex-wrap items-center gap-3"><p className="text-2xl font-bold tracking-tight text-[#1a1a1a]">{K(selectedProduct.unitPrice)}</p><span className="rounded-full bg-[#f6f0e8] px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-[#947754]">Zambian Kwacha</span></div>
                <p className="mt-5 text-sm leading-7 text-[#736d67] whitespace-pre-line sm:text-base">{selectedProduct.description || "Contact us to learn more about this item."}</p>
                {(selectedProduct.details ?? starterProductDetails(selectedProduct)) && <section className="mt-7 rounded-2xl border border-[#eee6dc] bg-[#fbf8f3] p-5"><div className="flex items-center gap-3"><span aria-hidden="true" className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-lg" style={{ color: accent }}>✦</span><h2 className="text-xs font-bold uppercase tracking-[0.14em]">Product information</h2></div><p className="mt-3 text-sm leading-relaxed text-[#736d67] whitespace-pre-line">{selectedProduct.details ?? starterProductDetails(selectedProduct)}</p></section>}
                <div className="mt-8">
                  <div className="mb-3 flex items-center justify-between gap-2"><h2 className="text-xs font-bold uppercase tracking-[0.16em] text-[#49413a]">Choose an option &amp; view stock</h2><span className="text-xs font-semibold" style={{ color: accent }}>{selectedColor}</span></div>
                  <div className="grid gap-2 sm:grid-cols-2">{selectedVariants.map((variant, variantIndex) => {
                    const active = selectedColor === variant.color && selectedVariantIndex === variantIndex;
                    const inCart = cart.find((i) => i.product.id === selectedProduct.id && i.color === variant.color)?.qty ?? 0;
                    const swatch = swatchFor(variant.color);
                    return <button key={`${variant.color}-${variantIndex}`} type="button" onClick={() => { setSelectedColor(variant.color); setSelectedVariantIndex(variantIndex); goToMedia(0); }} aria-pressed={active} className={`flex min-h-14 items-center justify-between gap-2 rounded-2xl border p-3 text-left transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b08d57] ${active ? "border-[#b08d57] bg-[#faf5ed] shadow-sm" : "border-[#eeeae4] bg-white hover:border-[#d8c6ad]"}`}>
                      <span className="flex min-w-0 items-center gap-2.5 text-sm font-bold">{variant.image ? <img src={variant.image} alt="" className="h-9 w-9 rounded-xl bg-[#eeeae5] object-contain" /> : swatch ? <span aria-hidden="true" className="h-5 w-5 flex-shrink-0 rounded-full border border-black/10 shadow-sm" style={{ backgroundColor: swatch }} /> : <span aria-hidden="true" className="h-2 w-2 flex-shrink-0 rounded-full bg-[#c9b499]" />}{variant.color}</span>
                      <span className={`shrink-0 text-[11px] font-semibold ${variant.stock > 0 ? "text-green-700" : "text-red-600"}`}>{variant.stock} left{inCart ? ` · ${inCart} in bag` : ""}</span>
                    </button>;
                  })}</div>
                </div>
                <div className="mt-6 flex items-center justify-between gap-2 text-sm"><span className="font-semibold">{selectedColor}</span><span className={`rounded-full px-3 py-1.5 text-xs font-semibold ${colorStock > 0 ? "bg-[#edf6ee] text-green-700" : "bg-red-50 text-red-600"}`}>{selectedAmbiguous ? "Contact for availability" : colorStock > 0 ? `${colorStock} available` : "Out of stock"}{cartQtyForColor > 0 ? ` (${cartQtyForColor} in bag)` : ""}</span></div>
                {selectedAmbiguous && <p role="status" className="mt-3 text-sm text-amber-800">This option needs clarification before ordering. Please contact the store.</p>}
                <button disabled={!orderingAvailable || orderPending || !!pendingOrder || orphanPending || selectedAmbiguous || Math.min(100, colorStock) <= cartQtyForColor} onClick={() => addToCart(selectedProduct, selectedColor)} className="mt-4 w-full rounded-full bg-[#1a1a1a] px-4 py-4 font-semibold text-white shadow-lg shadow-black/10 transition hover:-translate-y-0.5 hover:bg-[#51402f] hover:shadow-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#b08d57] disabled:translate-y-0 disabled:bg-gray-300 disabled:shadow-none">{!orderingAvailable ? (loadingShared ? "Updating availability…" : "Ordering unavailable") : selectedAmbiguous ? "Contact us about this option" : (pendingOrder || orphanPending) ? "Resolve your previous order first" : colorStock <= 0 ? "Out of stock" : cartQtyForColor >= Math.min(100, colorStock) ? "Maximum available in cart" : `Add ${selectedColor} to Cart — ${K(selectedProduct.unitPrice)}`}</button>
                {cartCount > 0 && <button type="button" onClick={() => setCartOpen(true)} className="mt-3 w-full rounded-full border border-[#d8c6ad] px-4 py-3 text-sm font-semibold">View bag ({cartCount})</button>}
                <div className="mt-6 flex gap-4 border-t border-[#f0ece6] pt-6 text-sm text-gray-600"><span aria-hidden="true" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f5ede2] text-lg" style={{ color: accent }}>↗</span><div><h2 className="font-bold text-[#3a332c]">Ordering &amp; delivery</h2><p className="mt-1 leading-relaxed text-[#807970]">Choose your delivery location at checkout to see the applicable fee. Questions? <a className="font-semibold underline underline-offset-2" style={{ color: accent }} href={`https://wa.me/${cleanWhatsapp}`} target="_blank" rel="noreferrer">Contact us on WhatsApp</a>.</p></div></div>
              </div>
            </div>
            {storefrontProducts.filter(p => p.id !== selectedProduct.id && p.category === selectedProduct.category).length > 0 && <section className="mt-16 border-t border-[#e7ded2] pt-10 sm:mt-24"><div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-[10px] font-bold uppercase tracking-[0.25em]" style={{ color: accent }}>The collection</p><h2 className="mt-2 font-serif text-3xl text-[#24201c] sm:text-4xl">You may also like</h2></div><p className="text-sm text-[#92877b]">Explore more from {selectedProduct.category} →</p></div><div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-6">{storefrontProducts.filter(p => p.id !== selectedProduct.id && p.category === selectedProduct.category).slice(0, 3).map(p => <button key={p.id} onClick={() => openProduct(p)} className="group overflow-hidden rounded-[1.5rem] border border-[#eeeae4] bg-white text-left transition hover:-translate-y-1 hover:shadow-xl hover:shadow-[#5c4a38]/10"><div className="aspect-square overflow-hidden bg-gray-100"><div className="h-full"><ProductPhoto src={p.image} alt={p.name} /></div></div><div className="p-4 sm:p-5"><p className="text-[10px] font-semibold uppercase tracking-wider text-[#aa9780]">{p.category}</p><p className="mt-1 font-semibold">{p.name}</p><p className="mt-2 text-sm font-bold">{K(p.unitPrice)}</p></div></button>)}</div></section>}
          </div>
        </main>
      )}

      {ordersOpen && <div className="fixed inset-0 z-[70] flex justify-end bg-black/40" onClick={() => setOrdersOpen(false)}>
        <section ref={ordersDialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="My orders" className="h-full w-full overflow-y-auto bg-white p-5 sm:max-w-md" onClick={event => event.stopPropagation()}>
          <div className="flex items-center justify-between"><h2 className="text-xl font-bold">My orders</h2><button type="button" onClick={() => setOrdersOpen(false)} aria-label="Close my orders" className="rounded-full border px-4 py-2">Close</button></div>
          <p className="mt-3 text-sm text-gray-600">Receipts are stored only in this browser on this device and address. They can be cleared by the browser and do not show live order status. Contact the store for updates.</p>
          {receipts.length === 0 ? <p className="mt-8 text-sm text-gray-600">No saved receipts on this browser yet.</p> : <div className="mt-5 space-y-4">{receipts.map((receipt, index) => <article key={`${receipt.reference}-${index}`} className="rounded-2xl border border-gray-200 p-4">
            <p className="font-bold">Order request sent</p><p className="mt-1 break-all text-sm">{receipt.reference ? `Reference: ${receipt.reference}` : "Reference unavailable — contact the store."}</p>
            <p className="mt-1 text-xs text-gray-500">{new Date(receipt.createdAt).toLocaleString()}</p>
            <ul className="mt-3 space-y-1 text-sm">{receipt.items.map((item, i) => <li key={i}>{item.qty} × {item.name} · {item.color} — {K(item.price * item.qty)}</li>)}</ul>
            <p className="mt-3 text-sm">Delivery: {K(receipt.deliveryFee)}</p><p className="mt-1 font-bold">Total: {K(receipt.total)}</p>
            <p className="mt-2 text-xs text-gray-600">Not a payment confirmation. Stock is not reserved.</p>
            <a href={`https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent(`Hello, I would like an update on my order${receipt.reference ? ` ${receipt.reference}` : ""}.`)}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm font-semibold underline">Ask the store about this order</a>
            <button type="button" onClick={() => { if (!window.confirm("Remove this local receipt? This does not cancel the order.")) return; const next = receipts.filter((_, i) => i !== index); setReceipts(next); if (!stored("localStorage", storage => writeReceipts(storage, next), false)) setReceiptStored(false); }} className="mt-4 block text-xs text-gray-600 underline">Remove this receipt from this browser</button>
          </article>)}</div>}
        </section>
      </div>}

      {/* CART DRAWER */}
      {cartOpen && (
        <div className="fixed inset-0 z-[60] flex justify-end bg-black/40 backdrop-blur-sm" onClick={() => setCartOpen(false)}>
          <div ref={cartDialogRef} role="dialog" aria-modal="true" aria-label="Your cart" tabIndex={-1} className="bg-white w-full sm:w-[420px] h-full flex flex-col" onClick={(e) => e.stopPropagation()}>
            {/* Fixed header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 shrink-0">
              <div><h2 className="text-lg font-semibold">Your Cart ({cartCount})</h2><p className="text-xs text-gray-500">Saved on this browser when available · availability confirmed at checkout</p></div>
              <button aria-label="Close cart" onClick={() => setCartOpen(false)} className="p-2 hover:bg-gray-100 rounded-full"><svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>
            </div>

            {/* Scrollable body — items + checkout together */}
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {cartNotice && <p role="status" className="mb-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{cartNotice}</p>}
              {orphanPending && !pendingOrder ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <h3 className="font-bold">Previous order outcome not confirmed</h3>
                <p className="mt-2">An earlier order request may have reached the store, but its retry details are no longer available in this tab. Contact the store before placing another order to avoid a duplicate.</p>
                <a href={`https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent("Hello, please help me check whether my earlier order request was received.")}`} target="_blank" rel="noreferrer" className="mt-3 block font-bold underline">Contact the store</a>
                <button type="button" onClick={() => { if (window.confirm("Only clear this warning after the store confirms what happened. Placing another order could create a duplicate. Continue?")) { stored("localStorage", storage => { clearPendingMarker(storage); return true; }, false); setOrphanPending(false); } }} className="mt-4 text-xs underline">Clear warning after contacting the store</button>
              </div> : pendingOrder ? <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
                <h3 className="font-bold">Order outcome not confirmed</h3>
                <p className="mt-2">Your previous request may already have reached the store. Retry the same request or contact the owner before placing another order.</p>
                <p className="mt-2">{pendingStored ? "The request details are temporarily kept in this browser tab to allow a safe retry." : "This browser could not retain the request after a reload. Please contact the owner before placing another order."}</p>
                {orderError && <p role="alert" className="mt-2">{orderError}</p>}
                <button type="button" disabled={orderPending || !orderingAvailable} onClick={() => sendOrder(pendingOrder, true)} className="mt-4 w-full rounded-full bg-[#1a1a1a] px-4 py-3 font-bold text-white disabled:opacity-50">{orderPending ? "Checking your request…" : "Retry the same order request"}</button>
                <a href={`https://wa.me/${cleanWhatsapp}?text=${encodeURIComponent("Hello, I need help checking whether my order request was received.")}`} target="_blank" rel="noreferrer" className="mt-3 block text-center font-bold underline">Contact the store</a>
                <button type="button" disabled={orderPending} onClick={() => { if (window.confirm("Only clear this request after the store confirms what happened. Clearing it and placing another order could create a duplicate. Continue?")) { stored("sessionStorage", storage => { clearPending(storage); return true; }, false); stored("localStorage", storage => { clearPendingMarker(storage); return true; }, false); setPendingOrder(null); setOrderError(""); } }} className="mt-4 block w-full text-center text-xs underline">Clear request after contacting the store</button>
              </div> : cart.length === 0 && !orderSuccess ? (
                <div className="text-center py-20"><p className="text-5xl mb-4">🛒</p><p className="font-semibold text-gray-900">Cart is empty</p>{orderError && <p role="alert" className="mt-4 text-sm text-red-700">{orderError}</p>}</div>
              ) : (
                <>
                  {/* Cart Items */}
                  <div className="space-y-3">
                    {cart.map((item) => (
                      <div key={`${item.product.id}-${item.color}`} className="flex gap-3 p-3 bg-gray-50 rounded-2xl">
                        <img src={variantImage(item.product, item.color)} alt="" className="w-16 h-16 sm:w-20 sm:h-20 rounded-xl bg-[#eeeae5] object-contain shrink-0" />
                        <div className="flex-1 min-w-0">
                          <p className="font-semibold text-sm truncate">{item.product.name}</p>
                          <p className="text-sm text-gray-500">{K(item.product.unitPrice)} | {item.color}</p>
                          <div className="mt-2 flex items-center gap-3">
                            <button aria-label={`Decrease ${item.product.name} quantity`} disabled={orderPending} onClick={() => updateQty(item.product.id, item.color, -1)} className="w-7 h-7 flex items-center justify-center bg-white border border-gray-200 rounded-full text-sm font-bold">−</button>
                            <span className="text-sm font-bold w-6 text-center">{item.qty}</span>
                            <button aria-label={`Increase ${item.product.name} quantity`} disabled={orderPending || item.qty >= Math.min(100, variantStock(item.product, item.color))} onClick={() => updateQty(item.product.id, item.color, 1)} className="w-7 h-7 flex items-center justify-center bg-white border border-gray-200 rounded-full text-sm font-bold">+</button>
                          </div>
                        </div>
                        <div className="flex flex-col items-end justify-between shrink-0">
                          <button aria-label={`Remove ${item.product.name}`} disabled={orderPending} onClick={() => removeFromCart(item.product.id, item.color)} className="text-gray-400 hover:text-red-500"><svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="m14.74 9-.346 9m-4.788 0L9.26 9m9.968-3.21c.342.052.682.107 1.022.166m-1.022-.165L18.16 19.673a2.25 2.25 0 0 1-2.244 2.077H8.084a2.25 2.25 0 0 1-2.244-2.077L4.772 5.79m14.456 0a48.108 48.108 0 0 0-3.478-.397m-12 .562c.34-.059.68-.114 1.022-.165m0 0a48.11 48.11 0 0 1 3.478-.397m7.5 0v-.916c0-1.18-.91-2.164-2.09-2.201a51.964 51.964 0 0 0-3.32 0c-1.18.037-2.09 1.022-2.09 2.201v.916m7.5 0a48.667 48.667 0 0 0-7.5 0" /></svg></button>
                          <p className="text-sm font-bold">{K(item.product.unitPrice * item.qty)}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Checkout Section */}
                  <div className="mt-6 space-y-4">
                    {orderSuccess ? (
                      <div className="rounded-2xl bg-green-50 p-4 text-center">
                        <p role="status" className="text-sm font-bold text-green-700">{orderSuccess}</p>
                        <p className="mt-2 text-xs text-green-800">{receiptStored ? "A receipt is saved in My orders on this browser only. Save or screenshot your reference." : "This browser could not save your receipt. Please screenshot or write down the reference now."}</p>
                        {orderReference && <p className="mt-2 break-all text-xs font-semibold text-green-800">Order reference: {orderReference}</p>}
                        <p className="mt-2 text-xs text-green-600">Choose how to send your order details to the owner:</p>
                        <div className="mt-3 grid grid-cols-3 gap-2">
                          <a href={checkoutUrl} target="_blank" rel="noreferrer" className="rounded-full bg-[#25D366] px-3 py-3 text-xs font-bold text-white text-center">WhatsApp</a>
                          <a href={emailUrl} className="rounded-full bg-gray-200 px-3 py-3 text-xs font-bold text-gray-700 text-center">Email</a>
                          <a href={smsUrl} className="rounded-full bg-gray-200 px-3 py-3 text-xs font-bold text-gray-700 text-center">SMS</a>
                        </div>
                        <button type="button" onClick={() => { setCartOpen(false); setOrdersOpen(true); }} className="mt-3 block w-full text-xs font-bold underline">View my orders</button>
                        <button type="button" onClick={startAnotherOrder} className="mt-4 rounded-full bg-[#1a1a1a] px-5 py-3 text-xs font-bold text-white">Start another order</button>
                      </div>
                    ) : (
                      <>
                        <div className="grid grid-cols-2 gap-3">
                          <input value={customerName} onChange={(e) => setCustomerName(e.target.value)} placeholder="Full Name" className="rounded-2xl border border-gray-200 px-4 py-3 text-sm outline-none" />
                          <input value={customerPhone} onChange={(e) => setCustomerPhone(e.target.value)} placeholder="Phone Number" className="rounded-2xl border border-gray-200 px-4 py-3 text-sm outline-none" />
                          <input value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} placeholder="Email (optional)" className="rounded-2xl border border-gray-200 px-4 py-3 text-sm outline-none" />
                          <textarea value={orderNote} onChange={(e) => setOrderNote(e.target.value)} placeholder="Order note (optional)" className="rounded-2xl border border-gray-200 px-4 py-3 text-sm outline-none resize-none" rows={2} />
                        </div>
                        <div>
                          <label className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">Delivery Location</label>
                          <select value={selectedDelivery?.id ?? ""} onChange={(e) => setDeliveryLocationId(e.target.value)} className="mt-2 w-full rounded-2xl border border-gray-200 px-4 py-3 text-sm outline-none bg-white">
                            {deliveryLocations.map((loc) => (
                              <option key={loc.id} value={loc.id}>
                                {loc.name} — {loc.fee === 0 ? "Free" : `K${loc.fee}`}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor="payment-preference" className="text-xs font-bold uppercase tracking-[0.14em] text-gray-400">Payment preference</label>
                          <select id="payment-preference" value={paymentPreference} onChange={e => setPaymentPreference(e.target.value as typeof paymentPreference)} disabled={orderPending} className="mt-2 w-full rounded-2xl border border-gray-200 px-4 py-3 text-sm outline-none bg-white">
                            <option value="">Choose a payment preference</option>
                            <option value="mobile_money">Manual mobile money transfer</option>
                            <option value="on_delivery_pickup">Pay on delivery or pickup</option>
                          </select>
                          <p className="mt-2 text-xs text-gray-600">The owner will confirm availability and payment arrangements. Do not send money until the owner confirms.</p>
                        </div>
                        <div className="rounded-2xl bg-gray-50 p-4 space-y-2">
                          <div className="flex justify-between text-sm font-bold text-gray-500"><span>Subtotal</span><span>{K(cartTotal)}</span></div>
                          <div className="flex justify-between text-sm font-bold text-gray-500"><span>Delivery Fee</span><span>{deliveryFee === 0 ? "Free" : `K${deliveryFee}`}</span></div>
                          <div className="flex justify-between text-lg font-bold border-t border-gray-200 pt-2"><span>Grand Total</span><span>{K(grandTotal)}</span></div>
                        </div>
                        <p className="text-xs leading-relaxed text-gray-600">Submitting sends an order request; no payment is collected here. Stock is not reserved, and the owner will confirm availability. To retry safely if the connection fails, your request and contact details are temporarily kept in this browser tab until confirmed or cleared.</p>
                        {orderError && <p role="alert" className="text-sm text-red-700">{orderError}</p>}
                        <button onClick={submitOrder} disabled={orderPending || !orderingAvailable} className="block w-full rounded-full py-4 text-center font-semibold text-white transition-colors disabled:opacity-50" style={{ backgroundColor: accent }}>{orderPending ? "Submitting…" : "Submit Order to Owner"}</button>
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
