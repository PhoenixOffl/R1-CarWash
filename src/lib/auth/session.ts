import "server-only";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { users } from "@/db/schema";

export type Role = "staff" | "admin";
export interface Session { userId: number; name: string; role: Role }

const COOKIE = "r1_session";
const key = () => {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error("SESSION_SECRET must be set (32+ characters)");
  return new TextEncoder().encode(s);
};

export async function createSession(s: Session) {
  const token = await new SignJWT({ ...s }).setProtectedHeader({ alg: "HS256" })
    .setIssuedAt().setExpirationTime("12h").sign(key());
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 12 });
}
export async function destroySession() { (await cookies()).delete(COOKIE); }

export async function getSession(): Promise<Session | null> {
  const t = (await cookies()).get(COOKIE)?.value;
  if (!t) return null;
  try {
    const { payload } = await jwtVerify(t, key());
    // Trust the database, not the cookie: a deactivated user or a changed role takes effect immediately.
    const [u] = await db.select().from(users).where(eq(users.id, Number(payload.userId))).limit(1);
    if (!u || !u.isActive) return null;
    return { userId: u.id, name: u.displayName, role: u.role as Role };
  } catch { return null; }
}

/** Use at the top of every page, action and API route. Never rely on the proxy alone. */
export async function requireSession(role?: Role): Promise<Session> {
  const s = await getSession();
  if (!s) redirect("/login");
  if (role && s.role !== role && s.role !== "admin") redirect("/");
  return s;
}
