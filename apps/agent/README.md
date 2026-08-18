# agent

Daily job on Fly.io (`space-centre-agent` scheduled Machine). Uses `XAI_API_KEY` and Researcher-owned prompts from `packages/prompts`.

Talks only to `SC_API_BASE` (prod: `http://space-centre-api.flycast`). No `DATABASE_URL`. Idempotent. Incremental.

Default model: `grok-4.6`.

```text
python -m agent            # refuses to start without XAI_API_KEY
python -m agent --offline  # load prompts only; no xAI call
```

`--offline` is for CI and local dry-runs. Do not put a live key in CI.
