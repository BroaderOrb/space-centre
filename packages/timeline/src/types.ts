import type { FamiliesMap } from '@space-centre/visual-spec';

/** Compact rail item. Dummy ids or index `publicId`s. */
export interface LayoutItem {
  id: string;
  netMs: number;
}

/** Primary-source row on a scheduled card. Fixture rows may omit these. */
export interface SourceRef {
  title: string;
  url: string;
}

/**
 * Index row bound for the rail. `id` is `publicId`.
 * `familyId` is `_generic` until a family file exists.
 */
export interface RailLaunch extends LayoutItem {
  publicId: string;
  net: string;
  familyId: string;
  name: string;
  status: string;
  greyed: boolean;
  class: string;
  featured: boolean;
  sources: readonly SourceRef[];
}

/** Site v1 default: orbital only, never OR `featured` (Decision 13). */
export interface RailFilter {
  class: string;
  includeFeatured: boolean;
}

export const DEFAULT_RAIL_FILTER: RailFilter = {
  class: 'orbital',
  includeFeatured: false,
};

/** Focus card: scheduled, scrubbed, or factual failure caption. */
export interface LaunchCard {
  publicId: string;
  name: string;
  net: string;
  vehicleFamily: string;
  status: string;
  greyed: boolean;
  /** Factual line only (`Scheduled.`, `Failure.`). Never a headline. */
  caption: string;
  sources: readonly SourceRef[];
}

/** Greyed click / Space payload — never a takeoff (Decision 22). */
export type ScheduledCard = LaunchCard & { greyed: true };

export type PlayRefusal = 'greyed' | 'not_found' | 'no_player' | 'not_playable';

export type PlayResult =
  | { ok: true; publicId: string }
  | { ok: false; reason: PlayRefusal; card?: LaunchCard };

export interface LayoutOptions {
  startMs?: number;
  endMs?: number;
  pixelsPerYear?: number;
  padLeft?: number;
  padRight?: number;
}

export interface PlacedItem {
  id: string;
  netMs: number;
  x: number;
}

export interface YearTick {
  year: number;
  ms: number;
  x: number;
}

export interface TimelineLayout {
  startMs: number;
  endMs: number;
  pixelsPerYear: number;
  padLeft: number;
  padRight: number;
  contentWidth: number;
  items: PlacedItem[];
  ticks: YearTick[];
}

/** Compact `GET /v1/timeline/index` row (and the synthetic fixture). */
export interface TimelineIndexRow {
  publicId: string;
  net: string;
  netPrecision?: string;
  name?: string;
  vehicleFamily?: string;
  /** Index payload alias; fixtures use `vehicleFamily`. */
  familyId?: string;
  status?: string;
  greyed?: boolean;
  class?: string;
  featured?: boolean;
  sources?: SourceRef[];
}

export interface TimelineIndex {
  generatedAt?: string;
  count: number;
  items: TimelineIndexRow[];
}

export interface ClusterOptions {
  /** Horizontal space one unstacked mark occupies. Dense years stack. */
  itemWidth?: number;
  stackPitch?: number;
  maxStackMarks?: number;
}

export interface YearCluster {
  year: number;
  count: number;
  /** Year-start x (aligns with the honest tick). */
  x: number;
  stacked: boolean;
  items: PlacedItem[];
}

export type RailMarkKind = 'item' | 'stack' | 'label';

/** Culled drawable. Stacked years emit a few marks + a count label. */
export interface RailMark {
  id: string;
  x: number;
  y: number;
  kind: RailMarkKind;
  year: number;
  count: number;
  text?: string;
}

/**
 * Host data hooks. Fetch signatures stay loose until D06.
 * Pass `index` (synthetic / live) or `items`; otherwise dummy sprites.
 */
export interface MountTimelineOptions extends LayoutOptions {
  fetchIndex?: (query?: unknown) => Promise<unknown>;
  fetchTimeline?: (query?: unknown) => Promise<unknown>;
  fetchLaunch?: (id: string) => Promise<unknown>;
  fetchVisual?: (id: string) => Promise<unknown>;
  /** Compact index. Default-rail filtered unless `railFilter` is passed. */
  index?: TimelineIndex;
  railFilter?: RailFilter;
  /** visual-spec `FamiliesMap` (`gen/families.json`). Missing family → `_generic`. */
  families?: FamiliesMap;
  /**
   * Prefix replacing `/assets/visual` so a static demo can load
   * `packages/visual-spec/assets`. Production leaves this unset.
   */
  assetBase?: string;
  onSelect?: (card: LaunchCard | null) => void;
  showCardOverlay?: boolean;
  items?: readonly LayoutItem[];
  dummyCount?: number;
  background?: number;
}

export interface TimelineHandle {
  getScrollX(): number;
  setScrollX(x: number): void;
  getLayout(): TimelineLayout;
  getSelection(): LaunchCard | null;
  getPlayingId(): string | null;
  /** Greyed ⇒ no-op + scheduled card. One takeoff at a time. */
  play(id?: string): PlayResult;
  stopPlay(): void;
  destroy(): void;
}
