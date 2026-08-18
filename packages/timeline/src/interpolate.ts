import type { KinematicSample, KinematicTrack } from '@space-centre/visual-spec';

/** Family-space pose. +Y is altitude, not screen-Y. */
export interface Pose {
  x: number;
  y: number;
  rotation: number;
  visible: boolean;
}

export function samplePose(sample: KinematicSample): Pose {
  return {
    x: sample.x,
    y: sample.y,
    rotation: sample.rotation,
    visible: sample.visible,
  };
}

/**
 * Piecewise lerp of x/y/rotation. `visible` is held from the left
 * sample until the next sample time (schema: equal t would divide by 0).
 */
export function interpolateTrack(track: KinematicTrack, t: number): Pose {
  const samples = track.samples;
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last) {
    return { x: 0, y: 0, rotation: 0, visible: false };
  }
  if (t <= first.t) return samplePose(first);
  if (t >= last.t) return samplePose(last);

  let lo = 0;
  for (let i = 0; i < samples.length - 1; i++) {
    const next = samples[i + 1];
    if (next && t < next.t) {
      lo = i;
      break;
    }
    lo = i;
  }

  const a = samples[lo];
  const b = samples[lo + 1];
  if (!a) return samplePose(first);
  if (!b) return samplePose(a);

  const span = b.t - a.t;
  const u = span <= 0 ? 0 : (t - a.t) / span;
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    rotation: a.rotation + (b.rotation - a.rotation) * u,
    visible: a.visible,
  };
}
