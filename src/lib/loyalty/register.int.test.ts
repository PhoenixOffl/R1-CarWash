import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { createBill, type BillInput } from "@/lib/billing/createBill";
import { cancelHistorical, editHistorical, registerCard, validateRegistration, registerInput, type RegisterInput } from "./register";

const T = "2026-11-02";
const base = (o: Partial<RegisterInput> = {}): RegisterInput => registerInput.parse({
  customerName: "Ravi", customerPhone: "9876543210", cardNumber: "r1-0001", vehicleNumber: "tn70ab1234", vehicleCategory: "Hatchback",
  planType: "pay_per_wash", registrationType: "new", startDate: T, expiryDate: "2027-05-02", ...o });
const visit = (date: string, serviceName = "Wash") => ({ date, vehicleCategory: "Hatchback" as const, serviceName });
const five = ["2026-10-02", "2026-10-09", "2026-10-16", "2026-10-23", "2026-10-30"].map((d) => visit(d));
const existing = (o: Partial<RegisterInput> = {}) => base({ registrationType: "existing", startDate: "2026-10-01", expiryDate: "2027-04-01", ...o });

describe("validateRegistration (pure rules)", () => {
  it("accepts a clean new card", () => expect(validateRegistration(base(), T)).toBeNull());
  it("new card must start today", () => expect(validateRegistration(base({ startDate: "2026-11-01", expiryDate: "2027-05-01" }), T)).toMatch(/start date must be today/));
  it("new card must expire in six months", () => expect(validateRegistration(base({ expiryDate: "2027-04-02" }), T)).toMatch(/six months/));
  it("new card cannot have history", () => expect(validateRegistration(base({ visits: [visit("2026-11-01")] }), T)).toMatch(/cannot have previous/));
  it("new prepaid card needs 5 credits", () => expect(validateRegistration(base({ planType: "prepaid", prepaidCreditsRemaining: 3 }), T)).toMatch(/five credits/));
  it("expiry after start", () => expect(validateRegistration(existing({ expiryDate: "2026-10-01" }), T)).toMatch(/after the start/));
  it("rejects duplicate dates", () => expect(validateRegistration(existing({ visits: [visit("2026-10-02"), visit("2026-10-02")] }), T)).toMatch(/Duplicate/));
  it("rejects out-of-order dates", () => expect(validateRegistration(existing({ visits: [visit("2026-10-09"), visit("2026-10-02")] }), T)).toMatch(/chronological/));
  it("rejects future dates", () => expect(validateRegistration(existing({ visits: [visit("2026-11-03")] }), T)).toMatch(/future/));
  it("rejects dates before the card started", () => expect(validateRegistration(existing({ visits: [visit("2026-09-30")] }), T)).toMatch(/valid dates/));
  it("rejects a service from the wrong category", () => expect(validateRegistration(existing({ visits: [{ date: "2026-10-02", vehicleCategory: "Bike", serviceName: "Wash" }] }), T)).toMatch(/not valid/));
  it("reward redeemed needs exactly five washes", () => expect(validateRegistration(existing({ historicalRewardRedeemed: true, visits: five.slice(0, 4) }), T)).toMatch(/five previous/));
  it("accepts five washes with the reward redeemed", () => expect(validateRegistration(existing({ historicalRewardRedeemed: true, visits: five }), T)).toBeNull());
  it("more than five washes is refused by the schema", () => expect(() => existing({ visits: [...five, visit("2026-10-31")] })).toThrow());
});

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 10 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
afterAll(async () => { await client?.end(); });
const bill = (o: Partial<BillInput> = {}): BillInput => ({ customerName: "Ravi", customerPhone: "9876543210", vehicleNumber: "TN70AB1234",
  vehicleCategory: "Hatchback", items: [{ name: "Wash", price: 500 }], discount: 0, paymentReceived: 500, paymentMethod: "CASH", ...o });
const card = async (no: string) => (await db.select().from(schema.loyaltyCards).where(eq(schema.loyaltyCards.cardNumber, no)))[0];

