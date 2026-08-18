import { cullVisible } from './cull.js';
import { parseTimelineIndex } from './fixtures.js';
import { isGreyedStatus } from './greyed.js';
import { MS_PER_DAY } from './layout.js';
import { DEFAULT_RAIL_FILTER } from './types.js';
import { GENERIC_FAMILY_ID } from './visual.js';
import type {
  LaunchDetail,
  RailFilter,
  RailLaunch,
  RailMark,
  SourceRef,
  TimelineCard,
  TimelineIndex,
  TimelinePage,
  TimelineWindowQuery,
} from './types.js';

/** Site v1 default (Decision 13). */
export const SITE_INDEX_QUERY: RailFilter = {
  class: 'orbital',
  includeFeatured: false,
};

/** Max page size. Dense years exceed one page; follow `nextCursor`. */
export const TIMELINE_PAGE_LIMIT = 200;

/** Viewport safety cap: 24 × 200 covers an unstacked rail, not the catalog. */
export const MAX_TIMELINE_PAGES = 24;

export interface TimelineClientOptions {
  /** Empty string is same-origin `/v1`. */
  baseUrl?: string;
  fetch?: typeof globalThis.fetch;
}

export interface TimelineClient {
  fetchIndex: (filter?: RailFilter) => Promise<TimelineIndex>;
  fetchTimeline: (query: TimelineWindowQuery) => Promise<TimelinePage>;
  fetchWindow: (query: TimelineWindowQuery) => Promise<TimelineWindowResult>;
  fetchLaunch: (id: string) => Promise<LaunchDetail>;
  fetchSources: (id: string) => Promise<SourceRef[]>;
  fetchVisual: (id: string) => Promise<unknown>;
}

export interface TimelineWindowResult {
  items: TimelineCard[];
  /**
   * Exclusive ISO date covered when `complete`.
   * When incomplete, the UTC date of the last `net` — that day is not covered.
   */
  coveredTo: string;
  complete: boolean;
  /** Opaque cursor to resume after a page-cap stop. */
  resumeCursor?: string;
}

export interface DateRange {
  from: string;
  to: string;
}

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

export function isoDateUtc(ms: number): string {
  const d = new Date(ms);
  if (!Number.isFinite(d.getTime())) {
    throw new Error('isoDateUtc: invalid time');
  }
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Exclusive `to` for `GET /v1/timeline` (ISO date). */
export function exclusiveToDate(ms: number): string {
  return isoDateUtc(ms + MS_PER_DAY);
}

export function utcDateMs(isoDate: string): number {
  return Date.parse(`${isoDate}T00:00:00Z`);
}

export function parseTimelineCard(raw: unknown): TimelineCard | null {
  if (!raw || typeof raw !== 'object') return null;
  const rec = raw as Record<string, unknown>;
  if (typeof rec.publicId !== 'string' || typeof rec.net !== 'string') {
    return null;
  }
  const status = optionalString(rec, 'status') ?? '';
  const card: TimelineCard = {
    publicId: rec.publicId,
    net: rec.net,
    netPrecision: optionalString(rec, 'netPrecision') ?? '',
    name: optionalString(rec, 'name') ?? rec.publicId,
    vehicleFamily:
      optionalString(rec, 'vehicleFamily') ??
      optionalString(rec, 'familyId') ??
      GENERIC_FAMILY_ID,
    status,
    greyed:
      rec.greyed === true ||
      (rec.greyed !== false && isGreyedStatus(status)),
    featured: rec.featured === true,
    hasAnimation: rec.hasAnimation === true,
    class: optionalString(rec, 'class') ?? '',
  };
  const lodAssetId = optionalString(rec, 'lodAssetId');
  if (lodAssetId !== undefined) card.lodAssetId = lodAssetId;
  return card;
}

export function parseTimelinePage(data: unknown): TimelinePage {
  const rec = asRecord(data, 'timeline page');
  if (!Array.isArray(rec.items)) {
    throw new Error('timeline page items must be an array');
  }
  const items: TimelineCard[] = [];
  for (const raw of rec.items) {
    const card = parseTimelineCard(raw);
    if (card) items.push(card);
  }
  const page: TimelinePage = {
    items,
    from: optionalString(rec, 'from') ?? '',
    to: optionalString(rec, 'to') ?? '',
  };
  const nextCursor = optionalString(rec, 'nextCursor');
  if (nextCursor !== undefined && nextCursor.length > 0) {
    page.nextCursor = nextCursor;
  }
  return page;
}

export function parseLaunchDetail(data: unknown): LaunchDetail {
  const rec = asRecord(data, 'launch');
  const publicId =
    optionalString(rec, 'publicId') ?? optionalString(rec, 'public_id');
  if (!publicId) {
    throw new Error('launch public_id is required');
  }
  const status = optionalString(rec, 'status') ?? '';
  const detail: LaunchDetail = {
    id: optionalString(rec, 'id') ?? publicId,
    publicId,
    name: optionalString(rec, 'name') ?? publicId,
    net: optionalString(rec, 'net') ?? '',
    status,
    greyed:
      rec.greyed === true ||
      (rec.greyed !== false && isGreyedStatus(status)),
    class: optionalString(rec, 'class') ?? '',
    featured: rec.featured === true,
  };
  const redirectTo = optionalString(rec, 'redirectTo');
  if (redirectTo !== undefined && redirectTo.length > 0) {
    detail.redirectTo = redirectTo;
  }
  return detail;
}

export function parseLaunchSources(data: unknown): SourceRef[] {
  const rec = asRecord(data, 'launch sources');
  if (!Array.isArray(rec.items)) return [];
  const sources: SourceRef[] = [];
  for (const entry of rec.items) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    if (typeof row.title !== 'string' || typeof row.url !== 'string') continue;
    sources.push({ title: row.title, url: row.url });
  }
  return sources;
}

