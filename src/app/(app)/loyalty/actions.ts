"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { requireSession } from "@/lib/auth/session";
import { BillError } from "@/lib/billing/createBill";
import { cancelHistorical, editHistorical, registerCard, registerInput, type RegisterInput } from "@/lib/loyalty/register";

type Res<T = object> = ({ ok: true } & T) | { ok: false; error: string };
const fail = (e: unknown): { ok: false; error: string } => {
  if (e instanceof BillError) return { ok: false, error: e.message };
  console.error(e); return { ok: false, error: "Something went wrong. Please try again." };
};

// Staff and admin can register cards.
export async function registerCardAction(raw: RegisterInput): Promise<Res<{ cardNumber: string }>> {
  await requireSession();
  const p = registerInput.safeParse(raw);
  if (!p.success) return { ok: false, error: p.error.issues[0]?.message ?? "Invalid card details" };
  try { const r = await registerCard(db, p.data); revalidatePath("/loyalty"); return { ok: true, cardNumber: r.cardNumber }; }
  catch (e) { return fail(e); }
}

// Admin only.
export async function cancelHistoricalAction(ref: string, cardNumber: string): Promise<Res> {
  await requireSession("admin");
  try { await cancelHistorical(db, ref); revalidatePath(`/loyalty/${cardNumber}`); return { ok: true }; } catch (e) { return fail(e); }
}
export async function editHistoricalAction(ref: string, cardNumber: string, service: string, amount: number): Promise<Res> {
  await requireSession("admin");
  try { await editHistorical(db, ref, service, amount); revalidatePath(`/loyalty/${cardNumber}`); return { ok: true }; } catch (e) { return fail(e); }
}
