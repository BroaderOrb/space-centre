# api

TypeScript public `/v1` API (Hono). Serves the committed OpenAPI file. Owns Postgres (Drizzle) and API keys.

Local: `127.0.0.1:8080` with all routes. Prod public `:8080` is public-only. Flycast `:8081` mounts the full app.

API keys: `sc_live_` / `sc_test_`, HMAC-SHA256, scopes, `usage_events` for later billing. No Stripe in v1.
