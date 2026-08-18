import { Hono } from "hono";
import type { Context } from "hono";
import { pingPostgres } from "./db/client.js";

/**
 * Two Hono trees (architecture Decision 10):
 * - publicApp: public paths only. /v1/internal and /v1/admin are not bound
 *   (404, not 401) so a stolen public hostname cannot reach writers.
 * - fullApp: public + internal + admin. Local :8080 and prod :8081 (6PN).
 *
 * Handlers here are 501 stubs except health, ready, openapi, and GET /.
 * Hono does not emit a spec.
 */

export type ReadyCheck = () => Promise<boolean>;

export type AppOptions = {
  readyCheck?: ReadyCheck;
};

const PLACEHOLDER_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Space Centre</title>
  </head>
  <body>
    <p>Space Centre</p>
    <p><a href="/v1/health">/v1/health</a> · <a href="/openapi.json">/openapi.json</a></p>
  </body>
</html>
`;

function stub(c: Context) {
  return c.json({ error: "not_implemented" }, 501);
}

function notFound(c: Context) {
  return c.json({ error: "not_found" }, 404);
}

/** Public catalog, health, spec, and site placeholder. */
export function mountPublicRoutes(
  app: Hono,
  openapi: unknown,
  options: AppOptions = {},
): void {
  const readyCheck = options.readyCheck ?? pingPostgres;

  app.get("/", (c) => c.html(PLACEHOLDER_HTML));
  app.get("/openapi.json", (c) => c.json(openapi));
  app.get("/v1/health", (c) => c.json({ status: "ok" }));

  app.get("/v1/ready", async (c) => {
    const ok = await readyCheck();
    if (!ok) {
      return c.json({ status: "not_ready" }, 503);
    }
    return c.json({ status: "ok" });
  });
  app.get("/docs", stub);
  app.get("/docs/*", stub);
  app.get("/assets/visual/*", stub);

  app.get("/v1/timeline/index", stub);
  app.get("/v1/timeline", stub);
  app.get("/v1/launches", stub);
  app.get("/v1/launches/:id/sources", stub);
  app.get("/v1/launches/:id/summary", stub);
  app.get("/v1/launches/:id/visual", stub);
  app.get("/v1/launches/:id", stub);
  app.get("/v1/vehicles", stub);
  app.get("/v1/vehicles/:familyId", stub);
}

/** Writer + admin routes from the committed OpenAPI. */
export function mountWriterRoutes(app: Hono): void {
  // Hono treats `:` as a param marker, so the OpenAPI path cannot be registered
  // as a pattern. Match the literal `/v1/internal/launches:batch` instead.
  app.use(async (c, next) => {
    if (c.req.method === "POST" && c.req.path === "/v1/internal/launches:batch") {
      return stub(c);
    }
    await next();
  });

  app.post("/v1/internal/launches", stub);
  app.post("/v1/internal/launches/merge", stub);
  app.patch("/v1/internal/launches/:id/visual", stub);
  app.put("/v1/internal/launches/:id/summary", stub);
  app.patch("/v1/internal/launches/:id/summary/:summaryId", stub);
  app.put("/v1/internal/launches/:id/sources", stub);
  app.patch("/v1/internal/launches/:id", stub);

  app.post("/v1/internal/agent/runs", stub);
  app.get("/v1/internal/agent/runs", stub);
  app.patch("/v1/internal/agent/runs/:id", stub);
  app.post("/v1/internal/agent/invocations", stub);
  app.post("/v1/internal/maintenance/prune-usage", stub);

  app.post("/v1/admin/keys", stub);
  app.get("/v1/admin/keys", stub);
  app.post("/v1/admin/keys/:id/revoke", stub);
  app.get("/v1/admin/agent/runs", stub);
}

export function createPublicApp(openapi: unknown, options: AppOptions = {}): Hono {
  const app = new Hono();
  mountPublicRoutes(app, openapi, options);
  // Not bound: 404 rather than 401 so existence of writers is not leaked as auth.
  app.all("/v1/internal/*", notFound);
  app.all("/v1/admin/*", notFound);
  app.notFound(notFound);
  return app;
}

export function createFullApp(openapi: unknown, options: AppOptions = {}): Hono {
  const app = new Hono();
  mountPublicRoutes(app, openapi, options);
  mountWriterRoutes(app);
  app.notFound(notFound);
  return app;
}
