import type { Context, Hono } from "hono";
import type { CatalogStore, LaunchDraft, LaunchPatch, SourceDraft, SummaryDraft, VisualDraft } from "./catalog-store.js";
import type { IdempotencyStore } from "./idempotency.js";
import { withIdempotency } from "./idempotency.js";
import {
  MAX_BATCH_ITEMS,
  USAGE_RETENTION_MS,
  isAnimationBeat,
  isExternalSystem,
  isLaunchClass,
  isLaunchStatus,
  isNetPrecision,
  isPayloadDestination,
  isRecoveryMethod,
  isRecoveryOutcome,
  isSourceKind,
  isSummaryCreatedBy,
  isUuid,
} from "./launch-logic.js";
import type { UsageStore } from "./usage.js";

export type WriteRouteDeps = {
  catalog: CatalogStore;
  idempotency: IdempotencyStore;
  usage: UsageStore;
  now: () => Date;
  agentWritesEnabled: boolean;
};

export function mountCatalogWriterRoutes(app: Hono, deps: WriteRouteDeps): void {
  app.use(async (c, next) => {
    if (c.req.method === "POST" && c.req.path === "/v1/internal/launches:batch") {
      return withIdempotency(c, deps.idempotency, deps.now, () => batchLaunches(c, deps));
    }
    await next();
  });

  app.post("/v1/internal/launches", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => upsertLaunch(c, deps)),
  );
  app.post("/v1/internal/launches/merge", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => mergeLaunches(c, deps)),
  );
  app.patch("/v1/internal/launches/:id/visual", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => patchVisual(c, deps)),
  );
  app.put("/v1/internal/launches/:id/summary", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => putSummary(c, deps)),
  );
  app.patch("/v1/internal/launches/:id/summary/:summaryId", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => approveSummary(c, deps)),
  );
  app.put("/v1/internal/launches/:id/sources", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => putSources(c, deps)),
  );
  app.patch("/v1/internal/launches/:id", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => patchLaunch(c, deps)),
  );
  app.post("/v1/internal/maintenance/prune-usage", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => pruneUsage(c, deps)),
  );
}

function catalogStatus(error: string): 400 | 404 | 409 {
  if (error === "not_found") return 404;
  if (error === "conflict" || error === "precondition_failed") return 409;
  return 400;
}

function catalogBody(error: string, message?: string) {
  if (error === "precondition_failed") return { error: "precondition_failed" };
  if (message) return { error, message };
  return { error };
}

async function readJson(c: Context): Promise<unknown | "bad"> {
  try {
    return await c.req.json();
  } catch {
    return "bad";
  }
}

async function upsertLaunch(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad") return c.json({ error: "bad_request" }, 400);
  const parsed = parseLaunchDraft(body);
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const result = await deps.catalog.upsertLaunch(parsed.value, { overwrite: false, now: deps.now() });
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error, "message" in result ? result.message : undefined), catalogStatus(result.error));
  }
  return c.json(result.launch);
}

async function batchLaunches(c: Context, deps: WriteRouteDeps) {
  if (deps.agentWritesEnabled) {
    return c.json({ error: "agent_live" }, 409);
  }
  const body = await readJson(c);
  if (body === "bad" || !body || typeof body !== "object" || Array.isArray(body)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const rec = body as Record<string, unknown>;
  if (!Array.isArray(rec.items) || rec.items.length < 1 || rec.items.length > MAX_BATCH_ITEMS) {
    return c.json({ error: "bad_request" }, 400);
  }
  if (rec.afterPublicId !== undefined && (typeof rec.afterPublicId !== "string" || rec.afterPublicId.length === 0)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const results: Array<{ public_id: string; ok: boolean; id?: string; error?: string }> = [];
  let nextPromoteCursor: string | null = null;
  for (const item of rec.items) {
    const parsed = parseLaunchDraft(item);
    if (!parsed.ok) {
      const publicId =
        item && typeof item === "object" && typeof (item as { public_id?: unknown }).public_id === "string"
          ? (item as { public_id: string }).public_id
          : "";
      results.push({ public_id: publicId, ok: false, error: "bad_request" });
      continue;
    }
    const result = await deps.catalog.upsertLaunch(parsed.value, { overwrite: true, now: deps.now() });
    if (!("ok" in result)) {
      results.push({ public_id: parsed.value.public_id, ok: false, error: result.error });
      continue;
    }
    results.push({ public_id: result.launch.public_id, ok: true, id: result.launch.id });
    nextPromoteCursor = result.launch.public_id;
  }
  return c.json({ results, nextPromoteCursor });
}

async function patchLaunch(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad") return c.json({ error: "bad_request" }, 400);
  const parsed = parseLaunchPatch(body);
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const result = await deps.catalog.patchLaunch(
    c.req.param("id") ?? "",
    parsed.value,
    c.req.header("If-Match"),
    deps.now(),
  );
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error), catalogStatus(result.error));
  }
  return c.json(result.launch);
}

