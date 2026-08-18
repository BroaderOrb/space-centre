import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createFullApp, createPublicApp } from "./app.js";
import { createMemoryCatalogStore } from "./catalog-store.js";
import { createMemoryIdempotencyStore } from "./idempotency.js";
import { createMemoryKeyStore } from "./key-store.js";
import { generateRawApiKey, hashApiKey, keyDisplayPrefix } from "./keys.js";
import { decodeCursor, etagFrom } from "./launch-logic.js";
import { loadCommittedOpenApi } from "./openapi.js";
import { createMemoryUsageStore, hashIp } from "./usage.js";

type Json = Record<string, unknown>;

const PEPPER = "test-pepper";
const NOW = new Date("2026-08-18T06:12:00.000Z");
const spec = loadCommittedOpenApi();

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
    createdAt: NOW,
    lastUsedAt: null,
    revokedAt: null,
    ownerLabel: null,
  });
  return raw;
}

function harness() {
  const catalog = createMemoryCatalogStore();
  const keys = createMemoryKeyStore();
  const usage = createMemoryUsageStore();
  const idempotency = createMemoryIdempotencyStore();
  const app = createFullApp(spec, {
    pepper: PEPPER,
    keyStore: keys,
    catalogStore: catalog,
    usageStore: usage,
    idempotencyStore: idempotency,
    now: () => NOW,
  });
  const pub = createPublicApp(spec, {
    pepper: PEPPER,
    keyStore: keys,
    catalogStore: catalog,
    usageStore: usage,
    now: () => NOW,
  });
  return { catalog, keys, usage, idempotency, app, pub };
}

function draft(overrides: Record<string, unknown> = {}) {
  return {
    public_id: "1957-001",
    class: "orbital",
    status: "success",
    net: "1957-10-04T19:28:34.000Z",
    net_precision: "second",
    name: "Sputnik 1",
    vehicle_family_id: "r-7",
    ...overrides,
  };
}

describe("GET /v1/timeline/index", () => {
  it("defaults to orbital and omits featured other classes", async () => {
    const { catalog, app } = harness();
    catalog.seedLaunch({
      publicId: "1957-001",
      net: new Date("1957-10-04T19:28:34.000Z"),
      name: "Sputnik 1",
      familyId: "r-7",
      status: "success",
    });
    catalog.seedLaunch({
      publicId: "sc-20200101-ns",
      net: new Date("2020-01-01T00:00:00.000Z"),
      name: "New Shepard",
      class: "suborbital",
      familyId: "new-shepard",
      featured: true,
    });

    const def = await requestJson(app, "GET", "/v1/timeline/index");
    assert.equal(def.status, 200);
    assert.equal(def.body.count, 1);
    assert.deepEqual(def.body.filter, { class: "orbital", includeFeatured: false });
    const items = def.body.items as Json[];
    assert.equal(items[0]?.publicId, "1957-001");
    assert.equal(items[0]?.familyId, "r-7");
    assert.equal(items[0]?.greyed, false);
    assert.equal(def.headers.get("Cache-Control"), "public, max-age=60");
    assert.equal(def.headers.get("ETag"), etagFrom(new Date("1957-10-04T19:28:34.000Z")));

    const featured = await requestJson(app, "GET", "/v1/timeline/index?includeFeatured=true");
    assert.equal(featured.status, 200);
    assert.equal(featured.body.count, 2);
  });

  it("stays inside the 1.5 MB index budget for 10k compact rows", async () => {
    const items = [];
    for (let i = 0; i < 10_000; i += 1) {
      items.push({
        net: new Date(Date.UTC(1957, 0, 1 + (i % 365), i % 24, i % 60, 0)).toISOString(),
        publicId: `sc-${String(i).padStart(5, "0")}`,
        familyId: "r-7",
        status: "success",
        class: "orbital",
        greyed: false,
        featured: false,
      });
    }
    const body = {
      generatedAt: NOW.toISOString(),
      filter: { class: "orbital", includeFeatured: false },
      count: items.length,
      items,
    };
    const bytes = Buffer.byteLength(JSON.stringify(body), "utf8");
    assert.ok(bytes <= 1.5 * 1024 * 1024, `index JSON ${bytes} exceeds 1.5 MB`);
    assert.ok(bytes >= 400 * 1024, `index JSON ${bytes} unexpectedly tiny`);

    const { catalog, app } = harness();
    for (const item of items) {
      catalog.seedLaunch({
        publicId: item.publicId,
        net: new Date(item.net),
        name: item.publicId,
        familyId: item.familyId,
      });
    }
    const res = await requestJson(app, "GET", "/v1/timeline/index");
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 10_000);
  });

  it("serves the 400-year synthetic fixture as an index", async () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const raw = JSON.parse(
      readFileSync(join(here, "../../../packages/fixtures/synthetic/year-400.json"), "utf8"),
    ) as { items: Array<{ publicId: string; net: string; name: string; status: string }> };
    const { catalog, app } = harness();
    for (const item of raw.items) {
      catalog.seedLaunch({
        publicId: item.publicId,
        net: new Date(item.net),
        name: item.name,
        familyId: "_generic",
        status: item.status as "success",
      });
    }
    const res = await requestJson(app, "GET", "/v1/timeline/index");
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 400);
  });
});

