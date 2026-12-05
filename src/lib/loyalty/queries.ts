import { and, eq, inArray } from "drizzle-orm";
import type { Db } from "@/db/client";

/** Anything that can run selects: the db or a transaction. */
export type Executor = Pick<Db, "select">;
import { loyaltyCards, loyaltyRedemptions } from "@/db/schema";
import { decideBilling, effectiveStatus, normalizePlate, type CardStatus, type LoyaltyCard } from "./rules";

export const isoToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

export interface CardView extends LoyaltyCard {
  cardNumber: string; customerPhone: string; vehicleNumber: string; vehicleCategory: string;
  effective: CardStatus;
}

/** Cards for the given phones, with the true status (active / completed / expired / inactive). */
export async function loadCards(db: Executor, phones: string[], today = isoToday()): Promise<CardView[]> {
  if (phones.length === 0) return [];
  const rows = await db.select().from(loyaltyCards).where(inArray(loyaltyCards.customerPhone, phones));
  if (rows.length === 0) return [];
  const done = new Set((await db.select({ id: loyaltyRedemptions.loyaltyCardId }).from(loyaltyRedemptions)
    .where(and(eq(loyaltyRedemptions.redemptionType, "free_reward"), inArray(loyaltyRedemptions.loyaltyCardId, rows.map((r) => r.id)))))
    .map((r) => r.id));
  return rows.map((r) => {
    const base: LoyaltyCard = {
      id: r.id, plan: r.planType as LoyaltyCard["plan"], status: r.status === "cancelled" ? "inactive" : (r.status as CardStatus),
      startDate: r.startDate, expiryDate: r.expiryDate, paidVisits: r.previousPaidVisits,
      creditsRemaining: r.prepaidCreditsRemaining, rewardTaken: done.has(r.id),
    };
    return { ...base, cardNumber: r.cardNumber, customerPhone: r.customerPhone, vehicleNumber: r.vehicleNumber,
      vehicleCategory: r.vehicleCategory, effective: effectiveStatus(base, today) };
  });
}

/** The ONLY rule for showing the LC indicator: the card is active today. */
export const showsIndicator = (c: CardView) => c.effective === "active";

export interface Indicator {
  cardNumber: string; plan: LoyaltyCard["plan"]; paidVisits: number; creditsRemaining: number;
  next: "paid" | "prepaid" | "free";
}

/** Indicator for a bill being typed. Null means: no indicator, normal bill. */
export async function indicatorFor(db: Db, phone: string, category: string, plate: string, today = isoToday()): Promise<Indicator | null> {
  const p = normalizePlate(plate);
  if (!/^\d{10}$/.test(phone) || !p) return null;
  const cards = (await loadCards(db, [phone], today))
    .filter((c) => c.vehicleCategory === category && normalizePlate(c.vehicleNumber) === p);
  const active = cards.filter(showsIndicator);
  if (active.length !== 1) return null;
  const d = decideBilling(active, { total: 1, received: 1 }, today);
  if (d.kind === "normal") return null;
  const c = active[0];
  return { cardNumber: c.cardNumber, plan: c.plan, paidVisits: c.paidVisits, creditsRemaining: c.creditsRemaining,
    next: d.kind === "free_reward" ? "free" : d.kind === "prepaid_credit" ? "prepaid" : "paid" };
}
