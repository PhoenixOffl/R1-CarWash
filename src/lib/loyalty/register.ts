import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { customers, loyaltyCards, loyaltyVisits } from "@/db/schema";
import { BillError } from "@/lib/billing/createBill";
import { CATEGORIES } from "@/lib/billing/categories";
import { serviceNames } from "@/lib/pricing/catalog";
import { lookupPrice } from "@/lib/pricing/priceList";
import { canRegisterCard, expiryFromStart, normalizePlate, FREE_AFTER_PAID_WASHES } from "./rules";
import { isoToday, loadCards } from "./queries";

const iso = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD dates");
export const registerInput = z.object({
  customerName: z.string().trim().min(1, "Customer name is required"),
  customerPhone: z.string().trim().regex(/^\d{10}$/, "Enter a valid 10-digit mobile number"),
  cardNumber: z.string().trim().min(1, "Card number is required").transform((s) => s.toUpperCase()),
  vehicleNumber: z.string().trim().min(1, "Vehicle number is required").transform((s) => s.toUpperCase()),
  vehicleCategory: z.enum(CATEGORIES),
  planType: z.enum(["pay_per_wash", "prepaid"]),
  registrationType: z.enum(["new", "existing"]),
  startDate: iso, expiryDate: iso,
  prepaidCreditsRemaining: z.number().int().min(0).max(5).default(5),
  historicalRewardRedeemed: z.boolean().default(false),
  historyNotes: z.string().trim().default(""),
  visits: z.array(z.object({ date: iso, vehicleCategory: z.enum(CATEGORIES), serviceName: z.string().trim().min(1) })).max(5, "Enter no more than five previous paid washes").default([]),
});
export type RegisterInput = z.infer<typeof registerInput>;

/** Business-rule checks that need no database. Returns an error message or null. */
export function validateRegistration(i: RegisterInput, today: string): string | null {
  if (i.expiryDate <= i.startDate) return "Expiry date must be after the start date.";
  const planCredits = i.planType === "prepaid" ? i.prepaidCreditsRemaining : 0;
  if (i.registrationType === "new") {
    if (i.startDate !== today) return "For a new card, the start date must be today.";
    if (i.expiryDate !== expiryFromStart(i.startDate)) return "New loyalty cards must expire six months after their start date.";
    if (i.visits.length || i.historicalRewardRedeemed) return "New cards cannot have previous washes or a redeemed reward.";
    if (i.planType === "prepaid" && planCredits !== 5) return "New prepaid cards must start with five credits.";
  }
  const dates = i.visits.map((v) => v.date);
  if (new Set(dates).size !== dates.length) return "Duplicate previous wash dates are not allowed.";
  if (dates.join() !== [...dates].sort().join()) return "Enter previous wash dates in chronological order.";
  if (dates.some((d) => d > today || d < i.startDate || d > i.expiryDate)) return "Previous wash dates must fall within the card's valid dates and cannot be in the future.";
  for (const v of i.visits) if (!serviceNames(v.vehicleCategory).includes(v.serviceName)) return "A historical service/package is not valid for its vehicle category.";
  if (i.historicalRewardRedeemed && i.visits.length !== FREE_AFTER_PAID_WASHES) return "Record five previous paid washes before marking the free wash as already redeemed.";
  return null;
}

