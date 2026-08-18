import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import { loadSyntheticIndex } from '../dist/fixtures.js';
import {
  canTakeoff,
  isGreyedStatus,
  playLaunch,
  scheduledCard,
} from '../dist/greyed.js';

const launches50Path = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../fixtures/synthetic/launches-50.json',
);

describe('greyed future', () => {
  it('treats scheduled/tbd/go/hold as greyed statuses', () => {
    assert.equal(isGreyedStatus('scheduled'), true);
    assert.equal(isGreyedStatus('tbd'), true);
    assert.equal(isGreyedStatus('go'), true);
    assert.equal(isGreyedStatus('hold'), true);
    assert.equal(isGreyedStatus('success'), false);
    assert.equal(isGreyedStatus('failure'), false);
  });

  it('refuses takeoff and returns the scheduled card + sources', () => {
    const items = loadSyntheticIndex(
      JSON.parse(readFileSync(launches50Path, 'utf8')),
    );
    const greyed = items.filter((item) => item.greyed);
    assert.equal(greyed.length, 4);

    const first = greyed[0];
    assert.ok(first);
    assert.equal(canTakeoff(first), false);

    const result = playLaunch(first);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'greyed');
    assert.deepEqual(result.card, scheduledCard(first));
    assert.equal(result.card?.publicId, first.publicId);
    assert.equal(result.card?.vehicleFamily, '_generic');
    assert.ok(Array.isArray(result.card?.sources));
  });

  it('does not play takeoff for flown vehicles in this PR (D04)', () => {
    const items = loadSyntheticIndex(
      JSON.parse(readFileSync(launches50Path, 'utf8')),
    );
    const flown = items.find((item) => !item.greyed);
    assert.ok(flown);
    assert.equal(canTakeoff(flown), true);
    const result = playLaunch(flown);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'no_player');
    assert.equal(result.card, undefined);
  });

  it('playLaunch(undefined) is not_found', () => {
    assert.deepEqual(playLaunch(undefined), {
      ok: false,
      reason: 'not_found',
    });
  });
});
