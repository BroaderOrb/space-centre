import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadSyntheticIndex } from '../dist/fixtures.js';
import {
  assetRefForLod,
  lodForView,
  lodSpriteLayout,
  lodTargetWidth,
  markLodAsset,
  SILHOUETTE_PIXELS_PER_YEAR,
} from '../dist/lod.js';
import {
  ASSET_VISUAL_PREFIX,
  GENERIC_FAMILY_ID,
  parseFamiliesMap,
  resolveAssetUrl,
  resolveFamily,
} from '../dist/visual.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function loadFamilies() {
  return parseFamiliesMap(
    JSON.parse(
      readFileSync(join(root, 'visual-spec/gen/families.json'), 'utf8'),
    ),
  );
}

describe('LOD swap', () => {
  it('uses glyph at default zoom, silhouette when zoomed, detailed when focused', () => {
    assert.equal(lodForView({ pixelsPerYear: 96 }), 'glyph');
    assert.equal(
      lodForView({ pixelsPerYear: SILHOUETTE_PIXELS_PER_YEAR }),
      'silhouette',
    );
    assert.equal(lodForView({ pixelsPerYear: 96, focused: true }), 'detailed');
  });

  it('reads _generic AssetRefs at /assets/visual', () => {
    const families = loadFamilies();
    const spec = resolveFamily(families, GENERIC_FAMILY_ID);
    assert.equal(spec.familyId, GENERIC_FAMILY_ID);

    for (const lod of ['glyph', 'silhouette', 'detailed'] as const) {
      const ref = assetRefForLod(spec, lod);
      assert.equal(ref.lod, lod);
      assert.equal(ref.id, `${GENERIC_FAMILY_ID}/${lod}`);
      assert.ok(ref.src.startsWith(`${ASSET_VISUAL_PREFIX}/`));
      assert.equal(ref.src, `${ASSET_VISUAL_PREFIX}/${GENERIC_FAMILY_ID}/${lod}.svg`);
      assert.equal(resolveAssetUrl(ref.src), ref.src);
    }
  });

  it('remaps /assets/visual through assetBase for static hosts', () => {
    const url = resolveAssetUrl(
      '/assets/visual/_generic/glyph.svg',
      '/static/visual',
    );
    assert.equal(url, '/static/visual/_generic/glyph.svg');
  });

  it('sizes a sprite from the AssetRef viewBox and pad anchor', () => {
    const families = loadFamilies();
    const ref = assetRefForLod(resolveFamily(families), 'glyph');
    const layout = lodSpriteLayout(ref, lodTargetWidth('glyph'));
    assert.equal(ref.viewBox[2], 16);
    assert.equal(ref.viewBox[3], 48);
    assert.equal(layout.width, 12);
    assert.equal(layout.height, 36);
    assert.equal(layout.anchorX, 0.5);
    assert.equal(layout.anchorY, 1);
  });

  it('falls back to _generic when the family is missing', () => {
    const families = loadFamilies();
    const spec = resolveFamily(families, 'not-a-family');
    assert.equal(spec.familyId, GENERIC_FAMILY_ID);
  });

  it('year-stack marks use the _generic glyph, not a launch id lookup', () => {
    const families = loadFamilies();
    const launch = loadSyntheticIndex(
      JSON.parse(
        readFileSync(join(root, 'fixtures/synthetic/launches-50.json'), 'utf8'),
      ),
    )[0];
    assert.ok(launch);

    const stack = markLodAsset(
      { kind: 'stack' },
      launch,
      families,
      { pixelsPerYear: 96, focused: true },
    );
    assert.equal(stack.lod, 'glyph');
    assert.equal(stack.ref.id, '_generic/glyph');
    assert.equal(stack.ref.src, '/assets/visual/_generic/glyph.svg');
    assert.equal(stack.greyed, false);

    const item = markLodAsset(
      { kind: 'item' },
      launch,
      families,
      { pixelsPerYear: 96, focused: true },
    );
    assert.equal(item.lod, 'detailed');
    assert.equal(item.ref.id, '_generic/detailed');
  });

  it('binds every synthetic-50 launch through _generic LOD assets', () => {
    const families = loadFamilies();
    const items = loadSyntheticIndex(
      JSON.parse(
        readFileSync(join(root, 'fixtures/synthetic/launches-50.json'), 'utf8'),
      ),
    );
    assert.equal(items.length, 50);
    const spec = resolveFamily(families, items[0]?.familyId);
    const glyph = assetRefForLod(spec, 'glyph');
    assert.equal(glyph.src, '/assets/visual/_generic/glyph.svg');
    assert.ok(items.every((item) => item.familyId === GENERIC_FAMILY_ID));
  });
});
