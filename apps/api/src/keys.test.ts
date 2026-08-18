import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { describe, it } from "node:test";
import {
  generateRawApiKey,
  hashApiKey,
  isRawApiKey,
  keyDisplayPrefix,
  kindFromRaw,
  KEY_DISPLAY_PREFIX_LENGTH,
  parseBearer,
  verifyApiKey,
} from "./keys.js";

describe("API key HMAC and prefix", () => {
  it("generates sc_live_ / sc_test_ plus 22 url-safe characters", () => {
    const live = generateRawApiKey("live");
    const test = generateRawApiKey("test");
    assert.match(live, /^sc_live_[A-Za-z0-9_-]{22}$/);
    assert.match(test, /^sc_test_[A-Za-z0-9_-]{22}$/);
    assert.equal(live.length, 30);
    assert.equal(test.length, 30);
    assert.notEqual(live, generateRawApiKey("live"));
    assert.equal(kindFromRaw(live), "live");
    assert.equal(kindFromRaw(test), "test");
    assert.equal(isRawApiKey(live), true);
    assert.equal(isRawApiKey("sc_live_short"), false);
  });

  it("display prefix is the first 12 characters of the full raw key", () => {
    const raw = "sc_live_ab12cd34ef56gh78ij90kl";
    const prefix = keyDisplayPrefix(raw);
    assert.equal(prefix, "sc_live_ab12");
    assert.equal(prefix.length, KEY_DISPLAY_PREFIX_LENGTH);
    assert.equal(prefix, raw.slice(0, 12));
    assert.notEqual(prefix, raw.slice("sc_live_".length, "sc_live_".length + 12));
  });

  it("hashes with HMAC-SHA256(pepper, raw), not unkeyed SHA-256", () => {
    const raw = generateRawApiKey("live");
    const pepper = "test-pepper";
    const digest = hashApiKey(pepper, raw);
    const hmac = createHmac("sha256", pepper).update(raw, "utf8").digest("hex");
    const sha = createHash("sha256").update(raw, "utf8").digest("hex");

    assert.equal(digest, hmac);
    assert.notEqual(digest, sha);
    assert.notEqual(digest, hashApiKey("other-pepper", raw));
    assert.equal(verifyApiKey(pepper, raw, digest), true);
    assert.equal(verifyApiKey("other-pepper", raw, digest), false);
    assert.equal(verifyApiKey(pepper, generateRawApiKey("live"), digest), false);
    assert.equal(verifyApiKey(pepper, raw, "zz"), false);
  });

  it("parseBearer reads the raw secret and ignores missing headers", () => {
    const raw = generateRawApiKey("test");
    assert.equal(parseBearer(`Bearer ${raw}`), raw);
    assert.equal(parseBearer(`bearer ${raw}`), raw);
    assert.equal(parseBearer(undefined), null);
    assert.equal(parseBearer("Basic abc"), null);
  });
});
