import { createHash } from "node:crypto";

export const LAUNCH_CLASSES = ["orbital", "suborbital", "atmospheric_test"] as const;
export type LaunchClass = (typeof LAUNCH_CLASSES)[number];

export const LAUNCH_STATUSES = [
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
] as const;
export type LaunchStatus = (typeof LAUNCH_STATUSES)[number];

export const NET_PRECISIONS = [
  "second",
  "minute",
  "hour",
  "day",
  "month",
  "quarter",
  "year",
] as const;
export type NetPrecision = (typeof NET_PRECISIONS)[number];

export const EXTERNAL_SYSTEMS = [
  "ll2",
  "jsr",
  "cospar_object",
  "norad",
  "wiki_qid",
  "operator_flight",
] as const;
export type ExternalIdSystem = (typeof EXTERNAL_SYSTEMS)[number];

export const SOURCE_KINDS = [
  "structured_catalog",
  "operator_manifest",
  "official_report",
  "contemporary_news",
  "encyclopedia",
  "footage",
  "other",
] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

export const SUMMARY_CREATED_BY = ["researcher", "agent", "human"] as const;
export type SummaryCreatedBy = (typeof SUMMARY_CREATED_BY)[number];

export const RECOVERY_METHODS = ["rtls", "asds", "catch", "parachute", "none"] as const;
export type RecoveryMethod = (typeof RECOVERY_METHODS)[number];

export const RECOVERY_OUTCOMES = ["landed", "lost", "not_attempted"] as const;
export type RecoveryOutcome = (typeof RECOVERY_OUTCOMES)[number];

export const PAYLOAD_DESTINATIONS = [
  "leo",
  "meo",
  "geo",
  "heo",
  "tli",
  "interplanetary",
  "suborbital",
  "unknown",
] as const;
export type PayloadDestination = (typeof PAYLOAD_DESTINATIONS)[number];

export const ANIMATION_BEATS = [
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
] as const;
export type AnimationBeatType = (typeof ANIMATION_BEATS)[number];

export const HTTP_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
export type HttpMethod = (typeof HTTP_METHODS)[number];

export const AGENT_RUN_STATUSES = ["running", "succeeded", "failed"] as const;
export type AgentRunStatus = (typeof AGENT_RUN_STATUSES)[number];

export const FAILURE_STATUSES = ["failure", "partial_failure", "prelaunch_failure"] as const;
export const GREY_STATUSES = ["scheduled", "tbd", "go", "hold"] as const;
export const TERMINAL_FLOWN_STATUSES = [
  "success",
  "partial_failure",
  "failure",
  "prelaunch_failure",
] as const;

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export const DEFAULT_FAMILY_ID = "_generic";
export const DEFAULT_TIMELINE_LIMIT = 100;
export const MAX_TIMELINE_LIMIT = 200;
export const DEFAULT_AGENT_RUN_LIMIT = 20;
export const MAX_AGENT_RUN_LIMIT = 100;
export const MAX_BATCH_ITEMS = 100;
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
export const USAGE_RETENTION_MS = 90 * 24 * 60 * 60 * 1000;

export type ClassFilter = {
  class: LaunchClass;
  includeFeatured: boolean;
};

export type CursorPayload = {
  v: 1;
  net: string;
  publicId: string;
};

export function isLaunchClass(value: unknown): value is LaunchClass {
  return typeof value === "string" && (LAUNCH_CLASSES as readonly string[]).includes(value);
}

export function isLaunchStatus(value: unknown): value is LaunchStatus {
  return typeof value === "string" && (LAUNCH_STATUSES as readonly string[]).includes(value);
}

export function isNetPrecision(value: unknown): value is NetPrecision {
  return typeof value === "string" && (NET_PRECISIONS as readonly string[]).includes(value);
}

export function isExternalSystem(value: unknown): value is ExternalIdSystem {
  return typeof value === "string" && (EXTERNAL_SYSTEMS as readonly string[]).includes(value);
}

export function isSourceKind(value: unknown): value is SourceKind {
  return typeof value === "string" && (SOURCE_KINDS as readonly string[]).includes(value);
}

export function isSummaryCreatedBy(value: unknown): value is SummaryCreatedBy {
  return typeof value === "string" && (SUMMARY_CREATED_BY as readonly string[]).includes(value);
}

export function isRecoveryMethod(value: unknown): value is RecoveryMethod {
  return typeof value === "string" && (RECOVERY_METHODS as readonly string[]).includes(value);
}

export function isRecoveryOutcome(value: unknown): value is RecoveryOutcome {
  return typeof value === "string" && (RECOVERY_OUTCOMES as readonly string[]).includes(value);
}

export function isPayloadDestination(value: unknown): value is PayloadDestination {
  return typeof value === "string" && (PAYLOAD_DESTINATIONS as readonly string[]).includes(value);
}

