# api

TypeScript public `/v1` API (Hono). Serves the committed OpenAPI file. Owns Postgres (Drizzle) and API keys.

## Listeners

Two Hono trees, not two specs:

| Environment | Bind | Tree |
| --- | --- | --- |
| Local (`pnpm --filter @space-centre/api dev`) | `127.0.0.1:8080` only | **Full** — public + `/v1/internal/*` + `/v1/admin/*` |
| Prod public | Machine `:8080` (`[http_service]` 80/443) | **Public only.** `/v1/internal/*` and `/v1/admin/*` → **404** (not 401) |
| Prod full app | Machine `:8081`, **not** a Fly Proxy service | **Full** app. `http://space-centre-api.internal:8081` (6PN). Laptop: `fly proxy 8081:8081`. Writes still need a hashed key |

Fly Proxy gives every IP (public and Flycast) the same port map. Publishing `:8081` or remapping Flycast `:80` would expose writers on the public hostname. `http://space-centre-api.flycast` hits the public tree.

`NODE_ENV=production` or `FLY_APP_NAME` (or `SC_LISTEN=dual`) starts both ports. Local default is one process.

## Run (no Postgres required for health/openapi)

```text
pnpm --filter @space-centre/api dev
```

- `GET /`, `GET /about` — Vite SPA from `WEB_DIST` (or `apps/web/dist`). Placeholder HTML if no build is present. Production image bakes `TIMELINE_DATA_SOURCE=api`
- `GET /assets/*` — hashed SPA assets from the Vite build; `/assets/visual/*` from `packages/visual-spec/assets`. Site GETs are not rate-limited or metered (a rail load would blow the anonymous 60/min bucket)
- `GET /v1/health` — liveness, does not touch Postgres
- `GET /v1/ready` — `SELECT 1` against Postgres (`DATABASE_URL`). 503 if down
- `GET /openapi.json` — `packages/contracts/openapi/v1.yaml` converted to JSON
- `POST/GET /v1/admin/keys`, `POST /v1/admin/keys/{id}/revoke` — HMAC keys (admin scope)
- public catalog: `GET /v1/timeline/index`, `GET /v1/timeline`, `GET /v1/launches*`, `GET /v1/vehicles*`
- writers (`launches:write`): `POST/PATCH /v1/internal/launches`, visual, sources, summary, prune
- admin: `:batch` (409 `agent_live` when `AGENT_WRITES_ENABLED`), merge, summary approve
- Agent run/invocation routes — `501 { "error": "not_implemented" }` until PR-B07

```text
just postgres
just migrate
```

Migrations are Drizzle SQL in `src/db/migrations`. Python never runs them.

Hono does not emit a spec. Deploy: `fly deploy . -c infra/fly/api/fly.toml` from the repo root.

## API keys

`Authorization: Bearer sc_live_<22>` or `sc_test_<22>` (url-safe, ≥128 bits). One `api_keys` table, `kind=live|test`. Persist HMAC-SHA256(`API_KEY_HASH_PEPPER`, raw) and the first **12 characters of the full raw key** (`sc_live_ab12`). The raw secret is returned **once** from `POST /v1/admin/keys`. List/revoke never include `key_hash` or raw.

Scopes are per-route (not an “or”): `launches:read`, `launches:write`, `admin`. A write key hitting `/v1/admin/*` is 403. No Stripe types or payment columns in v1. `usage_events` hashes `Fly-Client-IP` only (never raw XFF). Writers may send `Idempotency-Key` (24h replay).

## Rate limits (single Machine)

Every response, including 401/429, sends `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset` (unix seconds).

| Caller | Limit |
| --- | --- |
| Unauthenticated | 60 req/min / IP |
| `launches:read` | 600 req/min |
| `launches:write` | 120 req/min |
| `admin` | 600 req/min |

The limiter is **process memory**. v1 is exactly one Fly Machine (`infra/fly/api/fly.toml` `min_machines_running = 1`). Do not raise `min`/`max` above 1 without moving the limiter to Redis (or equivalent) **in the same PR**.
