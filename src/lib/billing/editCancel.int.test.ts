import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { cancelBill, createBill, updateBill, type BillInput } from "./createBill";

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 10 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
const T = "2026-11-02";
afterAll(async () => { await client?.end(); });

const PHONE = "9876543210", PLATE = "TN70AB1234";
const bill = (o: Partial<BillInput> = {}): BillInput => ({
  customerName: "Ravi", customerPhone: PHONE, vehicleNumber: PLATE, vehicleCategory: "Hatchback",
  items: [{ name: "Foam Wash", price: 500 }], discount: 0, paymentReceived: 500, paymentMethod: "CASH", ...o,
});
const edit = (o: Partial<Parameters<typeof updateBill>[2]> = {}) => ({
  customerName: "Ravi", items: [{ name: "Foam Wash", price: 500 }], discount: 0, paymentReceived: 500, paymentMethod: "CASH", ...o });
let n = 0;
async function card(o: Partial<typeof schema.loyaltyCards.$inferInsert> = {}) {
  const [c] = await db.insert(schema.loyaltyCards).values({
    cardNumber: `R1-${String(++n).padStart(4, "0")}`, customerName: "Ravi", customerPhone: PHONE, vehicleNumber: PLATE,
    vehicleCategory: "Hatchback", planType: "pay_per_wash", startDate: "2026-10-01", expiryDate: "2027-04-01",
    status: "active", previousPaidVisits: 0, prepaidCreditsRemaining: 0, ...o }).returning();
  return c;
}
const get = async (id: number) => (await db.select().from(schema.loyaltyCards).where(eq(schema.loyaltyCards.id, id)))[0];
const inv = async (no: string) => (await db.select().from(schema.invoices).where(eq(schema.invoices.invoiceNumber, no)))[0];
const count = async (t: string) => Number((await db.execute(sql.raw(`SELECT count(*)::int AS c FROM ${t}`)) as unknown as { c: number }[])[0].c);

