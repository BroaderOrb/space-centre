import type {
  LayoutItem,
  LayoutOptions,
  TimelineLayout,
  YearTick,
} from './types.js';

export const MS_PER_DAY = 24 * 60 * 60 * 1000;
/** Scale factor only. Tick dates are real Jan 1 UTC instants. */
export const MS_PER_MEAN_YEAR = 365.25 * MS_PER_DAY;

export const DEFAULT_START_MS = Date.UTC(1957, 0, 1);
export const DEFAULT_END_MS = Date.UTC(2028, 0, 1);
export const DEFAULT_PIXELS_PER_YEAR = 96;
export const DEFAULT_PAD_LEFT = 48;
export const DEFAULT_PAD_RIGHT = 48;

export function timeToX(
  ms: number,
  startMs: number,
  pixelsPerYear: number,
  padLeft = 0,
): number {
  return padLeft + ((ms - startMs) / MS_PER_MEAN_YEAR) * pixelsPerYear;
}

export function xToTime(
  x: number,
  startMs: number,
  pixelsPerYear: number,
  padLeft = 0,
): number {
  return startMs + ((x - padLeft) / pixelsPerYear) * MS_PER_MEAN_YEAR;
}

export function yearTicks(
  startMs: number,
  endMs: number,
  pixelsPerYear: number,
  padLeft = 0,
): YearTick[] {
  const firstYear = new Date(startMs).getUTCFullYear();
  const lastYear = new Date(endMs).getUTCFullYear();
  const ticks: YearTick[] = [];

  for (let year = firstYear; year <= lastYear; year += 1) {
    const ms = Date.UTC(year, 0, 1);
    if (ms < startMs || ms > endMs) continue;
    ticks.push({
      year,
      ms,
      x: timeToX(ms, startMs, pixelsPerYear, padLeft),
    });
  }

  return ticks;
}

/** Time-linear rail: x is proportional to UTC ms. Clustering is clusterYears. */
export function layoutTimeline(
  items: readonly LayoutItem[],
  options: LayoutOptions = {},
): TimelineLayout {
  const startMs = options.startMs ?? DEFAULT_START_MS;
  const endMs = options.endMs ?? DEFAULT_END_MS;
  const pixelsPerYear = options.pixelsPerYear ?? DEFAULT_PIXELS_PER_YEAR;
  const padLeft = options.padLeft ?? DEFAULT_PAD_LEFT;
  const padRight = options.padRight ?? DEFAULT_PAD_RIGHT;

  if (!(endMs > startMs)) {
    throw new Error('layoutTimeline: endMs must be greater than startMs');
  }
  if (!(pixelsPerYear > 0)) {
    throw new Error('layoutTimeline: pixelsPerYear must be positive');
  }

  return {
    startMs,
    endMs,
    pixelsPerYear,
    padLeft,
    padRight,
    contentWidth: timeToX(endMs, startMs, pixelsPerYear, padLeft) + padRight,
    items: items.map((item) => ({
      id: item.id,
      netMs: item.netMs,
      x: timeToX(item.netMs, startMs, pixelsPerYear, padLeft),
    })),
    ticks: yearTicks(startMs, endMs, pixelsPerYear, padLeft),
  };
}
