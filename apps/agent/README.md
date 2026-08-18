# agent

Daily job on Fly.io (`space-centre-agent` scheduled Machine, `daily` bucket). Uses `XAI_API_KEY` and Researcher-owned prompts from `packages/prompts`.

Talks only to `SC_API_BASE` (prod: `http://space-centre-api.internal:8081`). 6PN `.internal` is IPv6-only; use `http://`, never `https://`. No `DATABASE_URL`. Idempotent. Incremental.

Fly secrets (names only): `XAI_API_KEY`, `LL2_API_KEY`, `SC_SERVICE_TOKEN`. Falsey `AGENT_WRITES_ENABLED` dry-runs `python -m agent` (no POST). The API flag is separate (`:batch` `409 agent_live`).

`infra/fly/agent/fly.toml` pins `AGENT_WRITES_ENABLED = "false"`. Do not commit `true`. First live run is a human secret flip **after F02** — [`docs/agent-writes.md`](../../docs/agent-writes.md). Rollback is that flag (next start) **and** `fly machine stop` if a run may be in flight. Deploy is not rollback while the secret exists.

Default model: `grok-4.6`.

Writes go through `/v1/internal/*` with `SC_SERVICE_TOKEN` (`launches:write` only). `Idempotency-Key` is `agent-{date}-{launch_public_id}-{prompt_tag}`.

A successful run PATCHes `agent_runs` (`status=succeeded`, cursor, counts) then `POST /v1/internal/maintenance/prune-usage` (90-day `usage_events` + expired `idempotency_keys`). Invocations carry prompt tag/hash, model, and token counts. After Verify sees a succeeded **cursor**, alert if that cursor-read (`GET /v1/internal/agent/runs?status=succeeded&limit=1` on tunneled `:8081`) is empty or older than **36 h**. Not a Fly HTTP check.

```text
python -m agent                 # incremental daily run (needs XAI, SC, LL2 keys)
python -m agent --offline       # recorded LL2 fixtures; no xAI; dry-run writes
python -m agent --dry-run       # log intended writes; no POST
python -m agent --limit 20      # cap launches this run (default 50)
```

`--offline` replays `packages/fixtures/ll2` and does not need `XAI_API_KEY`, `LL2_API_KEY`, or `SC_SERVICE_TOKEN`. `--dry-run` logs intended `/v1/internal` writes and does not POST. `--limit` is a launch cap (default 50), not an xAI-call cap — a new failure can invoke extract + sources + summarize. Historical backfill is not this job. Do not put a live key in CI. One LL2 quota (`LL2_API_KEY`).