async function patchVisual(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad") return c.json({ error: "bad_request" }, 400);
  const parsed = parseVisualDraft(body);
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const result = await deps.catalog.patchVisual(
    c.req.param("id") ?? "",
    parsed.value,
    c.req.header("If-Match"),
    deps.now(),
  );
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error), catalogStatus(result.error));
  }
  return c.json(result.binding);
}

async function putSummary(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad") return c.json({ error: "bad_request" }, 400);
  const parsed = parseSummaryDraft(body);
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const result = await deps.catalog.putSummary(c.req.param("id") ?? "", parsed.value, deps.now());
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error), catalogStatus(result.error));
  }
  return c.json(result.summary);
}

async function approveSummary(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad" || !body || typeof body !== "object" || Array.isArray(body)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const rec = body as Record<string, unknown>;
  if (rec.is_current !== true || rec.needs_review !== false) {
    return c.json({ error: "bad_request" }, 400);
  }
  const result = await deps.catalog.approveSummary(c.req.param("id") ?? "", c.req.param("summaryId") ?? "");
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error), catalogStatus(result.error));
  }
  return c.json(result.summary);
}

async function putSources(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad" || !body || typeof body !== "object" || Array.isArray(body)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const rec = body as Record<string, unknown>;
  if (!Array.isArray(rec.items)) return c.json({ error: "bad_request" }, 400);
  const items: SourceDraft[] = [];
  for (const item of rec.items) {
    const parsed = parseSourceDraft(item);
    if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
    items.push(parsed.value);
  }
  const result = await deps.catalog.putSources(c.req.param("id") ?? "", items);
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error), catalogStatus(result.error));
  }
  return c.json({ items: result.items });
}

