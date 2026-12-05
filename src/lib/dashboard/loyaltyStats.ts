import type { Db } from "@/db/client";
import { loadCards } from "@/lib/loyalty/queries";
import { loyaltyCards, loyaltyRedemptions } from "@/db/schema";
import { eq, sql } from "drizzle-orm";

export interface LoyaltyStats {
  active: number; completed: number; expired: number; freeWashesGiven: number;
  prepaidCreditsOutstanding: number; expiringSoon: { cardNumber: string; customer: string; vehicle: string; expiryDate: string }[];
  readyForFree: number; // active cards whose next wash is free
}

const addDays = (iso: string, n: number) => { const d = new Date(iso + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Uses the same status logic as billing, so the numbers can never disagree with the LC indicator. */
export async function loyaltyStats(db: Db, today: string, soonDays = 14): Promise<LoyaltyStats> {
  const rows = await db.select({ phone: loyaltyCards.customerPhone, name: loyaltyCards.customerName, id: loyaltyCards.id }).from(loyaltyCards);
  const cards = await loadCards(db, [...new Set(rows.map((r) => r.phone))], today);
  const name = new Map(rows.map((r) => [r.id, r.name]));
  const [fw] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(loyaltyRedemptions).where(eq(loyaltyRedemptions.redemptionType, "free_reward"));
  const active = cards.filter((c) => c.effective === "active");
  const limit = addDays(today, soonDays);
  return {
    active: active.length, completed: cards.filter((c) => c.effective === "completed").length, expired: cards.filter((c) => c.effective === "expired").length,
    freeWashesGiven: fw.n,
    prepaidCreditsOutstanding: active.filter((c) => c.plan === "prepaid").reduce((s, c) => s + c.creditsRemaining, 0),
    readyForFree: active.filter((c) => c.paidVisits >= 5).length,
    expiringSoon: active.filter((c) => c.expiryDate <= limit).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate))
      .map((c) => ({ cardNumber: c.cardNumber, customer: name.get(c.id) ?? "", vehicle: c.vehicleNumber, expiryDate: c.expiryDate })),
  };
}
