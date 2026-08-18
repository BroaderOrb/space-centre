# Stage-separation grammar

Status: v1. Owner: Design (`design/`). Refines beats and tracks already in PR-004. **Does not gate** the Timeline player. Does not invent beat types, roles, or a second coordinate system.

Companion storyboards: [`storyboards/two-stage.md`](storyboards/two-stage.md), [`storyboards/shuttle.md`](storyboards/shuttle.md), [`storyboards/falcon-9-rtls.md`](storyboards/falcon-9-rtls.md), [`storyboards/failure-freeze.md`](storyboards/failure-freeze.md).

Paint and plume: [`rocket-depiction-rules.md`](rocket-depiction-rules.md). Failure freeze: [`failure-depiction.md`](failure-depiction.md). Greyed future never plays (Decision 22): [`future-greyed.md`](future-greyed.md).

## What this file is

How a stack **comes apart** on the existing `AnimationTimeline` clock, by `StageNode.role`. Family YAML (PR-C03+) copies these timings and `sepDirection` values; `_generic` stays playable without them.

Separation is independent tracks after a `sep` beat. It is not a particle, a flash, or a new schema.

## Clock and space

Same contract as `packages/visual-spec`:

```text
t ∈ [0, 1]               one clock for beats and track samples
origin: pad              (0,0) at hold-down / pad contact
x:      downrange        +X toward ASDS / downrange recovery
y:      up               +Y altitude; NOT screen-Y
unit:   stackHeight      1.0 = stacked vehicle height at t = 0
rotation                 radians, 0 = nose +Y
                         +rotation pitches the nose toward +X (downrange)
                         −rotation pitches the nose toward −X (uprange)
                         RTLS flip uses **+rotation 0 → ~π** (nose through +X
                         to −Y). The storyboard sample table is canonical;
                         do not author negative RTLS rotations.
```

`durationMs` is 12000–25000. Typical bands:

| Shape | `durationMs` |
| --- | --- |
| Two-stage expendable | 14000–16000 |
| Shuttle ascent | 18000–20000 |
| Two-stage + RTLS / ASDS | 20000–24000 |

Do not ease into a hero shot after the last beat. End on the last track sample.

## Canonical beat order

Use only the PR-004 enum. **Repeat `sep`** with different `stageIds` and `t` — do not invent `srm_sep`, `et_sep`, or `tower_jettison`.

```text
ignition
holddown_release
liftoff
max_q
meco                 first-stage / side-core / SRB cutoff
sep                  one beat per departing body (or pair)
second_ignition
fairing
seco
deploy
boostback            recoverable first stage only
entry
landing
failure              instance extraBeat; clock stops (never a family default)
```

Not every family fires every beat. Instance `omittedBeats` strips unused ones (no landing if expended; Shuttle omits `fairing` / `boostback` / `entry` / `landing`). `extraBeats` adds researched `failure` times. `max_q` is a documentary mark: **no** camera shake, no condensation flash.

Plume follows [`rocket-depiction-rules.md`](rocket-depiction-rules.md). Every burn **start** is a beat (`ignition`, `second_ignition`, `boostback`, `entry`, `landing`). There is no `landing_burn` type. Cutoffs:

| Start beat | Plume off |
| --- | --- |
| `ignition` | that stage’s `meco` |
| `second_ignition` | that stage’s `seco` |
| `boostback` | `min(t + 0.12, next beat on that stage)` |
| `entry` | `min(t + 0.12, next beat on that stage)` |
| `landing` | **contact**, not the beat: sample `y` ≤ the cutoff height below |

`landing` is burn **start**. Contact is track data. Never after a freeze; never on greyed.

Landing plume cutoff height is a **player rule** from `method`. PR-004 `LandingTarget` is `{ stageId, method, x }` — **do not add `landings[].y`**.

| `method` | Plume off when sample `y` ≤ |
| --- | --- |
| `rtls` / `asds` | `0` |
| `catch` | `≈ 0.18` (catch tracks never reach `y = 0`) |

## How a `sep` looks

At `t_sep` the player stops treating the child as glued to the parent. Tracks already diverge; there is no constraint solver.

