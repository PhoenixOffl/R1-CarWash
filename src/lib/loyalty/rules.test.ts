import { describe, expect, it } from "vitest";
import {
  canRegisterCard, decideBilling, effectiveStatus, expiryFromStart,
  normalizePlate, type LoyaltyCard,
} from "./rules";

const T = "2026-11-02";
const card = (o: Partial<LoyaltyCard> = {}): LoyaltyCard => ({
  id: 1, plan: "pay_per_wash", status: "active", startDate: "2026-10-01",
  expiryDate: "2027-04-01", paidVisits: 0, creditsRemaining: 0, rewardTaken: false, ...o,
});
const paid = { total: 500, received: 500 };

describe("effectiveStatus", () => {
  it("active inside dates", () => expect(effectiveStatus(card(), T)).toBe("active"));
  it("expires after the expiry date", () => expect(effectiveStatus(card({ expiryDate: "2026-11-01" }), T)).toBe("expired"));
  it("is active on the expiry day", () => expect(effectiveStatus(card({ expiryDate: T }), T)).toBe("active"));
  it("completes once the reward is taken", () => expect(effectiveStatus(card({ rewardTaken: true }), T)).toBe("completed"));
  it("not started yet is not usable", () => expect(effectiveStatus(card({ startDate: "2026-12-01" }), T)).toBe("inactive"));
  it("inactive stays inactive", () => expect(effectiveStatus(card({ status: "inactive" }), T)).toBe("inactive"));
});

describe("expiryFromStart", () => {
  it("adds six months", () => expect(expiryFromStart("2026-11-02")).toBe("2027-05-02"));
  it("clamps month end", () => expect(expiryFromStart("2026-08-31")).toBe("2027-02-28"));
  it("handles leap years", () => expect(expiryFromStart("2027-08-31")).toBe("2028-02-29"));
  it("rolls the year", () => expect(expiryFromStart("2026-12-15")).toBe("2027-06-15"));
});

describe("decideBilling", () => {
  it("no cards is a normal invoice", () => expect(decideBilling([], paid, T)).toEqual({ kind: "normal" }));
  it("completed card is ignored", () => expect(decideBilling([card({ rewardTaken: true })], paid, T)).toEqual({ kind: "normal" }));
  it("expired card is ignored", () => expect(decideBilling([card({ expiryDate: "2026-10-31" })], paid, T)).toEqual({ kind: "normal" }));
  it("inactive card is ignored", () => expect(decideBilling([card({ status: "inactive" })], paid, T)).toEqual({ kind: "normal" }));

  it("pay-per-wash progress on a fully paid wash", () =>
    expect(decideBilling([card()], paid, T)).toEqual({ kind: "paid_progress", cardId: 1, progress: 1 }));
  it("part-paid pay-per-wash adds no progress but is still a loyalty bill", () =>
    expect(decideBilling([card()], { total: 500, received: 200 }, T)).toEqual({ kind: "paid_no_progress", cardId: 1 }));
  it("unpaid pay-per-wash adds no progress", () =>
    expect(decideBilling([card()], { total: 500, received: 0 }, T)).toEqual({ kind: "paid_no_progress", cardId: 1 }));
  it("zero total is never a paid wash", () =>
    expect(decideBilling([card()], { total: 0, received: 0 }, T)).toEqual({ kind: "paid_no_progress", cardId: 1 }));

  it("6th wash is free for pay-per-wash", () =>
    expect(decideBilling([card({ paidVisits: 5 })], paid, T)).toEqual({ kind: "free_reward", cardId: 1 }));
  it("5th paid wash is still paid", () =>
    expect(decideBilling([card({ paidVisits: 4 })], paid, T)).toEqual({ kind: "paid_progress", cardId: 1, progress: 1 }));

  it("prepaid uses one credit", () =>
    expect(decideBilling([card({ plan: "prepaid", creditsRemaining: 3, paidVisits: 2 })], paid, T)).toEqual({ kind: "prepaid_credit", cardId: 1 }));
  it("prepaid ignores the amount entered", () =>
    expect(decideBilling([card({ plan: "prepaid", creditsRemaining: 5 })], { total: 500, received: 0 }, T)).toEqual({ kind: "prepaid_credit", cardId: 1 }));
  it("6th wash is free for prepaid too", () =>
    expect(decideBilling([card({ plan: "prepaid", creditsRemaining: 0, paidVisits: 5 })], paid, T)).toEqual({ kind: "free_reward", cardId: 1 }));
  it("prepaid with no credits and no reward due is normal", () =>
    expect(decideBilling([card({ plan: "prepaid", creditsRemaining: 0, paidVisits: 2 })], paid, T)).toEqual({ kind: "normal" }));

  it("a completed card beside a new active card: the new one applies", () =>
    expect(decideBilling([card({ id: 1, rewardTaken: true }), card({ id: 2 })], paid, T)).toEqual({ kind: "paid_progress", cardId: 2, progress: 1 }));
  it("two active cards for one vehicle is an error", () =>
    expect(() => decideBilling([card({ id: 1 }), card({ id: 2 })], paid, T)).toThrow());
});

describe("canRegisterCard", () => {
  it("allows the first card", () => expect(canRegisterCard([], T)).toEqual({ ok: true }));
  it("refuses a second active card", () => expect(canRegisterCard([card()], T).ok).toBe(false));
  it("allows a new card after completion", () => expect(canRegisterCard([card({ rewardTaken: true })], T)).toEqual({ ok: true }));
  it("allows a new card after expiry", () => expect(canRegisterCard([card({ expiryDate: "2026-10-01" })], T)).toEqual({ ok: true }));
});

describe("normalizePlate", () => {
  it("ignores case, spaces and dashes", () => expect(normalizePlate("tn 70-ab 1234")).toBe("TN70AB1234"));
});
