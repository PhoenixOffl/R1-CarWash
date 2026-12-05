import { asc } from "drizzle-orm";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { requireSession } from "@/lib/auth/session";
import UsersManager from "./UsersManager";

export const dynamic = "force-dynamic";
export default async function UsersPage() {
  const me = await requireSession("admin");
  const rows = await db.select({ id: users.id, username: users.username, displayName: users.displayName, role: users.role, isActive: users.isActive }).from(users).orderBy(asc(users.id));
  return <UsersManager me={me.userId} rows={rows.map((r) => ({ ...r, role: r.role as "staff" | "admin" }))} />;
}
