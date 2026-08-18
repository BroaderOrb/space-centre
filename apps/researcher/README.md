# researcher

Python CLI. Gather launches from Sputnik onward, summarise outcomes, index primary sources, own Agent prompts.

Writes JSON or `POST`s to the API. **Never opens Postgres.** No HTML scraping.

Historical backfill is Researcher-only (one LL2 quota). Promotion to prod is `:batch` via `fly proxy 8081:8081`.

## LL2 ingest

```text
# Default: 15 req/hour. Paid ingest: set LL2_API_KEY and LL2_RATE_LIMIT_PER_HOUR.
set LL2_API_KEY=...
python -m space_centre_researcher ll2-backfill --limit 100
python -m space_centre_researcher ll2-backfill --since 2026-08-01T00:00:00Z --out -
```

Emits `LaunchDraft` JSON to `apps/researcher/out/` (gitignored) or stdout (`--out -`).

See `docs/sources.md` for ToS, the 15/h free tier, and the paid-tier assumption.