d("registerCard (real Postgres)", () => {
  beforeEach(async () => {
    await db.execute(sql`TRUNCATE pricing_audit_log, pricing_items, invoice_audit, loyalty_redemptions, loyalty_visits, loyalty_packages, loyalty_cards, invoice_items, invoices, customers RESTART IDENTITY CASCADE`);
    await db.execute(sql`ALTER SEQUENCE r1_invoice_number_seq RESTART WITH 1`);
    await db.execute(sql`ALTER SEQUENCE r1_historical_reference_seq RESTART WITH 1`);
  });

  it("new card is active with no progress and billing uses it", async () => {
    await registerCard(db, base(), T);
    expect(await card("R1-0001")).toMatchObject({ status: "active", previousPaidVisits: 0, vehicleNumber: "TN70AB1234" });
    expect((await createBill(db, bill(), null, T)).treatment).toBe("paid_progress");
  });
  it("existing card: historical washes count and get HIST references and catalogue amounts", async () => {
    await registerCard(db, existing({ visits: five.slice(0, 3) }), T);
    expect((await card("R1-0001")).previousPaidVisits).toBe(3);
    const v = await db.select().from(schema.loyaltyVisits).orderBy(schema.loyaltyVisits.id);
    expect(v.map((x) => x.historicalReference)).toEqual(["HIST-0001", "HIST-0002", "HIST-0003"]);
    expect(v[0]).toMatchObject({ historicalAmount: 550, visitType: "historical_paid", invoiceNumber: null });
  });
  it("5 historical washes: the very next bill is the free wash", async () => {
    await registerCard(db, existing({ visits: five }), T);
    expect((await createBill(db, bill(), null, T)).treatment).toBe("free_reward");
  });
  it("historical washes count for prepaid cards too", async () => {
    await registerCard(db, existing({ planType: "prepaid", prepaidCreditsRemaining: 2, visits: five.slice(0, 3) }), T);
    expect(await card("R1-0001")).toMatchObject({ previousPaidVisits: 3, prepaidCreditsRemaining: 2 });
    expect((await createBill(db, bill(), null, T)).treatment).toBe("prepaid_credit");
  });
  it("reward already redeemed: the card is completed and gives no LC or loyalty billing", async () => {
    await registerCard(db, existing({ historicalRewardRedeemed: true, visits: five }), T);
    expect(await card("R1-0001")).toMatchObject({ status: "completed", previousPaidVisits: 0 });
    expect((await createBill(db, bill(), null, T)).treatment).toBe("normal");
  });
  it("a card whose expiry has passed is saved as expired and ignored", async () => {
    await registerCard(db, existing({ startDate: "2026-01-01", expiryDate: "2026-07-01", visits: [visit("2026-02-01")] }), T);
    expect((await card("R1-0001")).status).toBe("expired");
    expect((await createBill(db, bill(), null, T)).treatment).toBe("normal");
  });
  it("duplicate card numbers are refused", async () => {
    await registerCard(db, base(), T);
    await expect(registerCard(db, base({ vehicleNumber: "KA01AA0001" }), T)).rejects.toMatchObject({ status: 409 });
  });
  it("a second active card for the same vehicle is refused, even with different spacing", async () => {
    await registerCard(db, base(), T);
    await expect(registerCard(db, base({ cardNumber: "R1-0002", vehicleNumber: "tn 70 ab 1234" }), T)).rejects.toMatchObject({ status: 409 });
  });
  it("same customer, different vehicle, is allowed", async () => {
    await registerCard(db, base(), T);
    await registerCard(db, base({ cardNumber: "R1-0002", vehicleNumber: "KA01AA0001" }), T);
    expect((await db.select().from(schema.loyaltyCards)).length).toBe(2);
  });
  it("a new card is allowed once the old one is completed", async () => {
    await registerCard(db, existing({ visits: five }), T);
    await createBill(db, bill(), null, T); // free wash completes the card
    await registerCard(db, base({ cardNumber: "R1-0002" }), T);
    expect((await createBill(db, bill(), null, T)).cardNumber).toBe("R1-0002");
  });
  it("two simultaneous registrations for one vehicle: exactly one wins", async () => {
    const res = await Promise.allSettled([1, 2, 3, 4].map((n) => registerCard(db, base({ cardNumber: `R1-10${n}` }), T)));
    expect(res.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await db.select().from(schema.loyaltyCards)).length).toBe(1);
  });
  it("a failure while saving history leaves no card behind", async () => {
    await db.execute(sql`ALTER TABLE loyalty_visits ADD CONSTRAINT boom CHECK (false) NOT VALID`);
    await expect(registerCard(db, existing({ visits: five.slice(0, 2) }), T)).rejects.toThrow();
    await db.execute(sql`ALTER TABLE loyalty_visits DROP CONSTRAINT boom`);
    expect((await db.select().from(schema.loyaltyCards)).length).toBe(0);
  });

  it("cancel a historical wash: progress drops by one and it stops counting", async () => {
    await registerCard(db, existing({ visits: five.slice(0, 3) }), T);
    await cancelHistorical(db, "HIST-0002");
    expect((await card("R1-0001")).previousPaidVisits).toBe(2);
    await expect(cancelHistorical(db, "HIST-0002")).rejects.toMatchObject({ status: 409 });
    await expect(cancelHistorical(db, "HIST-9999")).rejects.toMatchObject({ status: 404 });
  });
  it("cancelling a historical wash after a billed free wash is blocked", async () => {
    await registerCard(db, existing({ visits: five }), T);
    await createBill(db, bill(), null, T);
    await expect(cancelHistorical(db, "HIST-0001")).rejects.toMatchObject({ status: 409 });
  });
  it("edit a historical wash: service and amount change, progress does not", async () => {
    await registerCard(db, existing({ visits: five.slice(0, 2) }), T);
    await editHistorical(db, "HIST-0001", "Wash & Wax", 1200);
    const [v] = await db.select().from(schema.loyaltyVisits).where(eq(schema.loyaltyVisits.historicalReference, "HIST-0001"));
    expect(v).toMatchObject({ serviceName: "Wash & Wax", historicalAmount: 1200 });
    expect((await card("R1-0001")).previousPaidVisits).toBe(2);
    await cancelHistorical(db, "HIST-0001");
    await expect(editHistorical(db, "HIST-0001", "Wash", 100)).rejects.toMatchObject({ status: 404 });
  });
  it("a blank price falls back to the official price list", async () => {
    await createBill(db, bill({ customerPhone: "", vehicleNumber: "", items: [{ name: "Gold", price: null }] }), null, T);
    expect((await db.select().from(schema.invoices))[0].grandTotal).toBe(550);
  });
});
