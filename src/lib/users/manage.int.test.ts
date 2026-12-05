import { afterAll, beforeEach, describe, expect, it } from "vitest";
import bcrypt from "bcryptjs";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { createUser, resetPassword, setActive, setRole } from "./manage";

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 5 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
afterAll(async () => { await client?.end(); });
const mk = (username: string, role: "staff" | "admin" = "staff") => createUser(db, { username, displayName: username, password: "password123", role });
const get = async (id: number) => (await db.select().from(schema.users).where(eq(schema.users.id, id)))[0];

d("user management (real Postgres)", () => {
  beforeEach(async () => { await db.execute(sql`TRUNCATE users RESTART IDENTITY CASCADE`); });
  it("creates a user with a hashed password", async () => {
    const id = await mk("Staff.One"); const u = await get(id);
    expect(u.username).toBe("staff.one"); expect(u.passwordHash).not.toContain("password123");
    expect(await bcrypt.compare("password123", u.passwordHash)).toBe(true);
  });
  it("rejects a duplicate username, a short password and a bad username", async () => {
    await mk("anu");
    await expect(mk("ANU")).rejects.toMatchObject({ status: 409 });
    await expect(createUser(db, { username: "bob", displayName: "Bob", password: "short", role: "staff" })).rejects.toThrow();
    await expect(createUser(db, { username: "b b", displayName: "Bob", password: "password123", role: "staff" })).rejects.toThrow();
  });
  it("reset password changes the hash", async () => {
    const id = await mk("anu"); await resetPassword(db, id, "newpassword9");
    expect(await bcrypt.compare("newpassword9", (await get(id)).passwordHash)).toBe(true);
    await expect(resetPassword(db, id, "short")).rejects.toMatchObject({ status: 400 });
  });
  it("deactivate and reactivate a staff user", async () => {
    const admin = await mk("boss", "admin"); const s = await mk("anu");
    await setActive(db, s, false, admin); expect((await get(s)).isActive).toBe(false);
    await setActive(db, s, true, admin); expect((await get(s)).isActive).toBe(true);
  });
  it("cannot deactivate yourself", async () => {
    const a = await mk("boss", "admin"); await mk("boss2", "admin");
    await expect(setActive(db, a, false, a)).rejects.toMatchObject({ status: 409 });
  });
  it("cannot deactivate or demote the only active admin", async () => {
    const a = await mk("boss", "admin"); const s = await mk("anu"); void s;
    await expect(setActive(db, a, false, s)).rejects.toMatchObject({ status: 409 });
    await expect(setRole(db, a, "staff", s)).rejects.toMatchObject({ status: 409 });
    expect((await get(a)).role).toBe("admin");
  });
  it("with two admins one can be demoted", async () => {
    const a = await mk("boss", "admin"); const b = await mk("boss2", "admin");
    await setRole(db, b, "staff", a); expect((await get(b)).role).toBe("staff");
  });
  it("two admins cannot demote each other at the same moment and leave none (50 tries)", async () => {
    for (let i = 0; i < 50; i++) {
      await db.execute(sql`TRUNCATE users RESTART IDENTITY CASCADE`);
      const ins = async (u: string) => (await db.insert(schema.users).values({ username: u, displayName: u, passwordHash: "x", role: "admin" }).returning({ id: schema.users.id }))[0].id;
      const a = await ins("boss"), b = await ins("boss2");
      await Promise.allSettled([setRole(db, a, "staff", b), setRole(db, b, "staff", a), setActive(db, a, false, b), setActive(db, b, false, a)]);
      const admins = (await db.select().from(schema.users)).filter((u) => u.role === "admin" && u.isActive);
      expect(admins.length).toBeGreaterThanOrEqual(1);
    }
  });
});
