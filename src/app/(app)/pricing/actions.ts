"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { requireSession } from "@/lib/auth/session";
import { BillError } from "@/lib/billing/createBill";
import { setPrice } from "@/lib/pricing/priceList";

export async function updatePrice(category: string, name: string, price: number): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await requireSession("admin"); // admin only, checked on the server
  try { await setPrice(db, category, name, price, s.name); revalidatePath("/pricing"); revalidatePath("/"); return { ok: true }; }
  catch (e) { if (e instanceof BillError) return { ok: false, error: e.message }; console.error(e); return { ok: false, error: "Could not save the price." }; }
}
