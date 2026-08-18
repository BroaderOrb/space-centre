# Visual language

Status: v1. Owner: Design (`design/`). Timeline implements; this file does not invent PixiJS APIs.

The centrepiece is a dark, time-linear horizontal rail of **orbital** launches. Each flown flight is the rocket that flew — a 2D drawing, not a 3D model and not a logo. On prompt, that vehicle plays a takeoff. Everything else on the page is chrome around that window.

## Tone

Documentary. Quiet. Factual.

- Do **not** sensationalize. No fireballs-for-drama, no disaster typography, no “breaking” chrome, no victory-lap flourishes on landings.
- Success, failure, and the not-yet-flown sit on the **same** rail, same scale, same drawing rules. Status is a caption and a colour treatment, not a different genre of picture.
- The site is a catalogue window, not a launch-day broadcast.

Locked product rules this language must not reopen:

- Default rail is `class=orbital` only (Decision 13). New Shepard, SpaceShipTwo, and V-2 stay off the rail.
- Greyed future: desaturated, no plume, **no takeoff** (Decision 22). See [`future-greyed.md`](future-greyed.md).
- Failures freeze at the `failure` beat, desaturate, factual caption. See [`failure-depiction.md`](failure-depiction.md).

## Surface

| Surface | Role | Treatment |
| --- | --- | --- |
| Rail canvas | The window | Void background (`--sc-bg-void`). Rockets stand on an implied pad line. Year ticks along the bottom. |
| Vehicle sprite | Identity | Family glyph → silhouette → detailed 2D stack. Nose `+Y` (up). Time is `+X`. |
| Prompted play | What happened | Kinematic tracks + beats. One animation at a time. Plume only while playing and only after `ignition`. |
| Focus card | Facts | Name, NET, vehicle, status, `is_current` summary (or a factual status line), sources. Overlay; the rail stays visible. |
| Site chrome | Shell | Header, about, API docs link. Recedes. No competing illustration. |

Do not put marketing art, crew portraits, pad photography, or Earth-from-orbit plates on the rail.

## Layout grammar

- **X = time.** `net` (bucket start for coarse `netPrecision`) maps to a time-linear axis. Dense years cluster; year ticks stay honest. The client computes this from `GET /v1/timeline/index`.
- **Y = pad.** Vehicles rest on one shared pad line. Play moves stages in family coordinates (`origin: pad`, `x: downrange`, `y: up`, `unit: stackHeight`). Screen-Y is inverted from family-Y; Timeline converts.
- **One selected vehicle.** Hover or keyboard focus raises LOD. Click / `Space` meaning depends on `greyed` and flown status — see Input below.
- **Virtualize.** Only on-screen sprites plus two viewports. Off-screen vehicles do not exist as display objects.

## Level of detail

Sizes are **CSS pixels of sprite width** on the rail (vehicle is taller than wide). Timeline swaps `AssetRef.lod` using the thresholds below, not at zoom-name guesses.

| LOD | Looks-right width | Asset | What must read |
| --- | --- | --- | --- |
| Cluster | — | Year-stack badge, not a rocket | Count in that cluster. No family identity. |
| `glyph` | **8–16 px** | Family glyph | “This is an R-7 / Falcon 9 / Shuttle,” not stage count. **No plume.** |
| `silhouette` | **24–48 px** | Stack silhouette | Stage count and overall proportion. **No plume** at rest. |
| `detailed` | **56–96 px** | Vehicle-accurate 2D | Config-level drawing (Block 5 vs earlier, side boosters, fairing shape). **No baked plume.** |
| Play | same as `detailed` | `detailed` + tracks | Stages separate, payload deploys, booster returns when the flight did. Plume is a **player overlay**, never pixels in the SVG. |

Looks-right widths are paint targets, not swap edges. Let `w` be sprite width in CSS px. Cluster badges replace a sprite when layout has clustered that `publicId` (not a width rule). Otherwise:

