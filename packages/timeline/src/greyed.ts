import type {
  LaunchCard,
  PlayResult,
  RailLaunch,
  ScheduledCard,
} from './types.js';

const GREYED_STATUSES = new Set(['scheduled', 'tbd', 'go', 'hold']);
const UNPLAYABLE_STATUSES = new Set(['scrubbed', 'cancelled']);

export function isGreyedStatus(status: string | undefined): boolean {
  return status !== undefined && GREYED_STATUSES.has(status);
}

export function isUnplayableStatus(status: string | undefined): boolean {
  return status !== undefined && UNPLAYABLE_STATUSES.has(status);
}

/** Decision 22: greyed vehicles never take off. */
export function canTakeoff(item: Pick<RailLaunch, 'greyed' | 'status'>): boolean {
  return item.greyed !== true && !isUnplayableStatus(item.status);
}

/** Factual status line only — no headlines (design/failure-depiction.md). */
export function factualCaption(status: string): string {
  switch (status) {
    case 'failure':
      return 'Failure.';
    case 'partial_failure':
      return 'Partial failure.';
    case 'prelaunch_failure':
      return 'Prelaunch failure.';
    case 'scheduled':
      return 'Scheduled.';
    case 'tbd':
      return 'TBD.';
    case 'go':
      return 'Go.';
    case 'hold':
      return 'Hold.';
    case 'scrubbed':
      return 'Scrubbed.';
    case 'cancelled':
      return 'Cancelled.';
    case 'success':
      return 'Success.';
    case 'in_flight':
      return 'In flight.';
    default:
      return status.length > 0 ? `${status}.` : '';
  }
}

export function launchCard(item: RailLaunch, greyed: boolean): LaunchCard {
  return {
    publicId: item.publicId,
    name: item.name,
    net: item.net,
    vehicleFamily: item.familyId,
    status: item.status,
    greyed,
    caption: factualCaption(item.status),
    sources: item.sources,
  };
}

export function scheduledCard(item: RailLaunch): ScheduledCard {
  return { ...launchCard(item, true), greyed: true };
}

export function statusCard(item: RailLaunch): LaunchCard {
  return launchCard(item, item.greyed);
}

/**
 * Prompted takeoff gate. Greyed is always a no-op + scheduled card.
 * scrubbed/cancelled: card only, never a clock.
 */
export function playLaunch(item: RailLaunch | undefined): PlayResult {
  if (!item) return { ok: false, reason: 'not_found' };
  if (item.greyed) {
    return { ok: false, reason: 'greyed', card: scheduledCard(item) };
  }
  if (isUnplayableStatus(item.status)) {
    return { ok: false, reason: 'not_playable', card: statusCard(item) };
  }
  return { ok: true, publicId: item.publicId };
}