1. Sample at `t_sep − ε` still stacked (gap 0).
2. Sample at `t_sep` starts the relative velocity along `sepDirection` (or along the departing track if `count === 1`).
3. Samples at `t_sep + 0.02` and `t_sep + 0.06` make a readable gap (~0.04–0.10 stackHeights).
4. Cutoff stage’s plume is already off (`meco` / `seco` is **before** its `sep`). The continuing stage does **not** light at `sep`; it lights at `second_ignition`.

No interstage ring flying off unless that ring is its own graph node. No sparks. No sep motor streaks.

## `sepDirection` (count > 1)

Required on side cores, SRB pairs, and fairing halves when `count > 1`. Family units, roughly a unit-ish first-motion vector. Instance 0 takes the written vector; instance 1 uses the same vector with **`x` negated** (`+x` in the table). That mirror applies only to `sepDirection` (and to the **offset from the continuing parent** on later samples). It is **not** `x1 = −x0` in family space — the stack has already moved downrange, so negating an absolute `x` teleports the pair.

| Role / pattern | `sepDirection` (instance 0) | Mirror |
| --- | --- | --- |
| Side cores, pair (Falcon Heavy, Atlas, Delta, Ariane) | `{ x: -0.28, y: -0.04 }` | instance 1: `+x` |
| Four strap-ons (R-7) | `{ x: -0.24, y: -0.02 }` | 90° steps in the plane (two ±X, two drawn as slightly ±X/±Y so all four read) |
| Shuttle SRM pair | `{ x: -0.22, y: -0.12 }` | instance 1: `+x` — they **drop**, they do not fly forward |
| Fairing halves | `{ x: -0.40, y: 0.06 }` | instance 1: `+x` |

After the first 0.04–0.08 of `t`, each body follows its own track. `sepDirection` is the initial bias, not a lifetime heading.

## Roles

Draw in `drawOrder`. Do not invent a role the graph does not list.

### `core`

Ascent stick until `meco` then `sep`.

| After its `sep` | Motion |
| --- | --- |
| Expended (`omittedBeats` includes `landing`, or `recovery.outcome = not_attempted`) | Shallow +X, y lags the upper; hide when it would clutter (see Visibility) |
| RTLS | Pitch-around **+rotation 0 → ~π** (nose through +X to −Y; [`falcon-9-rtls.md`](storyboards/falcon-9-rtls.md) table wins), translate −X, `boostback`, `entry`, `landing` at `x ≈ -0.4` |
| ASDS | Shorter or omitted `boostback`; `entry` + `landing` at `x ≈ +1.4` |
| Catch | RTLS path but contact at `y ≈ 0.18`, `x ≈ -0.35` — no tower drawing beyond a 2 px mark |

### `booster` (side cores / strap-ons)

`count` duplicates with `sepDirection`. They `meco` and `sep` **before** or **with** the centre core, never after.

- Falcon Heavy: side `booster` pair `meco` + `sep` first; centre `core` continues. Side cores may themselves be recoverable (each gets a landing track + `landings[]` row).
- R-7 / Proton / Long March strap-ons: expendable drop-away, then hide.
- They do not explode off the core.

### `upper`

Stays on +Y through `sep`. Lights at `second_ignition`. Cuts off at `seco`. After `deploy` it may drift +X and slightly −Y relative to the payload. Hide only if a later sample sets `visible: false`; default is to leave it coasting.

### `kick`

Optional extra stage after `seco`. A second `sep` (kick leaves the upper) then a second-stage-style ignition. Use `second_ignition` on the kick’s `stageIds` — do not add a `third_ignition` type. Electron-class: small body, short burn, then `deploy`.

### `fairing`

Closed over the payload at rest. On the `fairing` beat the halves take `sepDirection` ±X, clear ~0.3 stackHeights, then `visible: false`. A family with a single ogive and no split asset may hide the one piece at the beat. **Never** a shower of petals.

Default two-stage order is `second_ignition` then `fairing`. Some families fair before the upper lights; that is an instance/family choice, not a new beat.

### `payload`

Primary **group** only (Hubble = one; Starlink Group = one rideshare glyph). Sits under the fairing, or exposed on Shuttle.

