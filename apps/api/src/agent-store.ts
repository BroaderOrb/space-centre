import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { getDatabaseUrl, getDb } from "./db/client.js";
import { agentRuns, promptInvocations, type AgentRunCounts } from "./db/schema.js";
import type { AgentRunStatus } from "./launch-logic.js";

export type AgentRunJson = {
  id: string;
  status: AgentRunStatus;
  started_at: string;
  finished_at: string | null;
  cursor: string | null;
  previous_cursor: string | null;
  counts?: AgentRunCounts;
  error: string | null;
};

export type PromptInvocationJson = {
  id: string;
  run_id: string;
  launch_id: string | null;
  tag: string;
  prompt_hash: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  ok: boolean;
  created_at: string;
  error: string | null;
};

export type AgentRunPatch = {
  status?: AgentRunStatus;
  cursor?: string | null;
  counts?: AgentRunCounts;
  finished_at?: Date | null;
  error?: string | null;
};

export type PromptInvocationDraft = {
  run_id: string;
  launch_id?: string | null;
  tag: string;
  prompt_hash: string;
  model: string;
  tokens_in: number;
  tokens_out: number;
  ok: boolean;
  error?: string | null;
};

export type AgentStoreError = { error: "not_found" };

export type AgentStore = {
  startRun(now: Date): Promise<{ id: string; previousCursor: string | null }>;
  listRuns(query: { status?: AgentRunStatus; limit: number }): Promise<AgentRunJson[]>;
  getRun(id: string): Promise<AgentRunJson | null>;
  patchRun(id: string, patch: AgentRunPatch, now: Date): Promise<AgentRunJson | null>;
  createInvocation(
    draft: PromptInvocationDraft,
    now: Date,
  ): Promise<{ ok: true; invocation: PromptInvocationJson } | AgentStoreError>;
};

type StoredRun = {
  id: string;
  status: AgentRunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  cursor: string | null;
  previousCursor: string | null;
  counts: AgentRunCounts | null;
  error: string | null;
};

type StoredInvocation = {
  id: string;
  runId: string;
  launchId: string | null;
  tag: string;
  promptHash: string;
  model: string;
  tokensIn: number;
  tokensOut: number;
  ok: boolean;
  createdAt: Date;
  error: string | null;
};

function runToJson(row: StoredRun): AgentRunJson {
  const json: AgentRunJson = {
    id: row.id,
    status: row.status,
    started_at: row.startedAt.toISOString(),
    finished_at: row.finishedAt ? row.finishedAt.toISOString() : null,
    cursor: row.cursor,
    previous_cursor: row.previousCursor,
    error: row.error,
  };
  if (row.counts) json.counts = { ...row.counts };
  return json;
}

function invocationToJson(row: StoredInvocation): PromptInvocationJson {
  return {
    id: row.id,
    run_id: row.runId,
    launch_id: row.launchId,
    tag: row.tag,
    prompt_hash: row.promptHash,
    model: row.model,
    tokens_in: row.tokensIn,
    tokens_out: row.tokensOut,
    ok: row.ok,
    created_at: row.createdAt.toISOString(),
    error: row.error,
  };
}

function applyPatch(row: StoredRun, patch: AgentRunPatch, now: Date): StoredRun {
  const next: StoredRun = {
    ...row,
    counts: row.counts ? { ...row.counts } : null,
  };
  if (patch.status !== undefined) next.status = patch.status;
  if (patch.cursor !== undefined) next.cursor = patch.cursor;
  if (patch.counts !== undefined) next.counts = { ...patch.counts };
  if (patch.error !== undefined) next.error = patch.error;
  if (patch.finished_at !== undefined) {
    next.finishedAt = patch.finished_at;
  } else if (
    patch.status !== undefined &&
    (patch.status === "succeeded" || patch.status === "failed") &&
    next.finishedAt === null
  ) {
    next.finishedAt = now;
  }
  return next;
}

function latestSucceeded(rows: Iterable<StoredRun>): StoredRun | null {
  let best: StoredRun | null = null;
  for (const row of rows) {
    if (row.status !== "succeeded") continue;
    if (!best) {
      best = row;
      continue;
    }
    const a = (row.finishedAt ?? row.startedAt).getTime();
    const b = (best.finishedAt ?? best.startedAt).getTime();
    if (a > b || (a === b && row.startedAt.getTime() > best.startedAt.getTime())) {
      best = row;
    }
  }
  return best;
}

