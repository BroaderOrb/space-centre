import { Hono } from "hono";
import type { Context } from "hono";
import { createGate, type AuthRuntime } from "./auth.js";
import { defaultCatalogStore } from "./catalog-db.js";
import type { CatalogStore } from "./catalog-store.js";
import { getDatabaseUrl, pingPostgres } from "./db/client.js";
import {
  createDrizzleIdempotencyStore,
  createMemoryIdempotencyStore,
  type IdempotencyStore,
} from "./idempotency.js";
import { createDrizzleKeyStore, type KeyStore } from "./key-store.js";
import { mountKeyRoutes } from "./keys-routes.js";
import { parseEnvFlag } from "./launch-logic.js";
import { createRateLimiter, type RateLimiter } from "./rate-limit.js";
import { mountCatalogPublicRoutes } from "./public-routes.js";
import {
  createDrizzleUsageStore,
  createMemoryUsageStore,
  createUsageRecorder,
  type UsageStore,
} from "./usage.js";
import {
  serveAbout,
  serveHome,
  serveVisualAsset,
  serveWebAsset,
  resolveWebRoot,
} from "./spa.js";
import { loadVisualFamilies, resolveVisualSpecAssetsDir, type FamilySpec } from "./visual-spec.js";
import { mountCatalogWriterRoutes } from "./write-routes.js";

/**
 * Two Hono trees (architecture Decision 10):
 * - publicApp: public paths only. /v1/internal and /v1/admin are not bound
 *   (404, not 401) so a stolen public hostname cannot reach writers.
 * - fullApp: public + internal + admin. Local :8080 and prod :8081 (6PN).
 *
 * Catalog reads/writes are real. Agent run/invocation routes stay 501 (PR-B07).
 * `/` is the Vite SPA when WEB_DIST (or apps/web/dist) exists.
 * Hono does not emit a spec.
 */

export type ReadyCheck = () => Promise<boolean>;

export type AppOptions = {
  readyCheck?: ReadyCheck;
  pepper?: string;
  keyStore?: KeyStore;
  limiter?: RateLimiter;
  now?: () => Date;
  catalogStore?: CatalogStore;
  usageStore?: UsageStore;
  idempotencyStore?: IdempotencyStore;
  visualFamilies?: Map<string, FamilySpec>;
  agentWritesEnabled?: boolean;
  /** Vite `apps/web/dist`. `null` forces the placeholder (no leftover local dist). */
  webRoot?: string | null;
  visualAssetsRoot?: string | null;
};

function stub(c: Context) {
  return c.json({ error: "not_implemented" }, 501);
}

function notFound(c: Context) {
  return c.json({ error: "not_found" }, 404);
}

export function resolveRuntime(options: AppOptions = {}): AuthRuntime {
  return {
    pepper: options.pepper ?? process.env.API_KEY_HASH_PEPPER ?? "",
    keyStore: options.keyStore ?? createDrizzleKeyStore(),
    limiter: options.limiter ?? createRateLimiter(),
    now: options.now ?? (() => new Date()),
  };
}

function defaultUsageStore(): UsageStore {
  return getDatabaseUrl() ? createDrizzleUsageStore() : createMemoryUsageStore();
}

function defaultIdempotencyStore(): IdempotencyStore {
  return getDatabaseUrl() ? createDrizzleIdempotencyStore() : createMemoryIdempotencyStore();
}

/** Public catalog, health, spec, and the Vite SPA at `/`. */
export function mountPublicRoutes(
  app: Hono,
  openapi: unknown,
  options: AppOptions = {},
  catalog?: CatalogStore,
  families?: Map<string, FamilySpec>,
  now?: () => Date,
): void {
  const readyCheck = options.readyCheck ?? pingPostgres;
  const resolvedNow = now ?? options.now ?? (() => new Date());
  const resolvedCatalog = catalog ?? options.catalogStore ?? defaultCatalogStore();
  const resolvedFamilies = families ?? options.visualFamilies ?? loadVisualFamilies();
  const webRoot = options.webRoot === undefined ? resolveWebRoot() : options.webRoot;
  const visualAssetsRoot =
    options.visualAssetsRoot === undefined
      ? resolveVisualSpecAssetsDir()
      : options.visualAssetsRoot;

  app.get("/", (c) => serveHome(c, webRoot));
  app.get("/about", (c) => serveAbout(c, webRoot));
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
  app.get("/assets/visual/*", (c) => serveVisualAsset(c, visualAssetsRoot));
  app.get("/assets/*", (c) => serveWebAsset(c, webRoot));

  mountCatalogPublicRoutes(app, {
    catalog: resolvedCatalog,
    families: resolvedFamilies,
    now: resolvedNow,
  });
}

/** Writer + remaining admin stubs from the committed OpenAPI. */
export function mountWriterRoutes(
  app: Hono,
  deps?: {
    catalog: CatalogStore;
    idempotency: IdempotencyStore;
    usage: UsageStore;
    now: () => Date;
    agentWritesEnabled: boolean;
  },
): void {
  if (deps) {
    mountCatalogWriterRoutes(app, deps);
  }

  app.post("/v1/internal/agent/runs", stub);
  app.get("/v1/internal/agent/runs", stub);
  app.patch("/v1/internal/agent/runs/:id", stub);
  app.post("/v1/internal/agent/invocations", stub);

  app.get("/v1/admin/agent/runs", stub);
}

function assemble(
  openapi: unknown,
  options: AppOptions,
  tree: "public" | "full",
): Hono {
  const runtime = resolveRuntime(options);
  const catalog = options.catalogStore ?? defaultCatalogStore();
  const usage = options.usageStore ?? defaultUsageStore();
  const idempotency = options.idempotencyStore ?? defaultIdempotencyStore();
  const families = options.visualFamilies ?? loadVisualFamilies();
  const agentWritesEnabled =
    options.agentWritesEnabled ?? parseEnvFlag(process.env.AGENT_WRITES_ENABLED);

  const app = new Hono();
  app.use(createUsageRecorder(runtime, usage));
  app.use(createGate(runtime, { enforceScopes: tree === "full" }));
  mountPublicRoutes(app, openapi, options, catalog, families, runtime.now);
  if (tree === "full") {
    mountKeyRoutes(app, runtime);
    mountWriterRoutes(app, {
      catalog,
      idempotency,
      usage,
      now: runtime.now,
      agentWritesEnabled,
    });
  } else {
    app.all("/v1/internal/*", notFound);
    app.all("/v1/admin/*", notFound);
  }
  app.notFound(notFound);
  return app;
}

export function createPublicApp(openapi: unknown, options: AppOptions = {}): Hono {
  return assemble(openapi, options, "public");
}

export function createFullApp(openapi: unknown, options: AppOptions = {}): Hono {
  return assemble(openapi, options, "full");
}
