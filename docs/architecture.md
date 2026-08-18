# Space Centre — System Architecture and Parallel-Build Plan

| Field | Value |
| --- | --- |
| **Title** | Space Centre system architecture and parallel-build plan |
| **Author** | Space Centre engineering |
| **Date** | 2026-08-18 |
| **Revised** | 2026-08-18 (review revision 4; user decisions on greyed-future and featured rail) |
| **Status** | Draft |
| **Audience** | Senior engineers implementing the monorepo in parallel |
| **Repo** | `C:\Users\alex_\Projects\space-centre` |

---

## Overview

Space Centre is a rich website whose centrepiece is a large **horizontal window of every space launch**, each shown as the **actual rocket that flew**. On prompt, the vehicle plays a takeoff animation with an accurate stage stack, payload, and return booster when that flight had one. Future flights appear in the same window, greyed out.

The repo is greenfield. As of 2026-08-18 it is an initialized git repo on branch `master` with **no commits**. Present untracked files: `README.md`, `AGENTS.md` (Windows-equivalent `Agents.md` — same file), and `.gitignore`. There is no application code. This document is the architecture that lets five workstreams (Researcher, Agent, API, Design, Timeline/Web) proceed in parallel after a short contract-first week.

The plan: a **pnpm + uv monorepo**, **Postgres** (Docker locally, Neon in the cloud), a **TypeScript public API on Fly.io** that also serves the SPA from the same origin, a **Python daily Agent as a scheduled Fly Machine** talking to that API over Flycast, and a **typed visual-spec** so rocket depiction and canvas engineering do not serialize each other. The browser loads a **compact timeline index** once to lay out the rail, then hydrates only on-screen cards. **Python never opens Postgres.** The Agent never writes the database directly. Prompts are versioned files owned by Researcher; the Agent only loads them.

---

## Background & Motivation

### Current state

The product brief in `AGENTS.md` is a single line: “Space Centre.” Project conventions already in force:

- Stay in this project unless asked otherwise.
- Prefer small, focused files.
- Do not invent extra product scope.
- Keep secrets out of the repo (`.gitignore` already excludes `.env`, `.env.*`, `*.log`, `.DS_Store`; `!.env.example` is allowed).

Nothing else exists. Parallel work cannot start until contracts, IDs, and ownership are written down; otherwise five tracks will invent five launch schemas.

### Why this shape

- **Catalog scale.** Jonathan McDowell’s stats page (planet4589.org, consulted 2026-08-18) reports on the order of **~7.4k** all-time orbital attempts (two tables on that page disagree: 7,357 launches-reaching-orbit vs 7,381 / 7,357 attempt counts) and **~194** so far in 2026, with 2025 at **329** attempts. A working planning number is **8,000–10,000 orbital flights plus a few hundred scheduled future ones**, growing ~300+/year. The window must virtualize **sprites** and still have a **global density map** for a time-linear X axis.
- **Two kinds of truth.** Historical identity (COSPAR, JSR, accident reports) and live schedule (Launch Library 2, operator manifests) come from different sources and disagree. Merging them needs a stable internal ID plus an external-ID map.
- **Two kinds of craft.** Drawing a Saturn V stage stack and implementing a virtualized PixiJS scroller are different jobs. Combining them serializes the centrepiece.
- **An agent on the production server.** The daily updater is not a laptop script and not a CI cron. It must sit next to the API, share the production secret plane, and write through the same invariants the public API will eventually expose.

### Pain points this design is built to avoid

- Dumping 10k *fat cards* to the browser on first paint — **or** sending only 200-row windows and expecting the client to invent a time-linear rail.
- Photoreal 3D of every vehicle before silhouettes and staging are correct.
- Researcher, Agent, and API each owning a slightly different “launch.”
- Python and TypeScript both writing SQL.
- The Agent editing prompts in production or embedding `XAI_API_KEY`.
- A single long PR chain that blocks Timeline on the full historical ingest.

---

## Goals & Non-Goals

### Goals (v1)

1. Horizontal launch window covering orbital flights from Sputnik (1957-10-04) through the current upcoming slate, laid out from `GET /v1/timeline/index`.
2. LOD rendering: distant family glyph → focused vehicle-accurate 2D drawing → prompted stage animation driven by kinematic tracks.
3. Future launches visible and **greyed: desaturated, no plume, no takeoff**. Click opens the scheduled card and sources only. Flown failures depicted factually, not sensationally. Agent-drafted failure summaries do not become `is_current` until a human sets `created_by=human`.
4. Public, OpenAPI-documented `/v1` API that the site consumes (same origin) and that third parties could consume.
5. API keys designed so billing can be added later without a rewrite (HMAC-hashed keys, scopes, usage events). No payments in v1.
6. Researcher-owned source adapters, summaries, primary-source index, and versioned prompts.
7. Daily production Agent on Fly.io using the xAI API (`https://api.x.ai/v1`, default model **`grok-4.6`** per live docs as of 2026-08-18).
8. Local Docker Postgres + API-side seed for development; identical migrations on Neon; data is not copied wholesale.
9. Contract-first parallelization: after Week 0, four tracks move independently against **synthetic** fixtures. Historical “real 50” is a later Researcher/Design deliverable.

### Non-goals (do not invent)

- Social features, comments, likes, follows.
- Public website user accounts or login. API keys are for API consumers, not site identity.
- Payments, Stripe, invoices, plan pages.
- Native iOS/Android apps.
- 3D-modeling every rocket in the first milestone.
- Reckless scraping; HTML is a fallback after structured/licensed sources.
- Sounding-rocket completeness. Suborbital/test rows may exist in the model (`featured` column remains) but **v1 does not feature any of them**. Default rail is orbital only.
- Modeling every Starlink satellite as its own first-class timeline object.
- Pad, crew roster, and detailed orbital elements (inclination, apogee/perigee km, TLE). Coarse `payload_groups.destination` (`leo | meo | geo | …`) is enough for v1.
- A review-queue **UI** for failure summaries (the flag is enough).
- A canvas text-list accessibility fallback (keyboard `Space` on the focused vehicle is the only v1 a11y commitment).
- Python opening Postgres, running migrations, or sharing a DB client with TypeScript.
- The Agent writing SQL against any Postgres.
- Separate `api.` hostname / CORS in v1.

---

## Key Decisions

