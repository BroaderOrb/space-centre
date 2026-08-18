import { GENERIC_FAMILY_ID } from './visual.js';
import { isGreyedStatus } from './greyed.js';
import { defaultRailItems } from './rail.js';
import {
  DEFAULT_RAIL_FILTER,
  type RailFilter,
  type RailLaunch,
  type SourceRef,
  type TimelineIndex,
  type TimelineIndexRow,
} from './types.js';

function rowSources(row: TimelineIndexRow): SourceRef[] {
  return row.sources ? row.sources.slice() : [];
}

function rowToLaunch(row: TimelineIndexRow, netMs: number): RailLaunch {
  const familyId = row.vehicleFamily ?? row.familyId ?? GENERIC_FAMILY_ID;
  const greyed =
    row.greyed === true || (row.greyed !== false && isGreyedStatus(row.status));
  return {
    id: row.publicId,
    publicId: row.publicId,
    netMs,
    net: row.net,
    familyId,
    name: row.name ?? row.publicId,
    status: row.status ?? '',
    greyed,
    class: row.class ?? '',
    featured: row.featured === true,
    sources: rowSources(row),
  };
}

/** Map a compact timeline index to rail launches. Drops unparsable `net`s. */
export function itemsFromIndex(index: TimelineIndex): RailLaunch[] {
  const items: RailLaunch[] = [];
  for (const row of index.items) {
    const netMs = Date.parse(row.net);
    if (!Number.isFinite(netMs)) continue;
    items.push(rowToLaunch(row, netMs));
  }
  return items;
}

/** Layout items for the centrepiece rail (orbital only unless `filter` says otherwise). */
export function railItemsFromIndex(
  index: TimelineIndex,
  filter: RailFilter = DEFAULT_RAIL_FILTER,
): RailLaunch[] {
  return defaultRailItems(itemsFromIndex(index), filter);
}
