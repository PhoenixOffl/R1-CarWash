// R1 loyalty rules. Pure functions only: no database, no clock, no UI.
// Dates are ISO strings (YYYY-MM-DD). Decisions confirmed by the owner, 2 Nov 2026.

export type Plan = "pay_per_wash" | "prepaid";
export type CardStatus = "active" | "completed" | "expired" | "inactive";

export const FREE_AFTER_PAID_WASHES = 5; // the 6th wash is free, both plans
export const CARD_MONTHS = 6;

export interface LoyaltyCard {
  id: number;
  plan: Plan;
  status: CardStatus; // stored status
  startDate: string;
  expiryDate: string;
  paidVisits: number; // counted paid washes, including historical and prepaid
  creditsRemaining: number; // prepaid only
  rewardTaken: boolean; // a free_reward redemption exists
}

export interface InvoiceAmounts {
  total: number; // grand total after discount
  received: number; // payment received
}

export type BillingDecision =
  | { kind: "normal" }
  | { kind: "paid_progress"; cardId: number; progress: 1 } // pay-per-wash, fully paid
  | { kind: "paid_no_progress"; cardId: number } // pay-per-wash, part or unpaid
  | { kind: "prepaid_credit"; cardId: number } // one credit, one progress, zero received
  | { kind: "free_reward"; cardId: number }; // zero-value invoice, card completes

/** Effective status: the stored status, corrected by dates and the reward. */
export function effectiveStatus(card: LoyaltyCard, today: string): CardStatus {
  if (card.status === "inactive") return "inactive";
  if (card.rewardTaken || card.status === "completed") return "completed";
  if (card.status === "expired" || today > card.expiryDate) return "expired";
  if (today < card.startDate) return "inactive";
  return "active";
}

/** Same day-of-month six months later, clamped to the month's last day. */
export function expiryFromStart(start: string): string {
  const [y, m, d] = start.split("-").map(Number);
  const total = m - 1 + CARD_MONTHS;
  const year = y + Math.floor(total / 12);
  const month = (total % 12) + 1;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, last);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** Cards that may take part in billing today. */
export function usableCards(cards: LoyaltyCard[], today: string): LoyaltyCard[] {
  return cards.filter((c) => effectiveStatus(c, today) === "active");
}

/**
 * Decide how a bill is treated. `cards` are the customer's cards already
 * matched to this vehicle (phone, category, normalized plate).
 * An active card always makes the bill a loyalty bill (no normal billing).
 */
export function decideBilling(
  cards: LoyaltyCard[],
  invoice: InvoiceAmounts,
  today: string,
): BillingDecision {
  const usable = usableCards(cards, today);
  if (usable.length === 0) return { kind: "normal" };
  if (usable.length > 1) {
    // Registration forbids this; fail loudly rather than pick silently.
    throw new Error("More than one active card for this vehicle");
  }
  const card = usable[0];

  if (card.paidVisits >= FREE_AFTER_PAID_WASHES) {
    return { kind: "free_reward", cardId: card.id };
  }
  if (card.plan === "prepaid") {
    return card.creditsRemaining > 0
      ? { kind: "prepaid_credit", cardId: card.id }
      : { kind: "normal" }; // no credits and no reward due: nothing to apply
  }
  const fullyPaid = invoice.total > 0 && invoice.received >= invoice.total;
  return fullyPaid
    ? { kind: "paid_progress", cardId: card.id, progress: 1 }
    : { kind: "paid_no_progress", cardId: card.id };
}

export const normalizePlate = (p: string) => p.toUpperCase().replace(/[^A-Z0-9]/g, "");

/** A second active card for the same vehicle is refused. */
export function canRegisterCard(
  existingForVehicle: LoyaltyCard[],
  today: string,
): { ok: true } | { ok: false; reason: string } {
  return usableCards(existingForVehicle, today).length > 0
    ? { ok: false, reason: "This vehicle already has an active card." }
    : { ok: true };
}
