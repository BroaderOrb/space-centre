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

  it('allows takeoff for flown vehicles (player starts the clock)', () => {
    const items = loadSyntheticIndex(
      JSON.parse(readFileSync(launches50Path, 'utf8')),
    );
    const flown = items.find((item) => !item.greyed && item.status === 'success');
    assert.ok(flown);
    assert.equal(canTakeoff(flown), true);
    const result = playLaunch(flown);
    assert.equal(result.ok, true);
    if (result.ok) assert.equal(result.publicId, flown.publicId);
  });

  it('refuses scrubbed and cancelled without starting a clock', () => {
    const items = loadSyntheticIndex(
      JSON.parse(readFileSync(launches50Path, 'utf8')),
    );
    const cancelled = items.find((item) => item.status === 'cancelled');
    assert.ok(cancelled);
    assert.equal(canTakeoff(cancelled), false);
    const result = playLaunch(cancelled);
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'not_playable');
    assert.equal(result.card?.caption, 'Cancelled.');
  });

  it('playLaunch(undefined) is not_found', () => {
    assert.deepEqual(playLaunch(undefined), {
      ok: false,
      reason: 'not_found',
    });
  });
});
