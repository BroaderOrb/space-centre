import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull } from "drizzle-orm";
import { getDatabaseUrl, getDb } from "./db/client.js";
import {
  boosterRecoveries,
  externalIds,
  launchMerges,
  launchStages,
  launchVisualBindings,
  launches,
  payloadGroups,
  promptInvocations,
  sources,
  stageTemplates,
  summaries,
  vehicleConfigs,
  vehicles,
  type ExtraBeat,
} from "./db/schema.js";
import {
  afterCursor,
  axisIso,
  compareLaunchOrder,
  cursorFor,
  familyFrom,
  inAxisWindow,
  isGreyed,
  lodAssetId,
  matchesClassPredicate,
  parseIfMatch,
  summaryFlags,
  type ExternalIdSystem,
} from "./launch-logic.js";
import {
  bindingToJson,
  createMemoryCatalogStore,
  externalToJson,
  launchToJson,
  payloadToJson,
  recoveryToJson,
  sourceToJson,
  stageToJson,
  summaryToJson,
  type CatalogError,
  type CatalogStore,
  type LaunchDetail,
  type LaunchDraft,
  type LaunchLookup,
  type LaunchPatch,
  type SourceDraft,
  type StoredLaunch,
  type SummaryDraft,
  type TimelineCard,
  type VisualDraft,
} from "./catalog-store.js";

type DbHandle = ReturnType<typeof getDb>;

function unavailable(): CatalogError {
  return { error: "bad_request", message: "catalog_unavailable" };
}

class CatalogTxError extends Error {
  constructor(readonly err: CatalogError) {
    super(err.error);
    this.name = "CatalogTxError";
  }
}

