/** Compact rail item. Dummy ids or index `publicId`s. */
export interface LayoutItem {
  id: string;
  netMs: number;
}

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
  status?: string;
  greyed?: boolean;
  class?: string;
  featured?: boolean;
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
 * Pass `items` from a local index; otherwise dummy sprites.
 */
export interface MountTimelineOptions extends LayoutOptions {
  fetchIndex?: (query?: unknown) => Promise<unknown>;
  fetchTimeline?: (query?: unknown) => Promise<unknown>;
  fetchLaunch?: (id: string) => Promise<unknown>;
  fetchVisual?: (id: string) => Promise<unknown>;
  items?: readonly LayoutItem[];
  dummyCount?: number;
  background?: number;
}

export interface TimelineHandle {
  getScrollX(): number;
  setScrollX(x: number): void;
  getLayout(): TimelineLayout;
  destroy(): void;
}
