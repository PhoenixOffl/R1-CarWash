import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { createBill } from "@/lib/billing/createBill";
import { loyaltyStats } from "./loyaltyStats";

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 3 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
afterAll(async () => { await client?.end(); });
const T = "2026-11-02";
let n = 0;
const card = (o: Partial<typeof schema.loyaltyCards.$inferInsert>) => db.insert(schema.loyaltyCards).values({
  cardNumber: `R1-${++n}`, customerName: "C" + n, customerPhone: "9000000" + String(n).padStart(3, "0"), vehicleNumber: "TN01X" + n, vehicleCategory: "Hatchback",
  planType: "pay_per_wash", startDate: "2026-10-01", expiryDate: "2027-04-01", status: "active", previousPaidVisits: 0, prepaidCreditsRemaining: 0, ...o });

d("loyaltyStats (real Postgres)", () => {
  beforeEach(async () => { n = 0; await db.execute(sql`TRUNCATE pricing_audit_log, pricing_items, invoice_audit, loyalty_redemptions, loyalty_visits, loyalty_packages, loyalty_cards, invoice_items, invoices, customers RESTART IDENTITY CASCADE`); });
  it("empty is zeros", async () => expect(await loyaltyStats(db, T)).toMatchObject({ active: 0, completed: 0, expired: 0, freeWashesGiven: 0, expiringSoon: [] }));
  it("counts by real status, the same logic billing uses", async () => {
    await card({});                                                   // active
    await card({ previousPaidVisits: 5 });                            // active, ready for free
    await card({ planType: "prepaid", prepaidCreditsRemaining: 3 });  // active prepaid
    await card({ expiryDate: "2026-10-31" });                         // expired by date even though stored active
    await card({ status: "completed" });                              // completed
    const s = await loyaltyStats(db, T);
    expect(s).toMatchObject({ active: 3, expired: 1, completed: 1, readyForFree: 1, prepaidCreditsOutstanding: 3 });
  });
  it("a free wash moves the card to completed and counts one free wash given", async () => {
    await card({ previousPaidVisits: 5, customerPhone: "9876543210", vehicleNumber: "TN70AB1234" });
    await createBill(db, { customerName: "C", customerPhone: "9876543210", vehicleNumber: "TN70AB1234", vehicleCategory: "Hatchback", items: [{ name: "Wash", price: 500 }], discount: 0, paymentReceived: 500, paymentMethod: "CASH" }, null, T);
    expect(await loyaltyStats(db, T)).toMatchObject({ active: 0, completed: 1, freeWashesGiven: 1, readyForFree: 0 });
  });
  it("lists only active cards expiring within 14 days, soonest first; expired ones are not listed", async () => {
    await card({ expiryDate: "2026-11-10" }); await card({ expiryDate: "2026-11-05" }); await card({ expiryDate: "2026-11-16" }); await card({ expiryDate: "2026-11-01" });
    const s = await loyaltyStats(db, T);
    expect(s.expiringSoon.map((c) => c.expiryDate)).toEqual(["2026-11-05", "2026-11-10", "2026-11-16"]);
  });
});
