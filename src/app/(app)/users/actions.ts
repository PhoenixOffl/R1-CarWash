"use server";
import { revalidatePath } from "next/cache";
import { db } from "@/db/client";
import { requireSession } from "@/lib/auth/session";
import { BillError } from "@/lib/billing/createBill";
import { createUser, newUserInput, resetPassword, setActive, setRole, type NewUser } from "@/lib/users/manage";

type Res = { ok: true } | { ok: false; error: string };
const run = async (fn: () => Promise<unknown>): Promise<Res> => {
  try { await fn(); revalidatePath("/users"); return { ok: true }; }
  catch (e) { if (e instanceof BillError) return { ok: false, error: e.message }; console.error(e); return { ok: false, error: "Something went wrong." }; }
};
// Every action here is admin only, checked on the server.
export async function addUser(raw: NewUser): Promise<Res> {
  await requireSession("admin");
  const p = newUserInput.safeParse(raw); if (!p.success) return { ok: false, error: p.error.issues[0].message };
  return run(() => createUser(db, p.data));
}
export async function resetUserPassword(id: number, password: string): Promise<Res> { await requireSession("admin"); return run(() => resetPassword(db, id, password)); }
export async function toggleUser(id: number, active: boolean): Promise<Res> { const s = await requireSession("admin"); return run(() => setActive(db, id, active, s.userId)); }
export async function changeRole(id: number, role: "staff" | "admin"): Promise<Res> { const s = await requireSession("admin"); return run(() => setRole(db, id, role, s.userId)); }
