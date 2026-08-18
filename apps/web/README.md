# web

Site shell. Hosts the timeline at full width. Same origin as the API in production (`/` + `/v1`).

`TIMELINE_DATA_SOURCE=fixtures|api`. Default `fixtures` (synthetic 50, no API required). `api` fetches `GET /v1/timeline/index` once and hydrates the viewport with windowed `GET /v1/timeline` cards (follows `nextCursor` / `redirectTo`). Never the fat catalog. Vite proxies `/v1`, `/assets`, `/openapi.json`, `/docs` to `127.0.0.1:8080`. No CORS.

```text
pnpm --filter @space-centre/web dev
just web
TIMELINE_DATA_SOURCE=api pnpm --filter @space-centre/web dev
```
