import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { createBill } from "@/lib/billing/createBill";
import { getPriceList, lookupPrice, setPrice } from "./priceList";

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 3 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
afterAll(async () => { await db?.execute(sql`TRUNCATE pricing_audit_log, pricing_items CASCADE`); await client?.end(); });
const T = "2026-11-02";

d("price list (real Postgres)", () => {
  beforeEach(async () => { await db.execute(sql`TRUNCATE pricing_audit_log, pricing_items, invoice_audit, invoice_items, invoices, customers RESTART IDENTITY CASCADE`); });
  it("starts as the official catalogue", async () => {
    const p = await getPriceList(db);
    expect(p["Hatchback"]["Wash"]).toBe(550); expect(p["Premium Cars"]["Platinum"]).toBe(1100); expect(p["Bike"]["Premium Wash"]).toBe(350);
  });
  it("a changed price shows in the list, the lookup and new bills; the audit log records old and new", async () => {
    await setPrice(db, "Hatchback", "Wash", 600, "Admin One");
    expect((await getPriceList(db))["Hatchback"]["Wash"]).toBe(600);
    expect(await lookupPrice(db, "Hatchback", "Wash")).toBe(600);
    await createBill(db, { customerName: "W", customerPhone: "", vehicleNumber: "", vehicleCategory: "Hatchback", items: [{ name: "Wash", price: null }], discount: 0, paymentReceived: 600, paymentMethod: "CASH" }, null, T);
    expect((await db.select().from(schema.invoices))[0].grandTotal).toBe(600);
    expect((await db.select().from(schema.pricingAuditLog))[0]).toMatchObject({ itemName: "Wash", oldSellingPrice: 550, newSellingPrice: 600, changedBy: "Admin One" });
  });
  it("changing it again updates the same row and logs the second change", async () => {
    await setPrice(db, "Hatchback", "Wash", 600, "A"); await setPrice(db, "Hatchback", "Wash", 650, "A");
    expect((await db.select().from(schema.pricingItems)).length).toBe(1);
    const log = await db.select().from(schema.pricingAuditLog).orderBy(schema.pricingAuditLog.id);
    expect(log.map((l) => [l.oldSellingPrice, l.newSellingPrice])).toEqual([[550, 600], [600, 650]]);
  });
  it("saving an unchanged price writes nothing", async () => {
    await setPrice(db, "Hatchback", "Wash", 550, "A");
    expect((await db.select().from(schema.pricingAuditLog)).length).toBe(0);
  });
  it("rejects bad prices and unknown services", async () => {
    await expect(setPrice(db, "Hatchback", "Wash", -5, "A")).rejects.toMatchObject({ status: 400 });
    await expect(setPrice(db, "Hatchback", "Wash", NaN, "A")).rejects.toMatchObject({ status: 400 });
    await expect(setPrice(db, "Hatchback", "Nonsense", 100, "A")).rejects.toMatchObject({ status: 404 });
    await expect(setPrice(db, "Bike", "Gold", 100, "A")).rejects.toMatchObject({ status: 404 });
  });
  it("a price change does not rewrite existing invoices", async () => {
    await createBill(db, { customerName: "W", customerPhone: "", vehicleNumber: "", vehicleCategory: "Hatchback", items: [{ name: "Wash", price: null }], discount: 0, paymentReceived: 550, paymentMethod: "CASH" }, null, T);
    await setPrice(db, "Hatchback", "Wash", 999, "A");
    expect((await db.select().from(schema.invoices))[0].grandTotal).toBe(550);
  });
});
