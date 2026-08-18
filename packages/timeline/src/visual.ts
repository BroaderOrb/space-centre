import type {
  AssetRef,
  FamiliesMap,
  LodLevel,
  VehicleVisualSpec,
} from '@space-centre/visual-spec';

export const GENERIC_FAMILY_ID = '_generic';

/** Public same-origin prefix. AssetRef.src is always this path (Decision 15). */
export const ASSET_VISUAL_PREFIX = '/assets/visual';

export const LOD_LEVELS = ['glyph', 'silhouette', 'detailed'] as const;

export function parseFamiliesMap(data: unknown): FamiliesMap {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('families map must be an object');
  }
  const families = data as FamiliesMap;
  const generic = families[GENERIC_FAMILY_ID];
  if (!generic) {
    throw new Error('families map missing _generic fallback');
  }
  assertAssetRef(generic.lod.glyph);
  assertAssetRef(generic.lod.silhouette);
  assertAssetRef(generic.lod.detailed);
  return families;
}

function assertAssetRef(ref: AssetRef | undefined): void {
  if (!ref || !ref.src.startsWith(ASSET_VISUAL_PREFIX)) {
    throw new Error(
      `AssetRef.src must start with ${ASSET_VISUAL_PREFIX}/`,
    );
  }
}

export function resolveFamily(
  families: FamiliesMap,
  familyId?: string,
): VehicleVisualSpec {
  const id = familyId && familyId.length > 0 ? familyId : GENERIC_FAMILY_ID;
  const spec = families[id] ?? families[GENERIC_FAMILY_ID];
  if (!spec) {
    throw new Error('families map missing _generic fallback');
  }
  return spec;
}

/**
 * Resolve an AssetRef to a fetchable URL.
 * Production uses `src` as-is (`/assets/visual/…`).
 * A static demo may remap the prefix via `assetBase`.
 */
export function resolveAssetUrl(src: string, assetBase?: string): string {
  if (!src.startsWith(ASSET_VISUAL_PREFIX)) {
    throw new Error(`AssetRef.src must start with ${ASSET_VISUAL_PREFIX}`);
  }
  if (assetBase === undefined || assetBase === '') return src;
  return `${assetBase.replace(/\/$/, '')}${src.slice(ASSET_VISUAL_PREFIX.length)}`;
}

export function familyLodAssets(
  spec: VehicleVisualSpec,
): Record<LodLevel, AssetRef> {
  return spec.lod;
}