describe("GET /v1/timeline cards", () => {
  it("windows with opaque nextCursor and limit max 200", async () => {
    const { catalog, app } = harness();
    for (let i = 0; i < 5; i += 1) {
      catalog.seedLaunch({
        publicId: `sc-2025-${String(i).padStart(2, "0")}`,
        net: new Date(Date.UTC(2025, 0, 1 + i)),
        name: `Y${i}`,
        familyId: "_generic",
      });
    }
    const first = await requestJson(app, "GET", "/v1/timeline?from=2025-01-01&to=2025-01-10&limit=2");
    assert.equal(first.status, 200);
    const items = first.body.items as Json[];
    assert.equal(items.length, 2);
    assert.equal(typeof first.body.nextCursor, "string");
    assert.ok(decodeCursor(first.body.nextCursor as string));
    assert.equal(items[0]?.hasAnimation, true);

    const second = await requestJson(
      app,
      "GET",
      `/v1/timeline?from=2025-01-01&to=2025-01-10&limit=2&cursor=${first.body.nextCursor as string}`,
    );
    assert.equal(second.status, 200);
    const more = second.body.items as Json[];
    assert.equal(more.length, 2);
    assert.notEqual(more[0]?.publicId, items[0]?.publicId);

    const over = await requestJson(app, "GET", "/v1/timeline?limit=201");
    assert.equal(over.status, 400);
  });

  it("includes quarter-precision rows by bucket-start and omitted to covers future greyed", async () => {
    const { catalog, app } = harness();
    catalog.seedLaunch({
      publicId: "sc-19620701-q3",
      net: new Date("1962-08-15T12:00:00.000Z"),
      netPrecision: "quarter",
      name: "Q3",
      familyId: "_generic",
    });
    catalog.seedLaunch({
      publicId: "sc-20270101-future",
      net: new Date("2027-01-01T00:00:00.000Z"),
      name: "Future",
      familyId: "_generic",
      status: "scheduled",
    });

    const index = await requestJson(app, "GET", "/v1/timeline/index");
    const q3 = (index.body.items as Json[]).find((item) => item.publicId === "sc-19620701-q3");
    assert.equal(q3?.net, "1962-07-01T00:00:00.000Z");

    const july = await requestJson(app, "GET", "/v1/timeline?from=1962-07-01&to=1962-08-01");
    assert.equal((july.body.items as Json[]).some((item) => item.publicId === "sc-19620701-q3"), true);

    const open = await requestJson(app, "GET", "/v1/timeline?from=1957-01-01");
    assert.equal(open.status, 200);
    assert.equal((open.body.items as Json[]).some((item) => item.publicId === "sc-20270101-future"), true);
    assert.equal(open.body.to, "2027-01-01");
  });
});

