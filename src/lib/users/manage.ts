import bcrypt from "bcryptjs";
import { and, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import type { Db } from "@/db/client";
import { users } from "@/db/schema";
import { BillError } from "@/lib/billing/createBill";

export const newUserInput = z.object({
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._-]{3,32}$/, "Username: 3 to 32 letters, numbers, dot, dash or underscore"),
  displayName: z.string().trim().min(1, "Name is required"),
  password: z.string().min(8, "Password must be at least 8 characters"),
  role: z.enum(["staff", "admin"]),
});
export type NewUser = z.infer<typeof newUserInput>;

export async function createUser(db: Db, raw: NewUser) {
  const u = newUserInput.parse(raw);
  const hash = await bcrypt.hash(u.password, 12);
  try {
    const [row] = await db.insert(users).values({ username: u.username, displayName: u.displayName, passwordHash: hash, role: u.role }).returning({ id: users.id });
    return row.id;
  } catch (e) {
    const c = (e as { code?: string; cause?: { code?: string } }); if ((c.cause ?? c).code === "23505") throw new BillError("That username is already taken.", 409);
    throw e;
  }
}

export async function resetPassword(db: Db, userId: number, password: string) {
  if (password.length < 8) throw new BillError("Password must be at least 8 characters", 400);
  const r = await db.update(users).set({ passwordHash: await bcrypt.hash(password, 12) }).where(eq(users.id, userId)).returning({ id: users.id });
  if (!r.length) throw new BillError("User not found", 404);
}

/** Always leave at least one active admin, and never let the last admin lock everyone out. */
async function otherActiveAdmins(tx: Parameters<Parameters<Db["transaction"]>[0]>[0], userId: number) {
  const [r] = await tx.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(users).where(and(eq(users.role, "admin"), eq(users.isActive, true), ne(users.id, userId)));
  return r.n;
}

export async function setActive(db: Db, userId: number, active: boolean, actingUserId: number) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('r1-admin-guard'))`); // serialize admin changes
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!u) throw new BillError("User not found", 404);
    if (!active && userId === actingUserId) throw new BillError("You cannot deactivate your own account.", 409);
    if (!active && u.role === "admin" && (await otherActiveAdmins(tx, userId)) === 0) throw new BillError("This is the only active admin.", 409);
    await tx.update(users).set({ isActive: active }).where(eq(users.id, userId));
  });
}

export async function setRole(db: Db, userId: number, role: "staff" | "admin", actingUserId: number) {
  await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('r1-admin-guard'))`); // serialize admin changes
    const [u] = await tx.select().from(users).where(eq(users.id, userId)).for("update");
    if (!u) throw new BillError("User not found", 404);
    if (role !== "admin" && u.role === "admin" && u.isActive && (await otherActiveAdmins(tx, userId)) === 0) throw new BillError("This is the only active admin.", 409);
    if (role !== "admin" && userId === actingUserId) throw new BillError("You cannot remove your own admin access.", 409);
    await tx.update(users).set({ role }).where(eq(users.id, userId));
  });
}
