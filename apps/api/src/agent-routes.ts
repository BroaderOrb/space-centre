import type { Context, Hono } from "hono";
import type { AgentRunPatch, AgentStore, PromptInvocationDraft } from "./agent-store.js";
import type { CatalogStore } from "./catalog-store.js";
import type { AgentRunCounts } from "./db/schema.js";
import type { IdempotencyStore } from "./idempotency.js";
import { withIdempotency } from "./idempotency.js";
import {
  DEFAULT_AGENT_RUN_LIMIT,
  MAX_AGENT_RUN_LIMIT,
  isAgentRunStatus,
  isUuid,
  parseLimit,
  parseTimestamptz,
} from "./launch-logic.js";

export type AgentRouteDeps = {
  agent: AgentStore;
  catalog: CatalogStore;
  idempotency: IdempotencyStore;
  now: () => Date;
};

export function mountAgentRoutes(app: Hono, deps: AgentRouteDeps): void {
  app.post("/v1/internal/agent/runs", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => startRun(c, deps)),
  );
  app.get("/v1/internal/agent/runs", (c) => listRuns(c, deps));
  app.patch("/v1/internal/agent/runs/:id", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => patchRun(c, deps)),
  );
  app.post("/v1/internal/agent/invocations", (c) =>
    withIdempotency(c, deps.idempotency, deps.now, () => createInvocation(c, deps)),
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

async function readJson(c: Context): Promise<unknown | "bad"> {
  try {
    return await c.req.json();
  } catch {
    return "bad";
  }
}

async function startRun(c: Context, deps: AgentRouteDeps) {
  const raw = await c.req.text();
  if (raw.trim().length > 0) {
    let body: unknown;
    try {
      body = JSON.parse(raw) as unknown;
    } catch {
      return c.json({ error: "bad_request" }, 400);
    }
    if (!isRecord(body) || Object.keys(body).length > 0) {
      return c.json({ error: "bad_request" }, 400);
    }
  }
  const started = await deps.agent.startRun(deps.now());
  return c.json({ id: started.id, previousCursor: started.previousCursor });
}

async function listRuns(c: Context, deps: AgentRouteDeps) {
  const statusRaw = c.req.query("status");
  if (statusRaw !== undefined && !isAgentRunStatus(statusRaw)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const limit = parseLimit(c.req.query("limit"), DEFAULT_AGENT_RUN_LIMIT, MAX_AGENT_RUN_LIMIT);
  if (limit === "bad") return c.json({ error: "bad_request" }, 400);
  const items = await deps.agent.listRuns({
    status: statusRaw,
    limit,
  });
  return c.json({ items });
}

function parseCounts(value: unknown): AgentRunCounts | "bad" {
  if (!isRecord(value)) return "bad";
  const allowed = new Set(["launches_touched", "invocations", "errors"]);
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) return "bad";
  }
  const counts: AgentRunCounts = {};
  if (value.launches_touched !== undefined) {
    if (!isNonNegInt(value.launches_touched)) return "bad";
    counts.launches_touched = value.launches_touched;
  }
  if (value.invocations !== undefined) {
    if (!isNonNegInt(value.invocations)) return "bad";
    counts.invocations = value.invocations;
  }
  if (value.errors !== undefined) {
    if (!isNonNegInt(value.errors)) return "bad";
    counts.errors = value.errors;
  }
  return counts;
}

function parseRunPatch(body: unknown): { ok: true; value: AgentRunPatch } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const allowed = new Set(["status", "cursor", "counts", "finished_at", "error"]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false };
  }
  const patch: AgentRunPatch = {};
  if (body.status !== undefined) {
    if (!isAgentRunStatus(body.status)) return { ok: false };
    patch.status = body.status;
  }
  if (body.cursor !== undefined) {
    if (body.cursor !== null && typeof body.cursor !== "string") return { ok: false };
    patch.cursor = body.cursor;
  }
  if (body.counts !== undefined) {
    const counts = parseCounts(body.counts);
    if (counts === "bad") return { ok: false };
    patch.counts = counts;
  }
  if (body.finished_at !== undefined) {
    if (body.finished_at === null) {
      patch.finished_at = null;
    } else if (typeof body.finished_at === "string") {
      const parsed = parseTimestamptz(body.finished_at);
      if (parsed === "bad" || parsed === undefined) return { ok: false };
      patch.finished_at = parsed;
    } else {
      return { ok: false };
    }
  }
  if (body.error !== undefined) {
    if (body.error !== null && typeof body.error !== "string") return { ok: false };
    patch.error = body.error;
  }
  return { ok: true, value: patch };
}

async function patchRun(c: Context, deps: AgentRouteDeps) {
  const id = c.req.param("id") ?? "";
  if (!isUuid(id)) return c.json({ error: "not_found" }, 404);
  const body = await readJson(c);
  if (body === "bad") return c.json({ error: "bad_request" }, 400);
  const parsed = parseRunPatch(body);
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  const updated = await deps.agent.patchRun(id, parsed.value, deps.now());
  if (!updated) return c.json({ error: "not_found" }, 404);
  return c.json(updated);
}

function parseInvocation(body: unknown): { ok: true; value: PromptInvocationDraft } | { ok: false } {
  if (!isRecord(body)) return { ok: false };
  const allowed = new Set([
    "run_id",
    "launch_id",
    "tag",
    "prompt_hash",
    "model",
    "tokens_in",
    "tokens_out",
    "ok",
    "error",
  ]);
  for (const key of Object.keys(body)) {
    if (!allowed.has(key)) return { ok: false };
  }
  if (typeof body.run_id !== "string" || !isUuid(body.run_id)) return { ok: false };
  if (typeof body.tag !== "string" || body.tag.length === 0) return { ok: false };
  if (typeof body.prompt_hash !== "string" || body.prompt_hash.length === 0) return { ok: false };
  if (typeof body.model !== "string" || body.model.length === 0) return { ok: false };
  if (!isNonNegInt(body.tokens_in) || !isNonNegInt(body.tokens_out)) return { ok: false };
  if (typeof body.ok !== "boolean") return { ok: false };
  const draft: PromptInvocationDraft = {
    run_id: body.run_id,
    tag: body.tag,
    prompt_hash: body.prompt_hash,
    model: body.model,
    tokens_in: body.tokens_in,
    tokens_out: body.tokens_out,
    ok: body.ok,
  };
  if (body.launch_id !== undefined) {
    if (body.launch_id !== null && (typeof body.launch_id !== "string" || !isUuid(body.launch_id))) {
      return { ok: false };
    }
    draft.launch_id = body.launch_id;
  }
  if (body.error !== undefined) {
    if (body.error !== null && typeof body.error !== "string") return { ok: false };
    draft.error = body.error;
  }
  return { ok: true, value: draft };
}

async function createInvocation(c: Context, deps: AgentRouteDeps) {
  const body = await readJson(c);
  if (body === "bad") return c.json({ error: "bad_request" }, 400);
  const parsed = parseInvocation(body);
  if (!parsed.ok) return c.json({ error: "bad_request" }, 400);
  if (parsed.value.launch_id) {
    const launch = await deps.catalog.getLaunchDetail(parsed.value.launch_id, deps.now());
    if (!launch) return c.json({ error: "not_found" }, 404);
  }
  const result = await deps.agent.createInvocation(parsed.value, deps.now());
  if (!("ok" in result)) return c.json({ error: "not_found" }, 404);
  return c.json(result.invocation);
}
