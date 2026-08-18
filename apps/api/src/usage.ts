import { createHmac, randomUUID } from "node:crypto";
import type { Context, Next } from "hono";
import type { AuthRuntime } from "./auth.js";
import { clientIp } from "./auth.js";
import { getDatabaseUrl, getDb } from "./db/client.js";
import { usageEvents } from "./db/schema.js";
import type { ApiKeyRow } from "./key-store.js";
import { isHttpMethod, type HttpMethod } from "./launch-logic.js";
import { isPublicSitePath } from "./spa.js";
import { lt } from "drizzle-orm";

export type UsageRecord = {
  id: string;
  occurredAt: Date;
  apiKeyId: string | null;
  ipHash: string | null;
  route: string;
  method: HttpMethod;
  status: number;
  bytes: number;
  units: number;
};

export type UsageStore = {
  record(row: UsageRecord): Promise<void>;
  pruneOlderThan(cutoff: Date): Promise<number>;
  list(): Promise<UsageRecord[]>;
};

/** HMAC so usage_events never stores the raw Fly-Client-IP. */
export function hashIp(pepper: string, ip: string): string {
  return createHmac("sha256", pepper).update(ip, "utf8").digest("hex");
}

export function createMemoryUsageStore(seed: UsageRecord[] = []): UsageStore {
  const rows = [...seed];
  return {
    async record(row) {
      rows.push({ ...row });
    },
    async pruneOlderThan(cutoff) {
      let deleted = 0;
      for (let i = rows.length - 1; i >= 0; i -= 1) {
        const item = rows[i];
        if (item && item.occurredAt < cutoff) {
          rows.splice(i, 1);
          deleted += 1;
        }
      }
      return deleted;
    },
    async list() {
      return rows.map((row) => ({ ...row }));
    },
  };
}

function fromDb(row: typeof usageEvents.$inferSelect): UsageRecord {
  return {
    id: row.id,
    occurredAt: row.occurredAt,
    apiKeyId: row.apiKeyId,
    ipHash: row.ipHash,
    route: row.route,
    method: row.method,
    status: row.status,
    bytes: row.bytes,
    units: row.units,
  };
}

export function createDrizzleUsageStore(): UsageStore {
  return {
    async record(row) {
      if (!getDatabaseUrl()) return;
      await getDb().insert(usageEvents).values({
        id: row.id,
        occurredAt: row.occurredAt,
        apiKeyId: row.apiKeyId,
        ipHash: row.ipHash,
        route: row.route,
        method: row.method,
        status: row.status,
        bytes: row.bytes,
        units: row.units,
      });
    },
    async pruneOlderThan(cutoff) {
      if (!getDatabaseUrl()) return 0;
      const deleted = await getDb()
        .delete(usageEvents)
        .where(lt(usageEvents.occurredAt, cutoff))
        .returning({ id: usageEvents.id });
      return deleted.length;
    },
    async list() {
      if (!getDatabaseUrl()) return [];
      const rows = await getDb().select().from(usageEvents);
      return rows.map(fromDb);
    },
  };
}

export function createUsageRecorder(runtime: AuthRuntime, store: UsageStore) {
  return async function usageRecorder(c: Context, next: Next) {
    await next();
    const method = c.req.method;
    if (!isHttpMethod(method)) return;
    if (method === "GET" && isPublicSitePath(c.req.path)) return;
    let bytes = 0;
    try {
      const len = c.res.headers.get("content-length");
      if (len && /^\d+$/.test(len)) {
        bytes = Number(len);
      } else {
        bytes = (await c.res.clone().arrayBuffer()).byteLength;
      }
    } catch {
      bytes = 0;
    }
    const key = c.get("apiKey") as ApiKeyRow | undefined;
    void store
      .record({
        id: randomUUID(),
        occurredAt: runtime.now(),
        apiKeyId: key?.id ?? null,
        ipHash: hashIp(runtime.pepper, clientIp(c)),
        route: c.req.path,
        method,
        status: c.res.status,
        bytes,
        units: 1,
      })
      .catch(() => {
        // metering must not fail the request
      });
  };
}
