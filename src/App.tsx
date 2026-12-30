import { lazy, Suspense, useEffect, useRef, useState } from "react";
import StoreFront from "./pages/StoreFront";
import snapshot from "virtual:storefront-snapshot";
const OwnerDashboard = lazy(() => import("./pages/OwnerDashboard"));
import { iPhones as defaultIPhones, orders as defaultOrders, products as defaultProducts, sales as defaultSales, settings as defaultSettings, defaultDeliveryLocations, type BusinessSettings, type CustomerOrder, type IPhoneModel, type Product, type Sale, type DeliveryLocation } from "./data";
import { ApiError, getSession, loadAllBlobs, debouncedSave, login, logout, createOrder, editOrder, cancelSaves, flushSaves, setInventoryRevision } from "./lib/blobsClient";

// Public fallback only; owner defaults and saved settings remain unchanged.
const publicFallbackSettings = { ...defaultSettings, location: "Kitwe, Zambia", phone: "+260 776 070 758", whatsapp: "+260776070758", email: "Eliahmadz@icloud.com" };

function useOwnerSave(key: string, value: unknown, owner: boolean, onError: (message: string) => void, skip?: { current: boolean }) {
  const active = useRef(false);
  useEffect(() => {
    if (!owner) { active.current = false; return; }
    if (!active.current) { active.current = true; return; }
    if (skip?.current) { skip.current = false; return; }
    debouncedSave(key, value, onError);
  }, [key, value, owner, onError, skip]);
}

