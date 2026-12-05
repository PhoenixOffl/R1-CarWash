"use server";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { createSession, destroySession } from "@/lib/auth/session";
import { clearFailures, isLockedOut, recordFailure } from "@/lib/auth/throttle";

// Compared against when the user does not exist, at the SAME cost as real hashes (12), so response time
// does not reveal which usernames exist.
let dummy: string | undefined;
const dummyHash = () => (dummy ??= bcrypt.hashSync("not-a-real-password", 12));

export async function login(_: { error?: string; username?: string } | undefined, form: FormData) {
  const username = String(form.get("username") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  if (username && (await isLockedOut(db, username))) return { error: "Too many wrong attempts. Try again in 15 minutes, or ask an admin.", username };
  const [u] = await db.select().from(users).where(eq(users.username, username)).limit(1);
  const ok = await bcrypt.compare(password, u?.passwordHash ?? dummyHash());
  if (!u || !u.isActive || !ok) { if (username) await recordFailure(db, username); return { error: "Wrong username or password.", username }; }
  await clearFailures(db, username);
  await createSession({ userId: u.id, name: u.displayName, role: u.role as "staff" | "admin" });
  redirect("/");
}
export async function logout() { await destroySession(); redirect("/login"); }
