import { and, eq } from "drizzle-orm";
import type { Db } from "@/db/client";
import { pricingAuditLog, pricingItems } from "@/db/schema";
import { BillError } from "@/lib/billing/createBill";
import { BIKE_PACKAGES, CAR_PACKAGES, CAR_SERVICES, catalogPrice } from "./catalog";

type Reader = Pick<Db, "select">;
export type PriceList = Record<string, Record<string, number>>;

const itemType = (category: string, name: string) =>
  category === "Bike" ? "bike_package" : CAR_SERVICES[category]?.[name] !== undefined ? "service" : "package";

/** Official catalogue, overlaid with any price an admin has changed. */
export async function getPriceList(db: Reader): Promise<PriceList> {
  const list: PriceList = {};
  for (const c of Object.keys(CAR_SERVICES)) list[c] = { ...CAR_SERVICES[c], ...CAR_PACKAGES[c] };
  list["Bike"] = { ...BIKE_PACKAGES };
  for (const r of await db.select().from(pricingItems).where(eq(pricingItems.isActive, 1))) {
    if (list[r.vehicleCategory]?.[r.itemName] !== undefined) list[r.vehicleCategory][r.itemName] = r.sellingPrice;
  }
  return list;
}

/** Current price, or null if the service is not on the list. */
export async function lookupPrice(db: Reader, category: string, name: string): Promise<number | null> {
  const [row] = await db.select({ p: pricingItems.sellingPrice }).from(pricingItems)
    .where(and(eq(pricingItems.vehicleCategory, category), eq(pricingItems.itemName, name), eq(pricingItems.isActive, 1))).limit(1);
  return row?.p ?? catalogPrice(category, name);
}

export async function setPrice(db: Db, category: string, name: string, price: number, changedBy: string): Promise<void> {
  if (!Number.isFinite(price) || price < 0 || price > 1_000_000) throw new BillError("Enter a price between 0 and 10,00,000.", 400);
  if (catalogPrice(category, name) === null) throw new BillError("That service is not on the price list.", 404);
  const type = itemType(category, name);
  await db.transaction(async (tx) => {
    const [cur] = await tx.select().from(pricingItems).where(and(eq(pricingItems.vehicleCategory, category), eq(pricingItems.itemName, name), eq(pricingItems.itemType, type))).for("update");
    const old = cur?.sellingPrice ?? catalogPrice(category, name)!;
    if (old === price) return;
    let id = cur?.id;
    if (cur) await tx.update(pricingItems).set({ sellingPrice: price, isActive: 1 }).where(eq(pricingItems.id, cur.id));
    else id = (await tx.insert(pricingItems).values({ vehicleCategory: category, itemName: name, itemType: type, sellingPrice: price, regularPrice: old }).returning({ id: pricingItems.id }))[0].id;
    await tx.insert(pricingAuditLog).values({ pricingItemId: id, vehicleCategory: category, itemName: name, oldSellingPrice: old, newSellingPrice: price, changedBy });
  });
}
