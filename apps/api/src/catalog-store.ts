import { randomUUID } from "node:crypto";
import {
  DEFAULT_FAMILY_ID,
  afterCursor,
  axisIso,
  claimIfMatch,
  compareLaunchOrder,
  cursorFor,
  familyFrom,
  inAxisWindow,
  isGreyed,
  lodAssetId,
  matchesClassPredicate,
  summaryFlags,
  type AnimationBeatType,
  type ClassFilter,
  type CursorPayload,
  type ExternalIdSystem,
  type LaunchClass,
  type LaunchStatus,
  type NetPrecision,
  type PayloadDestination,
  type RecoveryMethod,
  type RecoveryOutcome,
  type SourceKind,
  type SummaryCreatedBy,
} from "./launch-logic.js";

export type ExtraBeat = {
  t: number;
  type: string;
  stage_ids?: string[];
  notes?: string;
};

export type StoredLaunch = {
  id: string;
  publicId: string;
  cosparSeries: string | null;
  class: LaunchClass;
  status: LaunchStatus;
  featured: boolean;
  net: Date;
  netPrecision: NetPrecision;
  updatedAt: Date;
  vehicleConfigId: string | null;
  name: string;
  mergedInto: string | null;
};

export type StoredStage = {
  id: string;
  launchId: string;
  stageTemplateId: string;
  serial: string | null;
  outcome: string | null;
  sortOrder: number;
};

export type StoredPayload = {
  id: string;
  launchId: string;
  name: string;
  count: number;
  kind: string | null;
  operator: string | null;
  destination: PayloadDestination;
  isPrimary: boolean;
  sortOrder: number;
};

export type StoredRecovery = {
  id: string;
  launchId: string;
  launchStageId: string | null;
  attempted: boolean;
  method: RecoveryMethod;
  location: string | null;
  outcome: RecoveryOutcome;
};

export type StoredSource = {
  id: string;
  launchId: string;
  url: string;
  title: string;
  kind: SourceKind;
  publishedAt: Date | null;
  retrievedAt: Date | null;
  weight: number;
};

export type StoredSummary = {
  id: string;
  launchId: string;
  body: string;
  bodyLong: string | null;
  promptTag: string | null;
  model: string | null;
  promptHash: string | null;
  inputHash: string | null;
  createdAt: Date;
  createdBy: SummaryCreatedBy;
  needsReview: boolean;
  isCurrent: boolean;
};

export type StoredExternalId = {
  id: string;
  launchId: string;
  system: ExternalIdSystem;
  value: string;
};

export type StoredBinding = {
  launchId: string;
  familyId: string;
  configId: string;
  assetOverride: string | null;
  omittedBeats: string[];
  extraBeats: ExtraBeat[];
};

export type StoredVehicle = {
  id: string;
  familyId: string;
  displayName: string;
  updatedAt: Date | null;
};

export type StoredConfig = {
  id: string;
  vehicleId: string;
  slug: string;
  displayName: string;
  updatedAt: Date | null;
};

export type StoredTemplate = {
  id: string;
  vehicleConfigId: string;
  key: string;
  role: string;
  count: number;
  recoverable: boolean;
  drawOrder: number;
};

export type StoredMerge = {
  id: string;
  loserId: string;
  survivorId: string;
  loserPublicId: string;
  mergedAt: Date;
  note: string | null;
};

export type LaunchJson = {
  id: string;
  public_id: string;
  cospar_series: string | null;
  class: LaunchClass;
  status: LaunchStatus;
  featured: boolean;
  net: string;
  net_precision: NetPrecision;
  updated_at: string;
  vehicle_config_id: string | null;
  name: string;
  merged_into: string | null;
};

export type ExternalIdJson = {
  id: string;
  launch_id: string;
  system: ExternalIdSystem;
  value: string;
};

export type StageJson = {
  id: string;
  launch_id: string;
  stage_template_id: string;
  serial: string | null;
  outcome: string | null;
  sort_order: number;
};

export type PayloadJson = {
  id: string;
  launch_id: string;
  name: string;
  count: number;
  kind: string | null;
  operator: string | null;
  destination: PayloadDestination;
  is_primary: boolean;
  sort_order: number;
};

export type RecoveryJson = {
  id: string;
  launch_id: string;
  launch_stage_id: string | null;
  attempted: boolean;
  method: RecoveryMethod;
  location: string | null;
  outcome: RecoveryOutcome;
};

export type SourceJson = {
  id: string;
  launch_id: string;
  url: string;
  title: string;
  kind: SourceKind;
  published_at: string | null;
  retrieved_at: string | null;
  weight: number;
};

export type SummaryJson = {
  id: string;
  launch_id: string;
  body: string;
  body_long: string | null;
  prompt_tag: string | null;
  model: string | null;
  prompt_hash: string | null;
  input_hash: string | null;
  created_at: string;
  created_by: SummaryCreatedBy;
  needs_review: boolean;
  is_current: boolean;
};

export type BindingJson = {
  launch_id: string;
  family_id: string;
  config_id: string;
  asset_override: string | null;
  omitted_beats: string[];
  extra_beats: ExtraBeat[];
};

export type IndexItem = {
  net: string;
  publicId: string;
  familyId: string;
  status: LaunchStatus;
  class: LaunchClass;
  greyed: boolean;
  featured: boolean;
};

