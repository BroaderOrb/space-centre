# @space-centre/timeline

Centrepiece library (not a deployable app). PixiJS virtualized rail + takeoff player.

Exports `mountTimeline(el, { fetchIndex, fetchTimeline, fetchLaunch, fetchVisual })`. Consumed by `apps/web`.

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

## D04 — takeoff player

Prompted animation against visual-spec `KinematicTrack` samples (`_generic` first):

- `interpolateTrack` — lerp x/y/rotation; `visible` held until the next sample
- `createTakeoffPlayer` — one session at a time; greyed is a clock no-op
- Stage sep via `sepDirection` when `count > 1`; payload has its own track
- Booster return only if `recovery` / family `landings` say so
- `failure` beat freezes and desaturates; no explosion
- `Space` on a focused flown vehicle starts (or replays a freeze)

```ts
import {
  mountTimeline,
  loadSyntheticIndex,
  parseTimelineIndex,
  parseFamiliesMap,
} from '@space-centre/timeline';

const index = parseTimelineIndex(launches50Json);
const items = loadSyntheticIndex(launches50Json); // orbital rail
const handle = await mountTimeline(el, {
  index,
  families: parseFamiliesMap(familiesJson),
});
handle.play('sc-synth-19571004-synth-1'); // interpolates _generic tracks
handle.play('sc-synth-20260915-synth-47'); // greyed → card, no takeoff
```

Demo: serve the **repo root**, then open `packages/timeline/demo/index.html` (so `/packages/fixtures` and `/packages/visual-spec/assets` resolve).
