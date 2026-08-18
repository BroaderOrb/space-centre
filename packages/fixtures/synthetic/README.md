# synthetic fixtures

**Not historical.** Invented IDs, invented names, no research. Timeline develops against these files until the API is ready. Do not treat `Synth-*` names or `sc-synth-*` ids as real flights.

Compact card / index row shape (same in both files):

| Field | Notes |
| --- | --- |
| `publicId` | `sc-synth-…` only |
| `net` | ISO-8601 timestamptz; coarse `netPrecision` snaps to bucket start |
| `netPrecision` | `second` \| `minute` \| `hour` \| `day` \| `month` \| `quarter` \| `year` |
| `name` | Display only; names collide on purpose |
| `vehicleFamily` | `_generic` (Week 0 visual-spec binding) |
| `status` | Mix of flown and scheduled |
| `greyed` | Derived: scheduled/tbd/go/hold, or `net` after 2026-08-18 and not terminal |
| `class` | `orbital` on every row; none featured |
| `featured` | always `false` |

Envelope: `{ generatedAt, count, items }`.

## `launches-50.json`

50 compact cards spanning 1957–2027. Some 2026–2027 rows are future and greyed. Mixed `success` / `failure` / `scheduled` (plus a few other catalog statuses). Use this as the default Timeline rail fixture.

## `year-400.json`

400 compact index rows in calendar year 2025, clustered for density / clustering perf tests. Same shape as `launches-50.json`. Not a researched 2025 catalog.

Historical researched flights belong in `packages/fixtures/historical/` (later track).