export default function App() {
  const [view, setView] = useState<"store" | "login" | "owner">("store");
  const [loading, setLoading] = useState(true);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const viewRef = useRef(view);
  viewRef.current = view;
  const [shared, setShared] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [notificationsConfigured, setNotificationsConfigured] = useState({ email: false, sms: false });
  const [products, setProducts] = useState<Product[]>(Array.isArray(snapshot.products) ? snapshot.products as Product[] : defaultProducts);
  const [iPhones, setIPhones] = useState<IPhoneModel[]>(Array.isArray(snapshot.iphones) ? snapshot.iphones as IPhoneModel[] : defaultIPhones);
  const [settings, setSettings] = useState<BusinessSettings>(snapshot.settings && typeof snapshot.settings === "object" ? { ...publicFallbackSettings, ...snapshot.settings as BusinessSettings } : publicFallbackSettings);
  const [sales, setSales] = useState<Sale[]>(defaultSales);
  const [orders, setOrders] = useState<CustomerOrder[]>(defaultOrders);
  const [deliveryLocations, setDeliveryLocations] = useState<DeliveryLocation[]>(Array.isArray(snapshot.deliveryLocations) ? snapshot.deliveryLocations as DeliveryLocation[] : defaultDeliveryLocations);
  const owner = view === "owner";
  const orderRevision = useRef(0);
  const orderUpdates = useRef(0);
  const ordersBeingUpdated = useRef(new Set<string>());
  const skipProductSave = useRef(false);
  const skipPhoneSave = useRef(false);

  function applyData(data: Record<string, unknown>, privateData: boolean) {
    if (privateData) setInventoryRevision(data.inventoryRevision);
    setProducts(Array.isArray(data.products) ? data.products as Product[] : defaultProducts);
    setIPhones(Array.isArray(data.iphones) ? data.iphones as IPhoneModel[] : defaultIPhones);
    const baseSettings = privateData ? defaultSettings : publicFallbackSettings;
    setSettings(data.settings && typeof data.settings === "object" ? { ...baseSettings, ...data.settings as BusinessSettings } : baseSettings);
    setDeliveryLocations(Array.isArray(data.deliveryLocations) ? data.deliveryLocations as DeliveryLocation[] : defaultDeliveryLocations);
    const config = privateData ? data.notificationsConfigured as { email?: boolean; sms?: boolean } | undefined : undefined;
    setNotificationsConfigured({ email: config?.email === true, sms: config?.sms === true });
    setSales(privateData && Array.isArray(data.sales) ? data.sales as Sale[] : defaultSales);
    setOrders(privateData && Array.isArray(data.orders) ? data.orders as CustomerOrder[] : defaultOrders);
  }
  useEffect(() => {
    let cancelled = false;
    let ownerLoaded = false;
    setLoading(true);
    setShared(false);
    // Public catalogue and session run independently, so a stalled session
    // cannot delay the catalog's nine-second deadline or Retry button.
    loadAllBlobs().then(data => {
      if (cancelled || ownerLoaded || viewRef.current !== "store") return;
      applyData(data, false); setShared(true); setLoading(false);
    }).catch(() => {
      if (cancelled || ownerLoaded || viewRef.current !== "store") return;
      setShared(false); setLoading(false);
    });
    if (loadAttempt === 0) {
      getSession().then(async session => {
        if (cancelled || viewRef.current !== "store" || !session.authenticated) return;
        try {
          const data = await loadAllBlobs(true);
          if (cancelled || viewRef.current !== "store") return;
          ownerLoaded = true;
          applyData(data, true); setShared(true); setView("owner"); setLoading(false);
        } catch { /* Public preview remains available if owner data fails. */ }
      }).catch(() => {});
    }
    return () => { cancelled = true; cancelSaves(); };
  }, [loadAttempt]);
  useEffect(() => {
    if (!owner) return;
    const id = window.setInterval(() => {
      const revision = orderRevision.current;
      if (orderUpdates.current) return;
      loadAllBlobs(true).then(data => { if (revision === orderRevision.current && !orderUpdates.current && Array.isArray(data.orders)) setOrders(data.orders as CustomerOrder[]); }).catch(() => {});
    }, 15000);
    return () => window.clearInterval(id);
  }, [owner]);
  useOwnerSave("products", products, owner, setError, skipProductSave);
  useOwnerSave("iphones", iPhones, owner, setError, skipPhoneSave);
  useOwnerSave("settings", settings, owner, setError);
  useOwnerSave("sales", sales, owner, setError);
  useOwnerSave("deliveryLocations", deliveryLocations, owner, setError);

  async function refreshStoreCatalog() {
    const data = await loadAllBlobs();
    applyData(data, false);
    setShared(true);
    return {
      products: Array.isArray(data.products) ? data.products as Product[] : defaultProducts,
      iPhones: Array.isArray(data.iphones) ? data.iphones as IPhoneModel[] : defaultIPhones,
      deliveryLocations: Array.isArray(data.deliveryLocations) ? data.deliveryLocations as DeliveryLocation[] : defaultDeliveryLocations,
    };
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await login(password); const data = await loadAllBlobs(true); applyData(data, true); setShared(true); setPassword(""); setView("owner"); }
    catch (err) { setError(err instanceof Error ? err.message : "Sign-in failed"); }
    finally { setBusy(false); }
  }
  async function signOut() {
    try { await flushSaves(); await logout(); }
    catch (err) {
      if (!(err instanceof ApiError && err.status === 401 && window.confirm("Your session expired and some changes were not saved. Discard unsaved changes and return to the storefront so you can sign in again?"))) {
        setError(`Could not save changes or sign out: ${err instanceof Error ? err.message : "Please retry."}`); return;
      }
      await logout().catch(() => {});
    }
    cancelSaves(); setShared(false); setView("store"); setSales(defaultSales); setOrders(defaultOrders); setError("");
    try { const data = await loadAllBlobs(); applyData(data, false); setShared(true); }
    catch { setShared(false); applyData({}, false); }
  }
  async function updateOrder(id: string, status: CustomerOrder["status"] | "delete") {
    if (ordersBeingUpdated.current.has(id)) throw new Error("This order is already being updated");
    ordersBeingUpdated.current.add(id);
    orderUpdates.current += 1;
    orderRevision.current += 1;
    try {
      await flushSaves();
      await editOrder(id, status);
      setOrders(current => status === "delete" ? current.filter(order => order.id !== id) : current.map(order => order.id === id ? { ...order, status } : order));
      try {
        const data = await loadAllBlobs(true);
        setInventoryRevision(data.inventoryRevision);
        if (Array.isArray(data.products)) { skipProductSave.current = true; setProducts(data.products as Product[]); }
        if (Array.isArray(data.iphones)) { skipPhoneSave.current = true; setIPhones(data.iphones as IPhoneModel[]); }
      } catch {
        setInventoryRevision(undefined);
        setError("Order updated, but inventory could not refresh. Export any unsaved changes and reload before editing inventory.");
      }
    } finally {
      orderRevision.current += 1;
      orderUpdates.current -= 1;
      ordersBeingUpdated.current.delete(id);
    }
  }
  function resetAllData() {
    if (!window.confirm("Reset products, phones, settings, delivery prices and sales to defaults? This overwrites the live data and cannot be undone. Export a backup first.")) return;
    setProducts(defaultProducts); setIPhones(defaultIPhones); setSettings(defaultSettings); setSales(defaultSales); setDeliveryLocations(defaultDeliveryLocations);
    // Orders are intentionally retained; delete individual orders from the Orders tab.
  }
  return <>
    {view === "store" && <StoreFront products={products} iPhones={iPhones} settings={settings} deliveryLocations={deliveryLocations} orderingAvailable={shared} loadingShared={loading} onRetryCatalog={() => setLoadAttempt(attempt => attempt + 1)} onRefreshCatalog={refreshStoreCatalog} onCreateOrder={async order => { if (!shared) throw new Error("Shared storage is unavailable. Please contact the store directly."); return createOrder(order); }} onSwitchToOwner={() => { setError(""); setLoading(false); setView("login"); }} />}
    {view === "login" && <main className="min-h-screen bg-[#fafafa] flex items-center justify-center p-6"><form onSubmit={signIn} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl"><p className="text-xs tracking-widest uppercase text-gray-400 font-bold">Eliah & Co.</p><h1 className="mt-3 text-2xl font-black">Owner sign in</h1><p className="mt-2 text-sm text-gray-500">Enter the owner password to access the dashboard.</p><label className="block mt-6 text-sm font-semibold">Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required className="mt-2 w-full rounded-xl border border-gray-300 px-4 py-3" /></label>{error && <p role="alert" className="mt-3 text-sm text-red-700">{error}</p>}<button disabled={busy} className="mt-5 w-full rounded-full bg-[#1d1d1f] text-white font-semibold py-3">{busy ? "Signing in…" : "Sign in"}</button><button type="button" onClick={() => { setPassword(""); setError(""); setView("store"); if (!shared) setLoadAttempt(attempt => attempt + 1); }} className="mt-4 w-full text-sm text-gray-500">Back to store</button></form></main>}
    {owner && <>{(!notificationsConfigured.email || !notificationsConfigured.sms) && <div role="status" className="bg-amber-100 text-amber-900 text-sm text-center p-3">Order alerts need setup: {!notificationsConfigured.email && "email"}{!notificationsConfigured.email && !notificationsConfigured.sms && " and "}{!notificationsConfigured.sms && "SMS"}. Orders are saved, but these alerts will not be sent until configured.</div>}{error && <div role="alert" className="sticky top-0 z-[100] bg-red-700 text-white text-sm text-center p-3">{error} <button onClick={() => setError("")} className="underline">Dismiss</button></div>}<Suspense fallback={<div>Loading dashboard…</div>}><OwnerDashboard products={products} setProducts={setProducts} iPhones={iPhones} setIPhones={setIPhones} settings={settings} setSettings={setSettings} sales={sales} setSales={setSales} orders={orders} onUpdateOrder={updateOrder} deliveryLocations={deliveryLocations} setDeliveryLocations={setDeliveryLocations} onResetData={resetAllData} onSwitchToStore={signOut} /></Suspense></>}
  </>;
}