```text
switch up:    glyph → silhouette at w ≥ 24
              silhouette → detailed at w ≥ 56
switch down:  detailed → silhouette at w < 52
              silhouette → glyph at w < 20
floor / ceil: w < 8  stay glyph (no smaller asset)
              w > 96 stay detailed
```

The 17–23 and 49–55 bands stay on the **current** LOD until they cross a threshold above. That 4 px hysteresis is below the next LOD’s **low** edge (24 − 4 = 20, 56 − 4 = 52), so a sprite sitting at 16–20 px does not oscillate.

Assets live at `/assets/visual/{familyId}/{lod}.{svg\|png}`. Missing family → `_generic` (silhouette by stage count). Long tail stays generic until a family file exists.

Full paint rules: [`rocket-depiction-rules.md`](rocket-depiction-rules.md). Tokens: [`typography-color.md`](typography-color.md).

## Colour role (summary)

Dark void, muted metal rockets, brass focus — not neon space-opera.

- Flown success: full metal palette, no extra glow.
- Greyed future: desaturate to 18% remaining saturation, no plume, not playable.
- Failure freeze: desaturate to 22% remaining saturation **after** the `failure` beat; motion stops.
- Status ink is muted (`--sc-status-*`). Never alarm-red, never lime “GO”.

## Motion

- Rest pose is the stacked vehicle on the pad, `t = 0`, engines dark.
- Play starts only from a focused vehicle that is **not greyed** and whose `status` is not `scrubbed` or `cancelled` (click or `Space`). First frame < 150 ms (assets preloaded at focus LOD).
- Duration comes from the family spec (`12000–25000 ms` typical). Do not ease into a “hero shot” after SECO; end on the last track sample.
- One play at a time. Starting another cancels the current play and returns that vehicle to rest (full metal, unfrozen). Failure freeze is a play-state, not a rail recolour — see [`failure-depiction.md`](failure-depiction.md).
- Greyed: **`play()` is a no-op.** Not a muted pad-hold. Not a 0%-opacity plume. See Decision 22.
- `scrubbed` / `cancelled`: card only, `play()` no-op, rest metals, no plume. Not the greyed path unless `greyed` is also true.
- Failure: clock stops on the `failure` beat. No debris emitters. See [`failure-depiction.md`](failure-depiction.md).

## Input

Resolve left to right: `greyed === true` first, then `status ∈ {scrubbed, cancelled}`, then flown. Failure freeze is a play-state — see [`failure-depiction.md`](failure-depiction.md).

| Input | Flown (`greyed === false`, not scrubbed/cancelled) | `status ∈ {scrubbed, cancelled}` | `greyed === true` |
| --- | --- | --- | --- |
| Click vehicle | Idle: start play. Clock running: open the card. Frozen at `failure`: open/focus the card (already opened at the beat). | Open the card (`Scrubbed.` / `Cancelled.`). `play()` no-op. Rest metals, no plume. | Open scheduled card + sources only |
| `Space` (focused vehicle) | Idle: start play. Clock running: open the card. Frozen: replay from `t = 0` through the freeze. | Same as click: card only, **never** play | Same as click: card + sources only, **never** play |
| Click empty rail / Esc | Dismiss card; cancel play back to rest (full metal, unfrozen) | Dismiss card | Dismiss card |
| Hover | Raise toward `silhouette` / `detailed` | Same LOD swap; rest metals; no plume | Same LOD swap; still no plume |

Host node may set `tabIndex=0`. A parallel text-list fallback is a v1 non-goal. `Space` on the focused vehicle is the a11y commitment.

## What v1 does not look like

- Photoreal 3D, engine-bell chrome, volumetric smoke.
- Suborbital tourist vehicles featured onto the default rail.
- Sound, countdown clocks, or “T−00:00” theatre on the rail.
- Social proof, avatars, or comment chrome.
- Explosion sprites, shatter meshes, or blood-orange full-bleed failure screens.

Stage-separation timing and per-family storyboards land in PR-C02. This file is the language those storyboards must speak.
