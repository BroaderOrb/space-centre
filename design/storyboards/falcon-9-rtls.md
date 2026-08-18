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
| 0.44 | `boostback` | `core` | Core has pitched through +X toward −Y (`rotation ~π`); boostback plume on. |
| 0.52 | `fairing` | `fairing` | On the continuing upper. Halves ±X; hide by 0.62. |
| 0.56 | — | `core` | Boostback cutoff (`min(0.44+0.12, entry)`). Not a new beat type. |
| 0.62 | `entry` | `core` | Entry burn on; falling toward `x = -0.40`. |
| 0.74 | — | `core` | Entry cutoff (`min(0.62+0.12, landing)`). Not a new beat type. |
| 0.78 | `seco` | `upper` | Upper plume off. |
| 0.80 | `landing` | `core` | Landing **burn start**. Plume on. Contact is track `y = 0` at `t = 0.84`, not this beat. |
| 0.88 | `deploy` | `payload` | Payload +Y; upper drifts. |

Grid fins unstow as a **drawing pose** after `sep` (detailed LOD). Legs unstow in the last 0.08 t before **contact** (`y = 0`), i.e. across the `landing` burn. No extra beat types. `_generic` may skip both.

## Tracks

This file’s tables are the RTLS clock. Do not copy [`two-stage.md`](two-stage.md) samples onto these beats: `meco`/`sep`/`second_ignition` are `0.02` earlier, `deploy` is `0.02` later.

Ascent stick through `meco` (all stages). Includes the hold-down sample the grammar density table asks for:

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.00 | 0.00 | 0.00 | 0.00 | true |
| 0.04 | 0.00 | 0.00 | 0.00 | true |
| 0.06 | 0.00 | 0.04 | 0.00 | true |
| 0.20 | 0.05 | 0.50 | 0.10 | true |
| 0.36 | 0.14 | 1.25 | 0.20 | true |

### `core` — sep, flip, return, land

**Canonical rotation:** +rotation `0 → ~π` (nose +Y through +X to −Y) then back toward `0` for landing. This table wins over the grammar’s sign words. Do not author `−π/2` RTLS keys — linear interpolation would take the short way and skip the flip. Sample rotation densely so it interpolates. This is a turn, not a backflip flourish.

At boostback (`rotation ≈ 3.05`) the nose is −Y and the plume (aft) points +Y while the body translates −X. That is the intended 2D pose; do not “fix” it with negative samples.

| `t` | `x` | `y` | `rotation` | `visible` | Plume |
| --- | --- | --- | --- | --- | --- |
| 0.38 | 0.16 | 1.28 | 0.28 | true | off |
| 0.40 | 0.20 | 1.26 | 0.90 | true | off |
| 0.42 | 0.18 | 1.22 | 2.20 | true | off |
| 0.44 | 0.10 | 1.18 | 2.90 | true | **boostback** |
| 0.50 | −0.12 | 1.05 | 3.05 | true | boostback |
| 0.56 | −0.28 | 0.95 | 3.00 | true | off |
| 0.62 | −0.32 | 0.70 | 2.60 | true | **entry** |
| 0.68 | −0.36 | 0.42 | 1.40 | true | entry |
| 0.74 | −0.38 | 0.28 | 0.70 | true | off |
| 0.80 | −0.39 | 0.16 | 0.25 | true | **landing** |
| 0.82 | −0.40 | 0.08 | 0.10 | true | landing |
| 0.84 | −0.40 | 0.00 | 0.00 | true | off |
| 1.00 | −0.40 | 0.00 | 0.00 | true | off |

`landing` beat is `t = 0.80` (burn start). Contact is `y = 0` at `t = 0.84`; plume off there. Landing mark: 2 px `--sc-line-strong` at `(-0.40, 0)` during play only. No droneship, no pad tower.

### `upper` after `sep`

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.38 | 0.15 | 1.32 | 0.20 | true |
| 0.40 | 0.16 | 1.40 | 0.20 | true |
| 0.52 | 0.24 | 2.05 | 0.18 | true |
| 0.78 | 0.38 | 3.20 | 0.10 | true |
| 0.88 | 0.43 | 3.40 | 0.08 | true |
| 1.00 | 0.48 | 3.55 | 0.08 | true |

### `fairing`

Follows the upper through `t = 0.52`. Instance 1 mirrors the **offset from the upper**, not family `x`.

| `t` | parent `x` | `x` inst. 0 | `x` inst. 1 | `y` | `rotation` inst. 0 | `visible` |
| --- | --- | --- | --- | --- | --- | --- |
| 0.52 | 0.24 | 0.24 | 0.24 | 2.05 | 0.18 | true |
| 0.54 | 0.25 | 0.10 | 0.40 | 2.10 | −0.15 | true |
| 0.58 | 0.27 | −0.08 | 0.62 | 2.18 | −0.35 | true |
| 0.62 | 0.29 | −0.22 | 0.80 | 2.22 | −0.50 | false |

`sepDirection` inst. 0: `{ x: -0.40, y: 0.06 }`; inst. 1: `{ x: +0.40, y: 0.06 }`.

### `payload`

Follows the upper through `seco`. After `deploy` at `t = 0.88`:

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.88 | 0.42 | 3.42 | 0.08 | true |
| 1.00 | 0.44 | 3.70 | 0.06 | true |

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

Catch (`method: catch`) uses the RTLS path with contact at `(-0.35, 0.18)`. Landing plume off when sample `y` ≤ `0.18` — the catch never reaches `y = 0`, so the RTLS default cutoff would leave the plume on. Mark only — no tower. Do not add `landings[].y`.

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
