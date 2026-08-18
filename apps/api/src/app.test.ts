import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { createFullApp, createPublicApp } from "./app.js";
import { createMemoryKeyStore } from "./key-store.js";
import {
  generateRawApiKey,
  hashApiKey,
  keyDisplayPrefix,
  verifyApiKey,
} from "./keys.js";
import { loadCommittedOpenApi } from "./openapi.js";
import { RATE_LIMIT_HEADERS, createRateLimiter } from "./rate-limit.js";

type Json = Record<string, unknown>;

type OpenApiDoc = {
  openapi?: unknown;
  info?: { title?: unknown };
  paths?: Record<string, unknown>;
  components?: { schemas?: Record<string, { $ref?: unknown }> };
};

async function requestJson(
  app: ReturnType<typeof createFullApp>,
  method: string,
  path: string,
  init: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<{ status: number; body: Json; headers: Headers }> {
  const headers = new Headers(init.headers);
  let body: string | undefined;
  if (init.body !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(init.body);
  }
  const res = await app.request(path, { method, headers, body });
  return { status: res.status, body: (await res.json()) as Json, headers: res.headers };
}

function rateHeaders(headers: Headers) {
  return {
    limit: headers.get(RATE_LIMIT_HEADERS.limit),
    remaining: headers.get(RATE_LIMIT_HEADERS.remaining),
    reset: headers.get(RATE_LIMIT_HEADERS.reset),
  };
}

const WRITERS = [
  ["POST", "/v1/internal/launches"],
  ["POST", "/v1/internal/launches:batch"],
] as const;

const PEPPER = "test-pepper";

async function seedKey(
  store: ReturnType<typeof createMemoryKeyStore>,
  input: { scopes: Array<"launches:read" | "launches:write" | "admin">; kind?: "live" | "test"; name?: string },
) {
  const kind = input.kind ?? "test";
  const raw = generateRawApiKey(kind);
  const row = await store.insert({
    id: randomUUID(),
    prefix: keyDisplayPrefix(raw),
    keyHash: hashApiKey(PEPPER, raw),
    kind,
    scopes: input.scopes,
    name: input.name ?? "seed",
    createdAt: new Date("2026-08-18T00:00:00.000Z"),
    lastUsedAt: null,
    revokedAt: null,
    ownerLabel: null,
  });
  return { raw, row };
}

describe("two Hono trees", () => {
  const spec = loadCommittedOpenApi();
  const publicApp = createPublicApp(spec);
  const fullApp = createFullApp(spec);

  it("GET /v1/health is ok on both trees without Postgres", async () => {
    assert.equal(process.env.DATABASE_URL, undefined);
    for (const app of [publicApp, fullApp]) {
      const { status, body, headers } = await requestJson(app, "GET", "/v1/health");
      assert.equal(status, 200);
      assert.deepEqual(body, { status: "ok" });
      assert.equal(rateHeaders(headers).limit, "60");
      assert.ok(rateHeaders(headers).remaining);
      assert.ok(rateHeaders(headers).reset);
    }
  });

  it("public tree 404s writer paths (not 401)", async () => {
    for (const [method, path] of WRITERS) {
      const { status, body } = await requestJson(publicApp, method, path);
      assert.equal(status, 404, `${method} ${path}`);
      assert.deepEqual(body, { error: "not_found" });
    }
    const withBearer = await requestJson(publicApp, "GET", "/v1/admin/keys", {
      headers: { authorization: "Bearer sc_live_notarealkey00000000" },
    });
    assert.equal(withBearer.status, 404);
    assert.deepEqual(withBearer.body, { error: "not_found" });
  });

  it("full tree 401s writer paths without a key", async () => {
    for (const [method, path] of WRITERS) {
      const { status, body, headers } = await requestJson(fullApp, method, path);
      assert.equal(status, 401, `${method} ${path}`);
      assert.deepEqual(body, { error: "unauthorized" });
      assert.ok(rateHeaders(headers).limit);
    }
  });

  it("GET /v1/ready is 503 without Postgres and does not affect health", async () => {
    assert.equal(process.env.DATABASE_URL, undefined);
    for (const app of [publicApp, fullApp]) {
      const ready = await requestJson(app, "GET", "/v1/ready");
      assert.equal(ready.status, 503);
      assert.deepEqual(ready.body, { status: "not_ready" });

      const health = await requestJson(app, "GET", "/v1/health");
      assert.equal(health.status, 200);
      assert.deepEqual(health.body, { status: "ok" });
    }
  });

  it("GET /v1/ready is 200 when SELECT 1 succeeds", async () => {
    const app = createFullApp(spec, { readyCheck: async () => true });
    const { status, body } = await requestJson(app, "GET", "/v1/ready");
    assert.equal(status, 200);
    assert.deepEqual(body, { status: "ok" });
  });

  it("GET /openapi.json is the committed YAML, not a Hono emit", async () => {
    const committed = spec as OpenApiDoc;
    const { status, body } = await requestJson(fullApp, "GET", "/openapi.json");
    const served = body as OpenApiDoc;

    assert.equal(status, 200);
    assert.equal(served.openapi, "3.1.0");
    assert.equal(served.info?.title, "Space Centre API");

    const committedPaths = Object.keys(committed.paths ?? {}).sort();
    const servedPaths = Object.keys(served.paths ?? {}).sort();
    assert.deepEqual(servedPaths, committedPaths);
    assert.ok(servedPaths.includes("/v1/internal/launches:batch"));
    assert.ok(servedPaths.includes("/v1/health"));

    // File $refs survive conversion. A Hono-generated spec would not point at schema/*.json.
    assert.equal(served.components?.schemas?.Launch?.$ref, "../schema/launch.json");
    assert.deepEqual(served, committed);

    // Writes are the unpublished :8081 tree, not Flycast :80 (public).
    const servedDoc = JSON.stringify(served);
    assert.ok(servedDoc.includes("space-centre-api.internal:8081"));
    assert.ok(!servedDoc.includes("Prod Flycast full app"));
  });
});

describe("API keys: create, list, revoke", () => {
  const spec = loadCommittedOpenApi();

  it("create returns the raw secret once; list/revoke show the 12-char prefix only", async () => {
    const store = createMemoryKeyStore();
    const admin = await seedKey(store, { scopes: ["admin"], name: "bootstrap" });
    const app = createFullApp(spec, { pepper: PEPPER, keyStore: store });

    const created = await requestJson(app, "POST", "/v1/admin/keys", {
      headers: { authorization: `Bearer ${admin.raw}` },
      body: { name: "agent", scopes: ["launches:write"], kind: "live", owner_label: "ops" },
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const raw = created.body.raw;
    assert.equal(typeof raw, "string");
    assert.match(raw as string, /^sc_live_[A-Za-z0-9_-]{22}$/);
    assert.equal(created.body.prefix, keyDisplayPrefix(raw as string));
    assert.equal((created.body.prefix as string).length, 12);
    assert.equal(created.body.kind, "live");
    assert.deepEqual(created.body.scopes, ["launches:write"]);
    assert.equal(created.body.key_hash, undefined);
    assert.equal(verifyApiKey(PEPPER, raw as string, hashApiKey(PEPPER, raw as string)), true);

    const listed = await requestJson(app, "GET", "/v1/admin/keys", {
      headers: { authorization: `Bearer ${admin.raw}` },
    });
    assert.equal(listed.status, 200);
    const items = listed.body.items as Json[];
    const minted = items.find((item) => item.id === created.body.id);
    assert.ok(minted);
    assert.equal(minted?.prefix, created.body.prefix);
    assert.equal(minted?.raw, undefined);
    assert.equal(minted?.key_hash, undefined);

    const revoked = await requestJson(
      app,
      "POST",
      `/v1/admin/keys/${created.body.id}/revoke`,
      { headers: { authorization: `Bearer ${admin.raw}` } },
    );
    assert.equal(revoked.status, 200);
    assert.equal(typeof revoked.body.revoked_at, "string");
    assert.equal(revoked.body.raw, undefined);
    assert.equal(revoked.body.prefix, created.body.prefix);

    const again = await requestJson(
      app,
      "POST",
      `/v1/admin/keys/${created.body.id}/revoke`,
      { headers: { authorization: `Bearer ${admin.raw}` } },
    );
    assert.equal(again.status, 409);
    assert.deepEqual(again.body, { error: "conflict" });
  });

  it("write key cannot mint admin keys; public tree still 404s /v1/admin", async () => {
    const store = createMemoryKeyStore();
    const writer = await seedKey(store, { scopes: ["launches:write"] });
    const full = createFullApp(spec, { pepper: PEPPER, keyStore: store });
    const pub = createPublicApp(spec, { pepper: PEPPER, keyStore: store });

    const mint = await requestJson(full, "POST", "/v1/admin/keys", {
      headers: { authorization: `Bearer ${writer.raw}` },
      body: { name: "nope", scopes: ["admin"] },
    });
    assert.equal(mint.status, 403);
    assert.deepEqual(mint.body, { error: "forbidden" });

    const stub = await requestJson(full, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer.raw}` },
    });
    assert.equal(stub.status, 501);
    assert.deepEqual(stub.body, { error: "not_implemented" });

    const hidden = await requestJson(pub, "GET", "/v1/admin/keys", {
      headers: { authorization: `Bearer ${writer.raw}` },
    });
    assert.equal(hidden.status, 404);
    assert.deepEqual(hidden.body, { error: "not_found" });
  });

  it("revoked and unknown keys are 401", async () => {
    const store = createMemoryKeyStore();
    const admin = await seedKey(store, { scopes: ["admin"] });
    await store.revoke(admin.row.id, new Date());
    const app = createFullApp(spec, { pepper: PEPPER, keyStore: store });

    const revoked = await requestJson(app, "GET", "/v1/admin/keys", {
      headers: { authorization: `Bearer ${admin.raw}` },
    });
    assert.equal(revoked.status, 401);

    const unknown = await requestJson(app, "GET", "/v1/admin/keys", {
      headers: { authorization: `Bearer ${generateRawApiKey("test")}` },
    });
    assert.equal(unknown.status, 401);
  });
});

describe("rate-limit headers", () => {
  const spec = loadCommittedOpenApi();

  it("returns 429 with headers once the in-process window is exhausted", async () => {
    const limiter = createRateLimiter({ windowMs: 60_000 });
    const app = createFullApp(spec, {
      limiter,
      // tiny anonymous ceiling so this test does not issue 60 requests
    });
    // Drive the shared limiter directly to remaining=0, then one HTTP hit.
    for (let i = 0; i < 60; i += 1) {
      limiter.take("ip:unknown", 60);
    }
    const blocked = await requestJson(app, "GET", "/v1/health");
    assert.equal(blocked.status, 429);
    assert.deepEqual(blocked.body, { error: "too_many_requests" });
    assert.equal(rateHeaders(blocked.headers).limit, "60");
    assert.equal(rateHeaders(blocked.headers).remaining, "0");
    assert.ok(Number(rateHeaders(blocked.headers).reset) > 0);
  });
});
