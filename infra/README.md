# infra

Fly.io + Docker.

<<<<<<< HEAD
- `fly/api` — `space-centre-api` (HTTP + static SPA)
- `fly/agent` — `space-centre-agent` scheduled Machine (`daily` interval bucket, not 06:00)
- `docker/` — API and Agent images

## Agent (files only)

`infra/fly/agent/fly.toml` and `infra/docker/agent.Dockerfile` land the image and Machine config. Do not deploy from this PR.

Apply later from the repository root (`daily` schedule + `[env]` + repo-root Dockerfile path):

```text
fly deploy --config infra/fly/agent/fly.toml --dockerfile infra/docker/agent.Dockerfile --ha=false
fly machine update --schedule=daily
```

Do not use bare `fly machine run` — it ignores `[env]` unless every value is passed with `--env`.

`AGENT_WRITES_ENABLED=false` makes `python -m agent` dry-run (no POST). The API keeps its own copy for `:batch` `409 agent_live`. `SC_API_BASE=http://space-centre-api.internal:8081`.

6PN `.internal` (and Flycast) are IPv6-only. The client must use `http://` — there is no TLS terminator. Do not set `https://` or invent `https://api.space-centre.internal`. Do not give the Agent `DATABASE_URL`.

Secrets (`fly secrets set` on `space-centre-agent`; names only, never values):

- `XAI_API_KEY`
- `LL2_API_KEY`
- `SC_SERVICE_TOKEN`
=======
- `fly/api` — `space-centre-api` (HTTP + static SPA). Public `[http_service]` → `:8080` public-only. Full app listens on `:8081` for 6PN / `fly proxy` only (not a Fly Proxy service — public and Flycast IPs share one port map).
- `fly/agent` — `space-centre-agent` scheduled Machine
- `docker/` — API and Agent images

Deploy the API from the repo root:

```text
fly deploy . -c infra/fly/api/fly.toml
```
>>>>>>> c8cedcafb4bdbd1a7f1339faae70b62a9a8ebf88
