import { railItemsFromIndex } from './from-index.js';
import {
  DEFAULT_RAIL_FILTER,
  type RailFilter,
  type RailLaunch,
  type SourceRef,
  type TimelineIndex,
  type TimelineIndexRow,
} from './types.js';

function asRecord(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  return value as Record<string, unknown>;
}

function optionalString(
  rec: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = rec[key];
  return typeof value === 'string' ? value : undefined;
}

function parseSources(value: unknown): SourceRef[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const sources: SourceRef[] = [];
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    if (typeof rec.title !== 'string' || typeof rec.url !== 'string') continue;
    sources.push({ title: rec.title, url: rec.url });
  }
  return sources;
}

function parseIndexRow(raw: unknown): TimelineIndexRow | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.publicId !== 'string' || typeof rec.net !== 'string') {
    return null;
  }

  const row: TimelineIndexRow = {
    publicId: rec.publicId,
    net: rec.net,
  };

  const netPrecision = optionalString(rec, 'netPrecision');
  if (netPrecision !== undefined) row.netPrecision = netPrecision;
  const name = optionalString(rec, 'name');
  if (name !== undefined) row.name = name;
  const vehicleFamily = optionalString(rec, 'vehicleFamily');
  if (vehicleFamily !== undefined) row.vehicleFamily = vehicleFamily;
  const familyId = optionalString(rec, 'familyId');
  if (familyId !== undefined) row.familyId = familyId;
  const status = optionalString(rec, 'status');
  if (status !== undefined) row.status = status;
  if (typeof rec.greyed === 'boolean') row.greyed = rec.greyed;
  const launchClass = optionalString(rec, 'class');
  if (launchClass !== undefined) row.class = launchClass;
  if (typeof rec.featured === 'boolean') row.featured = rec.featured;
  const sources = parseSources(rec.sources);
  if (sources !== undefined) row.sources = sources;

  return row;
}

/** Validate a synthetic (or live) compact index envelope. */
export function parseTimelineIndex(data: unknown): TimelineIndex {
  const rec = asRecord(data, 'timeline index');
  if (!Array.isArray(rec.items)) {
    throw new Error('timeline index items must be an array');
  }

  const items: TimelineIndexRow[] = [];
  for (const raw of rec.items) {
    const row = parseIndexRow(raw);
    if (row) items.push(row);
  }

  const index: TimelineIndex = {
    count: typeof rec.count === 'number' ? rec.count : items.length,
    items,
  };
  const generatedAt = optionalString(rec, 'generatedAt');
  if (generatedAt !== undefined) index.generatedAt = generatedAt;
  return index;
}

/**
 * Fixture loader: parse `packages/fixtures/synthetic/*.json` and keep
 * the default rail (orbital, `includeFeatured=false`).
 */
export function loadSyntheticIndex(
  data: unknown,
  filter: RailFilter = DEFAULT_RAIL_FILTER,
): RailLaunch[] {
  return railItemsFromIndex(parseTimelineIndex(data), filter);
}
