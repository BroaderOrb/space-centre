# @space-centre/visual-spec

Typed contract between Design and Timeline.

- `schema/` — AssetRef, stage graph, kinematic tracks, animation beats
- `families/` — one YAML per vehicle family (`_generic` plus historical-50)
- `assets/` — SVG/PNG shipped at `/assets/visual/…`
- `gen/` — committed JSON the API loads (no YAML at request time)

Design authors family files. Timeline implements. Neither invents the other's grammar.

```text
pnpm --filter @space-centre/visual-spec generate
pnpm --filter @space-centre/visual-spec check-gen
```

A launch with no family binding uses `_generic`: two-stage stack, linear +Y tracks, optional core landing at `x=-0.4`. Historical-50 families (`r-7`, `vostok`, `saturn-v`, `shuttle`, `falcon-9`, `falcon-heavy`, `starship`, and the rest of the researched 50) override that when bound.
