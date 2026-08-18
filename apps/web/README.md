# web

Site shell. Hosts the timeline at full width. Same origin as the API in production (`/` + `/v1`).

`TIMELINE_DATA_SOURCE=fixtures|api`. Local `vite` / `just web` defaults to `fixtures` (synthetic 50, no API required). Production `vite build` and the API image default to `api`. Explicit env always wins.

`api` fetches `GET /v1/timeline/index` once and hydrates the viewport with windowed `GET /v1/timeline` cards (follows `nextCursor` / `redirectTo`). Never the fat catalog. Scheduled / TBD / go / hold rows are greyed (no takeoff); those future flights arrive from LL2 via the Agent (initial slate from F02 promote). Vite proxies `/v1`, `/assets`, `/openapi.json`, `/docs` to `127.0.0.1:8080`. No CORS.

```text
pnpm --filter @space-centre/web dev
just web
TIMELINE_DATA_SOURCE=api pnpm --filter @space-centre/web dev
TIMELINE_DATA_SOURCE=fixtures pnpm --filter @space-centre/web build
```

The production image bakes `api` and serves `dist/` from the API at `/`.
