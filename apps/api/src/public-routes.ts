import type { Context, Hono } from "hono";
import type { CatalogStore } from "./catalog-store.js";
import {
  decodeCursor,
  etagFrom,
  isoDateUtc,
  isExternalSystem,
  isLaunchStatus,
  parseBooleanQuery,
  parseClassFilter,
  parseIsoDate,
  parseLimit,
  parseTimestamptz,
} from "./launch-logic.js";
import { familySpec, type FamilySpec } from "./visual-spec.js";

export type PublicRouteDeps = {
  catalog: CatalogStore;
  families: Map<string, FamilySpec>;
  now: () => Date;
};

export function mountCatalogPublicRoutes(app: Hono, deps: PublicRouteDeps): void {
  app.get("/v1/timeline/index", (c) => getTimelineIndex(c, deps));
  app.get("/v1/timeline", (c) => getTimeline(c, deps));
  app.get("/v1/launches", (c) => listLaunches(c, deps));
  app.get("/v1/launches/:id/sources", (c) => getSources(c, deps));
  app.get("/v1/launches/:id/summary", (c) => getSummary(c, deps));
  app.get("/v1/launches/:id/visual", (c) => getVisual(c, deps));
  app.get("/v1/launches/:id", (c) => getLaunch(c, deps));
  app.get("/v1/vehicles", (c) => listVehicles(c, deps));
  app.get("/v1/vehicles/:familyId", (c) => getVehicle(c, deps));
}

async function getTimelineIndex(c: Context, deps: PublicRouteDeps) {
  const parsed = parseClassFilter({
    class: c.req.query("class"),
    includeFeatured: c.req.query("includeFeatured"),
  });
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const { items, maxUpdatedAt } = await deps.catalog.listIndex(parsed.filter, deps.now());
  c.header("Cache-Control", "public, max-age=60");
  c.header("ETag", etagFrom(maxUpdatedAt));
  return c.json({
    generatedAt: deps.now().toISOString(),
    filter: parsed.filter,
    count: items.length,
    items,
  });
}

async function getTimeline(c: Context, deps: PublicRouteDeps) {
  const parsed = parseClassFilter({
    class: c.req.query("class"),
    includeFeatured: c.req.query("includeFeatured"),
  });
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const from = parseIsoDate(c.req.query("from"));
  const to = parseIsoDate(c.req.query("to"));
  const limit = parseLimit(c.req.query("limit"));
  if (from === "bad" || to === "bad" || limit === "bad") {
    return c.json({ error: "bad_request" }, 400);
  }
  const cursorRaw = c.req.query("cursor");
  const cursor = cursorRaw ? decodeCursor(cursorRaw) : undefined;
  if (cursorRaw && !cursor) return c.json({ error: "bad_request" }, 400);

  const page = await deps.catalog.listCards({
    filter: parsed.filter,
    from,
    to,
    cursor: cursor ?? undefined,
    limit,
    now: deps.now(),
  });
  const body: Record<string, unknown> = {
    items: page.items,
    from: c.req.query("from") ?? (page.items[0] ? isoDateUtc(new Date(page.items[0].net)) : "1957-10-04"),
    // Echo the last matching axis date when `to` is omitted so follow-until-to
    // covers greyed future rows instead of stopping at today.
    to: c.req.query("to") ?? (page.lastAxisNet ? isoDateUtc(page.lastAxisNet) : "1957-10-04"),
  };
  if (page.nextCursor) body.nextCursor = page.nextCursor;
  return c.json(body);
}

async function listLaunches(c: Context, deps: PublicRouteDeps) {
  const extSys = c.req.query("externalSystem");
  const extVal = c.req.query("externalValue");
  if ((extSys && !extVal) || (!extSys && extVal)) {
    return c.json({ error: "bad_request" }, 400);
  }
  if (extSys && extVal) {
    if (!isExternalSystem(extSys) || extVal.length === 0) {
      return c.json({ error: "bad_request" }, 400);
    }
    const hit = await deps.catalog.findByExternal(extSys, extVal, deps.now());
    if (!hit) return c.json({ error: "not_found" }, 404);
    return c.json(hit);
  }

  const from = parseIsoDate(c.req.query("from"));
  const to = parseIsoDate(c.req.query("to"));
  const updatedSince = parseTimestamptz(c.req.query("updatedSince"));
  const limit = parseLimit(c.req.query("limit"));
  const featured = parseBooleanQuery(c.req.query("featured"), false);
  if (from === "bad" || to === "bad" || updatedSince === "bad" || limit === "bad") {
    return c.json({ error: "bad_request" }, 400);
  }
  if (c.req.query("featured") !== undefined && featured === "bad") {
    return c.json({ error: "bad_request" }, 400);
  }
  const statusRaw = c.req.query("status");
  if (statusRaw !== undefined && !isLaunchStatus(statusRaw)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const cursorRaw = c.req.query("cursor");
  const cursor = cursorRaw ? decodeCursor(cursorRaw) : undefined;
  if (cursorRaw && !cursor) return c.json({ error: "bad_request" }, 400);
  const q = c.req.query("q");
  const vehicleFamily = c.req.query("vehicle_family");

  const page = await deps.catalog.listLaunches({
    from,
    to,
    updatedSince,
    status: statusRaw && isLaunchStatus(statusRaw) ? statusRaw : undefined,
    q: q && q.length > 0 ? q : undefined,
    vehicleFamily: vehicleFamily && vehicleFamily.length > 0 ? vehicleFamily : undefined,
    featured: c.req.query("featured") === undefined ? undefined : featured === true,
    cursor: cursor ?? undefined,
    limit,
    now: deps.now(),
  });
  const body: Record<string, unknown> = { items: page.items };
  if (page.nextCursor) body.nextCursor = page.nextCursor;
  return c.json(body);
}

async function getLaunch(c: Context, deps: PublicRouteDeps) {
  const id = c.req.param("id") ?? "";
  const detail = await deps.catalog.getLaunchDetail(id, deps.now());
  if (!detail) return c.json({ error: "not_found" }, 404);
  return c.json(detail);
}

async function getSources(c: Context, deps: PublicRouteDeps) {
  const id = c.req.param("id") ?? "";
  const items = await deps.catalog.getSources(id);
  if (!items) return c.json({ error: "not_found" }, 404);
  return c.json({ items });
}

async function getSummary(c: Context, deps: PublicRouteDeps) {
  const id = c.req.param("id") ?? "";
  const result = await deps.catalog.getSummary(id);
  if (!result) return c.json({ error: "not_found" }, 404);
  return c.json({
    summary: result.summary,
    pendingReview: result.pendingReview,
  });
}

async function getVisual(c: Context, deps: PublicRouteDeps) {
  const id = c.req.param("id") ?? "";
  const join = await deps.catalog.getVisual(id);
  if (!join) return c.json({ error: "not_found" }, 404);
  const body: Record<string, unknown> = {
    familyId: join.familyId,
    binding: join.binding,
    recoveries: join.recoveries,
    family: familySpec(deps.families, join.familyId),
  };
  if (join.configId) body.configId = join.configId;
  return c.json(body);
}

async function listVehicles(c: Context, deps: PublicRouteDeps) {
  const items = await deps.catalog.listVehicles();
  return c.json({ items });
}

async function getVehicle(c: Context, deps: PublicRouteDeps) {
  const familyId = c.req.param("familyId") ?? "";
  const detail = await deps.catalog.getVehicleFamily(familyId);
  if (!detail) return c.json({ error: "not_found" }, 404);
  return c.json(detail);
}
