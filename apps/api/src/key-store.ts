import { and, desc, eq, isNull } from "drizzle-orm";
import { getDb } from "./db/client.js";
import { apiKeys } from "./db/schema.js";
import type { ApiKeyKind, ApiKeyScope } from "./keys.js";

export type ApiKeyRow = {
  id: string;
  prefix: string;
  keyHash: string;
  kind: ApiKeyKind;
  scopes: ApiKeyScope[];
  name: string;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  ownerLabel: string | null;
};

export type RevokeResult =
  | { status: "revoked"; row: ApiKeyRow }
  | { status: "already_revoked"; row: ApiKeyRow }
  | { status: "not_found" };

export type KeyStore = {
  insert(row: ApiKeyRow): Promise<ApiKeyRow>;
  list(): Promise<ApiKeyRow[]>;
  findById(id: string): Promise<ApiKeyRow | null>;
  findByHash(keyHash: string): Promise<ApiKeyRow | null>;
  revoke(id: string, at: Date): Promise<RevokeResult>;
  touchLastUsed(id: string, at: Date): Promise<void>;
};

function asScopes(value: string[] | null | undefined): ApiKeyScope[] {
  return (value ?? []) as ApiKeyScope[];
}

function fromDb(row: typeof apiKeys.$inferSelect): ApiKeyRow {
  return {
    id: row.id,
    prefix: row.prefix,
    keyHash: row.keyHash,
    kind: row.kind,
    scopes: asScopes(row.scopes),
    name: row.name,
    createdAt: row.createdAt,
    lastUsedAt: row.lastUsedAt,
    revokedAt: row.revokedAt,
    ownerLabel: row.ownerLabel,
  };
}

export function createMemoryKeyStore(seed: ApiKeyRow[] = []): KeyStore {
  const byId = new Map<string, ApiKeyRow>();
  const byHash = new Map<string, ApiKeyRow>();
  for (const row of seed) {
    byId.set(row.id, row);
    byHash.set(row.keyHash, row);
  }

  return {
    async insert(row) {
      const stored = { ...row, scopes: [...row.scopes] };
      byId.set(stored.id, stored);
      byHash.set(stored.keyHash, stored);
      return { ...stored, scopes: [...stored.scopes] };
    },
    async list() {
      return [...byId.values()]
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
        .map((row) => ({ ...row, scopes: [...row.scopes] }));
    },
    async findById(id) {
      const row = byId.get(id);
      return row ? { ...row, scopes: [...row.scopes] } : null;
    },
    async findByHash(keyHash) {
      const row = byHash.get(keyHash);
      return row ? { ...row, scopes: [...row.scopes] } : null;
    },
    async revoke(id, at) {
      const row = byId.get(id);
      if (!row) return { status: "not_found" };
      if (row.revokedAt) {
        return { status: "already_revoked", row: { ...row, scopes: [...row.scopes] } };
      }
      const updated = { ...row, revokedAt: at };
      byId.set(id, updated);
      byHash.set(updated.keyHash, updated);
      return { status: "revoked", row: { ...updated, scopes: [...updated.scopes] } };
    },
    async touchLastUsed(id, at) {
      const row = byId.get(id);
      if (!row) return;
      const updated = { ...row, lastUsedAt: at };
      byId.set(id, updated);
      byHash.set(updated.keyHash, updated);
    },
  };
}

export function createDrizzleKeyStore(): KeyStore {
  return {
    async insert(row) {
      const db = getDb();
      const [created] = await db
        .insert(apiKeys)
        .values({
          id: row.id,
          prefix: row.prefix,
          keyHash: row.keyHash,
          kind: row.kind,
          scopes: row.scopes,
          name: row.name,
          createdAt: row.createdAt,
          lastUsedAt: row.lastUsedAt,
          revokedAt: row.revokedAt,
          ownerLabel: row.ownerLabel,
        })
        .returning();
      if (!created) {
        throw new Error("api_keys insert returned no row");
      }
      return fromDb(created);
    },
    async list() {
      const rows = await getDb().select().from(apiKeys).orderBy(desc(apiKeys.createdAt));
      return rows.map(fromDb);
    },
    async findById(id) {
      const rows = await getDb().select().from(apiKeys).where(eq(apiKeys.id, id)).limit(1);
      return rows[0] ? fromDb(rows[0]) : null;
    },
    async findByHash(keyHash) {
      const rows = await getDb()
        .select()
        .from(apiKeys)
        .where(eq(apiKeys.keyHash, keyHash))
        .limit(1);
      return rows[0] ? fromDb(rows[0]) : null;
    },
    async revoke(id, at) {
      const rows = await getDb()
        .update(apiKeys)
        .set({ revokedAt: at })
        .where(and(eq(apiKeys.id, id), isNull(apiKeys.revokedAt)))
        .returning();
      if (rows[0]) return { status: "revoked", row: fromDb(rows[0]) };
      const existing = await getDb().select().from(apiKeys).where(eq(apiKeys.id, id)).limit(1);
      if (!existing[0]) return { status: "not_found" };
      return { status: "already_revoked", row: fromDb(existing[0]) };
    },
    async touchLastUsed(id, at) {
      await getDb().update(apiKeys).set({ lastUsedAt: at }).where(eq(apiKeys.id, id));
    },
  };
}
