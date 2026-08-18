import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { createMemoryAgentRunStore } from "./agent-runs.js";
import { createFullApp, createPublicApp } from "./app.js";
import { createMemoryKeyStore } from "./key-store.js";
import { generateRawApiKey, hashApiKey, keyDisplayPrefix } from "./keys.js";
import { SCALAR_EMBED_VERSION } from "./docs.js";
import { loadCommittedOpenApi } from "./openapi.js";

type Json = Record<string, unknown>;

const PEPPER = "test-pepper";
const spec = loadCommittedOpenApi();

async function requestJson(
  app: ReturnType<typeof createFullApp>,
  method: string,
  path: string,
  init: { headers?: Record<string, string> } = {},
): Promise<{ status: number; body: Json; headers: Headers }> {
  const res = await app.request(path, { method, headers: init.headers });
  return { status: res.status, body: (await res.json()) as Json, headers: res.headers };
}

async function seedKey(
  store: ReturnType<typeof createMemoryKeyStore>,
  scopes: Array<"launches:read" | "launches:write" | "admin">,
) {
  const raw = generateRawApiKey("test");
  await store.insert({
    id: randomUUID(),
    prefix: keyDisplayPrefix(raw),
    keyHash: hashApiKey(PEPPER, raw),
    kind: "test",
    scopes,
    name: scopes.join(","),
    createdAt: new Date("2026-08-18T00:00:00.000Z"),
    lastUsedAt: null,
    revokedAt: null,
    ownerLabel: null,
  });
  return raw;
}

