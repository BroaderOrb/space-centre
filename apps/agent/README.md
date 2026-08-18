# agent

Daily job on Fly.io (`space-centre-agent` scheduled Machine). Uses `XAI_API_KEY` and Researcher-owned prompts from `packages/prompts`.

Talks only to `SC_API_BASE` (prod: `http://space-centre-api.internal:8081`). No `DATABASE_URL`. Idempotent. Incremental.

Default model: `grok-4.6`.
