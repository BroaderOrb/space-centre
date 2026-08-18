import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  axisIso,
  bucketStart,
  cursorFor,
  decodeCursor,
  encodeCursor,
  idempotencyShouldRefresh,
  inAxisWindow,
  isGreyed,
  matchesClassPredicate,
  parseClassFilter,
  summaryFlags,
} from "./launch-logic.js";

describe("greyed derivation", () => {
  const now = new Date("2026-08-18T00:00:00.000Z");

  it("greys scheduled/tbd/go/hold regardless of net", () => {
    const past = new Date("2020-01-01T00:00:00.000Z");
    assert.equal(isGreyed("scheduled", past, now), true);
    assert.equal(isGreyed("tbd", past, now), true);
    assert.equal(isGreyed("go", past, now), true);
    assert.equal(isGreyed("hold", past, now), true);
    assert.equal(isGreyed("success", past, now), false);
    assert.equal(isGreyed("failure", past, now), false);
  });

  it("greys future non-terminal rows", () => {
    const future = new Date("2027-01-01T00:00:00.000Z");
    assert.equal(isGreyed("in_flight", future, now), true);
    assert.equal(isGreyed("success", future, now), false);
    assert.equal(isGreyed("scrubbed", future, now), true);
  });
});

describe("class predicate", () => {
  it("defaults to orbital only; includeFeatured ORs featured other classes", () => {
    const orbital = { class: "orbital" as const, featured: false };
    const sub = { class: "suborbital" as const, featured: false };
    const featuredSub = { class: "suborbital" as const, featured: true };
    const def = { class: "orbital" as const, includeFeatured: false };
    assert.equal(matchesClassPredicate(orbital, def), true);
    assert.equal(matchesClassPredicate(sub, def), false);
    assert.equal(matchesClassPredicate(featuredSub, def), false);
    const withFeatured = { class: "orbital" as const, includeFeatured: true };
    assert.equal(matchesClassPredicate(featuredSub, withFeatured), true);
    assert.equal(matchesClassPredicate(sub, withFeatured), false);
  });

  it("omitted class is orbital; includeFeatured defaults false", () => {
    assert.deepEqual(parseClassFilter({}), { ok: true, filter: { class: "orbital", includeFeatured: false } });
    assert.equal(parseClassFilter({ class: "bogus" }).ok, false);
    assert.equal(parseClassFilter({ includeFeatured: "maybe" }).ok, false);
  });
});

describe("opaque cursor", () => {
  it("encodes versioned { v, net, publicId } as url-safe base64", () => {
    const net = new Date("1962-08-15T12:00:00.000Z");
    const cursor = cursorFor(net, "quarter", "sc-19620701-x");
    const decoded = decodeCursor(cursor);
    assert.ok(decoded);
    assert.equal(decoded.v, 1);
    assert.equal(decoded.net, bucketStart(net, "quarter").toISOString());
    assert.equal(decoded.publicId, "sc-19620701-x");
    assert.notEqual(cursor, "19620701T000000Z:sc-19620701-x");
    assert.equal(decodeCursor("not-a-cursor"), null);
    assert.deepEqual(decodeCursor(encodeCursor(decoded)), decoded);
  });

  it("snaps quarter/year/month to UTC bucket start", () => {
    const net = new Date("1962-08-15T12:34:56.000Z");
    assert.equal(bucketStart(net, "quarter").toISOString(), "1962-07-01T00:00:00.000Z");
    assert.equal(bucketStart(net, "year").toISOString(), "1962-01-01T00:00:00.000Z");
    assert.equal(bucketStart(net, "month").toISOString(), "1962-08-01T00:00:00.000Z");
    assert.equal(bucketStart(net, "day").toISOString(), "1962-08-15T00:00:00.000Z");
  });
});

describe("axis window vs raw NET", () => {
  it("filters and emits bucket-start so quarter rows sit in the axis slot", () => {
    const row = { net: new Date("1962-08-15T12:00:00.000Z"), netPrecision: "quarter" as const };
    assert.equal(axisIso(row), "1962-07-01T00:00:00.000Z");
    assert.equal(inAxisWindow(row, new Date("1962-07-01T00:00:00.000Z"), new Date("1962-10-01T00:00:00.000Z")), true);
    // Raw NET is in August; a July window would miss it if we filtered stored net.
    assert.equal(inAxisWindow(row, new Date("1962-07-01T00:00:00.000Z"), new Date("1962-08-01T00:00:00.000Z")), true);
    assert.equal(row.net >= new Date("1962-07-01T00:00:00.000Z") && row.net < new Date("1962-08-01T00:00:00.000Z"), false);
  });
});

describe("idempotency refresh", () => {
  it("allows overwrite only after expiry", () => {
    const now = new Date("2026-08-18T00:00:00.000Z");
    assert.equal(idempotencyShouldRefresh(new Date("2026-08-17T00:00:00.000Z"), now), true);
    assert.equal(idempotencyShouldRefresh(new Date("2026-08-19T00:00:00.000Z"), now), false);
  });
});

describe("summary review flags", () => {
  it("agent failure* drafts never take is_current", () => {
    const flags = summaryFlags("failure", {
      created_by: "agent",
      needs_review: false,
      is_current: true,
    });
    assert.deepEqual(flags, { needsReview: true, isCurrent: false });
    const pre = summaryFlags("prelaunch_failure", { created_by: "agent" });
    assert.deepEqual(pre, { needsReview: true, isCurrent: false });
    const ok = summaryFlags("success", { created_by: "agent", is_current: true });
    assert.equal(ok.isCurrent, true);
    const human = summaryFlags("failure", { created_by: "human", is_current: true });
    assert.deepEqual(human, { needsReview: false, isCurrent: true });
  });
});
