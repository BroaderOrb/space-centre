# @space-centre/visual-spec

Typed contract between Design and Timeline.

- `schema/` — AssetRef, stage graph, kinematic tracks, animation beats
- `families/` — one YAML per vehicle family (`_generic` first)
- `assets/` — SVG/PNG shipped at `/assets/visual/…`
- `gen/` — committed JSON the API loads (no YAML at request time)

Design authors family files. Timeline implements. Neither invents the other's grammar.
