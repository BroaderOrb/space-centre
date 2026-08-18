import type { Context, Hono } from "hono";

/** Pinned so a latest-bundle change cannot blank `/docs`. */
export const SCALAR_EMBED_VERSION = "1.65.1";

/**
 * Scalar reads the bundled spec. `/openapi.json` keeps filesystem $refs
 * for the "committed file" contract; the browser cannot follow those.
 */
export function docsHtml(): string {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Space Centre API</title>
  </head>
  <body>
    <div id="app"></div>
    <script src="https://cdn.jsdelivr.net/npm/@scalar/api-reference@${SCALAR_EMBED_VERSION}"></script>
    <script>
      Scalar.createApiReference("#app", { url: "/openapi.bundle.json" });
    </script>
  </body>
</html>
`;
}

export function mountDocs(app: Hono): void {
  const page = (c: Context) => c.html(docsHtml());
  app.get("/docs", page);
  app.get("/docs/*", page);
}
