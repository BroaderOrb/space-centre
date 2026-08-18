import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { getTableName } from "drizzle-orm";
import {
  agentRuns,
  apiKeys,
  boosterRecoveries,
  externalIds,
  idempotencyKeys,
  launchMerges,
  launchStages,
  launchVisualBindings,
  launches,
  payloadGroups,
  promptInvocations,
  sources,
  stageTemplates,
  summaries,
  usageEvents,
  vehicleConfigs,
  vehicles,
} from "./schema.js";

const EXPECTED_TABLES = [
  "agent_runs",
  "api_keys",
  "booster_recoveries",
  "external_ids",
  "idempotency_keys",
  "launch_merges",
  "launch_stages",
  "launch_visual_bindings",
  "launches",
  "payload_groups",
  "prompt_invocations",
  "sources",
  "stage_templates",
  "summaries",
  "usage_events",
  "vehicle_configs",
  "vehicles",
];

describe("drizzle schema", () => {
  it("exports every architecture table", () => {
    const names = [
      agentRuns,
      apiKeys,
      boosterRecoveries,
      externalIds,
      idempotencyKeys,
      launchMerges,
      launchStages,
      launchVisualBindings,
      launches,
      payloadGroups,
      promptInvocations,
      sources,
      stageTemplates,
      summaries,
      usageEvents,
      vehicleConfigs,
      vehicles,
    ]
      .map((table) => getTableName(table))
      .sort();

    assert.deepEqual(names, EXPECTED_TABLES);
  });

  it("committed SQL is expand-only and includes required indexes", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const sql = readFileSync(join(here, "migrations/0000_init.sql"), "utf8");

    assert.equal(/^\s*DROP /im.test(sql), false);
    assert.equal(/ALTER TABLE .+ DROP/i.test(sql), false);

    for (const table of EXPECTED_TABLES) {
      assert.match(sql, new RegExp(`CREATE TABLE "${table}"`));
    }

    assert.match(sql, /"featured"/);
    assert.match(sql, /"needs_review"/);
    assert.match(sql, /"updated_at"/);
    assert.match(sql, /"vehicle_config_id"/);
    assert.match(sql, /launches_public_id_uidx/);
    assert.match(sql, /external_ids_system_value_uidx/);
    assert.match(sql, /summaries_launch_id_is_current_uidx/);
    assert.match(sql, /WHERE "summaries"\."is_current" = true/);
    assert.match(sql, /launches_class_net_public_id_idx/);
    assert.match(sql, /launches_featured_net_idx/);
    assert.match(sql, /WHERE "launches"\."featured" = true/);
    assert.match(sql, /launches_updated_at_idx/);
    assert.match(sql, /idempotency_keys_expires_at_idx/);
    assert.match(sql, /usage_events_occurred_at_idx/);
  });
});
