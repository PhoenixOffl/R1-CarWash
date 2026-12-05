import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "@/db/schema";
import { clearFailures, isLockedOut, MAX_FAILURES, recordFailure } from "./throttle";

const url = process.env.TEST_DATABASE_URL;
const d = describe.skipIf(!url);
const client = url ? postgres(url, { max: 3 }) : (null as never);
const db = url ? drizzle(client, { schema }) : (null as never);
afterAll(async () => { await client?.end(); });

d("login throttle (real Postgres)", () => {
  beforeEach(async () => { await db.execute(sql`TRUNCATE login_failures`); });
  it("locks after the maximum failures, not before", async () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++) await recordFailure(db, "anu");
    expect(await isLockedOut(db, "anu")).toBe(false);
    await recordFailure(db, "anu");
    expect(await isLockedOut(db, "anu")).toBe(true);
  });
  it("only locks that username", async () => {
    for (let i = 0; i < MAX_FAILURES; i++) await recordFailure(db, "anu");
    expect(await isLockedOut(db, "bala")).toBe(false);
  });
  it("old failures stop counting after the window", async () => {
    for (let i = 0; i < MAX_FAILURES; i++) await recordFailure(db, "anu");
    await db.execute(sql`UPDATE login_failures SET at = now() - interval '16 minutes'`);
    expect(await isLockedOut(db, "anu")).toBe(false);
  });
  it("a successful sign-in clears the count", async () => {
    for (let i = 0; i < MAX_FAILURES - 1; i++) await recordFailure(db, "anu");
    await clearFailures(db, "anu");
    await recordFailure(db, "anu");
    expect(await isLockedOut(db, "anu")).toBe(false);
  });
});
