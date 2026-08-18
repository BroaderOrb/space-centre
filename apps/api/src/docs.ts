import type { Context, Hono } from "hono";

/**
 * Scalar reads GET /openapi.json (committed YAML, not a Hono emit).
 * CDN script so the API image does not vendor a docs SPA.
 */
const DOCS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Space Centre API</title>
  </head>
  <body>
    <script id="api-reference" data-url="/openapi.json"></script>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference"></script>
  </body>
</html>
`;

export function mountDocs(app: Hono): void {
  const page = (c: Context) => c.html(DOCS_HTML);
  app.get("/docs", page);
  app.get("/docs/*", page);
}
