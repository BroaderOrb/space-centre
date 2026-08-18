# Greyed future launches

Status: v1. **This file is the Decision 22 rule.** Timeline implements it; the player must not invent a pad-hold.

## Decision 22 (locked)

Greyed future launches are **desaturated, no plume, no takeoff**.

Click or `Space` shows the **scheduled card and sources only**. The animation never plays.

`play()` is a **no-op** when `greyed === true`, even if the family spec has tracks, beats, and a plume overlay.

This closes the pad-hold vs no-play fork. A muted ignition, a 0%-opacity plume, a one-metre hop, or a paused `t = 0` “hold-down” **is a bug**.

## What “greyed” means

Derived, not stored (API already returns it on index and card rows):

```text
greyed  ⇔  status ∈ {scheduled, tbd, go, hold}
        OR (net > now() AND status is not a terminal flown state)
```

Terminal flown states: `success`, `partial_failure`, `failure`, `prelaunch_failure`. `in_flight` is not greyed and is not a failure freeze; treat as flown rest until the next index refresh.

When the same UUID flies, `greyed` flips false, the stack unsaturates, and click / `Space` become play. No second row, no cross-fade theatrics — swap the treatment on the next payload.

## Visual treatment

Apply the greyed ColorMatrix from [`typography-color.md`](typography-color.md) for the whole time the vehicle is on the rail, including hover and selection:

| | Value |
| --- | --- |
| Remaining saturation | **0.18** |
| Luminance multiply | **0.72** |
| Sprite alpha | **0.85** |
| Plume | **off** — do not instantiate the overlay |
| Focus ring | still `--sc-focus` when selected (so keyboard users can find it) |
| LOD | same looks-right widths and swap thresholds as flown (`visual-language.md`: up at 24 / 56, down at 20 / 52) |

Use the matrix, not a flat `#9AA3B5` tint, so an R-7 glyph and a Falcon glyph stay distinguishable.

Static assets must already be flameless ([`rocket-depiction-rules.md`](rocket-depiction-rules.md)). Greyed does not get a special “ghost” SVG.

Do not add a lock icon, a clock badge, or the word `FUTURE` on the sprite. The treatment *is* the signal. The card names the state.

## Interaction

| Input | Behaviour |
| --- | --- |
| Click the vehicle | Open the scheduled card. **Do not** call `play()`. |
| `Space` on the focused vehicle | Same as click: card only. **Never** takeoff. |
| Hover | LOD up as usual; matrix stays; plume stays off |
| `play()` from host / tests | Return immediately. No clock, no first frame of motion, no asset prefetch for tracks required |
| Esc / click empty rail | Dismiss the card |

One card at a time. The rail stays visible behind it.

Keyboard `Space` is the v1 a11y commitment (architecture non-goal: no parallel text list). Greyed vehicles must remain focusable so the card is reachable without a pointer.

## Scheduled card (contents only)

The card is facts about a flight that has not happened. Do not preview an animation. Do not speculate.

Required:

| Field | Source | Type |
| --- | --- | --- |
| Name | card / launch `name` | `--sc-type-title` |
| Vehicle | `vehicleFamily` + config display name | `--sc-type-kicker` |
| NET | `net` + `netPrecision` | `--sc-type-body` / mono if second or minute |
| Status line | `Scheduled.` / `TBD.` / `Go.` / `Hold.` | `--sc-type-status`, `--sc-status-scheduled` |
| Sources | `GET /v1/launches/{id}/sources` | `--sc-type-caption` list, title + kind |

Optional if present: destination (`payload_groups.destination`), primary payload group name.

Forbidden on this card:

- Play button, “watch takeoff”, scrubber, or any control that calls `play()`
- A summary that predicts outcome
- Unreviewed Agent prose
- Countdown-to-zero theatre

NET follows `netPrecision`. Do not display `2026-11-01T00:00:00Z` as an exact second when precision is `month` or `quarter`. Spell the bucket (“November 2026”, “Q3 2026”).

Card chrome tokens: `--sc-bg-panel`, `--sc-card-width` 320 px, 2 px `--sc-status-scheduled` edge mark.

## Default rail

Greyed rows still obey Decision 13: the centrepiece query is `class=orbital&includeFeatured=false`. A scheduled New Shepard does not appear. Do not sneak suborbital futures onto the rail as “coming soon” decorations.

## Implementation checklist (Timeline)

- [ ] `greyed === true` ⇒ `play()` returns without starting the beat clock.
- [ ] Click and `Space` open the scheduled card + sources; they do not toggle play.
- [ ] Greyed mix `sat=0.18`, `lum=0.72`, `alpha=0.85` (custom matrix in `typography-color.md`; **not** `ColorMatrixFilter.saturate(0.18)`).
- [ ] Plume overlay not constructed (or constructed hidden and never shown).
- [ ] No pad-hold pose distinct from rest.
- [ ] Tests on `packages/fixtures/synthetic` include at least one greyed future: assert no takeoff and card-only on click / `Space`.

## Do not sensationalize

A future flight is a scheduled machine, not a teaser trailer. No glow-up when NET is this week, no “next launch” hero scale, no livestream chrome. Same size, same pad line, quieter colour.
