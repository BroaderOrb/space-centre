import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RATE_LIMITS,
  createRateLimiter,
  limitForScopes,
} from "./rate-limit.js";

describe("in-process rate limiter", () => {
  it("uses architecture per-caller limits", () => {
    assert.equal(limitForScopes(undefined), 60);
    assert.equal(limitForScopes(["launches:read"]), 600);
    assert.equal(limitForScopes(["launches:write"]), 120);
    assert.equal(limitForScopes(["admin"]), 600);
    assert.equal(limitForScopes(["launches:write", "admin"]), RATE_LIMITS.admin);
  });

  it("allows up to the limit then denies until the window resets", () => {
    let now = 1_000_000;
    const limiter = createRateLimiter({
      windowMs: 60_000,
      now: () => now,
    });

    const first = limiter.take("ip:1.1.1.1", 2, now);
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 1);
    assert.equal(first.limit, 2);
    assert.equal(first.reset, Math.floor((now + 60_000) / 1000));

    const second = limiter.take("ip:1.1.1.1", 2, now);
    assert.equal(second.allowed, true);
    assert.equal(second.remaining, 0);

    const third = limiter.take("ip:1.1.1.1", 2, now);
    assert.equal(third.allowed, false);
    assert.equal(third.remaining, 0);

    const other = limiter.take("ip:2.2.2.2", 2, now);
    assert.equal(other.allowed, true);

    now += 60_000;
    const after = limiter.take("ip:1.1.1.1", 2, now);
    assert.equal(after.allowed, true);
    assert.equal(after.remaining, 1);
  });

  it("caps the map and evicts oldest buckets", () => {
    const limiter = createRateLimiter({
      windowMs: 60_000,
      now: () => 1_000_000,
      maxBuckets: 8,
    });
    for (let i = 0; i < 40; i += 1) {
      limiter.take(`ip:${i}`, 60);
    }
    assert.ok(limiter.size() <= 8);
    assert.ok(limiter.size() > 0);
  });
});
