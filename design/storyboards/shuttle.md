# Storyboard — Shuttle ascent

Status: v1. STS stack: two SRMs, external tank, orbiter. Ascent only. Refines beats/tracks; no family YAML here.

Grammar: [`../stage-separation-grammar.md`](../stage-separation-grammar.md). Challenger / Columbia freeze: [`failure-freeze.md`](failure-freeze.md). Depiction of the trio: [`../rocket-depiction-rules.md`](../rocket-depiction-rules.md).

## Intent

The integrated stack leaves the pad as one machine. Solids drop away. The tank drops away. The orbiter coasts. Documentary, not a roll-program movie and not a landing.

`durationMs`: **19000**.

Roles: `shuttle_srm` (`count: 2`), `shuttle_et`, `shuttle_orbiter`. Payload stays in the bay for the default play.

`omittedBeats`: `fairing`, `deploy`, `boostback`, `entry`, `landing`.

The orbiter’s main engines are the continuing plume (`ignition` / `seco` on `shuttle_orbiter`). The ET has **no** plume. SRMs have their own plume until their `meco`.

`stageIds` below are `StageNode.id` and match the role tokens. C03 must not rename them in the beat table without renaming the graph.

## Beats

| `t` | `type` | `stageIds` | What changes |
| --- | --- | --- | --- |
| 0.00 | `ignition` | `shuttle_srm`, `shuttle_orbiter` | SRM + SSME plumes on. ET dark. Still on the pad. |
| 0.03 | `holddown_release` | `shuttle_srm`, `shuttle_orbiter` | |
| 0.05 | `liftoff` | `shuttle_srm`, `shuttle_et`, `shuttle_orbiter` | Clear of the pad. |
| 0.20 | `max_q` | `shuttle_srm`, `shuttle_et`, `shuttle_orbiter` | Documentary only. No shake, no condensation flash. |
| 0.32 | `meco` | `shuttle_srm` | SRM plumes **off**. |
| 0.34 | `sep` | `shuttle_srm` | Pair drops ±X, −Y. Hide by 0.48. |
| 0.72 | `seco` | `shuttle_orbiter` | SSME cutoff. Orbiter plume **off**. |
| 0.76 | `sep` | `shuttle_et` | Tank slides aft/down. Hide by 0.90. |

No `second_ignition`: the orbiter was lit from `t = 0`. Repeat `sep` with different `stageIds` — do not invent `srm_sep` / `et_sep`.

## `sepDirection`

| Stage | Instance 0 | Instance 1 |
| --- | --- | --- |
| `shuttle_srm` | `{ x: -0.22, y: -0.12 }` | `{ x: +0.22, y: -0.12 }` |
| `shuttle_et` | `{ x: +0.08, y: -0.20 }` | — |

SRMs **drop**. They do not fly forward of the stack. v1 does not play parachute splashdown: after they have fallen clear, `visible: false`.

## Tracks (family units)

Rest pose is the familiar trio: ET on the pad line, SRMs on either side, orbiter on the +X face of the tank (or −X — pick one per family file and keep it). Samples below are for the **stack origin** (ET aft contact). Stage-local offsets live in the drawing; tracks move each role’s origin.

Modest downrange pitch only. **No** heads-down roll program. A 2D stack that suddenly inverts is spectacle, not grammar.

### Integrated stack, `t = 0` … `0.32`

All three roles share these samples:

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.00 | 0.00 | 0.00 | 0.00 | true |
| 0.03 | 0.00 | 0.00 | 0.00 | true |
| 0.05 | 0.00 | 0.05 | 0.00 | true |
| 0.20 | 0.08 | 0.70 | 0.10 | true |
| 0.32 | 0.18 | 1.40 | 0.18 | true |

### `shuttle_srm` after `sep`

Instance 1 mirrors the **offset from the continuing stack** (ET/orbiter), not family `x`. At `t = 0.34` the parent is at `x ≈ 0.19`, so inst. 0 offset `−0.05` ⇒ inst. 1 at `0.24`. Never `x1 = −x0` (that would put inst. 1 at `−0.14`, through the tank).

| `t` | parent `x` | `x` inst. 0 | `x` inst. 1 | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- | --- | --- |
| 0.34 | 0.19 | 0.14 | 0.24 | 1.42 | 0.22 | true |
| 0.36 | 0.21 | 0.02 | 0.40 | 1.36 | 0.35 | true |
| 0.40 | 0.23 | −0.12 | 0.58 | 1.20 | 0.50 | true |
| 0.48 | 0.28 | −0.28 | 0.84 | 0.85 | 0.70 | false |

### `shuttle_et` after its `sep`

Follows the orbiter through `t = 0.72`, then:

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.76 | 0.48 | 3.05 | 0.16 | true |
| 0.80 | 0.56 | 2.85 | 0.28 | true |
| 0.90 | 0.72 | 2.20 | 0.45 | false |

No tank breakup. No foam, no tumbling theatrics.

### `shuttle_orbiter` after ET `sep`

| `t` | `x` | `y` | `rotation` | `visible` |
| --- | --- | --- | --- | --- |
| 0.72 | 0.44 | 3.10 | 0.12 | true |
| 0.76 | 0.46 | 3.22 | 0.08 | true |
| 0.90 | 0.52 | 3.55 | 0.04 | true |
| 1.00 | 0.56 | 3.75 | 0.03 | true |

A small nose-up relative to the departing ET is enough. Plume is already off.

## Payload

Default: stays in the bay, no `deploy` beat, not a separate track. A flight whose story *is* a bay deploy (Hubble) may add `deploy` at `t ≈ 0.92` in the binding; the payload group then eases +Y by ~0.15. Most flights omit it.

## Failures (pointers, not this play)

| Flight | Treatment |
| --- | --- |
| STS-51-L Challenger | `failure` at `t ≈ 0.28` — stack still together, **before** SRM `sep`. Freeze intact. **No** Y-shaped plume, no SRB-away cartoon. |
| STS-107 Columbia | `failure` at `t = 1.00`. This ascent runs to the end. **No** reentry track. The card carries the fact. |

Full contract: [`failure-freeze.md`](failure-freeze.md) and [`../failure-depiction.md`](../failure-depiction.md).

## Reduced motion

Jump to the last legal pose: orbiter coasting, SRMs and ET hidden. If this play is a Challenger-class freeze, jump to the intact stack at `t_failure` instead.

## Do not

- Runway landing, drag chutes, or a circle-Earth under the orbiter.
- Heads-down roll or a cinematic pitch-around.
- SRB parachutes, splash, or recovery ships.
- ET breakup, foam, or plasma.
- SSME / SRB pad fireballs at ignition.
- A more dramatic Challenger or Columbia than [`../failure-depiction.md`](../failure-depiction.md) allows.