function withCursor(
  query: TimelineWindowQuery,
  cursor: string | undefined,
): TimelineWindowQuery {
  const next: TimelineWindowQuery = {
    from: query.from,
    to: query.to,
  };
  if (query.limit !== undefined) next.limit = query.limit;
  if (query.class !== undefined) next.class = query.class;
  if (query.includeFeatured !== undefined) {
    next.includeFeatured = query.includeFeatured;
  }
  if (cursor !== undefined) next.cursor = cursor;
  return next;
}

/**
 * Follow opaque `nextCursor` until `to` is covered or the cursor is absent.
 * Clients must not parse the cursor and must never send `offset`.
 */
export async function collectTimelineWindow(
  fetchPage: (query: TimelineWindowQuery) => Promise<TimelinePage>,
  query: TimelineWindowQuery,
): Promise<TimelineWindowResult> {
  const seen = new Set<string>();
  const items: TimelineCard[] = [];
  // Resume from the caller's cursor; do not restart the same day at offset 0.
  let cursor = query.cursor;
  const toMs = utcDateMs(query.to);
  let lastMs = Number.NaN;

  for (let page = 0; page < MAX_TIMELINE_PAGES; page += 1) {
    const result = await fetchPage(withCursor(query, cursor));
    for (const card of result.items) {
      if (seen.has(card.publicId)) continue;
      seen.add(card.publicId);
      items.push(card);
      const netMs = Date.parse(card.net);
      if (Number.isFinite(netMs)) lastMs = netMs;
    }

    const next = result.nextCursor;
    if (!next) {
      return { items, coveredTo: query.to, complete: true };
    }
    // `to` is exclusive; a row at or past it means this window is done.
    if (Number.isFinite(lastMs) && Number.isFinite(toMs) && lastMs >= toMs) {
      return { items, coveredTo: query.to, complete: true };
    }
    cursor = next;
  }

  const incomplete: TimelineWindowResult = {
    items,
    // Last calendar day still has unread rows; do not mark it covered.
    coveredTo: Number.isFinite(lastMs) ? isoDateUtc(lastMs) : query.from,
    complete: false,
  };
  if (cursor !== undefined) incomplete.resumeCursor = cursor;
  return incomplete;
}

/**
 * Merge losers return 200 + `redirectTo` so `fetch` cannot drop the body.
 * Follow one hop; ignore `redirectTo` when we already have the survivor.
 */
export async function followLaunchRedirect(
  fetchLaunch: (id: string) => Promise<LaunchDetail>,
  id: string,
): Promise<LaunchDetail> {
  const first = await fetchLaunch(id);
  const hop = first.redirectTo;
  if (!hop || hop === id || hop === first.publicId) {
    return first;
  }
  const second = await fetchLaunch(hop);
  if (second.redirectTo) return second;
  return { ...second, redirectTo: hop };
}

export function mergeDateRanges(ranges: readonly DateRange[]): DateRange[] {
  const spans = ranges
    .map((range) => ({ from: utcDateMs(range.from), to: utcDateMs(range.to) }))
    .filter(
      (span) =>
        Number.isFinite(span.from) &&
        Number.isFinite(span.to) &&
        span.to > span.from,
    )
    .sort((a, b) => a.from - b.from);

  const out: { from: number; to: number }[] = [];
  for (const span of spans) {
    const last = out[out.length - 1];
    if (last && span.from <= last.to) {
      last.to = Math.max(last.to, span.to);
    } else {
      out.push({ from: span.from, to: span.to });
    }
  }
  return out.map((span) => ({
    from: isoDateUtc(span.from),
    to: isoDateUtc(span.to),
  }));
}

