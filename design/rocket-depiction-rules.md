# Rocket depiction rules

Status: v1. How a vehicle is *drawn*. Stage-separation timing is PR-C02 (`stage-separation-grammar.md` + storyboards). Family YAML is PR-C03+.

Timeline must be able to implement `_generic` and later families from this file plus [`typography-color.md`](typography-color.md) without guessing sizes, anchors, or what is allowed to move.

## What we draw

The thing that flew, as a **2D orthographic stack**, nose up.

- Vehicle-accurate at `detailed` LOD: stage count, relative lengths, side boosters, fairing or Shuttle orbiter outline.
- Family-recognizable at `glyph`: a 8–16 px wide stamp, not a logo letter.
- Not photoreal. Not 3D. Not a photograph. No crew windows with faces.

Default rail (Decision 13): **`class=orbital` only**. Do not feature New Shepard, SpaceShipTwo, or V-2 onto the rail. Those vehicles may exist in the catalog as `class=suborbital`, `featured=false`. Amos-6-class **prelaunch** losses of *orbital* vehicles stay on the rail (`class=orbital`).

## Coordinate system (family space)

From `packages/visual-spec` — do not invent a second one.

```text
origin: pad          (0,0) at hold-down / pad contact
x:      downrange    +X toward recovery / landing target
y:      up           +Y altitude; NOT screen-Y
unit:   stackHeight  1.0 = stacked vehicle height at t=0
```

`AssetRef.anchor` is pad contact in viewBox units. `holddownAnchor` / `plumeAnchor` are per stage, family units. Side cores with `count > 1` use `sepDirection`.

Screen mapping: family `+Y` is screen up. Pad line is a 4 px `--sc-bg-pad` band. Rest pose places `anchor` on that band.

Landing target for a recoverable stage defaults to `x = -0.4` (`_generic`) unless the family file sets `landings[]`.

## Asset rules

| Rule | Why |
| --- | --- |
| One drawing per `AssetRef.lod` (`glyph` \| `silhouette` \| `detailed`) | LOD swap is a texture/display-object swap, not a live tessellation |
| **No plume, flame, smoke, or condensation in the file** | Plume is a player overlay. Greyed and resting vehicles must be flame-less even if someone forgets to hide a child sprite |
| No pad tower, no flame trench, no flag | The rail is vehicles in time, not a Cape diorama |
| ViewBox includes a small empty margin (~5%) | Focus ring and hover name must not clip |
| Anchor at the aft contact, not the geometric centre | Stacks of different heights share a pad line |
| SVG preferred; PNG only if the drawing is already raster | Bytes ship at `/assets/visual/{familyId}/…` |

`_generic` silhouette is a capsule-by-stage-count (2 / 3 / 4 stacked rectangles + a nose). That is enough for synthetics.

## LOD paint

Sizes repeat [`visual-language.md`](visual-language.md) so this file is sufficient at the easel. Looks-right widths (`glyph` 8–16, `silhouette` 24–48, `detailed` 56–96) are paint targets. Swap on sprite width `w` (CSS px):

```text
switch up:    glyph → silhouette at w ≥ 24
              silhouette → detailed at w ≥ 56
switch down:  detailed → silhouette at w < 52
              silhouette → glyph at w < 20
floor / ceil: w < 8  stay glyph (no smaller asset; cluster badge may replace the sprite)
              w > 96 stay detailed
```

The 17–23 and 49–55 bands keep the current LOD until they cross a threshold above. Play always uses `detailed` + tracks.

### `glyph` (8–16 px wide)

- 2–3 fills max. Body `--sc-metal-grey` or the family’s dominant metal; a second fill only if the family is otherwise unreadable (Shuttle wing block, Falcon Heavy three-core bar).
- No stage seams. No payload. No landing legs.
- Recognizable at 8 px: R-7 cluster, Saturn-V shoulder, Shuttle-with-tank, single-stick Falcon, Starship-on-Super-Heavy.
- **No plume.**

### `silhouette` (24–48 px wide)

- Stage seams as 1 px `--sc-metal-dark` hairlines.
- Side boosters as separate silhouettes (count from `stageGraph`).
- Payload / fairing mass reads as the nose shape, not a separate glyph.
- Landing legs and grid fins **omitted** (they appear at `detailed` if the config has them).
- **No plume** at rest. During play, a 2–3 px `--sc-plume-mid` dash at `plumeAnchor` is allowed; hide it on greyed and after freeze.