async function mergeLaunches(c: Context, deps: WriteRouteDeps) {
  const body = await readJson(c);
  if (body === "bad" || !body || typeof body !== "object" || Array.isArray(body)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const rec = body as Record<string, unknown>;
  if (typeof rec.survivorId !== "string" || !isUuid(rec.survivorId)) {
    return c.json({ error: "bad_request" }, 400);
  }
  if (typeof rec.loserId !== "string" || !isUuid(rec.loserId)) {
    return c.json({ error: "bad_request" }, 400);
  }
  if (rec.note !== undefined && rec.note !== null && typeof rec.note !== "string") {
    return c.json({ error: "bad_request" }, 400);
  }
  const result = await deps.catalog.mergeLaunches(
    rec.survivorId,
    rec.loserId,
    typeof rec.note === "string" ? rec.note : null,
    deps.now(),
  );
  if (!("ok" in result)) {
    return c.json(catalogBody(result.error, "message" in result ? result.message : undefined), catalogStatus(result.error));
  }
  return c.json(result.detail);
}

async function pruneUsage(c: Context, deps: WriteRouteDeps) {
  const now = deps.now();
  const usageEventsDeleted = await deps.usage.pruneOlderThan(new Date(now.getTime() - USAGE_RETENTION_MS));
  const idempotencyKeysDeleted = await deps.idempotency.pruneExpired(now);
  return c.json({ usageEventsDeleted, idempotencyKeysDeleted });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseLaunchDraft(body: unknown): { ok: true; value: LaunchDraft } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const allowed = new Set([
    "public_id",
    "cospar_series",
    "class",
    "status",
    "featured",
    "net",
    "net_precision",
    "name",
    "vehicle_config_id",
    "vehicle_family_id",
    "vehicle_config_slug",
    "external_ids",
    "stages",
    "payload_groups",
    "booster_recoveries",
    "sources",
    "summary",
    "visual",
  ]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false };
  }
  if (typeof body.public_id !== "string" || body.public_id.length === 0) return { ok: false };
  if (!isLaunchClass(body.class) || !isLaunchStatus(body.status) || !isNetPrecision(body.net_precision)) {
    return { ok: false };
  }
  if (typeof body.net !== "string" || Number.isNaN(Date.parse(body.net))) return { ok: false };
  if (typeof body.name !== "string" || body.name.length === 0) return { ok: false };
  const draft: LaunchDraft = {
    public_id: body.public_id,
    class: body.class,
    status: body.status,
    net: body.net,
    net_precision: body.net_precision,
    name: body.name,
  };
  if (body.cospar_series !== undefined) {
    if (body.cospar_series !== null && typeof body.cospar_series !== "string") return { ok: false };
    draft.cospar_series = body.cospar_series;
  }
  if (body.featured !== undefined) {
    if (typeof body.featured !== "boolean") return { ok: false };
    draft.featured = body.featured;
  }
  if (body.vehicle_config_id !== undefined) {
    if (body.vehicle_config_id !== null && (typeof body.vehicle_config_id !== "string" || !isUuid(body.vehicle_config_id))) {
      return { ok: false };
    }
    draft.vehicle_config_id = body.vehicle_config_id;
  }
  if (body.vehicle_family_id !== undefined) {
    if (body.vehicle_family_id !== null && typeof body.vehicle_family_id !== "string") return { ok: false };
    draft.vehicle_family_id = body.vehicle_family_id;
  }
  if (body.vehicle_config_slug !== undefined) {
    if (body.vehicle_config_slug !== null && typeof body.vehicle_config_slug !== "string") return { ok: false };
    draft.vehicle_config_slug = body.vehicle_config_slug;
  }
  if (body.external_ids !== undefined) {
    if (!Array.isArray(body.external_ids)) return { ok: false };
    const ids = [];
    for (const item of body.external_ids) {
      if (!isRecord(item) || !isExternalSystem(item.system) || typeof item.value !== "string" || item.value.length === 0) {
        return { ok: false };
      }
      ids.push({ system: item.system, value: item.value });
    }
    draft.external_ids = ids;
  }
  if (body.stages !== undefined) {
    if (!Array.isArray(body.stages)) return { ok: false };
    const stages = [];
    for (const item of body.stages) {
      if (!isRecord(item) || typeof item.sort_order !== "number") return { ok: false };
      stages.push({
        stage_template_id: typeof item.stage_template_id === "string" ? item.stage_template_id : null,
        stage_key: typeof item.stage_key === "string" ? item.stage_key : null,
        serial: typeof item.serial === "string" ? item.serial : null,
        outcome: typeof item.outcome === "string" ? item.outcome : null,
        sort_order: item.sort_order,
      });
    }
    draft.stages = stages;
  }
  if (body.payload_groups !== undefined) {
    if (!Array.isArray(body.payload_groups)) return { ok: false };
    const groups = [];
    for (const item of body.payload_groups) {
      if (
        !isRecord(item) ||
        typeof item.name !== "string" ||
        typeof item.count !== "number" ||
        !isPayloadDestination(item.destination) ||
        typeof item.is_primary !== "boolean" ||
        typeof item.sort_order !== "number"
      ) {
        return { ok: false };
      }
      groups.push({
        name: item.name,
        count: item.count,
        kind: typeof item.kind === "string" ? item.kind : null,
        operator: typeof item.operator === "string" ? item.operator : null,
        destination: item.destination,
        is_primary: item.is_primary,
        sort_order: item.sort_order,
      });
    }
    draft.payload_groups = groups;
  }
  if (body.booster_recoveries !== undefined) {
    if (!Array.isArray(body.booster_recoveries)) return { ok: false };
    const recs = [];
    for (const item of body.booster_recoveries) {
      if (
        !isRecord(item) ||
        typeof item.attempted !== "boolean" ||
        !isRecoveryMethod(item.method) ||
        !isRecoveryOutcome(item.outcome)
      ) {
        return { ok: false };
      }
      recs.push({
        stage_key: typeof item.stage_key === "string" ? item.stage_key : null,
        attempted: item.attempted,
        method: item.method,
        location: typeof item.location === "string" ? item.location : null,
        outcome: item.outcome,
      });
    }
    draft.booster_recoveries = recs;
  }
  if (body.sources !== undefined) {
    if (!Array.isArray(body.sources)) return { ok: false };
    const srcs: SourceDraft[] = [];
    for (const item of body.sources) {
      const parsed = parseSourceDraft(item);
      if (!parsed.ok) return { ok: false };
      srcs.push(parsed.value);
    }
    draft.sources = srcs;
  }
  if (body.summary !== undefined) {
    const parsed = parseSummaryDraft(body.summary);
    if (!parsed.ok) return { ok: false };
    draft.summary = parsed.value;
  }
  if (body.visual !== undefined) {
    const parsed = parseVisualDraft(body.visual);
    if (!parsed.ok) return { ok: false };
    draft.visual = parsed.value;
  }
  return { ok: true, value: draft };
}

