# infra

Fly.io + Docker.

- `fly/api` — `space-centre-api` (HTTP + static SPA)
- `fly/agent` — `space-centre-agent` scheduled Machine (`daily` interval bucket, not 06:00)
- `docker/` — API and Agent images

## Agent (files only)

`infra/fly/agent/fly.toml` and `infra/docker/agent.Dockerfile` land the image and Machine config. Do not `fly deploy` from this PR.

`AGENT_WRITES_ENABLED` starts `false`. `SC_API_BASE=http://space-centre-api.internal:8081`.

6PN `.internal` (and Flycast) are IPv6-only. The client must use `http://` — there is no TLS terminator. Do not set `https://` or invent `https://api.space-centre.internal`. Do not give the Agent `DATABASE_URL`.

Secrets (`fly secrets set` on `space-centre-agent`; names only, never values):

- `XAI_API_KEY`
- `LL2_API_KEY`
- `SC_SERVICE_TOKEN`
