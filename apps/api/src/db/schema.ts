import { sql } from "drizzle-orm";
import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

/** Closed enums from packages/contracts/schema/common.json. ADD VALUE is expand-only. */
export const launchClassEnum = pgEnum("launch_class", [
  "orbital",
  "suborbital",
  "atmospheric_test",
]);

export const launchStatusEnum = pgEnum("launch_status", [
  "scheduled",
  "tbd",
  "go",
  "hold",
  "in_flight",
  "success",
  "partial_failure",
  "failure",
  "prelaunch_failure",
  "scrubbed",
  "cancelled",
]);

export const netPrecisionEnum = pgEnum("net_precision", [
  "second",
  "minute",
  "hour",
  "day",
  "month",
  "quarter",
  "year",
]);

export const stageRoleEnum = pgEnum("stage_role", [
  "booster",
  "core",
  "upper",
  "kick",
  "payload",
  "escape_tower",
  "fairing",
  "shuttle_orbiter",
  "shuttle_et",
  "shuttle_srm",
]);

export const payloadDestinationEnum = pgEnum("payload_destination", [
  "leo",
  "meo",
  "geo",
  "heo",
  "tli",
  "interplanetary",
  "suborbital",
  "unknown",
]);

export const sourceKindEnum = pgEnum("source_kind", [
  "structured_catalog",
  "operator_manifest",
  "official_report",
  "contemporary_news",
  "encyclopedia",
  "footage",
  "other",
]);

export const summaryCreatedByEnum = pgEnum("summary_created_by", [
  "researcher",
  "agent",
  "human",
]);

export const externalIdSystemEnum = pgEnum("external_id_system", [
  "ll2",
  "jsr",
  "cospar_object",
  "norad",
  "wiki_qid",
  "operator_flight",
]);

export const recoveryMethodEnum = pgEnum("recovery_method", [
  "rtls",
  "asds",
  "catch",
  "parachute",
  "none",
]);

export const recoveryOutcomeEnum = pgEnum("recovery_outcome", [
  "landed",
  "lost",
  "not_attempted",
]);

export const apiKeyKindEnum = pgEnum("api_key_kind", ["live", "test"]);

export const httpMethodEnum = pgEnum("http_method", [
  "GET",
  "POST",
  "PUT",
  "PATCH",
  "DELETE",
  "HEAD",
  "OPTIONS",
]);

export const agentRunStatusEnum = pgEnum("agent_run_status", [
  "running",
  "succeeded",
  "failed",
]);

const timestamptz = (name: string) =>
  timestamp(name, { withTimezone: true, mode: "date" });

export type ExtraBeat = {
  t: number;
  type: string;
  stage_ids?: string[];
  notes?: string;
};

export type AgentRunCounts = {
  launches_touched?: number;
  invocations?: number;
  errors?: number;
};

export const vehicles = pgTable(
  "vehicles",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    familyId: text("family_id").notNull(),
    displayName: text("display_name").notNull(),
    updatedAt: timestamptz("updated_at"),
  },
  (t) => ({
    familyIdUidx: uniqueIndex("vehicles_family_id_uidx").on(t.familyId),
  }),
);

export const vehicleConfigs = pgTable(
  "vehicle_configs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleId: uuid("vehicle_id")
      .notNull()
      .references(() => vehicles.id),
    slug: text("slug").notNull(),
    displayName: text("display_name").notNull(),
    updatedAt: timestamptz("updated_at"),
  },
  (t) => ({
    slugUidx: uniqueIndex("vehicle_configs_slug_uidx").on(t.slug),
  }),
);

export const stageTemplates = pgTable(
  "stage_templates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    vehicleConfigId: uuid("vehicle_config_id")
      .notNull()
      .references(() => vehicleConfigs.id),
    key: text("key").notNull(),
    role: stageRoleEnum("role").notNull(),
    count: integer("count").notNull(),
    recoverable: boolean("recoverable").notNull(),
    drawOrder: integer("draw_order").notNull(),
  },
  (t) => ({
    configKeyUidx: uniqueIndex("stage_templates_config_key_uidx").on(
      t.vehicleConfigId,
      t.key,
    ),
  }),
);

