# Failure depiction

Status: v1. Implements architecture Decision 20 (review) and the Timeline failure rule. **Do not sensationalize.**

Flown failures stay on the rail as the rocket that flew (or that was lost on the pad). They are playable. They are not greyed. They are not a different art style until the clock hits the `failure` beat.

## Rule

At the `failure` beat: **freeze, desaturate, factual caption.**

- Do **not** explode-for-spectacle.
- Do **not** emit debris, fireballs, shatter meshes, shock rings, or a red full-bleed card.
- Do **not** write headlines (“Disaster”, “Explodes”, “Lost with crew”).
- Agent-drafted failure summaries are `needs_review` and **not** `is_current`. The card never shows them.

## When a flight is a failure

`status ∈ {failure, partial_failure, prelaunch_failure}`.

The visual-spec marks the moment with a beat `type: "failure"` (often via `launch_visual_bindings.extraBeats`, e.g. `t: 0.31`). If a binding has no `failure` beat:

| Status | Fallback `t` | Pose |
| --- | --- | --- |
| `prelaunch_failure` | `0` | Rest stack on the pad. Do not light engines. |
| `failure` | `0.35` | Ascent stack, still together, small +Y. No breakup drawing. |
| `partial_failure` | last beat before `deploy` / `landing`, else `0.8` | Hold the last honest pose (orbit-ish or post-SECO). |

Prefer a researched `extraBeats` entry (PR-C02 / C03). The fallback exists so `_generic` + synthetics never invent an explosion.

`scrubbed` and `cancelled` are **not** failures. They are not playable takeoffs: `play()` is a no-op, rest metals, no plume, card only (`Scrubbed.` / `Cancelled.`, `--sc-status-scheduled`). They are not on the greyed-future path unless `greyed` is also true. See the input table in [`visual-language.md`](visual-language.md).

## Play contract

Failures are flown (`greyed === false`). Click / `Space` **does** start `play()`.

```text
t = 0                    rest pose, full metal, plume off
ignition … failure-ε     normal play, plume allowed
t = failure beat         STOP the clock
                         hide plume immediately
                         apply failure mix (sat 0.22, lum 0.78, alpha 1.00; not saturate())
                         hold every stage at that sample (including escape_tower)
                         open or update the card with the factual caption
t > failure              must not sample tracks; must not loop; must not “fall”
                         Soyuz T-10-1 is not an exception — see storyboards/failure-freeze.md
```

Click while frozen opens or focuses the card (already opened at the beat). A second `Space`, or any explicit re-prompt, replays from `t = 0` through the freeze — it does not resume past the beat.

Starting a *different* vehicle’s play returns this one to **rest** (full metal, unfrozen). The failure treatment is a play-state, not a permanent recolour of the rail icon. At rest, a failed flight looks like every other flown stack; the card (once opened) carries the status.

## What freeze looks like

- Stages stay where the tracks put them at `t_failure`. Challenger-class: an intact (or already-separating, if the track says so) stack, stopped. **No** Y-shaped branching plume, no SRB-away cartoon.
- Columbia-class is a reentry loss. v1 takeoff play runs a normal ascent and has **no** reentry track. Do not invent a breakup on the way up. Put `failure` at `t = 1` (end of the ascent spec) or omit extra motion and let the card carry the fact. The rail does not stage a reentry death.
- Nedelin / Amos-6 (`prelaunch_failure`): `failure` at `t = 0` (or immediately after a hold-down). The vehicle never leaves the pad. **No pad fireball.** Play is a one-frame freeze + card.
- N-1, CRS-7, Long March 5 Y2, Starship IFT failures: freeze at the researched beat. If tracks are still `_generic`, use the fallback `t` above — a quiet stop, not a custom crash.

Lost booster on an otherwise successful or partial flight: freeze **that stage** at the last sample before touchdown; the rest of the stack may finish. Still no wreck sprite.

## Caption

On freeze — and whenever the card is open for that `publicId` — show exactly one of:

1. `GET /v1/launches/{id}/summary` → the `is_current` body (plain text, 1–3 sentences), or
2. If there is no current row: the factual status line only:
   - `Failure.`
   - `Partial failure.`
   - `Prelaunch failure.`

If `pendingReview: true`, **do not** show the pending draft. Do not show a “review pending” badge on the public card (no review UI in v1).

Caption type: `--sc-type-body` for `is_current`, `--sc-type-status` for the factual status line. Colour: `--sc-ink-muted` / `--sc-status-failure` (or `--sc-status-partial` / `--sc-status-prelaunch`). Never white-on-red.

Sources on the card use the Researcher-weighted set (official reports first: Rogers, CAIB, Nedelin literature, CRS-7, Amos-6 statements, IFT reports). Design does not rewrite them.

## Colour and sound

Tokens from [`typography-color.md`](typography-color.md):

| | Value |
| --- | --- |
| Failure matrix | `sat 0.22`, `lum 0.78`, `alpha 1.00` |
| Card mark | 2 px `--sc-status-failure` (`#8A6B6B`) on the card edge |
| Plume | off at freeze and for the rest of that play |

No rumble, no explosion sample. v1 has no sound.

`prefers-reduced-motion: reduce`: jump to the failure-beat pose and apply the matrix; do not interpolate the ascent.

## Do not sensationalize

This is the review criterion for the file and for later storyboards.

| Allowed | Not allowed |
| --- | --- |
| Clock stops | Particle explosion, fireball sprite, screen shake |
| Desaturate the existing drawing | Recolour the rocket crimson / charcoal wreck |
| Factual `is_current` or `Failure.` | “DISASTER”, casualty counts as a banner, emoji |
| Official-report sources | Unreviewed Agent prose |
| Same card chrome as success | Modal takeover, black-letter mourning frame |
| Prelaunch: still on the pad | Animated pad inferno (Nedelin, Amos-6) |
| Shuttle losses: freeze or end-of-ascent | Replay of breakup plumes or reentry plasma |

If a storyboard in PR-C02 is more dramatic than this table, the storyboard is wrong.

## Greyed vs failed

| | Greyed future | Flown failure |
| --- | --- | --- |
| `greyed` | `true` | `false` |
| Play | **No.** Decision 22 | Yes, up to the freeze |
| Rest appearance | Always desaturated, no plume | Full metal until play hits `failure` |
| Click / `Space` | Scheduled card + sources only | Idle: play through freeze + card. Frozen click: card. Frozen `Space`: replay from `t = 0`. |

Do not desaturate failed vehicles on the rail at rest “so people know.” That collapses Decision 22’s signal (not yet flown) into a mood. Status is on the card.