export function createMemoryAgentStore(): AgentStore {
  const runs = new Map<string, StoredRun>();
  const invocations: StoredInvocation[] = [];

  return {
    async startRun(now) {
      const previous = latestSucceeded(runs.values());
      const previousCursor = previous?.cursor ?? null;
      const row: StoredRun = {
        id: randomUUID(),
        status: "running",
        startedAt: now,
        finishedAt: null,
        cursor: null,
        previousCursor,
        counts: null,
        error: null,
      };
      runs.set(row.id, row);
      return { id: row.id, previousCursor };
    },
    async listRuns(query) {
      return [...runs.values()]
        .filter((row) => (query.status ? row.status === query.status : true))
        .sort((a, b) => {
          const byStart = b.startedAt.getTime() - a.startedAt.getTime();
          if (byStart !== 0) return byStart;
          return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
        })
        .slice(0, query.limit)
        .map(runToJson);
    },
    async getRun(id) {
      const row = runs.get(id);
      return row ? runToJson(row) : null;
    },
    async patchRun(id, patch, now) {
      const row = runs.get(id);
      if (!row) return null;
      const next = applyPatch(row, patch, now);
      runs.set(id, next);
      return runToJson(next);
    },
    async createInvocation(draft, now) {
      if (!runs.has(draft.run_id)) return { error: "not_found" };
      const row: StoredInvocation = {
        id: randomUUID(),
        runId: draft.run_id,
        launchId: draft.launch_id ?? null,
        tag: draft.tag,
        promptHash: draft.prompt_hash,
        model: draft.model,
        tokensIn: draft.tokens_in,
        tokensOut: draft.tokens_out,
        ok: draft.ok,
        createdAt: now,
        error: draft.error ?? null,
      };
      invocations.push(row);
      return { ok: true, invocation: invocationToJson(row) };
    },
  };
}

function fromDbRun(row: typeof agentRuns.$inferSelect): StoredRun {
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    cursor: row.cursor,
    previousCursor: row.previousCursor,
    counts: row.counts,
    error: row.error,
  };
}

function fromDbInvocation(row: typeof promptInvocations.$inferSelect): StoredInvocation {
  return {
    id: row.id,
    runId: row.runId,
    launchId: row.launchId,
    tag: row.tag,
    promptHash: row.promptHash,
    model: row.model,
    tokensIn: row.tokensIn,
    tokensOut: row.tokensOut,
    ok: row.ok,
    createdAt: row.createdAt,
    error: row.error,
  };
}

function isForeignKeyViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let i = 0; i < 4 && current && typeof current === "object"; i += 1) {
    const code = (current as { code?: unknown }).code;
    if (code === "23503") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

export function createDrizzleAgentStore(): AgentStore {
  return {
    async startRun(now) {
      const db = getDb();
      const previous = (
        await db
          .select()
          .from(agentRuns)
          .where(eq(agentRuns.status, "succeeded"))
          .orderBy(desc(agentRuns.finishedAt), desc(agentRuns.startedAt))
          .limit(1)
      )[0];
      const previousCursor = previous?.cursor ?? null;
      const [created] = await db
        .insert(agentRuns)
        .values({
          id: randomUUID(),
          status: "running",
          startedAt: now,
          finishedAt: null,
          cursor: null,
          previousCursor,
          counts: null,
          error: null,
        })
        .returning();
      if (!created) {
        throw new Error("agent_runs insert returned no row");
      }
      return { id: created.id, previousCursor };
    },
    async listRuns(query) {
      const db = getDb();
      const rows = query.status
        ? await db
            .select()
            .from(agentRuns)
            .where(eq(agentRuns.status, query.status))
            .orderBy(desc(agentRuns.startedAt), desc(agentRuns.id))
            .limit(query.limit)
        : await db
            .select()
            .from(agentRuns)
            .orderBy(desc(agentRuns.startedAt), desc(agentRuns.id))
            .limit(query.limit);
      return rows.map((row) => runToJson(fromDbRun(row)));
    },
    async getRun(id) {
      const rows = await getDb().select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1);
      return rows[0] ? runToJson(fromDbRun(rows[0])) : null;
    },
    async patchRun(id, patch, now) {
      const db = getDb();
      const existing = (await db.select().from(agentRuns).where(eq(agentRuns.id, id)).limit(1))[0];
      if (!existing) return null;
      const next = applyPatch(fromDbRun(existing), patch, now);
      const [updated] = await db
        .update(agentRuns)
        .set({
          status: next.status,
          finishedAt: next.finishedAt,
          cursor: next.cursor,
          counts: next.counts,
          error: next.error,
        })
        .where(eq(agentRuns.id, id))
        .returning();
      return updated ? runToJson(fromDbRun(updated)) : null;
    },
    async createInvocation(draft, now) {
      try {
        const [created] = await getDb()
          .insert(promptInvocations)
          .values({
            id: randomUUID(),
            runId: draft.run_id,
            launchId: draft.launch_id ?? null,
            tag: draft.tag,
            promptHash: draft.prompt_hash,
            model: draft.model,
            tokensIn: draft.tokens_in,
            tokensOut: draft.tokens_out,
            ok: draft.ok,
            createdAt: now,
            error: draft.error ?? null,
          })
          .returning();
        if (!created) {
          throw new Error("prompt_invocations insert returned no row");
        }
        return { ok: true, invocation: invocationToJson(fromDbInvocation(created)) };
      } catch (err) {
        if (isForeignKeyViolation(err)) return { error: "not_found" };
        throw err;
      }
    },
  };
}

export function defaultAgentStore(): AgentStore {
  return getDatabaseUrl() ? createDrizzleAgentStore() : createMemoryAgentStore();
}
