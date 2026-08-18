import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { clusterYears, DEFAULT_MAX_STACK_MARKS, railMarks } from '../dist/cluster.js';
import { parseTimelineIndex } from '../dist/fixtures.js';
import { itemsFromIndex } from '../dist/from-index.js';
import { layoutTimeline } from '../dist/layout.js';
import type { TimelineIndex } from '../dist/types.js';

const fixturePath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../fixtures/synthetic/year-400.json',
);

function loadYear400(): TimelineIndex {
  return parseTimelineIndex(JSON.parse(readFileSync(fixturePath, 'utf8')));
}

describe('year-400 index', () => {
  it('loads the synthetic density fixture as a compact index', () => {
    const index = loadYear400();
    assert.equal(index.count, 400);
    assert.equal(index.items.length, 400);

    const items = itemsFromIndex(index);
    assert.equal(items.length, 400);
    assert.equal(items[0]?.id, 'sc-synth-20250101-y001');
    assert.equal(items[399]?.id, 'sc-synth-20251231-y400');
    assert.equal(items[0]?.netMs, Date.parse('2025-01-01T07:07:11Z'));
  });

  it('year-stacks all 400 rows of 2025', () => {
    const items = itemsFromIndex(loadYear400());
    const layout = layoutTimeline(items, {
      startMs: Date.UTC(2025, 0, 1),
      endMs: Date.UTC(2026, 0, 1),
      pixelsPerYear: 96,
    });
    const clusters = clusterYears(layout);
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0]?.year, 2025);
    assert.equal(clusters[0]?.count, 400);
    assert.equal(clusters[0]?.stacked, true);
    assert.equal(clusters[0]?.items.length, 400);

    const marks = railMarks(clusters);
    assert.ok(marks.length <= DEFAULT_MAX_STACK_MARKS + 1);
    assert.ok(marks.every((m) => m.kind === 'stack' || m.kind === 'label'));
    assert.equal(
      marks.find((m) => m.kind === 'label')?.text,
      '2025 (400)',
    );
  });
});