describe("GET /v1/launches", () => {
  it("filters updatedSince / q / vehicle_family and looks up external ids", async () => {
    const { catalog, app } = harness();
    catalog.seedLaunch({
      publicId: "1957-001",
      net: new Date("1957-10-04T19:28:34.000Z"),
      name: "Sputnik 1",
      familyId: "r-7",
      updatedAt: new Date("2026-01-01T00:00:00.000Z"),
      externalIds: [{ system: "ll2", value: "ll2-sputnik" }],
    });
    catalog.seedLaunch({
      publicId: "sc-20240101-starlink",
      net: new Date("2024-01-01T00:00:00.000Z"),
      name: "Starlink 6-1",
      familyId: "falcon-9",
      updatedAt: new Date("2026-08-01T00:00:00.000Z"),
    });

    const since = await requestJson(app, "GET", "/v1/launches?updatedSince=2026-07-01T00:00:00.000Z");
    assert.equal(since.status, 200);
    assert.equal((since.body.items as Json[]).length, 1);
    assert.equal((since.body.items as Json[])[0]?.publicId, "sc-20240101-starlink");

    const q = await requestJson(app, "GET", "/v1/launches?q=Sputnik");
    assert.equal((q.body.items as Json[])[0]?.publicId, "1957-001");

    const fam = await requestJson(app, "GET", "/v1/launches?vehicle_family=falcon-9");
    assert.equal((fam.body.items as Json[])[0]?.publicId, "sc-20240101-starlink");

    const ext = await requestJson(app, "GET", "/v1/launches?externalSystem=ll2&externalValue=ll2-sputnik");
    assert.equal(ext.status, 200);
    assert.equal(ext.body.publicId, "1957-001");
    assert.equal(Array.isArray(ext.body.externalIds), true);
    assert.equal(typeof ext.body.id, "string");

    const missing = await requestJson(app, "GET", "/v1/launches?externalSystem=ll2&externalValue=nope");
    assert.equal(missing.status, 404);

    const half = await requestJson(app, "GET", "/v1/launches?externalSystem=ll2");
    assert.equal(half.status, 400);
  });
});

