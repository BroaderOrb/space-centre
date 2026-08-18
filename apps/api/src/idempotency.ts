import type { Context } from "hono";
import { and, eq, lt, sql } from "drizzle-orm";
import { getDatabaseUrl, getDb } from "./db/client.js";
import { idempotencyKeys } from "./db/schema.js";
import type { ApiKeyRow } from "./key-store.js";
import { IDEMPOTENCY_TTL_MS, isHttpMethod, type HttpMethod } from "./launch-logic.js";

export type IdempotencyRecord = {
  key: string;
  apiKeyId: string;
  method: HttpMethod;
  path: string;
  status: number;
  responseBody: unknown;
  createdAt: Date;
  expiresAt: Date;
};

export type IdempotencyStore = {
  find(key: string, apiKeyId: string): Promise<IdempotencyRecord | null>;
  put(record: IdempotencyRecord): Promise<void>;
  pruneExpired(now: Date): Promise<number>;
};

export function createMemoryIdempotencyStore(seed: IdempotencyRecord[] = []): IdempotencyStore {
  const rows = new Map<string, IdempotencyRecord>();
  for (const row of seed) {
    rows.set(`${row.apiKeyId}:${row.key}`, { ...row });
  }
  return {
    async find(key, apiKeyId) {
      const row = rows.get(`${apiKeyId}:${key}`);
      return row ? { ...row } : null;
    },
    async put(record) {
      rows.set(`${record.apiKeyId}:${record.key}`, { ...record });
    },
    async pruneExpired(now) {
      let deleted = 0;
      for (const [id, row] of rows) {
        if (row.expiresAt <= now) {
          rows.delete(id);
          deleted += 1;
        }
      }
      return deleted;
    },
  };
}

function fromDb(row: typeof idempotencyKeys.$inferSelect): IdempotencyRecord {
  return {
    key: row.key,
    apiKeyId: row.apiKeyId,
    method: row.method,
    path: row.path,
    status: row.status,
    responseBody: row.responseBody,
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  };
}

export function createDrizzleIdempotencyStore(): IdempotencyStore {
  return {
    async find(key, apiKeyId) {
      if (!getDatabaseUrl()) return null;
      const rows = await getDb()
        .select()
        .from(idempotencyKeys)
        .where(and(eq(idempotencyKeys.key, key), eq(idempotencyKeys.apiKeyId, apiKeyId)))
        .limit(1);
      return rows[0] ? fromDb(rows[0]) : null;
    },
    async put(record) {
      if (!getDatabaseUrl()) return;
      if (!isHttpMethod(record.method)) return;
      await getDb()
        .insert(idempotencyKeys)
        .values({
          key: record.key,
          apiKeyId: record.apiKeyId,
          method: record.method,
          path: record.path,
          status: record.status,
          responseBody: record.responseBody as Record<string, unknown>,
          createdAt: record.createdAt,
          expiresAt: record.expiresAt,
        })
        .onConflictDoUpdate({
          target: idempotencyKeys.key,
          set: {
            apiKeyId: record.apiKeyId,
            method: record.method,
            path: record.path,
            status: record.status,
            responseBody: record.responseBody as Record<string, unknown>,
            createdAt: record.createdAt,
            expiresAt: record.expiresAt,
          },
          // Refresh only after TTL. Live rows with a different method/path stay put (409).
          setWhere: sql`${idempotencyKeys.expiresAt} <= ${record.createdAt}`,
        });
    },
    async pruneExpired(now) {
      if (!getDatabaseUrl()) return 0;
      const deleted = await getDb()
        .delete(idempotencyKeys)
        .where(lt(idempotencyKeys.expiresAt, now))
        .returning({ key: idempotencyKeys.key });
      return deleted.length;
    },
  };
}

export async function withIdempotency(
  c: Context,
  store: IdempotencyStore,
  now: () => Date,
  handler: () => Promise<Response>,
): Promise<Response> {
  const header = c.req.header("Idempotency-Key")?.trim();
  const apiKey = c.get("apiKey") as ApiKeyRow | undefined;
  if (!header || !apiKey) return handler();

  const existing = await store.find(header, apiKey.id);
  const t = now();
  if (existing && existing.expiresAt > t) {
    if (existing.method !== c.req.method || existing.path !== c.req.path) {
      return c.json({ error: "conflict" }, 409);
    }
    return c.json(existing.responseBody as Record<string, unknown>, existing.status as 200);
  }

  const res = await handler();
  if (res.status >= 200 && res.status < 500 && res.status !== 429 && isHttpMethod(c.req.method)) {
    let body: unknown = {};
    try {
      body = await res.clone().json();
    } catch {
      body = {};
    }
    await store.put({
      key: header,
      apiKeyId: apiKey.id,
      method: c.req.method,
      path: c.req.path,
      status: res.status,
      responseBody: body,
      createdAt: t,
      expiresAt: new Date(t.getTime() + IDEMPOTENCY_TTL_MS),
    });
  }
  return res;
}
