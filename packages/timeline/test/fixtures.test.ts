import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadSyntheticIndex, parseTimelineIndex } from '../dist/fixtures.js';
import { itemsFromIndex, railItemsFromIndex } from '../dist/from-index.js';
import type { TimelineIndex, TimelineIndexRow } from '../dist/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const launches50Path = join(root, 'fixtures/synthetic/launches-50.json');
const year400Path = join(root, 'fixtures/synthetic/year-400.json');

function readJson(path: string): unknown {
  return JSON.parse(readFileSync(path, 'utf8'));
}

describe('parseTimelineIndex', () => {
  it('loads the synthetic 50 as a compact index', () => {
    const index = parseTimelineIndex(readJson(launches50Path));
    assert.equal(index.count, 50);
    assert.equal(index.items.length, 50);
    assert.equal(index.items[0]?.publicId, 'sc-synth-19571004-synth-1');
    assert.equal(index.items[0]?.vehicleFamily, '_generic');
  });

  it('rejects a non-object envelope', () => {
    assert.throws(() => parseTimelineIndex([]), /must be an object/);
  });
});

describe('loadSyntheticIndex', () => {
  it('binds 50 shapes on the default orbital rail via _generic', () => {
    const items = loadSyntheticIndex(readJson(launches50Path));
    assert.equal(items.length, 50);
    assert.ok(items.every((item) => item.familyId === '_generic'));
    assert.ok(items.every((item) => item.class === 'orbital'));
    assert.ok(items.every((item) => item.featured === false));
    assert.equal(items.filter((item) => item.greyed).length, 4);
  });

  it('loads year-400 through the same parser', () => {
    const index = parseTimelineIndex(readJson(year400Path));
    assert.equal(index.count, 400);
    const items = itemsFromIndex(index);
    assert.equal(items.length, 400);
    assert.equal(items[0]?.id, 'sc-synth-20250101-y001');
  });
});

describe('default rail', () => {
  it('excludes class≠orbital and does not OR featured', () => {
    const orbital: TimelineIndexRow = {
      publicId: 'sc-synth-orb',
      net: '1961-04-12T06:07:00Z',
      class: 'orbital',
      featured: false,
      vehicleFamily: '_generic',
    };
    const suborbital: TimelineIndexRow = {
      publicId: 'sc-synth-sub',
      net: '1961-05-05T00:00:00Z',
      class: 'suborbital',
      featured: false,
      vehicleFamily: '_generic',
    };
    const featuredSub: TimelineIndexRow = {
      publicId: 'sc-synth-feat',
      net: '1961-06-01T00:00:00Z',
      class: 'suborbital',
      featured: true,
      vehicleFamily: '_generic',
    };
    const index: TimelineIndex = {
      count: 3,
      items: [orbital, suborbital, featuredSub],
    };

    const rail = railItemsFromIndex(index);
    assert.deepEqual(
      rail.map((item) => item.publicId),
      ['sc-synth-orb'],
    );
    assert.equal(railItemsFromIndex(index, { class: 'orbital', includeFeatured: false }).length, 1);

    const withFeatured = railItemsFromIndex(index, {
      class: 'orbital',
      includeFeatured: true,
    });
    assert.deepEqual(
      withFeatured.map((item) => item.publicId),
      ['sc-synth-orb', 'sc-synth-feat'],
    );
  });
});
