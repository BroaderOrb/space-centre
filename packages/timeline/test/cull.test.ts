import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { dummyItems } from '../dist/dummy.js';
import {
  cullRange,
  cullVisible,
  DEFAULT_OVERSCAN_VIEWPORTS,
  visibleRailMarks,
} from '../dist/cull.js';
import {
  DEFAULT_END_MS,
  DEFAULT_START_MS,
  layoutTimeline,
} from '../dist/layout.js';

describe('cullRange', () => {
  it('pads two viewports on each side', () => {
    const { left, right } = cullRange(1000, 400);
    assert.equal(DEFAULT_OVERSCAN_VIEWPORTS, 2);
    assert.equal(left, 1000 - 800);
    assert.equal(right, 1000 + 400 + 800);
  });
});

describe('cullVisible', () => {
  it('returns only marks inside the overscanned window', () => {
    const items = [
      { id: 'a', x: -100 },
      { id: 'b', x: 0 },
      { id: 'c', x: 500 },
      { id: 'd', x: 1000 },
      { id: 'e', x: 2500 },
    ];
    // view [400, 800], overscan 2vw → [-400, 1600]
    const visible = cullVisible(items, 400, 400);
    assert.deepEqual(
      visible.map((v) => v.id),
      ['a', 'b', 'c', 'd'],
    );
  });

  it('includes endpoints of the padded window', () => {
    const items = [{ x: 0 }, { x: 100 }, { x: 300 }];
    const visible = cullVisible(items, 100, 100, 1);
    assert.deepEqual(
      visible.map((v) => v.x),
      [0, 100, 300],
    );
  });

  it('returns nothing for an empty list', () => {
    assert.deepEqual(cullVisible([], 0, 800), []);
  });
});

describe('visibleRailMarks 10k', () => {
  it('layouts, clusters, and culls 10k dummy items without a GPU', () => {
    const items = dummyItems(10_000, DEFAULT_START_MS, DEFAULT_END_MS);
    const started = performance.now();
    const layout = layoutTimeline(items);
    const visible = visibleRailMarks(layout, 3_000, 800);
    const elapsed = performance.now() - started;

    assert.equal(layout.items.length, 10_000);
    assert.ok(visible.length > 0);
    assert.ok(visible.length < 500, `expected a small window, got ${visible.length}`);
    assert.ok(
      visible.every((m) => m.x >= 3_000 - 1_600 && m.x <= 3_000 + 800 + 1_600),
    );
    assert.ok(elapsed < 250, `layout+cull took ${elapsed}ms`);
  });
});
