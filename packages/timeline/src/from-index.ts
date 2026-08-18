import { GENERIC_FAMILY_ID } from './visual.js';
import { isGreyedStatus } from './greyed.js';
import { defaultRailItems } from './rail.js';
import {
  DEFAULT_RAIL_FILTER,
  type LaunchDetail,
  type RailFilter,
  type RailLaunch,
  type SourceRef,
  type TimelineCard,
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

/** Overlay a windowed card onto the compact-index rail row. */
export function applyTimelineCard(
  launch: RailLaunch,
  card: TimelineCard,
): RailLaunch {
  const next: RailLaunch = {
    ...launch,
    name: card.name || launch.name,
    status: card.status || launch.status,
    greyed: card.greyed,
    familyId: card.vehicleFamily || launch.familyId,
    class: card.class || launch.class,
    featured: card.featured,
    net: card.net || launch.net,
    hasAnimation: card.hasAnimation,
  };
  if (card.lodAssetId !== undefined) next.lodAssetId = card.lodAssetId;
  return next;
}

export function applyLaunchDetail(
  launch: RailLaunch,
  detail: LaunchDetail,
): RailLaunch {
  return {
    ...launch,
    name: detail.name || launch.name,
    status: detail.status || launch.status,
    greyed: detail.greyed,
    class: detail.class || launch.class,
    featured: detail.featured,
    net: detail.net || launch.net,
  };
}
