import type { LayoutItem } from './types.js';

/** Evenly spaced placeholders. Prefer `loadSyntheticIndex` for the real rail. */
export function dummyItems(
  count: number,
  startMs: number,
  endMs: number,
): LayoutItem[] {
  if (count <= 0) return [];
  if (count === 1) return [{ id: 'dummy-0', netMs: startMs }];

  const span = endMs - startMs;
  const items: LayoutItem[] = [];
  for (let i = 0; i < count; i += 1) {
    items.push({
      id: `dummy-${i}`,
      netMs: startMs + (span * i) / (count - 1),
    });
  }
  return items;
}
