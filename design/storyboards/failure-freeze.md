# Storyboard — failure freeze

Status: v1. Play-state timings that sit on top of the other storyboards. The rule itself is [`../failure-depiction.md`](../failure-depiction.md). If this file is more dramatic than that table, this file is wrong.

Grammar: [`../stage-separation-grammar.md`](../stage-separation-grammar.md). Language: [`../visual-language.md`](../visual-language.md).

## Intent

Flown failures are playable. They are not greyed. They look like every other stack **until** the `failure` beat. At that beat: **stop the clock, hide the plume, desaturate, hold the pose, open the factual caption.** No debris, no fireball, no fall.

`failure` is an instance `extraBeat`, not a family default. Prefer a researched `t`. Fallbacks exist so `_generic` never invents an explosion.

## Clock

```text
t = 0                    rest, full metal, plume off
ignition … failure−ε     the host storyboard (two-stage / Shuttle / RTLS), plume allowed
t = failure              STOP
                         plume off immediately
                         matrix sat 0.22, lum 0.78, alpha 1.00
                         every stage — including escape_tower — holds its sample at t_failure
                         card: is_current body, else "Failure." / "Partial failure." / "Prelaunch failure."
t > failure              do not sample tracks; do not loop; do not "fall"
                         no named exceptions (T-10-1 tower does not keep moving)
```

Click while frozen focuses the card. `Space` (or re-prompt) replays from `t = 0` through the freeze — it does not resume past the beat. Starting another vehicle returns this one to **rest** (full metal). Freeze is a play-state, not a rail recolour.

`prefers-reduced-motion: reduce`: jump to the failure-beat pose and apply the matrix; do not interpolate the ascent.

## Where to put `failure`

| `status` | Researched extraBeat | Fallback `t` if none | Pose to hold |
| --- | --- | --- | --- |
| `prelaunch_failure` | `0` | `0` | Rest stack on the pad. **Do not** light engines. |
| `failure` | flight-specific below | `0.35` | Ascent, still together, small +Y. |
| `partial_failure` | flight-specific | last beat before `deploy` / `landing`, else `0.80` | Last honest coast or post-SECO pose. |

```text
extraBeats: [ { t: <below>, type: "failure", stageIds: [<those still in the picture>], notes: "<flight>" } ]
```

## Archetypes

### Prelaunch — Amos-6, Nedelin

Host play: none. `failure` at **`t = 0`**.

- One frame: stacked vehicle, rest metals then immediate freeze matrix.
- No `ignition`, no plume, no pad hop, **no pad fireball**.
- Caption: `is_current` or `Prelaunch failure.`
- Play duration is the freeze hold, not an ascent.

### Ascent, stack intact — `_generic` fallback, many early failures

Host: [`two-stage.md`](two-stage.md). `failure` at **`t = 0.35`** (just before a typical `meco`).

Hold the integrated stack at the 0.35 sample (`y` small, still together). Do not begin `sep`. Do not draw a breakup.

### Challenger-class — STS-51-L

Host: [`shuttle.md`](shuttle.md). `failure` at **`t = 0.28`**.

- After `max_q` (0.20), **before** SRM `meco`/`sep` (0.32 / 0.34).
- Freeze the **intact** trio. SRMs still on the tank.
- **No** Y-shaped branching plume, no SRB-away cartoon, no external-tank bloom.

### Columbia-class — STS-107

Host: [`shuttle.md`](shuttle.md). `failure` at **`t = 1.00`**.

- The ascent storyboard runs to the end (orbiter coasting, tank and SRMs already hidden).
- v1 has **no** reentry track. Do not invent plasma or a wing-break on the way up.
- The card carries the fact.

### In-flight after staging — CRS-7

Host: [`two-stage.md`](two-stage.md). `failure` at **`t = 0.48`**.

- After `second_ignition` (0.42), before or at `fairing` (0.52).
- Freeze core (already departing) and upper as the tracks have them. No second-stage shatter, no debris fan.

### Pad abort, tower leaves — Soyuz T-10-1

Not an exception to the clock. **Every** stage freezes at `t_failure`, including `escape_tower`.

- `escape_tower` `sep` and `failure` share **`t = 0.02`**. Put a tiny +Y gap on the tower’s `0.02` sample so the sep reads (one frame of travel, not a flight).
- `failure` `stageIds` include `escape_tower`, `core`, `upper`, `payload`. Stack never leaves the pad and never lights.
- Do **not** sample the tower’s hide-by-0.12 tail. D04 implements one rule: `t > failure` is unsampled.
- Still no fireball. Do not turn the tower into a hero escape animation.

### N-1, Long March 5 Y2, Starship IFT

Researched `t` in the historical binding (PR-C03). Until that exists, use the fallback (`0.35` for `failure`). Quiet stop. No custom crash, no RUD sprite, no “flip and pancake.”

### Lost booster on an otherwise successful or partial flight

Not a vehicle-level `failure` beat unless `status` is a failure.

- Host: [`falcon-9-rtls.md`](falcon-9-rtls.md) (or ASDS variant).
- Freeze **that stage** at the last sample before touchdown (`y ≈ 0.08`).
- Upper / payload finish. No wreck, no tip-over, no splash.

## Caption (repeat of the rule)

Exactly one of:

1. `GET /v1/launches/{id}/summary` → `is_current` body (plain text), or
2. `Failure.` / `Partial failure.` / `Prelaunch failure.`

Never the `needs_review` Agent draft. Never “DISASTER”, casualty counts as a banner, or emoji. Type and colour: [`../typography-color.md`](../typography-color.md) (`--sc-type-body` / `--sc-type-status`, `--sc-status-failure` or partial / prelaunch). 2 px card-edge mark, not a full-bleed.

## Greyed vs failed

Greyed future is a different path (Decision 22): **no play**, scheduled card only. A failed flight is flown, full metal at rest, playable through this freeze. Do not pre-desaturate failed vehicles on the rail.

## Do not

| Allowed | Not allowed |
| --- | --- |
| Clock stops at `t_failure` | Particles, fireball, screen shake, shock ring |
| Hold the existing drawing | Recolour as a charcoal wreck |
| Intact Challenger stack | Y-plume, SRB-away |
| Columbia at end of ascent | Reentry death |
| Amos-6 / Nedelin on the pad | Animated inferno |
| Lost booster frozen above the mark | Wreck sprite |
| Factual caption | Unreviewed Agent prose, headlines |
