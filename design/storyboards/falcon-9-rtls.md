# Storyboard — Falcon 9 RTLS

Status: v1. Two-stage + fairing + first-stage return to the pad. Refines beats/tracks and `sepDirection` / landing `x`; no family YAML here.

Grammar: [`../stage-separation-grammar.md`](../stage-separation-grammar.md). Expended two-stage (no recovery): [`two-stage.md`](two-stage.md). Lost landing: [`failure-freeze.md`](failure-freeze.md).

## Intent

The stack ascends. The booster leaves, flips without a flourish, burns back toward the pad, and sets down on a point. The upper continues, fairing opens, payload coasts. Documentary return — not a highlight reel.

`durationMs`: **22000**.

Roles: `core` (`recoverable: true`), `upper`, `fairing` (`count: 2`), `payload`.

`landings[]`: `{ stageId: core, method: rtls, x: -0.40 }`.

Play this storyboard only when `booster_recoveries` for that core is `method: rtls` and `outcome` is `landed` or `lost`. `not_attempted` / `omittedBeats` includes `boostback`, `entry`, `landing` → [`two-stage.md`](two-stage.md).

## Beats

| `t` | `type` | `stageIds` | What changes |
| --- | --- | --- | --- |
| 0.00 | `ignition` | `core` | Core plume on. Pad. |
| 0.04 | `holddown_release` | `core` | |
| 0.06 | `liftoff` | `core` | |
| 0.20 | `max_q` | `core` | Documentary only. |
| 0.36 | `meco` | `core` | Core plume **off**. |
| 0.38 | `sep` | `core` | Core lags +X; upper continues. |
| 0.40 | `second_ignition` | `upper` | Upper plume on. |
| 0.44 | `boostback` | `core` | Core has pitched toward −X; boostback plume on. |
| 0.52 | `fairing` | `fairing` | On the continuing upper. Halves ±X; hide by 0.62. |
| 0.56 | — | `core` | Boostback cutoff (plume off). Not a new beat type. |
| 0.62 | `entry` | `core` | Entry burn on; falling toward `x = -0.40`. |
| 0.68 | — | `core` | Entry cutoff. |
| 0.78 | `seco` | `upper` | Upper plume off. |
| 0.80 | — | `core` | Landing burn on (same `landing` window). |
| 0.84 | `landing` | `core` | Contact at `x = -0.40`, `y = 0`. Plume **off**. |
| 0.88 | `deploy` | `payload` | Payload +Y; upper drifts. |

Grid fins unstow as a **drawing pose** after `sep` (detailed LOD). Legs unstow in the last 0.08 t before `landing`. No extra beat types. `_generic` may skip both.

## Tracks

Ascent stick through `meco` matches [`two-stage.md`](two-stage.md) (slightly earlier `meco` at 0.36):

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.00 | 0.00 | 0.00 | 0.00 | true |
| 0.06 | 0.00 | 0.04 | 0.00 | true |
| 0.20 | 0.05 | 0.50 | 0.10 | true |
| 0.36 | 0.14 | 1.25 | 0.20 | true |

### `core` — sep, flip, return, land

Pitch-around is 0 → ~π (nose from +Y through +X to −Y) then back toward 0 for landing. Sample rotation densely so it interpolates. This is a turn, not a backflip flourish.

| `t` | `x` | `y` | `rotation` | `visible` | Plume |
| --- | --- | --- | --- | --- | --- |
| 0.38 | 0.16 | 1.28 | 0.28 | true | off |
| 0.40 | 0.20 | 1.26 | 0.90 | true | off |
| 0.42 | 0.18 | 1.22 | 2.20 | true | off |
| 0.44 | 0.10 | 1.18 | 2.90 | true | **boostback** |
| 0.50 | −0.12 | 1.05 | 3.05 | true | boostback |
| 0.56 | −0.28 | 0.95 | 3.00 | true | off |
| 0.62 | −0.32 | 0.70 | 2.60 | true | **entry** |
| 0.68 | −0.36 | 0.42 | 1.40 | true | off |
| 0.80 | −0.39 | 0.16 | 0.25 | true | **landing** |
| 0.82 | −0.40 | 0.08 | 0.10 | true | landing |
| 0.84 | −0.40 | 0.00 | 0.00 | true | off |
| 1.00 | −0.40 | 0.00 | 0.00 | true | off |

Landing mark: 2 px `--sc-line-strong` at `(-0.40, 0)` during play only. No droneship, no pad tower.

### `upper`, `fairing`, `payload`

Same numbers as [`two-stage.md`](two-stage.md) from `second_ignition` onward (`fairing` 0.52, `seco` 0.78, `deploy` 0.88). They do not wait for the booster.

Fairing `sepDirection` instance 0: `{ x: -0.40, y: 0.06 }`.

## Outcomes

| `recovery.outcome` | Play |
| --- | --- |
| `landed` | Table above. Core rests at the mark, full metal, plume off. |
| `lost` | Freeze **the core only** at `t ≈ 0.82` (`y ≈ 0.08`, still above the mark). Upper / fairing / payload finish. No wreck sprite, no tip-over. |
| `not_attempted` | Do not use this storyboard. |

A lost landing is not a vehicle-level `failure` beat unless the launch `status` is also a failure. Do not desaturate the whole stack for a booster that missed the pad.

## ASDS variant (same file, different `x`)

When `method: asds`:

- `landings[].x = +1.40`.
- `omittedBeats` may include `boostback` (short coast instead of a burn back).
- If `boostback` stays, it is a brief setup, not a trip home: core `x` stays positive.
- Entry + landing burn still happen; contact at `(+1.40, 0)`.
- Still a 2 px mark, never a barge drawing.

Catch (`method: catch`) uses the RTLS path with contact at `(-0.35, 0.18)`. Mark only — no tower.

## Side cores (Falcon Heavy)

Not a different storyboard. Each side `booster` gets this RTLS (or ASDS) table with `sepDirection` `{ x: ±0.28, y: -0.04 }` at a **side** `meco`+`sep` (~0.30) while the centre core continues to ~0.36 and then its own recovery. Three landing marks at most. No synchronized victory hover.

## Reduced motion

Jump to the last legal pose: booster on the mark (or frozen above it if `lost`), payload coasting, fairing gone.

## Do not

- Flip faster than the sample table, or add a boostback “flare.”
- Gold / lime landing plume. Tokens stay `--sc-plume-*`.
- Leg slam, concrete crater, or cheer chrome.
- Draw ASDS / catch hardware as a second vehicle.
- Play RTLS on a greyed future (Decision 22) or on a flight whose recovery row says `not_attempted`.
