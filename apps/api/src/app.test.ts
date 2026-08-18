import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createFullApp, createPublicApp } from "./app.js";
import { loadCommittedOpenApi } from "./openapi.js";

type Json = Record<string, unknown>;

type OpenApiDoc = {
  openapi?: unknown;
  info?: { title?: unknown };
  paths?: Record<string, unknown>;
  components?: { schemas?: Record<string, { $ref?: unknown }> };
};

async function jsonRequest(
  app: ReturnType<typeof createFullApp>,
  method: string,
  path: string,
): Promise<{ status: number; body: Json }> {
  const res = await app.request(path, { method });
  const body = (await res.json()) as Json;
  return { status: res.status, body };
}

const WRITERS = [
  ["POST", "/v1/internal/launches"],
  ["POST", "/v1/internal/launches:batch"],
] as const;

describe("two Hono trees", () => {
  const spec = loadCommittedOpenApi();
  const publicApp = createPublicApp(spec);
  const fullApp = createFullApp(spec);

  it("GET /v1/health is ok on both trees without Postgres", async () => {
    assert.equal(process.env.DATABASE_URL, undefined);
    for (const app of [publicApp, fullApp]) {
      const { status, body } = await jsonRequest(app, "GET", "/v1/health");
      assert.equal(status, 200);
      assert.deepEqual(body, { status: "ok" });
    }
  });

  it("public tree 404s writer paths (not 401)", async () => {
    for (const [method, path] of WRITERS) {
      const { status, body } = await jsonRequest(publicApp, method, path);
      assert.equal(status, 404, `${method} ${path}`);
      assert.deepEqual(body, { error: "not_found" });
    }
  });

  it("full tree stubs the same writer paths with 501", async () => {
    for (const [method, path] of WRITERS) {
      const { status, body } = await jsonRequest(fullApp, method, path);
      assert.equal(status, 501, `${method} ${path}`);
      assert.deepEqual(body, { error: "not_implemented" });
    }
  });

  it("GET /v1/ready is 503 without Postgres and does not affect health", async () => {
    assert.equal(process.env.DATABASE_URL, undefined);
    for (const app of [publicApp, fullApp]) {
      const ready = await jsonRequest(app, "GET", "/v1/ready");
      assert.equal(ready.status, 503);
      assert.deepEqual(ready.body, { status: "not_ready" });

      const health = await jsonRequest(app, "GET", "/v1/health");
      assert.equal(health.status, 200);
      assert.deepEqual(health.body, { status: "ok" });
    }
  });

  it("GET /v1/ready is 200 when SELECT 1 succeeds", async () => {
    const app = createFullApp(spec, { readyCheck: async () => true });
    const { status, body } = await jsonRequest(app, "GET", "/v1/ready");
    assert.equal(status, 200);
    assert.deepEqual(body, { status: "ok" });
  });

  it("GET /openapi.json is the committed YAML, not a Hono emit", async () => {
    const committed = spec as OpenApiDoc;
    const { status, body } = await jsonRequest(fullApp, "GET", "/openapi.json");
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
