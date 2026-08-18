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

## JSR / GCAT ingest

```text
python -m space_centre_researcher jsr-backfill --limit 100
python -m space_centre_researcher jsr-backfill --since 1957-10-04T00:00:00Z --out -
```

Structured TSV only (`O.tsv` / `F.tsv` / `E.tsv`). CC-BY; cite GCAT (see `docs/sources.md`).

## Reconcile

Match JSR drafts to existing `external_ids` (`jsr`, `cospar` series, `ll2`) via a snapshot file or `GET /v1/launches?externalSystem=&externalValue=`. Never pages the catalog. Never opens Postgres. `--api` COSPAR match is `public_id` only; use `--existing` when the stored URL is `sc-…` and COSPAR lives on `cospar_series`.

```text
python -m space_centre_researcher reconcile --jsr out/jsr.json --existing out/ll2.json
python -m space_centre_researcher reconcile --jsr out/jsr.json --api http://127.0.0.1:8080
```

JSR wins historical terminal states; LL2 wins future NET. Conflicts write to `out/conflicts.json`.

See `docs/sources.md` for ToS, the 15/h free tier, and GCAT attribution.