describe("GET /v1/launches/{id} merge redirect + summary/visual", () => {
  it("returns 200 + redirectTo for a loser; pendingReview on failure drafts", async () => {
    const { catalog, keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const admin = await seedKey(keys, ["admin"]);

    const a = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer}` },
      body: draft({ public_id: "sc-survivor", name: "Survivor" }),
    });
    const b = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer}` },
      body: draft({ public_id: "sc-loser", name: "Loser", net: "1958-01-01T00:00:00.000Z" }),
    });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal(b.status, 200);

    const merged = await requestJson(app, "POST", "/v1/internal/launches/merge", {
      headers: { authorization: `Bearer ${admin}` },
      body: { survivorId: a.body.id, loserId: b.body.id, note: "dup" },
    });
    assert.equal(merged.status, 200, JSON.stringify(merged.body));
    assert.equal(merged.body.redirectTo, "sc-survivor");
    assert.equal(merged.body.public_id, "sc-survivor");

    const loserGet = await requestJson(app, "GET", "/v1/launches/sc-loser");
    assert.equal(loserGet.status, 200);
    assert.equal(loserGet.body.redirectTo, "sc-survivor");
    assert.equal(loserGet.body.public_id, "sc-survivor");

    const fail = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer}` },
      body: draft({ public_id: "sc-fail", status: "failure", name: "Boom" }),
    });
    const put = await requestJson(app, "PUT", `/v1/internal/launches/${fail.body.id}/summary`, {
      headers: { authorization: `Bearer ${writer}` },
      body: {
        body: "It failed spectacularly.",
        created_by: "agent",
        is_current: true,
        needs_review: false,
      },
    });
    assert.equal(put.status, 200);
    assert.equal(put.body.needs_review, true);
    assert.equal(put.body.is_current, false);

    const summary = await requestJson(app, "GET", "/v1/launches/sc-fail/summary");
    assert.equal(summary.status, 200);
    assert.equal(summary.body.summary, null);
    assert.equal(summary.body.pendingReview, true);

    const approved = await requestJson(
      app,
      "PATCH",
      `/v1/internal/launches/${fail.body.id}/summary/${put.body.id}`,
      {
        headers: { authorization: `Bearer ${admin}` },
        body: { is_current: true, needs_review: false },
      },
    );
    assert.equal(approved.status, 200);
    assert.equal(approved.body.is_current, true);
    assert.equal(approved.body.needs_review, false);

    const visual = await requestJson(app, "GET", "/v1/launches/sc-survivor/visual");
    assert.equal(visual.status, 200);
    assert.equal(visual.body.familyId, "r-7");
    assert.equal((visual.body.family as Json).familyId, "_generic");
  });

  it("clears loser is_current before reparent so one current remains", async () => {
    const { catalog, keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const admin = await seedKey(keys, ["admin"]);
    const a = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer}` },
      body: draft({ public_id: "sc-keep", name: "Keep" }),
    });
    const b = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer}` },
      body: draft({ public_id: "sc-drop", name: "Drop", net: "1958-01-01T00:00:00.000Z" }),
    });
    const sa = await requestJson(app, "PUT", `/v1/internal/launches/${a.body.id}/summary`, {
      headers: { authorization: `Bearer ${writer}` },
      body: { body: "Survivor card.", created_by: "human", is_current: true },
    });
    const sb = await requestJson(app, "PUT", `/v1/internal/launches/${b.body.id}/summary`, {
      headers: { authorization: `Bearer ${writer}` },
      body: { body: "Loser card.", created_by: "human", is_current: true },
    });
    assert.equal(sa.body.is_current, true);
    assert.equal(sb.body.is_current, true);

    const merged = await requestJson(app, "POST", "/v1/internal/launches/merge", {
      headers: { authorization: `Bearer ${admin}` },
      body: { survivorId: a.body.id, loserId: b.body.id },
    });
    assert.equal(merged.status, 200, JSON.stringify(merged.body));

    const summary = await requestJson(app, "GET", "/v1/launches/sc-keep/summary");
    assert.equal(summary.status, 200);
    assert.equal((summary.body.summary as Json | null)?.body, "Survivor card.");
    assert.equal((summary.body.summary as Json | null)?.is_current, true);
    assert.equal((summary.body.summary as Json | null)?.id, sa.body.id);
  });
});

describe("internal write + If-Match + sources", () => {
  it("PATCH requires If-Match and PUT sources merge by URL", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const created = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: { authorization: `Bearer ${writer}` },
      body: draft(),
    });
    assert.equal(created.status, 200);
    const id = created.body.id as string;
    const updatedAt = created.body.updated_at as string;

    const missing = await requestJson(app, "PATCH", `/v1/internal/launches/${id}`, {
      headers: { authorization: `Bearer ${writer}` },
      body: { name: "Nope" },
    });
    assert.equal(missing.status, 400);

    const stale = await requestJson(app, "PATCH", `/v1/internal/launches/${id}`, {
      headers: { authorization: `Bearer ${writer}`, "if-match": "2000-01-01T00:00:00.000Z" },
      body: { name: "Nope" },
    });
    assert.equal(stale.status, 409);
    assert.deepEqual(stale.body, { error: "precondition_failed" });

    const ok = await requestJson(app, "PATCH", `/v1/internal/launches/${id}`, {
      headers: { authorization: `Bearer ${writer}`, "if-match": updatedAt },
      body: { name: "Sputnik I" },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.name, "Sputnik I");

    const visual = await requestJson(app, "PATCH", `/v1/internal/launches/${id}/visual`, {
      headers: { authorization: `Bearer ${writer}`, "if-match": "*" },
      body: { family_id: "r-7", config_id: "r-7-8k71ps", asset_override: "r-7/sputnik" },
    });
    assert.equal(visual.status, 200);
    assert.equal(visual.body.family_id, "r-7");

    const sources = await requestJson(app, "PUT", `/v1/internal/launches/${id}/sources`, {
      headers: { authorization: `Bearer ${writer}` },
      body: {
        items: [
          {
            url: "https://example.test/sputnik",
            title: "Report",
            kind: "official_report",
            weight: 10,
          },
        ],
      },
    });
    assert.equal(sources.status, 200);
    assert.equal((sources.body.items as Json[]).length, 1);

    const again = await requestJson(app, "PUT", `/v1/internal/launches/${id}/sources`, {
      headers: { authorization: `Bearer ${writer}` },
      body: {
        items: [
          {
            url: "https://example.test/sputnik",
            title: "Report v2",
            kind: "official_report",
            weight: 12,
          },
        ],
      },
    });
    assert.equal((again.body.items as Json[]).length, 1);
    assert.equal((again.body.items as Json[])[0]?.title, "Report v2");
  });

  it("If-Match is CAS: one of two concurrent same-token patches 409s", async () => {
    const { catalog } = harness();
    const seeded = catalog.seedLaunch({
      publicId: "sc-cas",
      net: new Date("1957-10-04T19:28:34.000Z"),
      name: "CAS",
      updatedAt: new Date("2026-08-18T00:00:00.000Z"),
    });
    const token = seeded.updatedAt.toISOString();
    const [first, second] = await Promise.all([
      catalog.patchLaunch(seeded.id, { name: "A" }, token, new Date("2026-08-18T00:00:01.000Z")),
      catalog.patchLaunch(seeded.id, { name: "B" }, token, new Date("2026-08-18T00:00:02.000Z")),
    ]);
    const outcomes = [first, second].map((r) => ("ok" in r ? "ok" : r.error));
    assert.equal(outcomes.filter((o) => o === "ok").length, 1);
    assert.equal(outcomes.filter((o) => o === "precondition_failed").length, 1);
    const winner = "ok" in first ? first.launch : "ok" in second ? second.launch : null;
    assert.ok(winner);
    assert.notEqual(winner.updated_at, token);
  });
});

describe("admin :batch and agent_live", () => {
  it("409s agent_live when enabled; write key cannot :batch", async () => {
    const catalog = createMemoryCatalogStore();
    const keys = createMemoryKeyStore();
    const live = createFullApp(spec, {
      pepper: PEPPER,
      keyStore: keys,
      catalogStore: catalog,
      agentWritesEnabled: true,
      now: () => NOW,
    });
    const admin = await seedKey(keys, ["admin"]);
    const writer = await seedKey(keys, ["launches:write"]);

    const blocked = await requestJson(live, "POST", "/v1/internal/launches:batch", {
      headers: { authorization: `Bearer ${admin}` },
      body: { items: [draft()] },
    });
    assert.equal(blocked.status, 409);
    assert.deepEqual(blocked.body, { error: "agent_live" });

    const forbidden = await requestJson(live, "POST", "/v1/internal/launches:batch", {
      headers: { authorization: `Bearer ${writer}` },
      body: { items: [draft()] },
    });
    assert.equal(forbidden.status, 403);
  });

  it("overwrites up to 100 skeletons and returns nextPromoteCursor", async () => {
    const { keys, app } = harness();
    const admin = await seedKey(keys, ["admin"]);
    const res = await requestJson(app, "POST", "/v1/internal/launches:batch", {
      headers: { authorization: `Bearer ${admin}` },
      body: {
        items: [
          draft({ public_id: "sc-a", name: "A" }),
          draft({ public_id: "sc-b", name: "B", net: "1958-01-01T00:00:00.000Z" }),
        ],
        afterPublicId: "sc-0",
      },
    });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    const results = res.body.results as Json[];
    assert.equal(results.length, 2);
    assert.equal(results[0]?.ok, true);
    assert.equal(res.body.nextPromoteCursor, "sc-b");
  });
});

describe("idempotency and usage events", () => {
  it("replays Idempotency-Key and hashes Fly-Client-IP only", async () => {
    const { keys, usage, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const body = draft({ public_id: "sc-idem" });
    const first = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: {
        authorization: `Bearer ${writer}`,
        "idempotency-key": "agent-run-1-sc-idem-skel",
        "fly-client-ip": "203.0.113.9",
        "x-forwarded-for": "1.1.1.1",
      },
      body,
    });
    assert.equal(first.status, 200);
    const id = first.body.id;

    const replay = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: {
        authorization: `Bearer ${writer}`,
        "idempotency-key": "agent-run-1-sc-idem-skel",
      },
      body: draft({ public_id: "sc-idem", name: "Different" }),
    });
    assert.equal(replay.status, 200);
    assert.equal(replay.body.id, id);
    assert.equal(replay.body.name, "Sputnik 1");

    const events = await usage.list();
    const hashed = hashIp(PEPPER, "203.0.113.9");
    assert.ok(events.some((e) => e.ipHash === hashed));
    assert.equal(events.some((e) => e.ipHash === "203.0.113.9"), false);
    assert.equal(events.some((e) => e.ipHash === hashIp(PEPPER, "1.1.1.1")), false);

    const pruned = await requestJson(app, "POST", "/v1/internal/maintenance/prune-usage", {
      headers: { authorization: `Bearer ${writer}` },
    });
    assert.equal(pruned.status, 200);
    assert.equal(typeof pruned.body.usageEventsDeleted, "number");
    assert.equal(typeof pruned.body.idempotencyKeysDeleted, "number");
  });

  it("expired Idempotency-Key is refreshable rather than stuck", async () => {
    const catalog = createMemoryCatalogStore();
    const keys = createMemoryKeyStore();
    const writer = await seedKey(keys, ["launches:write"]);
    const hashed = hashApiKey(PEPPER, writer);
    const row = await keys.findByHash(hashed);
    assert.ok(row);
    const idempotency = createMemoryIdempotencyStore([
      {
        key: "agent-old",
        apiKeyId: row.id,
        method: "POST",
        path: "/v1/internal/launches",
        status: 200,
        responseBody: { public_id: "stale", name: "Stale" },
        createdAt: new Date("2020-01-01T00:00:00.000Z"),
        expiresAt: new Date("2020-01-02T00:00:00.000Z"),
      },
    ]);
    const app = createFullApp(spec, {
      pepper: PEPPER,
      keyStore: keys,
      catalogStore: catalog,
      idempotencyStore: idempotency,
      now: () => NOW,
    });
    const res = await requestJson(app, "POST", "/v1/internal/launches", {
      headers: {
        authorization: `Bearer ${writer}`,
        "idempotency-key": "agent-old",
      },
      body: draft({ public_id: "sc-fresh", name: "Fresh" }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.public_id, "sc-fresh");
    assert.equal(res.body.name, "Fresh");
    const stored = await idempotency.find("agent-old", row.id);
    assert.ok(stored);
    assert.ok(stored.expiresAt > NOW);
    assert.equal((stored.responseBody as Json).public_id, "sc-fresh");
  });
});

describe("GET /v1/vehicles", () => {
  it("lists families and detail with stage templates", async () => {
    const { catalog, app } = harness();
    catalog.seedVehicle({
      familyId: "falcon-9",
      displayName: "Falcon 9",
      configs: [
        {
          slug: "falcon-9-block-5",
          displayName: "Block 5",
          templates: [{ key: "S1", role: "core", recoverable: true }],
        },
      ],
    });
    const list = await requestJson(app, "GET", "/v1/vehicles");
    assert.equal(list.status, 200);
    assert.equal((list.body.items as Json[])[0]?.family_id, "falcon-9");

    const one = await requestJson(app, "GET", "/v1/vehicles/falcon-9");
    assert.equal(one.status, 200);
    const configs = one.body.configs as Json[];
    assert.equal((configs[0]?.stage_templates as Json[])[0]?.key, "S1");
  });
});

describe("public tree still 404s writers", () => {
  it("does not expose :batch on the public app", async () => {
    const { pub, keys } = harness();
    const admin = await seedKey(keys, ["admin"]);
    const res = await requestJson(pub, "POST", "/v1/internal/launches:batch", {
      headers: { authorization: `Bearer ${admin}` },
      body: { items: [draft()] },
    });
    assert.equal(res.status, 404);
  });
});