| # | Decision | Rationale |
| --- | --- | --- |
| 1 | **Monorepo** (`pnpm` workspaces for TS, `uv` workspace for Python) with the layout in §Repository shape. | Contracts must be shared without publishing packages. Two languages, one review surface. |
| 2 | **Split Designer and Timeline implementation.** `design/` owns visual language and storyboards; `packages/visual-spec` is the typed contract; `packages/timeline` implements. | Rocket depiction + stage grammar is a creative/historical problem. Keeping it in the canvas track serializes engineering. Timeline is a **library package**, not a deployable app. |
| 3 | **Production host: Fly.io.** One public app `space-centre-api` (HTTP + static SPA) + `space-centre-agent` scheduled Machine. Same origin: `/` is the SPA, `/v1` is the API. No CORS in v1. | The Agent runs *on the production server*, not CI. One ops plane, scale-to-zero worker, no Kubernetes. Same origin removes a Week 0 hostname/CORS fork. |
| 4 | **Postgres.** Neon for prod (and a Researcher **API** pointed at a Neon branch). Docker Postgres for local. Same migration files. | Branchable cloud DB matches “local test vs cloud full.” One dialect, no dual-ORM. |
| 5 | **Language split.** Python: Researcher + Agent. TypeScript: API + Web + Timeline. Shared contract is JSON Schema + OpenAPI, codegen into both. **Python never opens Postgres.** | Ingest/LLM/jobs are Python-native. Canvas + HTTP API are TS-native. A second write stack will drift from Drizzle. |
| 6 | **Contract-first parallelism.** Only `packages/contracts`, `packages/visual-spec`, `packages/prompts`, **synthetic** fixtures, and CI may block other tracks. | Timeline does not wait for 8k rows or a researched 50. Researcher does not wait for PixiJS. |
| 7 | **Prompts are versioned files Researcher owns.** Agent loads by tag (`summarize_launch@v3`) from `packages/prompts` baked into its image; records tag + content hash + model on every write. Agent never edits prompts. | Prompt design is research. Production must be reproducible. |
| 8 | **Launch identity = internal UUID + public ID + external-ID map.** COSPAR series when it exists; `sc-…` slug otherwise. Names are not keys. | Names collide (“Falcon 9”). COSPAR is per object and missing on many failures. Merges must not change the survivor’s public URL. |
| 9 | **API keys `sc_live_` / `sc_test_`, HMAC-SHA256 hashed, one `api_keys` table, scoped, with a `usage_events` table.** Rate-limit headers now; no Stripe. | Payable later without rewriting auth or metering. HMAC is the keyed construction; one table + `kind` column, not two namespaces. |
| 10 | **Agent (and Researcher) write only through the internal API** with a hashed key. **Prod public `:8080`** serves public paths only (`/v1/internal` and `/v1/admin` → 404). **Prod `:8081`** mounts the **full** app (public + internal + admin) and is **not** published on Fly Proxy: public Anycast and Flycast share one port→internal_port map, so remapping Flycast `:80` to `:8081` would also expose writers on the public hostname. Agent `SC_API_BASE=http://space-centre-api.internal:8081` (6PN). Writes still need the hashed service key. **Local** is one process on `127.0.0.1:8080` with *all* routes. Laptop → cloud writes use `fly proxy 8081:8081`. Vite proxies `/v1` to 8080. No CORS. | A stolen public hostname must not reach `/v1/internal`. Fly Proxy cannot isolate Flycast `:80` on the same app. A laptop is not on 6PN, so promote needs a tunnel. |
| 11 | **Default xAI model is `grok-4.6`**, overridable by env (`XAI_MODEL`). Pin the resolved model ID on every Agent write. | Brief said `grok-4.5` unless live docs say otherwise. [xAI model catalog](https://docs.x.ai/developers/models) (2026-08-18) recommends Grok 4.6 for chat. |
| 12 | **2D canvas (PixiJS) for v1, not 3D.** Time-linear layout with density clustering computed **on the client from `GET /v1/timeline/index`**. `GET /v1/timeline` hydrates on-screen cards only. | Pixel virtualization ≠ data virtualization. A 200-row window cannot draw honest year ticks or explode 2025. |
| 13 | **Centrepiece default rail is `class=orbital` only** (Sputnik → upcoming). `featured` stays on `launches` as a later switch; **v1 sets no featured rows** and the default index query does **not** OR `featured`. New Shepard, SpaceShipTwo, V-2 stay off the rail. | User decision 2026-08-18. Schema keeps the hook; do not ship a featured starter set. Amos-6-class prelaunch losses of *orbital* vehicles stay on the rail via `class=orbital`. |
| 14 | **Payloads are groups, not every object.** Hubble is a group of one; Starlink Group 6-1 is one group with `count: 23`. | Object-level completeness would dominate storage and the animation for no centrepiece gain. |
| 15 | **Visual assets ship with the web/API image** at `/assets/visual/…`. Family specs load from **committed generated JSON** in the image (`packages/visual-spec/gen/…`), not YAML-at-request. Instance overrides live in `launch_visual_bindings`; `GET /v1/launches/{id}/visual` joins them. No SVG in Postgres. | Timeline cannot guess a URL scheme. Design owns bytes; API owns the join. YAML is the authoring format; codegen is what the server reads. |
| 16 | **One LL2 quota.** Historical backfill is Researcher-only and serialized. The Agent reads *our* API for “what we have” and calls LL2 only incrementally since the cursor on `agent_runs`. Secret: `LL2_API_KEY`. | LL2 free tier is **15 req/hour**. Two Python apps will 429 each other and a naive 8k backfill is many hours. |
| 17 | **Committed `packages/contracts/openapi/v1.yaml` is the only OpenAPI source of truth.** The API serves that file at `GET /openapi.json`. Hono does not emit spec. CI fails on schema↔YAML drift and stale `gen/`. | Two emit paths guarantee Timeline and Agent code against different contracts. |
| 18 | **CI is GitHub Actions** (lint, typecheck, codegen freshness, unit tests, secret scan). GHA is not the Agent’s home. | The Agent belongs on Fly. Tests belong in CI. |
| 19 | **v1 API is a single Fly Machine.** Rate limiter is in-process memory. `/v1/health` is liveness; `/v1/ready` checks Postgres. | A multi-machine limiter needs Redis we do not have. Do not silently scale `min` past 1 without moving the limiter. |
| 20 | **Failure summaries from the Agent land with `needs_review=true` and do not take `is_current`.** `is_current` stays on the last human/approved summary (or the card shows a factual status line). No review UI in v1. | Highest-harm hallucination path. A flag is implementable in PR-B05; a queue UI is extra product. |
| 21 | **F02 `:batch` promote runs on empty-or-seeded prod *before* E05 enables Agent writes.** `:batch` is cutover-only overwrite (no per-row `If-Match`). Forbid `:batch` while the Agent is live; pause the Machine for any re-promote. | Otherwise promote clobbers Agent skeletons and just-written stages/sources. PATCH remains the live optimistic path. |
| 22 | **Greyed future launches: no takeoff.** Desaturated, no plume. Click / `Space` shows the scheduled card and sources only — never plays animation. Track C writes this as the rule in `design/future-greyed.md` (the file lands in PR-C01; it is not optional copy). | User decision 2026-08-18. Closes the pad-hold vs no-play fork. |

---

## How we attack this

```text
Week 0          skeleton + CI + JSON Schema + OpenAPI + visual-spec
                + prompt v1 + synthetic fixtures
                ────────────────────────────────────────
                         │
     ┌───────────┬───────┴────────┬──────────────┐
     ▼           ▼                ▼              ▼
 Track A      Track B          Track C        Track D
 Researcher   API + keys       Design +       Timeline
 JSON/POST    + seed           families       on synthetics
     │           │                │              │
     │           └── F01 Neon ────┤              │
     └───────────┴────────┬───────┴──────────────┘
                          ▼
              F02 Promote catalog through :batch
                          ▼
              E05 Agent writes enabled on Fly
                          ▼
                 Web shell hosts Timeline (same origin)
```

**Week 0 (serial, small):** monorepo skeleton, GitHub Actions, JSON Schema, committed OpenAPI `/v1` (including the index, agent-run writes, batch upsert), visual-spec types + `_generic` kinematics, prompt manifest v1, and a **synthetic** 50-launch + 400-launch-year fixture. No historically researched 50, no API stub that waits on that 50.

**Then four parallel tracks** (see §PR Plan). Track B owns seed (Drizzle) and can land Neon (F01) as soon as migrations exist. Track D never waits on Design storyboards or real history. Track A emits JSON / POSTs to whatever API is up; it does not import Drizzle. Agent **code** (E01–E04) proceeds in parallel. **Then F02 promote** of the researched catalog through `:batch` onto empty-or-seeded prod. **Then E05** enables Agent writes. Never the reverse.

---

## Proposed Design

### Repository shape

```text
space-centre/
  AGENTS.md
  README.md
  .gitignore
  pnpm-workspace.yaml          # apps/api, apps/web, packages/*
  package.json                 # root scripts: lint, typecheck, generate
  pyproject.toml               # uv workspace root
  uv.lock
  justfile                     # generate, migrate, seed, admin-key, dev, test
  docker-compose.yml           # Postgres 16 + optional Adminer
  .env.example                 # names only, never values
  .github/workflows/ci.yml

  docs/
    architecture.md            # this document, copied into the repo (PR-001)
    adr/                       # one file per decision once it ships
    sources.md                 # adapter ToS / attribution notes

  packages/
    contracts/                 # JSON Schema + OpenAPI + generated TS/Py types
      openapi/v1.yaml          # CANONICAL HTTP contract
      schema/                  # launch, vehicle, source, summary, visual-binding
      gen/ts/                  # committed generated output
      gen/python/
    visual-spec/               # vehicle family → assets, stage graph, kinematics
      schema/
      families/                # authoring YAML (falcon-9, saturn-v, …)
      assets/                  # SVG/PNG bytes; shipped as /assets/visual/…
      gen/                     # committed generated JSON the API loads at runtime
      gen/ts/
      gen/python/
    prompts/                   # Researcher-authored, Agent-consumed
      manifest.yaml
      summarize_launch/v1.md … vN.md
      extract_stages/v1.md …
      find_primary_sources/v1.md …
      discover_changes/v1.md …
    fixtures/
      synthetic/               # Week 0: 50 + 400-year density set (no history)
      historical/              # Track A/C: researched ~50 (lands later)
      ll2/                     # recorded LL2 delta pages for Agent tests
      README.md
    timeline/                  # TypeScript library: scroller + player

  apps/
    researcher/                # Python: adapters, normalize, promote CLI, prompt PRs
    agent/                     # Python: daily job, xAI client, internal API client
    api/                       # TypeScript (Hono): /v1, keys, OpenAPI file, seed
    web/                       # TypeScript (Vite): site shell, hosts timeline

  design/                      # non-code
    visual-language.md
    typography-color.md
    rocket-depiction-rules.md
    stage-separation-grammar.md
    storyboards/               # ignition → landing / failure
    failure-depiction.md
    future-greyed.md

  infra/
    fly/api/fly.toml
    fly/agent/fly.toml
    docker/api.Dockerfile
    docker/agent.Dockerfile
```

**Ownership boundaries**

| Path | Owner | May depend on | Must not depend on |
| --- | --- | --- | --- |
| `packages/contracts` | API + Researcher jointly (schema PRs dual-reviewed) | nothing | apps |
| `packages/visual-spec` | Design authors, Timeline reviews types | contracts (IDs only) | apps/api runtime |
| `packages/prompts` | Researcher | contracts (input/output JSON Schema) | agent runtime |
| `packages/fixtures/synthetic` | Timeline | contracts, visual-spec | live network, history |
| `packages/fixtures/historical` | Researcher + Design | contracts, visual-spec | apps/timeline runtime |
| `packages/timeline` | Timeline | contracts, visual-spec, fixtures | researcher, agent, deploy |
| `apps/researcher` | Researcher | contracts, prompts | Postgres, PixiJS, Drizzle |
| `apps/agent` | Agent | contracts, prompts, xAI, internal API | researcher adapters, DB |
| `apps/api` | API | contracts, Postgres, fixtures (seed) | xAI, PixiJS, researcher |
| `apps/web` | Web | `packages/timeline`, API client types | researcher, agent |
| `design/` | Designer | nothing (prose + frames) | production runtime |
| `infra/` | API + Agent jointly | Dockerfiles of those apps | design |

`packages/prompts` is a small deviation from “prompts live only under `apps/researcher`.” Reason: the Agent must not import the Researcher app, and Timeline/API do not need prompts. A package is the delivery contract. Researcher still **authors** every file.

`packages/timeline` (not `apps/timeline`): it is a library (`mountTimeline`). Giving it an `apps/` folder invites a second deploy.

### Language and toolchain

| Concern | Choice |
| --- | --- |
| JS package manager | pnpm workspaces (`apps/api`, `apps/web`, `packages/*`) |
| Python package manager | uv workspace (`apps/researcher`, `apps/agent` share `packages/contracts/gen/python` and `packages/prompts`) |
| TS API runtime | Node 22, **Hono** (small, typed). Handlers are **validated against** the committed OpenAPI file; Hono is **not** an OpenAPI generator. Fastify is acceptable if a reviewer prefers its plugin ecosystem; do not bikeshed past Week 0. |
| TS web | Vite + React. Timeline is framework-agnostic and mounts on a canvas host node. |
| Timeline engine | **PixiJS v8** (2D WebGL, good instancing, mature). Thin Canvas2D is the fallback if PixiJS proves heavy for the synthetic fixture; do not start in Three.js. |
| Validation | JSON Schema (draft 2020-12) for entities. **HTTP contract** is committed `packages/contracts/openapi/v1.yaml`, which `$ref`s those schemas. The API serves **that file** at `GET /openapi.json` (YAML converted or a committed JSON sibling generated in CI — not from routes). |
| Codegen | `openapi-typescript` / `json-schema-to-typescript` + `datamodel-code-generator`. CI fails if `gen/` is stale or if schema files are not referenced by the YAML. |
| Migrations | TypeScript **Drizzle** in `apps/api/src/db`. SQL files emitted and applied by both local Compose and Neon. **Python never runs migrations and never opens a Postgres connection.** |
| Seed | `just seed` is an **`apps/api` / Drizzle** command that reads `packages/fixtures/synthetic` (and later `historical`). Not a Researcher CLI. |
| Local process manager | `just dev` starts Compose + API on `127.0.0.1:8080` (**all** routes) + Vite. Vite `server.proxy` maps `/v1`, `/assets`, `/openapi.json` → `8080`. Same origin from the browser’s view; **no CORS**. Researcher/Agent are CLI invocations against `http://127.0.0.1:8080`. |
| CI | GitHub Actions: lint, typecheck, `gen/` freshness, unit tests, `.env` secret scan. |

### System context

```mermaid
flowchart LR
  subgraph Cloud["Fly.io org"]
    Web["apps/web SPA<br/>static from API same origin"]
    API["apps/api<br/>Hono /v1 + /assets/visual"]
    Agent["apps/agent<br/>scheduled Machine"]
  end

  subgraph Data["Neon — API is the only client"]
    Prod[(Postgres prod)]
    Branch[(Postgres research branch)]
  end

  subgraph Local["This machine"]
    PG[(Docker Postgres)]
    Seed["just seed — Drizzle in apps/api"]
    Fixtures["packages/fixtures"]
  end

  subgraph External["External"]
    LL2["Launch Library 2<br/>one quota, LL2_API_KEY"]
    JSR["McDowell JSR / GCAT"]
    Wiki["Wikipedia / primary docs"]
    XAI["api.x.ai /v1"]
  end

  Designer["design/ + visual-spec"] --> Timeline["packages/timeline"]
  Fixtures --> Timeline
  Timeline --> Web
  Web -->|same origin public GET| API
  API --> Prod
  API --> Branch
  API --> PG
  Seed --> API
  Fixtures --> Seed
  Researcher["apps/researcher"] --> LL2
  Researcher --> JSR
  Researcher --> Wiki
  Researcher -->|"JSON or POST /v1/internal/*"| API
  Agent -->|"http://space-centre-api.internal:8081<br/>full app; writes need service key"| API
  Agent -->|"incremental since cursor"| LL2
  Agent --> XAI
  Prompts["packages/prompts"] --> Agent
  Prompts --> Researcher
```

Python boxes have **no** edge onto Postgres.

### Where the Agent runs

**Pick: Fly.io, two apps in one org.**

| App | Image | Process | Schedule |
| --- | --- | --- | --- |
| `space-centre-api` | `infra/docker/api.Dockerfile` | Two Hono trees, two listen ports (see below); **exactly one** Machine in the Neon metro (`iad` / `aws-us-east-1` unless signup forces otherwise) | always on |
| `space-centre-agent` | `infra/docker/agent.Dockerfile` | `python -m agent` then exit 0/1 | Fly **scheduled Machine, `daily` interval bucket** — not a wall-clock minute |

Shared: same org. Neon `DATABASE_URL` is **only on the API**. The Agent receives:

```text
SC_API_BASE=http://space-centre-api.internal:8081
```

6PN `.internal` is IPv6-only (`inet6`) and does **not** terminate HTTPS — `http://` only. Fly Proxy maps each external port to one `internal_port` on **every** IP the app has (public Anycast and Flycast). `[http_service]` therefore sends Flycast `:80` to the **public** tree (`:8080`). A second `[[services]]` on port 80 cannot isolate writers. Do **not** invent `https://api.space-centre.internal`. Do **not** give the Agent a second `SC_PUBLIC_API_BASE` — one base URL is the contract. Unadorned `http://space-centre-api.flycast` is the public tree; do not point the Agent at it.

Plus `SC_SERVICE_TOKEN` (a `sc_live_` key with **`launches:write` only** — never `admin`). The Agent process has **no** `DATABASE_URL`.

**Listeners (Key Decision 10).** Two Hono apps, two `serve()` calls, two ports.

| Environment | Bind | Tree |
| --- | --- | --- |
| **Local `just dev`** | `127.0.0.1:8080` only | **All** routes (`/`, public `/v1/*`, `/v1/internal/*`, `/v1/admin/*`). Vite `server.proxy`: `/v1`, `/assets`, `/openapi.json` → `http://127.0.0.1:8080`. Browser talks to Vite; no CORS. Researcher/Agent CLIs use `SC_API_BASE=http://127.0.0.1:8080`. |
| **Prod public** | Machine `:8080`, published as the public HTTP service | Public paths only: `/`, `/v1/timeline*`, `/v1/launches`, `/v1/vehicles`, `/v1/health`, `/v1/ready`, `/docs`, `/assets/*`, `/openapi.json`. Requests to `/v1/internal/*` or `/v1/admin/*` on this listener return **404** (not 401). |
| **Prod full app** | Machine `:8081`. **Not** in `fly.toml` `[[services]]` / `[http_service]`. | **Full app:** public + internal + admin. Agent base is `http://space-centre-api.internal:8081`. Public GETs and writes share it. Writes still require the hashed key and per-route scopes. The public Internet never sees this listener (6PN / `fly proxy` only). |

**Laptop → cloud writes (promote runbook).** A laptop is not on 6PN. Do **not** bind `/v1/internal/*` on the public listener. The F02 / `researcher promote` runbook **requires** `fly proxy 8081:8081` (preferred) or org WireGuard, then:

```text
SC_API_BASE=http://127.0.0.1:8081
Authorization: Bearer $SC_ADMIN_TOKEN
```

Document this in `docs/` with F02. Preferred over exposing `/internal` publicly even for `admin`.

Secrets (Fly secrets / local `.env`, never committed):

- `XAI_API_KEY`
- `XAI_MODEL` (default `grok-4.6`)
- `XAI_BASE_URL` (default `https://api.x.ai/v1`)
- `LL2_API_KEY` (Researcher local + Agent; one quota)
- `SC_SERVICE_TOKEN` (agent only)
- `SC_ADMIN_TOKEN` (bootstrap operator key; see §Bootstrap)
- `DATABASE_URL` (api only)
- `API_KEY_HASH_PEPPER` (api only)

**Why not GitHub Actions (as the Agent home).** Actions is not the production server. It has no durable runtime next to the API, no Flycast private path, and rotating `XAI_API_KEY` + service tokens across a CI org is the wrong secret plane. GHA **is** the CI system (Decision 18).

**Why not a random VPS.** Patching, backups, and “is cron still running” become a second job. Fly Machines already do start-run-exit for a daily worker.

**Why not Railway/Render as the default.** Either could host an HTTP API. Neither makes “agent on the production server next to the API, scale-to-zero, private network” as clean as Fly Machines + Flycast. Deviate only if Fly signup/region is blocked.

**Why not Kubernetes.** Ops burden is out of scope for v1.

**Schedule semantics.** Fly scheduled Machines offer interval buckets (`daily`), not a guaranteed minute. That is acceptable: the Agent is idempotent and records `agent_runs.started_at`. **Do not document a fake 06:00 UTC.** If a later milestone needs an exact minute, switch that one app to [Fly Cron Manager](https://fly.io/docs/blueprints/task-scheduling/) without moving off Fly.

**Manual / catch-up.** `fly machine run` (or `just agent-once`) with the same image and secrets. Safe to re-run.

### Parallelization rule

Nothing except the following may block another track:

1. `packages/contracts` (schemas + committed OpenAPI + generated types)
2. `packages/visual-spec` (family IDs, stage-graph schema, beat enum, AssetRef, kinematic track schema, `_generic`)
3. `packages/prompts` manifest + v1 files (Agent track only)
4. `packages/fixtures/synthetic` (50 + 400-year density; invented IDs, `_generic` visuals)
5. GitHub Actions CI (so stale `gen/` cannot land)

After those land:

- Timeline develops **only** against synthetic fixtures + visual-spec. Historical 50 is a drop-in later.
- Researcher emits normalized JSON and, when an API exists, POSTs. It does not wait on Design or PixiJS.
- API implements real Postgres + keys behind the same OpenAPI, and owns `just seed`.
- Design adds families without touching PixiJS. Storyboards **refine** the player; they do not gate it.
- Agent is written against the OpenAPI client, recorded xAI fixtures, and a **recorded LL2 delta** in `packages/fixtures/ll2`. It is not turned on against prod until the API write path exists.

PR dependency rule: a track PR may depend on Week 0 contract PRs and on PRs **inside its own track**. Cross-track “wait for ingest / storyboards / migrations internals” is not allowed. Late integrate PRs (promote CLI → live write path) are explicit and sit at the end of a track.

### Scale the design must confront

| Quantity | Planning number | Consequence |
| --- | --- | --- |
| Orbital attempts since 1957 | **~7.4k** now, plan for **10k + 400 scheduled** | Do not send 10k fat cards. **Do** send a compact index. |
| New flights / year | ~300–400 | Daily Agent is incremental, not a full rebuild. |
| Distinct vehicle families worth drawing | ~80–150 for a credible window; long tail uses a generic family glyph | LOD + generic fallback is mandatory. |
| Stages per flight | typically 2–4; Shuttle / N-1 / Falcon Heavy more | Stage graph + kinematic tracks are data, not hardcoded switches. |
| Payload objects if naively stored | Starlink alone would dominate | Store **payload groups**. |
| Horizontal pixel width if 64px/rocket | 10k × 64 ≈ **640,000 px** | Virtualize sprites. Only on-screen + 2 viewports. |
| 2025 density vs 1960 | ~329 vs ~40 attempts | Time-linear layout **must cluster** from a **global** index; a 200-row window cannot even hydrate an exploded 2025. |
| LL2 free tier | **15 req/hour** | One client, one key, serialized historical backfill. |

**Latency and payload targets**

| Path | Target |
| --- | --- |
| `GET /v1/timeline/index` (full default filter, ~10k compact rows) | p95 < **200 ms**; payload **~1–1.5 MB** JSON, **a few hundred KB gzip** |
| `GET /v1/timeline` window of ≤200 cards | p95 < 100 ms from API (warm, indexed `net`) |
| `GET /v1/launches/{id}` | p95 < 50 ms |
| First paint of web shell + index + first on-screen cards | < 2.5 s on a laptop, 10 Mbps |
| Animation start after prompt | < 150 ms to first frame (assets preloaded at focus LOD) |
| Daily Agent full incremental run | < 15 min typical; hard abort 45 min |

**Storage estimate (Postgres, v1 catalog)**

| Table | Rows | Avg row (toast incl.) | Size |
| --- | --- | --- | --- |
| `launches` | 10k | 1.5 KB | ~15 MB |
| `vehicles` / `vehicle_configs` | 0.4k / 1.5k | 2–3 KB | ~6 MB |
| `stage_templates` | 4k | 0.5 KB | ~2 MB |
| `launch_stages` | 35k | 0.4 KB | ~14 MB |
| `payload_groups` | 15k | 0.5 KB | ~8 MB |
| `booster_recoveries` | 3k | 0.4 KB | ~1 MB |
| `sources` | 40k | 0.8 KB | ~32 MB |
| `summaries` (current + history) | 30k | 2 KB | ~60 MB |
| `external_ids` | 30k | 0.2 KB | ~6 MB |
| `launch_merges` | low hundreds | 0.3 KB | small |
| `api_keys` | hundreds | 0.3 KB | small |
| `usage_events` | 1M / year modest public use | 0.2 KB | ~200 MB / year |
| `idempotency_keys` | rolling 24 h | 1–4 KB | small |
| `agent_runs` + `prompt_invocations` | tens of k / year | 0.5–2 KB | < 20 MB |

Core catalog ≪ 200 MB. Neon’s smallest compute is enough. The growth term to watch is `usage_events` once the API is public, not launches.

**xAI cost napkin (grok-4.6 at $2 / $6 per 1M in/out, 2026-08-18 catalog).** Incremental: 50 calls/day × ~2k input + 500 output ≈ 3M in + 0.75M out per month ≈ **~$11/month**. A blind 10k-summary backfill is ~20M in + 5M out ≈ **~$70** before `extract_stages` / `find_primary_sources` (budget 2–3× if someone does that). The daily job is cheap; the backfill is the bill. Default `--limit`, never a full-catalog loop.

---

## Data Model Changes

Greenfield: this *is* the first schema. Migrations live in `apps/api` and are the only way schema changes ship to local Docker or Neon.

### Identity

```text
launches.id              UUID PRIMARY KEY          -- internal, never reused, never shown as the main URL
launches.public_id       TEXT UNIQUE NOT NULL      -- URL key
launches.cospar_series   TEXT NULL                 -- "1957-001" (launch series, not the A/B object)
launches.featured        BOOLEAN NOT NULL DEFAULT false
launches.updated_at      TIMESTAMPTZ NOT NULL      -- optimistic concurrency
```

**`public_id` rules**

1. If a COSPAR launch series is assigned and unambiguous, `public_id = cospar_series` (`1957-001`).
2. Else `public_id = sc-{yyyyMMdd}-{slug}` (`sc-19860128-challenger`, `sc-20160901-amos-6`). Coarse `net_precision` uses the bucket start date (Q3 1962 → `19620701`).
3. `public_id` is stable. If COSPAR arrives later, **keep** the `sc-` id and store COSPAR on `cospar_series` + `external_ids`. Do not break URLs.
4. Display names (`Falcon 9`, `Starlink 6-1`) are never unique and never keys.

**`external_ids`** maps `(system, value) → launch_id` with a **UNIQUE (system, value)** constraint:

| system | example | notes |
| --- | --- | --- |
| `ll2` | Launch Library 2 UUID/int | live schedule + many historical |
| `jsr` | McDowell launch satcat / log id | historical authority |
| `cospar_object` | `1957-001A` | per object; several rows per launch |
| `norad` | `00002` | per object, when known |
| `wiki_qid` | `Q48724` | enrichment |
| `operator_flight` | `SpaceX-F9-B1062-20` | when the operator publishes one |

### Merge semantics

`POST /v1/internal/launches/merge` `{ survivorId, loserId }`:

1. Survivor UUID and `public_id` stay. `updated_at` bumps.
2. Insert `launch_merges (loser_id, survivor_id, loser_public_id, merged_at, note)`.
3. Re-parent child rows (`launch_stages`, `payload_groups`, `booster_recoveries`, `launch_visual_bindings`, `sources`, `summaries`, `prompt_invocations`) to the survivor. On `launch_visual_bindings` UNIQUE(`launch_id`) conflict, keep the survivor’s row.
4. Move `external_ids`. On UNIQUE conflict, keep the survivor’s row and drop the loser’s duplicate `(system, value)`.
5. Append a summary row `created_by=human` (or `researcher`) noting the merge; do **not** flip `is_current` unless the operator asks.
6. Loser row is retained as a stub (`merged_into = survivor.id`) so lookups still resolve.
7. `GET /v1/launches/{loser.public_id}` returns **200** with `{ "redirectTo": "<survivor public_id>" }` and the survivor payload. **No 301.** `fetch` default `redirect: 'follow'` would drop a 301 body; a 200 is unambiguous. Clients that already have the survivor id ignore `redirectTo`. Timeline bookmarks use `public_id` and must follow one hop via `redirectTo`.

### Launch class and status

```text
class   = orbital | suborbital | atmospheric_test
status  = scheduled | tbd | go | hold | in_flight
        | success | partial_failure | failure | prelaunch_failure
        | scrubbed | cancelled
```

- **Greyed** is **derived, not stored**: `status ∈ {scheduled, tbd, go, hold}` OR (`net > now()` AND status is not a terminal flown state). Returned on index and card payloads. Greyed ⇒ **no takeoff** (Decision 22).
- **Centrepiece default** = `class = orbital`. `featured` defaults false and v1 promote/seed does not flip it.
- Amos-6, Nedelin: `class = orbital`, `status = prelaunch_failure`. They stay on the rail.
- V-2 / Bumper / New Shepard / SpaceShipTwo: representable, `class = suborbital`, **`featured = false` in v1**, off the default rail.

`net` is timestamptz. `net_precision` is `second | minute | hour | day | month | quarter | year` so 1960s “Q3 1962” does not pretend to be midnight UTC. **Cursor and index sort key** snap coarse precision to the **bucket start** (quarter → first instant of that quarter, UTC). That is the only axis position “Q3 1962” has.

`status = in_flight` has **no dedicated poller**. The client refetches `GET /v1/timeline/index` on tab focus and on a slow interval (default 5 min). Cards for visible ids refresh with the next `GET /v1/timeline` for that window.

### Core tables (logical)

```text
vehicles                -- family: falcon-9, saturn-v, r-7, shuttle, long-march-5, starship
vehicle_configs         -- Falcon 9 Block 5 FT, Saturn V AS-506, …
stage_templates         -- graph nodes for a config (S1C, S-II, S-IVB, LES, …)
launches                -- includes featured, updated_at, merged_into, vehicle_config_id FK
launch_stages           -- instance of a template on a flight (this booster serial, this outcome)
payload_groups          -- "Starlink Group 6-1", count, operator, destination orbit class
booster_recoveries      -- per booster: attempted, method, location, outcome
launch_visual_bindings  -- instance overrides; UNIQUE (launch_id)
sources                 -- URL, title, kind, published_at, weight, launch_id
summaries               -- is_current, needs_review, markdown/plain, prompt_tag, model
external_ids            -- UNIQUE (system, value)
launch_merges
api_keys                -- one table, kind = live|test
usage_events
idempotency_keys        -- TTL 24 h
agent_runs
prompt_invocations
```

**`launch_visual_bindings`** (one row per launch that has a binding; missing row ⇒ `_generic`):

```text
launch_visual_bindings (
  launch_id        UUID PRIMARY KEY REFERENCES launches(id),
  family_id        TEXT NOT NULL,          -- visual-spec familyId
  config_id        TEXT NOT NULL,          -- vehicle_configs id / slug
  asset_override   TEXT NULL,              -- AssetRef.id
  omitted_beats    TEXT[] NOT NULL DEFAULT '{}',
  extra_beats      JSONB NOT NULL DEFAULT '[]'
)
-- recovery stays in booster_recoveries; /visual joins it in
```

`launches.vehicle_config_id` is a nullable FK to `vehicle_configs` (join key for the default family when no binding row exists). Agent `extract_stages` writes overrides via `PATCH /v1/internal/launches/{id}` (body field `visual`) or `PATCH /v1/internal/launches/{id}/visual`.

The API **does not parse YAML at request time**. Family specs are committed generated JSON copied into the image from `packages/visual-spec/gen/` (built in CI from the YAML). `/visual` loads that map by `family_id` and joins the binding row + `booster_recoveries`.

**Required indexes / constraints**

```text
UNIQUE (launches.public_id)
UNIQUE (external_ids.system, external_ids.value)
UNIQUE (summaries.launch_id) WHERE is_current = true     -- partial
UNIQUE (launch_visual_bindings.launch_id)
INDEX  (launches.class, launches.net, launches.public_id)
INDEX  (launches.featured, launches.net) WHERE featured = true
INDEX  (launches.updated_at)
INDEX  (idempotency_keys.expires_at)
INDEX  (usage_events.occurred_at)
```

### Vehicles, stages, payloads, recovery

A **vehicle family** (`falcon-9`) is what distant LOD draws. A **vehicle config** (`falcon-9-block-5`) is what focused LOD and the animation bind to via `packages/visual-spec/families/falcon-9.yaml`.

**Stage graph** (visual-spec + `stage_templates`) uses roles:

`booster | core | upper | kick | payload | escape_tower | fairing | shuttle_orbiter | shuttle_et | shuttle_srm`

`count` covers Falcon Heavy side cores and Electron kick stages without extra tables. Recoverable stages set `recoverable: true`; the **flight** row in `booster_recoveries` says whether *this* flight attempted RTLS / ASDS / catch / parachute, and what happened.

**Payload groups**

```text
payload_groups (
  id, launch_id, name, count, kind, operator,
  destination,               -- leo | meo | geo | heo | tli | interplanetary | suborbital | unknown
  is_primary, sort_order
)
```

The animation draws at most the primary group (or a “rideshare stack” glyph). We do not instantiate 60 meshes.

Pad name, crew, and detailed orbit elements are **v1 non-goals**. Do not add them to `LaunchDraft`.

### Sources and summaries

`sources.kind = structured_catalog | operator_manifest | official_report | contemporary_news | encyclopedia | footage | other`

`sources.weight` is Researcher-assigned (failures bias toward official reports: Rogers, CAIB, Nedelin literature, CRS-7 accident summary, Amos-6 statements, Starship IFT reports).

`summaries` are append-only. Each row stores:

- `body` (short: 1–3 sentences for the window; `body_long` optional). **v1 body is plain text**, not markdown.
- `prompt_tag` (e.g. `summarize_launch@v3`) or `human`
- `model` (resolved, e.g. `grok-4.6`)
- `prompt_hash`, `input_hash`, `created_at`
- `created_by` (`researcher` | `agent` | `human`)
- `needs_review` boolean
- `is_current` boolean

**`is_current` rule.** At most one current summary per launch (partial unique index).

- `created_by=human` (or an admin PATCH that approves) may set `is_current=true` and clear `needs_review`.
- `PUT /v1/internal/launches/{id}/summary` from the Agent when `status ∈ {failure, partial_failure, prelaunch_failure}` **always** inserts with `needs_review=true` and **`is_current=false`**. The previous human/approved current row stays current. If there is no current row, the public card uses a factual status line (`"Failure."` / `"Prelaunch failure."`) — not the unreviewed draft.
- Agent summaries for non-failure statuses may set `is_current=true` (still cite sources).
- Timeline `GET .../summary` returns the `is_current` row, plus `pendingReview: true` if a newer `needs_review` row exists (so an admin list can be added later without a schema change).

The Agent may propose a new summary only when `input_hash` changes (sources set or status/outcome changed) or when the active prompt tag changes.

### Future / greyed

No separate `future_launches` table. A scheduled LL2 row is a `launches` row with `status=scheduled` and `greyed` derived. When it flies, the same UUID flips status, gains outcome + recovery + summary, and the UI un-greys it. That is the point of a stable ID.

**Interaction (Decision 22, written into `design/future-greyed.md` by PR-C01):** greyed vehicles are desaturated, no plume, **not playable**. Click or `Space` opens the scheduled card (name, NET, vehicle, sources) only. Timeline must refuse `play()` when `greyed === true` even if a visual-spec has tracks.

### Local test DB vs cloud DB

| | Local Docker Postgres | Neon branch `research` | Neon `prod` |
| --- | --- | --- | --- |
| Migrations | same files, applied by `apps/api` | same files | same files |
| Data | `just seed` (Drizzle reads fixtures) | Researcher `POST` to an API process whose `DATABASE_URL` points at the branch | Agent + reviewed Researcher promotions via API |
| Who opens Postgres | **only `apps/api`** | **only `apps/api`** | **only `apps/api`** |
| Python | emit JSON; or HTTP to `127.0.0.1:8080` | HTTP via `fly proxy 8081:8081` (or a local API pointed at the branch `DATABASE_URL`) | HTTP via `fly proxy 8081:8081` + admin key |
| Copied to prod? | **no** | **no automatic copy** | n/a |

Promotion path: Researcher runs `researcher promote` against `SC_API_BASE=http://127.0.0.1:8081` after `fly proxy 8081:8081`, `POST`ing `/v1/internal/launches:batch` with an **admin** key. First cutover is on empty-or-seeded prod **before** E05. We do not `pg_dump` local → prod. We do not `:batch` while the Agent is live.

---

## API / Interface Changes

OpenAPI-first. **Canonical artifact:** `packages/contracts/openapi/v1.yaml`. Served verbatim (or as CI-generated JSON equivalent) at `GET /openapi.json`. Docs site at `/docs` (Scalar or Redoc) reads that file. Version prefix **`/v1`**. Breaking changes require `/v2`; additive fields on `/v1` are allowed.

Hono handlers validate requests/responses against the committed spec. There is no “Hono emit” source of truth. A non-canonical debug dump of runtime routes may exist at `/debug/routes` behind `admin` and is not documentation.

### Auth

```http
Authorization: Bearer sc_live_<rest>
Authorization: Bearer sc_test_<rest>
```

The raw secret is `sc_live_` or `sc_test_` plus **22 url-safe characters** (128+ bits). Example live key: `sc_live_ab12cd34ef56gh78ij90kl`.

| Kind | Prefix | Use |
| --- | --- | --- |
| Live | `sc_live_` | production, may become billable |
| Test | `sc_test_` | sandbox / CI / local |

**One table** `api_keys` with a `kind` column (`live` | `test`). Same code path. Not two tables.

**Storage:** generate ≥128 bits of randomness after the prefix. Persist only:

- `id` (uuid)
- `prefix` = **first 12 characters of the full raw key** (e.g. `sc_live_ab12` — this is what list/logs show; 12 chars total, not “12 after the type”)
- `key_hash` = **HMAC-SHA256(`API_KEY_HASH_PEPPER`, raw_key)**
- `kind` live|test
- `scopes` text[]
- `name`, `created_at`, `last_used_at`, `revoked_at`, `owner_label` (email or org string; **not** a user-account system)

Verify with a constant-time compare of HMAC digests. The raw key is shown **once** at creation.

**Scopes**

| Scope | Who | Capability |
| --- | --- | --- |
| `launches:read` | public clients (and the website if we later lock reads) | GET catalog |
| `launches:write` | Agent; Researcher incremental upserts | `/v1/internal/launches*` (except merge), `/v1/internal/agent/*`, `/v1/internal/maintenance/prune-usage` |
| `admin` | operators only | `/v1/admin/keys*`, `POST /v1/internal/launches/merge`, `PATCH .../summary/{id}` approve, `:batch` promote |

**Per-route scopes. The section header is not an “or”.** A `launches:write` key that hits `/v1/admin/*` or merge/approve/`:batch` gets **403**. The Agent token is `launches:write` only and **never** calls `/v1/admin/*`. `:batch` is `admin` because it is cutover-only overwrite (Decision 21).

**v1 public reads are unauthenticated.** The website has no login. Rate limits still apply by IP. Authenticated `launches:read` keys exist so external developers can get a higher quota and so we have a hook for future paid tiers. Write routes always require a key.

### Bootstrap admin key

Chicken-and-egg: `POST /v1/admin/keys` requires `admin`.

1. `just admin-key` (local) or the API entrypoint `node dist/admin-key.js` generates a raw `sc_live_…` / `sc_test_…`, HMAC-hashes it with `API_KEY_HASH_PEPPER`, and INSERTs a row with `scopes={admin}` via Drizzle. Prints the raw key **once** to stdout.
2. First production operator key: run the same command against a one-shot Fly Machine / `fly ssh` with `DATABASE_URL`, then store the raw value in Fly secret `SC_ADMIN_TOKEN`. Do **not** bake the raw key into a committed migration.
3. Optional: a migration may insert a **hash** supplied at apply-time via env (`BOOTSTRAP_ADMIN_KEY_HASH`) so deploys are unattended; the raw form never hits git.

The Agent’s `SC_SERVICE_TOKEN` is created *with* that admin key (`POST /v1/admin/keys` `{ scopes: ["launches:write"], name: "agent" }`).

### Rate limits and future billing

Every response (including 401/429) includes:

```http
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 41
X-RateLimit-Reset: 1787000000
```

| Caller | Limit |
| --- | --- |
| Unauthenticated | 60 req/min / IP |
| `launches:read` key | 600 req/min |
| `launches:write` | 120 req/min (anti-loop) |
| `admin` | **600 req/min** (promote / batch must not sit behind the anti-loop 120) |

**v1 limiter is in-process memory.** Decision 19: a single API Machine. If `min`/`max` is ever raised above 1, the limiter must move (Redis or equivalent) in the same PR — not later.

**Metering hook (implement the table, not the invoices):**

```text
usage_events (
  id, occurred_at, api_key_id null, ip_hash, route, method,
  status, bytes, units  -- units=1 per request in v1
)
```

90-day retention: `POST /v1/internal/maintenance/prune-usage` (service key) deletes `occurred_at < now() - 90d`. The daily Agent calls it at the end of a successful run. Same route prunes expired `idempotency_keys`.

When billing arrives: aggregate `units` by `api_key_id` per calendar month, attach a customer_id to `api_keys`, add a Stripe customer column. Do **not** put Stripe types in v1. Do **not** skip `usage_events` — that is the rewrite we are avoiding.

### Public routes

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/v1/timeline/index` | **Layout contract.** Compact rows. Query: `class`, `includeFeatured`. Predicate below. No `limit`. |
| `GET` | `/v1/timeline` | On-screen **cards** only. Query: `from`, `to` (ISO dates), `cursor`, `limit` (default 100, max 200), same `class` / `includeFeatured` predicate. |
| `GET` | `/v1/launches` | Catalog search. `from`, `to` (filter **`net`**), `updatedSince` (filter **`updated_at`**), `status`, `q`, `vehicle_family`, `featured`, `externalSystem`, `externalValue`, `cursor`, `limit`. |
| `GET` | `/v1/launches/{id}` | Full launch. `{id}` is `public_id` or UUID. Merged loser → **200** + `redirectTo` + survivor payload. |
| `GET` | `/v1/launches/{id}/sources` | Primary-source index. |
| `GET` | `/v1/launches/{id}/summary` | `is_current` summary + `pendingReview`. |
| `GET` | `/v1/launches/{id}/visual` | Join of generated family JSON + `launch_visual_bindings` + `booster_recoveries` (no SVG body). |
| `GET` | `/v1/vehicles` | Families + configs. |
| `GET` | `/v1/vehicles/{familyId}` | Family + stage templates. |
| `GET` | `/v1/health` | Liveness (process up). Does **not** touch Postgres. |
| `GET` | `/v1/ready` | Readiness: `SELECT 1` against Postgres. 503 if Neon is down. |
| `GET` | `/openapi.json` | The committed spec. |
| `GET` | `/assets/visual/*` | Visual-spec bytes shipped in the API/web image. |

#### Timeline index (layout)

`GET /v1/timeline/index` is how the client computes **x-position, content width, year ticks, and clusters**. It is not optional.

**Index / card `class` predicate (Decision 13):**

- **Site v1 default** (what `apps/web` sends): `class=orbital&includeFeatured=false` ⇒ orbital rows only.
- `class` omitted ⇒ same as `class=orbital` (orbital only). **`includeFeatured` defaults false.**
- `class` set + `includeFeatured=false` ⇒ that class only.
- `class` set + `includeFeatured=true` ⇒ that class **OR** `featured` rows of other classes. Reserved for a later product flip; **v1 does not send this** and does not set `featured` on any launch.
- Catalog `GET /v1/launches` may still filter `featured=true` for operators; the centrepiece does not.

```json
{
  "generatedAt": "2026-08-18T06:12:00Z",
  "filter": { "class": "orbital", "includeFeatured": false },
  "count": 10042,
  "items": [
    {
      "net": "1957-10-04T19:28:34Z",
      "publicId": "1957-001",
      "familyId": "r-7",
      "status": "success",
      "class": "orbital",
      "greyed": false,
      "featured": false
    }
  ]
}
```

Budget: ~10k × ~80–120 B ≈ **0.8–1.5 MB** JSON, a few hundred KB gzip, p95 < 200 ms. Cache `Cache-Control: public, max-age=60` plus `ETag` on `max(updated_at)`. The client keeps this in memory for the session and recomputes clusters locally (including “2025 (329)”). Exploding a dense year does **not** require a new index; it requires `GET /v1/timeline` for the visible publicIds / time span. A dense year is ~329 cards; `limit` max is 200, so the client **follows `nextCursor` until the requested `to` is covered** (or `nextCursor` is absent).

A density-histogram-only alternative was rejected: histograms cannot assign a stable x to a specific `publicId` under cluster-compressed time (see Alternatives).

#### Timeline cards (hydrate)

`GET /v1/timeline` returns **cards**, not the full launch, for the open viewport (and at most 200 rows). Use it after the index has produced a visible set.

```json
{
  "items": [
    {
      "publicId": "1957-001",
      "net": "1957-10-04T19:28:34Z",
      "netPrecision": "second",
      "name": "Sputnik 1",
      "vehicleFamily": "r-7",
      "lodAssetId": "r-7/sputnik",
      "status": "success",
      "greyed": false,
      "featured": false,
      "hasAnimation": true,
      "class": "orbital"
    }
  ],
  "nextCursor": "aXY0cXN3…",
  "from": "1957-10-01",
  "to": "1958-01-01"
}
```

**`nextCursor` is opaque.** It is URL-safe base64 of a versioned payload `{ v, net, publicId }` where `net` is the **bucket-start** instant for that row’s `net_precision`. Clients must not parse it. The example above is *not* `19571004T192834Z:1957-001`. The API never accepts `offset`. Follow `nextCursor` until `to` is covered.

**Writer lookup on `GET /v1/launches` (PR-003, not a later surprise):**

- `updatedSince=<timestamptz>` filters `launches.updated_at >= updatedSince` (not `net`). This is what the Agent uses for “our rows that changed.”
- `externalSystem` + `externalValue` (both required together) looks up `external_ids`. **200** with the matching launch card (plus `id`, `publicId`, `externalIds`) or **404**. Researcher reconcile uses this instead of paging the catalog.
- `from` / `to` continue to filter `net` only. Do not overload them.

### Internal / admin routes

Mounted on the **local :8080 tree** and the **prod unpublished :8081 full-app tree** (`http://space-centre-api.internal:8081` / `fly proxy 8081:8081`, alongside public GETs). Flycast `:80` is the public tree. Public `:8080` in prod returns **404** for these paths. **Required scope is per row**, not “write or admin.”

| Method | Path | Scope | Purpose |
| --- | --- | --- | --- |
| `POST` | `/v1/internal/launches` | `launches:write` | Upsert one launch by `public_id` / external id. Idempotent. |
| `POST` | `/v1/internal/launches:batch` | **`admin`** | Cutover-only overwrite of up to **100** skeletons. Returns per-row results + `nextPromoteCursor`. **409** `{ "error": "agent_live" }` if `AGENT_WRITES_ENABLED=true` (conflict with the live writer, not a missing scope — wrong scope is still **403**). |
| `PATCH` | `/v1/internal/launches/{id}` | `launches:write` | Partial update (including `visual` overrides). **Not PUT.** Requires `If-Match` = current `updated_at` (ISO) or `*` for first write. 409 on mismatch. |
| `PATCH` | `/v1/internal/launches/{id}/visual` | `launches:write` | Upsert `launch_visual_bindings` for this launch. Same `If-Match` as PATCH launch. |
| `POST` | `/v1/internal/launches/merge` | **`admin`** | Survivor / loser as specified above. |
| `PUT` | `/v1/internal/launches/{id}/summary` | `launches:write` | Append a summary row. Applies the `needs_review` / `is_current` rule. |
| `PATCH` | `/v1/internal/launches/{id}/summary/{summaryId}` | **`admin`** | Approve (`is_current=true`, `needs_review=false`). |
| `PUT` | `/v1/internal/launches/{id}/sources` | `launches:write` | Merge source set (keyed by URL). |
| `POST` | `/v1/internal/agent/runs` | `launches:write` | Start a run: returns `{ id, previousCursor }` from the last successful run. Agent never needs `/v1/admin`. |
| `GET` | `/v1/internal/agent/runs` | `launches:write` | List runs. `?status=succeeded&limit=1` is the cursor read. |
| `PATCH` | `/v1/internal/agent/runs/{id}` | `launches:write` | Persist cursor, counts, `status=succeeded|failed`, timestamps. |
| `POST` | `/v1/internal/agent/invocations` | `launches:write` | One `prompt_invocations` row. |
| `POST` | `/v1/internal/maintenance/prune-usage` | `launches:write` | 90-day `usage_events` + expired `idempotency_keys`. |
| `POST` | `/v1/admin/keys` | **`admin`** | Create key, return raw once. |
| `GET` | `/v1/admin/keys` | **`admin`** | List prefixes, scopes, last used. |
| `POST` | `/v1/admin/keys/{id}/revoke` | **`admin`** | Revoke. |
| `GET` | `/v1/admin/agent/runs` | **`admin`** | Operator debug mirror of internal runs. The Agent does not use this. |

No separate `agent:write` scope in v1. The Agent token cannot mint keys, merge, approve summaries, or `:batch`.

**Idempotency.** Writers send `Idempotency-Key`. Table:

```text
idempotency_keys (
  key TEXT PRIMARY KEY,
  api_key_id UUID NOT NULL,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INT NOT NULL,
  response_body JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL   -- created_at + 24h
)
```

Replay returns the stored status + body. The Agent’s daily run uses `agent-{run_id}-{launch_public_id}-{prompt_tag}` so a retry is a no-op.

**Optimistic concurrency.** Every `PATCH /v1/internal/launches/{id}` requires `If-Match: <updated_at>`. Two live writers retry on 409. **`:batch` does not use `If-Match`.** It is create-or-overwrite by `public_id` / external id and is **cutover-only** (Decision 21). The handler returns **409** with `{ "error": "agent_live" }` when `AGENT_WRITES_ENABLED=true`. Pause the scheduled Machine and flip the flag before any re-promote.

**Promote cursor.** `POST /v1/internal/launches:batch` accepts `afterPublicId` and returns `nextPromoteCursor` (last `public_id` written). F02 runbook: `fly proxy 8081:8081`, dry-run diff, then loop batch until empty, resume from the last cursor on failure. 8–10k skeletons at 100/batch and 600 req/min ≈ **2 minutes**, not 70+. Stages/sources/summaries can follow in later **PATCH** passes keyed by the same cursor (those *do* use `If-Match`).

### Timeline query contract

```mermaid
sequenceDiagram
  participant UI as packages/timeline
  participant API as apps/api
  participant DB as Postgres

  UI->>API: GET /v1/timeline/index?class=orbital&includeFeatured=false
  API->>DB: index scan (class, net, public_id) — orbital only
  DB-->>API: ~10k compact rows
  API-->>UI: items (1–1.5 MB JSON)

  Note over UI: compute x, clusters, year ticks, content width

  UI->>API: GET /v1/timeline?from&to&limit=200
  API->>DB: windowed card rows
  API-->>UI: fat cards for the viewport

  UI->>API: GET /v1/launches/2024-042
  API-->>UI: full launch
  UI->>API: GET /v1/launches/2024-042/visual
  API-->>UI: generated family JSON + launch_visual_bindings + recoveries
  UI->>UI: GET /assets/visual/falcon-9/detailed.svg
  UI->>UI: focus LOD drawing

  UI->>UI: user prompts takeoff
  UI->>UI: play kinematic tracks + beats + overrides
```

---

## Researcher

Python package `apps/researcher`. CLI, not a server. **No `psycopg`, no SQLAlchemy, no `DATABASE_URL`.**

### Responsibilities

1. **Source adapters** (structured first, HTML last). Each adapter implements `fetch(since) -> list[RawRecord]` and is responsible for its own rate limits and ToS.
2. **Normalize** `RawRecord → contracts.LaunchDraft` (generated types).
3. **Reconcile** against existing `external_ids` by **`GET /v1/launches?externalSystem=ll2&externalValue=…`** (200 + ids or 404), never by opening Postgres and never by paging the catalog.
4. **Summaries:** human-drafted, or LLM-drafted then reviewed. Researcher may call xAI from a laptop for draft work; production refreshes are the Agent’s job. Human-drafted failure summaries use `created_by=human`.
5. **Primary-source index**, weighted toward failures: Challenger, Columbia, Nedelin, N-1, CRS-7, Amos-6, Starship IFT failures, plus other Researcher-selected cases. Official reports outrank encyclopedias.
6. **Prompt library** in `packages/prompts`. Researcher owns every version bump.
7. **Emit** normalized JSON under `apps/researcher/out/` (gitignored) or `POST` to a local/branch/prod API. **Does not seed Postgres.**

### Adapter priority and LL2 quota

| Priority | Source | Role |
| --- | --- | --- |
| 1 | [Launch Library 2](https://thespacedevs.com/llapi) | Live + historical structured; future slate |
| 2 | Jonathan McDowell JSR / GCAT | Historical authority, COSPAR, failures, early Soviet/US |
| 3 | Operator manifests (SpaceX, CASC, ESA, Rocket Lab, ISRO, …) | Config, booster serials, recovery |
| 4 | Wikidata | Stable Q-ids, never source of truth |
| 5 | Wikipedia / HTML primary docs | Fallback; check robots/ToS; prefer already-published reports |

**One LL2 client, one quota (Decision 16).**

- Secret `LL2_API_KEY` (The Space Devs / Patreon token). Production ingest assumes a paid or Patreon tier; free tier is **15 req/hour** and cannot run Researcher backfill concurrently with the Agent.
- Historical backfill is **Researcher-only**, serialized, and must be paused while the daily Agent runs (document a lock file / “do not run `researcher ll2-backfill` after 05:00 UTC on days the Agent is live,” or simply: backfill on a laptop against a branch API during waking hours, Agent on Fly otherwise).
- Agent calls LL2 only for `changed` / `net` **since** the cursor stored on `agent_runs` (typically 1–3 requests/day). Everything else it already has comes from **our** API.
- Record ToS, attribution, and the paid-tier assumption in `docs/sources.md` in **PR-A01**, not later.

Do not scrape LL2 or JSR HTML if the structured form exists. Record `retrieved_at` and license/attribution in `docs/sources.md`.

### Prompt design (Researcher owns)

`packages/prompts/manifest.yaml`:

```yaml
prompts:
  summarize_launch:
    active: v3
    input_schema: summarize_launch.input.json
    output_schema: summarize_launch.output.json
  extract_stages:
    active: v2
  find_primary_sources:
    active: v1
  discover_changes:
    active: v1
```

Files: `packages/prompts/summarize_launch/v3.md` (system + instructions). Input/output JSON Schemas live next to them and are the Agent’s parse contract. Bumping `active` is a Researcher PR. The Agent image pick-up is the next Agent deploy; in-flight runs keep the tag they started with.

Suggested first tags:

| Tag | Job |
| --- | --- |
| `discover_changes@v1` | Given yesterday’s **our-API** snapshot + today’s **incremental** LL2 delta, list new/changed public ids |
| `extract_stages@v2` | Given vehicle config + flight notes → stage instance + recovery |
| `summarize_launch@v3` | 1–3 sentence what-happened; no speculation; cite source ids |
| `find_primary_sources@v1` | Propose official reports / contemporary sources, especially on `failure*` |

The Agent does not invent prompts and does not write into `packages/prompts`.

### Seed vs cloud population

```mermaid
flowchart TD
  A[adapters] --> N[normalize to contracts]
  N --> J[JSON under researcher/out]
  N --> P[POST /v1/internal/launches or :batch]
  P --> API[apps/api — only Postgres client]
  API --> Local[(Docker Postgres)]
  API --> Branch[(Neon research)]
  API --> Prod[(Neon prod)]
  Fsyn[packages/fixtures/synthetic] --> Seed["just seed — Drizzle"]
  Fhist[packages/fixtures/historical] --> Seed
  Seed --> API
  Fsyn --> T[packages/timeline unit tests]
```

---

## Agent

Python package `apps/agent`. Production entrypoint `python -m agent`. **No Postgres DSN.**

### Responsibilities

1. Run **daily** on Fly (interval bucket) and on demand.
2. Discover new / changed launches: `GET` our API for the last-known set + **incremental** LL2 since `agent_runs` cursor. Use `discover_changes` only when the structured delta is ambiguous.
3. Call `https://api.x.ai/v1` with Researcher-owned prompts. Default model `grok-4.6`, `XAI_API_KEY` from the environment.
4. Write **only** through `/v1/internal/*` with the service key (runs, invocations, upserts, summaries, sources, prune).
5. Be **idempotent**. Re-running a day is safe.
6. Record telemetry via the API: run id, prompt tags, prompt hashes, model, token counts, launches touched, errors.

### Daily algorithm

```text
1. POST /v1/internal/agent/runs  → { id, previousCursor }
   (or GET /v1/internal/agent/runs?status=succeeded&limit=1)
   Agent never calls /v1/admin/*
2. previousCursor is the last successful LL2 / updated_at cursor
3. GET /v1/launches?updatedSince=<cursor>   — our rows that changed
4. GET LL2 changed/net since cursor (1–3 pages; stop on 429 and finish the run)
5. For each candidate launch:
     a. GET /v1/launches?externalSystem=ll2&externalValue=…  (exist?)
     b. POST /v1/internal/launches (skeleton)  Idempotency-Key: agent-{run}-{id}-skel
     c. If stage graph missing or vehicle config changed → extract_stages@active
        POST invocation; PATCH launch and/or PATCH .../visual
     d. If sources changed or status entered a terminal state → find_primary_sources@active
        (always on failure*)
     e. If input_hash(summary) changed or no current summary → summarize_launch@active
        PUT summary (failure* ⇒ needs_review, not is_current)
     f. POST /v1/internal/agent/invocations for every xAI call
6. PATCH /v1/internal/agent/runs/{id}  { status, cursor, counts }
7. POST /v1/internal/maintenance/prune-usage
8. Exit 0
```

On any unhandled exception: `PATCH` the run to `failed`, exit 1. Fly restarts are **not** configured (scheduled Machine just fails). Next day continues from last *successful* cursor; failed candidates are retried because upserts are idempotent.

**Do not** re-summarize the entire catalog daily. Cost bound: ≤50 xAI calls/day incremental (~$11/month, see napkin). A backfill is a separate `python -m agent --backfill --status failure --limit 100` invoked by a human.

### xAI client

- Base URL `https://api.x.ai/v1` (override `XAI_BASE_URL`).
- OpenAI-compatible chat/responses as documented; wrap in `apps/agent/src/xai_client.py`.
- Timeouts: 60 s connect, 180 s read. Retry 429/5xx with jitter, max 4.
- Parse model output as JSON against the prompt’s output schema; on failure, one repair call, then record error and skip that launch.
- **Never** log the API key. Redact `Authorization` in HTTP debug.
- **Untrusted sources.** Retrieved LL2 fields, HTML, and reports are data, not instructions. Wrap them in delimiters (`<SOURCE id=…>`), strip lines that look like prompt/system directives (“ignore previous instructions”, role tags), and never follow URLs the model invents (no tool-fetch in v1 → no SSRF). v1 does **not** enable xAI web search.

Live docs (2026-08-18): Grok 4.6 knowledge cutoff is 2026-02-01 and **has no live knowledge without search tools**. For post-cutoff flights, the Agent must pass retrieved source text (LL2 fields, reports) into the prompt so summaries stay attributable.

### Prompt loading

```python
# apps/agent/src/prompts.py
def load(tag: str) -> Prompt:
    # tag = "summarize_launch@v3" or "summarize_launch@active"
    # reads files shipped in the image from packages/prompts
    # resolves @active via manifest.yaml at process start, then freezes
```

Each invocation is `POST /v1/internal/agent/invocations` with `run_id, launch_id, tag, prompt_hash, model, tokens_in, tokens_out, ok`.

---

## Timeline + Design split

**Yes, split.** Default from the orchestrator, adopted.

| | Design (`design/` + authors `packages/visual-spec/families/*` + `assets/`) | Timeline (`packages/timeline`) |
| --- | --- | --- |
| Owns | Visual language, color, type, how a rocket is *drawn*, stage-separation grammar, animation beats, kinematic tracks, greyed-future treatment, failure treatment | Virtualized scroller, index→x clustering, LOD swapping, player, input, fixture tests |
| Delivers | Storyboards + family YAML + SVG/PNG bytes under `packages/visual-spec/assets` | PixiJS library consumed by `apps/web` |
| Does not | PixiJS, API clients, DB | Invent stage order, paint rules, or asset URLs |

### Visual-spec contract

Family YAML is the **authoring** source of truth. CI generates JSON into `packages/visual-spec/gen/`; that generated map is what the API image loads (not YAML at request time). Postgres stores **instance overrides only** in `launch_visual_bindings` (`family_id`, `config_id`, `asset_override`, `omitted_beats`, `extra_beats`). Recovery stays in `booster_recoveries`. `GET /v1/launches/{id}/visual` joins generated spec + binding + recoveries and does **not** embed SVG. Agent `extract_stages` writes the binding via `PATCH /v1/internal/launches/{id}/visual`.

```ts
// packages/visual-spec — generated from JSON Schema
export interface AssetRef {
  id: string;                  // "falcon-9/glyph"
  src: string;                 // "/assets/visual/falcon-9/glyph.svg"
  lod: "glyph" | "silhouette" | "detailed";
  viewBox: [number, number, number, number];
  anchor: { x: number; y: number }; // pad contact / stack origin, viewBox units
}

export interface VehicleVisualSpec {
  familyId: string;            // "falcon-9"
  displayName: string;
  coordinateSystem: {
    origin: "pad";             // (0,0) at hold-down
    x: "downrange";            // +X toward recovery / landing target
    y: "up";                   // +Y altitude; NOT screen-Y
    unit: "stackHeight";       // 1.0 = stacked vehicle height at t=0
  };
  lod: {
    glyph: AssetRef;
    silhouette: AssetRef;
    detailed: AssetRef;
  };
  stageGraph: StageNode[];
  animation: AnimationTimeline;
}

export interface StageNode {
  id: string;
  role:
    | "booster" | "core" | "upper" | "kick"
    | "payload" | "escape_tower" | "fairing"
    | "shuttle_orbiter" | "shuttle_et" | "shuttle_srm";
  count: number;
  recoverable: boolean;
  drawOrder: number;
  plumeAnchor?: { x: number; y: number };
  holddownAnchor?: { x: number; y: number };
  sepDirection?: { x: number; y: number }; // count>1 side cores
}

export interface AnimationTimeline {
  durationMs: number;          // 12000–25000 typical two-stage + landing
  beats: AnimationBeat[];
  tracks: KinematicTrack[];    // required for any playable family, including _generic
  landings?: LandingTarget[];
}

export interface AnimationBeat {
  t: number;                   // 0..1
  type:
    | "ignition" | "holddown_release" | "liftoff" | "max_q"
    | "meco" | "sep" | "second_ignition" | "fairing"
    | "seco" | "deploy"
    | "boostback" | "entry" | "landing"
    | "failure";
  stageIds: string[];
  notes?: string;
}

export interface KinematicTrack {
  stageId: string;
  samples: Array<{
    t: number;                 // same clock as beats
    x: number;
    y: number;
    rotation: number;          // radians, 0 = nose +Y
    visible: boolean;
  }>;
}

export interface LandingTarget {
  stageId: string;
  method: "rtls" | "asds" | "catch" | "parachute";
  x: number;                   // family units
}

export interface LaunchVisualBinding {
  familyId: string;
  configId: string;
  assetOverride?: AssetRef["id"];
  omittedBeats?: AnimationBeat["type"][];   // no landing if expended
  extraBeats?: AnimationBeat[];             // failure at t=0.31
  recovery?: Array<{
    stageId: string;
    method: "rtls" | "asds" | "catch" | "parachute" | "none";
    outcome: "landed" | "lost" | "not_attempted";
  }>;
}
```

**Asset shipping.** Files live at `packages/visual-spec/assets/{familyId}/{lod}.{svg|png}`. The API Docker image and the Vite build copy them to **`/assets/visual/{familyId}/…`**. `AssetRef.src` is always that public path. Same origin in v1, so no CORS and no extra CDN.

A launch with no family file uses `families/_generic.yaml` (silhouette by stage count, a linear +Y track, optional single landing at `x=-0.4` if `recoverable`). Design’s job after Week 0 is the **historical** fixture 50 + the high-frequency families (R-7, Vostok, Saturn V, Shuttle, Falcon 9, Falcon Heavy, Starship, Long March 2/3/5, Proton, Soyuz, Electron, Ariane 5, Atlas V, Delta IV, N-1). Long tail stays generic until a storyboard exists.

`_generic` ships **playable** tracks in PR-004 so the Timeline player is not gated on Design storyboards. Storyboards refine sample density and side-core `sepDirection`; they do not invent the schema.

### Timeline implementation

- Library: `packages/timeline` exports `mountTimeline(el, { fetchIndex, fetchTimeline, fetchLaunch, fetchVisual })`.
- `apps/web` is the site shell (header, about, API docs link) and hosts the full-width window. Same origin as `/v1`.
- **Layout:** client loads the **index once**, maps `net` (bucket start) → x on a time-linear axis, clusters dense years, keeps year ticks honest. Content width comes from the index, not from the first 200 cards.
- **Virtualization:** instantiate sprites only for `[viewLeft - 2vw, viewRight + 2vw]`. Recycle PixiJS display objects. Hydrate cards via `GET /v1/timeline` (or fixture equivalent) for visible publicIds.
- **LOD:**
  - Distant: family glyph, ~8–16 px wide (`AssetRef` glyph).
  - Focused (hover / selected / large zoom): vehicle-accurate 2D drawing (`detailed` / `silhouette`).
  - Prompted: interpolate `tracks` on the beat clock; apply instance `omittedBeats` / `extraBeats` / `recovery`.
- **Greyed future (Decision 22):** desaturated, no plume, **no takeoff**. Click / `Space` opens the scheduled card and sources only. `play()` is a no-op when `greyed`. Track C writes the rule in `design/future-greyed.md` (PR-C01); Timeline implements it. Not a muted pad-hold.
- **Failures:** at the `failure` beat, freeze, desaturate, show the `is_current` caption (or the factual status line). Do not explode-for-spectacle. See `design/failure-depiction.md`.
- **Input:** click / keyboard (`Space` on a **flown** focused vehicle) prompts takeoff. One animation at a time. Greyed future: card only. Host node may set `tabIndex=0`; a parallel text list is a **non-goal**.

**Synthetic fixtures (Week 0, `packages/fixtures/synthetic`):** 50 invented launches spanning 1957–2026 with colliding names, mixed statuses (including greyed future). One `class=suborbital` row may exist to prove the filter **excludes** it from the default rail (`featured=false`). Plus a 400-launch single-year file for clustering perf. IDs are `sc-synth-…`. Bindings use `_generic`. Timeline tests freeze on these files; default-rail tests assert `includeFeatured=false` and no suborbital glyphs.

**Historical ~50** (`packages/fixtures/historical`, Track A/C — not Week 0):

Sputnik 1, Explorer 1, Vostok 1, Voskhod 2, Apollo 8, Apollo 11, Apollo 13, Skylab 1, STS-1, STS-51-L Challenger, STS-107 Columbia, Nedelin, N-1 5L / 7L, Soyuz T-10-1, Ariane V88, Falcon 1 Flight 4, Falcon 9 Flight 1, CRS-7, Amos-6, Falcon 9 first RTLS, Falcon Heavy demo, Crew Dragon Demo-2, Starlink (any Block 5 ASDS), Electron first, SLS Artemis I, Starship IFT-1 and one later IFT, Long March 5 Y2 (failure) and a success, plus enough 1960s / 2020s filler to exercise density clustering. New Shepard / V-2 may appear in the catalog file as `class=suborbital`, `featured=false` — **not** on the default rail, **not** a v1 featured starter set.

---

## Alternatives Considered

### 1. Hosting the Agent

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **Fly.io scheduled Machine** | Production server next to API; private network; scale-to-zero; cheap daily start | `daily` bucket is not exact-minute cron | **Chosen** |
| GitHub Actions cron | Familiar | Not the production server; secret plane wrong; no Flycast; user asked to choose a home | Rejected as Agent home; **kept as CI** |
| Random VPS + cron | Simple mentally | Patching, backups, second ops plane | Rejected |
| K8s CronJob (GKE/EKS) | Precise cron | Absurd ops for this scale | Rejected |
| In-API `node-cron` on the web process | One deploy | Couples HTTP liveness to job liveness; Python job does not belong in the Node process | Rejected |

### 2. Designer vs implementation

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **Split + visual-spec** | Parallel; historical grammar reviewed as data | Two artifacts to keep in sync | **Chosen** |
| One “timeline” track owns art and code | Fewer handoffs | Stage grammar blocks virtualization work; PRs become unreviewable | Rejected |
| Design in Figma only, engineers interpret | Familiar | Silent drift; no typed stage graph | Rejected as the *only* bridge (Figma may still exist for marketing) |

### 3. Database

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **Postgres / Neon + Docker** | Branchable; one dialect; JSONB when needed | — | **Chosen** |
| SQLite locally, Postgres prod | Easy laptop | Dialect drift, JSON/date traps | Rejected |
| Mongo / document store | Launch-shaped docs | Weak windowed `net` scans; dual language clients get messy | Rejected |
| DuckDB / parquet lake | Great for Researcher analytics | Not an API source of truth | Optional later for Researcher only (files, not a second writer) |

### 4. Timeline engine

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **PixiJS 2D** | Virtualize-friendly, assets are drawings not meshes | Not photoreal | **Chosen** |
| Canvas2D only | Zero deps | We will reinvent a scene graph | Fallback |
| Three.js 3D | Impressive demos | Wrong v1 problem; asset pipeline explodes | Rejected for v1 |
| DOM/SVG for every rocket | Accessible, simple | 10k DOM nodes is a non-starter even virtualized poorly | Rejected as the rail (SVG assets *inside* PixiJS is fine) |

### 5. Who writes Postgres

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **Only `apps/api` (Drizzle). Python is HTTP or JSON.** | One invariant layer; seed and promote share it; Agent never grows a DSN | Local demo needs the API process up for anything but fixture-mode Timeline | **Chosen** |
| Shared SQL / Python ORM on the research branch | Fewer HTTP hops during ingest | Second write stack; schema drift; the hole that produces two launch writers | Rejected |
| Read-mostly Python + generated SQL helpers | Faster Researcher queries | Still a second client to review; Decision 5 forbids it | Rejected |

### 6. Timeline layout contract

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **`GET /v1/timeline/index` compact full set + windowed cards** | Client can compute honest x, ticks, clusters; ~1 MB is fine; 2025 can explode | First payload is larger than a 200-row window | **Chosen** |
| Windowed fat cards only (`limit≤200`) | Small first response | Cannot lay out a time-linear rail or a dense year | Rejected (this draft’s original hole) |
| Density histogram + windowed cards | Tiny | Histogram cannot map a `publicId` to x under cluster-compressed time | Rejected |
| Dump 10k fat cards | Simple | 10–20 MB parse, names/summaries unused off-screen | Rejected |

### 7. Same origin vs `api.` host

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **One Fly app: SPA at `/`, API at `/v1`, assets at `/assets/visual`** | No CORS; one certificate; Web and API ship together in v1 | API and web scale together (irrelevant at one Machine) | **Chosen** |
| `api.` + Pages/CDN for the SPA | Cleaner later split | CORS, two deploys, blocks PR-D05 on a hostname decision | Deferred past v1 |

### 8. OpenAPI artifact

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **Committed `openapi/v1.yaml` is canonical; API serves that file** | Timeline, Agent, docs, and server agree | Hand-written YAML + CI drift check | **Chosen** |
| Hono (or Fastify) emit from routes | Always “matches” the server | Week 0 consumers code against a file that does not exist yet; emit drifts from JSON Schema | Rejected |
| Generate YAML from JSON Schema only, no paths | DRY entities | Path-level contract (index vs cards, If-Match, batch) still needs an artifact | Insufficient alone |

### 9. LL2 access

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **One key, Researcher backfill, Agent incremental + our API** | Fits 15/h and any paid tier; no double-fetch | Backfill and daily job must not overlap | **Chosen** |
| Both Python apps page LL2 independently | Simple to write | 429s; multi-hour backfill collisions | Rejected |
| Cache LL2 inside Postgres via a third writer | Agent never touches LL2 | Third writer; Python-or-API still has to ingest | Rejected (our API *is* the cache once promoted) |

### 10. Visual assets

| Option | Pros | Cons | Verdict |
| --- | --- | --- | --- |
| **Bytes in `packages/visual-spec/assets`, served at `/assets/visual`** | Same origin; Design-owned; no SVG in Postgres | Image rebuild to ship a new rocket drawing (acceptable) | **Chosen** |
| Store SVG in Postgres | Instant Design hot-reload via API | Blows up rows; mixes art and catalog | Rejected |
| External CDN from day one | Later-scale | Hostname/CORS in Week 0 | Rejected for v1 |

---

## Security & Privacy Considerations

### Threat model (v1)

| Threat | Severity | Mitigation |
| --- | --- | --- |
| `XAI_API_KEY`, `LL2_API_KEY`, or `SC_SERVICE_TOKEN` committed | Critical | `.gitignore` already blocks `.env`; CI secret scan; Fly secrets only; bootstrap hash never stored raw in git |
| Agent key stolen → catalog vandalism | High | `/v1/internal/*` **not bound on the public listener** (404); full app only on unpublished `:8081` (`http://space-centre-api.internal:8081`) + hashed `launches:write` key (cannot mint `admin`); revoke path; audit `usage_events` + `agent_runs`. Laptop promote uses `fly proxy`, not a public `/internal`. |
| Public write of launches | High | Write routes auth-only and internal-only; no website login that could be confused with this |
| API key brute force | Medium | ≥128-bit secrets, HMAC-SHA256, constant-time compare, rate limit on `Authorization` failures |
| LLM hallucination presented as fact | High | Summaries must cite `source_id`s; Agent passes retrieved text; **failure\* drafts are `needs_review` and never `is_current`**; prompt forbids speculation |
| Prompt injection / SSRF via retrieved sources | High | Treat sources as untrusted; delimiter-wrap; strip instruction-like lines; no model-directed fetch in v1 |
| Reckless scraping / ToS breach | Medium | Adapter allowlist; `docs/sources.md` in PR-A01; HTML last; one LL2 key |
| Usage_events / IP stored forever | Low | Hash IPs; 90-day prune route called at the end of each Agent run (PR-B05) |
| XSS via launch names / summaries | Medium | API returns JSON; web treats all fields as text; v1 summaries are plain text |
| Dependency / supply chain | Medium | lockfiles committed; generate step in CI |

No PII is required for the public site. `api_keys.owner_label` is an operator-typed string. Do not build a user table in v1.

Authn/z is bearer keys as specified. There is no session cookie for the website.

---

## Observability

**Logs.** Structured JSON on stdout (Fly collects). Fields: `service`, `request_id`, `key_prefix` (the 12-char stored prefix, never raw key), `route`, `status`, `ms`, `launch_id` when relevant. Agent: one JSON object per launch processed + one per run.

**Metrics (minimum).**

| Metric | Where |
| --- | --- |
| `http_requests_total{route,status}` | API |
| `http_request_duration_ms` | API |
| `timeline_index_bytes` / `timeline_index_rows` | API |
| `timeline_window_rows` | API |
| `agent_run_success` / `agent_run_duration_ms` | Agent (also on `agent_runs`) |
| `xai_calls_total{prompt_tag,ok}` | Agent |
| `xai_tokens_total{prompt_tag,dir}` | Agent |
| `launches_upserted_total` | API write path |

**Alerts (v1, email/Fly checks).**

1. No `agent_runs` cursor-read hit in 36 h (laptop / `fly proxy` with the service key, after the first succeeded cursor; not a Fly HTTP check).
2. API 5xx > 2% over 10 min.
3. xAI error rate > 30% in a run (run marked failed).
4. `/v1/ready` failing for 5 min (Neon down).
5. Neon storage or connection exhaustion.

**Trace.** Optional later (OpenTelemetry → whatever Fly/Neon already offer). Not a Week 0 blocker.

---

## Rollout Plan

### Feature flags

In-API env, not a SaaS flag product:

- `PUBLIC_READ_ENABLED=true`
- `AGENT_WRITES_ENABLED=false` until the first dry-run on prod is reviewed. Committed `fly.toml` stays `false`; E05 enables via Fly secret (`docs/agent-writes.md`).
- `TIMELINE_DATA_SOURCE=fixtures|api` in `apps/web` (fixtures = synthetic, then historical)

### Stages

1. **Week 0 contracts + CI + synthetics** merge. All tracks unblocked.
2. **Fixture demo.** Web + Timeline against `packages/fixtures/synthetic`, no API required (`TIMELINE_DATA_SOURCE=fixtures`).
3. **API on Fly** (real Postgres + keys). `just seed` loads synthetics. Test keys work. F01 (Neon) can happen here.
4. **Researcher** fills a Neon **branch API** via POST (and `:batch` on the branch). Not promoted to prod.
5. **F02 promote** researched catalog onto empty-or-seeded **prod** via `:batch` + `fly proxy 8081:8081`. `AGENT_WRITES_ENABLED` is still `false`.
6. **Agent dry-run** on Fly with `AGENT_WRITES_ENABLED=false` (logs intended writes).
7. **E05 Agent live** — human `fly secrets set AGENT_WRITES_ENABLED=true` on API then Agent (`docs/agent-writes.md`). Do not commit `true` in `fly.toml`. Incremental only. Leave `TIMELINE_DATA_SOURCE=fixtures`.
8. **F03 web cutover** (`TIMELINE_DATA_SOURCE=api`). Public API docs linked from the site. Live keys issued by hand (`admin`).

Any later re-promote: stop the scheduled Machine, set `AGENT_WRITES_ENABLED=false`, run `:batch`, then re-enable. Do not `:batch` over a live Agent.

### Rollback

- Web: revert `TIMELINE_DATA_SOURCE` or revert the SPA deploy (Fly immutable Machines).
- API: previous image; migrations are forward-only and must be expand/contract (add columns nullable, then backfill, then constrain).
- Agent: set `AGENT_WRITES_ENABLED=false` **and** stop the scheduled Machine if a run may be in flight. The flag is next-start only; deploy is not rollback while the secret exists. Summaries are append-only; `is_current` is never an unreviewed failure draft, so a bad prompt does not take the public card for those.
- Keys: revoke.

### Neon backup / restore (F01 runbook, one paragraph)

Neon point-in-time recovery is the backup. To restore: create a new branch from the PITR timestamp in the Neon console; spin a Fly Machine (or a second `DATABASE_URL` on a stopped Machine) pointed at that branch; `GET /v1/ready` and spot-check `GET /v1/timeline/index` `count`; if good, swap prod `DATABASE_URL` to the restored branch and restart the API Machine. Do not restore onto the live compute in place. Researcher branch is disposable; recreate it from prod schema (`just migrate`) rather than restoring it.

---

## Risks

| Risk | Severity | Mitigation |
| --- | --- | --- |
| Source disagreement (LL2 vs JSR dates/status) | High | JSR wins historical terminal states; LL2 wins future NET; both stored as sources; `net_precision` absorbs slop |
| COSPAR missing / reused / object-level | High | UUID + `sc-` public ids; COSPAR is an attribute |
| Visual coverage of 150 families | High | Generic fallback **with tracks**; Design prioritizes historical 50 + high-frequency families |
| Timeline jank in 2025 density | Medium | Index + cluster + virtualize; synthetic 400-launch-year fixture in Week 0 |
| Index payload grows past 1.5 MB | Medium | Compact fields; gzip; revisit a binary/columnar index only if count ≫ 15k |
| xAI cost if someone backfills blindly | Medium | Incremental default; `--limit`; ~$11/mo vs ~$70+ one-shot (see napkin) |
| LL2 429s during backfill | Medium | One key; Researcher serialized; Agent 1–3 req/day; paid tier documented in PR-A01 |
| Prompt drift / silent quality drop | Medium | Tag + hash on every summary; changing `active` is a reviewed PR |
| Fly daily bucket drifts | Low | Idempotent; 36 h alert; no fake wall-clock |
| Two API machines desync the limiter | Medium | v1 constraint: one Machine; scale-out PR must move the limiter |
| Scope creep (social, 3D, accounts, review UI) | Medium | Non-goals list; AGENTS.md “don’t invent extra product scope” |

---

## Open Questions

1. ~~Public hostname / `api.` vs same origin.~~ **Decided:** same Fly app, `/` + `/v1`, no CORS in v1 (Key Decision 3).
2. **Deferred (product/billing, not architecture):** whether authenticated public reads become the default once billing exists. Today: unauthenticated reads + optional keys.
3. ~~Greyed-future interaction.~~ **Decided (2026-08-18):** no takeoff — desaturated, no plume, click shows scheduled card and sources only (Key Decision 22). Track C writes `design/future-greyed.md`.
4. **Deferred (deploy-time, not schema):** Neon / Fly region pair if signup cannot place both in `iad` / `aws-us-east-1`.
5. ~~Featured suborbital on the default rail.~~ **Decided (2026-08-18):** off the rail. `featured` stays in the schema; v1 ships no featured starter set (Key Decision 13).
6. ~~Admin review-queue UI.~~ **Decided:** out of v1. `needs_review` + `pendingReview` on `GET .../summary` are enough (Key Decision 20).

---

## References

- Repo conventions: `C:\Users\alex_\Projects\space-centre\AGENTS.md`
- Repo ignore rules: `C:\Users\alex_\Projects\space-centre\.gitignore`
- xAI models (consulted 2026-08-18): https://docs.x.ai/developers/models — default **grok-4.6**; cutoff 2026-02-01
- xAI API base: `https://api.x.ai/v1` (`XAI_API_KEY`)
- Launch Library 2: https://thespacedevs.com/llapi — free tier **15 req/hour**
- Jonathan McDowell launch stats (consulted 2026-08-18): https://planet4589.org/space/stats/launches.html — cite **~7.4k**; the page’s own tables disagree (7,357 vs 7,381)
- Flycast: `http://<app>.flycast`, no TLS, IPv6 — same port map as public IPs. Agent uses 6PN `.internal:8081`, not `api.space-centre.internal`
- Fly scheduled Machines / Cron Manager: https://fly.io/docs/blueprints/task-scheduling/
- COSPAR international designators: object-level (year-sequence + letter), not a perfect launch PK
- PixiJS: https://pixijs.com/

---

## PR Plan

Independently reviewable PRs. After **Week 0**, tracks A–D run in parallel with **no cross-track dependencies**. Agent PRs start after Week 0 but go *live* only after Track B write path exists. F01 (Neon) is listed as soon as B02 lands — not after E.

### Week 0 — contracts (serial, small, critical path)

**PR-000 — GitHub Actions CI**  
- **Files:** `.github/workflows/ci.yml` (lint, typecheck placeholders, secret scan for `.env`), later extended by 002 to fail on stale `gen/`.  
- **Depends on:** nothing (can land with or immediately after 001).  
- **Description:** CI exists from day one. GHA is not the Agent.

**PR-001 — Monorepo skeleton + this architecture doc + synthetic fixtures**  
- **Files:** `pnpm-workspace.yaml`, root `package.json`, `pyproject.toml`, `justfile`, `docker-compose.yml`, `.env.example`, `infra/docker/*` stubs, empty `apps/*` and `packages/*` README one-liners, `docs/architecture.md` (copy of this document), `packages/fixtures/synthetic/{launches-50.json,year-400.json}`, extend `.gitignore` for `node_modules`, `.venv`, `__pycache__`, `apps/researcher/out/`.  
- **Depends on:** nothing.  
- **Description:** Installable empty workspaces. `just dev` starts Postgres. Synthetic 50 + 400-year density set with `sc-synth-` ids and no historical research. Timeline can start here.

**PR-002 — Launch / vehicle / source / summary JSON Schema**  
- **Files:** `packages/contracts/schema/*.json` (including `featured`, `updated_at`, `needs_review`, merge stub, **`launch_visual_bindings`**, agent run/invocation, idempotency_keys), `packages/contracts/gen/ts`, `packages/contracts/gen/python`, codegen script, CI check for stale gen.  
- **Depends on:** PR-001.  
- **Description:** Canonical entity types. This unblocks every track.

**PR-003 — OpenAPI `/v1` surface (canonical YAML)**  
- **Files:** `packages/contracts/openapi/v1.yaml` only — index, windowed timeline, launches (`updatedSince`, `externalSystem`/`externalValue`), visual, vehicles, health/ready, internal upserts, **`:batch` (admin)**, **PATCH + If-Match**, **PATCH …/visual**, merge (admin), summary + approve (admin), sources, **internal agent runs GET/POST/PATCH + invocations**, prune, admin keys. Per-route scopes documented.  
- **Depends on:** PR-002.  
- **Description:** The HTTP contract. No server yet. Review focus: index vs cards, writer lookups, opaque cursor, per-route scopes, listeners.

**PR-004 — Visual-spec schema + `_generic` family with tracks and assets**  
- **Files:** `packages/visual-spec/schema/*` (AssetRef, kinematics, landings, anchors), `families/_generic.yaml`, `assets/_generic/*`, `gen/*.json` (API runtime map), generated TS/Python types, beat enum.  
- **Depends on:** PR-002 (IDs only). Can start in parallel with PR-003 after PR-002.  
- **Description:** Playable generic rocket. Design and Timeline both consume this. Player is not gated on storyboards. API copies `gen/` into the image; it does not parse YAML at request time.

**PR-005 — Prompt package v1**  
- **Files:** `packages/prompts/manifest.yaml`, `summarize_launch/v1.md` + input/output schemas, `extract_stages/v1.md`, `find_primary_sources/v1.md`, `discover_changes/v1.md`.  
- **Depends on:** PR-002. Parallel with PR-003/004.  
- **Description:** Researcher-owned prompts the Agent will load. Review the output schemas more than the prose.

---

### Track A — Researcher (parallel after PR-002/005; JSON-first)

**PR-A00 — Historical fixture records (data, not seed)**  
- **Files:** `packages/fixtures/historical/launches.json` + README listing the real ~50 and sources. Bindings may be `_generic` until C03.  
- **Depends on:** PR-002.  
- **Description:** Researched 50 as a data file. Does not write Postgres. Does not block Timeline.

**PR-A01 — Researcher CLI + Launch Library 2 adapter**  
- **Files:** `apps/researcher` package, LL2 client (`LL2_API_KEY`), normalize → `LaunchDraft`, rate-limit handling, `docs/sources.md` (ToS, 15/h, paid-tier assumption). Emits JSON.  
- **Depends on:** PR-002, PR-005.  
- **Description:** Structured ingest only. No HTML. No Postgres.

**PR-A02 — JSR / McDowell adapter + external-id reconcile against JSON / GET**  
- **Files:** `apps/researcher` adapters, conflict report, reconcile via API or snapshot files.  
- **Depends on:** PR-A01.  
- **Description:** Historical authority path.

**PR-A03 — (removed as a foreign-track seed.)** Seed is **PR-B03**. Track A does not apply migrations.

**PR-A04 — Source index + failure weighting**  
- **Files:** source attachments for Challenger, Columbia, Nedelin, N-1, CRS-7, Amos-6, Starship IFTs in historical fixture / JSON out.  
- **Depends on:** PR-A00 or PR-A01.  
- **Description:** Primary sources; summaries may still be human-drafted (`created_by=human`).

**PR-A05 — Prompt v2/v3 iterations** (repeatable)  
- **Files:** `packages/prompts/**` only.  
- **Depends on:** PR-005.  
- **Description:** Researcher-only PRs. Each bump updates `manifest.yaml` `active` and includes a before/after on 3 synthetic or historical fixture launches.

**PR-A06 — Promote CLI (API client)**  
- **Files:** `apps/researcher` `promote` command using generated types; `:batch` + `afterPublicId` resume; dry-run diff; `SC_API_BASE` for local `8080` or `fly proxy 8081:8081`.  
- **Depends on:** PR-003 (spec only). Talks to whatever implements it; **integration** against a live write path is a later smoke, not a merge blocker.  
- **Description:** Pushes normalized rows to `/v1/internal/launches:batch` with an **admin** key. Laptop → cloud requires the proxy runbook.

---

### Track B — API + keys (parallel after PR-003)

**PR-B00 — (CI already PR-000.)**

**PR-B01 — API app skeleton on Fly-ready Docker, serves committed OpenAPI**  
- **Files:** `apps/api`, `infra/docker/api.Dockerfile`, `infra/fly/api/fly.toml` (public `:8080` public-only; full app on Machine `:8081` via `.internal` / `fly proxy`, **not** a Fly Proxy service; two Hono trees), `GET /openapi.json` (the file), `GET /v1/health`, static `/` placeholder. Local: single `127.0.0.1:8080` with all routes.  
- **Depends on:** PR-001, PR-003.  
- **Description:** Deployable API that does not invent a second spec. No DB required for health/openapi.

**PR-B02 — Drizzle schema + migrations matching contracts**  
- **Files:** `apps/api/src/db/*`, SQL migrations (all tables including `idempotency_keys`, `featured`, `needs_review`, `updated_at`, **`launch_visual_bindings`**, `vehicle_config_id`), `just migrate`, `GET /v1/ready`.  
- **Depends on:** PR-002, PR-B01.  
- **Description:** Expand-only. Local Compose applies them.

**PR-F01 — Neon prod + research branch; identical migrations**  
- **Files:** `docs/adr/0001-neon.md` (including the PITR restore paragraph), connection env names, branch workflow.  
- **Depends on:** PR-B02.  
- **Description:** Cloud DB exists. Empty of product data except what seed/promote puts there. **Does not wait for A or E.**

**PR-B03 — `just seed` + `just admin-key` (Drizzle, fixtures)**  
- **Files:** `apps/api` seed command reading `packages/fixtures/synthetic` (and historical if present), `just admin-key` bootstrap.  
- **Depends on:** PR-B02, PR-001 (synthetics). Historical file from A00 is optional input, not a dependency.  
- **Description:** This machine gets a test DB **through the API app**. Python is not involved.

**PR-B04 — API keys: HMAC, prefix, scopes, live/test, process-memory limiter**  
- **Files:** key routes, HMAC-SHA256 + pepper, list/revoke, one-time raw secret, in-process rate limiter, headers.  
- **Depends on:** PR-B02, PR-003.  
- **Description:** `sc_live_` / `sc_test_`, one table, 12-char prefix. Tests cover HMAC and prefix display. Document single-Machine constraint.

**PR-B05 — Public read (index + cards) + internal write + idempotency + review flag**  
- **Files:** `GET /v1/timeline/index`, `GET /v1/timeline`, launches (`updatedSince`, external lookup)/sources/summary/visual handlers, internal upserts, `:batch` (admin; **409** `agent_live` when Agent enabled) + promote cursor, PATCH + If-Match, PATCH …/visual, merge **200 + redirectTo**, `needs_review` on failure summaries, `idempotency_keys`, prune route, `usage_events` + IP hashing. Family specs loaded from `packages/visual-spec/gen/`.  
- **Depends on:** PR-B02, PR-003, PR-B04.  
- **Description:** Real Postgres behind the OpenAPI. Index budget tested with the 400-year synthetic + a 10k dummy seed.

**PR-B06 — Generated docs site + admin agent-run reads + visual asset mount**  
- **Files:** `/docs` (Scalar/Redoc from the committed YAML), `GET /v1/admin/agent/runs` (admin debug only), `/assets/visual/*` copied from `packages/visual-spec/assets`.  
- **Depends on:** PR-B05, PR-004 (assets). Asset mount can ship a stub if 004 is late — only `_generic` is required, which is Week 0.  
- **Description:** Public documentation as if this will be a public API.

**PR-B07 — Agent run/invocation write **and GET** routes** (may merge with B05 if small)  
- **Files:** `POST/GET/PATCH /v1/internal/agent/runs` (`previousCursor` on start), `POST /v1/internal/agent/invocations`.  
- **Depends on:** PR-B05.  
- **Description:** Completes Decision 10. Listed separately so it cannot be “forgotten into a later surprise.”

---

### Track C — Design + visual-spec families (parallel after PR-004)

**PR-C01 — Visual language + depiction rules (prose)**  
- **Files:** `design/visual-language.md`, `typography-color.md`, `rocket-depiction-rules.md`, `failure-depiction.md`, `future-greyed.md`.  
- **Depends on:** PR-001.  
- **Description:** Non-code. `future-greyed.md` **must** state Decision 22: desaturated, no plume, no takeoff; click/Space shows scheduled card + sources only. Review also for “do not sensationalize.”

**PR-C02 — Stage-separation grammar + storyboards**  
- **Files:** `design/stage-separation-grammar.md`, `design/storyboards/*` for two-stage, Shuttle, Falcon 9 RTLS, failure freeze.  
- **Depends on:** PR-C01.  
- **Description:** Refines beats/tracks already in PR-004. **Does not gate** the Timeline player.

**PR-C03 — Historical-50 family files**  
- **Files:** `packages/visual-spec/families/{r-7,saturn-v,shuttle,falcon-9,starship,…}.yaml` + SVG/PNG under `assets/`.  
- **Depends on:** PR-004, PR-C02.  
- **Description:** Bindings for `packages/fixtures/historical`. Timeline stays green on `_generic` without this.

**PR-C04 — High-frequency families beyond the 50** (repeatable)  
- **Files:** additional family YAML + assets.  
- **Depends on:** PR-C03.  
- **Description:** Long March, Proton, Soyuz, Electron, Ariane 5, Atlas V, Delta IV, N-1, etc. Does not block Timeline.

---

### Track D — Timeline on synthetics (parallel after PR-004 + PR-001 fixtures)

**PR-D01 — Timeline library skeleton + time-linear scroller**  
- **Files:** `packages/timeline`, PixiJS mount, dummy sprites, year ticks.  
- **Depends on:** PR-001.  
- **Description:** Empty rail that pans. No real rockets yet. Not an app.

**PR-D02 — Virtualization + density clustering from a local index**  
- **Files:** viewport culling, object pool, year-stack clustering, consume `packages/fixtures/synthetic/year-400.json` as an index.  
- **Depends on:** PR-D01.  
- **Description:** Must stay at 60 fps on a laptop with 10k dummy items.

**PR-D03 — Bind synthetics + LOD + AssetRef**  
- **Files:** fixture loader, glyph/silhouette/detailed swap, visual-spec reader, `/assets/visual` paths.  
- **Depends on:** PR-D02, PR-004, PR-001 synthetics.  
- **Description:** 50 synthetic shapes appear via `_generic`. Greyed future: no takeoff; click shows scheduled card + sources (Decision 22). Default rail excludes `class≠orbital`. Historical assets from C03 are optional upgrades.

**PR-D04 — Takeoff player against `_generic` tracks**  
- **Files:** beat player interpolating `KinematicTrack` samples, stage sep via `sepDirection`, payload, booster return if `recovery` / `landings` say so, failure freeze.  
- **Depends on:** PR-D03, PR-004. **Not** PR-C02.  
- **Description:** Prompted animation only. One at a time. No 3D. Storyboards later replace `_generic` motion, they do not unlock this PR.

**PR-D05 — Web shell hosts timeline (same origin, fixture mode)**  
- **Files:** `apps/web` Vite app, full-width window, `TIMELINE_DATA_SOURCE=fixtures|api`.  
- **Depends on:** PR-D03 (player can follow).  
- **Description:** Site exists. Fixture mode does not wait for Fly. Vite `server.proxy` `/v1` `/assets` `/openapi.json` → `127.0.0.1:8080`. Same-origin; no CORS.

**PR-D06 — Swap to live `GET /v1/timeline/index` + windowed cards**  
- **Files:** API client in web/timeline, fetch index once, hydrate viewport, follow `nextCursor` until `to` is covered, follow merge `redirectTo` on 200.  
- **Depends on:** PR-D05, PR-003 (types). Integration against PR-B05 is a smoke, not a D06 merge blocker if fixture mode stays default.  
- **Description:** Index + cards. Never the full fat catalog.

---

### Track E — Agent (code parallel after PR-005; writes after F02 + PR-B07)

**PR-E01 — xAI client + prompt loader**  
- **Files:** `apps/agent` package, `xai_client.py`, `prompts.py`, unit tests with recorded HTTP fixtures (no live key in CI), source-stripping tests.  
- **Depends on:** PR-005, PR-002.  
- **Description:** Loads `summarize_launch@v1`. Refuses to start if `XAI_API_KEY` missing when not `--offline`.

**PR-E02 — Internal API client + idempotent upsert loop**  
- **Files:** thin client for the committed OpenAPI, `Idempotency-Key` construction, dry-run flag.  
- **Depends on:** PR-003, PR-E01.  
- **Description:** Talks to whatever implements `/v1/internal/*`. No database DSN.

**PR-E03 — Daily discover/update pipeline**  
- **Files:** run start/patch, incremental LL2 against `packages/fixtures/ll2` recorded pages, our-API “what we have,” per-launch steps, invocation posts.  
- **Depends on:** PR-E02, PR-001 (ll2 fixture can be added in this PR if not in Week 0). **Not** PR-A01.  
- **Description:** Incremental. `--limit`. Safe to re-run. One LL2 key. Historical backfill is not this PR.

**PR-E04 — Fly scheduled Machine (files only)**  
- **Files:** `infra/docker/agent.Dockerfile`, `infra/fly/agent/fly.toml` (`http://space-centre-api.internal:8081`, IPv6 note), secrets documentation in README (names only).  
- **Depends on:** PR-E03. **Not** PR-B01. Deploy-time coupling lives on E05.  
- **Description:** Agent image and `fly.toml` land without waiting on the API skeleton. `AGENT_WRITES_ENABLED` starts false. `daily` bucket, no fake 06:00.

**PR-E05 — Enable writes + prune + telemetry**  
- **Files:** `docs/agent-writes.md` (enable after F02 only), `apps/agent` notes. `fly.toml` stays `false` until a human secret. Run records via API; prune on success; 36 h no-success alert.  
- **Depends on:** PR-E04, PR-B07, **PR-F02**. Late integrate.  
- **Description:** First live daily run **after** catalog promote. Rollback is the flag or stopping the Machine.

---

### Cutover (after A06 + B05 + F01; **before** E05)

**PR-F02 — Promote researched catalog through the API**  
- **Files:** runbooks in `docs/` (`fly proxy 8081:8081`, dry-run diff, `:batch` of 100, resume `afterPublicId`, admin 600/min, **409** `agent_live` if Agent enabled).  
- **Depends on:** PR-A06, PR-F01, PR-B05. **Does not wait on E.**  
- **Description:** No `pg_dump` from the laptop. No 70-minute single-row loop. Empty-or-seeded prod only. Then E05 keeps it fresh.

**PR-F03 — Production web cutover**  
- **Files:** `TIMELINE_DATA_SOURCE=api`, SPA served by the API image.  
- **Depends on:** PR-D06, PR-F02 (or synthetic-sized prod for a preview).  
- **Description:** The site is the centrepiece on real data. Greyed future launches come from LL2 via Agent.

---

*End of design document.*
