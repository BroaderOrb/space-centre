import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { apiKeyHashPepper, databaseUrl, loadDotEnv } from "./env.js";
import { mintAdminKey, type ApiKeyKind } from "./keys.js";
import { apiKeys } from "./db/schema.js";

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

function parseKind(argv: string[]): ApiKeyKind {
  const flag =
    argv.find((arg) => arg.startsWith("--kind="))?.slice("--kind=".length) ??
    (argv.includes("--live") ? "live" : undefined) ??
    (argv.includes("--test") ? "test" : undefined) ??
    process.env.SC_KEY_KIND;
  if (flag === "live" || flag === "test") return flag;
  return process.env.NODE_ENV === "production" || process.env.FLY_APP_NAME
    ? "live"
    : "test";
}

function parseName(argv: string[]): string {
  return (
    argv.find((arg) => arg.startsWith("--name="))?.slice("--name=".length) ||
    process.env.SC_ADMIN_KEY_NAME ||
    "bootstrap-admin"
  );
}

export async function bootstrapAdminKey(argv = process.argv.slice(2)) {
  loadDotEnv();
  const minted = mintAdminKey(apiKeyHashPepper(), parseKind(argv));
  const url = databaseUrl();
  const sql = postgres(url, { max: 1 });
  try {
    const [row] = await drizzle(sql).insert(apiKeys).values({
      prefix: minted.prefix,
      keyHash: minted.keyHash,
      kind: minted.kind,
      scopes: minted.scopes,
      name: parseName(argv),
      createdAt: new Date(),
      ownerLabel: process.env.SC_ADMIN_OWNER ?? null,
    }).returning({ id: apiKeys.id, prefix: apiKeys.prefix });

    // Raw secret on stdout only after INSERT; hash is what Postgres keeps.
    process.stderr.write(
      `created admin key id=${row.id} prefix=${row.prefix} kind=${minted.kind}\n` +
        "store the raw secret once; it is not saved\n",
    );
    process.stdout.write(`${minted.raw}\n`);
    return minted.raw;
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (invokedDirectly()) {
  await bootstrapAdminKey();
}
