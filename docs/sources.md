# Sources

Adapter terms, rate limits, and attribution. Structured / licensed sources first. HTML is a last resort and is **not** used by the v1 Researcher CLI.

`retrieved_at` is stored on each emitted source row. Secrets (`LL2_API_KEY`) stay in the environment — never in the repo.

## Launch Library 2 (The Space Devs)

- Product: [thespacedevs.com/llapi](https://thespacedevs.com/llapi)
- API docs: [ll.thespacedevs.com/docs](https://ll.thespacedevs.com/docs/)
- Production base: `https://ll.thespacedevs.com/2.3.0/`
- Development (`lldev`): stale, unthrottled. Never production ingest.

### Terms / attribution

The Space Devs publish LL2 as a structured API. Data is free to access within the published rate limits. Do not scrape `ll.thespacedevs.com` or thespacedevs.com HTML when the JSON API exists — this adapter does not.

Attribute Launch Library 2 / The Space Devs ([thespacedevs.com](https://thespacedevs.com/)). Historic LL2 rows themselves cite McDowell GCAT; ingest that catalog from GCAT's TSV, not by scraping LL2 HTML.

Auth: `Authorization: Token <LL2_API_KEY>` from a Patreon key minted at [thespacedevs.com/supportus](https://thespacedevs.com/supportus). `GET /api-throttle/` does not count toward the quota.

### Rate limits

| Tier | Limit | Notes |
| --- | --- | --- |
| Free (no key, per IP) | **15 requests/hour** | Cannot run Researcher historical backfill concurrently with the Agent. |
| Paid / Patreon (per key) | Higher, plan-dependent | **Production ingest assumes a paid or Patreon key.** |

One quota (architecture Decision 16): a single `LL2_API_KEY` plane. Historical backfill is **Researcher-only** and serialized. The Agent calls LL2 only incrementally (typically 1–3 requests/day) since the `agent_runs` cursor.

Do **not** run `researcher ll2-backfill` against production LL2 after 05:00 UTC on days the Agent is live. Prefer laptop → branch API during waking hours; Agent on Fly otherwise.

The client paces at `LL2_RATE_LIMIT_PER_HOUR` (default **15**) and backs off on HTTP 429 (`Retry-After` or exponential, max 4 attempts). Paid ingest should raise the env cap to the purchased tier; 429 is still honored.

### What we take

Structured JSON only: `GET /launches/` (`mode=normal`). Incremental filter is `last_updated__gte`. No pad, crew, or detailed orbital elements are copied onto `LaunchDraft` (v1 non-goals).

## Jonathan McDowell JSR / GCAT

- Product: [General Catalog of Artificial Space Objects](https://planet4589.org/space/gcat/)
- Structured launch lists (TSV): `https://planet4589.org/space/gcat/tsv/ldes/`
- This adapter fetches **O.tsv** (orbital), **F.tsv** (orbital failures), **E.tsv** (pad explosions). Not HTML.

### Terms / attribution

GCAT is released under **Creative Commons CC-BY**. Use is allowed with a citation.

Short citation: data from GCAT (J. McDowell, planet4589.org/space/gcat).

Full citation: McDowell, Jonathan C., 2020. General Catalog of Artificial Space Objects, Release 1.8.5, https://planet4589.org/space/gcat

Do **not** scrape planet4589.org HTML when the TSV exists. `retrieved_at` is stored on each emitted source row. No API key.

### Rate limits

Static TSV files. The client paces at `JSR_RATE_LIMIT_PER_HOUR` (default **30**) and backs off on HTTP 429 (`Retry-After` or exponential, max 4 attempts). A backfill is three GETs (O/F/E) unless incrementally re-fetched.

### What we take

Structured TSV only. Launch-level rows (not the object-level `launchlog.tsv`). No pad, crew, or detailed orbital elements are copied onto `LaunchDraft`.

### Reconcile

`researcher reconcile` matches on `external_ids` (`jsr`, `ll2`) and COSPAR series (`cospar_series` / COSPAR `public_id`). Against a live API it uses **`GET /v1/launches?externalSystem=&externalValue=`** (one card or 404) or **`GET /v1/launches/{public_id}`** — never a catalog page, never Postgres.

`--api` COSPAR lookup is **public_id only**. A stored `sc-…` row whose `cospar_series` is `1957-001` will not be found by `GET /v1/launches/1957-001` until the API can look up `cospar_series`. Use `--existing` (snapshot JSON) for that case so the `sc-` URL is kept.

JSR wins historical terminal states (status **and** flown NET). LL2 wins future NET only while the launch is still on the upcoming slate. Disagreements go to the conflict report; both sources stay on the draft.

## Later adapters (not in this PR)

| Source | Role |
| --- | --- |
| Operator manifests | Config, booster serials, recovery |
| Wikidata | Stable Q-ids, never source of truth |
| Wikipedia / HTML primary docs | Fallback only; check robots/ToS |
