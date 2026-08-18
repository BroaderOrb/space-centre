import {
  isoDateUtc,
  mergeDateRanges,
  rangeCovered,
  TIMELINE_PAGE_LIMIT,
  utcDateMs,
  type DateRange,
  type TimelineWindowResult,
} from './client.js';
import type { TimelineWindowQuery } from './types.js';

export const HYDRATE_RETRY_MS = 1500;

export interface HydrateState {
  covered: DateRange[];
  resumeFrom?: string;
  resumeCursor?: string;
}

/** Uncovered tail of `visible`. Incomplete last-day leftovers stay in the tail. */
export function remainingWindow(
  visible: DateRange,
  covered: readonly DateRange[],
): DateRange | null {
  if (rangeCovered(covered, visible.from, visible.to)) return null;
  let fromMs = utcDateMs(visible.from);
  const toMs = utcDateMs(visible.to);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) {
    return null;
  }
  for (const span of mergeDateRanges(covered)) {
    const start = utcDateMs(span.from);
    const end = utcDateMs(span.to);
    if (start <= fromMs && end > fromMs) fromMs = end;
  }
  if (fromMs >= toMs) return null;
  return { from: isoDateUtc(fromMs), to: visible.to };
}

export function recordHydrateCoverage(
  requested: DateRange,
  result: TimelineWindowResult,
): DateRange | null {
  if (result.complete) {
    return { from: requested.from, to: requested.to };
  }
  // Last net day is not fully covered when the page cap fired.
  if (result.coveredTo > requested.from) {
    return { from: requested.from, to: result.coveredTo };
  }
  return null;
}

export function beginHydrate(
  visible: DateRange,
  state: HydrateState,
): TimelineWindowQuery | null {
  const remaining = remainingWindow(visible, state.covered);
  if (!remaining) return null;
  const query: TimelineWindowQuery = {
    from: remaining.from,
    to: remaining.to,
    limit: TIMELINE_PAGE_LIMIT,
  };
  if (
    state.resumeCursor !== undefined &&
    state.resumeFrom === remaining.from
  ) {
    query.cursor = state.resumeCursor;
  }
  return query;
}

export function finishHydrate(
  state: HydrateState,
  requested: DateRange,
  result: TimelineWindowResult,
): HydrateState {
  const span = recordHydrateCoverage(requested, result);
  const covered = span ? [...state.covered, span] : state.covered.slice();
  if (result.complete) {
    return { covered };
  }
  const next: HydrateState = { covered, resumeFrom: result.coveredTo };
  if (result.resumeCursor !== undefined) {
    next.resumeCursor = result.resumeCursor;
  }
  return next;
}