### `detailed` (56–96 px wide)

- Config-level: Block 5 vs 3, side cores, fairing vs Dragon, ET + SRBs + orbiter.
- Payload **groups**, not objects. Hubble = one group of one. Starlink Group 6-1 = one rideshare-stack glyph, never 23 buses.
- Recoverable hardware (legs, grid fins, catch hardware) drawn **stowed** at rest. Deploy only if a storyboard / extra beat says so (PR-C02). `_generic` may skip them.
- Paint with `--sc-metal-*` only. One `--sc-metal-stripe` if the real vehicle’s identity depends on it.
- **No baked plume.**

Play uses the `detailed` drawing plus kinematic tracks. Stages whose sample `visible === false` are hidden (fairings after `fairing`, boosters after a lost-recovery freeze, etc.).

## Stack and roles

Draw in `drawOrder`. Roles from the spec:

`booster | core | upper | kick | payload | escape_tower | fairing | shuttle_orbiter | shuttle_et | shuttle_srm`

| Role | Rest pose | Notes |
| --- | --- | --- |
| `core` / `booster` / `upper` / `kick` | Stacked on pad | `count` duplicates with `sepDirection` offsets |
| `fairing` | Closed over payload | Opens / hides on `fairing` beat |
| `payload` | Inside fairing or exposed (Shuttle) | Primary group only |
| `escape_tower` | On the nose | Jettison on its `sep` beat; Soyuz T-10-1 is a failure story, not a spectacle |
| Shuttle trio | Orbiter + ET + two SRM | Do not draw a “circle Earth” under it |

Do not invent stages the graph does not list. Instance `omittedBeats` / `extraBeats` / `recovery` come from `launch_visual_bindings` + `booster_recoveries`, not from the artist.

## Plume overlay (play only)

A cone or rounded triangle at `plumeAnchor`, 0.15–0.25 stackHeights long, coloured `--sc-plume-*`.

**On** when all of:

1. The vehicle is mid-`play()` (`greyed === false`).
2. Clock is at or past that stage’s burn-**start** beat: `ignition`, `second_ignition`, `boostback`, `entry`, or `landing`. `landing` is the landing-burn start, not touchdown.
3. Clock is before that stage’s cutoff: `meco` / `seco`; or `min(t_beat + 0.12, next beat on that stage)` after `boostback` / `entry`; or **landing contact** after `landing` — sample `y` ≤ `0` (`rtls` / `asds`) or `y` ≤ `≈ 0.18` (`catch`). Player rule from `method`. Do not read `landings[].y` (that field does not exist).
4. The stage sample is `visible`.
5. The vehicle is **not** failure-frozen.

**Off** in every other state, including greyed, rest, hover, cluster, and post-freeze.

Do not add smoke puffs, soot, or a pad fireball.

## Recovery

If `booster_recoveries` says this flight attempted `rtls | asds | catch | parachute` and the family has a landing track:

- Play the return.
- `outcome: landed` → rest the booster on the landing target.
- `outcome: lost` → freeze that stage at the last sample **before** touchdown (or at a `failure` extra beat if present). No wreck sprite.
- `outcome: not_attempted` / `omittedBeats` includes `landing` → expend: leave the booster on the downrange track or hide it after `sep`.

No parade of droneships. The landing target is a point in family space, at most a 2 px `--sc-line-strong` mark during play.

## What not to draw

- Explosions, debris fans, range-safety destruct sparks. Failures: [`failure-depiction.md`](failure-depiction.md).
- Future vehicles “about to light”: [`future-greyed.md`](future-greyed.md).
- Suborbital tourist or missile heritage vehicles on the **default** rail (Decision 13).
- Every Starlink satellite, every cubesat, crew portraits, mission patches as rail art.
- National flags on fins as a default. A historical ID stripe is not a flag.

## Do not sensationalize

The drawing is a diagram of a machine. It is not a movie poster. If a choice makes the vehicle look more dramatic than the flight record (longer plume, exaggerated crash, victory-gold landing), take the quieter option.