On `deploy`: payload continues +Y; upper drifts. No bus-by-bus spray. If `deploy` is omitted (many Shuttle flights), the payload stays with the continuing vehicle.

### `escape_tower`

Own `sep` on early ascent (`t ≈ 0.18–0.25`). Track: +Y, slight +X, hide by `t_sep + 0.10`. Soyuz T-10-1 (tower leaves, stack stays on the pad) is a **failure** extra beat, not this default — see [`storyboards/failure-freeze.md`](storyboards/failure-freeze.md).

### `shuttle_srm`

`count: 2`, drop-away `sepDirection` above. `meco` on the SRMs, then `sep`. v1 play does **not** show parachute splashdown: after they have fallen well below the stack, `visible: false`. `method: parachute` may exist on the recovery row; the takeoff animation still just drops and hides.

### `shuttle_et`

No plume (the orbiter’s engines light). Stays with the orbiter until the orbiter `seco`, then its own `sep`: −Y and slight +X, hide after ~0.5 stackHeights of drop. No tank breakup.

### `shuttle_orbiter`

Not a booster. After ET `sep` it is the continuing vehicle. v1 takeoff ends at an orbit-ish coast. **No** runway landing in this play. Columbia is end-of-ascent / card — not a reentry track.

## Sample density (what to add beyond `_generic`)

`_generic` may stay at 4–6 samples per track. Family files should thicken **only** around events:

| Window | Samples | Why |
| --- | --- | --- |
| `t = 0` … `liftoff` + 0.04 | 3–4 | Hold-down, first motion, no hop |
| Each `sep` / `fairing` | `−ε`, on-beat, `+0.02`, `+0.06` | Readable gap |
| Pitch-around / `boostback` | every ~0.03 t | Rotation must interpolate, not pop |
| Last 0.08 t of `landing` | 4+ | Contact without a slam |
| Coast | 2 | Do not oversample |

## Visibility

Set `visible: false` when any of:

- Fairing halves have cleared (~0.3 stackHeights from the upper).
- An expended booster / SRM / ET would clutter (`y` well below the continuing stack, or `x` off a quiet frame — roughly `|x| > 0.9` and `y < 0.25` after its `sep`).
- Escape tower after its short jettison travel.
- A stage whose sample is hidden by a family note (payload still under a closed fairing may stay `visible: true` and simply be drawn underneath).

Do **not** hide a stage because it failed. Failure freeze holds the last sample, including `visible`. Lost-recovery boosters stay visible, frozen before touchdown.

## Recovery

`booster_recoveries` + family `landings[]` decide whether a return plays. The landing target is a point, at most a 2 px `--sc-line-strong` mark during play. No droneship, no catch tower, no parade.

| `method` | Default `landings[].x` | Notes |
| --- | --- | --- |
| `rtls` | `-0.40` | Uprange of pad origin |
| `asds` | `+1.40` | Downrange, still in family frame |
| `catch` | `-0.35` | Mark only. Contact / plume-off at `y ≈ 0.18` (player rule, not a schema `y`) |
| `parachute` | n/a | Slow −Y after `sep`; no landing burn |
| `none` | — | Expend path |

| `outcome` | Play |
| --- | --- |
| `landed` | Rest on the target; plume off at contact |
| `lost` | Freeze **that stage** at the last sample before touchdown (`y ≈ 0.06–0.10`). Rest of the stack may finish. No wreck. |
| `not_attempted` | Expend |

Recoverable hardware (legs, grid fins, catch hardware) is **stowed** at rest. Unstow only as a drawing pose on the `boostback` / `entry` / `landing` window — not a new beat type. `_generic` may skip them.

## What this file does not do

- New beat types, roles, or coordinate systems.
- Family YAML or SVG (PR-C03).
- PixiJS, easing functions, or camera tricks.
- Gate `packages/timeline` — `_generic` tracks already play.
- Greyed takeoff (Decision 22: `play()` is a no-op).
- Sensational sep: longer plumes, sep flashes, debris, victory-gold landings.

If a later family file is more dramatic than this grammar, the family file is wrong.