export async function registerCard(db: Db, raw: RegisterInput, today = isoToday()): Promise<{ cardNumber: string; status: string }> {
  const i = registerInput.parse(raw);
  const bad = validateRegistration(i, today);
  if (bad) throw new BillError(bad, 400);
  const plate = normalizePlate(i.vehicleNumber);
  if (!plate) throw new BillError("Vehicle number is required.", 400);

  return db.transaction(async (tx) => {
    // Serialize registrations for one vehicle so two cards cannot both become active.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${plate}))`);
    const [dup] = await tx.select({ id: loyaltyCards.id }).from(loyaltyCards).where(eq(loyaltyCards.cardNumber, i.cardNumber));
    if (dup) throw new BillError("That loyalty card number is already registered.", 409);

    const same = await tx.select({ phone: loyaltyCards.customerPhone, v: loyaltyCards.vehicleNumber }).from(loyaltyCards)
      .where(sql`upper(regexp_replace(${loyaltyCards.vehicleNumber}, '[^A-Za-z0-9]', '', 'g')) = ${plate}`);
    if (same.length) {
      const cards = (await loadCards(tx, [...new Set(same.map((r) => r.phone))], today)).filter((c) => normalizePlate(c.vehicleNumber) === plate);
      const ok = canRegisterCard(cards, today);
      if (!ok.ok) throw new BillError(ok.reason, 409);
    }

    const rewardDone = i.historicalRewardRedeemed;
    const status = rewardDone ? "completed" : i.expiryDate < today ? "expired" : "active";
    const notes = rewardDone ? `${i.historyNotes}\nFree wash was already redeemed before registration; redemption date not provided.`.trim() : i.historyNotes;
    await tx.insert(customers).values({ customerPhone: i.customerPhone, customerName: i.customerName })
      .onConflictDoUpdate({ target: customers.customerPhone, set: { customerName: i.customerName } });
    const [card] = await tx.insert(loyaltyCards).values({
      cardNumber: i.cardNumber, customerName: i.customerName, customerPhone: i.customerPhone, vehicleNumber: i.vehicleNumber,
      vehicleCategory: i.vehicleCategory, planType: i.planType, startDate: i.startDate, expiryDate: i.expiryDate, status,
      previousPaidVisits: rewardDone ? 0 : i.visits.length, prepaidCreditsRemaining: i.planType === "prepaid" ? i.prepaidCreditsRemaining : 0,
      historyNotes: notes,
    }).returning({ id: loyaltyCards.id });

    for (const v of i.visits) {
      const seq = await tx.execute(sql`SELECT nextval('r1_historical_reference_seq') AS n`);
      const ref = `HIST-${String(Number((seq as unknown as { n: string }[])[0].n)).padStart(4, "0")}`;
      await tx.insert(loyaltyVisits).values({
        loyaltyCardId: card.id, invoiceNumber: null, visitDate: v.date, visitType: "historical_paid",
        notes: "Historical paid wash; amount estimated from the price list.", serviceName: v.serviceName,
        historicalReference: ref, historicalAmount: (await lookupPrice(tx, v.vehicleCategory, v.serviceName)) ?? 0, vehicleCategory: v.vehicleCategory,
      });
    }
    return { cardNumber: i.cardNumber, status };
  });
}

/** Cancel a historical wash: it stops counting toward progress. */
export async function cancelHistorical(db: Db, reference: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [v] = await tx.select().from(loyaltyVisits).where(and(eq(loyaltyVisits.historicalReference, reference), eq(loyaltyVisits.visitType, "historical_paid"))).for("update");
    if (!v) throw new BillError("Historical record not found", 404);
    if (v.isCancelled) throw new BillError("This historical record is already cancelled.", 409);
    const [card] = await tx.select().from(loyaltyCards).where(eq(loyaltyCards.id, v.loyaltyCardId)).for("update");
    const [given] = await tx.execute(sql`SELECT 1 AS x FROM loyalty_redemptions WHERE loyalty_card_id = ${card.id} AND redemption_type = 'free_reward' LIMIT 1`) as unknown as { x: number }[];
    if (given) throw new BillError("A free wash was already given on this card. Cancel that free wash first.", 409);
    await tx.update(loyaltyVisits).set({ isCancelled: true }).where(eq(loyaltyVisits.id, v.id));
    await tx.update(loyaltyCards).set({ previousPaidVisits: sql`GREATEST(${loyaltyCards.previousPaidVisits} - 1, 0)` }).where(eq(loyaltyCards.id, card.id));
  });
}

/** Fix a historical wash's service and amount. */
export async function editHistorical(db: Db, reference: string, serviceName: string, amount: number): Promise<void> {
  if (!serviceName.trim()) throw new BillError("Service is required.", 400);
  if (!(amount >= 0)) throw new BillError("Amount must be zero or more.", 400);
  const r = await db.update(loyaltyVisits).set({ serviceName: serviceName.trim(), historicalAmount: amount })
    .where(and(eq(loyaltyVisits.historicalReference, reference), eq(loyaltyVisits.visitType, "historical_paid"), eq(loyaltyVisits.isCancelled, false))).returning({ id: loyaltyVisits.id });
  if (!r.length) throw new BillError("Historical record not found or already cancelled.", 404);
}
