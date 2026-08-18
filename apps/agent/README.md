# agent

Daily job on Fly.io (`space-centre-agent` scheduled Machine, `daily` bucket). Uses `XAI_API_KEY` and Researcher-owned prompts from `packages/prompts`.

<<<<<<< HEAD
Talks only to `SC_API_BASE` (prod: `http://space-centre-api.internal:8081`). 6PN `.internal` is IPv6-only; use `http://`, never `https://`. No `DATABASE_URL`. Idempotent. Incremental.

Fly secrets (names only): `XAI_API_KEY`, `LL2_API_KEY`, `SC_SERVICE_TOKEN`. Falsey `AGENT_WRITES_ENABLED` dry-runs `python -m agent` (no POST). The API flag is separate (`:batch` `409 agent_live`).
=======
Talks only to `SC_API_BASE` (prod: `http://space-centre-api.internal:8081`). No `DATABASE_URL`. Idempotent. Incremental.
>>>>>>> c8cedcafb4bdbd1a7f1339faae70b62a9a8ebf88

Default model: `grok-4.6`.

Writes go through `/v1/internal/*` with `SC_SERVICE_TOKEN` (`launches:write` only). `Idempotency-Key` is `agent-{date}-{launch_public_id}-{prompt_tag}`.

```text
python -m agent                 # incremental daily run (needs XAI, SC, LL2 keys)
python -m agent --offline       # recorded LL2 fixtures; no xAI; dry-run writes
python -m agent --dry-run       # log intended writes; no POST
python -m agent --limit 20      # cap launches this run (default 50)
```

`--offline` replays `packages/fixtures/ll2` and does not need `XAI_API_KEY`, `LL2_API_KEY`, or `SC_SERVICE_TOKEN`. `--dry-run` logs intended `/v1/internal` writes and does not POST. `--limit` is a launch cap (default 50), not an xAI-call cap — a new failure can invoke extract + sources + summarize. Historical backfill is not this job. Do not put a live key in CI. One LL2 quota (`LL2_API_KEY`).
