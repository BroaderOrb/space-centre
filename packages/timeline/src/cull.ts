import { clusterYears, railMarks } from './cluster.js';
import type { ClusterOptions, RailMark, TimelineLayout } from './types.js';

/** On-screen plus this many viewports on each side. */
export const DEFAULT_OVERSCAN_VIEWPORTS = 2;

export function cullRange(
  viewLeft: number,
  viewWidth: number,
  overscanViewports = DEFAULT_OVERSCAN_VIEWPORTS,
): { left: number; right: number } {
  const pad = overscanViewports * Math.max(0, viewWidth);
  return { left: viewLeft - pad, right: viewLeft + viewWidth + pad };
}

function lowerBound<T extends { x: number }>(
  items: readonly T[],
  target: number,
): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const x = items[mid]?.x ?? 0;
    if (x < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function upperBound<T extends { x: number }>(
  items: readonly T[],
  target: number,
): number {
  let lo = 0;
  let hi = items.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    const x = items[mid]?.x ?? 0;
    if (x <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Items whose x is in `[viewLeft - 2vw, viewRight + 2vw]`.
 * `items` must be sorted by x (railMarks already is).
 */
export function cullVisible<T extends { x: number }>(
  items: readonly T[],
  viewLeft: number,
  viewWidth: number,
  overscanViewports = DEFAULT_OVERSCAN_VIEWPORTS,
): T[] {
  if (items.length === 0 || viewWidth < 0) return [];
  const { left, right } = cullRange(viewLeft, viewWidth, overscanViewports);
  if (right < left) return [];
  return items.slice(lowerBound(items, left), upperBound(items, right));
}

/** Layout → year-stack marks → viewport window. No display objects. */
export function visibleRailMarks(
  layout: TimelineLayout,
  viewLeft: number,
  viewWidth: number,
  clusterOptions: ClusterOptions = {},
  overscanViewports = DEFAULT_OVERSCAN_VIEWPORTS,
): RailMark[] {
  return cullVisible(
    railMarks(clusterYears(layout, clusterOptions), clusterOptions),
    viewLeft,
    viewWidth,
    overscanViewports,
  );
}
