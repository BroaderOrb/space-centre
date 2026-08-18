import type { AssetRef, FamiliesMap, LodLevel, VehicleVisualSpec } from '@space-centre/visual-spec';

import type { RailLaunch, RailMark } from './types.js';
import { GENERIC_FAMILY_ID, resolveFamily } from './visual.js';

/** Distant rail: family glyph at ~8–16 px wide. */
export const DEFAULT_GLYPH_WIDTH = 12;

/** Above this zoom, unfocused marks use silhouette instead of glyph. */
export const SILHOUETTE_PIXELS_PER_YEAR = 192;

export interface LodContext {
  pixelsPerYear: number;
  focused?: boolean;
}

export function lodForView(ctx: LodContext): LodLevel {
  if (ctx.focused === true) return 'detailed';
  if (ctx.pixelsPerYear >= SILHOUETTE_PIXELS_PER_YEAR) return 'silhouette';
  return 'glyph';
}

export function assetRefForLod(
  spec: VehicleVisualSpec,
  lod: LodLevel,
): AssetRef {
  return spec.lod[lod];
}

/**
 * Stack / label marks use synthetic ids (`year-2025-stack-0`), not publicIds.
 * They always take the `_generic` glyph; item marks follow launch LOD.
 */
export function markLodAsset(
  mark: Pick<RailMark, 'kind'>,
  launch: RailLaunch | undefined,
  families: FamiliesMap,
  ctx: LodContext,
): { ref: AssetRef; lod: LodLevel; greyed: boolean } {
  if (mark.kind !== 'item' || !launch) {
    const spec = resolveFamily(families, GENERIC_FAMILY_ID);
    return { ref: assetRefForLod(spec, 'glyph'), lod: 'glyph', greyed: false };
  }
  const spec = resolveFamily(families, launch.familyId);
  const lod = lodForView(ctx);
  return { ref: assetRefForLod(spec, lod), lod, greyed: launch.greyed };
}

export function lodTargetWidth(lod: LodLevel): number {
  if (lod === 'detailed') return 36;
  if (lod === 'silhouette') return 20;
  return DEFAULT_GLYPH_WIDTH;
}

/** Apply AssetRef viewBox + pad-contact anchor to a display size. */
export function lodSpriteLayout(
  ref: AssetRef,
  targetWidth: number,
): { width: number; height: number; anchorX: number; anchorY: number } {
  const [, , vw, vh] = ref.viewBox;
  const width = vw > 0 ? vw : 1;
  const height = vh > 0 ? vh : 1;
  return {
    width: targetWidth,
    height: targetWidth * (height / width),
    anchorX: ref.anchor.x / width,
    anchorY: ref.anchor.y / height,
  };
}
