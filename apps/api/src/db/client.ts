import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema.js";

let pool: ReturnType<typeof postgres> | undefined;
let db: ReturnType<typeof drizzle<typeof schema>> | undefined;

export function getDatabaseUrl(): string | undefined {
  return process.env.DATABASE_URL;
}

/** Lazy pool. Do not call at import time — health/openapi must work without Postgres. */
export function getSql(): ReturnType<typeof postgres> {
  const url = getDatabaseUrl();
  if (!url) {
    throw new Error("DATABASE_URL is not set");
  }
  if (!pool) {
    pool = postgres(url, { max: 4, connect_timeout: 5, idle_timeout: 20 });
  }
  return pool;
}

export function getDb() {
  if (!db) {
    db = drizzle(getSql(), { schema });
  }
  return db;
}

/** SELECT 1. False when DATABASE_URL is missing or Postgres is down. */
export async function pingPostgres(): Promise<boolean> {
  if (!getDatabaseUrl()) return false;
  try {
    const rows = await getSql()`SELECT 1 AS ok`;
    return rows.length > 0;
  } catch {
    return false;
  }
}