export function rangeCovered(
  covered: readonly DateRange[],
  from: string,
  to: string,
): boolean {
  const start = utcDateMs(from);
  const end = utcDateMs(to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return true;
  }
  for (const span of mergeDateRanges(covered)) {
    if (utcDateMs(span.from) <= start && utcDateMs(span.to) >= end) {
      return true;
    }
  }
  return false;
}

/**
 * Date window for visible *item* marks only.
 * Stacked years stay on the compact index until they explode.
 */
export function visibleItemWindow(
  marks: readonly RailMark[],
  launches: ReadonlyMap<string, RailLaunch>,
  viewLeft: number,
  viewWidth: number,
): DateRange | null {
  const visible = cullVisible(marks, viewLeft, viewWidth);
  let minMs = Infinity;
  let maxMs = -Infinity;
  for (const mark of visible) {
    if (mark.kind !== 'item') continue;
    const launch = launches.get(mark.id);
    if (!launch) continue;
    if (launch.netMs < minMs) minMs = launch.netMs;
    if (launch.netMs > maxMs) maxMs = launch.netMs;
  }
  if (!Number.isFinite(minMs) || !Number.isFinite(maxMs)) return null;
  const from = isoDateUtc(minMs);
  let to = exclusiveToDate(maxMs);
  if (to <= from) to = exclusiveToDate(minMs);
  return { from, to };
}

function joinUrl(baseUrl: string, path: string): string {
  const root = baseUrl.replace(/\/$/, '');
  return `${root}${path}`;
}

function railParams(filter: RailFilter): URLSearchParams {
  return new URLSearchParams({
    class: filter.class,
    includeFeatured: filter.includeFeatured ? 'true' : 'false',
  });
}

export function timelineIndexUrl(
  baseUrl: string,
  filter: RailFilter = SITE_INDEX_QUERY,
): string {
  return `${joinUrl(baseUrl, '/v1/timeline/index')}?${railParams(filter)}`;
}

export function timelinePageUrl(
  baseUrl: string,
  query: TimelineWindowQuery,
): string {
  const params = new URLSearchParams({
    from: query.from,
    to: query.to,
    limit: String(query.limit ?? TIMELINE_PAGE_LIMIT),
  });
  if (query.cursor) params.set('cursor', query.cursor);
  if (query.class) params.set('class', query.class);
  if (query.includeFeatured !== undefined) {
    params.set('includeFeatured', query.includeFeatured ? 'true' : 'false');
  }
  return `${joinUrl(baseUrl, '/v1/timeline')}?${params}`;
}

export function launchUrl(baseUrl: string, id: string): string {
  return `${joinUrl(baseUrl, '/v1/launches')}/${encodeURIComponent(id)}`;
}

async function getJson(
  fetchFn: typeof globalThis.fetch,
  url: string,
): Promise<unknown> {
  const res = await fetchFn(url);
  if (!res.ok) {
    const path = url.split('?')[0] ?? url;
    throw new Error(`GET ${path} failed: ${res.status}`);
  }
  return res.json();
}

/** Same-origin public GETs. Never the fat catalog list. */
export function createTimelineClient(
  options: TimelineClientOptions = {},
): TimelineClient {
  const baseUrl = options.baseUrl ?? '';
  const fetchFn = options.fetch ?? globalThis.fetch.bind(globalThis);

  const fetchTimeline = async (
    query: TimelineWindowQuery,
  ): Promise<TimelinePage> => {
    return parseTimelinePage(
      await getJson(fetchFn, timelinePageUrl(baseUrl, query)),
    );
  };

  const getLaunch = async (id: string): Promise<LaunchDetail> => {
    return parseLaunchDetail(await getJson(fetchFn, launchUrl(baseUrl, id)));
  };

  return {
    fetchIndex: async (filter: RailFilter = DEFAULT_RAIL_FILTER) => {
      return parseTimelineIndex(
        await getJson(fetchFn, timelineIndexUrl(baseUrl, filter)),
      );
    },
    fetchTimeline,
    fetchWindow: (query) => collectTimelineWindow(fetchTimeline, query),
    fetchLaunch: getLaunch,
    fetchSources: async (id) => {
      return parseLaunchSources(
        await getJson(fetchFn, `${launchUrl(baseUrl, id)}/sources`),
      );
    },
    fetchVisual: (id) => getJson(fetchFn, `${launchUrl(baseUrl, id)}/visual`),
  };
}
