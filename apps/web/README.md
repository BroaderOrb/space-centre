# web

Site shell. Hosts the timeline at full width. Same origin as the API in production (`/` + `/v1`).

`TIMELINE_DATA_SOURCE=fixtures|api`. Vite proxies `/v1`, `/assets`, `/openapi.json` to `127.0.0.1:8080`. No CORS.
