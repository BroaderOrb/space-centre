# @space-centre/timeline

Centrepiece library (not a deployable app). PixiJS virtualized rail + takeoff player.

Exports `mountTimeline(el, { fetchIndex, fetchTimeline, fetchLaunch, fetchVisual })`. Consumed by `apps/web`.

Develops against `packages/fixtures/synthetic` and `packages/visual-spec`. Does not import Researcher or Agent.

## D01 — empty rail

This PR is a panning time-linear scroller only:

- `layoutTimeline` / `timeToX` / `yearTicks` — pure TS, unit-tested, no browser
- `mountTimeline` — PixiJS v8 mount, dummy sprites, year ticks, pointer-drag + wheel pan

Not in this package yet: virtualization (D02), fixture/LOD binding (D03), takeoff player (D04).

```ts
import { mountTimeline, layoutTimeline } from '@space-centre/timeline';

const handle = await mountTimeline(el);
handle.setScrollX(400);

const layout = layoutTimeline([], { startMs, endMs, pixelsPerYear: 96 });
```

Demo (after `pnpm --filter @space-centre/timeline build`): serve `packages/timeline` and open `demo/index.html`.
