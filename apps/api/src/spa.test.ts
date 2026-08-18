import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { createFullApp, createPublicApp } from "./app.js";
import { loadCommittedOpenApi } from "./openapi.js";
import { createRateLimiter } from "./rate-limit.js";
import { isPublicSitePath, PLACEHOLDER_HTML, safeFileUnder } from "./spa.js";

const spec = loadCommittedOpenApi();

function tmpSpa() {
  const root = mkdtempSync(join(tmpdir(), "sc-spa-"));
  writeFileSync(join(root, "index.html"), "<!doctype html><title>Space Centre SPA</title>");
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(join(root, "assets", "index-abc.js"), "window.__sc=1");
  return root;
}

function tmpVisual() {
  const root = mkdtempSync(join(tmpdir(), "sc-vis-"));
  mkdirSync(join(root, "_generic"), { recursive: true });
  writeFileSync(join(root, "_generic", "glyph.svg"), "<svg xmlns='http://www.w3.org/2000/svg'/>");
  return root;
}

describe("public site paths", () => {
  it("treats the SPA and assets as site, not /v1", () => {
    assert.equal(isPublicSitePath("/"), true);
    assert.equal(isPublicSitePath("/about"), true);
    assert.equal(isPublicSitePath("/assets/index-abc.js"), true);
    assert.equal(isPublicSitePath("/assets/visual/_generic/glyph.svg"), true);
    assert.equal(isPublicSitePath("/v1/health"), false);
    assert.equal(isPublicSitePath("/openapi.json"), false);
  });

  it("rejects path traversal when resolving files", () => {
    const root = tmpVisual();
    assert.equal(safeFileUnder(root, "_generic/glyph.svg")?.endsWith("glyph.svg"), true);
    assert.equal(safeFileUnder(root, "../_generic/glyph.svg"), null);
    assert.equal(safeFileUnder(root, "..\\_generic\\glyph.svg"), null);
    assert.equal(safeFileUnder(root, "_generic/nope.svg"), null);
    assert.equal(safeFileUnder(root, "%ZZ"), null);
    assert.equal(safeFileUnder(root, "%E0%A4"), null);
  });
});

describe("SPA + visual assets", () => {
  it("GET / and /about are the placeholder when no web dist is mounted", async () => {
    const app = createFullApp(spec, { webRoot: null, visualAssetsRoot: null });
    for (const path of ["/", "/about"]) {
      const res = await app.request(path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      assert.equal(await res.text(), PLACEHOLDER_HTML);
    }
  });

  it("GET / and /about serve the Vite index when WEB_DIST is present", async () => {
    const webRoot = tmpSpa();
    const app = createPublicApp(spec, { webRoot, visualAssetsRoot: null });
    for (const path of ["/", "/about"]) {
      const res = await app.request(path);
      assert.equal(res.status, 200, path);
      assert.match(res.headers.get("content-type") ?? "", /text\/html/);
      assert.equal(res.headers.get("cache-control"), "no-cache");
      assert.match(await res.text(), /Space Centre SPA/);
    }
  });

  it("serves hashed Vite assets and visual-spec bytes", async () => {
    const webRoot = tmpSpa();
    const visualAssetsRoot = tmpVisual();
    const app = createFullApp(spec, { webRoot, visualAssetsRoot });

    const js = await app.request("/assets/index-abc.js");
    assert.equal(js.status, 200);
    assert.match(js.headers.get("content-type") ?? "", /javascript/);
    assert.match(js.headers.get("cache-control") ?? "", /immutable/);
    assert.equal(await js.text(), "window.__sc=1");

    const svg = await app.request("/assets/visual/_generic/glyph.svg");
    assert.equal(svg.status, 200);
    assert.match(svg.headers.get("content-type") ?? "", /image\/svg\+xml/);
    assert.match(await svg.text(), /<svg/);

    const missing = await app.request("/assets/visual/missing.svg");
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: "not_found" });

    const escape = await app.request("/assets/visual/../index.html");
    assert.equal(escape.status, 404);
  });

  it("returns 404 for malformed percent-encoding instead of 500", async () => {
    const webRoot = tmpSpa();
    const visualAssetsRoot = tmpVisual();
    const app = createFullApp(spec, { webRoot, visualAssetsRoot });
    for (const path of [
      "/assets/%ZZ",
      "/assets/visual/%ZZ",
      "/assets/%E0%A4",
      "/assets/visual/%E0%A4",
    ]) {
      const res = await app.request(path);
      assert.equal(res.status, 404, path);
      assert.deepEqual(await res.json(), { error: "not_found" });
    }
  });

  it("does not spend the anonymous API bucket on site GETs", async () => {
    const webRoot = tmpSpa();
    const visualAssetsRoot = tmpVisual();
    const limiter = createRateLimiter({ windowMs: 60_000 });
    const app = createFullApp(spec, { webRoot, visualAssetsRoot, limiter });

    for (let i = 0; i < 60; i += 1) {
      const res = await app.request("/assets/visual/_generic/glyph.svg");
      assert.equal(res.status, 200, `asset ${i}`);
    }
    const spa = await app.request("/");
    assert.equal(spa.status, 200);

    const health = await app.request("/v1/health");
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-ratelimit-remaining"), "59");
  });
});
