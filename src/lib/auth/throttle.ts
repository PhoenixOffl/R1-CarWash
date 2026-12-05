import { and, eq, gt, lt, sql } from "drizzle-orm";
import type { Db } from "@/db/client";
import { loginFailures } from "@/db/schema";

export const MAX_FAILURES = 5;
export const WINDOW_MINUTES = 15;
const since = () => sql`now() - make_interval(mins => ${WINDOW_MINUTES})`;

export async function isLockedOut(db: Db, username: string): Promise<boolean> {
  const [r] = await db.select({ n: sql<number>`count(*)`.mapWith(Number) }).from(loginFailures)
    .where(and(eq(loginFailures.username, username), gt(loginFailures.at, since())));
  return r.n >= MAX_FAILURES;
}
export async function recordFailure(db: Db, username: string): Promise<void> {
  await db.insert(loginFailures).values({ username });
  await db.delete(loginFailures).where(lt(loginFailures.at, sql`now() - interval '1 day'`)); // keep the table small
}
export async function clearFailures(db: Db, username: string): Promise<void> {
  await db.delete(loginFailures).where(eq(loginFailures.username, username));
}
