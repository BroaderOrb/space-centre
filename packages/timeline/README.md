# @space-centre/timeline

Centrepiece library (not a deployable app). PixiJS virtualized rail + takeoff player.

Exports `mountTimeline(el, { fetchIndex, fetchTimeline, fetchLaunch, fetchVisual })`. Consumed by `apps/web`.

Develops against `packages/fixtures/synthetic` and `packages/visual-spec`. Does not import Researcher or Agent.

## D01 / D02 — virtualized rail

Time-linear scroller with viewport culling, an object pool, and year-stack clustering:

- `layoutTimeline` / `timeToX` / `yearTicks` — pure TS, unit-tested, no browser
- `clusterYears` / `railMarks` / `cullVisible` — density stacks + `[view − 2vw, view + 2vw]`
- `itemsFromIndex` — compact index (`packages/fixtures/synthetic/year-400.json`) → layout items
- `mountTimeline` — PixiJS v8 mount, pooled dummy sprites, year ticks, pointer-drag + wheel pan

Not in this package yet: fixture/LOD binding (D03), takeoff player (D04).

```ts
import {
  mountTimeline,
  layoutTimeline,
  itemsFromIndex,
  visibleRailMarks,
} from '@space-centre/timeline';

const handle = await mountTimeline(el, { items: itemsFromIndex(index) });
handle.setScrollX(400);

const layout = layoutTimeline(items, { startMs, endMs, pixelsPerYear: 96 });
const visible = visibleRailMarks(layout, scrollX, viewWidth);
```

Demo (after `pnpm --filter @space-centre/timeline build`): serve `packages/timeline` and open `demo/index.html`.
