import type {
  AnimationBeat,
  AnimationBeatType,
  KinematicTrack,
  LandingTarget,
  StageNode,
  VehicleVisualSpec,
} from '@space-centre/visual-spec';

import { interpolateTrack, type Pose } from './interpolate.js';
import { factualCaption, playLaunch } from './greyed.js';
import type { PlayResult, RailLaunch } from './types.js';

const RETURN_BEATS = new Set<AnimationBeatType>([
  'boostback',
  'entry',
  'landing',
]);

export interface RecoveryOverride {
  stageId: string;
  method: 'rtls' | 'asds' | 'catch' | 'parachute' | 'none';
  outcome: 'landed' | 'lost' | 'not_attempted';
}

/** Instance overrides from `/visual` + recoveries. Missing ⇒ family defaults. */
export interface PlayerBinding {
  omittedBeats?: readonly AnimationBeatType[];
  extraBeats?: readonly AnimationBeat[];
  recovery?: readonly RecoveryOverride[];
}

export interface StagePose extends Pose {
  stageId: string;
  role: StageNode['role'];
  instance: number;
  drawOrder: number;
  plume: boolean;
}

export interface ResolvedPlay {
  durationMs: number;
  beats: AnimationBeat[];
  tracks: readonly KinematicTrack[];
  landings: readonly LandingTarget[];
  freezeT: number | null;
  sepT: number | null;
  returnStageIds: ReadonlySet<string>;
  /** Recoverable stages with a return profile we are not playing. */
  holdAtSepStageIds: ReadonlySet<string>;
  lostStageIds: ReadonlySet<string>;
  landingT: ReadonlyMap<string, number>;
}

export type PlayerStatus = 'idle' | 'playing' | 'frozen' | 'done';

export interface PlayerState {
  status: PlayerStatus;
  publicId: string | null;
  t: number;
  frozen: boolean;
  poses: readonly StagePose[];
  caption: string | null;
}

export interface PlayInput {
  launch: RailLaunch;
  spec: VehicleVisualSpec;
  binding?: PlayerBinding;
}

const IDLE: PlayerState = {
  status: 'idle',
  publicId: null,
  t: 0,
  frozen: false,
  poses: [],
  caption: null,
};

export function bindingFromStatus(status: string): PlayerBinding {
  if (
    status === 'failure' ||
    status === 'partial_failure' ||
    status === 'prelaunch_failure'
  ) {
    return { omittedBeats: ['boostback', 'entry', 'landing'] };
  }
  return {};
}

function beatT(
  beats: readonly AnimationBeat[],
  type: AnimationBeatType,
  stageId?: string,
): number | undefined {
  for (const beat of beats) {
    if (beat.type !== type) continue;
    if (stageId !== undefined && !beat.stageIds.includes(stageId)) continue;
    return beat.t;
  }
  return undefined;
}

function fallbackFailureT(
  status: string,
  beats: readonly AnimationBeat[],
): number | null {
  if (status === 'prelaunch_failure') return 0;
  if (status === 'failure') return 0.35;
  if (status === 'partial_failure') {
    let last = 0.8;
    for (const beat of beats) {
      if (beat.type === 'deploy' || beat.type === 'landing') break;
      last = beat.t;
    }
    return last;
  }
  return null;
}

function stageReturns(
  node: StageNode,
  landings: readonly LandingTarget[],
  binding: PlayerBinding,
): boolean {
  if (!node.recoverable) return false;
  const rec = binding.recovery?.find((row) => row.stageId === node.id);
  if (rec) {
    if (rec.method === 'none' || rec.outcome === 'not_attempted') return false;
    return true;
  }
  if (binding.omittedBeats?.includes('landing')) return false;
  return landings.some((row) => row.stageId === node.id);
}

export function resolvePlay(
  spec: VehicleVisualSpec,
  binding: PlayerBinding,
  status: string,
): ResolvedPlay {
  const landings = spec.animation.landings ?? [];
  const returnStageIds = new Set<string>();
  const holdAtSepStageIds = new Set<string>();
  const lostStageIds = new Set<string>();
  for (const node of spec.stageGraph) {
    if (stageReturns(node, landings, binding)) {
      returnStageIds.add(node.id);
    } else if (
      node.recoverable ||
      landings.some((row) => row.stageId === node.id)
    ) {
      // Expended booster: do not follow the unused return samples.
      holdAtSepStageIds.add(node.id);
    }
    const rec = binding.recovery?.find((row) => row.stageId === node.id);
    if (rec?.outcome === 'lost' && rec.method !== 'none') {
      lostStageIds.add(node.id);
    }
  }

  const omitted = new Set(binding.omittedBeats ?? []);
  if (returnStageIds.size === 0) {
    for (const type of RETURN_BEATS) omitted.add(type);
  }

  const beats: AnimationBeat[] = spec.animation.beats.filter(
    (beat) => !omitted.has(beat.type),
  );
  if (binding.extraBeats) {
    for (const beat of binding.extraBeats) beats.push(beat);
  }

  const explicitFail = beatT(beats, 'failure');
  const freezeT =
    explicitFail !== undefined
      ? explicitFail
      : fallbackFailureT(status, spec.animation.beats);

  if (freezeT !== null && explicitFail === undefined) {
    const core = spec.stageGraph[0];
    beats.push({
      t: freezeT,
      type: 'failure',
      stageIds: [core?.id ?? 'core'],
    });
  }
  beats.sort((a, b) => a.t - b.t);

  const landingT = new Map<string, number>();
  for (const beat of beats) {
    if (beat.type !== 'landing') continue;
    for (const id of beat.stageIds) {
      if (!landingT.has(id)) landingT.set(id, beat.t);
    }
  }

  return {
    durationMs: spec.animation.durationMs,
    beats,
    tracks: spec.animation.tracks,
    landings,
    freezeT,
    sepT: beatT(beats, 'sep') ?? null,
    returnStageIds,
    holdAtSepStageIds,
    lostStageIds,
    landingT,
  };
}

