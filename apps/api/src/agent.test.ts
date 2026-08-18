import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";
import { createMemoryAgentStore } from "./agent-store.js";
import { createFullApp, createPublicApp } from "./app.js";
import { createMemoryCatalogStore } from "./catalog-store.js";
import { createMemoryIdempotencyStore } from "./idempotency.js";
import { createMemoryKeyStore } from "./key-store.js";
import { generateRawApiKey, hashApiKey, keyDisplayPrefix } from "./keys.js";
import { loadCommittedOpenApi } from "./openapi.js";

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
  const idempotency = createMemoryIdempotencyStore();
  const agent = createMemoryAgentStore();
  let tick = 0;
  const now = () => new Date(NOW.getTime() + tick++ * 1000);
  const app = createFullApp(spec, {
    pepper: PEPPER,
    keyStore: keys,
    catalogStore: catalog,
    idempotencyStore: idempotency,
    agentStore: agent,
    now,
  });
  const pub = createPublicApp(spec, {
    pepper: PEPPER,
    keyStore: keys,
    catalogStore: catalog,
    agentStore: agent,
    now,
  });
  return { catalog, keys, idempotency, agent, app, pub };
}

function auth(raw: string, extra: Record<string, string> = {}) {
  return { authorization: `Bearer ${raw}`, ...extra };
}

describe("POST /v1/internal/agent/runs", () => {
  it("starts a run with previousCursor from the last succeeded cursor", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);

    const first = await requestJson(app, "POST", "/v1/internal/agent/runs", {
      headers: auth(writer),
    });
    assert.equal(first.status, 200);
    assert.equal(typeof first.body.id, "string");
    assert.match(first.body.id as string, /^[0-9a-f-]{36}$/i);
    assert.equal(first.body.previousCursor, null);

    const patched = await requestJson(app, "PATCH", `/v1/internal/agent/runs/${first.body.id}`, {
      headers: auth(writer),
      body: {
        status: "succeeded",
        cursor: "ll2:2026-08-17T00:00:00.000Z",
        counts: { launches_touched: 3, invocations: 2, errors: 0 },
      },
    });
    assert.equal(patched.status, 200);
    assert.equal(patched.body.status, "succeeded");
    assert.equal(patched.body.cursor, "ll2:2026-08-17T00:00:00.000Z");
    assert.equal(patched.body.previous_cursor, null);
    assert.equal(typeof patched.body.finished_at, "string");
    assert.deepEqual(patched.body.counts, { launches_touched: 3, invocations: 2, errors: 0 });

    const second = await requestJson(app, "POST", "/v1/internal/agent/runs", {
      headers: auth(writer),
      body: {},
    });
    assert.equal(second.status, 200);
    assert.notEqual(second.body.id, first.body.id);
    assert.equal(second.body.previousCursor, "ll2:2026-08-17T00:00:00.000Z");
  });

  it("ignores a failed run when choosing previousCursor", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);

    const ok = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    await requestJson(app, "PATCH", `/v1/internal/agent/runs/${ok.body.id}`, {
      headers: auth(writer),
      body: { status: "succeeded", cursor: "keep-me" },
    });
    const failed = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    await requestJson(app, "PATCH", `/v1/internal/agent/runs/${failed.body.id}`, {
      headers: auth(writer),
      body: { status: "failed", error: "ll2 429", cursor: "do-not-use" },
    });

    const next = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    assert.equal(next.status, 200);
    assert.equal(next.body.previousCursor, "keep-me");
  });

  it("does not let a later succeeded run with a null cursor rewind the chain", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);

    const ok = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    await requestJson(app, "PATCH", `/v1/internal/agent/runs/${ok.body.id}`, {
      headers: auth(writer),
      body: { status: "succeeded", cursor: "keep-me" },
    });
    const empty = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    const persisted = await requestJson(app, "PATCH", `/v1/internal/agent/runs/${empty.body.id}`, {
      headers: auth(writer),
      body: { status: "succeeded" },
    });
    assert.equal(persisted.status, 200);
    assert.equal(persisted.body.cursor, null);

    const listed = await requestJson(app, "GET", "/v1/internal/agent/runs?status=succeeded&limit=1", {
      headers: auth(writer),
    });
    assert.equal((listed.body.items as Json[])[0]?.cursor, "keep-me");

    const next = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    assert.equal(next.status, 200);
    assert.equal(next.body.previousCursor, "keep-me");
  });

  it("rejects a non-empty start body", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const res = await requestJson(app, "POST", "/v1/internal/agent/runs", {
      headers: auth(writer),
      body: { cursor: "nope" },
    });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: "bad_request" });
  });
});