export type TimelineCard = {
  publicId: string;
  net: string;
  netPrecision: NetPrecision;
  name: string;
  vehicleFamily: string;
  lodAssetId?: string;
  status: LaunchStatus;
  greyed: boolean;
  featured: boolean;
  hasAnimation: boolean;
  class: LaunchClass;
};

export type LaunchLookup = TimelineCard & {
  id: string;
  externalIds: ExternalIdJson[];
};

export type LaunchDetail = LaunchJson & {
  greyed: boolean;
  redirectTo?: string;
  stages?: StageJson[];
  payload_groups?: PayloadJson[];
  booster_recoveries?: RecoveryJson[];
  external_ids?: ExternalIdJson[];
};

export type VisualJoin = {
  familyId: string;
  configId?: string;
  binding: BindingJson | null;
  recoveries: RecoveryJson[];
};

export type VehicleConfigJson = {
  id: string;
  vehicle_id: string;
  slug: string;
  display_name: string;
  updated_at?: string;
};

export type StageTemplateJson = {
  id: string;
  vehicle_config_id: string;
  key: string;
  role: string;
  count: number;
  recoverable: boolean;
  draw_order: number;
};

export type VehicleFamilySummary = {
  id: string;
  family_id: string;
  display_name: string;
  updated_at?: string;
  configs: VehicleConfigJson[];
};

export type VehicleFamilyDetail = {
  id: string;
  family_id: string;
  display_name: string;
  updated_at?: string;
  configs: Array<VehicleConfigJson & { stage_templates: StageTemplateJson[] }>;
};

export type ExternalIdDraft = { system: ExternalIdSystem; value: string };
export type StageDraft = {
  stage_template_id?: string | null;
  stage_key?: string | null;
  serial?: string | null;
  outcome?: string | null;
  sort_order: number;
};
export type PayloadDraft = {
  name: string;
  count: number;
  kind?: string | null;
  operator?: string | null;
  destination: PayloadDestination;
  is_primary: boolean;
  sort_order: number;
};
export type RecoveryDraft = {
  stage_key?: string | null;
  attempted: boolean;
  method: RecoveryMethod;
  location?: string | null;
  outcome: RecoveryOutcome;
};
export type SourceDraft = {
  url: string;
  title: string;
  kind: SourceKind;
  published_at?: string | null;
  retrieved_at?: string | null;
  weight: number;
};
export type SummaryDraft = {
  body: string;
  body_long?: string | null;
  prompt_tag?: string | null;
  model?: string | null;
  prompt_hash?: string | null;
  input_hash?: string | null;
  created_by: SummaryCreatedBy;
  needs_review?: boolean;
  is_current?: boolean;
};
export type VisualDraft = {
  family_id: string;
  config_id: string;
  asset_override?: string | null;
  omitted_beats?: AnimationBeatType[];
  extra_beats?: ExtraBeat[];
};

export type LaunchDraft = {
  public_id: string;
  cospar_series?: string | null;
  class: LaunchClass;
  status: LaunchStatus;
  featured?: boolean;
  net: string;
  net_precision: NetPrecision;
  name: string;
  vehicle_config_id?: string | null;
  vehicle_family_id?: string | null;
  vehicle_config_slug?: string | null;
  external_ids?: ExternalIdDraft[];
  stages?: StageDraft[];
  payload_groups?: PayloadDraft[];
  booster_recoveries?: RecoveryDraft[];
  sources?: SourceDraft[];
  summary?: SummaryDraft;
  visual?: VisualDraft;
};

export type LaunchPatch = Partial<Omit<LaunchDraft, "public_id">> & {
  public_id?: never;
};

export type CardQuery = {
  filter: ClassFilter;
  from?: Date;
  to?: Date;
  cursor?: CursorPayload;
  limit: number;
  now: Date;
};

export type LaunchListQuery = {
  from?: Date;
  to?: Date;
  updatedSince?: Date;
  status?: LaunchStatus;
  q?: string;
  vehicleFamily?: string;
  featured?: boolean;
  cursor?: CursorPayload;
  limit: number;
  now: Date;
};

export type CatalogError =
  | { error: "not_found" }
  | { error: "conflict" }
  | { error: "precondition_failed" }
  | { error: "bad_request"; message?: string };

export type CatalogStore = {
  listIndex(filter: ClassFilter, now: Date): Promise<{ items: IndexItem[]; maxUpdatedAt: Date | null }>;
  listCards(query: CardQuery): Promise<{ items: TimelineCard[]; nextCursor?: string; lastAxisNet?: Date }>;
  listLaunches(query: LaunchListQuery): Promise<{ items: LaunchLookup[]; nextCursor?: string }>;
  findByExternal(system: ExternalIdSystem, value: string, now: Date): Promise<LaunchLookup | null>;
  getLaunchDetail(id: string, now: Date): Promise<LaunchDetail | null>;
  getSources(id: string): Promise<SourceJson[] | null>;
  getSummary(id: string): Promise<{ summary: SummaryJson | null; pendingReview: boolean } | null>;
  getVisual(id: string): Promise<VisualJoin | null>;
  listVehicles(): Promise<VehicleFamilySummary[]>;
  getVehicleFamily(familyId: string): Promise<VehicleFamilyDetail | null>;
  upsertLaunch(
    draft: LaunchDraft,
    opts: { overwrite: boolean; now: Date },
  ): Promise<{ ok: true; launch: LaunchJson } | CatalogError>;
  patchLaunch(
    id: string,
    patch: LaunchPatch,
    ifMatch: string | undefined,
    now: Date,
  ): Promise<{ ok: true; launch: LaunchJson } | CatalogError>;
  patchVisual(
    id: string,
    draft: VisualDraft,
    ifMatch: string | undefined,
    now: Date,
  ): Promise<{ ok: true; binding: BindingJson } | CatalogError>;
  putSources(id: string, items: SourceDraft[]): Promise<{ ok: true; items: SourceJson[] } | CatalogError>;
  putSummary(id: string, draft: SummaryDraft, now: Date): Promise<{ ok: true; summary: SummaryJson } | CatalogError>;
  approveSummary(
    launchId: string,
    summaryId: string,
  ): Promise<{ ok: true; summary: SummaryJson } | CatalogError>;
  mergeLaunches(
    survivorId: string,
    loserId: string,
    note: string | null,
    now: Date,
  ): Promise<{ ok: true; detail: LaunchDetail } | CatalogError>;
};