export function isAnimationBeat(value: unknown): value is AnimationBeatType {
  return typeof value === "string" && (ANIMATION_BEATS as readonly string[]).includes(value);
}

export function isHttpMethod(value: unknown): value is HttpMethod {
  return typeof value === "string" && (HTTP_METHODS as readonly string[]).includes(value);
}

export function isAgentRunStatus(value: unknown): value is AgentRunStatus {
  return typeof value === "string" && (AGENT_RUN_STATUSES as readonly string[]).includes(value);
}

export function isUuid(value: string): boolean {
  return UUID_RE.test(value);
}

export function isFailureStatus(status: LaunchStatus): boolean {
  return (FAILURE_STATUSES as readonly string[]).includes(status);
}

export function isTerminalFlown(status: LaunchStatus): boolean {
  return (TERMINAL_FLOWN_STATUSES as readonly string[]).includes(status);
}

/** Greyed is derived, never stored. Greyed ⇒ no takeoff. */
export function isGreyed(status: LaunchStatus, net: Date, now: Date): boolean {
  if ((GREY_STATUSES as readonly string[]).includes(status)) return true;
  return net.getTime() > now.getTime() && !isTerminalFlown(status);
}

export function matchesClassPredicate(
  row: { class: LaunchClass; featured: boolean },
  filter: ClassFilter,
): boolean {
  if (row.class === filter.class) return true;
  return filter.includeFeatured && row.featured;
}

/** Coarse NET snaps to the UTC bucket start — the only sort/cursor axis that row has. */
export function bucketStart(net: Date, precision: NetPrecision): Date {
  const y = net.getUTCFullYear();
  const m = net.getUTCMonth();
  const d = net.getUTCDate();
  const h = net.getUTCHours();
  const min = net.getUTCMinutes();
  switch (precision) {
    case "year":
      return new Date(Date.UTC(y, 0, 1, 0, 0, 0, 0));
    case "quarter": {
      const q = Math.floor(m / 3) * 3;
      return new Date(Date.UTC(y, q, 1, 0, 0, 0, 0));
    }
    case "month":
      return new Date(Date.UTC(y, m, 1, 0, 0, 0, 0));
    case "day":
      return new Date(Date.UTC(y, m, d, 0, 0, 0, 0));
    case "hour":
      return new Date(Date.UTC(y, m, d, h, 0, 0, 0));
    case "minute":
      return new Date(Date.UTC(y, m, d, h, min, 0, 0));
    case "second":
      return new Date(Date.UTC(y, m, d, h, min, net.getUTCSeconds(), 0));
  }
}

export function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

export function decodeCursor(raw: string): CursorPayload | null {
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as {
      v?: unknown;
      net?: unknown;
      publicId?: unknown;
    };
    if (parsed.v !== 1) return null;
    if (typeof parsed.net !== "string" || Number.isNaN(Date.parse(parsed.net))) return null;
    if (typeof parsed.publicId !== "string" || parsed.publicId.length === 0) return null;
    return { v: 1, net: parsed.net, publicId: parsed.publicId };
  } catch {
    return null;
  }
}

export function cursorFor(net: Date, precision: NetPrecision, publicId: string): string {
  return encodeCursor({
    v: 1,
    net: bucketStart(net, precision).toISOString(),
    publicId,
  });
}

export function compareLaunchOrder(
  a: { net: Date; netPrecision: NetPrecision; publicId: string },
  b: { net: Date; netPrecision: NetPrecision; publicId: string },
): number {
  const an = bucketStart(a.net, a.netPrecision).getTime();
  const bn = bucketStart(b.net, b.netPrecision).getTime();
  if (an !== bn) return an - bn;
  return a.publicId < b.publicId ? -1 : a.publicId > b.publicId ? 1 : 0;
}

export function afterCursor(
  row: { net: Date; netPrecision: NetPrecision; publicId: string },
  cursor: CursorPayload,
): boolean {
  const rowNet = bucketStart(row.net, row.netPrecision).toISOString();
  if (rowNet > cursor.net) return true;
  if (rowNet < cursor.net) return false;
  return row.publicId > cursor.publicId;
}

export function parseBooleanQuery(raw: string | undefined, fallback: boolean): boolean | "bad" {
  if (raw === undefined) return fallback;
  if (raw === "true" || raw === "1") return true;
  if (raw === "false" || raw === "0") return false;
  return "bad";
}

export function parseIsoDate(raw: string | undefined): Date | undefined | "bad" {
  if (raw === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "bad";
  const ms = Date.parse(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(ms)) return "bad";
  return new Date(ms);
}

export function parseTimestamptz(raw: string | undefined): Date | undefined | "bad" {
  if (raw === undefined) return undefined;
  const ms = Date.parse(raw);
  if (Number.isNaN(ms)) return "bad";
  return new Date(ms);
}

export function parseLimit(
  raw: string | undefined,
  fallback = DEFAULT_TIMELINE_LIMIT,
  max = MAX_TIMELINE_LIMIT,
): number | "bad" {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) return "bad";
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) return "bad";
  return n;
}

