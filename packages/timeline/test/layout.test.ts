import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dummyItems } from '../dist/dummy.js';
import {
  DEFAULT_END_MS,
  DEFAULT_PAD_LEFT,
  DEFAULT_START_MS,
  layoutTimeline,
  MS_PER_MEAN_YEAR,
  timeToX,
  xToTime,
  yearTicks,
} from '../dist/layout.js';

describe('timeToX', () => {
  it('is linear in UTC ms', () => {
    const start = Date.UTC(2000, 0, 1);
    const mid = Date.UTC(2000, 6, 2);
    const end = Date.UTC(2001, 0, 1);
    const a = timeToX(start, start, 100, 10);
    const b = timeToX(mid, start, 100, 10);
    const c = timeToX(end, start, 100, 10);
    assert.equal(a, 10);
    assert.ok(Math.abs(b - (a + c) / 2) < 1);
    assert.ok(c > b);
  });

  it('maps one mean year to pixelsPerYear', () => {
    const start = Date.UTC(2010, 0, 1);
    const x = timeToX(start + MS_PER_MEAN_YEAR, start, 80, 0);
    assert.equal(x, 80);
  });

  it('inverts timeToX', () => {
    const start = Date.UTC(1957, 0, 1);
    const ms = Date.UTC(1969, 6, 16);
    const x = timeToX(ms, start, 96, 48);
    assert.ok(Math.abs(xToTime(x, start, 96, 48) - ms) < 1);
  });
});

describe('yearTicks', () => {
  it('places ticks on 1 January UTC', () => {
    const start = Date.UTC(1957, 0, 1);
    const end = Date.UTC(1960, 0, 1);
    const ticks = yearTicks(start, end, 96, 0);
    assert.deepEqual(
      ticks.map((t) => t.year),
      [1957, 1958, 1959, 1960],
    );
    for (const tick of ticks) {
      const date = new Date(tick.ms);
      assert.equal(date.getUTCMonth(), 0);
      assert.equal(date.getUTCDate(), 1);
      assert.equal(date.getUTCHours(), 0);
    }
  });

  it('omits Jan 1 ticks outside the range', () => {
    const start = Date.UTC(1957, 9, 4);
    const end = Date.UTC(1959, 5, 1);
    const ticks = yearTicks(start, end, 96, 0);
    assert.deepEqual(
      ticks.map((t) => t.year),
      [1958, 1959],
    );
  });
});

describe('layoutTimeline', () => {
  it('sets content width from the time span plus pads', () => {
    const start = Date.UTC(2000, 0, 1);
    const end = Date.UTC(2002, 0, 1);
    const laid = layoutTimeline([], {
      startMs: start,
      endMs: end,
      pixelsPerYear: 100,
      padLeft: 20,
      padRight: 30,
    });
    const expected = 20 + ((end - start) / MS_PER_MEAN_YEAR) * 100 + 30;
    assert.ok(Math.abs(laid.contentWidth - expected) < 1e-6);
  });

  it('places items on the same axis as ticks', () => {
    const start = Date.UTC(1969, 0, 1);
    const net = Date.UTC(1969, 6, 16);
    const laid = layoutTimeline([{ id: 'dummy-0', netMs: net }], {
      startMs: start,
      endMs: Date.UTC(1970, 0, 1),
      pixelsPerYear: 120,
      padLeft: 40,
      padRight: 40,
    });
    assert.equal(laid.items[0]?.x, timeToX(net, start, 120, 40));
    assert.equal(laid.ticks[0]?.x, timeToX(start, start, 120, 40));
  });

  it('uses Sputnik-era defaults', () => {
    const laid = layoutTimeline([]);
    assert.equal(laid.startMs, DEFAULT_START_MS);
    assert.equal(laid.endMs, DEFAULT_END_MS);
    assert.equal(laid.padLeft, DEFAULT_PAD_LEFT);
    assert.ok(laid.contentWidth > 6000);
    assert.ok(laid.ticks.length >= 70);
  });

  it('rejects an inverted range', () => {
    assert.throws(() =>
      layoutTimeline([], {
        startMs: Date.UTC(2020, 0, 1),
        endMs: Date.UTC(2010, 0, 1),
      }),
    );
  });
});

describe('dummyItems', () => {
  it('spreads placeholders across the span', () => {
    const start = Date.UTC(1957, 0, 1);
    const end = Date.UTC(2028, 0, 1);
    const items = dummyItems(5, start, end);
    assert.equal(items.length, 5);
    assert.equal(items[0]?.id, 'dummy-0');
    assert.equal(items[0]?.netMs, start);
    assert.equal(items[4]?.netMs, end);
  });
});
