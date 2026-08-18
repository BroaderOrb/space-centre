# infra

Fly.io + Docker.

- `fly/api` — `space-centre-api` (HTTP + static SPA). Two listeners: public `:8080` public-only, Flycast port 80 → `:8081` full app.
- `fly/agent` — `space-centre-agent` scheduled Machine
- `docker/` — API and Agent images

Deploy the API from the repo root:

```text
fly deploy . -c infra/fly/api/fly.toml
```