export const launches = pgTable(
  "launches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    publicId: text("public_id").notNull(),
    cosparSeries: text("cospar_series"),
    class: launchClassEnum("class").notNull(),
    status: launchStatusEnum("status").notNull(),
    featured: boolean("featured").notNull().default(false),
    net: timestamptz("net").notNull(),
    netPrecision: netPrecisionEnum("net_precision").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
    vehicleConfigId: uuid("vehicle_config_id").references(() => vehicleConfigs.id),
    name: text("name").notNull(),
    mergedInto: uuid("merged_into"),
  },
  (t) => ({
    publicIdUidx: uniqueIndex("launches_public_id_uidx").on(t.publicId),
    classNetPublicIdIdx: index("launches_class_net_public_id_idx").on(
      t.class,
      t.net,
      t.publicId,
    ),
    featuredNetIdx: index("launches_featured_net_idx")
      .on(t.featured, t.net)
      .where(sql`${t.featured} = true`),
    updatedAtIdx: index("launches_updated_at_idx").on(t.updatedAt),
    mergedIntoFk: foreignKey({
      columns: [t.mergedInto],
      foreignColumns: [t.id],
      name: "launches_merged_into_fk",
    }),
  }),
);

export const launchStages = pgTable("launch_stages", {
  id: uuid("id").primaryKey().defaultRandom(),
  launchId: uuid("launch_id")
    .notNull()
    .references(() => launches.id),
  stageTemplateId: uuid("stage_template_id")
    .notNull()
    .references(() => stageTemplates.id),
  serial: text("serial"),
  outcome: text("outcome"),
  sortOrder: integer("sort_order").notNull(),
});

export const payloadGroups = pgTable("payload_groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  launchId: uuid("launch_id")
    .notNull()
    .references(() => launches.id),
  name: text("name").notNull(),
  count: integer("count").notNull(),
  kind: text("kind"),
  operator: text("operator"),
  destination: payloadDestinationEnum("destination").notNull(),
  isPrimary: boolean("is_primary").notNull(),
  sortOrder: integer("sort_order").notNull(),
});

export const boosterRecoveries = pgTable("booster_recoveries", {
  id: uuid("id").primaryKey().defaultRandom(),
  launchId: uuid("launch_id")
    .notNull()
    .references(() => launches.id),
  launchStageId: uuid("launch_stage_id").references(() => launchStages.id),
  attempted: boolean("attempted").notNull(),
  method: recoveryMethodEnum("method").notNull(),
  location: text("location"),
  outcome: recoveryOutcomeEnum("outcome").notNull(),
});

export const sources = pgTable("sources", {
  id: uuid("id").primaryKey().defaultRandom(),
  launchId: uuid("launch_id")
    .notNull()
    .references(() => launches.id),
  url: text("url").notNull(),
  title: text("title").notNull(),
  kind: sourceKindEnum("kind").notNull(),
  publishedAt: timestamptz("published_at"),
  retrievedAt: timestamptz("retrieved_at"),
  weight: integer("weight").notNull(),
});

export const summaries = pgTable(
  "summaries",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    launchId: uuid("launch_id")
      .notNull()
      .references(() => launches.id),
    body: text("body").notNull(),
    bodyLong: text("body_long"),
    promptTag: text("prompt_tag"),
    model: text("model"),
    promptHash: text("prompt_hash"),
    inputHash: text("input_hash"),
    createdAt: timestamptz("created_at").notNull(),
    createdBy: summaryCreatedByEnum("created_by").notNull(),
    needsReview: boolean("needs_review").notNull(),
    isCurrent: boolean("is_current").notNull(),
  },
  (t) => ({
    currentUidx: uniqueIndex("summaries_launch_id_is_current_uidx")
      .on(t.launchId)
      .where(sql`${t.isCurrent} = true`),
  }),
);

