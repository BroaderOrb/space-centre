import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, it } from "node:test";
import {
  API_KEY_PREFIX_LEN,
  API_KEY_SECRET_LEN,
  apiKeyPrefix,
  generateApiKey,
  hashApiKey,
  mintAdminKey,
  verifyApiKey,
} from "./keys.js";

describe("api key minting", () => {
  it("emits sc_live_ / sc_test_ plus 22 url-safe chars", () => {
    const live = generateApiKey("live");
    const test = generateApiKey("test");
    assert.match(live, new RegExp(`^sc_live_[A-Za-z0-9_-]{${API_KEY_SECRET_LEN}}$`));
    assert.match(test, new RegExp(`^sc_test_[A-Za-z0-9_-]{${API_KEY_SECRET_LEN}}$`));
    assert.equal(apiKeyPrefix(live).length, API_KEY_PREFIX_LEN);
    assert.equal(apiKeyPrefix("sc_live_ab12cd34ef56gh78ij90kl"), "sc_live_ab12");
  });

  it("stores HMAC-SHA256(pepper, raw) and never the secret", () => {
    const pepper = "unit-test-pepper";
    const minted = mintAdminKey(pepper, "test");
    const expected = createHmac("sha256", pepper)
      .update(minted.raw, "utf8")
      .digest("hex");

    assert.equal(minted.keyHash, expected);
    assert.equal(minted.keyHash.includes(minted.raw), false);
    assert.deepEqual(minted.scopes, ["admin"]);
    assert.equal(verifyApiKey(pepper, minted.raw, minted.keyHash), true);
    assert.equal(verifyApiKey(pepper, minted.raw.slice(0, -1) + "x", minted.keyHash), false);
  });
});
