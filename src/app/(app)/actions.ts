"use server";
import { db } from "@/db/client";
import { requireSession } from "@/lib/auth/session";
import { BillError, billInput, createBill, type BillInput, type BillResult } from "@/lib/billing/createBill";

export async function submitBill(raw: BillInput): Promise<{ ok: true; result: BillResult } | { ok: false; error: string }> {
  const s = await requireSession();
  const parsed = billInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid bill" };
  try {
    return { ok: true, result: await createBill(db, parsed.data, s.userId) };
  } catch (e) {
    if (e instanceof BillError) return { ok: false, error: e.message };
    console.error(e);
    return { ok: false, error: "Could not save the bill. Please try again." };
  }
}
