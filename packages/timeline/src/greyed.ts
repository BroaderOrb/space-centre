import type {
  PlayResult,
  RailLaunch,
  ScheduledCard,
} from './types.js';

const GREYED_STATUSES = new Set(['scheduled', 'tbd', 'go', 'hold']);

export function isGreyedStatus(status: string | undefined): boolean {
  return status !== undefined && GREYED_STATUSES.has(status);
}

/** Decision 22: greyed vehicles never take off. */
export function canTakeoff(item: Pick<RailLaunch, 'greyed'>): boolean {
  return item.greyed !== true;
}

export function scheduledCard(item: RailLaunch): ScheduledCard {
  return {
    publicId: item.publicId,
    name: item.name,
    net: item.net,
    vehicleFamily: item.familyId,
    status: item.status,
    greyed: true,
    sources: item.sources,
  };
}

/**
 * Prompted takeoff. Greyed is always a no-op + scheduled card.
 * Flown takeoff is D04 — this PR only refuses.
 */
export function playLaunch(item: RailLaunch | undefined): PlayResult {
  if (!item) return { ok: false, reason: 'not_found' };
  if (!canTakeoff(item)) {
    return { ok: false, reason: 'greyed', card: scheduledCard(item) };
  }
  return { ok: false, reason: 'no_player' };
}