function parseLaunchPatch(body: unknown): { ok: true; value: LaunchPatch } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  if ("public_id" in body) return { ok: false };
  const merged: Record<string, unknown> = {
    public_id: "_",
    class: isLaunchClass(body.class) ? body.class : "orbital",
    status: isLaunchStatus(body.status) ? body.status : "success",
    net: typeof body.net === "string" ? body.net : "1970-01-01T00:00:00.000Z",
    net_precision: isNetPrecision(body.net_precision) ? body.net_precision : "second",
    name: typeof body.name === "string" && body.name.length > 0 ? body.name : "_",
  };
  for (const [key, value] of Object.entries(body)) {
    merged[key] = value;
  }
  merged.public_id = "_";
  const asDraft = parseLaunchDraft(merged);
  if (!asDraft.ok) return { ok: false };
  const patch: LaunchPatch = {};
  const rest = asDraft.value;
  if ("cospar_series" in body) patch.cospar_series = rest.cospar_series;
  if ("class" in body) patch.class = rest.class;
  if ("status" in body) patch.status = rest.status;
  if ("featured" in body) patch.featured = rest.featured;
  if ("net" in body) patch.net = rest.net;
  if ("net_precision" in body) patch.net_precision = rest.net_precision;
  if ("name" in body) patch.name = rest.name;
  if ("vehicle_config_id" in body) patch.vehicle_config_id = rest.vehicle_config_id;
  if ("vehicle_family_id" in body) patch.vehicle_family_id = rest.vehicle_family_id;
  if ("vehicle_config_slug" in body) patch.vehicle_config_slug = rest.vehicle_config_slug;
  if ("external_ids" in body) patch.external_ids = rest.external_ids;
  if ("stages" in body) patch.stages = rest.stages;
  if ("payload_groups" in body) patch.payload_groups = rest.payload_groups;
  if ("booster_recoveries" in body) patch.booster_recoveries = rest.booster_recoveries;
  if ("sources" in body) patch.sources = rest.sources;
  if ("summary" in body) patch.summary = rest.summary;
  if ("visual" in body) patch.visual = rest.visual;
  return { ok: true, value: patch };
}

function parseSourceDraft(body: unknown): { ok: true; value: SourceDraft } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  if (typeof body.url !== "string" || body.url.length === 0) return { ok: false };
  if (typeof body.title !== "string" || body.title.length === 0) return { ok: false };
  if (!isSourceKind(body.kind) || typeof body.weight !== "number") return { ok: false };
  return {
    ok: true,
    value: {
      url: body.url,
      title: body.title,
      kind: body.kind,
      published_at: typeof body.published_at === "string" ? body.published_at : null,
      retrieved_at: typeof body.retrieved_at === "string" ? body.retrieved_at : null,
      weight: body.weight,
    },
  };
}

function parseSummaryDraft(body: unknown): { ok: true; value: SummaryDraft } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  if (typeof body.body !== "string" || body.body.length === 0) return { ok: false };
  if (!isSummaryCreatedBy(body.created_by)) return { ok: false };
  if (body.needs_review !== undefined && typeof body.needs_review !== "boolean") return { ok: false };
  if (body.is_current !== undefined && typeof body.is_current !== "boolean") return { ok: false };
  return {
    ok: true,
    value: {
      body: body.body,
      body_long: typeof body.body_long === "string" ? body.body_long : null,
      prompt_tag: typeof body.prompt_tag === "string" ? body.prompt_tag : null,
      model: typeof body.model === "string" ? body.model : null,
      prompt_hash: typeof body.prompt_hash === "string" ? body.prompt_hash : null,
      input_hash: typeof body.input_hash === "string" ? body.input_hash : null,
      created_by: body.created_by,
      needs_review: typeof body.needs_review === "boolean" ? body.needs_review : undefined,
      is_current: typeof body.is_current === "boolean" ? body.is_current : undefined,
    },
  };
}

function parseVisualDraft(body: unknown): { ok: true; value: VisualDraft } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  if (typeof body.family_id !== "string" || body.family_id.length === 0) return { ok: false };
  if (typeof body.config_id !== "string" || body.config_id.length === 0) return { ok: false };
  const omitted: VisualDraft["omitted_beats"] = [];
  if (body.omitted_beats !== undefined) {
    if (!Array.isArray(body.omitted_beats)) return { ok: false };
    for (const beat of body.omitted_beats) {
      if (!isAnimationBeat(beat)) return { ok: false };
      omitted.push(beat);
    }
  }
  const extra: NonNullable<VisualDraft["extra_beats"]> = [];
  if (body.extra_beats !== undefined) {
    if (!Array.isArray(body.extra_beats)) return { ok: false };
    for (const beat of body.extra_beats) {
      if (!isRecord(beat) || typeof beat.t !== "number" || !isAnimationBeat(beat.type)) return { ok: false };
      extra.push({
        t: beat.t,
        type: beat.type,
        stage_ids: Array.isArray(beat.stage_ids) ? beat.stage_ids.filter((x): x is string => typeof x === "string") : undefined,
        notes: typeof beat.notes === "string" ? beat.notes : undefined,
      });
    }
  }
  return {
    ok: true,
    value: {
      family_id: body.family_id,
      config_id: body.config_id,
      asset_override: typeof body.asset_override === "string" ? body.asset_override : null,
      omitted_beats: omitted,
      extra_beats: extra,
    },
  };
}