describe("docs site", () => {
  it("GET /docs is a pinned Scalar embed on a #app mount", async () => {
    for (const app of [createPublicApp(spec), createFullApp(spec)]) {
      const res = await app.request("/docs");
      assert.equal(res.status, 200);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      const html = await res.text();
      assert.match(html, /id="app"/);
      assert.match(html, /Scalar\.createApiReference\("#app"/);
      assert.match(html, new RegExp(`@scalar/api-reference@${SCALAR_EMBED_VERSION}`));
      assert.match(html, /openapi\.bundle\.json/);
      assert.doesNotMatch(html, /cdn\.jsdelivr\.net\/npm\/@scalar\/api-reference"/);
    }
  });

  it("GET /docs/ also serves the docs page", async () => {
    const res = await createPublicApp(spec).request("/docs/");
    assert.equal(res.status, 200);
    assert.match(await res.text(), /createApiReference/);
  });

  it("GET /openapi.bundle.json inlines filesystem $refs; /openapi.json does not", async () => {
    const app = createPublicApp(spec);
    const raw = await requestJson(app, "GET", "/openapi.json");
    const bundle = await requestJson(app, "GET", "/openapi.bundle.json");
    assert.equal(raw.status, 200);
    assert.equal(bundle.status, 200);

    const rawLaunch = (raw.body.components as { schemas?: Record<string, Json> })?.schemas?.Launch;
    const bundledLaunch = (bundle.body.components as { schemas?: Record<string, Json> })?.schemas?.Launch;
    assert.equal(rawLaunch?.$ref, "../schema/launch.json");
    assert.equal(bundledLaunch?.$ref, undefined);
    assert.equal(bundledLaunch?.title, "Launch");
    const idSchema = (bundledLaunch?.properties as Record<string, Json> | undefined)?.id;
    assert.equal(idSchema?.type, "string");
    assert.equal(idSchema?.format, "uuid");

    const serialized = JSON.stringify(bundle.body);
    assert.doesNotMatch(serialized, /\.\.\/schema\//);
    assert.doesNotMatch(serialized, /common\.json#/);
  });
});

describe("visual assets", () => {
  it("serves _generic lod SVG when visual-spec assets are not shipped yet", async () => {
    const app = createPublicApp(spec, { visualAssetsDir: null });
    for (const lod of ["glyph", "silhouette", "detailed"]) {
      const res = await app.request(`/assets/visual/_generic/${lod}.svg`);
      assert.equal(res.status, 200, lod);
      assert.match(res.headers.get("content-type") ?? "", /image\/svg\+xml/);
      assert.match(await res.text(), /<svg/i);
    }
  });

  it("prefers bytes from packages/visual-spec/assets over the stub", async () => {
    const root = mkdtempSync(join(tmpdir(), "sc-visual-"));
    mkdirSync(join(root, "_generic"));
    writeFileSync(join(root, "_generic", "glyph.svg"), "<svg id=\"from-disk\"></svg>");
    const app = createPublicApp(spec, { visualAssetsDir: root });
    const res = await app.request("/assets/visual/_generic/glyph.svg");
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "<svg id=\"from-disk\"></svg>");
  });

  it("404s unknown families, traversal, and extra path segments", async () => {
    const app = createPublicApp(spec, { visualAssetsDir: null });
    const missing = await requestJson(app, "GET", "/assets/visual/falcon-9/glyph.svg");
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.body, { error: "not_found" });

    const extra = await requestJson(app, "GET", "/assets/visual/_generic/nested/glyph.svg");
    assert.equal(extra.status, 404);

    // Encoded `..` / `%2f` must still 404 from the handler, not only URL normalization.
    for (const path of [
      "/assets/visual/../glyph.svg",
      "/assets/visual/%2e%2e/package.json",
      "/assets/visual/_generic/..%2fpackage.json",
    ]) {
      const blocked = await requestJson(app, "GET", path);
      assert.equal(blocked.status, 404, path);
      assert.deepEqual(blocked.body, { error: "not_found" });
    }
  });
});

describe("GET /v1/admin/agent/runs", () => {
  it("is admin-only; public tree 404s (not 401)", async () => {
    const keys = createMemoryKeyStore();
    const runs = createMemoryAgentRunStore();
    const writer = await seedKey(keys, ["launches:write"]);
    const admin = await seedKey(keys, ["admin"]);
    const full = createFullApp(spec, { pepper: PEPPER, keyStore: keys, agentRunStore: runs });
    const pub = createPublicApp(spec, { pepper: PEPPER, keyStore: keys, agentRunStore: runs });

    const hidden = await requestJson(pub, "GET", "/v1/admin/agent/runs", {
      headers: { authorization: `Bearer ${admin}` },
    });
    assert.equal(hidden.status, 404);
    assert.deepEqual(hidden.body, { error: "not_found" });

    const anon = await requestJson(full, "GET", "/v1/admin/agent/runs");
    assert.equal(anon.status, 401);

    const forbidden = await requestJson(full, "GET", "/v1/admin/agent/runs", {
      headers: { authorization: `Bearer ${writer}` },
    });
    assert.equal(forbidden.status, 403);
    assert.deepEqual(forbidden.body, { error: "forbidden" });
  });

  it("lists newest first and honors status + limit", async () => {
    const keys = createMemoryKeyStore();
    const admin = await seedKey(keys, ["admin"]);
    const older = {
      id: "11111111-1111-4111-8111-111111111111",
      status: "succeeded" as const,
      startedAt: new Date("2026-08-17T00:00:00.000Z"),
      finishedAt: new Date("2026-08-17T01:00:00.000Z"),
      cursor: "old",
      previousCursor: null,
      counts: { launches_touched: 1 },
      error: null,
    };
    const newer = {
      id: "22222222-2222-4222-8222-222222222222",
      status: "failed" as const,
      startedAt: new Date("2026-08-18T00:00:00.000Z"),
      finishedAt: new Date("2026-08-18T01:00:00.000Z"),
      cursor: null,
      previousCursor: "old",
      counts: { errors: 1 },
      error: "boom",
    };
    const running = {
      id: "33333333-3333-4333-8333-333333333333",
      status: "running" as const,
      startedAt: new Date("2026-08-18T02:00:00.000Z"),
      finishedAt: null,
      cursor: null,
      previousCursor: "old",
      counts: null,
      error: null,
    };
    const app = createFullApp(spec, {
      pepper: PEPPER,
      keyStore: keys,
      agentRunStore: createMemoryAgentRunStore([older, newer, running]),
    });
    const auth = { headers: { authorization: `Bearer ${admin}` } };

    const all = await requestJson(app, "GET", "/v1/admin/agent/runs", auth);
    assert.equal(all.status, 200);
    const items = all.body.items as Json[];
    assert.equal(items.length, 3);
    assert.equal(items[0]?.id, running.id);
    assert.equal(items[1]?.id, newer.id);
    assert.equal(items[2]?.started_at, older.startedAt.toISOString());
    assert.equal(items[2]?.previous_cursor, null);

    const filtered = await requestJson(app, "GET", "/v1/admin/agent/runs?status=succeeded&limit=1", auth);
    assert.equal(filtered.status, 200);
    const succeeded = filtered.body.items as Json[];
    assert.equal(succeeded.length, 1);
    assert.equal(succeeded[0]?.id, older.id);
    assert.equal(succeeded[0]?.cursor, "old");

    const badStatus = await requestJson(app, "GET", "/v1/admin/agent/runs?status=done", auth);
    assert.equal(badStatus.status, 400);
    const badLimit = await requestJson(app, "GET", "/v1/admin/agent/runs?limit=0", auth);
    assert.equal(badLimit.status, 400);
  });

  it("internal agent run routes stay 501 until PR-B07", async () => {
    const keys = createMemoryKeyStore();
    const writer = await seedKey(keys, ["launches:write"]);
    const app = createFullApp(spec, { pepper: PEPPER, keyStore: keys });
    const listed = await requestJson(app, "GET", "/v1/internal/agent/runs", {
      headers: { authorization: `Bearer ${writer}` },
    });
    assert.equal(listed.status, 501);
    assert.deepEqual(listed.body, { error: "not_implemented" });
  });
});
