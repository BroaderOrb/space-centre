import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { KinematicTrack, VehicleVisualSpec } from '@space-centre/visual-spec';

import { loadSyntheticIndex } from '../dist/fixtures.js';
import { interpolateTrack } from '../dist/interpolate.js';
import {
  bindingFromStatus,
  createTakeoffPlayer,
  evaluatePlay,
  resolvePlay,
} from '../dist/player.js';
import { parseFamiliesMap, resolveFamily } from '../dist/visual.js';
import type { RailLaunch } from '../dist/types.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function loadFamilies() {
  return parseFamiliesMap(
    JSON.parse(
      readFileSync(join(root, 'visual-spec/gen/families.json'), 'utf8'),
    ),
  );
}

function loadLaunches(): RailLaunch[] {
  return loadSyntheticIndex(
    JSON.parse(
      readFileSync(join(root, 'fixtures/synthetic/launches-50.json'), 'utf8'),
    ),
  );
}

function track(samples: KinematicTrack['samples']): KinematicTrack {
  return { stageId: 'core', samples };
}

describe('interpolateTrack', () => {
  it('lerps x/y/rotation between adjacent samples', () => {
    const pose = interpolateTrack(
      track([
        { t: 0, x: 0, y: 0, rotation: 0, visible: true },
        { t: 1, x: 10, y: 20, rotation: 0.4, visible: false },
      ]),
      0.5,
    );
    assert.equal(pose.x, 5);
    assert.equal(pose.y, 10);
    assert.equal(pose.rotation, 0.2);
  });

  it('holds visible from the left sample until the next sample time', () => {
    const mid = interpolateTrack(
      track([
        { t: 0, x: 0, y: 0, rotation: 0, visible: true },
        { t: 1, x: 10, y: 20, rotation: 0, visible: false },
      ]),
      0.99,
    );
    assert.equal(mid.visible, true);
    const end = interpolateTrack(
      track([
        { t: 0, x: 0, y: 0, rotation: 0, visible: true },
        { t: 1, x: 10, y: 20, rotation: 0, visible: false },
      ]),
      1,
    );
    assert.equal(end.visible, false);
  });

  it('clamps before the first sample and after the last', () => {
    const samples = track([
      { t: 0.2, x: 1, y: 2, rotation: 0.1, visible: true },
      { t: 0.8, x: 3, y: 6, rotation: 0.3, visible: true },
    ]);
    const before = interpolateTrack(samples, 0);
    assert.equal(before.x, 1);
    assert.equal(before.y, 2);
    const after = interpolateTrack(samples, 1);
    assert.equal(after.x, 3);
    assert.equal(after.y, 6);
  });

  it('lerps a _generic core sample between published keys', () => {
    const spec = resolveFamily(loadFamilies());
    const core = spec.animation.tracks.find((row) => row.stageId === 'core');
    assert.ok(core);
    const a = core.samples.find((s) => s.t === 0.18);
    const b = core.samples.find((s) => s.t === 0.32);
    assert.ok(a);
    assert.ok(b);
    const u = (0.25 - 0.18) / (0.32 - 0.18);
    const pose = interpolateTrack(core, 0.25);
    assert.ok(Math.abs(pose.x - (a.x + (b.x - a.x) * u)) < 1e-9);
    assert.ok(Math.abs(pose.y - (a.y + (b.y - a.y) * u)) < 1e-9);
    assert.equal(pose.visible, a.visible);
  });
});

describe('greyed play is a no-op', () => {
  it('does not start the beat clock even when the family has tracks', () => {
    const spec = resolveFamily(loadFamilies());
    const greyed = loadLaunches().find((item) => item.greyed);
    assert.ok(greyed);
    const player = createTakeoffPlayer();
    const result = player.play({ launch: greyed, spec });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'greyed');
    assert.equal(result.card?.publicId, greyed.publicId);
    assert.equal(player.getPlayingId(), null);
    assert.equal(player.getState().status, 'idle');
    player.tick(5000);
    assert.equal(player.getState().status, 'idle');
    assert.equal(player.getState().t, 0);
    assert.equal(player.getPlayingId(), null);
  });
});

