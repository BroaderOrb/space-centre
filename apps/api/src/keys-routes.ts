import { randomUUID } from "node:crypto";
import type { Context, Hono } from "hono";
import type { AuthRuntime } from "./auth.js";
import type { ApiKeyRow } from "./key-store.js";
import {
  generateRawApiKey,
  hashApiKey,
  isApiKeyKind,
  isApiKeyScope,
  keyDisplayPrefix,
  type ApiKeyKind,
  type ApiKeyScope,
} from "./keys.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type PublicKey = {
  id: string;
  prefix: string;
  kind: ApiKeyKind;
  scopes: ApiKeyScope[];
  name: string;
  created_at: string;
  last_used_at: string | null;
  revoked_at: string | null;
  owner_label: string | null;
};

export function toPublicKey(row: ApiKeyRow): PublicKey {
  return {
    id: row.id,
    prefix: row.prefix,
    kind: row.kind,
    scopes: row.scopes,
    name: row.name,
    created_at: row.createdAt.toISOString(),
    last_used_at: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revoked_at: row.revokedAt ? row.revokedAt.toISOString() : null,
    owner_label: row.ownerLabel,
  };
}

function parseCreateBody(body: unknown):
  | {
      ok: true;
      value: {
        name: string;
        scopes: ApiKeyScope[];
        kind: ApiKeyKind;
        owner_label: string | null;
      };
    }
  | { ok: false } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false };
  }
  const rec = body as Record<string, unknown>;
  for (const key of Object.keys(rec)) {
    if (key !== "name" && key !== "scopes" && key !== "kind" && key !== "owner_label") {
      return { ok: false };
    }
  }
  if (typeof rec.name !== "string" || rec.name.trim().length === 0) {
    return { ok: false };
  }
  if (!Array.isArray(rec.scopes) || rec.scopes.length === 0) {
    return { ok: false };
  }
  const scopes: ApiKeyScope[] = [];
  for (const scope of rec.scopes) {
    if (!isApiKeyScope(scope) || scopes.includes(scope)) return { ok: false };
    scopes.push(scope);
  }
  const kind = rec.kind === undefined ? "live" : rec.kind;
  if (!isApiKeyKind(kind)) return { ok: false };
  if (
    rec.owner_label !== undefined &&
    rec.owner_label !== null &&
    typeof rec.owner_label !== "string"
  ) {
    return { ok: false };
  }
  const label =
    typeof rec.owner_label === "string" && rec.owner_label.trim().length > 0
      ? rec.owner_label.trim()
      : null;
  return {
    ok: true,
    value: {
      name: rec.name.trim(),
      scopes,
      kind,
      owner_label: label,
    },
  };
}

export function mountKeyRoutes(app: Hono, runtime: AuthRuntime): void {
  app.post("/v1/admin/keys", (c) => createApiKey(c, runtime));
  app.get("/v1/admin/keys", (c) => listApiKeys(c, runtime));
  app.post("/v1/admin/keys/:id/revoke", (c) => revokeApiKey(c, runtime));
}

async function createApiKey(c: Context, runtime: AuthRuntime) {
  if (!runtime.pepper) {
    return c.json({ error: "unauthorized" }, 401);
  }
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "bad_request" }, 400);
  }
  const parsed = parseCreateBody(body);
  if (!parsed.ok) {
    return c.json({ error: "bad_request" }, 400);
  }

  const raw = generateRawApiKey(parsed.value.kind);
  const row = await runtime.keyStore.insert({
    id: randomUUID(),
    prefix: keyDisplayPrefix(raw),
    keyHash: hashApiKey(runtime.pepper, raw),
    kind: parsed.value.kind,
    scopes: parsed.value.scopes,
    name: parsed.value.name,
    createdAt: runtime.now(),
    lastUsedAt: null,
    revokedAt: null,
    ownerLabel: parsed.value.owner_label,
  });

  return c.json({ ...toPublicKey(row), raw }, 200);
}

async function listApiKeys(c: Context, runtime: AuthRuntime) {
  const items = (await runtime.keyStore.list()).map(toPublicKey);
  return c.json({ items }, 200);
}

async function revokeApiKey(c: Context, runtime: AuthRuntime) {
  const id = c.req.param("id") ?? "";
  if (!id || !UUID_RE.test(id)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const result = await runtime.keyStore.revoke(id, runtime.now());
  if (result.status === "not_found") {
    return c.json({ error: "not_found" }, 404);
  }
  if (result.status === "already_revoked") {
    return c.json({ error: "conflict" }, 409);
  }
  return c.json(toPublicKey(result.row), 200);
}