d("edit and cancel with loyalty reversal (real Postgres)", () => {
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE pricing_audit_log, pricing_items, invoice_audit, loyalty_redemptions, loyalty_visits, loyalty_packages, loyalty_cards, invoice_items, invoices, customers RESTART IDENTITY CASCADE`);
    await db.execute(sql`ALTER SEQUENCE r1_invoice_number_seq RESTART WITH 1`);
  });

  it("cancel a normal invoice keeps it, marks CANCELLED, writes an audit row", async () => {
    const r = await createBill(db, bill(), 1 as never, T);
    await cancelBill(db, r.invoiceNumber, null, T);
    expect((await inv(r.invoiceNumber)).paymentStatus).toBe("CANCELLED");
    expect(await count("invoices")).toBe(1);
    expect((await db.select().from(schema.invoiceAudit).where(eq(schema.invoiceAudit.action, "cancel"))).length).toBe(1);
  });
  it("cancel twice is refused", async () => {
    const r = await createBill(db, bill(), null, T);
    await cancelBill(db, r.invoiceNumber, null, T);
    await expect(cancelBill(db, r.invoiceNumber, null, T)).rejects.toMatchObject({ status: 409 });
  });
  it("cancel a paid pay-per-wash gives the progress back", async () => {
    const c = await card({ previousPaidVisits: 2 });
    const r = await createBill(db, bill(), null, T);
    expect((await get(c.id)).previousPaidVisits).toBe(3);
    await cancelBill(db, r.invoiceNumber, null, T);
    expect((await get(c.id)).previousPaidVisits).toBe(2);
    expect(await count("loyalty_visits")).toBe(0);
  });
  it("cancel a prepaid wash gives the credit and progress back", async () => {
    const c = await card({ planType: "prepaid", prepaidCreditsRemaining: 5 });
    const r = await createBill(db, bill(), null, T);
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 4, previousPaidVisits: 1 });
    await cancelBill(db, r.invoiceNumber, null, T);
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 5, previousPaidVisits: 0 });
    expect(await count("loyalty_redemptions")).toBe(0);
  });
  it("cancel the free wash reopens the card at 5 washes, and the next bill is free again", async () => {
    const c = await card({ previousPaidVisits: 5 });
    const r = await createBill(db, bill(), null, T);
    expect(await get(c.id)).toMatchObject({ status: "completed", previousPaidVisits: 0 });
    await cancelBill(db, r.invoiceNumber, null, T);
    expect(await get(c.id)).toMatchObject({ status: "active", previousPaidVisits: 5 });
    expect(await count("loyalty_redemptions")).toBe(0);
    expect((await createBill(db, bill(), null, T)).treatment).toBe("free_reward");
  });
  it("cannot cancel a paid wash after the free wash was given", async () => {
    const c = await card({ previousPaidVisits: 4 });
    const paid = await createBill(db, bill(), null, T);
    await createBill(db, bill(), null, T); // free
    await expect(cancelBill(db, paid.invoiceNumber, null, T)).rejects.toMatchObject({ status: 409 });
    expect((await inv(paid.invoiceNumber)).paymentStatus).toBe("PAID");
    expect(await get(c.id)).toMatchObject({ status: "completed", previousPaidVisits: 0 });
  });
  it("cancel the free wash first, then the paid one, works", async () => {
    const c = await card({ previousPaidVisits: 4 });
    const paid = await createBill(db, bill(), null, T);
    const free = await createBill(db, bill(), null, T);
    await cancelBill(db, free.invoiceNumber, null, T);
    await cancelBill(db, paid.invoiceNumber, null, T);
    expect(await get(c.id)).toMatchObject({ status: "active", previousPaidVisits: 4 });
  });
  it("cannot reopen a free wash while a newer active card exists for the vehicle", async () => {
    const old = await card({ previousPaidVisits: 5 });
    const free = await createBill(db, bill(), null, T);
    await card();
    await expect(cancelBill(db, free.invoiceNumber, null, T)).rejects.toMatchObject({ status: 409 });
    expect(await get(old.id)).toMatchObject({ status: "completed" });
    expect((await inv(free.invoiceNumber)).paymentStatus).toBe("PAID");
  });

  it("edit: fully paid -> part paid removes the progress; back to fully paid restores it", async () => {
    const c = await card();
    const r = await createBill(db, bill(), null, T);
    expect((await get(c.id)).previousPaidVisits).toBe(1);
    const e1 = await updateBill(db, r.invoiceNumber, edit({ paymentReceived: 100 }), null, T);
    expect(e1).toMatchObject({ treatment: "paid_no_progress", paymentStatus: "PARTIALLY PAID" });
    expect((await get(c.id)).previousPaidVisits).toBe(0);
    expect(await count("loyalty_visits")).toBe(0);
    const e2 = await updateBill(db, r.invoiceNumber, edit({ paymentReceived: 500 }), null, T);
    expect(e2.treatment).toBe("paid_progress");
    expect((await get(c.id)).previousPaidVisits).toBe(1);
    expect(await count("loyalty_visits")).toBe(1);
    expect((await inv(r.invoiceNumber)).invoiceNumber).toBe(r.invoiceNumber);
  });
  it("edit a prepaid wash price: still exactly one credit used", async () => {
    const c = await card({ planType: "prepaid", prepaidCreditsRemaining: 5 });
    const r = await createBill(db, bill(), null, T);
    await updateBill(db, r.invoiceNumber, edit({ items: [{ name: "Premium", price: 900 }] }), null, T);
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 4, previousPaidVisits: 1 });
    expect(await count("loyalty_redemptions")).toBe(1);
    expect(await inv(r.invoiceNumber)).toMatchObject({ grandTotal: 900, paymentMethod: "PREPAID", loyaltyCredit: 900 });
  });
  it("edit the free wash (name only): still free, card stays completed", async () => {
    const c = await card({ previousPaidVisits: 5 });
    const r = await createBill(db, bill(), null, T);
    await updateBill(db, r.invoiceNumber, edit({ customerName: "Ravi Kumar" }), null, T);
    expect(await get(c.id)).toMatchObject({ status: "completed", previousPaidVisits: 0 });
    expect(await inv(r.invoiceNumber)).toMatchObject({ customerName: "Ravi Kumar", grandTotal: 0, paymentMethod: "LOYALTY REWARD" });
    expect(await count("loyalty_redemptions")).toBe(1);
  });
  it("edit a normal invoice recalculates totals and status; invoice date and number stay", async () => {
    const r = await createBill(db, bill({ customerPhone: "", vehicleNumber: "" }), null, "2026-10-20");
    const e = await updateBill(db, r.invoiceNumber, edit({ discount: 100, paymentReceived: 100 }), null, T);
    expect(e.paymentStatus).toBe("PARTIALLY PAID");
    expect(await inv(r.invoiceNumber)).toMatchObject({ grandTotal: 400, balanceDue: 300, invoiceDate: "2026-10-20" });
    expect(await count("invoice_items")).toBe(1);
  });
  it("a cancelled invoice cannot be edited", async () => {
    const r = await createBill(db, bill(), null, T);
    await cancelBill(db, r.invoiceNumber, null, T);
    await expect(updateBill(db, r.invoiceNumber, edit(), null, T)).rejects.toMatchObject({ status: 409 });
  });
  it("edit is all-or-nothing: a failure rolls the card back", async () => {
    const c = await card({ planType: "prepaid", prepaidCreditsRemaining: 5 });
    const r = await createBill(db, bill(), null, T);
    await db.execute(sql`ALTER TABLE loyalty_redemptions ADD CONSTRAINT boom CHECK (false) NOT VALID`);
    await expect(updateBill(db, r.invoiceNumber, edit(), null, T)).rejects.toThrow();
    await db.execute(sql`ALTER TABLE loyalty_redemptions DROP CONSTRAINT boom`);
    expect(await get(c.id)).toMatchObject({ prepaidCreditsRemaining: 4, previousPaidVisits: 1 });
    expect(await count("loyalty_visits")).toBe(1);
    expect(await count("loyalty_redemptions")).toBe(1);
  });
  it("edits and cancels leave an audit trail", async () => {
    const r = await createBill(db, bill(), null, T);
    await updateBill(db, r.invoiceNumber, edit({ customerName: "Ravi K" }), null, T);
    await cancelBill(db, r.invoiceNumber, null, T);
    const acts = (await db.select().from(schema.invoiceAudit)).map((a) => a.action);
    expect(acts).toEqual(["create", "edit", "cancel"]);
  });
});