export const externalIds = pgTable(
  "external_ids",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    launchId: uuid("launch_id")
      .notNull()
      .references(() => launches.id),
    system: externalIdSystemEnum("system").notNull(),
    value: text("value").notNull(),
  },
  (t) => ({
    systemValueUidx: uniqueIndex("external_ids_system_value_uidx").on(
      t.system,
      t.value,
    ),
  }),
);

export const launchMerges = pgTable("launch_merges", {
  id: uuid("id").primaryKey().defaultRandom(),
  loserId: uuid("loser_id")
    .notNull()
    .references(() => launches.id),
  survivorId: uuid("survivor_id")
    .notNull()
    .references(() => launches.id),
  loserPublicId: text("loser_public_id").notNull(),
  mergedAt: timestamptz("merged_at").notNull(),
  note: text("note"),
});

export const launchVisualBindings = pgTable("launch_visual_bindings", {
  launchId: uuid("launch_id")
    .primaryKey()
    .references(() => launches.id),
  familyId: text("family_id").notNull(),
  configId: text("config_id").notNull(),
  assetOverride: text("asset_override"),
  omittedBeats: text("omitted_beats")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  extraBeats: jsonb("extra_beats")
    .$type<ExtraBeat[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
});

export const apiKeys = pgTable(
  "api_keys",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    prefix: text("prefix").notNull(),
    keyHash: text("key_hash").notNull(),
    kind: apiKeyKindEnum("kind").notNull(),
    scopes: text("scopes").array().notNull(),
    name: text("name").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    lastUsedAt: timestamptz("last_used_at"),
    revokedAt: timestamptz("revoked_at"),
    ownerLabel: text("owner_label"),
  },
  (t) => ({
    keyHashUidx: uniqueIndex("api_keys_key_hash_uidx").on(t.keyHash),
  }),
);

export const usageEvents = pgTable(
  "usage_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    occurredAt: timestamptz("occurred_at").notNull(),
    apiKeyId: uuid("api_key_id").references(() => apiKeys.id),
    ipHash: text("ip_hash"),
    route: text("route").notNull(),
    method: httpMethodEnum("method").notNull(),
    status: integer("status").notNull(),
    bytes: integer("bytes").notNull(),
    units: integer("units").notNull(),
  },
  (t) => ({
    occurredAtIdx: index("usage_events_occurred_at_idx").on(t.occurredAt),
  }),
);

export const agentRuns = pgTable("agent_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  status: agentRunStatusEnum("status").notNull(),
  startedAt: timestamptz("started_at").notNull(),
  finishedAt: timestamptz("finished_at"),
  cursor: text("cursor"),
  previousCursor: text("previous_cursor"),
  counts: jsonb("counts").$type<AgentRunCounts | null>(),
  error: text("error"),
});

export const promptInvocations = pgTable("prompt_invocations", {
  id: uuid("id").primaryKey().defaultRandom(),
  runId: uuid("run_id")
    .notNull()
    .references(() => agentRuns.id),
  launchId: uuid("launch_id").references(() => launches.id),
  tag: text("tag").notNull(),
  promptHash: text("prompt_hash").notNull(),
  model: text("model").notNull(),
  tokensIn: integer("tokens_in").notNull(),
  tokensOut: integer("tokens_out").notNull(),
  ok: boolean("ok").notNull(),
  createdAt: timestamptz("created_at").notNull(),
  error: text("error"),
});

export const idempotencyKeys = pgTable(
  "idempotency_keys",
  {
    key: text("key").primaryKey(),
    apiKeyId: uuid("api_key_id")
      .notNull()
      .references(() => apiKeys.id),
    method: httpMethodEnum("method").notNull(),
    path: text("path").notNull(),
    status: integer("status").notNull(),
    responseBody: jsonb("response_body").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
  },
  (t) => ({
    expiresAtIdx: index("idempotency_keys_expires_at_idx").on(t.expiresAt),
  }),
);
