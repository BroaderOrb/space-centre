import type { Context, Hono } from "hono";
import type { AgentRunRow, AgentRunStore } from "./agent-runs.js";
import {
  DEFAULT_AGENT_RUN_LIMIT,
  MAX_AGENT_RUN_LIMIT,
  isAgentRunStatus,
  parseLimit,
} from "./launch-logic.js";

export function toAgentRunJson(row: AgentRunRow) {
  return {
    id: row.id,
    status: row.status,
    started_at: row.startedAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
    cursor: row.cursor,
    previous_cursor: row.previousCursor,
    counts: row.counts ?? {},
    error: row.error,
  };
}

export function mountAdminAgentRunRoutes(app: Hono, store: AgentRunStore): void {
  app.get("/v1/admin/agent/runs", (c) => listAgentRuns(c, store));
}

async function listAgentRuns(c: Context, store: AgentRunStore) {
  const statusRaw = c.req.query("status");
  if (statusRaw !== undefined && !isAgentRunStatus(statusRaw)) {
    return c.json({ error: "bad_request" }, 400);
  }
  const limit = parseLimit(c.req.query("limit"), DEFAULT_AGENT_RUN_LIMIT, MAX_AGENT_RUN_LIMIT);
  if (limit === "bad") {
    return c.json({ error: "bad_request" }, 400);
  }
  const items = await store.list({
    status: statusRaw !== undefined ? statusRaw : undefined,
    limit,
  });
  return c.json({ items: items.map(toAgentRunJson) }, 200);
}
