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

- `GET /` — static placeholder (SPA later)
- `GET /v1/health` — liveness, does not touch Postgres
- `GET /v1/ready` — `SELECT 1` against Postgres (`DATABASE_URL`). 503 if down
- `GET /openapi.json` — `packages/contracts/openapi/v1.yaml` converted to JSON
- every other OpenAPI path — `501 { "error": "not_implemented" }` until later Track B PRs

```text
just postgres
just migrate
just seed
just admin-key
```

Migrations and seed are Drizzle in this app. `just seed` reads `packages/fixtures/synthetic` (and `historical` if present). `just admin-key` (`--kind=live`, `--name=ops`) prints the raw `sc_live_` / `sc_test_` secret once on stdout and stores `HMAC-SHA256(API_KEY_HASH_PEPPER, raw)`. Python never opens Postgres.

From the API package after `pnpm --filter @space-centre/api build`: `node dist/admin-key.js`. On Fly the image WORKDIR is `/app`, so bootstrap is `node apps/api/dist/admin-key.js`.

Hono does not emit a spec. Deploy: `fly deploy . -c infra/fly/api/fly.toml` from the repo root.

API keys: `sc_live_` / `sc_test_`, HMAC-SHA256, scopes, `usage_events` for later billing. No Stripe in v1.
