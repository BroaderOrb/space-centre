# infra

Fly.io + Docker.

- `fly/api` — `space-centre-api` (HTTP + Vite SPA at `/`, `TIMELINE_DATA_SOURCE=api`). Public `[http_service]` → `:8080` public-only. Full app listens on `:8081` for 6PN / `fly proxy` only (not a Fly Proxy service — public and Flycast IPs share one port map).
- `fly/agent` — `space-centre-agent` scheduled Machine
- `docker/` — API and Agent images

Deploy the API from the repo root:

```text
fly deploy . -c infra/fly/api/fly.toml
```