function isUniqueViolation(err: unknown): boolean {
  let current: unknown = err;
  for (let i = 0; i < 4 && current && typeof current === "object"; i += 1) {
    const code = (current as { code?: unknown }).code;
    if (code === "23505") return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

function asLaunch(row: typeof launches.$inferSelect): StoredLaunch {
  return {
    id: row.id,
    publicId: row.publicId,
    cosparSeries: row.cosparSeries,
    class: row.class,
    status: row.status,
    featured: row.featured,
    net: row.net,
    netPrecision: row.netPrecision,
    updatedAt: row.updatedAt,
    vehicleConfigId: row.vehicleConfigId,
    name: row.name,
    mergedInto: row.mergedInto,
  };
}

type JoinRow = {
  launch: typeof launches.$inferSelect;
  familyId: string | null;
  bindingFamilyId: string | null;
  assetOverride: string | null;
  configSlug: string | null;
};

function familyOfJoin(row: JoinRow): { familyId: string; lod?: string } {
  const familyId = familyFrom(row.bindingFamilyId, row.familyId);
  return { familyId, lod: lodAssetId(row.assetOverride, familyId) };
}

function cardFromJoin(row: JoinRow, now: Date): TimelineCard {
  const { familyId, lod } = familyOfJoin(row);
  const greyed = isGreyed(row.launch.status, row.launch.net, now);
  const card: TimelineCard = {
    publicId: row.launch.publicId,
    net: axisIso(asLaunch(row.launch)),
    netPrecision: row.launch.netPrecision,
    name: row.launch.name,
    vehicleFamily: familyId,
    status: row.launch.status,
    greyed,
    featured: row.launch.featured,
    hasAnimation: !greyed,
    class: row.launch.class,
  };
  if (lod) card.lodAssetId = lod;
  return card;
}

export function createDrizzleCatalogStore(): CatalogStore {
  function dbOrNull() {
    if (!getDatabaseUrl()) return null;
    return getDb();
  }

  async function loadJoin(where?: ReturnType<typeof and>) {
    const db = dbOrNull();
    if (!db) return [];
    const q = db
      .select({
        launch: launches,
        familyId: vehicles.familyId,
        bindingFamilyId: launchVisualBindings.familyId,
        assetOverride: launchVisualBindings.assetOverride,
        configSlug: vehicleConfigs.slug,
      })
      .from(launches)
      .leftJoin(vehicleConfigs, eq(launches.vehicleConfigId, vehicleConfigs.id))
      .leftJoin(vehicles, eq(vehicleConfigs.vehicleId, vehicles.id))
      .leftJoin(launchVisualBindings, eq(launchVisualBindings.launchId, launches.id));
    const rows = where ? await q.where(where) : await q;
    return rows as JoinRow[];
  }

  async function findLaunchRow(id: string) {
    const db = dbOrNull();
    if (!db) return null;
    const byId = await db.select().from(launches).where(eq(launches.id, id)).limit(1);
    if (byId[0]) return byId[0];
    const byPid = await db.select().from(launches).where(eq(launches.publicId, id)).limit(1);
    return byPid[0] ?? null;
  }

  async function resolveRead(id: string) {
    const row = await findLaunchRow(id);
    if (!row) return null;
    if (!row.mergedInto) return { launch: row };
    const survivor = await findLaunchRow(row.mergedInto);
    if (!survivor) return { launch: row };
    return { launch: survivor, redirectTo: survivor.publicId };
  }

  async function resolveWrite(id: string): Promise<{ launch: typeof launches.$inferSelect } | CatalogError> {
    const row = await findLaunchRow(id);
    if (!row) return { error: "not_found" };
    if (row.mergedInto) return { error: "conflict" };
    return { launch: row };
  }

  async function loadChildren(launchId: string) {
    const db = dbOrNull();
    if (!db) {
      return { stages: [], payloads: [], recoveries: [], ext: [] };
    }
    const [stageRows, payloadRows, recoveryRows, extRows] = await Promise.all([
      db.select().from(launchStages).where(eq(launchStages.launchId, launchId)),
      db.select().from(payloadGroups).where(eq(payloadGroups.launchId, launchId)),
      db.select().from(boosterRecoveries).where(eq(boosterRecoveries.launchId, launchId)),
      db.select().from(externalIds).where(eq(externalIds.launchId, launchId)),
    ]);
    return {
      stages: stageRows.map((r) =>
        stageToJson({
          id: r.id,
          launchId: r.launchId,
          stageTemplateId: r.stageTemplateId,
          serial: r.serial,
          outcome: r.outcome,
          sortOrder: r.sortOrder,
        }),
      ),
      payloads: payloadRows.map((r) =>
        payloadToJson({
          id: r.id,
          launchId: r.launchId,
          name: r.name,
          count: r.count,
          kind: r.kind,
          operator: r.operator,
          destination: r.destination,
          isPrimary: r.isPrimary,
          sortOrder: r.sortOrder,
        }),
      ),
      recoveries: recoveryRows.map((r) =>
        recoveryToJson({
          id: r.id,
          launchId: r.launchId,
          launchStageId: r.launchStageId,
          attempted: r.attempted,
          method: r.method,
          location: r.location,
          outcome: r.outcome,
        }),
      ),
      ext: extRows.map((r) =>
        externalToJson({
          id: r.id,
          launchId: r.launchId,
          system: r.system,
          value: r.value,
        }),
      ),
    };
  }

  async function detailOf(
    row: typeof launches.$inferSelect,
    now: Date,
    redirectTo?: string,
  ): Promise<LaunchDetail> {
    const kids = await loadChildren(row.id);
    const detail: LaunchDetail = {
      ...launchToJson(asLaunch(row)),
      greyed: isGreyed(row.status, row.net, now),
      stages: kids.stages,
      payload_groups: kids.payloads,
      booster_recoveries: kids.recoveries,
      external_ids: kids.ext,
    };
    if (redirectTo) detail.redirectTo = redirectTo;
    return detail;
  }

  async function resolveConfigId(draft: {
    vehicle_config_id?: string | null;
    vehicle_config_slug?: string | null;
  }): Promise<string | null> {
    const db = dbOrNull();
    if (!db) return draft.vehicle_config_id ?? null;
    if (draft.vehicle_config_id) return draft.vehicle_config_id;
    if (draft.vehicle_config_slug) {
      const rows = await db
        .select()
        .from(vehicleConfigs)
        .where(eq(vehicleConfigs.slug, draft.vehicle_config_slug))
        .limit(1);
      return rows[0]?.id ?? null;
    }
    return null;
  }

  async function applyExternalIds(
    db: DbHandle,
    launchId: string,
    items: NonNullable<LaunchDraft["external_ids"]>,
    replace: boolean,
  ): Promise<CatalogError | null> {
    if (replace) {
      await db.delete(externalIds).where(eq(externalIds.launchId, launchId));
    }
    for (const item of items) {
      const existing = await db
        .select()
        .from(externalIds)
        .where(and(eq(externalIds.system, item.system), eq(externalIds.value, item.value)))
        .limit(1);
      if (existing[0] && existing[0].launchId !== launchId) return { error: "conflict" };
      if (existing[0]) continue;
      await db.insert(externalIds).values({
        id: randomUUID(),
        launchId,
        system: item.system,
        value: item.value,
      });
    }
    return null;
  }

  async function applyStages(
    db: DbHandle,
    launch: typeof launches.$inferSelect,
    items: NonNullable<LaunchDraft["stages"]>,
  ) {
    await db.delete(launchStages).where(eq(launchStages.launchId, launch.id));
    for (const item of items) {
      let templateId = item.stage_template_id ?? null;
      if (!templateId && item.stage_key && launch.vehicleConfigId) {
        const tpls = await db
          .select()
          .from(stageTemplates)
          .where(
            and(eq(stageTemplates.vehicleConfigId, launch.vehicleConfigId), eq(stageTemplates.key, item.stage_key)),
          )
          .limit(1);
        templateId = tpls[0]?.id ?? null;
      }
      if (!templateId) continue;
      await db.insert(launchStages).values({
        id: randomUUID(),
        launchId: launch.id,
        stageTemplateId: templateId,
        serial: item.serial ?? null,
        outcome: item.outcome ?? null,
        sortOrder: item.sort_order,
      });
    }
  }

  async function applyPayloads(
    db: DbHandle,
    launchId: string,
    items: NonNullable<LaunchDraft["payload_groups"]>,
  ) {
    await db.delete(payloadGroups).where(eq(payloadGroups.launchId, launchId));
    for (const item of items) {
      await db.insert(payloadGroups).values({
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

  async function applyRecoveries(
    db: DbHandle,
    launch: typeof launches.$inferSelect,
    items: NonNullable<LaunchDraft["booster_recoveries"]>,
  ) {
    await db.delete(boosterRecoveries).where(eq(boosterRecoveries.launchId, launch.id));
    const stages = await db.select().from(launchStages).where(eq(launchStages.launchId, launch.id));
    for (const item of items) {
      let stageId: string | null = null;
      if (item.stage_key && launch.vehicleConfigId) {
        const tpls = await db
          .select()
          .from(stageTemplates)
          .where(
            and(eq(stageTemplates.vehicleConfigId, launch.vehicleConfigId), eq(stageTemplates.key, item.stage_key)),
          )
          .limit(1);
        if (tpls[0]) {
          const st = stages.find((row) => row.stageTemplateId === tpls[0]!.id);
          stageId = st?.id ?? null;
        }
      }
      await db.insert(boosterRecoveries).values({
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

  async function applySources(db: DbHandle, launchId: string, items: SourceDraft[], replace: boolean) {
    if (replace) {
      await db.delete(sources).where(eq(sources.launchId, launchId));
    }
    const existing = await db.select().from(sources).where(eq(sources.launchId, launchId));
    for (const item of items) {
      const hit = existing.find((row) => row.url === item.url);
      if (hit) {
        await db
          .update(sources)
          .set({
            title: item.title,
            kind: item.kind,
            publishedAt: item.published_at ? new Date(item.published_at) : null,
            retrievedAt: item.retrieved_at ? new Date(item.retrieved_at) : null,
            weight: item.weight,
          })
          .where(eq(sources.id, hit.id));
        continue;
      }
      await db.insert(sources).values({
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

  async function applySummary(
    db: DbHandle,
    launch: typeof launches.$inferSelect,
    draft: SummaryDraft,
    now: Date,
  ) {
    const flags = summaryFlags(launch.status, draft);
    if (flags.isCurrent) {
      await db
        .update(summaries)
        .set({ isCurrent: false })
        .where(and(eq(summaries.launchId, launch.id), eq(summaries.isCurrent, true)));
    }
    const [row] = await db
      .insert(summaries)
      .values({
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
      })
      .returning();
    if (!row) throw new Error("summary insert failed");
    return row;
  }

  async function applyVisual(db: DbHandle, launchId: string, draft: VisualDraft) {
    const values = {
      launchId,
      familyId: draft.family_id,
      configId: draft.config_id,
      assetOverride: draft.asset_override ?? null,
      omittedBeats: draft.omitted_beats ? [...draft.omitted_beats] : [],
      extraBeats: (draft.extra_beats ?? []) as ExtraBeat[],
    };
    const [row] = await db
      .insert(launchVisualBindings)
      .values(values)
      .onConflictDoUpdate({
        target: launchVisualBindings.launchId,
        set: {
          familyId: values.familyId,
          configId: values.configId,
          assetOverride: values.assetOverride,
          omittedBeats: values.omittedBeats,
          extraBeats: values.extraBeats,
        },
      })
      .returning();
    if (!row) throw new Error("visual upsert failed");
    return row;
  }

  async function applyChildren(
    db: DbHandle,
    launch: typeof launches.$inferSelect,
    draft: LaunchDraft | LaunchPatch,
    overwrite: boolean,
  ): Promise<CatalogError | null> {
    if (draft.external_ids) {
      const err = await applyExternalIds(db, launch.id, draft.external_ids, overwrite);
      if (err) return err;
    }
    if (draft.stages) await applyStages(db, launch, draft.stages);
    if (draft.payload_groups) await applyPayloads(db, launch.id, draft.payload_groups);
    if (draft.booster_recoveries) await applyRecoveries(db, launch, draft.booster_recoveries);
    if (draft.sources) await applySources(db, launch.id, draft.sources, overwrite);
    if (draft.summary) await applySummary(db, launch, draft.summary, launch.updatedAt);
    if (draft.visual) {
      await applyVisual(db, launch.id, draft.visual);
    } else if (draft.vehicle_family_id) {
      await applyVisual(db, launch.id, {
        family_id: draft.vehicle_family_id,
        config_id: draft.vehicle_config_slug ?? draft.vehicle_family_id,
      });
    }
    return null;
  }

  return {
    async listIndex(filter, now) {
      const rows = (await loadJoin(isNull(launches.mergedInto))).filter((row) =>
        matchesClassPredicate(row.launch, filter),
      );
      rows.sort((a, b) => compareLaunchOrder(asLaunch(a.launch), asLaunch(b.launch)));
      let maxUpdatedAt: Date | null = null;
      const items = rows.map((row) => {
        if (!maxUpdatedAt || row.launch.updatedAt > maxUpdatedAt) maxUpdatedAt = row.launch.updatedAt;
        return {
          net: axisIso(asLaunch(row.launch)),
          publicId: row.launch.publicId,
          familyId: familyOfJoin(row).familyId,
          status: row.launch.status,
          class: row.launch.class,
          greyed: isGreyed(row.launch.status, row.launch.net, now),
          featured: row.launch.featured,
        };
      });
      return { items, maxUpdatedAt };
    },

    async listCards(query) {
      const windowed = (await loadJoin(isNull(launches.mergedInto)))
        .filter((row) => matchesClassPredicate(row.launch, query.filter))
        .filter((row) => inAxisWindow(asLaunch(row.launch), query.from, query.to));
      windowed.sort((a, b) => compareLaunchOrder(asLaunch(a.launch), asLaunch(b.launch)));
      const lastAxis = windowed[windowed.length - 1];
      const rows = query.cursor
        ? windowed.filter((row) => afterCursor(asLaunch(row.launch), query.cursor!))
        : windowed;
      const extra = rows.length > query.limit;
      const page = extra ? rows.slice(0, query.limit) : rows;
      const last = extra ? page[page.length - 1] : undefined;
      return {
        items: page.map((row) => cardFromJoin(row, query.now)),
        nextCursor: last
          ? cursorFor(last.launch.net, last.launch.netPrecision, last.launch.publicId)
          : undefined,
        lastAxisNet: lastAxis ? new Date(axisIso(asLaunch(lastAxis.launch))) : undefined,
      };
    },

    async listLaunches(query) {
      const db = dbOrNull();
      if (!db) return { items: [] };
      const rows = (await loadJoin(isNull(launches.mergedInto)))
        .filter((row) => inAxisWindow(asLaunch(row.launch), query.from, query.to))
        .filter((row) => !query.updatedSince || row.launch.updatedAt >= query.updatedSince)
        .filter((row) => !query.status || row.launch.status === query.status)
        .filter((row) => query.featured === undefined || row.launch.featured === query.featured)
        .filter((row) => !query.q || row.launch.name.toLowerCase().includes(query.q.toLowerCase()))
        .filter((row) => !query.vehicleFamily || familyOfJoin(row).familyId === query.vehicleFamily)
        .filter((row) => !query.cursor || afterCursor(asLaunch(row.launch), query.cursor));
      rows.sort((a, b) => compareLaunchOrder(asLaunch(a.launch), asLaunch(b.launch)));
      const extra = rows.length > query.limit;
      const page = extra ? rows.slice(0, query.limit) : rows;
      const last = extra ? page[page.length - 1] : undefined;
      const items: LaunchLookup[] = [];
      for (const row of page) {
        const ext = await db.select().from(externalIds).where(eq(externalIds.launchId, row.launch.id));
        items.push({
          ...cardFromJoin(row, query.now),
          id: row.launch.id,
          externalIds: ext.map((e) =>
            externalToJson({
              id: e.id,
              launchId: e.launchId,
              system: e.system,
              value: e.value,
            }),
          ),
        });
      }
      return {
        items,
        nextCursor: last
          ? cursorFor(last.launch.net, last.launch.netPrecision, last.launch.publicId)
          : undefined,
      };
    },

    async findByExternal(system: ExternalIdSystem, value, now) {
      const db = dbOrNull();
      if (!db) return null;
      const hits = await db
        .select()
        .from(externalIds)
        .where(and(eq(externalIds.system, system), eq(externalIds.value, value)))
        .limit(1);
      if (!hits[0]) return null;
      const resolved = await resolveRead(hits[0].launchId);
      if (!resolved) return null;
      const joined = await loadJoin(eq(launches.id, resolved.launch.id));
      const row = joined[0];
      if (!row) return null;
      const ext = await db.select().from(externalIds).where(eq(externalIds.launchId, resolved.launch.id));
      return {
        ...cardFromJoin(row, now),
        id: resolved.launch.id,
        externalIds: ext.map((e) =>
          externalToJson({
            id: e.id,
            launchId: e.launchId,
            system: e.system,
            value: e.value,
          }),
        ),
      };
    },

    async getLaunchDetail(id, now) {
      const resolved = await resolveRead(id);
      if (!resolved) return null;
      return detailOf(resolved.launch, now, resolved.redirectTo);
    },

    async getSources(id) {
      const db = dbOrNull();
      if (!db) return null;
      const resolved = await resolveRead(id);
      if (!resolved) return null;
      const rows = await db.select().from(sources).where(eq(sources.launchId, resolved.launch.id));
      return rows
        .sort((a, b) => b.weight - a.weight || a.url.localeCompare(b.url))
        .map((r) =>
          sourceToJson({
            id: r.id,
            launchId: r.launchId,
            url: r.url,
            title: r.title,
            kind: r.kind,
            publishedAt: r.publishedAt,
            retrievedAt: r.retrievedAt,
            weight: r.weight,
          }),
        );
    },

    async getSummary(id) {
      const db = dbOrNull();
      if (!db) return null;
      const resolved = await resolveRead(id);
      if (!resolved) return null;
      const rows = await db.select().from(summaries).where(eq(summaries.launchId, resolved.launch.id));
      const current = rows.find((r) => r.isCurrent) ?? null;
      const pendingReview = rows.some(
        (r) => r.needsReview && (!current || r.createdAt > current.createdAt),
      );
      return {
        summary: current
          ? summaryToJson({
              id: current.id,
              launchId: current.launchId,
              body: current.body,
              bodyLong: current.bodyLong,
              promptTag: current.promptTag,
              model: current.model,
              promptHash: current.promptHash,
              inputHash: current.inputHash,
              createdAt: current.createdAt,
              createdBy: current.createdBy,
              needsReview: current.needsReview,
              isCurrent: current.isCurrent,
            })
          : null,
        pendingReview,
      };
    },

    async getVisual(id) {
      const db = dbOrNull();
      if (!db) return null;
      const resolved = await resolveRead(id);
      if (!resolved) return null;
      const joined = await loadJoin(eq(launches.id, resolved.launch.id));
      const row = joined[0];
      const bindingRows = await db
        .select()
        .from(launchVisualBindings)
        .where(eq(launchVisualBindings.launchId, resolved.launch.id))
        .limit(1);
      const binding = bindingRows[0] ?? null;
      const recs = await db
        .select()
        .from(boosterRecoveries)
        .where(eq(boosterRecoveries.launchId, resolved.launch.id));
      return {
        familyId: row ? familyOfJoin(row).familyId : familyFrom(binding?.familyId, null),
        configId: binding?.configId,
        binding: binding
          ? bindingToJson({
              launchId: binding.launchId,
              familyId: binding.familyId,
              configId: binding.configId,
              assetOverride: binding.assetOverride,
              omittedBeats: binding.omittedBeats ?? [],
              extraBeats: binding.extraBeats ?? [],
            })
          : null,
        recoveries: recs.map((r) =>
          recoveryToJson({
            id: r.id,
            launchId: r.launchId,
            launchStageId: r.launchStageId,
            attempted: r.attempted,
            method: r.method,
            location: r.location,
            outcome: r.outcome,
          }),
        ),
      };
    },

    async listVehicles() {
      const db = dbOrNull();
      if (!db) return [];
      const vehs = await db.select().from(vehicles).orderBy(asc(vehicles.familyId));
      const cfgs = await db.select().from(vehicleConfigs);
      return vehs.map((veh) => ({
        id: veh.id,
        family_id: veh.familyId,
        display_name: veh.displayName,
        ...(veh.updatedAt ? { updated_at: veh.updatedAt.toISOString() } : {}),
        configs: cfgs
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
      const db = dbOrNull();
      if (!db) return null;
      const vehs = await db.select().from(vehicles).where(eq(vehicles.familyId, familyId)).limit(1);
      const veh = vehs[0];
      if (!veh) return null;
      const cfgs = await db.select().from(vehicleConfigs).where(eq(vehicleConfigs.vehicleId, veh.id));
      const tpls = await db.select().from(stageTemplates);
      return {
        id: veh.id,
        family_id: veh.familyId,
        display_name: veh.displayName,
        ...(veh.updatedAt ? { updated_at: veh.updatedAt.toISOString() } : {}),
        configs: cfgs.map((c) => ({
          id: c.id,
          vehicle_id: c.vehicleId,
          slug: c.slug,
          display_name: c.displayName,
          ...(c.updatedAt ? { updated_at: c.updatedAt.toISOString() } : {}),
          stage_templates: tpls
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
      const db = dbOrNull();
      if (!db) return unavailable();
      let existing = (await db.select().from(launches).where(eq(launches.publicId, draft.public_id)).limit(1))[0];
      if (!existing && draft.external_ids) {
        for (const ext of draft.external_ids) {
          const hit = (
            await db
              .select()
              .from(externalIds)
              .where(and(eq(externalIds.system, ext.system), eq(externalIds.value, ext.value)))
              .limit(1)
          )[0];
          if (hit) {
            existing = (await db.select().from(launches).where(eq(launches.id, hit.launchId)).limit(1))[0];
            break;
          }
        }
      }
      if (existing?.mergedInto) return { error: "conflict" };
      const configId = await resolveConfigId(draft);
      let row = existing;
      if (!row) {
        const inserted = await db
          .insert(launches)
          .values({
            id: randomUUID(),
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
          })
          .returning();
        row = inserted[0];
      } else {
        const updated = await db
          .update(launches)
          .set({
            cosparSeries: draft.cospar_series ?? row.cosparSeries,
            class: draft.class,
            status: draft.status,
            featured: draft.featured ?? row.featured,
            net: new Date(draft.net),
            netPrecision: draft.net_precision,
            name: draft.name,
            vehicleConfigId: configId ?? (draft.vehicle_config_id === null ? null : row.vehicleConfigId),
            updatedAt: opts.now,
          })
          .where(eq(launches.id, row.id))
          .returning();
        row = updated[0] ?? row;
      }
      if (!row) return unavailable();
      const err = await applyChildren(db, row, draft, opts.overwrite);
      if (err) return err;
      return { ok: true, launch: launchToJson(asLaunch(row)) };
    },

    async patchLaunch(id, patch, ifMatch, now) {
      const db = dbOrNull();
      if (!db) return unavailable();
      const resolved = await resolveWrite(id);
      if ("error" in resolved) return resolved;
      const token = parseIfMatch(ifMatch);
      if (token.kind === "missing") return { error: "bad_request" };
      if (token.kind === "invalid") return { error: "precondition_failed" };
      const configId =
        patch.vehicle_config_id !== undefined
          ? patch.vehicle_config_id
          : await resolveConfigId(patch);
      const casWhere =
        token.kind === "star"
          ? eq(launches.id, resolved.launch.id)
          : and(eq(launches.id, resolved.launch.id), eq(launches.updatedAt, token.at));
      try {
        const row = await db.transaction(async (tx) => {
          const [updated] = await tx
            .update(launches)
            .set({
              cosparSeries: patch.cospar_series !== undefined ? patch.cospar_series : resolved.launch.cosparSeries,
              class: patch.class ?? resolved.launch.class,
              status: patch.status ?? resolved.launch.status,
              featured: patch.featured ?? resolved.launch.featured,
              net: patch.net ? new Date(patch.net) : resolved.launch.net,
              netPrecision: patch.net_precision ?? resolved.launch.netPrecision,
              name: patch.name ?? resolved.launch.name,
              vehicleConfigId: configId !== null && configId !== undefined ? configId : resolved.launch.vehicleConfigId,
              updatedAt: now,
            })
            .where(casWhere)
            .returning();
          if (!updated) {
            const still = await tx.select().from(launches).where(eq(launches.id, resolved.launch.id)).limit(1);
            if (!still[0]) throw new CatalogTxError({ error: "not_found" });
            if (still[0].mergedInto) throw new CatalogTxError({ error: "conflict" });
            throw new CatalogTxError({ error: "precondition_failed" });
          }
          const err = await applyChildren(tx as unknown as DbHandle, updated, patch, false);
          if (err) throw new CatalogTxError(err);
          return updated;
        });
        return { ok: true, launch: launchToJson(asLaunch(row)) };
      } catch (err) {
        if (err instanceof CatalogTxError) return err.err;
        throw err;
      }
    },

    async patchVisual(id, draft, ifMatch, now) {
      const db = dbOrNull();
      if (!db) return unavailable();
      const resolved = await resolveWrite(id);
      if ("error" in resolved) return resolved;
      const token = parseIfMatch(ifMatch);
      if (token.kind === "missing") return { error: "bad_request" };
      if (token.kind === "invalid") return { error: "precondition_failed" };
      const casWhere =
        token.kind === "star"
          ? eq(launches.id, resolved.launch.id)
          : and(eq(launches.id, resolved.launch.id), eq(launches.updatedAt, token.at));
      try {
        const row = await db.transaction(async (tx) => {
          const [updated] = await tx
            .update(launches)
            .set({ updatedAt: now })
            .where(casWhere)
            .returning();
          if (!updated) {
            const still = await tx.select().from(launches).where(eq(launches.id, resolved.launch.id)).limit(1);
            if (!still[0]) throw new CatalogTxError({ error: "not_found" });
            if (still[0].mergedInto) throw new CatalogTxError({ error: "conflict" });
            throw new CatalogTxError({ error: "precondition_failed" });
          }
          return applyVisual(tx as unknown as DbHandle, resolved.launch.id, draft);
        });
        return {
          ok: true,
          binding: bindingToJson({
            launchId: row.launchId,
            familyId: row.familyId,
            configId: row.configId,
            assetOverride: row.assetOverride,
            omittedBeats: row.omittedBeats ?? [],
            extraBeats: row.extraBeats ?? [],
          }),
        };
      } catch (err) {
        if (err instanceof CatalogTxError) return err.err;
        throw err;
      }
    },

    async putSources(id, items) {
      const db = dbOrNull();
      if (!db) return unavailable();
      const resolved = await resolveWrite(id);
      if ("error" in resolved) return resolved;
      await applySources(db, resolved.launch.id, items, false);
      const rows = await db.select().from(sources).where(eq(sources.launchId, resolved.launch.id));
      return {
        ok: true,
        items: rows
          .sort((a, b) => b.weight - a.weight || a.url.localeCompare(b.url))
          .map((r) =>
            sourceToJson({
              id: r.id,
              launchId: r.launchId,
              url: r.url,
              title: r.title,
              kind: r.kind,
              publishedAt: r.publishedAt,
              retrievedAt: r.retrievedAt,
              weight: r.weight,
            }),
          ),
      };
    },

    async putSummary(id, draft, now) {
      const db = dbOrNull();
      if (!db) return unavailable();
      const resolved = await resolveWrite(id);
      if ("error" in resolved) return resolved;
      const row = await applySummary(db, resolved.launch, draft, now);
      return {
        ok: true,
        summary: summaryToJson({
          id: row.id,
          launchId: row.launchId,
          body: row.body,
          bodyLong: row.bodyLong,
          promptTag: row.promptTag,
          model: row.model,
          promptHash: row.promptHash,
          inputHash: row.inputHash,
          createdAt: row.createdAt,
          createdBy: row.createdBy,
          needsReview: row.needsReview,
          isCurrent: row.isCurrent,
        }),
      };
    },

    async approveSummary(launchId, summaryId) {
      const db = dbOrNull();
      if (!db) return unavailable();
      const resolved = await resolveWrite(launchId);
      if ("error" in resolved) return resolved;
      const existing = await db
        .select()
        .from(summaries)
        .where(and(eq(summaries.id, summaryId), eq(summaries.launchId, resolved.launch.id)))
        .limit(1);
      if (!existing[0]) return { error: "not_found" };
      await db
        .update(summaries)
        .set({ isCurrent: false })
        .where(and(eq(summaries.launchId, resolved.launch.id), eq(summaries.isCurrent, true)));
      const [row] = await db
        .update(summaries)
        .set({ isCurrent: true, needsReview: false })
        .where(eq(summaries.id, summaryId))
        .returning();
      if (!row) return { error: "not_found" };
      return {
        ok: true,
        summary: summaryToJson({
          id: row.id,
          launchId: row.launchId,
          body: row.body,
          bodyLong: row.bodyLong,
          promptTag: row.promptTag,
          model: row.model,
          promptHash: row.promptHash,
          inputHash: row.inputHash,
          createdAt: row.createdAt,
          createdBy: row.createdBy,
          needsReview: row.needsReview,
          isCurrent: row.isCurrent,
        }),
      };
    },

    async mergeLaunches(survivorId, loserId, note, now) {
      const db = dbOrNull();
      if (!db) return unavailable();
      if (survivorId === loserId) return { error: "bad_request", message: "survivor and loser must differ" };
      try {
        const updated = await db.transaction(async (tx) => {
          const survivor = (await tx.select().from(launches).where(eq(launches.id, survivorId)).limit(1))[0];
          const loser = (await tx.select().from(launches).where(eq(launches.id, loserId)).limit(1))[0];
          if (!survivor || !loser) throw new CatalogTxError({ error: "not_found" });
          if (survivor.mergedInto || loser.mergedInto) throw new CatalogTxError({ error: "conflict" });

          await tx
            .update(summaries)
            .set({ isCurrent: false })
            .where(and(eq(summaries.launchId, loser.id), eq(summaries.isCurrent, true)));

          await tx.update(launchStages).set({ launchId: survivor.id }).where(eq(launchStages.launchId, loser.id));
          await tx.update(payloadGroups).set({ launchId: survivor.id }).where(eq(payloadGroups.launchId, loser.id));
          await tx.update(boosterRecoveries).set({ launchId: survivor.id }).where(eq(boosterRecoveries.launchId, loser.id));
          await tx.update(sources).set({ launchId: survivor.id }).where(eq(sources.launchId, loser.id));
          await tx.update(summaries).set({ launchId: survivor.id }).where(eq(summaries.launchId, loser.id));
          await tx
            .update(promptInvocations)
            .set({ launchId: survivor.id })
            .where(eq(promptInvocations.launchId, loser.id));

          const survivorBind = (
            await tx.select().from(launchVisualBindings).where(eq(launchVisualBindings.launchId, survivor.id)).limit(1)
          )[0];
          if (survivorBind) {
            await tx.delete(launchVisualBindings).where(eq(launchVisualBindings.launchId, loser.id));
          } else {
            await tx
              .update(launchVisualBindings)
              .set({ launchId: survivor.id })
              .where(eq(launchVisualBindings.launchId, loser.id));
          }

          const survivorExt = await tx.select().from(externalIds).where(eq(externalIds.launchId, survivor.id));
          const keep = new Set(survivorExt.map((e) => `${e.system}:${e.value}`));
          const loserExt = await tx.select().from(externalIds).where(eq(externalIds.launchId, loser.id));
          for (const eid of loserExt) {
            if (keep.has(`${eid.system}:${eid.value}`)) {
              await tx.delete(externalIds).where(eq(externalIds.id, eid.id));
            } else {
              await tx.update(externalIds).set({ launchId: survivor.id }).where(eq(externalIds.id, eid.id));
            }
          }

          await tx.update(launches).set({ mergedInto: survivor.id }).where(eq(launches.id, loser.id));
          const [bumped] = await tx
            .update(launches)
            .set({ updatedAt: now })
            .where(eq(launches.id, survivor.id))
            .returning();
          await tx.insert(launchMerges).values({
            id: randomUUID(),
            loserId: loser.id,
            survivorId: survivor.id,
            loserPublicId: loser.publicId,
            mergedAt: now,
            note,
          });
          await tx.insert(summaries).values({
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
          return bumped ?? survivor;
        });
        return { ok: true, detail: await detailOf(updated, now, updated.publicId) };
      } catch (err) {
        if (err instanceof CatalogTxError) return err.err;
        if (isUniqueViolation(err)) return { error: "conflict" };
        throw err;
      }
    },
  };
}

export function defaultCatalogStore(): CatalogStore {
  return getDatabaseUrl() ? createDrizzleCatalogStore() : createMemoryCatalogStore();
}