export function launchToJson(row: StoredLaunch): LaunchJson {
  return {
    id: row.id,
    public_id: row.publicId,
    cospar_series: row.cosparSeries,
    class: row.class,
    status: row.status,
    featured: row.featured,
    net: row.net.toISOString(),
    net_precision: row.netPrecision,
    updated_at: row.updatedAt.toISOString(),
    vehicle_config_id: row.vehicleConfigId,
    name: row.name,
    merged_into: row.mergedInto,
  };
}

export function sourceToJson(row: StoredSource): SourceJson {
  return {
    id: row.id,
    launch_id: row.launchId,
    url: row.url,
    title: row.title,
    kind: row.kind,
    published_at: row.publishedAt ? row.publishedAt.toISOString() : null,
    retrieved_at: row.retrievedAt ? row.retrievedAt.toISOString() : null,
    weight: row.weight,
  };
}

export function summaryToJson(row: StoredSummary): SummaryJson {
  return {
    id: row.id,
    launch_id: row.launchId,
    body: row.body,
    body_long: row.bodyLong,
    prompt_tag: row.promptTag,
    model: row.model,
    prompt_hash: row.promptHash,
    input_hash: row.inputHash,
    created_at: row.createdAt.toISOString(),
    created_by: row.createdBy,
    needs_review: row.needsReview,
    is_current: row.isCurrent,
  };
}

export function bindingToJson(row: StoredBinding): BindingJson {
  return {
    launch_id: row.launchId,
    family_id: row.familyId,
    config_id: row.configId,
    asset_override: row.assetOverride,
    omitted_beats: [...row.omittedBeats],
    extra_beats: row.extraBeats.map((b) => ({ ...b })),
  };
}

export function recoveryToJson(row: StoredRecovery): RecoveryJson {
  return {
    id: row.id,
    launch_id: row.launchId,
    launch_stage_id: row.launchStageId,
    attempted: row.attempted,
    method: row.method,
    location: row.location,
    outcome: row.outcome,
  };
}

export function externalToJson(row: StoredExternalId): ExternalIdJson {
  return {
    id: row.id,
    launch_id: row.launchId,
    system: row.system,
    value: row.value,
  };
}

export function stageToJson(row: StoredStage): StageJson {
  return {
    id: row.id,
    launch_id: row.launchId,
    stage_template_id: row.stageTemplateId,
    serial: row.serial,
    outcome: row.outcome,
    sort_order: row.sortOrder,
  };
}

export function payloadToJson(row: StoredPayload): PayloadJson {
  return {
    id: row.id,
    launch_id: row.launchId,
    name: row.name,
    count: row.count,
    kind: row.kind,
    operator: row.operator,
    destination: row.destination,
    is_primary: row.isPrimary,
    sort_order: row.sortOrder,
  };
}

export type SeedLaunchInput = {
  id?: string;
  publicId: string;
  cosparSeries?: string | null;
  class?: LaunchClass;
  status?: LaunchStatus;
  featured?: boolean;
  net: Date;
  netPrecision?: NetPrecision;
  updatedAt?: Date;
  vehicleConfigId?: string | null;
  name: string;
  familyId?: string;
  lodAssetId?: string;
  externalIds?: Array<{ system: ExternalIdSystem; value: string }>;
};

export type MemoryCatalogStore = CatalogStore & {
  seedLaunch(input: SeedLaunchInput): StoredLaunch;
  seedVehicle(input: {
    familyId: string;
    displayName: string;
    configs?: Array<{
      slug: string;
      displayName: string;
      templates?: Array<{
        key: string;
        role: string;
        count?: number;
        recoverable?: boolean;
        drawOrder?: number;
      }>;
    }>;
  }): StoredVehicle;
};

type MemoryState = {
  launches: Map<string, StoredLaunch>;
  byPublicId: Map<string, string>;
  stages: StoredStage[];
  payloads: StoredPayload[];
  recoveries: StoredRecovery[];
  sources: StoredSource[];
  summaries: StoredSummary[];
  externalIds: StoredExternalId[];
  bindings: Map<string, StoredBinding>;
  vehicles: Map<string, StoredVehicle>;
  configs: Map<string, StoredConfig>;
  templates: Map<string, StoredTemplate>;
  merges: StoredMerge[];
};

