import {
  DEFAULT_RAIL_FILTER,
  type RailFilter,
  type RailLaunch,
  type TimelineIndexRow,
} from './types.js';

/** Decision 13: default rail is `class=orbital` and does not OR `featured`. */
export function matchesRailFilter(
  row: Pick<TimelineIndexRow, 'class' | 'featured'>,
  filter: RailFilter = DEFAULT_RAIL_FILTER,
): boolean {
  if (row.class === filter.class) return true;
  return filter.includeFeatured && row.featured === true;
}

export function defaultRailItems(
  items: readonly RailLaunch[],
  filter: RailFilter = DEFAULT_RAIL_FILTER,
): RailLaunch[] {
  return items.filter((item) => matchesRailFilter(item, filter));
}
