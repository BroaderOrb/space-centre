import type { LayoutItem, TimelineIndex } from './types.js';

/** Map a compact timeline index to layout items. Drops unparsable `net`s. */
export function itemsFromIndex(index: TimelineIndex): LayoutItem[] {
  const items: LayoutItem[] = [];
  for (const row of index.items) {
    const netMs = Date.parse(row.net);
    if (!Number.isFinite(netMs)) continue;
    items.push({ id: row.publicId, netMs });
  }
  return items;
}
