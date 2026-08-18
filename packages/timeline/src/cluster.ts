import { timeToX } from './layout.js';
import type {
  ClusterOptions,
  PlacedItem,
  RailMark,
  TimelineLayout,
  YearCluster,
} from './types.js';

export const DEFAULT_ITEM_WIDTH = 8;
export const DEFAULT_STACK_PITCH = 4;
export const DEFAULT_MAX_STACK_MARKS = 5;

export function utcYear(ms: number): number {
  return new Date(ms).getUTCFullYear();
}

/** Years that cannot fit side-by-side at `itemWidth` become a year-stack. */
export function clusterYears(
  layout: TimelineLayout,
  options: ClusterOptions = {},
): YearCluster[] {
  const itemWidth = options.itemWidth ?? DEFAULT_ITEM_WIDTH;
  const capacity = Math.max(1, Math.floor(layout.pixelsPerYear / itemWidth));

  const groups = new Map<number, PlacedItem[]>();
  for (const item of layout.items) {
    const year = utcYear(item.netMs);
    const list = groups.get(year);
    if (list) list.push(item);
    else groups.set(year, [item]);
  }

  const years = [...groups.keys()].sort((a, b) => a - b);
  const clusters: YearCluster[] = [];

  for (const year of years) {
    const items = groups.get(year) ?? [];
    clusters.push({
      year,
      count: items.length,
      x: timeToX(
        Date.UTC(year, 0, 1),
        layout.startMs,
        layout.pixelsPerYear,
        layout.padLeft,
      ),
      stacked: items.length > capacity,
      items,
    });
  }

  return clusters;
}

/**
 * Display list for the rail. Dense years emit a short stack + "2025 (400)".
 * Sorted by x so viewport culling can binary-search.
 */
export function railMarks(
  clusters: readonly YearCluster[],
  options: ClusterOptions = {},
): RailMark[] {
  const stackPitch = options.stackPitch ?? DEFAULT_STACK_PITCH;
  const maxStackMarks = options.maxStackMarks ?? DEFAULT_MAX_STACK_MARKS;
  const marks: RailMark[] = [];

  for (const cluster of clusters) {
    if (!cluster.stacked) {
      for (const item of cluster.items) {
        marks.push({
          id: item.id,
          x: item.x,
          y: 0,
          kind: 'item',
          year: cluster.year,
          count: 1,
        });
      }
      continue;
    }

    const n = Math.min(cluster.count, maxStackMarks);
    for (let i = 0; i < n; i += 1) {
      marks.push({
        id: `year-${cluster.year}-stack-${i}`,
        x: cluster.x,
        y: -i * stackPitch,
        kind: 'stack',
        year: cluster.year,
        count: cluster.count,
      });
    }
    marks.push({
      id: `year-${cluster.year}-label`,
      x: cluster.x,
      y: -n * stackPitch,
      kind: 'label',
      year: cluster.year,
      count: cluster.count,
      text: `${cluster.year} (${cluster.count})`,
    });
  }

  marks.sort((a, b) => a.x - b.x || a.y - b.y);
  return marks;
}
