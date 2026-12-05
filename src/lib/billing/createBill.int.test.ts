import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { createBill, type BillInput } from "./createBill";

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 10 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
const T = "2026-11-02";
afterAll(async () => { await client?.end(); });

const PHONE = "9876543210", PLATE = "TN70AB1234";
const bill = (o: Partial<BillInput> = {}): BillInput => ({
  customerName: "Ravi", customerPhone: PHONE, vehicleNumber: "tn 70 ab 1234", vehicleCategory: "Hatchback",
  items: [{ name: "Foam Wash", price: 500 }], discount: 0, paymentReceived: 500, paymentMethod: "CASH", ...o,
});
let n = 0;
async function card(o: Partial<typeof schema.loyaltyCards.$inferInsert> = {}) {
  const [c] = await db.insert(schema.loyaltyCards).values({
    cardNumber: `R1-${String(++n).padStart(4, "0")}`, customerName: "Ravi", customerPhone: PHONE, vehicleNumber: PLATE,
    vehicleCategory: "Hatchback", planType: "pay_per_wash", startDate: "2026-10-01", expiryDate: "2027-04-01",
    status: "active", previousPaidVisits: 0, prepaidCreditsRemaining: 0, ...o }).returning();
  return c;
}
const get = async (id: number) => (await db.select().from(schema.loyaltyCards).where(sql`id = ${id}`))[0];
const count = async (t: string) => Number((await db.execute(sql.raw(`SELECT count(*)::int AS c FROM ${t}`)) as unknown as { c: number }[])[0].c);

