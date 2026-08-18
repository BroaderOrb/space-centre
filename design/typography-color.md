# Typography and colour

Status: v1. Tokens Timeline and `apps/web` must share. No webfont license in v1 — system stacks only.

Companion: [`visual-language.md`](visual-language.md). Greyed matrix: [`future-greyed.md`](future-greyed.md). Failure matrix: [`failure-depiction.md`](failure-depiction.md).

## Type stacks

```text
--sc-font-ui:   ui-sans-serif, system-ui, "Segoe UI", Roboto,
                "Helvetica Neue", Arial, sans-serif;
--sc-font-mono: ui-monospace, "Cascadia Mono", "SF Mono", Menlo,
                Consolas, monospace;
```

Use `--sc-font-ui` for chrome, cards, year ticks, captions. Use `--sc-font-mono` only for `public_id`, COSPAR, and NET when `netPrecision` is `second` or `minute`.

Do not load Inter / Plex / a display face in v1. Do not set rocket labels in a stencil / “NASA worm” pastiche.

## Type scale

Sizes are CSS `px`. Line-height is unitless. Weight is system `400` / `500` / `600` only.

| Token | Size / line | Weight | Use |
| --- | --- | --- | --- |
| `--sc-type-tick` | 11 / 1.25 | 500 | Year ticks, cluster count |
| `--sc-type-caption` | 12 / 1.35 | 400 | Source titles, NET precision note, “greyed” helper |
| `--sc-type-status` | 13 / 1.35 | 500 | Factual status line (`Failure.`, `Scheduled.`, `Scrubbed.`) |
| `--sc-type-body` | 14 / 1.45 | 400 | Card summary (`summaries.body`, 1–3 sentences) |
| `--sc-type-title` | 16 / 1.35 | 600 | Launch name on the card |
| `--sc-type-kicker` | 11 / 1.25 | 500 | Vehicle family + config above the title; letter-space `0.04em`; uppercase |

Tabular figures on ticks and NET (`font-variant-numeric: tabular-nums`).

**Card measure:** title and body wrap at **36 ch**. Card width **320 px** (`--sc-card-width`), padding **16 px**, radius **6 px**. Do not set summary text larger than `--sc-type-body` to “give it weight.”

**Rail labels:** vehicles themselves have **no** nameplate at `glyph` / `silhouette`. A name appears only on the focus card or, at `detailed` while hovered, a single `--sc-type-caption` string above the stack (name only, not status).

## Colour tokens

All values are sRGB hex. Names are the contract; do not invent a second palette in CSS or PixiJS.

### Surfaces

| Token | Hex | Use |
| --- | --- | --- |
| `--sc-bg-void` | `#0B0E14` | Rail canvas, site background |
| `--sc-bg-panel` | `#141821` | Focus card, header bar |
| `--sc-bg-panel-raised` | `#1B2030` | Card header strip, source rows on hover |
| `--sc-bg-pad` | `#12151C` | Implied pad band under the stack (4 px, full rail width) |
| `--sc-line` | `#2A3144` | Card border, tick stems |
| `--sc-line-strong` | `#3D4660` | Focused card border, “now” tick stem |

### Ink

| Token | Hex | Use |
| --- | --- | --- |
| `--sc-ink` | `#E8ECF4` | Title, primary card text |
| `--sc-ink-muted` | `#9AA3B5` | Body, kicker, source title |
| `--sc-ink-dim` | `#6B7385` | Year ticks, captions, helper |
| `--sc-ink-inverse` | `#0B0E14` | Text on `--sc-focus` chips only (rare) |

Body text on `--sc-bg-panel` is `--sc-ink-muted` at 14 px. That pairing meets ~7:1. Do not put `--sc-ink-dim` on void for anything longer than a tick.

### Metals (flown, resting or playing, not greyed, not failure-frozen)

Paint the **SVG fills** with these. Distant glyphs may flatten to two stops (body + accent).

| Token | Hex | Use |
| --- | --- | --- |
| `--sc-metal-white` | `#D6DCE8` | White / ice paint (Saturn, Shuttle stack, fairing light) |
| `--sc-metal-grey` | `#8B93A7` | Bare metal, interstage |
| `--sc-metal-dark` | `#3A4154` | Dark paint, thermal blankets |
| `--sc-metal-black` | `#1A1D26` | Black zones, window band, Starship heat-tile mass |
| `--sc-metal-fairing` | `#C9B8A0` | Composite / beige fairings, payload group glyph |
| `--sc-metal-stripe` | `#8A4540` | A single ID stripe when the real vehicle has one (Soyuz, some Atlas). Never a “livery glow.” |

`_generic` uses `--sc-metal-grey` body + `--sc-metal-dark` upper. No stripe.

### Status (ink and 2 px card-edge mark — not a full-bleed banner)

| Token | Hex | Use |
| --- | --- | --- |
| `--sc-status-success` | `#7A8F7A` | Optional 2 px mark on success cards. Not a green check animation. |
| `--sc-status-failure` | `#8A6B6B` | Status line + 2 px mark after freeze. **Not** `#FF0000`. |
| `--sc-status-partial` | `#8A8060` | Partial failure mark |
| `--sc-status-scheduled` | `#6B7385` | Greyed kicker (`Scheduled.`, `TBD.`, `Go.`, `Hold.`) and scrubbed/cancelled (`Scrubbed.`, `Cancelled.`) |
| `--sc-status-prelaunch` | `#7A7068` | `Prelaunch failure.` |

