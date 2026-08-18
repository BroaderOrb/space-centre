# api

TypeScript public `/v1` API (Hono). Serves the committed OpenAPI file. Owns Postgres (Drizzle) and API keys.

## Listeners

Two Hono trees, not two specs:

| Environment | Bind | Tree |
| --- | --- | --- |
| Local (`pnpm --filter @space-centre/api dev`) | `127.0.0.1:8080` only | **Full** — public + `/v1/internal/*` + `/v1/admin/*` |
| Prod public | Machine `:8080` (`[http_service]`) | **Public only.** `/v1/internal/*` and `/v1/admin/*` → **404** (not 401) |
| Prod Flycast | Machine `:8081`. `fly.toml` `[[services]]` port 80 → 8081 | **Full** app. `http://space-centre-api.flycast` (no port). Writes still need a hashed key |

`NODE_ENV=production` or `FLY_APP_NAME` (or `SC_LISTEN=dual`) starts both ports. Local default is one process.

## Run (no Postgres)

```text
pnpm --filter @space-centre/api dev
```

- `GET /` — static placeholder (SPA later)
- `GET /v1/health` — liveness, does not touch Postgres
- `GET /openapi.json` — `packages/contracts/openapi/v1.yaml` converted to JSON
- every other OpenAPI path — `501 { "error": "not_implemented" }` until later Track B PRs

Hono does not emit a spec. Deploy: `fly deploy . -c infra/fly/api/fly.toml` from the repo root.

API keys: `sc_live_` / `sc_test_`, HMAC-SHA256, scopes, `usage_events` for later billing. No Stripe in v1.
