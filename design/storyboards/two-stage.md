# Storyboard — two-stage expendable

Status: v1. The default orbital play. Refines `_generic` sample density; does not replace the schema. Family YAML (Atlas, Delta, Long March core, early Falcon, Soyuz without strap-on detail, …) copies these times.

Grammar: [`../stage-separation-grammar.md`](../stage-separation-grammar.md). Language: [`../visual-language.md`](../visual-language.md).

## Intent

A quiet stack leaves the pad, the first stage falls away, the upper lights, the fairing opens, the payload is left coasting. No landing. No shake at `max_q`. No hero orbit shot.

`durationMs`: **15000**.

Roles on the graph: `core`, `upper`, `fairing` (`count: 2` if split), `payload`.

`omittedBeats`: `boostback`, `entry`, `landing`.

## Beats

| `t` | `type` | `stageIds` | What changes |
| --- | --- | --- | --- |
| 0.00 | `ignition` | `core` | Core plume on. Still on the pad. |
| 0.04 | `holddown_release` | `core` | Constraint gone; first millimetres of +Y. |
| 0.06 | `liftoff` | `core` | Clear of the pad line. |
| 0.22 | `max_q` | `core` | Documentary only. No visual event. |
| 0.38 | `meco` | `core` | Core plume **off**. |
| 0.40 | `sep` | `core` | Core lags; upper continues +Y. |
| 0.42 | `second_ignition` | `upper` | Upper plume on. |
| 0.52 | `fairing` | `fairing` | Halves ±X; hide by 0.62. |
| 0.78 | `seco` | `upper` | Upper plume off. |
| 0.86 | `deploy` | `payload` | Payload continues +Y; upper drifts +X. |

Greyed vehicles never reach this table (Decision 22). Failures cut it short — [`failure-freeze.md`](failure-freeze.md).

## Tracks (family units)

`rotation` 0 = nose +Y. +rotation pitches toward +X (gravity turn, modest).

### Stack, `t = 0` … `0.38`

All stages share the stick. Samples for every stage:

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.00 | 0.00 | 0.00 | 0.00 | true |
| 0.04 | 0.00 | 0.00 | 0.00 | true |
| 0.06 | 0.00 | 0.04 | 0.00 | true |
| 0.22 | 0.06 | 0.55 | 0.12 | true |
| 0.38 | 0.16 | 1.35 | 0.22 | true |

### `core` after `sep`

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.40 | 0.18 | 1.38 | 0.28 | true |
| 0.42 | 0.22 | 1.36 | 0.40 | true |
| 0.46 | 0.34 | 1.28 | 0.55 | true |
| 0.62 | 0.70 | 0.85 | 0.80 | true |
| 0.78 | 0.95 | 0.35 | 1.10 | false |

Hide once it is well below the upper. No wreck, no tumble flourish — a slow pitch-over is enough.

### `upper` after `sep`

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.40 | 0.17 | 1.42 | 0.22 | true |
| 0.42 | 0.18 | 1.50 | 0.22 | true |
| 0.52 | 0.24 | 2.05 | 0.18 | true |
| 0.78 | 0.38 | 3.20 | 0.10 | true |
| 1.00 | 0.48 | 3.55 | 0.08 | true |

### `fairing`

Follows the upper through `t = 0.52`. Then halves. Instance 1 mirrors the **offset from the continuing upper**, not family `x`. At `t = 0.54` the upper is at `x ≈ 0.25`, so inst. 0 offset `−0.15` ⇒ inst. 1 at `0.40`. Never `x1 = −x0`.

| `t` | parent `x` | `x` inst. 0 | `x` inst. 1 | `y` | `rotation` inst. 0 | `visible` |
| --- | --- | --- | --- | --- | --- | --- |
| 0.52 | 0.24 | 0.24 | 0.24 | 2.05 | 0.18 | true |
| 0.54 | 0.25 | 0.10 | 0.40 | 2.10 | −0.15 | true |
| 0.58 | 0.27 | −0.08 | 0.62 | 2.18 | −0.35 | true |
| 0.62 | 0.29 | −0.22 | 0.80 | 2.22 | −0.50 | false |

Instance 1 rotation is the negation of inst. 0 (`+0.15`, `+0.35`, `+0.50`). `sepDirection` inst. 0: `{ x: -0.40, y: 0.06 }`; inst. 1: `{ x: +0.40, y: 0.06 }`.

### `payload`

Follows the upper through `seco`. After `deploy`:

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.86 | 0.41 | 3.38 | 0.08 | true |
| 1.00 | 0.44 | 3.70 | 0.06 | true |

Upper at the same clock drifts to `x ≈ 0.48`, `y ≈ 3.55` so a small gap reads. One payload **group**.

## Variants (same storyboard)

| Flight shape | Change |
| --- | --- |
| No fairing (exposed cargo, some capsules) | `omittedBeats` += `fairing`; payload already visible |
| Kick stage | Extra `sep` at ~0.80 on `kick`, then `second_ignition` on `kick`, `deploy` later (~0.92) |
| Strap-ons on a two-stage core | Side `booster` `meco`+`sep` at ~0.30 with pair `sepDirection` `{ x: -0.28, y: -0.04 }`; then this table from core `meco` |
| Expended Falcon 9 (no recovery) | This file, not the RTLS storyboard |

## Reduced motion

`prefers-reduced-motion: reduce`: jump to the last sample (payload coasting, fairing gone, core hidden). No interpolation.

## Do not

- Hold-down hop, pad fireball, or steam.
- `max_q` flash or camera shake.
- Fairing petal spray.
- Second-stage “orbit insert” camera push.
- A landing track “because Falcon sometimes lands” — that is [`falcon-9-rtls.md`](falcon-9-rtls.md) and only when `booster_recoveries` says so.