Do not colour the **rocket body** with status tokens. The stack stays metal (or desaturated metal). Status lives on the card. `scrubbed` / `cancelled` use rest metals and this scheduled token on the card — not the greyed matrix — unless the API `greyed` flag is also true.

### Focus and time

| Token | Hex | Use |
| --- | --- | --- |
| `--sc-focus` | `#C4B07A` | 1.5 px focus ring around the selected stack; keyboard ring on the host |
| `--sc-now` | `#A8B4C8` | “Today” tick on the axis |
| `--sc-cluster` | `#3D4660` | Cluster badge fill; count in `--sc-ink` |

### Plume (player overlay **during play only**)

| Token | Hex | Use |
| --- | --- | --- |
| `--sc-plume-core` | `#F4E8C8` | Inner cone |
| `--sc-plume-mid` | `#E0A060` | Mid |
| `--sc-plume-edge` | `#C06030` | Edge, 40% alpha |

Plume exists only after the `ignition` beat, only on stages whose track `visible === true`, and only while the clock is running. **Never** on greyed vehicles. **Never** after a failure freeze. **Never** baked into glyph / silhouette / detailed assets.

## Treatment matrices (implement these numbers)

`sat` is **remaining saturation** versus the metal original (`1` = unchanged, `0` = rec. 601 luma grey). `lum` multiplies RGB after the sat mix. `alpha` is sprite alpha.

**Do not** pass these `sat` values to PixiJS `ColorMatrixFilter.saturate()`. That API is a different unit: `0` is identity and a positive amount *increases* saturation, so `saturate(0.18)` would punch colour, not implement Decision 22. Build `out = mix(Y, rgb, sat) * lum` yourself (and set sprite `alpha`). Hover `lum 1.04` is `out = rgb * 1.04` with `sat` unused.

Rec. 601 luma: `Y = 0.299 R + 0.587 G + 0.114 B`.  
`out = mix(Y, rgb, sat) * lum`.

| State | sat | lum | alpha | Plume | Notes |
| --- | --- | --- | --- | --- | --- |
| Flown, rest | 1.00 | 1.00 | 1.00 | off | Default |
| Flown, playing | 1.00 | 1.00 | 1.00 | on after `ignition` | |
| Flown, hover (not selected) | 1.00 | 1.04 | 1.00 | off | Tiny lift, no outline except selected |
| Selected, flown | 1.00 | 1.00 | 1.00 | per play | `--sc-focus` ring |
| **Greyed future** | **0.18** | **0.72** | **0.85** | **off** | Decision 22. Tint `#9AA3B5` is **not** a substitute; use the matrix so family metals stay distinguishable. |
| Failure freeze | 0.22 | 0.78 | 1.00 | off | Applied **at** the `failure` beat, not at rest. Resting pre-play uses flown-rest metals. |
| Cluster badge | — | — | 1.00 | — | `--sc-cluster`; not a rocket |

PixiJS `ColorMatrixFilter.matrix` is a 5×4 row-major array `[rr, rg, rb, ra, ro, …]`. Offsets are 0; alpha row is identity. Sprite `alpha` is **not** in the matrix.

```text
greyed  (sat 0.18, lum 0.72) + sprite.alpha = 0.85
[ 0.3061, 0.3466, 0.0673, 0, 0,
  0.1765, 0.4762, 0.0673, 0, 0,
  0.1765, 0.3466, 0.1969, 0, 0,
  0,      0,      0,      1, 0 ]

failure freeze  (sat 0.22, lum 0.78) + sprite.alpha = 1.00
[ 0.3535, 0.3571, 0.0694, 0, 0,
  0.1819, 0.5287, 0.0694, 0, 0,
  0.1819, 0.3571, 0.2410, 0, 0,
  0,      0,      0,      1, 0 ]
```

Hysteresis on the greyed flag: it is derived server-side (`greyed` on the index/card). Do not locally re-derive from `net` except as a last-resort fixture path; if you do, the same rule as the API: `status ∈ {scheduled, tbd, go, hold}` **or** (`net > now` and status is not a terminal flown state).

## Shadows and effects

- Card: `0 8px 24px rgba(0, 0, 0, 0.35)`. No extra outer glow.
- Focus ring: 1.5 px `--sc-focus`, 2 px gap, no blur.
- No bloom, no engine glow on the rail, no vignette, no film grain.
- Reduced-motion (`prefers-reduced-motion: reduce`): skip takeoff interpolation; jump to the last legal pose (rest, or the failure-beat pose if the user already prompted a failure flight). Greyed still never plays.

## Contrast checklist

| Pair | Minimum |
| --- | --- |
| `--sc-ink` on `--sc-bg-panel` | 4.5:1 (titles) |
| `--sc-ink-muted` on `--sc-bg-panel` | 4.5:1 (body) |
| `--sc-ink-dim` on `--sc-bg-void` | ticks only |
| `--sc-focus` ring against void | visible at 1.5 px; do not rely on colour alone — selection also raises LOD |

Do not place `--sc-status-failure` at less than 13 px. Do not invert the card to white-on-red for failures.