function emptyState(): MemoryState {
  return {
    launches: new Map(),
    byPublicId: new Map(),
    stages: [],
    payloads: [],
    recoveries: [],
    sources: [],
    summaries: [],
    externalIds: [],
    bindings: new Map(),
    vehicles: new Map(),
    configs: new Map(),
    templates: new Map(),
    merges: [],
  };
}

function withLaunchLock<T>(locks: Map<string, Promise<void>>, id: string, fn: () => T | Promise<T>): Promise<T> {
  const prev = locks.get(id) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  locks.set(id, prev.then(() => gate));
  return prev.then(async () => {
    try {
      return await fn();
    } finally {
      release();
    }
  });
}

export function createMemoryCatalogStore(): MemoryCatalogStore {
  const s = emptyState();
  const patchLocks = new Map<string, Promise<void>>();

  function findLaunch(id: string): StoredLaunch | null {
    const byId = s.launches.get(id);
    if (byId) return byId;
    const mapped = s.byPublicId.get(id);
    return mapped ? (s.launches.get(mapped) ?? null) : null;
  }

  function resolveRead(id: string): { launch: StoredLaunch; redirectTo?: string } | null {
    const row = findLaunch(id);
    if (!row) return null;
    if (!row.mergedInto) return { launch: row };
    const survivor = s.launches.get(row.mergedInto);
    if (!survivor) return { launch: row };
    return { launch: survivor, redirectTo: survivor.publicId };
  }

  function resolveWrite(id: string): { launch: StoredLaunch } | CatalogError {
    const row = findLaunch(id);
    if (!row) return { error: "not_found" };
    if (row.mergedInto) return { error: "conflict" };
    return { launch: row };
  }

  function familyOf(launch: StoredLaunch): { familyId: string; lod?: string } {
    const binding = s.bindings.get(launch.id);
    let vehicleFamily: string | undefined;
    if (launch.vehicleConfigId) {
      const cfg = s.configs.get(launch.vehicleConfigId);
      if (cfg) {
        const veh = s.vehicles.get(cfg.vehicleId);
        vehicleFamily = veh?.familyId;
      }
    }
    const familyId = familyFrom(binding?.familyId, vehicleFamily);
    return { familyId, lod: lodAssetId(binding?.assetOverride, familyId) };
  }

  function cardOf(launch: StoredLaunch, now: Date): TimelineCard {
    const { familyId, lod } = familyOf(launch);
    const greyed = isGreyedLocal(launch, now);
    const card: TimelineCard = {
      publicId: launch.publicId,
      net: axisIso(launch),
      netPrecision: launch.netPrecision,
      name: launch.name,
      vehicleFamily: familyId,
      status: launch.status,
      greyed,
      featured: launch.featured,
      hasAnimation: !greyed,
      class: launch.class,
    };
    if (lod) card.lodAssetId = lod;
    return card;
  }

  function isGreyedLocal(launch: StoredLaunch, now: Date): boolean {
    return isGreyed(launch.status, launch.net, now);
  }

  function lookupOf(launch: StoredLaunch, now: Date): LaunchLookup {
    return {
      ...cardOf(launch, now),
      id: launch.id,
      externalIds: s.externalIds.filter((e) => e.launchId === launch.id).map(externalToJson),
    };
  }

  function activeLaunches(): StoredLaunch[] {
    return [...s.launches.values()].filter((row) => !row.mergedInto);
  }

  function detailOf(launch: StoredLaunch, now: Date, redirectTo?: string): LaunchDetail {
    const detail: LaunchDetail = {
      ...launchToJson(launch),
      greyed: isGreyedLocal(launch, now),
      stages: s.stages.filter((r) => r.launchId === launch.id).sort((a, b) => a.sortOrder - b.sortOrder).map(stageToJson),
      payload_groups: s.payloads
        .filter((r) => r.launchId === launch.id)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map(payloadToJson),
      booster_recoveries: s.recoveries.filter((r) => r.launchId === launch.id).map(recoveryToJson),
      external_ids: s.externalIds.filter((r) => r.launchId === launch.id).map(externalToJson),
    };
    if (redirectTo) detail.redirectTo = redirectTo;
    return detail;
  }

  function resolveConfigId(draft: { vehicle_config_id?: string | null; vehicle_config_slug?: string | null }): string | null {
    if (draft.vehicle_config_id) return s.configs.has(draft.vehicle_config_id) ? draft.vehicle_config_id : draft.vehicle_config_id;
    if (draft.vehicle_config_slug) {
      for (const cfg of s.configs.values()) {
        if (cfg.slug === draft.vehicle_config_slug) return cfg.id;
      }
    }
    return null;
  }

  function applyExternalIds(launchId: string, items: ExternalIdDraft[], replace: boolean): CatalogError | null {
    if (replace) {
      s.externalIds = s.externalIds.filter((e) => e.launchId !== launchId);
    }
    for (const item of items) {
      const existing = s.externalIds.find((e) => e.system === item.system && e.value === item.value);
      if (existing && existing.launchId !== launchId) return { error: "conflict" };
      if (existing) continue;
      s.externalIds.push({
        id: randomUUID(),
        launchId,
        system: item.system,
        value: item.value,
      });
    }
    return null;
  }

  function applyStages(launch: StoredLaunch, items: StageDraft[]): void {
    s.stages = s.stages.filter((r) => r.launchId !== launch.id);
    for (const item of items) {
      let templateId = item.stage_template_id ?? null;
      if (!templateId && item.stage_key && launch.vehicleConfigId) {
        for (const tpl of s.templates.values()) {
          if (tpl.vehicleConfigId === launch.vehicleConfigId && tpl.key === item.stage_key) {
            templateId = tpl.id;
            break;
          }
        }
      }
      if (!templateId) continue;
      s.stages.push({
        id: randomUUID(),
        launchId: launch.id,
        stageTemplateId: templateId,
        serial: item.serial ?? null,
        outcome: item.outcome ?? null,
        sortOrder: item.sort_order,
      });
    }
  }

  function applyPayloads(launchId: string, items: PayloadDraft[]): void {
    s.payloads = s.payloads.filter((r) => r.launchId !== launchId);
    for (const item of items) {
      s.payloads.push({
        id: randomUUID(),
        launchId,
        name: item.name,
        count: item.count,
        kind: item.kind ?? null,
        operator: item.operator ?? null,
        destination: item.destination,
        isPrimary: item.is_primary,
        sortOrder: item.sort_order,
      });
    }
  }

  function applyRecoveries(launch: StoredLaunch, items: RecoveryDraft[]): void {
    s.recoveries = s.recoveries.filter((r) => r.launchId !== launch.id);
    for (const item of items) {
      let stageId: string | null = null;
      if (item.stage_key && launch.vehicleConfigId) {
        let templateId: string | undefined;
        for (const tpl of s.templates.values()) {
          if (tpl.vehicleConfigId === launch.vehicleConfigId && tpl.key === item.stage_key) {
            templateId = tpl.id;
            break;
          }
        }
        if (templateId) {
          const stage = s.stages.find((st) => st.launchId === launch.id && st.stageTemplateId === templateId);
          stageId = stage?.id ?? null;
        }
      }
      s.recoveries.push({
        id: randomUUID(),
        launchId: launch.id,
        launchStageId: stageId,
        attempted: item.attempted,
        method: item.method,
        location: item.location ?? null,
        outcome: item.outcome,
      });
    }
  }

  function applySources(launchId: string, items: SourceDraft[], replace: boolean): void {
    if (replace) {
      s.sources = s.sources.filter((r) => r.launchId !== launchId);
    }
    for (const item of items) {
      const existing = s.sources.find((r) => r.launchId === launchId && r.url === item.url);
      if (existing) {
        existing.title = item.title;
        existing.kind = item.kind;
        existing.publishedAt = item.published_at ? new Date(item.published_at) : null;
        existing.retrievedAt = item.retrieved_at ? new Date(item.retrieved_at) : null;
        existing.weight = item.weight;
        continue;
      }
      s.sources.push({
        id: randomUUID(),
        launchId,
        url: item.url,
        title: item.title,
        kind: item.kind,
        publishedAt: item.published_at ? new Date(item.published_at) : null,
        retrievedAt: item.retrieved_at ? new Date(item.retrieved_at) : null,
        weight: item.weight,
      });
    }
  }

  function applySummary(launch: StoredLaunch, draft: SummaryDraft, now: Date): StoredSummary {
    const flags = summaryFlags(launch.status, draft);
    if (flags.isCurrent) {
      for (const row of s.summaries) {
        if (row.launchId === launch.id && row.isCurrent) row.isCurrent = false;
      }
    }
    const row: StoredSummary = {
      id: randomUUID(),
      launchId: launch.id,
      body: draft.body,
      bodyLong: draft.body_long ?? null,
      promptTag: draft.prompt_tag ?? null,
      model: draft.model ?? null,
      promptHash: draft.prompt_hash ?? null,
      inputHash: draft.input_hash ?? null,
      createdAt: now,
      createdBy: draft.created_by,
      needsReview: flags.needsReview,
      isCurrent: flags.isCurrent,
    };
    s.summaries.push(row);
    return row;
  }

  function applyVisual(launchId: string, draft: VisualDraft): StoredBinding {
    const row: StoredBinding = {
      launchId,
      familyId: draft.family_id,
      configId: draft.config_id,
      assetOverride: draft.asset_override ?? null,
      omittedBeats: draft.omitted_beats ? [...draft.omitted_beats] : [],
      extraBeats: draft.extra_beats ? draft.extra_beats.map((b) => ({ ...b })) : [],
    };
    s.bindings.set(launchId, row);
    return row;
  }

  function applyChildren(launch: StoredLaunch, draft: LaunchDraft | LaunchPatch, overwrite: boolean): CatalogError | null {
    if (draft.external_ids) {
      const err = applyExternalIds(launch.id, draft.external_ids, overwrite);
      if (err) return err;
    }
    if (draft.stages) applyStages(launch, draft.stages);
    if (draft.payload_groups) applyPayloads(launch.id, draft.payload_groups);
    if (draft.booster_recoveries) applyRecoveries(launch, draft.booster_recoveries);
    if (draft.sources) applySources(launch.id, draft.sources, overwrite);
    if (draft.summary) applySummary(launch, draft.summary, launch.updatedAt);
    if (draft.visual) {
      applyVisual(launch.id, draft.visual);
    } else if (draft.vehicle_family_id) {
      applyVisual(launch.id, {
        family_id: draft.vehicle_family_id,
        config_id: draft.vehicle_config_slug ?? draft.vehicle_family_id,
      });
    }
    return null;
  }

  function findByPublicOrExternal(draft: LaunchDraft): StoredLaunch | null {
    const byPid = s.byPublicId.get(draft.public_id);
    if (byPid) return s.launches.get(byPid) ?? null;
    if (draft.external_ids) {
      for (const ext of draft.external_ids) {
        const hit = s.externalIds.find((e) => e.system === ext.system && e.value === ext.value);
        if (hit) return s.launches.get(hit.launchId) ?? null;
      }
    }
    return null;
  }

  return {
    seedLaunch(input) {
      const id = input.id ?? randomUUID();
      const row: StoredLaunch = {
        id,
        publicId: input.publicId,
        cosparSeries: input.cosparSeries ?? null,
        class: input.class ?? "orbital",
        status: input.status ?? "success",
        featured: input.featured ?? false,
        net: input.net,
        netPrecision: input.netPrecision ?? "second",
        updatedAt: input.updatedAt ?? input.net,
        vehicleConfigId: input.vehicleConfigId ?? null,
        name: input.name,
        mergedInto: null,
      };
      s.launches.set(id, row);
      s.byPublicId.set(row.publicId, id);
      if (input.familyId) {
        applyVisual(id, {
          family_id: input.familyId,
          config_id: input.familyId,
          asset_override: input.lodAssetId ?? null,
        });
      }
      if (input.externalIds) {
        applyExternalIds(id, input.externalIds, false);
      }
      return row;
    },
    seedVehicle(input) {
      const vehicle: StoredVehicle = {
        id: randomUUID(),
        familyId: input.familyId,
        displayName: input.displayName,
        updatedAt: null,
      };
      s.vehicles.set(vehicle.id, vehicle);
      for (const cfg of input.configs ?? []) {
        const config: StoredConfig = {
          id: randomUUID(),
          vehicleId: vehicle.id,
          slug: cfg.slug,
          displayName: cfg.displayName,
          updatedAt: null,
        };
        s.configs.set(config.id, config);
        for (const [i, tpl] of (cfg.templates ?? []).entries()) {
          const row: StoredTemplate = {
            id: randomUUID(),
            vehicleConfigId: config.id,
            key: tpl.key,
            role: tpl.role,
            count: tpl.count ?? 1,
            recoverable: tpl.recoverable ?? false,
            drawOrder: tpl.drawOrder ?? i,
          };
          s.templates.set(row.id, row);
        }
      }
      return vehicle;
    },

    async listIndex(filter, now) {
      const rows = activeLaunches()
        .filter((row) => matchesClassPredicate(row, filter))
        .sort(compareLaunchOrder);
      let maxUpdatedAt: Date | null = null;
      const items: IndexItem[] = rows.map((row) => {
        if (!maxUpdatedAt || row.updatedAt > maxUpdatedAt) maxUpdatedAt = row.updatedAt;
        const { familyId } = familyOf(row);
        return {
          net: axisIso(row),
          publicId: row.publicId,
          familyId,
          status: row.status,
          class: row.class,
          greyed: isGreyedLocal(row, now),
          featured: row.featured,
        };
      });
      return { items, maxUpdatedAt };
    },

    async listCards(query) {
      let rows = activeLaunches().filter((row) => matchesClassPredicate(row, query.filter));
      rows = rows.filter((row) => inAxisWindow(row, query.from, query.to));
      const lastAxis = rows.length ? rows.slice().sort(compareLaunchOrder)[rows.length - 1] : undefined;
      if (query.cursor) rows = rows.filter((row) => afterCursor(row, query.cursor!));
      rows.sort(compareLaunchOrder);
      const page = rows.slice(0, query.limit + 1);
      const extra = page.length > query.limit;
      const items = (extra ? page.slice(0, query.limit) : page).map((row) => cardOf(row, query.now));
      const lastRow = extra ? page[query.limit - 1] : undefined;
      return {
        items,
        nextCursor: lastRow ? cursorFor(lastRow.net, lastRow.netPrecision, lastRow.publicId) : undefined,
        lastAxisNet: lastAxis ? new Date(axisIso(lastAxis)) : undefined,
      };
    },

    async listLaunches(query) {
      let rows = activeLaunches();
      rows = rows.filter((row) => inAxisWindow(row, query.from, query.to));
      if (query.updatedSince) rows = rows.filter((row) => row.updatedAt >= query.updatedSince!);
      if (query.status) rows = rows.filter((row) => row.status === query.status);
      if (query.featured !== undefined) rows = rows.filter((row) => row.featured === query.featured);
      if (query.q) {
        const needle = query.q.toLowerCase();
        rows = rows.filter((row) => row.name.toLowerCase().includes(needle));
      }
      if (query.vehicleFamily) {
        rows = rows.filter((row) => familyOf(row).familyId === query.vehicleFamily);
      }
      if (query.cursor) rows = rows.filter((row) => afterCursor(row, query.cursor!));
      rows.sort(compareLaunchOrder);
      const page = rows.slice(0, query.limit + 1);
      const extra = page.length > query.limit;
      const kept = extra ? page.slice(0, query.limit) : page;
      const lastRow = extra ? kept[kept.length - 1] : undefined;
      return {
        items: kept.map((row) => lookupOf(row, query.now)),
        nextCursor: lastRow ? cursorFor(lastRow.net, lastRow.netPrecision, lastRow.publicId) : undefined,
      };
    },

    async findByExternal(system, value, now) {
      const hit = s.externalIds.find((e) => e.system === system && e.value === value);
      if (!hit) return null;
      const launch = s.launches.get(hit.launchId);
      if (!launch) return null;
      const resolved = launch.mergedInto ? s.launches.get(launch.mergedInto) ?? launch : launch;
      return lookupOf(resolved, now);
    },

    async getLaunchDetail(id, now) {
      const resolved = resolveRead(id);
      if (!resolved) return null;
      return detailOf(resolved.launch, now, resolved.redirectTo);
    },

    async getSources(id) {
      const resolved = resolveRead(id);
      if (!resolved) return null;
      return s.sources
        .filter((r) => r.launchId === resolved.launch.id)
        .sort((a, b) => b.weight - a.weight || a.url.localeCompare(b.url))
        .map(sourceToJson);
    },

    async getSummary(id) {
      const resolved = resolveRead(id);
      if (!resolved) return null;
      const rows = s.summaries.filter((r) => r.launchId === resolved.launch.id);
      const current = rows.find((r) => r.isCurrent) ?? null;
      const pendingReview = rows.some(
        (r) => r.needsReview && (!current || r.createdAt > current.createdAt),
      );
      return { summary: current ? summaryToJson(current) : null, pendingReview };
    },

    async getVisual(id) {
      const resolved = resolveRead(id);
      if (!resolved) return null;
      const binding = s.bindings.get(resolved.launch.id) ?? null;
      const { familyId } = familyOf(resolved.launch);
      return {
        familyId,
        configId: binding?.configId,
        binding: binding ? bindingToJson(binding) : null,
        recoveries: s.recoveries.filter((r) => r.launchId === resolved.launch.id).map(recoveryToJson),
      };
    },

    async listVehicles() {
      return [...s.vehicles.values()].map((veh) => ({
        id: veh.id,
        family_id: veh.familyId,
        display_name: veh.displayName,
        ...(veh.updatedAt ? { updated_at: veh.updatedAt.toISOString() } : {}),
        configs: [...s.configs.values()]
          .filter((c) => c.vehicleId === veh.id)
          .map((c) => ({
            id: c.id,
            vehicle_id: c.vehicleId,
            slug: c.slug,
            display_name: c.displayName,
            ...(c.updatedAt ? { updated_at: c.updatedAt.toISOString() } : {}),
          })),
      }));
    },

    async getVehicleFamily(familyId) {
      const veh = [...s.vehicles.values()].find((v) => v.familyId === familyId);
      if (!veh) return null;
      return {
        id: veh.id,
        family_id: veh.familyId,
        display_name: veh.displayName,
        ...(veh.updatedAt ? { updated_at: veh.updatedAt.toISOString() } : {}),
        configs: [...s.configs.values()]
          .filter((c) => c.vehicleId === veh.id)
          .map((c) => ({
            id: c.id,
            vehicle_id: c.vehicleId,
            slug: c.slug,
            display_name: c.displayName,
            ...(c.updatedAt ? { updated_at: c.updatedAt.toISOString() } : {}),
            stage_templates: [...s.templates.values()]
              .filter((t) => t.vehicleConfigId === c.id)
              .sort((a, b) => a.drawOrder - b.drawOrder)
              .map((t) => ({
                id: t.id,
                vehicle_config_id: t.vehicleConfigId,
                key: t.key,
                role: t.role,
                count: t.count,
                recoverable: t.recoverable,
                draw_order: t.drawOrder,
              })),
          })),
      };
    },

    async upsertLaunch(draft, opts) {
      let launch = findByPublicOrExternal(draft);
      if (launch?.mergedInto) return { error: "conflict" };
      const configId = resolveConfigId(draft) ?? draft.vehicle_config_id ?? null;
      if (!launch) {
        const id = randomUUID();
        launch = {
          id,
          publicId: draft.public_id,
          cosparSeries: draft.cospar_series ?? null,
          class: draft.class,
          status: draft.status,
          featured: draft.featured ?? false,
          net: new Date(draft.net),
          netPrecision: draft.net_precision,
          updatedAt: opts.now,
          vehicleConfigId: configId,
          name: draft.name,
          mergedInto: null,
        };
        s.launches.set(id, launch);
        s.byPublicId.set(launch.publicId, id);
      } else {
        if (opts.overwrite || launch.publicId === draft.public_id) {
          launch.cosparSeries = draft.cospar_series ?? launch.cosparSeries;
          launch.class = draft.class;
          launch.status = draft.status;
          if (draft.featured !== undefined) launch.featured = draft.featured;
          launch.net = new Date(draft.net);
          launch.netPrecision = draft.net_precision;
          launch.name = draft.name;
          if (configId !== null || draft.vehicle_config_id === null) launch.vehicleConfigId = configId;
          launch.updatedAt = opts.now;
        }
      }
      const err = applyChildren(launch, draft, opts.overwrite);
      if (err) return err;
      return { ok: true, launch: launchToJson(launch) };
    },

    async patchLaunch(id, patch, ifMatch, now) {
      const resolved = resolveWrite(id);
      if ("error" in resolved) return resolved;
      return withLaunchLock(patchLocks, resolved.launch.id, () => {
        const live = resolveWrite(id);
        if ("error" in live) return live;
        const claimed = claimIfMatch(live.launch.updatedAt, ifMatch);
        if (!claimed.ok) return { error: claimed.error };
        const launch = live.launch;
        const previous = launch.updatedAt;
        launch.updatedAt = now;
        if (patch.cospar_series !== undefined) launch.cosparSeries = patch.cospar_series;
        if (patch.class !== undefined) launch.class = patch.class;
        if (patch.status !== undefined) launch.status = patch.status;
        if (patch.featured !== undefined) launch.featured = patch.featured;
        if (patch.net !== undefined) launch.net = new Date(patch.net);
        if (patch.net_precision !== undefined) launch.netPrecision = patch.net_precision;
        if (patch.name !== undefined) launch.name = patch.name;
        if (patch.vehicle_config_id !== undefined) launch.vehicleConfigId = patch.vehicle_config_id;
        if (patch.vehicle_config_slug) {
          const resolvedCfg = resolveConfigId(patch);
          if (resolvedCfg) launch.vehicleConfigId = resolvedCfg;
        }
        const err = applyChildren(launch, patch, false);
        if (err) {
          launch.updatedAt = previous;
          return err;
        }
        return { ok: true as const, launch: launchToJson(launch) };
      });
    },

    async patchVisual(id, draft, ifMatch, now) {
      const resolved = resolveWrite(id);
      if ("error" in resolved) return resolved;
      return withLaunchLock(patchLocks, resolved.launch.id, () => {
        const live = resolveWrite(id);
        if ("error" in live) return live;
        const claimed = claimIfMatch(live.launch.updatedAt, ifMatch);
        if (!claimed.ok) return { error: claimed.error };
        live.launch.updatedAt = now;
        const binding = applyVisual(live.launch.id, draft);
        return { ok: true as const, binding: bindingToJson(binding) };
      });
    },

    async putSources(id, items) {
      const resolved = resolveWrite(id);
      if ("error" in resolved) return resolved;
      applySources(resolved.launch.id, items, false);
      return {
        ok: true,
        items: s.sources
          .filter((r) => r.launchId === resolved.launch.id)
          .sort((a, b) => b.weight - a.weight || a.url.localeCompare(b.url))
          .map(sourceToJson),
      };
    },

    async putSummary(id, draft, now) {
      const resolved = resolveWrite(id);
      if ("error" in resolved) return resolved;
      const row = applySummary(resolved.launch, draft, now);
      return { ok: true, summary: summaryToJson(row) };
    },

    async approveSummary(launchId, summaryId) {
      const resolved = resolveWrite(launchId);
      if ("error" in resolved) return resolved;
      const row = s.summaries.find((r) => r.id === summaryId && r.launchId === resolved.launch.id);
      if (!row) return { error: "not_found" };
      for (const other of s.summaries) {
        if (other.launchId === resolved.launch.id && other.isCurrent && other.id !== row.id) {
          other.isCurrent = false;
        }
      }
      row.isCurrent = true;
      row.needsReview = false;
      return { ok: true, summary: summaryToJson(row) };
    },

    async mergeLaunches(survivorId, loserId, note, now) {
      if (survivorId === loserId) return { error: "bad_request", message: "survivor and loser must differ" };
      const survivor = s.launches.get(survivorId);
      const loser = s.launches.get(loserId);
      if (!survivor || !loser) return { error: "not_found" };
      if (survivor.mergedInto || loser.mergedInto) return { error: "conflict" };

      // Survivor stays current; loser current must drop before reparent (partial unique).
      for (const row of s.summaries) {
        if (row.launchId === loser.id) row.isCurrent = false;
      }

      const reparent = <T extends { launchId: string }>(rows: T[]) => {
        for (const row of rows) {
          if (row.launchId === loser.id) row.launchId = survivor.id;
        }
      };
      reparent(s.stages);
      reparent(s.payloads);
      reparent(s.recoveries);
      reparent(s.sources);
      reparent(s.summaries);

      const loserBinding = s.bindings.get(loser.id);
      if (loserBinding && !s.bindings.has(survivor.id)) {
        s.bindings.delete(loser.id);
        loserBinding.launchId = survivor.id;
        s.bindings.set(survivor.id, loserBinding);
      } else {
        s.bindings.delete(loser.id);
      }

      const keepExt = new Set(
        s.externalIds.filter((e) => e.launchId === survivor.id).map((e) => `${e.system}:${e.value}`),
      );
      s.externalIds = s.externalIds.filter((e) => {
        if (e.launchId !== loser.id) return true;
        if (keepExt.has(`${e.system}:${e.value}`)) return false;
        e.launchId = survivor.id;
        return true;
      });

      loser.mergedInto = survivor.id;
      survivor.updatedAt = now;
      s.merges.push({
        id: randomUUID(),
        loserId: loser.id,
        survivorId: survivor.id,
        loserPublicId: loser.publicId,
        mergedAt: now,
        note,
      });
      // Merge note is an audit row; do not flip is_current.
      s.summaries.push({
        id: randomUUID(),
        launchId: survivor.id,
        body: `Merged ${loser.publicId} into ${survivor.publicId}.`,
        bodyLong: note,
        promptTag: "human",
        model: null,
        promptHash: null,
        inputHash: null,
        createdAt: now,
        createdBy: "human",
        needsReview: false,
        isCurrent: false,
      });
      return { ok: true, detail: detailOf(survivor, now, survivor.publicId) };
    },
  };
}

export { DEFAULT_FAMILY_ID };