describe("GET /v1/internal/agent/runs", () => {
  it("lists newest first; status=succeeded&limit=1 is the cursor read", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);

    const a = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    await requestJson(app, "PATCH", `/v1/internal/agent/runs/${a.body.id}`, {
      headers: auth(writer),
      body: { status: "succeeded", cursor: "first" },
    });
    const b = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    await requestJson(app, "PATCH", `/v1/internal/agent/runs/${b.body.id}`, {
      headers: auth(writer),
      body: { status: "succeeded", cursor: "second" },
    });
    await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });

    const all = await requestJson(app, "GET", "/v1/internal/agent/runs", { headers: auth(writer) });
    assert.equal(all.status, 200);
    const items = all.body.items as Json[];
    assert.equal(items.length, 3);
    assert.equal(items[0]?.status, "running");
    assert.equal(items[1]?.cursor, "second");

    const cursorRead = await requestJson(app, "GET", "/v1/internal/agent/runs?status=succeeded&limit=1", {
      headers: auth(writer),
    });
    assert.equal(cursorRead.status, 200);
    const succeeded = cursorRead.body.items as Json[];
    assert.equal(succeeded.length, 1);
    assert.equal(succeeded[0]?.cursor, "second");
    assert.equal(succeeded[0]?.id, b.body.id);
  });

  it("uses startedAt order so start and GET agree when finish times overlap", async () => {
    const store = createMemoryAgentStore();
    const t1 = new Date("2026-08-18T00:00:01.000Z");
    const t2 = new Date("2026-08-18T00:00:02.000Z");
    const t3 = new Date("2026-08-18T00:00:03.000Z");
    const t5 = new Date("2026-08-18T00:00:05.000Z");
    const t6 = new Date("2026-08-18T00:00:06.000Z");

    const a = await store.startRun(t1);
    const b = await store.startRun(t2);
    await store.patchRun(b.id, { status: "succeeded", cursor: "CB" }, t3);
    await store.patchRun(a.id, { status: "succeeded", cursor: "CA" }, t5);

    const listed = await store.listRuns({ status: "succeeded", limit: 1 });
    assert.equal(listed[0]?.cursor, "CB");
    const next = await store.startRun(t6);
    assert.equal(next.previousCursor, "CB");
  });

  it("rejects unknown status and out-of-range limit", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const status = await requestJson(app, "GET", "/v1/internal/agent/runs?status=done", {
      headers: auth(writer),
    });
    assert.equal(status.status, 400);
    const limit = await requestJson(app, "GET", "/v1/internal/agent/runs?limit=101", {
      headers: auth(writer),
    });
    assert.equal(limit.status, 400);
  });
});

describe("PATCH /v1/internal/agent/runs/{id}", () => {
  it("404s unknown ids and 400s extra fields", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const missing = await requestJson(app, "PATCH", `/v1/internal/agent/runs/${randomUUID()}`, {
      headers: auth(writer),
      body: { status: "failed" },
    });
    assert.equal(missing.status, 404);
    const badId = await requestJson(app, "PATCH", "/v1/internal/agent/runs/not-a-uuid", {
      headers: auth(writer),
      body: { status: "failed" },
    });
    assert.equal(badId.status, 404);

    const started = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });
    const extra = await requestJson(app, "PATCH", `/v1/internal/agent/runs/${started.body.id}`, {
      headers: auth(writer),
      body: { status: "succeeded", previous_cursor: "nope" },
    });
    assert.equal(extra.status, 400);
  });
});