export function isoDateUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export type IfMatchToken =
  | { kind: "missing" }
  | { kind: "star" }
  | { kind: "instant"; at: Date }
  | { kind: "invalid" };

export function parseIfMatch(ifMatch: string | undefined): IfMatchToken {
  if (!ifMatch || ifMatch.trim().length === 0) return { kind: "missing" };
  const token = ifMatch.trim();
  if (token === "*") return { kind: "star" };
  const parsed = Date.parse(token);
  if (Number.isNaN(parsed)) return { kind: "invalid" };
  return { kind: "instant", at: new Date(parsed) };
}

/** Version check only. Caller must apply the bump in the same critical section / UPDATE. */
export function claimIfMatch(
  current: Date,
  ifMatch: string | undefined,
): { ok: true; token: Exclude<IfMatchToken, { kind: "missing" } | { kind: "invalid" }> } | {
  ok: false;
  error: "bad_request" | "precondition_failed";
} {
  const token = parseIfMatch(ifMatch);
  if (token.kind === "missing") return { ok: false, error: "bad_request" };
  if (token.kind === "invalid") return { ok: false, error: "precondition_failed" };
  if (token.kind === "instant" && token.at.getTime() !== current.getTime()) {
    return { ok: false, error: "precondition_failed" };
  }
  return { ok: true, token };
}

export function ifMatchOk(ifMatch: string | undefined, updatedAt: Date): "missing" | "mismatch" | "ok" {
  const claimed = claimIfMatch(updatedAt, ifMatch);
  if (claimed.ok) return "ok";
  return claimed.error === "bad_request" ? "missing" : "mismatch";
}

/** Layout/cursor axis. Index, cards, and from/to use this — not the raw stored NET. */
export function axisNet(net: Date, precision: NetPrecision): Date {
  return bucketStart(net, precision);
}

export function axisIso(row: { net: Date; netPrecision: NetPrecision }): string {
  return axisNet(row.net, row.netPrecision).toISOString();
}

export function inAxisWindow(
  row: { net: Date; netPrecision: NetPrecision },
  from?: Date,
  to?: Date,
): boolean {
  const axis = axisNet(row.net, row.netPrecision);
  if (from && axis < from) return false;
  if (to && !(axis < to)) return false;
  return true;
}

/** Expired 24h rows may be overwritten; live rows are replayed instead. */
export function idempotencyShouldRefresh(expiresAt: Date, now: Date): boolean {
  return expiresAt.getTime() <= now.getTime();
}

export type SummaryFlags = {
  needsReview: boolean;
  isCurrent: boolean;
};

/**
 * Agent failure* drafts always land needs_review and never take is_current.
 * Human/researcher (or admin approve) may become current.
 */
export function summaryFlags(
  launchStatus: LaunchStatus,
  draft: { created_by: SummaryCreatedBy; needs_review?: boolean; is_current?: boolean },
): SummaryFlags {
  if (draft.created_by === "agent" && isFailureStatus(launchStatus)) {
    return { needsReview: true, isCurrent: false };
  }
  const needsReview = draft.needs_review ?? false;
  const isCurrent = draft.is_current ?? draft.created_by !== "agent";
  return { needsReview, isCurrent };
}

export function parseClassFilter(query: {
  class?: string;
  includeFeatured?: string;
}): { ok: true; filter: ClassFilter } | { ok: false } {
  if (query.class !== undefined && !isLaunchClass(query.class)) return { ok: false };
  const include = parseBooleanQuery(query.includeFeatured, false);
  if (include === "bad") return { ok: false };
  return {
    ok: true,
    filter: {
      class: query.class === undefined ? "orbital" : query.class,
      includeFeatured: include,
    },
  };
}

export function parseEnvFlag(raw: string | undefined): boolean {
  if (!raw) return false;
  return raw === "1" || raw.toLowerCase() === "true";
}

export function familyFrom(
  bindingFamilyId: string | null | undefined,
  vehicleFamilyId: string | null | undefined,
): string {
  return bindingFamilyId || vehicleFamilyId || DEFAULT_FAMILY_ID;
}

export function lodAssetId(
  assetOverride: string | null | undefined,
  familyId: string,
): string | undefined {
  if (assetOverride && assetOverride.length > 0) return assetOverride;
  if (familyId === DEFAULT_FAMILY_ID) return undefined;
  return familyId;
}

export function etagFrom(updatedAt: Date | null): string {
  const token = updatedAt ? updatedAt.toISOString() : "empty";
  return `"${createHash("sha1").update(token).digest("hex")}"`;
}
