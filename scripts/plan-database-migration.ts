import { getVariants, phoneVariants, type Product, type IPhoneModel } from "../src/data.js";
import { assessDatabaseMigration, type MigrationAssessment } from "./assess-database-migration.js";

/**
 * Build an in-memory plan only. This is not an importer: it does not write to a
 * database, copy images, reconcile concurrent changes, or make cutover safe.
 * It contains private order and sales data and must never be logged or committed.
 */
export function planDatabaseMigration(snapshot: unknown, options: { allowLegacyDuplicateColors?: boolean } = {}): { assessment: MigrationAssessment; plan?: MigrationPlan } {
  const assessment = assessDatabaseMigration(snapshot, options);
  if (!assessment.preflightPassed) return { assessment };
  const source = snapshot as {
    products: Product[]; iPhones: IPhoneModel[]; orders: Array<Record<string, any>>;
    settings: unknown; deliveryLocations: unknown; sales: unknown;
  };
  const plan: MigrationPlan = {
    documents: [
      { key: "settings", value: source.settings },
      { key: "deliveryLocations", value: source.deliveryLocations },
      { key: "sales", value: source.sales },
    ],
    catalogItems: [], variants: [], orders: [], orderItems: [],
  };
  source.products.forEach((item, position) => {
    plan.catalogItems.push({ id: item.id, kind: "product", data: item, position });
    getVariants(item).forEach((variant, variantPosition) => plan.variants.push({ itemId: item.id, color: variant.color, stock: variant.stock, image: variant.image || "", position: variantPosition }));
  });
  source.iPhones.forEach((phone, position) => {
    const id = `iphone-product-${phone.id}`;
    plan.catalogItems.push({ id, kind: "phone", data: phone, position });
    phoneVariants(phone).forEach((variant, variantPosition) => plan.variants.push({ itemId: id, color: variant.color, stock: variant.stock, image: variant.image || "", position: variantPosition }));
  });
  for (const order of source.orders) {
    plan.orders.push({ id: order.id, status: order.status, createdAt: order.createdAt, stockEffect: order.status === "Paid" || order.status === "Delivered" ? "legacy" : "none", payload: order });
    for (const item of order.items) plan.orderItems.push({ orderId: order.id, itemId: item.id, color: item.color, quantity: item.qty, snapshot: item });
  }
  return { assessment, plan };
}

export type MigrationPlan = {
  documents: Array<{ key: "settings" | "deliveryLocations" | "sales"; value: unknown }>;
  catalogItems: Array<{ id: string; kind: "product" | "phone"; data: Product | IPhoneModel; position: number }>;
  variants: Array<{ itemId: string; color: string; stock: number; image: string; position: number }>;
  orders: Array<{ id: string; status: string; createdAt: string; stockEffect: "legacy" | "none"; payload: Record<string, any> }>;
  orderItems: Array<{ orderId: string; itemId: string; color: string; quantity: number; snapshot: Record<string, any> }>;
};
