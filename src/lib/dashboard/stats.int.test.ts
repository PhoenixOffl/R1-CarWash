import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { cancelBill, createBill } from "@/lib/billing/createBill";
import { registerCard, registerInput } from "@/lib/loyalty/register";
import { dashboardStats, weekStart } from "./stats";

describe("weekStart", () => {
  it("Monday stays Monday", () => expect(weekStart("2026-11-02")).toBe("2026-11-02"));
  it("Sunday goes back to Monday", () => expect(weekStart("2026-11-08")).toBe("2026-11-02"));
  it("crosses a month", () => expect(weekStart("2026-12-02")).toBe("2026-11-30"));
});

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 5 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
afterAll(async () => { await client?.end(); });
const T = "2026-11-04"; // Wednesday
const plain = (price: number, paid: number, date: string) => createBill(db, { customerName: "W", customerPhone: "", vehicleNumber: "", vehicleCategory: "Hatchback",
  items: [{ name: "Wash", price }], discount: 0, paymentReceived: paid, paymentMethod: "CASH" }, null, date);

d("dashboardStats (real Postgres)", () => {
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE pricing_audit_log, pricing_items, invoice_audit, loyalty_redemptions, loyalty_visits, loyalty_packages, loyalty_cards, invoice_items, invoices, customers RESTART IDENTITY CASCADE`);
    await db.execute(sql`ALTER SEQUENCE r1_invoice_number_seq RESTART WITH 1`);
    await db.execute(sql`ALTER SEQUENCE r1_historical_reference_seq RESTART WITH 1`);
  });
  it("empty database is all zeros", async () => {
    expect(await dashboardStats(db, T)).toMatchObject({ totalInvoices: 0, totalSales: 0, totalReceived: 0, totalPending: 0 });
  });
  it("sales, received, pending, week and month windows", async () => {
    await plain(500, 500, "2026-11-02");   // this week + month
    await plain(300, 100, "2026-11-04");   // this week + month, 200 pending
    await plain(1000, 1000, "2026-11-01"); // this month, previous week (Sunday)
    await plain(700, 700, "2026-10-28");   // previous month
    const s = await dashboardStats(db, T);
    expect(s).toMatchObject({ totalInvoices: 4, totalSalesCount: 4, totalSales: 2500, totalReceived: 2300, totalPending: 200,
      weeklySales: 800, weeklySalesCount: 2, monthlySales: 1800, monthlySalesCount: 3 });
  });
  it("cancelled invoices are excluded from everything except the invoice count", async () => {
    const a = await plain(500, 500, "2026-11-02"); await plain(300, 300, "2026-11-03");
    await cancelBill(db, a.invoiceNumber, null, T);
    expect(await dashboardStats(db, T)).toMatchObject({ totalInvoices: 2, totalSalesCount: 1, totalSales: 300, totalReceived: 300, weeklySales: 300 });
  });
  it("historical washes add to sales and money received, and cancelled ones do not", async () => {
    await registerCard(db, registerInput.parse({ customerName: "R", customerPhone: "9876543210", cardNumber: "R1-1", vehicleNumber: "TN70AB1234", vehicleCategory: "Hatchback",
      planType: "pay_per_wash", registrationType: "existing", startDate: "2026-10-01", expiryDate: "2027-04-01",
      visits: [{ date: "2026-10-10", vehicleCategory: "Hatchback", serviceName: "Wash" }, { date: "2026-11-03", vehicleCategory: "Hatchback", serviceName: "Gold" }] }), T);
    await plain(500, 500, "2026-11-03");
    const s = await dashboardStats(db, T);
    expect(s).toMatchObject({ totalSalesCount: 3, totalSales: 500 + 550 + 550, totalReceived: 500 + 550 + 550, weeklySales: 500 + 550, weeklySalesCount: 2, monthlySales: 500 + 550 });
    await db.execute(sql`UPDATE loyalty_visits SET is_cancelled = true WHERE historical_reference = 'HIST-0001'`);
    expect(await dashboardStats(db, T)).toMatchObject({ totalSalesCount: 2, totalSales: 500 + 550 });
  });
  it("a prepaid wash counts as a sale but not as money received", async () => {
    await db.insert(schema.loyaltyCards).values({ cardNumber: "R1-9", customerName: "P", customerPhone: "9876543210", vehicleNumber: "TN70AB1234", vehicleCategory: "Hatchback",
      planType: "prepaid", startDate: "2026-10-01", expiryDate: "2027-04-01", status: "active", previousPaidVisits: 0, prepaidCreditsRemaining: 5 });
    await createBill(db, { customerName: "P", customerPhone: "9876543210", vehicleNumber: "TN70AB1234", vehicleCategory: "Hatchback", items: [{ name: "Wash", price: 500 }],
      discount: 0, paymentReceived: 0, paymentMethod: "CASH" }, null, T);
    expect(await dashboardStats(db, T)).toMatchObject({ totalSales: 500, totalReceived: 0, totalPending: 0 });
  });
});