describe("POST /v1/internal/agent/invocations", () => {
  it("records one prompt_invocations row against a run", async () => {
    const { catalog, keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const launch = catalog.seedLaunch({
      publicId: "1957-001",
      net: new Date("1957-10-04T19:28:34.000Z"),
      name: "Sputnik 1",
    });
    const run = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });

    const created = await requestJson(app, "POST", "/v1/internal/agent/invocations", {
      headers: auth(writer),
      body: {
        run_id: run.body.id,
        launch_id: launch.id,
        tag: "summarize_launch@v3",
        prompt_hash: "abc",
        model: "grok-4.6",
        tokens_in: 1200,
        tokens_out: 80,
        ok: true,
      },
    });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    assert.equal(typeof created.body.id, "string");
    assert.equal(created.body.run_id, run.body.id);
    assert.equal(created.body.launch_id, launch.id);
    assert.equal(created.body.tag, "summarize_launch@v3");
    assert.equal(created.body.model, "grok-4.6");
    assert.equal(created.body.tokens_in, 1200);
    assert.equal(created.body.ok, true);
    assert.equal(typeof created.body.created_at, "string");
    assert.equal(created.body.error, null);
  });

  it("404s unknown run_id or launch_id; 400s missing required fields", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const run = await requestJson(app, "POST", "/v1/internal/agent/runs", { headers: auth(writer) });

    const noRun = await requestJson(app, "POST", "/v1/internal/agent/invocations", {
      headers: auth(writer),
      body: {
        run_id: randomUUID(),
        tag: "summarize_launch@v3",
        prompt_hash: "abc",
        model: "grok-4.6",
        tokens_in: 1,
        tokens_out: 1,
        ok: true,
      },
    });
    assert.equal(noRun.status, 404);

    const noLaunch = await requestJson(app, "POST", "/v1/internal/agent/invocations", {
      headers: auth(writer),
      body: {
        run_id: run.body.id,
        launch_id: randomUUID(),
        tag: "summarize_launch@v3",
        prompt_hash: "abc",
        model: "grok-4.6",
        tokens_in: 1,
        tokens_out: 1,
        ok: true,
      },
    });
    assert.equal(noLaunch.status, 404);

    const bad = await requestJson(app, "POST", "/v1/internal/agent/invocations", {
      headers: auth(writer),
      body: { run_id: run.body.id, tag: "x" },
    });
    assert.equal(bad.status, 400);
  });
});

const AGENT_WRITERS = [
  ["POST", "/v1/internal/agent/runs"],
  ["GET", "/v1/internal/agent/runs"],
  ["PATCH", "/v1/internal/agent/runs/00000000-0000-4000-8000-000000000001"],
  ["POST", "/v1/internal/agent/invocations"],
] as const;

describe("agent route auth and idempotency", () => {
  it("write key is required; admin is not a write superset; public tree 404s", async () => {
    const { keys, app, pub } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const admin = await seedKey(keys, ["admin"]);
    const reader = await seedKey(keys, ["launches:read"]);

    for (const [method, path] of AGENT_WRITERS) {
      const anonFull = await requestJson(app, method, path);
      assert.equal(anonFull.status, 401, `full anon ${method} ${path}`);

      const asAdmin = await requestJson(app, method, path, { headers: auth(admin) });
      assert.equal(asAdmin.status, 403, `admin ${method} ${path}`);

      const asReader = await requestJson(app, method, path, { headers: auth(reader) });
      assert.equal(asReader.status, 403, `reader ${method} ${path}`);

      const hidden = await requestJson(pub, method, path, { headers: auth(writer) });
      assert.equal(hidden.status, 404, `public writer ${method} ${path}`);
      assert.deepEqual(hidden.body, { error: "not_found" });

      const anonPub = await requestJson(pub, method, path);
      assert.equal(anonPub.status, 404, `public anon ${method} ${path}`);
      assert.deepEqual(anonPub.body, { error: "not_found" });
    }
  });

  it("replays Idempotency-Key on start", async () => {
    const { keys, app } = harness();
    const writer = await seedKey(keys, ["launches:write"]);
    const first = await requestJson(app, "POST", "/v1/internal/agent/runs", {
      headers: auth(writer, { "idempotency-key": "agent-start-1" }),
    });
    const replay = await requestJson(app, "POST", "/v1/internal/agent/runs", {
      headers: auth(writer, { "idempotency-key": "agent-start-1" }),
    });
    assert.equal(first.status, 200);
    assert.equal(replay.status, 200);
    assert.equal(replay.body.id, first.body.id);
    const listed = await requestJson(app, "GET", "/v1/internal/agent/runs", { headers: auth(writer) });
    assert.equal((listed.body.items as Json[]).length, 1);
  });
});
