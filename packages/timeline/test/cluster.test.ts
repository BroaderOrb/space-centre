import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  clusterYears,
  DEFAULT_ITEM_WIDTH,
  DEFAULT_MAX_STACK_MARKS,
  railMarks,
} from '../dist/cluster.js';
import { layoutTimeline } from '../dist/layout.js';

describe('clusterYears', () => {
  it('leaves a sparse year as individual items', () => {
    const start = Date.UTC(1960, 0, 1);
    const items = [
      { id: 'a', netMs: Date.UTC(1960, 2, 1) },
      { id: 'b', netMs: Date.UTC(1960, 8, 1) },
    ];
    const layout = layoutTimeline(items, {
      startMs: start,
      endMs: Date.UTC(1961, 0, 1),
      pixelsPerYear: 96,
    });
    const clusters = clusterYears(layout);
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0]?.year, 1960);
    assert.equal(clusters[0]?.count, 2);
    assert.equal(clusters[0]?.stacked, false);

    const marks = railMarks(clusters);
    assert.deepEqual(
      marks.map((m) => m.id),
      ['a', 'b'],
    );
    assert.ok(marks.every((m) => m.kind === 'item' && m.y === 0));
  });

  it('stacks a year that cannot fit at itemWidth', () => {
    const start = Date.UTC(2025, 0, 1);
    const items = [];
    for (let i = 0; i < 40; i += 1) {
      items.push({
        id: `d-${i}`,
        netMs: start + i * 24 * 60 * 60 * 1000,
      });
    }
    const layout = layoutTimeline(items, {
      startMs: start,
      endMs: Date.UTC(2026, 0, 1),
      pixelsPerYear: 96,
    });
    const capacity = Math.floor(96 / DEFAULT_ITEM_WIDTH);
    assert.ok(items.length > capacity);

    const clusters = clusterYears(layout);
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0]?.stacked, true);
    assert.equal(clusters[0]?.count, 40);
    assert.equal(clusters[0]?.x, layout.ticks[0]?.x);

    const marks = railMarks(clusters);
    const stacks = marks.filter((m) => m.kind === 'stack');
    const labels = marks.filter((m) => m.kind === 'label');
    assert.equal(stacks.length, DEFAULT_MAX_STACK_MARKS);
    assert.equal(labels.length, 1);
    assert.equal(labels[0]?.text, '2025 (40)');
    assert.ok(marks.every((m) => m.kind !== 'item'));
  });

  it('keeps honest year ticks while stacking only the dense year', () => {
    const items = [
      { id: 'sparse', netMs: Date.UTC(1961, 5, 1) },
      { id: 'dense-0', netMs: Date.UTC(2025, 0, 2) },
      { id: 'dense-1', netMs: Date.UTC(2025, 1, 2) },
      { id: 'dense-2', netMs: Date.UTC(2025, 2, 2) },
    ];
    const layout = layoutTimeline(items, {
      startMs: Date.UTC(1961, 0, 1),
      endMs: Date.UTC(2026, 0, 1),
      pixelsPerYear: 16,
    });
    const clusters = clusterYears(layout, { itemWidth: 8 });
    const byYear = new Map(clusters.map((c) => [c.year, c]));
    assert.equal(byYear.get(1961)?.stacked, false);
    assert.equal(byYear.get(2025)?.stacked, true);
    assert.ok(layout.ticks.some((t) => t.year === 2025));
  });
});
