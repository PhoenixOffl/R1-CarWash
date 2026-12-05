"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { requireSession } from "@/lib/auth/session";
import { BillError, cancelBill, editInput, updateBill, type EditInput } from "@/lib/billing/createBill";

type Res = { ok: true; message: string } | { ok: false; error: string };

// Admin only. Checked here on the server, not just by hiding buttons.
export async function editInvoice(number: string, raw: EditInput): Promise<Res> {
  const s = await requireSession("admin");
  const parsed = editInput.safeParse(raw);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid invoice" };
  try {
    const r = await updateBill(db, number, parsed.data, s.userId);
    revalidatePath("/invoices"); revalidatePath(`/invoices/${number}`);
    const note = r.treatment === "free_reward" ? " Still a free reward wash." : r.treatment === "prepaid_credit" ? " Still uses one prepaid credit." : "";
    return { ok: true, message: `Saved.${note}` };
  } catch (e) {
    if (e instanceof BillError) return { ok: false, error: e.message };
    console.error(e); return { ok: false, error: "Could not save the changes." };
  }
}

export async function cancelInvoice(number: string): Promise<Res> {
  const s = await requireSession("admin");
  try {
    await cancelBill(db, number, s.userId);
    revalidatePath("/invoices"); revalidatePath(`/invoices/${number}`);
    return { ok: true, message: `${number} cancelled. Any loyalty effect was reversed.` };
  } catch (e) {
    if (e instanceof BillError) return { ok: false, error: e.message };
    console.error(e); return { ok: false, error: "Could not cancel the invoice." };
  }
}
