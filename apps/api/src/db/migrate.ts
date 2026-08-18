import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

/**
 * Apply committed SQL in src/db/migrations. Python never runs this.
 * DATABASE_URL defaults to local Compose (.env.example).
 */
const url =
  process.env.DATABASE_URL ??
  "postgres://space:space@127.0.0.1:5432/space_centre";

const migrationsFolder = join(dirname(fileURLToPath(import.meta.url)), "migrations");
const sql = postgres(url, { max: 1 });

try {
  await migrate(drizzle(sql), { migrationsFolder });
} finally {
  await sql.end({ timeout: 5 });
}
