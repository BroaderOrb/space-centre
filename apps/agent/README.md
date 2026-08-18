# agent

Daily job on Fly.io (`space-centre-agent` scheduled Machine). Uses `XAI_API_KEY` and Researcher-owned prompts from `packages/prompts`.

Talks only to `SC_API_BASE` (prod: `http://space-centre-api.flycast`). No `DATABASE_URL`. Idempotent. Incremental.

Default model: `grok-4.6`.

Writes go through `/v1/internal/*` with `SC_SERVICE_TOKEN` (`launches:write` only). `Idempotency-Key` is `agent-{date}-{launch_public_id}-{prompt_tag}`.

```text
python -m agent              # refuses without XAI_API_KEY and SC_SERVICE_TOKEN
python -m agent --offline    # load prompts only; no xAI, no service token
python -m agent --dry-run    # log intended writes; no POST
```

`--offline` is for CI and local prompt checks. `--dry-run` logs intended `/v1/internal` writes and does not POST. Do not put a live key in CI.
