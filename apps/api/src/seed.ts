import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { inArray, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { databaseUrl, loadDotEnv } from "./env.js";
import { loadFixtures, type FixtureLaunch } from "./load-fixtures.js";
import * as schema from "./db/schema.js";
import {
  boosterRecoveries,
  externalIds,
  launches,
  launchVisualBindings,
  payloadGroups,
  sources,
  summaries,
  vehicleConfigs,
  vehicles,
} from "./db/schema.js";

type Db = ReturnType<typeof drizzle<typeof schema>>;
/** Transaction client has insert/delete but not $client. */
type SeedWriter = Pick<Db, "insert" | "delete">;

function invokedDirectly(): boolean {
  const entry = process.argv[1];
  if (!entry) return false;
  return import.meta.url === pathToFileURL(resolve(entry)).href;
}

function assertUniqueExternalIds(rows: FixtureLaunch[]) {
  const seen = new Set<string>();
  for (const row of rows) {
    for (const ext of row.externalIds) {
      const key = `${ext.system}:${ext.value}`;
      if (seen.has(key)) {
        throw new Error(`duplicate external id ${key} in fixtures`);
      }
      seen.add(key);
    }
  }
}

async function ensureVehicles(
  db: SeedWriter,
  rows: FixtureLaunch[],
  now: Date,
): Promise<Map<string, string>> {
  const familyIds = [
    ...new Set(rows.map((row) => row.familyId).filter((id): id is string => Boolean(id))),
  ];
  const configBySlug = new Map<string, string>();
  if (familyIds.length === 0) return configBySlug;

  const vehicleRows = await db
    .insert(vehicles)
    .values(
      familyIds.map((familyId) => ({
        familyId,
        displayName: familyId,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: vehicles.familyId,
      set: { updatedAt: now },
    })
    .returning();

  const vehicleIdByFamily = new Map(vehicleRows.map((row) => [row.familyId, row.id]));

  const configs: { vehicleId: string; slug: string; displayName: string }[] = [];
  const slugOwner = new Map<string, string>();
  for (const row of rows) {
    const slug = row.configSlug ?? row.familyId;
    const familyId = row.familyId;
    if (!slug || !familyId) continue;
    const vehicleId = vehicleIdByFamily.get(familyId);
    if (!vehicleId) continue;
    const owner = slugOwner.get(slug);
    if (owner && owner !== vehicleId) {
      throw new Error(
        `vehicle_configs.slug "${slug}" maps to more than one family`,
      );
    }
    if (owner) continue;
    slugOwner.set(slug, vehicleId);
    configs.push({ vehicleId, slug, displayName: slug });
  }

  if (configs.length === 0) return configBySlug;

  const configRows = await db
    .insert(vehicleConfigs)
    .values(
      configs.map((config) => ({
        vehicleId: config.vehicleId,
        slug: config.slug,
        displayName: config.displayName,
        updatedAt: now,
      })),
    )
    .onConflictDoUpdate({
      target: vehicleConfigs.slug,
      set: { updatedAt: now },
    })
    .returning();

  for (const row of configRows) {
    configBySlug.set(row.slug, row.id);
  }
  return configBySlug;
}

export async function applySeed(db: Db, rows: FixtureLaunch[], now = new Date()) {
  if (rows.length === 0) return { launches: 0 };
  assertUniqueExternalIds(rows);
  // Child replace is delete+insert; one transaction so a later insert cannot
  // leave launches without the rows we just deleted.
  return db.transaction((tx) => writeSeed(tx, rows, now));
}

async function writeSeed(db: SeedWriter, rows: FixtureLaunch[], now: Date) {
  const configBySlug = await ensureVehicles(db, rows, now);

  const launchRows = await db
    .insert(launches)
    .values(
      rows.map((row) => ({
        publicId: row.publicId,
        cosparSeries: row.cosparSeries,
        class: row.class,
        status: row.status,
        featured: false,
        net: row.net,
        netPrecision: row.netPrecision,
        updatedAt: now,
        vehicleConfigId: row.configSlug
          ? (configBySlug.get(row.configSlug) ?? null)
          : null,
        name: row.name,
      })),
    )
    .onConflictDoUpdate({
      target: launches.publicId,
      set: {
        cosparSeries: sql`excluded.cospar_series`,
        class: sql`excluded.class`,
        status: sql`excluded.status`,
        featured: sql`excluded.featured`,
        net: sql`excluded.net`,
        netPrecision: sql`excluded.net_precision`,
        updatedAt: now,
        vehicleConfigId: sql`excluded.vehicle_config_id`,
        name: sql`excluded.name`,
      },
    })
    .returning();

  const byPublicId = new Map(launchRows.map((row) => [row.publicId, row]));
  const ids = launchRows.map((row) => row.id);

  // 1:N fixture rows have no natural upsert key; replace per launch on re-seed.
  if (ids.length > 0) {
    await db.delete(sources).where(inArray(sources.launchId, ids));
    await db.delete(summaries).where(inArray(summaries.launchId, ids));
    await db.delete(payloadGroups).where(inArray(payloadGroups.launchId, ids));
    await db.delete(externalIds).where(inArray(externalIds.launchId, ids));
    await db.delete(boosterRecoveries).where(inArray(boosterRecoveries.launchId, ids));
  }

  const visualValues = [];
  const sourceValues = [];
  const summaryValues = [];
  const payloadValues = [];
  const externalValues = [];
  const recoveryValues = [];

  for (const row of rows) {
    const launch = byPublicId.get(row.publicId);
    if (!launch) continue;

    if (row.visual) {
      visualValues.push({
        launchId: launch.id,
        familyId: row.visual.familyId,
        configId: row.visual.configId,
        assetOverride: row.visual.assetOverride,
        omittedBeats: row.visual.omittedBeats,
        extraBeats: row.visual.extraBeats,
      });
    }
    for (const source of row.sources) {
      sourceValues.push({
        launchId: launch.id,
        url: source.url,
        title: source.title,
        kind: source.kind as typeof sources.$inferInsert.kind,
        publishedAt: source.publishedAt,
        retrievedAt: source.retrievedAt,
        weight: source.weight,
      });
    }
    if (row.summary) {
      summaryValues.push({
        launchId: launch.id,
        body: row.summary.body,
        bodyLong: row.summary.bodyLong,
        promptTag: row.summary.promptTag,
        model: row.summary.model,
        promptHash: row.summary.promptHash,
        inputHash: row.summary.inputHash,
        createdAt: now,
        createdBy: row.summary.createdBy,
        needsReview: row.summary.needsReview,
        isCurrent: row.summary.isCurrent,
      });
    }
    for (const group of row.payloadGroups) {
      payloadValues.push({
        launchId: launch.id,
        name: group.name,
        count: group.count,
        kind: group.kind,
        operator: group.operator,
        destination: group.destination as typeof payloadGroups.$inferInsert.destination,
        isPrimary: group.isPrimary,
        sortOrder: group.sortOrder,
      });
    }
    for (const ext of row.externalIds) {
      externalValues.push({
        launchId: launch.id,
        system: ext.system as typeof externalIds.$inferInsert.system,
        value: ext.value,
      });
    }
    for (const recovery of row.recoveries) {
      recoveryValues.push({
        launchId: launch.id,
        attempted: recovery.attempted,
        method: recovery.method as typeof boosterRecoveries.$inferInsert.method,
        location: recovery.location,
        outcome: recovery.outcome as typeof boosterRecoveries.$inferInsert.outcome,
      });
    }
  }

  if (visualValues.length > 0) {
    await db
      .insert(launchVisualBindings)
      .values(visualValues)
      .onConflictDoUpdate({
        target: launchVisualBindings.launchId,
        set: {
          familyId: sql`excluded.family_id`,
          configId: sql`excluded.config_id`,
          assetOverride: sql`excluded.asset_override`,
          omittedBeats: sql`excluded.omitted_beats`,
          extraBeats: sql`excluded.extra_beats`,
        },
      });
  }
  if (sourceValues.length > 0) await db.insert(sources).values(sourceValues);
  if (summaryValues.length > 0) await db.insert(summaries).values(summaryValues);
  if (payloadValues.length > 0) await db.insert(payloadGroups).values(payloadValues);
  if (externalValues.length > 0) await db.insert(externalIds).values(externalValues);
  if (recoveryValues.length > 0) {
    await db.insert(boosterRecoveries).values(recoveryValues);
  }

  return { launches: launchRows.length };
}

export async function seedFromFixtures() {
  loadDotEnv();
  const loaded = loadFixtures();
  const url = databaseUrl();
  const client = postgres(url, { max: 1 });
  try {
    const result = await applySeed(drizzle(client, { schema }), loaded.launches);
    process.stdout.write(
      `${JSON.stringify({
        seeded: result.launches,
        files: loaded.files.length,
        historical: loaded.historicalPresent,
      })}\n`,
    );
  } finally {
    await client.end({ timeout: 5 });
  }
}

if (invokedDirectly()) {
  await seedFromFixtures();
}