function sampleTForStage(
  stageId: string,
  t: number,
  resolved: ResolvedPlay,
): number {
  let sampleT = t;
  if (resolved.freezeT !== null && sampleT > resolved.freezeT) {
    sampleT = resolved.freezeT;
  }
  if (
    resolved.holdAtSepStageIds.has(stageId) &&
    resolved.sepT !== null &&
    sampleT > resolved.sepT
  ) {
    sampleT = resolved.sepT;
  }
  const landT = resolved.landingT.get(stageId);
  if (resolved.lostStageIds.has(stageId) && landT !== undefined) {
    sampleT = Math.min(sampleT, Math.max(0, landT - 1e-6));
  }
  return sampleT;
}

function plumeOn(
  resolved: ResolvedPlay,
  node: StageNode,
  t: number,
  frozen: boolean,
): boolean {
  if (frozen || t <= 0) return false;
  const start =
    beatT(resolved.beats, 'ignition', node.id) ??
    beatT(resolved.beats, 'second_ignition', node.id);
  // Only this stage's light-up beat — no fallback to another stage's ignition.
  if (start === undefined || t <= start) return false;
  const cutoff =
    beatT(resolved.beats, 'meco', node.id) ??
    beatT(resolved.beats, 'seco', node.id);
  if (cutoff !== undefined && t >= cutoff) return false;
  return true;
}

export function evaluatePlay(
  spec: VehicleVisualSpec,
  resolved: ResolvedPlay,
  t: number,
): { t: number; frozen: boolean; poses: StagePose[] } {
  const frozen = resolved.freezeT !== null && t >= resolved.freezeT;
  const clock = frozen && resolved.freezeT !== null ? resolved.freezeT : t;
  const poses: StagePose[] = [];
  const trackById = new Map(resolved.tracks.map((track) => [track.stageId, track]));

  for (const node of spec.stageGraph) {
    const track = trackById.get(node.id);
    if (!track) continue;
    const sampleT = sampleTForStage(node.id, clock, resolved);
    const pose = interpolateTrack(track, sampleT);
    const sepProgress =
      resolved.sepT !== null && clock >= resolved.sepT && node.sepDirection
        ? 1
        : 0;
    const mid = (node.count - 1) / 2;
    for (let instance = 0; instance < node.count; instance++) {
      const offset =
        sepProgress !== 0 && node.sepDirection
          ? instance - mid
          : 0;
      poses.push({
        stageId: node.id,
        role: node.role,
        instance,
        drawOrder: node.drawOrder,
        x: pose.x + (node.sepDirection?.x ?? 0) * offset * sepProgress,
        y: pose.y + (node.sepDirection?.y ?? 0) * offset * sepProgress,
        rotation: pose.rotation,
        visible: pose.visible,
        plume: plumeOn(resolved, node, clock, frozen),
      });
    }
  }

  poses.sort((a, b) => a.drawOrder - b.drawOrder || a.instance - b.instance);
  return { t: clock, frozen, poses };
}

interface Session {
  publicId: string;
  status: string;
  spec: VehicleVisualSpec;
  resolved: ResolvedPlay;
  elapsedMs: number;
}

function stateFromSession(session: Session): PlayerState {
  const duration = Math.max(1, session.resolved.durationMs);
  let t = session.elapsedMs / duration;
  let frozen = false;
  if (session.resolved.freezeT !== null && t >= session.resolved.freezeT) {
    t = session.resolved.freezeT;
    frozen = true;
  } else if (t >= 1) {
    t = 1;
  }
  const evaluated = evaluatePlay(session.spec, session.resolved, t);
  let status: PlayerStatus = 'playing';
  if (evaluated.frozen) status = 'frozen';
  else if (t >= 1) status = 'done';
  return {
    status,
    publicId: session.publicId,
    t: evaluated.t,
    frozen: evaluated.frozen,
    poses: evaluated.poses,
    caption: frozen ? factualCaption(session.status) : null,
  };
}

/** One prompted takeoff at a time. Greyed never starts the clock. */
export function createTakeoffPlayer() {
  let session: Session | null = null;

  const play = (input: PlayInput): PlayResult => {
    const gate = playLaunch(input.launch);
    if (!gate.ok) return gate;
    if (input.spec.animation.tracks.length === 0) {
      return { ok: false, reason: 'no_player' };
    }

    const binding = input.binding ?? bindingFromStatus(input.launch.status);
    session = {
      publicId: input.launch.publicId,
      status: input.launch.status,
      spec: input.spec,
      resolved: resolvePlay(input.spec, binding, input.launch.status),
      elapsedMs: 0,
    };
    return { ok: true, publicId: input.launch.publicId };
  };

  const stop = (): void => {
    session = null;
  };

  const tick = (dtMs: number): PlayerState => {
    if (!session) return IDLE;
    if (dtMs > 0) session.elapsedMs += dtMs;
    return stateFromSession(session);
  };

  const getState = (): PlayerState =>
    session ? stateFromSession(session) : IDLE;

  const getPlayingId = (): string | null => session?.publicId ?? null;

  return { play, stop, tick, getState, getPlayingId };
}

export type TakeoffPlayer = ReturnType<typeof createTakeoffPlayer>;
