import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtraBeat } from "./db/schema.js";

const LAUNCH_CLASSES = new Set(["orbital", "suborbital", "atmospheric_test"]);
const LAUNCH_STATUSES = new Set([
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
const NET_PRECISIONS = new Set([
  "second",
  "minute",
  "hour",
  "day",
  "month",
  "quarter",
  "year",
]);
const EXTERNAL_SYSTEMS = new Set([
  "ll2",
  "jsr",
  "cospar_object",
  "norad",
  "wiki_qid",
  "operator_flight",
]);
const DESTINATIONS = new Set([
  "leo",
  "meo",
  "geo",
  "heo",
  "tli",
  "interplanetary",
  "suborbital",
  "unknown",
]);
const SOURCE_KINDS = new Set([
  "structured_catalog",
  "operator_manifest",
  "official_report",
  "contemporary_news",
  "encyclopedia",
  "footage",
  "other",
]);
const SUMMARY_AUTHORS = new Set(["researcher", "agent", "human"]);
const RECOVERY_METHODS = new Set(["rtls", "asds", "catch", "parachute", "none"]);
const RECOVERY_OUTCOMES = new Set(["landed", "lost", "not_attempted"]);

export type LaunchClass = "orbital" | "suborbital" | "atmospheric_test";
export type LaunchStatus =
  | "scheduled"
  | "tbd"
  | "go"
  | "hold"
  | "in_flight"
  | "success"
  | "partial_failure"
  | "failure"
  | "prelaunch_failure"
  | "scrubbed"
  | "cancelled";
export type NetPrecision =
  | "second"
  | "minute"
  | "hour"
  | "day"
  | "month"
  | "quarter"
  | "year";

export type FixtureLaunch = {
  file: string;
  publicId: string;
  name: string;
  class: LaunchClass;
  status: LaunchStatus;
  net: Date;
  netPrecision: NetPrecision;
  /** Always false: v1 seed does not flip featured. */
  featured: false;
  cosparSeries: string | null;
  familyId: string | null;
  configSlug: string | null;
  externalIds: { system: string; value: string }[];
  payloadGroups: {
    name: string;
    count: number;
    kind: string | null;
    operator: string | null;
    destination: string;
    isPrimary: boolean;
    sortOrder: number;
  }[];
  sources: {
    url: string;
    title: string;
    kind: string;
    publishedAt: Date | null;
    retrievedAt: Date | null;
    weight: number;
  }[];
  summary: {
    body: string;
    bodyLong: string | null;
    promptTag: string | null;
    model: string | null;
    promptHash: string | null;
    inputHash: string | null;
    createdBy: "researcher" | "agent" | "human";
    needsReview: boolean;
    isCurrent: boolean;
  } | null;
  visual: {
    familyId: string;
    configId: string;
    assetOverride: string | null;
    omittedBeats: string[];
    extraBeats: ExtraBeat[];
  } | null;
  recoveries: {
    attempted: boolean;
    method: string;
    location: string | null;
    outcome: string;
  }[];
};

export type LoadedFixtures = {
  root: string;
  files: string[];
  launches: FixtureLaunch[];
  historicalPresent: boolean;
};

export function resolveFixturesRoot(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const candidates = [
    join(here, "../../../packages/fixtures"),
    join(process.cwd(), "packages/fixtures"),
    join(process.cwd(), "../../packages/fixtures"),
  ];
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "synthetic"))) {
      return candidate;
    }
  }
  throw new Error(
    "packages/fixtures/synthetic not found; seed must run from the monorepo",
  );
}

function jsonFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .sort()
    .map((name) => join(dir, name));
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function int(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.trunc(value)
    : fallback;
}

function timestamp(value: unknown): Date | null {
  const raw = str(value);
  if (!raw) return null;
  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function oneOf<T extends string>(value: unknown, allowed: Set<string>): T | null {
  const raw = str(value);
  if (!raw || !allowed.has(raw)) return null;
  return raw as T;
}

function envelopeItems(parsed: unknown, file: string): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  const rec = asRecord(parsed);
  if (rec && Array.isArray(rec.items)) return rec.items;
  throw new Error(`fixture ${file} is not a launch envelope ({ items } or array)`);
}

const COSPAR_SERIES = /^\d{4}-\d{3}$/;

