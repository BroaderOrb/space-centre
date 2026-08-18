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
const BEAT_TYPES = new Set([
  "ignition",
  "holddown_release",
  "liftoff",
  "max_q",
  "meco",
  "sep",
  "second_ignition",
  "fairing",
  "seco",
  "deploy",
  "boostback",
  "entry",
  "landing",
  "failure",
]);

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

function itemError(file: string, publicId: string, message: string): Error {
  return new Error(`fixture ${file} ${publicId}: ${message}`);
}

function requireRecord(
  value: unknown,
  file: string,
  publicId: string,
  what: string,
): Record<string, unknown> {
  const rec = asRecord(value);
  if (!rec) throw itemError(file, publicId, `${what} must be an object`);
  return rec;
}

function parseExtraBeats(
  value: unknown,
  file: string,
  publicId: string,
): ExtraBeat[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw itemError(file, publicId, "visual.extra_beats must be an array");
  }
  return value.map((beat, index) => {
    const rec = asRecord(beat);
    const type = rec ? oneOf<string>(rec.type, BEAT_TYPES) : null;
    const t = rec && typeof rec.t === "number" ? rec.t : NaN;
    if (!rec || !type || !Number.isFinite(t) || t < 0 || t > 1) {
      throw itemError(file, publicId, `visual.extra_beats[${index}] is invalid`);
    }
    const extra: ExtraBeat = { t, type };
    if (Array.isArray(rec.stage_ids)) {
      extra.stage_ids = rec.stage_ids.filter(
        (id): id is string => typeof id === "string" && id.length > 0,
      );
    }
    if (typeof rec.notes === "string") extra.notes = rec.notes;
    return extra;
  });
}

function parseOmittedBeats(
  value: unknown,
  file: string,
  publicId: string,
): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw itemError(file, publicId, "visual.omitted_beats must be an array");
  }
  return value.map((beat, index) => {
    const type = oneOf<string>(beat, BEAT_TYPES);
    if (!type) {
      throw itemError(file, publicId, `visual.omitted_beats[${index}] is invalid`);
    }
    return type;
  });
}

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

  // Catalog identity only. visual.config_id is a binding, not vehicle_configs.slug.
  const familyId = str(item.vehicleFamily) ?? str(item.vehicle_family_id);
  const configSlug = str(item.vehicle_config_slug) ?? familyId;

  let visual: FixtureLaunch["visual"] = null;
  if (item.visual != null) {
    const visualRec = requireRecord(item.visual, file, publicId, "visual");
    const visualFamily = str(visualRec.family_id);
    const visualConfig = str(visualRec.config_id);
    if (!visualFamily || !visualConfig) {
      throw itemError(file, publicId, "visual requires family_id and config_id");
    }
    visual = {
      familyId: visualFamily,
      configId: visualConfig,
      assetOverride: str(visualRec.asset_override),
      omittedBeats: parseOmittedBeats(visualRec.omitted_beats, file, publicId),
      extraBeats: parseExtraBeats(visualRec.extra_beats, file, publicId),
    };
  } else if (familyId && configSlug) {
    visual = {
      familyId,
      configId: configSlug,
      assetOverride: null,
      omittedBeats: [],
      extraBeats: [],
    };
  }

  const externalIds: FixtureLaunch["externalIds"] = [];
  if (item.external_ids != null) {
    if (!Array.isArray(item.external_ids)) {
      throw itemError(file, publicId, "external_ids must be an array");
    }
    for (const [index, row] of item.external_ids.entries()) {
      const rec = requireRecord(row, file, publicId, `external_ids[${index}]`);
      const system = oneOf<string>(rec.system, EXTERNAL_SYSTEMS);
      const value = str(rec.value);
      if (!system || !value) {
        throw itemError(file, publicId, `external_ids[${index}] is invalid`);
      }
      externalIds.push({ system, value });
    }
  }

  const payloadGroups: FixtureLaunch["payloadGroups"] = [];
  if (item.payload_groups != null) {
    if (!Array.isArray(item.payload_groups)) {
      throw itemError(file, publicId, "payload_groups must be an array");
    }
    for (const [index, row] of item.payload_groups.entries()) {
      const rec = requireRecord(row, file, publicId, `payload_groups[${index}]`);
      const dest = oneOf<string>(rec.destination, DESTINATIONS);
      const pgName = str(rec.name);
      if (!pgName || !dest) {
        throw itemError(file, publicId, `payload_groups[${index}] is invalid`);
      }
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
  if (item.sources != null) {
    if (!Array.isArray(item.sources)) {
      throw itemError(file, publicId, "sources must be an array");
    }
    for (const [index, row] of item.sources.entries()) {
      const rec = requireRecord(row, file, publicId, `sources[${index}]`);
      const kind = oneOf<string>(rec.kind, SOURCE_KINDS);
      const url = str(rec.url);
      const title = str(rec.title);
      if (!kind || !url || !title) {
        throw itemError(file, publicId, `sources[${index}] is invalid`);
      }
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

  let summary: FixtureLaunch["summary"] = null;
  if (item.summary != null) {
    const summaryRec = requireRecord(item.summary, file, publicId, "summary");
    const createdBy = oneOf<"researcher" | "agent" | "human">(
      summaryRec.created_by,
      SUMMARY_AUTHORS,
    );
    const body = str(summaryRec.body);
    if (!body || !createdBy) {
      throw itemError(file, publicId, "summary requires body and created_by");
    }
    summary = {
      body,
      bodyLong: str(summaryRec.body_long),
      promptTag: str(summaryRec.prompt_tag),
      model: str(summaryRec.model),
      promptHash: str(summaryRec.prompt_hash),
      inputHash: str(summaryRec.input_hash),
      createdBy,
      needsReview: bool(summaryRec.needs_review, createdBy === "agent"),
      isCurrent: bool(summaryRec.is_current, createdBy !== "agent"),
    };
  }

  const recoveries: FixtureLaunch["recoveries"] = [];
  if (item.booster_recoveries != null) {
    if (!Array.isArray(item.booster_recoveries)) {
      throw itemError(file, publicId, "booster_recoveries must be an array");
    }
    for (const [index, row] of item.booster_recoveries.entries()) {
      const rec = requireRecord(
        row,
        file,
        publicId,
        `booster_recoveries[${index}]`,
      );
      const method = oneOf<string>(rec.method, RECOVERY_METHODS);
      const outcome = oneOf<string>(rec.outcome, RECOVERY_OUTCOMES);
      if (!method || !outcome || typeof rec.attempted !== "boolean") {
        throw itemError(file, publicId, `booster_recoveries[${index}] is invalid`);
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
