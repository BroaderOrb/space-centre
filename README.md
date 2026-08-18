# Space Centre

A rich website whose centrepiece is a large horizontal window of **every space launch**, shown as the **rocket that flew**. On prompt it plays takeoff with accurate stages, payload, and a return booster when that flight had one. Future launches sit on the same rail, greyed out.

## How we build this

Contract-first monorepo. After Week 0 (shared schema + OpenAPI + visual-spec + synthetic fixtures), four tracks run in parallel:

| Track | Path | Job |
| --- | --- | --- |
| **A Researcher** | `apps/researcher` | Ingest from Sputnik on, summaries, primary sources, Agent prompts |
| **B API** | `apps/api` | Public `/v1`, API keys, Postgres. Built as a future external API |
| **C Design** | `design/` + `packages/visual-spec` | How rockets are drawn and how stages move |
| **D Timeline** | `packages/timeline` + `apps/web` | The window and the animation, against fixtures first |

Then the catalog is promoted into cloud Postgres, and the **Agent** (`apps/agent`) goes live on Fly.io — a daily production job using the xAI API (`grok-4.6`) and Researcher-owned prompts.

Architecture (reviewed): [`docs/architecture.md`](docs/architecture.md).

## Layout

```
packages/contracts     JSON Schema + OpenAPI (the contract)
packages/visual-spec   rocket families, assets, animation tracks
packages/prompts       versioned Agent prompts (Researcher owns)
packages/fixtures      synthetic + historical recorded data
packages/timeline      PixiJS centrepiece library
apps/researcher        Python ingest CLI
apps/agent             Python daily job (Fly scheduled Machine)
apps/api               TypeScript /v1 (Hono, Drizzle, keys)
apps/web               site shell, hosts the timeline
design/                non-code visual language + storyboards
infra/                 Fly + Docker
```

## Local

```text
just postgres     # Docker Postgres 16
just api          # Hono on 127.0.0.1:8080 (all routes; no DB required)
just web          # Vite fixture-mode site (synthetic 50; no API required)
```

`just web-api` points the site at the live catalog on `:8080`. Production serves the Vite build from the API image at `/` with `TIMELINE_DATA_SOURCE=api`. `just migrate` applies Drizzle SQL in `apps/api` to Compose Postgres. `just seed` lands with a later Track B PR. Python never opens Postgres.

## Conventions

See `AGENTS.md`. Secrets stay out of the repo (`.env.example` is names only).