describe('one animation at a time', () => {
  it('starting a second takeoff replaces the first', () => {
    const spec = resolveFamily(loadFamilies());
    const flown = loadLaunches().filter(
      (item) => !item.greyed && item.status === 'success',
    );
    const a = flown[0];
    const b = flown[1];
    assert.ok(a);
    assert.ok(b);
    const player = createTakeoffPlayer();
    assert.equal(player.play({ launch: a, spec }).ok, true);
    player.tick(2000);
    assert.equal(player.getPlayingId(), a.publicId);
    assert.ok(player.getState().t > 0);

    assert.equal(player.play({ launch: b, spec }).ok, true);
    assert.equal(player.getPlayingId(), b.publicId);
    assert.equal(player.getState().t, 0);
    assert.equal(player.getState().status, 'playing');
    assert.notEqual(player.getPlayingId(), a.publicId);
  });
});

describe('beats, return, failure, sep', () => {
  it('plays the generic core return when landings say so', () => {
    const spec = resolveFamily(loadFamilies());
    const resolved = resolvePlay(spec, {}, 'success');
    assert.equal(resolved.returnStageIds.has('core'), true);
    const late = evaluatePlay(spec, resolved, 0.92);
    const core = late.poses.find((p) => p.stageId === 'core');
    assert.ok(core);
    assert.ok(Math.abs(core.x - -0.4) < 1e-6);
    assert.ok(Math.abs(core.y) < 1e-6);
  });

  it('holds the core at sep when landing is omitted', () => {
    const spec = resolveFamily(loadFamilies());
    const resolved = resolvePlay(
      spec,
      { omittedBeats: ['boostback', 'entry', 'landing'] },
      'success',
    );
    assert.equal(resolved.returnStageIds.has('core'), false);
    assert.equal(resolved.holdAtSepStageIds.has('core'), true);
    const sep = spec.animation.beats.find((b) => b.type === 'sep');
    assert.ok(sep);
    const after = evaluatePlay(spec, resolved, 0.92);
    const atSep = evaluatePlay(spec, resolved, sep.t);
    const coreAfter = after.poses.find((p) => p.stageId === 'core');
    const coreSep = atSep.poses.find((p) => p.stageId === 'core');
    assert.ok(coreAfter);
    assert.ok(coreSep);
    assert.equal(coreAfter.x, coreSep.x);
    assert.equal(coreAfter.y, coreSep.y);
  });

  it('freezes at the failure beat and does not sample past it', () => {
    const spec = resolveFamily(loadFamilies());
    const failure = loadLaunches().find((item) => item.status === 'failure');
    assert.ok(failure);
    const player = createTakeoffPlayer();
    assert.equal(player.play({ launch: failure, spec }).ok, true);
    player.tick(spec.animation.durationMs);
    const state = player.getState();
    assert.equal(state.status, 'frozen');
    assert.equal(state.frozen, true);
    assert.equal(state.t, 0.35);
    assert.equal(state.caption, 'Failure.');
    const later = player.tick(5000);
    assert.equal(later.t, 0.35);
    assert.equal(later.status, 'frozen');
  });

  it('prelaunch failure freezes on the pad with no plume', () => {
    const spec = resolveFamily(loadFamilies());
    const pre = loadLaunches().find(
      (item) => item.status === 'prelaunch_failure',
    );
    assert.ok(pre);
    const player = createTakeoffPlayer();
    assert.equal(player.play({ launch: pre, spec }).ok, true);
    const state = player.getState();
    assert.equal(state.status, 'frozen');
    assert.equal(state.t, 0);
    assert.equal(state.caption, 'Prelaunch failure.');
    assert.ok(state.poses.every((pose) => pose.plume === false));
    const core = state.poses.find((p) => p.stageId === 'core');
    assert.ok(core);
    assert.equal(core.x, 0);
    assert.equal(core.y, 0);
  });

  it('offsets count>1 stages along sepDirection after sep', () => {
    const base = resolveFamily(loadFamilies());
    const spec = {
      ...base,
      stageGraph: [
        {
          id: 'core',
          role: 'core',
          count: 3,
          recoverable: true,
          drawOrder: 0,
          sepDirection: { x: 0.2, y: 0 },
        },
        ...base.stageGraph.filter((node) => node.id !== 'core'),
      ],
    } as VehicleVisualSpec;
    const resolved = resolvePlay(spec, {}, 'success');
    const sepT = resolved.sepT;
    assert.ok(sepT !== null);
    const before = evaluatePlay(spec, resolved, Math.max(0, sepT - 0.01));
    const after = evaluatePlay(spec, resolved, sepT);
    const coresBefore = before.poses.filter((p) => p.stageId === 'core');
    const coresAfter = after.poses.filter((p) => p.stageId === 'core');
    assert.equal(coresBefore.length, 3);
    assert.equal(coresAfter.length, 3);
    assert.equal(coresBefore[0]?.x, coresBefore[1]?.x);
    assert.ok((coresAfter[0]?.x ?? 0) < (coresAfter[1]?.x ?? 0));
    assert.ok((coresAfter[1]?.x ?? 0) < (coresAfter[2]?.x ?? 0));
  });

  it('continues upper/payload/fairing tracks after sep', () => {
    const spec = resolveFamily(loadFamilies());
    const resolved = resolvePlay(spec, {}, 'success');
    assert.equal(resolved.holdAtSepStageIds.has('upper'), false);
    assert.equal(resolved.holdAtSepStageIds.has('payload'), false);
    assert.equal(resolved.holdAtSepStageIds.has('fairing'), false);

    const t = 0.7;
    const mid = evaluatePlay(spec, resolved, t);
    for (const stageId of ['upper', 'payload', 'fairing'] as const) {
      const track = spec.animation.tracks.find((row) => row.stageId === stageId);
      const pose = mid.poses.find((p) => p.stageId === stageId);
      assert.ok(track);
      assert.ok(pose);
      const expected = interpolateTrack(track, t);
      assert.equal(pose.x, expected.x);
      assert.equal(pose.y, expected.y);
      assert.equal(pose.rotation, expected.rotation);
      assert.equal(pose.visible, expected.visible);
    }
    assert.equal(mid.poses.find((p) => p.stageId === 'fairing')?.visible, false);
  });

  it('partial_failure freeze samples upper past sep', () => {
    const spec = resolveFamily(loadFamilies());
    const resolved = resolvePlay(
      spec,
      bindingFromStatus('partial_failure'),
      'partial_failure',
    );
    assert.equal(resolved.freezeT, 0.52);
    const frozen = evaluatePlay(spec, resolved, 1);
    const upperTrack = spec.animation.tracks.find((row) => row.stageId === 'upper');
    const upper = frozen.poses.find((p) => p.stageId === 'upper');
    assert.ok(upperTrack);
    assert.ok(upper);
    const expected = interpolateTrack(upperTrack, 0.52);
    assert.equal(upper.x, expected.x);
    assert.equal(upper.y, expected.y);
    const atSep = interpolateTrack(upperTrack, resolved.sepT ?? 0);
    assert.ok(upper.y > atSep.y);
  });

  it('lights plume only on a stage ignition/second_ignition until meco/seco', () => {
    const spec = resolveFamily(loadFamilies());
    const resolved = resolvePlay(spec, {}, 'success');
    const midAscent = evaluatePlay(spec, resolved, 0.2);
    const afterSep = evaluatePlay(spec, resolved, 0.4);
    const afterSeco = evaluatePlay(spec, resolved, 0.6);

    assert.equal(midAscent.poses.find((p) => p.stageId === 'core')?.plume, true);
    assert.equal(midAscent.poses.find((p) => p.stageId === 'upper')?.plume, false);
    assert.equal(midAscent.poses.find((p) => p.stageId === 'payload')?.plume, false);
    assert.equal(midAscent.poses.find((p) => p.stageId === 'fairing')?.plume, false);

    assert.equal(afterSep.poses.find((p) => p.stageId === 'core')?.plume, false);
    assert.equal(afterSep.poses.find((p) => p.stageId === 'upper')?.plume, true);
    assert.equal(afterSep.poses.find((p) => p.stageId === 'payload')?.plume, false);

    assert.equal(afterSeco.poses.find((p) => p.stageId === 'upper')?.plume, false);
  });
});
