/** Compact rail item. D01 uses dummy ids; later PRs bind index rows. */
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

/**
 * Host data hooks. D01 does not fetch — the rail is dummy sprites.
 * Signatures stay loose until contracts land.
 */
export interface MountTimelineOptions extends LayoutOptions {
  fetchIndex?: (query?: unknown) => Promise<unknown>;
  fetchTimeline?: (query?: unknown) => Promise<unknown>;
  fetchLaunch?: (id: string) => Promise<unknown>;
  fetchVisual?: (id: string) => Promise<unknown>;
  dummyCount?: number;
  background?: number;
}

export interface TimelineHandle {
  getScrollX(): number;
  setScrollX(x: number): void;
  getLayout(): TimelineLayout;
  destroy(): void;
}
