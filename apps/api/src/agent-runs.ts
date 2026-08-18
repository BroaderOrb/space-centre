import { desc, eq } from "drizzle-orm";
import { getDatabaseUrl, getDb } from "./db/client.js";
import { agentRuns, type AgentRunCounts } from "./db/schema.js";
import type { AgentRunStatus } from "./launch-logic.js";

export type AgentRunRow = {
  id: string;
  status: AgentRunStatus;
  startedAt: Date;
  finishedAt: Date | null;
  cursor: string | null;
  previousCursor: string | null;
  counts: AgentRunCounts | null;
  error: string | null;
};

export type AgentRunListQuery = {
  status?: AgentRunStatus;
  limit: number;
};

export type AgentRunStore = {
  list(query: AgentRunListQuery): Promise<AgentRunRow[]>;
  insert(row: AgentRunRow): Promise<AgentRunRow>;
};

function clone(row: AgentRunRow): AgentRunRow {
  return {
    ...row,
    counts: row.counts ? { ...row.counts } : null,
  };
}

function fromDb(row: typeof agentRuns.$inferSelect): AgentRunRow {
  return {
    id: row.id,
    status: row.status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    cursor: row.cursor,
    previousCursor: row.previousCursor,
    counts: row.counts ?? null,
    error: row.error,
  };
}

export function createMemoryAgentRunStore(seed: AgentRunRow[] = []): AgentRunStore {
  const rows = seed.map(clone);
  return {
    async list(query) {
      return rows
        .filter((row) => !query.status || row.status === query.status)
        .sort((a, b) => {
          const byStart = b.startedAt.getTime() - a.startedAt.getTime();
          return byStart !== 0 ? byStart : b.id.localeCompare(a.id);
        })
        .slice(0, query.limit)
        .map(clone);
    },
    async insert(row) {
      const stored = clone(row);
      rows.push(stored);
      return clone(stored);
    },
  };
}

export function createDrizzleAgentRunStore(): AgentRunStore {
  return {
    async list(query) {
      if (!getDatabaseUrl()) return [];
      const db = getDb();
      const ordered = query.status
        ? db
            .select()
            .from(agentRuns)
            .where(eq(agentRuns.status, query.status))
            .orderBy(desc(agentRuns.startedAt), desc(agentRuns.id))
        : db.select().from(agentRuns).orderBy(desc(agentRuns.startedAt), desc(agentRuns.id));
      const rows = await ordered.limit(query.limit);
      return rows.map(fromDb);
    },
    async insert(row) {
      if (!getDatabaseUrl()) return clone(row);
      const [inserted] = await getDb()
        .insert(agentRuns)
        .values({
          id: row.id,
          status: row.status,
          startedAt: row.startedAt,
          finishedAt: row.finishedAt,
          cursor: row.cursor,
          previousCursor: row.previousCursor,
          counts: row.counts,
          error: row.error,
        })
        .returning();
      return inserted ? fromDb(inserted) : clone(row);
    },
  };
}

export function defaultAgentRunStore(): AgentRunStore {
  return getDatabaseUrl() ? createDrizzleAgentRunStore() : createMemoryAgentRunStore();
}