export function parseFixtureItem(raw: unknown, file: string): FixtureLaunch {
  const item = asRecord(raw);
  if (!item) {
    throw new Error(`fixture ${file} contains a non-object item`);
  }

  const publicId = str(item.publicId) ?? str(item.public_id);
  const name = str(item.name);
  const klass = oneOf<LaunchClass>(item.class, LAUNCH_CLASSES);
  const status = oneOf<LaunchStatus>(item.status, LAUNCH_STATUSES);
  const netPrecision = oneOf<NetPrecision>(
    item.netPrecision ?? item.net_precision,
    NET_PRECISIONS,
  );
  const net = timestamp(item.net);
  if (!publicId || !name || !klass || !status || !netPrecision || !net) {
    throw new Error(
      `fixture ${file} item missing publicId/name/class/status/net/netPrecision`,
    );
  }

  const familyId =
    str(item.vehicleFamily) ??
    str(item.vehicle_family_id) ??
    str(asRecord(item.visual)?.family_id) ??
    null;
  const configSlug =
    str(item.vehicle_config_slug) ??
    str(asRecord(item.visual)?.config_id) ??
    familyId;

  const visualRec = asRecord(item.visual);
  const visualFamily = str(visualRec?.family_id) ?? familyId;
  const visualConfig = str(visualRec?.config_id) ?? configSlug;
  const visual =
    visualFamily && visualConfig
      ? {
          familyId: visualFamily,
          configId: visualConfig,
          assetOverride: str(visualRec?.asset_override),
          omittedBeats: Array.isArray(visualRec?.omitted_beats)
            ? visualRec.omitted_beats.filter(
                (beat): beat is string => typeof beat === "string",
              )
            : [],
          extraBeats: Array.isArray(visualRec?.extra_beats)
            ? (visualRec.extra_beats as ExtraBeat[])
            : [],
        }
      : familyId && configSlug
        ? {
            familyId,
            configId: configSlug,
            assetOverride: null,
            omittedBeats: [],
            extraBeats: [],
          }
        : null;

  const externalIds: FixtureLaunch["externalIds"] = [];
  if (Array.isArray(item.external_ids)) {
    for (const row of item.external_ids) {
      const rec = asRecord(row);
      const system = oneOf<string>(rec?.system, EXTERNAL_SYSTEMS);
      const value = str(rec?.value);
      if (system && value) externalIds.push({ system, value });
    }
  }

  const payloadGroups: FixtureLaunch["payloadGroups"] = [];
  if (Array.isArray(item.payload_groups)) {
    for (const row of item.payload_groups) {
      const rec = asRecord(row);
      const dest = oneOf<string>(rec?.destination, DESTINATIONS);
      const pgName = str(rec?.name);
      if (!rec || !pgName || !dest) continue;
      payloadGroups.push({
        name: pgName,
        count: Math.max(1, int(rec.count, 1)),
        kind: str(rec.kind),
        operator: str(rec.operator),
        destination: dest,
        isPrimary: bool(rec.is_primary, false),
        sortOrder: int(rec.sort_order, 0),
      });
    }
  }

  const sources: FixtureLaunch["sources"] = [];
  if (Array.isArray(item.sources)) {
    for (const row of item.sources) {
      const rec = asRecord(row);
      const kind = oneOf<string>(rec?.kind, SOURCE_KINDS);
      const url = str(rec?.url);
      const title = str(rec?.title);
      if (!rec || !kind || !url || !title) continue;
      sources.push({
        url,
        title,
        kind,
        publishedAt: timestamp(rec.published_at),
        retrievedAt: timestamp(rec.retrieved_at),
        weight: int(rec.weight, 0),
      });
    }
  }

  const summaryRec = asRecord(item.summary);
  const createdBy = oneOf<"researcher" | "agent" | "human">(
    summaryRec?.created_by,
    SUMMARY_AUTHORS,
  );
  const summary =
    summaryRec && str(summaryRec.body) && createdBy
      ? {
          body: str(summaryRec.body) as string,
          bodyLong: str(summaryRec.body_long),
          promptTag: str(summaryRec.prompt_tag),
          model: str(summaryRec.model),
          promptHash: str(summaryRec.prompt_hash),
          inputHash: str(summaryRec.input_hash),
          createdBy,
          needsReview: bool(summaryRec.needs_review, createdBy === "agent"),
          isCurrent: bool(summaryRec.is_current, createdBy !== "agent"),
        }
      : null;

  const recoveries: FixtureLaunch["recoveries"] = [];
  if (Array.isArray(item.booster_recoveries)) {
    for (const row of item.booster_recoveries) {
      const rec = asRecord(row);
      const method = oneOf<string>(rec?.method, RECOVERY_METHODS);
      const outcome = oneOf<string>(rec?.outcome, RECOVERY_OUTCOMES);
      if (!rec || !method || !outcome || typeof rec.attempted !== "boolean") {
        continue;
      }
      recoveries.push({
        attempted: rec.attempted,
        method,
        location: str(rec.location),
        outcome,
      });
    }
  }

  const cosparSeries =
    str(item.cospar_series) ?? (COSPAR_SERIES.test(publicId) ? publicId : null);

  return {
    file,
    publicId,
    name,
    class: klass,
    status,
    net,
    netPrecision,
    featured: false,
    cosparSeries,
    familyId,
    configSlug,
    externalIds,
    payloadGroups,
    sources,
    summary,
    visual,
    recoveries,
  };
}

export function loadFixtureFiles(files: string[]): FixtureLaunch[] {
  const byPublicId = new Map<string, FixtureLaunch>();
  for (const file of files) {
    const items = envelopeItems(JSON.parse(readFileSync(file, "utf8")), file);
    for (const item of items) {
      const launch = parseFixtureItem(item, file);
      byPublicId.set(launch.publicId, launch);
    }
  }
  return [...byPublicId.values()];
}

export function loadFixtures(root = resolveFixturesRoot()): LoadedFixtures {
  const syntheticDir = join(root, "synthetic");
  if (!existsSync(syntheticDir)) {
    throw new Error(`missing ${syntheticDir}`);
  }
  const historicalDir = join(root, "historical");
  const historicalPresent = existsSync(historicalDir);
  const files = [
    ...jsonFiles(syntheticDir),
    ...(historicalPresent ? jsonFiles(historicalDir) : []),
  ];
  return {
    root,
    files,
    launches: loadFixtureFiles(files),
    historicalPresent,
  };
}
