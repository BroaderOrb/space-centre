# @space-centre/timeline

Centrepiece library (not a deployable app). PixiJS virtualized rail + takeoff player.

Exports `mountTimeline(el, { fetchIndex, fetchTimeline, fetchLaunch, fetchVisual })` and `createTimelineClient`. Consumed by `apps/web`.

Develops against `packages/fixtures/synthetic` and `packages/visual-spec`. Does not import Researcher or Agent.

## D01 / D02 — virtualized rail

Time-linear scroller with viewport culling, an object pool, and year-stack clustering:

- `layoutTimeline` / `timeToX` / `yearTicks` — pure TS, unit-tested, no browser
- `clusterYears` / `railMarks` / `cullVisible` — density stacks + `[view − 2vw, view + 2vw]`
- `itemsFromIndex` — compact index (`packages/fixtures/synthetic/year-400.json`) → layout items
- `mountTimeline` — PixiJS v8 mount, pooled sprites, year ticks, pointer-drag + wheel pan

## D03 — synthetics + LOD + AssetRef

- `parseTimelineIndex` / `loadSyntheticIndex` — fixture loader for `packages/fixtures/synthetic`
- Default rail is `class=orbital`, `includeFeatured=false` (Decision 13)
- LOD swap `glyph` → `silhouette` → `detailed` from visual-spec `AssetRef`
- Asset bytes resolve at `/assets/visual/{familyId}/{lod}.svg` (`_generic` for synthetics)
- Greyed future: desaturated, **no takeoff**. Click / `Space` / `play()` shows the scheduled card + sources (Decision 22)

Not in this package yet: takeoff player (D04).

## D06 — live index + windowed cards

`createTimelineClient({ baseUrl })` talks same-origin `/v1`. Fetch the compact index once, hydrate visible item marks via `GET /v1/timeline`, follow opaque `nextCursor` until `to` is covered, follow merge `redirectTo` one hop on 200. Never `GET /v1/launches` catalog. Fixture mode does not construct a client.

```ts
import {
  mountTimeline,
  loadSyntheticIndex,
  parseTimelineIndex,
  parseFamiliesMap,
  railItemsFromIndex,
} from '@space-centre/timeline';

const index = parseTimelineIndex(launches50Json);
const items = loadSyntheticIndex(launches50Json); // orbital rail
const handle = await mountTimeline(el, {
  index,
  families: parseFamiliesMap(familiesJson),
});
handle.play('sc-synth-20260915-synth-47'); // greyed → card, no takeoff
```

Demo: serve the **repo root**, then open `packages/timeline/demo/index.html` (so `/packages/fixtures` and `/packages/visual-spec/assets` resolve).
