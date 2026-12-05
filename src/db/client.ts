import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");

// One connection pool per server process.
const globalForDb = globalThis as unknown as { sql?: ReturnType<typeof postgres> };
// prepare:false is required for Neon's pooled (PgBouncer) connection string; harmless on a direct one.
const sql = globalForDb.sql ?? postgres(url, { max: 10, prepare: false });
if (process.env.NODE_ENV !== "production") globalForDb.sql = sql;

export const db = drizzle(sql, { schema });
export type Db = typeof db;