d("createBill (real Postgres)", () => {
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE pricing_audit_log, pricing_items, invoice_audit, loyalty_redemptions, loyalty_visits, loyalty_packages, loyalty_cards, invoice_items, invoices, customers RESTART IDENTITY CASCADE`);
    await db.execute(sql`ALTER SEQUENCE r1_invoice_number_seq RESTART WITH 1`);
  });

  it("normal invoice creates no loyalty records", async () => {
    const r = await createBill(db, bill(), null, T);
    expect(r).toMatchObject({ invoiceNumber: "R1-000001", treatment: "normal", paymentStatus: "PAID" });
    expect(await count("loyalty_visits")).toBe(0);
    expect(await count("loyalty_redemptions")).toBe(0);
  });
  it("part payment gives PARTIALLY PAID and balance", async () => {
    const r = await createBill(db, bill({ paymentReceived: 200 }), null, T);
    expect(r.paymentStatus).toBe("PARTIALLY PAID");
  });
  it("pay-per-wash: fully paid wash adds one progress and one visit", async () => {
    const c = await card();
    const r = await createBill(db, bill(), null, T);
    expect(r).toMatchObject({ treatment: "paid_progress", cardNumber: c.cardNumber });
    expect((await get(c.id)).previousPaidVisits).toBe(1);
    expect(await count("loyalty_visits")).toBe(1);
  });
  it("pay-per-wash: part-paid wash adds no progress", async () => {
    const c = await card();
    const r = await createBill(db, bill({ paymentReceived: 100 }), null, T);
    expect(r.treatment).toBe("paid_no_progress");
    expect((await get(c.id)).previousPaidVisits).toBe(0);
    expect(await count("loyalty_visits")).toBe(0);
  });
  it("6th wash is free: zero invoice, redemption, card completed and progress reset", async () => {
    const c = await card({ previousPaidVisits: 5 });
    const r = await createBill(db, bill(), null, T);
    expect(r.treatment).toBe("free_reward");
    const inv = (await db.select().from(schema.invoices))[0];
    expect(inv).toMatchObject({ grandTotal: 0, paymentReceived: 0, paymentMethod: "LOYALTY REWARD", paymentStatus: "PAID" });
    expect(await get(c.id)).toMatchObject({ status: "completed", previousPaidVisits: 0 });
    expect(await count("loyalty_redemptions")).toBe(1);
  });
  it("completed card is ignored; next bill is normal", async () => {
    await card({ previousPaidVisits: 5 });
    await createBill(db, bill(), null, T);
    const r = await createBill(db, bill(), null, T);
    expect(r.treatment).toBe("normal");
  });
  it("a new card after completion starts independently", async () => {
    const old = await card({ previousPaidVisits: 5 });
    await createBill(db, bill(), null, T);
    const fresh = await card();
    const r = await createBill(db, bill(), null, T);
    expect(r).toMatchObject({ treatment: "paid_progress", cardNumber: fresh.cardNumber });
    expect((await get(fresh.id)).previousPaidVisits).toBe(1);
    expect((await get(old.id)).previousPaidVisits).toBe(0);
  });
  it("prepaid uses exactly one credit, ignores payment, adds progress", async () => {
    const c = await card({ planType: "prepaid", prepaidCreditsRemaining: 5 });
    const r = await createBill(db, bill({ paymentReceived: 0, paymentMethod: "CASH" }), null, T);
    expect(r.treatment).toBe("prepaid_credit");
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 4, previousPaidVisits: 1 });
    const inv = (await db.select().from(schema.invoices))[0];
    expect(inv).toMatchObject({ paymentMethod: "PREPAID", paymentReceived: 0, paymentStatus: "PAID", loyaltyCredit: 500 });
    expect(await count("loyalty_redemptions")).toBe(1);
  });
  it("prepaid: after 5 credits the 6th wash is free", async () => {
    const c = await card({ planType: "prepaid", prepaidCreditsRemaining: 5 });
    for (let i = 0; i < 5; i++) expect((await createBill(db, bill(), null, T)).treatment).toBe("prepaid_credit");
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 0, previousPaidVisits: 5 });
    expect((await createBill(db, bill(), null, T)).treatment).toBe("free_reward");
    expect((await get(c.id)).status).toBe("completed");
  });
  it("historical washes count toward the free wash", async () => {
    await card({ previousPaidVisits: 4 });
    expect((await createBill(db, bill(), null, T)).treatment).toBe("paid_progress");
    expect((await createBill(db, bill(), null, T)).treatment).toBe("free_reward");
  });
  it("expired and inactive cards are ignored", async () => {
    await card({ expiryDate: "2026-11-01" });
    await card({ status: "cancelled", vehicleNumber: "KA01AA0001" });
    expect((await createBill(db, bill(), null, T)).treatment).toBe("normal");
    expect((await createBill(db, bill({ vehicleNumber: "KA01AA0001" }), null, T)).treatment).toBe("normal");
  });
  it("other vehicle, category or customer never matches", async () => {
    await card();
    expect((await createBill(db, bill({ vehicleNumber: "TN70ZZ9999" }), null, T)).treatment).toBe("normal");
    expect((await createBill(db, bill({ vehicleCategory: "SUV/MUV" }), null, T)).treatment).toBe("normal");
    expect((await createBill(db, bill({ customerPhone: "9000000001" }), null, T)).treatment).toBe("normal");
  });
  it("same customer, different vehicle, each has its own card", async () => {
    const a = await card();
    const b = await card({ vehicleNumber: "KA01AA0001" });
    await createBill(db, bill({ vehicleNumber: "KA01AA0001" }), null, T);
    expect((await get(a.id)).previousPaidVisits).toBe(0);
    expect((await get(b.id)).previousPaidVisits).toBe(1);
  });
  it("double submit with the same token creates one invoice", async () => {
    await card();
    const tok = "token-12345678";
    await createBill(db, bill({ billToken: tok }), null, T);
    await expect(createBill(db, bill({ billToken: tok }), null, T)).rejects.toMatchObject({ status: 409 });
    expect(await count("invoices")).toBe(1);
    expect((await db.select().from(schema.loyaltyCards))[0].previousPaidVisits).toBe(1);
  });
  it("concurrent submits: exactly one wins and progress is not doubled", async () => {
    const c = await card();
    const tok = "token-concurrent-1";
    const res = await Promise.allSettled([1, 2, 3, 4].map(() => createBill(db, bill({ billToken: tok }), null, T)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await get(c.id)).previousPaidVisits).toBe(1);
    expect(await count("invoices")).toBe(1);
  });
  it("concurrent different bills: no lost progress, no duplicate numbers", async () => {
    const c = await card();
    await Promise.all([1, 2, 3, 4].map(() => createBill(db, bill(), null, T)));
    expect((await get(c.id)).previousPaidVisits).toBe(4);
    expect(await count("invoices")).toBe(4);
  });
  it("a failure mid-way leaves nothing behind", async () => {
    const c = await card({ planType: "prepaid", prepaidCreditsRemaining: 3 });
    await db.execute(sql`ALTER TABLE loyalty_redemptions ADD CONSTRAINT boom CHECK (false) NOT VALID`);
    await expect(createBill(db, bill(), null, T)).rejects.toThrow();
    await db.execute(sql`ALTER TABLE loyalty_redemptions DROP CONSTRAINT boom`);
    expect(await count("invoices")).toBe(0);
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 3, previousPaidVisits: 0 });
  });
  it("validation: name, payment method, services, category", async () => {
    await expect(createBill(db, bill({ customerName: " " }), null, T)).rejects.toThrow();
    await expect(createBill(db, bill({ paymentMethod: "" }), null, T)).rejects.toThrow();
    await expect(createBill(db, bill({ items: [] }), null, T)).rejects.toThrow();
    await expect(createBill(db, bill({ vehicleCategory: "Truck" as never }), null, T)).rejects.toThrow();
    expect(await count("invoices")).toBe(0);
  });
  it("discount is capped at the subtotal; received capped at total", async () => {
    await createBill(db, bill({ discount: 9999, paymentReceived: 9999 }), null, T);
    expect((await db.select().from(schema.invoices))[0]).toMatchObject({ discount: 500, grandTotal: 0, paymentReceived: 0 });
  });
});
