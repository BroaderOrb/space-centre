import {
  Application,
  Assets,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import type { FamiliesMap } from '@space-centre/visual-spec';

import { createScheduledCardEl, renderScheduledCard } from './card.js';
import { clusterYears, railMarks } from './cluster.js';
import { cullVisible } from './cull.js';
import {
  collectTimelineWindow,
  followLaunchRedirect,
  SITE_INDEX_QUERY,
  TIMELINE_PAGE_LIMIT,
  visibleItemWindow,
} from './client.js';
import {
  beginHydrate,
  finishHydrate,
  HYDRATE_RETRY_MS,
  type HydrateState,
} from './hydrate.js';
import { dummyItems } from './dummy.js';
import {
  applyLaunchDetail,
  applyTimelineCard,
  railItemsFromIndex,
} from './from-index.js';
import { playLaunch, scheduledCard } from './greyed.js';
import {
  DEFAULT_END_MS,
  DEFAULT_PIXELS_PER_YEAR,
  DEFAULT_START_MS,
  layoutTimeline,
} from './layout.js';
import {
  DEFAULT_GLYPH_WIDTH,
  lodSpriteLayout,
  lodTargetWidth,
  markLodAsset,
} from './lod.js';
import { createPool } from './pool.js';
import type {
  LayoutItem,
  MountTimelineOptions,
  PlayResult,
  RailLaunch,
  RailMark,
  ScheduledCard,
  TimelineHandle,
  TimelineLayout,
  TimelineWindowQuery,
} from './types.js';
import {
  GENERIC_FAMILY_ID,
  LOD_LEVELS,
  resolveAssetUrl,
  resolveFamily,
} from './visual.js';

const DEFAULT_DUMMY_COUNT = 40;
const SPRITE_WIDTH = 6;
const SPRITE_HEIGHT = 28;
const SPRITE_TINT = 0x7d8aa3;
const GREYED_TINT = 0x8b9098;
const RAIL_COLOR = 0x2a3142;
const TICK_COLOR = 0x4b5568;
const LABEL_COLOR = 0x6b7280;
const CLICK_SLOP_PX = 4;

function railY(height: number): number {
  return Math.round(height * 0.62);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isRailLaunch(item: LayoutItem): item is RailLaunch {
  return 'publicId' in item && 'familyId' in item && 'greyed' in item;
}

async function loadFamilyTextures(
  families: FamiliesMap,
  familyIds: Iterable<string>,
  assetBase?: string,
): Promise<Map<string, Texture>> {
  const textures = new Map<string, Texture>();
  const seen = new Set<string>();

  for (const familyId of familyIds) {
    const spec = resolveFamily(families, familyId);
    for (const lod of LOD_LEVELS) {
      const ref = spec.lod[lod];
      if (seen.has(ref.id)) continue;
      seen.add(ref.id);
      const url = resolveAssetUrl(ref.src, assetBase);
      try {
        textures.set(ref.id, await Assets.load<Texture>(url));
      } catch {
        textures.set(ref.id, Texture.WHITE);
      }
    }
  }

  return textures;
}

const HYDRATE_DEBOUNCE_MS = 80;

export async function mountTimeline(
  el: HTMLElement,
  options: MountTimelineOptions = {},
): Promise<TimelineHandle> {
  const startMs = options.startMs ?? DEFAULT_START_MS;
  const endMs = options.endMs ?? DEFAULT_END_MS;
  const pixelsPerYear = options.pixelsPerYear ?? DEFAULT_PIXELS_PER_YEAR;
  const index =
    options.index ??
    (options.fetchIndex
      ? await options.fetchIndex(options.railFilter ?? SITE_INDEX_QUERY)
      : undefined);
  const items: LayoutItem[] = index
    ? railItemsFromIndex(index, options.railFilter)
    : options.items
      ? options.items.slice()
      : dummyItems(options.dummyCount ?? DEFAULT_DUMMY_COUNT, startMs, endMs);

  const launches = new Map<string, RailLaunch>();
  for (const item of items) {
    if (isRailLaunch(item)) launches.set(item.id, item);
  }
  const railFilter = options.railFilter ?? SITE_INDEX_QUERY;
  let hydrateState: HydrateState = { covered: [] };
  const inflightWindows = new Set<string>();
  let hydrateTimer: ReturnType<typeof setTimeout> | undefined;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let destroyed = false;
  let selectGen = 0;

  const families = options.families;
  const markWidth = families ? DEFAULT_GLYPH_WIDTH : SPRITE_WIDTH;
  const layout: TimelineLayout = layoutTimeline(items, options);
  const marks = railMarks(clusterYears(layout, { itemWidth: markWidth }), {
    itemWidth: markWidth,
  });

  const familyIds = new Set([...launches.values()].map((l) => l.familyId));
  familyIds.add(GENERIC_FAMILY_ID);
  const textures = families
    ? await loadFamilyTextures(families, familyIds, options.assetBase)
    : new Map<string, Texture>();

  if (getComputedStyle(el).position === 'static') {
    el.style.position = 'relative';
  }

  const app = new Application();
  await app.init({
    background: options.background ?? 0x0a0d14,
    resizeTo: el,
    antialias: true,
    autoDensity: true,
    resolution: globalThis.devicePixelRatio || 1,
    width: el.clientWidth || 800,
    height: el.clientHeight || 280,
  });

  app.canvas.style.display = 'block';
  app.canvas.style.touchAction = 'none';
  app.canvas.tabIndex = 0;
  el.appendChild(app.canvas);

  const showOverlay = options.showCardOverlay !== false;
  const cardEl = createScheduledCardEl();
  if (showOverlay) el.appendChild(cardEl);

  const world = new Container();
  app.stage.addChild(world);

  const rail = new Graphics();
  rail.moveTo(0, 0).lineTo(layout.contentWidth, 0).stroke({ width: 1, color: RAIL_COLOR });
  world.addChild(rail);

  for (const tick of layout.ticks) {
    const mark = new Graphics();
    mark.moveTo(0, 0).lineTo(0, 10).stroke({ width: 1, color: TICK_COLOR });
    mark.x = tick.x;
    world.addChild(mark);

    const label = new Text({
      text: String(tick.year),
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 11,
        fill: LABEL_COLOR,
      },
    });
    label.anchor.set(0.5, 0);
    label.x = tick.x;
    label.y = 12;
    world.addChild(label);
  }

  const spritePool = createPool(() => {
    const sprite = new Sprite(Texture.WHITE);
    sprite.tint = SPRITE_TINT;
    sprite.width = SPRITE_WIDTH;
    sprite.height = SPRITE_HEIGHT;
    sprite.anchor.set(0.5, 1);
    sprite.visible = false;
    world.addChild(sprite);
    return sprite;
  });

  const labelPool = createPool(() => {
    const label = new Text({
      text: '',
      style: {
        fontFamily: 'system-ui, sans-serif',
        fontSize: 10,
        fill: LABEL_COLOR,
      },
    });
    label.anchor.set(0.5, 1);
    label.visible = false;
    world.addChild(label);
    return label;
  });

  const liveSprites = new Map<string, Sprite>();
  const liveLabels = new Map<string, Text>();
  let scrollX = 0;
  let focusedId: string | null = null;
  let hoverId: string | null = null;
  let selection: ScheduledCard | null = null;

  const applyVisual = (sprite: Sprite, mark: RailMark): void => {
    const launch = launches.get(mark.id);
    if (!families) {
      sprite.texture = Texture.WHITE;
      sprite.tint = launch?.greyed ? GREYED_TINT : SPRITE_TINT;
      sprite.alpha = launch?.greyed ? 0.55 : 1;
      sprite.width = SPRITE_WIDTH;
      sprite.height = SPRITE_HEIGHT;
      sprite.anchor.set(0.5, 1);
      return;
    }

    const visual = markLodAsset(mark, launch, families, {
      pixelsPerYear,
      focused: launch !== undefined && (launch.id === focusedId || launch.id === hoverId),
    });
    const texture = textures.get(visual.ref.id) ?? Texture.WHITE;
    const box = lodSpriteLayout(visual.ref, lodTargetWidth(visual.lod));
    sprite.texture = texture;
    sprite.width = box.width;
    sprite.height = box.height;
    sprite.anchor.set(box.anchorX, box.anchorY);
    sprite.tint = visual.greyed ? GREYED_TINT : 0xffffff;
    sprite.alpha = visual.greyed ? 0.55 : 1;
  };

  const syncMark = (mark: RailMark): void => {
    if (mark.kind === 'label') {
      let label = liveLabels.get(mark.id);
      if (!label) {
        label = labelPool.acquire();
        label.visible = true;
        liveLabels.set(mark.id, label);
      }
      label.text = mark.text ?? '';
      label.x = mark.x;
      label.y = mark.y;
      return;
    }

    let sprite = liveSprites.get(mark.id);
    if (!sprite) {
      sprite = spritePool.acquire();
      sprite.visible = true;
      liveSprites.set(mark.id, sprite);
    }
    sprite.x = mark.x;
    sprite.y = mark.y;
    applyVisual(sprite, mark);
  };

  const syncViewport = (): void => {
    const visible = cullVisible(marks, scrollX, app.renderer.width);
    const nextSprites = new Set<string>();
    const nextLabels = new Set<string>();

    for (const mark of visible) {
      if (mark.kind === 'label') nextLabels.add(mark.id);
      else nextSprites.add(mark.id);
      syncMark(mark);
    }

    for (const [id, sprite] of liveSprites) {
      if (nextSprites.has(id)) continue;
      sprite.visible = false;
      spritePool.release(sprite);
      liveSprites.delete(id);
    }
    for (const [id, label] of liveLabels) {
      if (nextLabels.has(id)) continue;
      label.visible = false;
      labelPool.release(label);
      liveLabels.delete(id);
    }
  };

  const maxScroll = (): number =>
    Math.max(0, layout.contentWidth - app.renderer.width);

  const scheduleHydrate = (delayMs = HYDRATE_DEBOUNCE_MS): void => {
    if (!options.fetchTimeline || destroyed) return;
    if (hydrateTimer !== undefined) clearTimeout(hydrateTimer);
    hydrateTimer = setTimeout(() => {
      hydrateTimer = undefined;
      hydrateViewport();
    }, delayMs);
  };

  const hydrateViewport = (): void => {
    if (!options.fetchTimeline || destroyed) return;
    const visible = visibleItemWindow(
      marks,
      launches,
      scrollX,
      app.renderer.width,
    );
    if (!visible) return;
    const planned = beginHydrate(visible, hydrateState);
    if (!planned) return;
    const query: TimelineWindowQuery = {
      from: planned.from,
      to: planned.to,
      limit: planned.limit ?? TIMELINE_PAGE_LIMIT,
      class: railFilter.class,
      includeFeatured: railFilter.includeFeatured,
    };
    if (planned.cursor !== undefined) query.cursor = planned.cursor;
    const key = `${query.from}/${query.to}/${query.cursor ?? ''}`;
    if (inflightWindows.has(key)) return;
    inflightWindows.add(key);

    void collectTimelineWindow(options.fetchTimeline, query)
      .then((result) => {
        if (destroyed) return;
        for (const card of result.items) {
          const existing = launches.get(card.publicId);
          if (!existing) continue;
          launches.set(card.publicId, applyTimelineCard(existing, card));
        }
        hydrateState = finishHydrate(
          hydrateState,
          { from: query.from, to: query.to },
          result,
        );
        syncViewport();
        if (!result.complete && beginHydrate(visible, hydrateState)) {
          scheduleHydrate();
        }
      })
      .catch(() => {
        if (destroyed) return;
        if (retryTimer !== undefined) clearTimeout(retryTimer);
        retryTimer = setTimeout(() => {
          retryTimer = undefined;
          hydrateViewport();
        }, HYDRATE_RETRY_MS);
      })
      .finally(() => {
        inflightWindows.delete(key);
      });
  };

  const applyScroll = (): void => {
    world.x = -scrollX;
    syncViewport();
    scheduleHydrate();
  };

  const setScrollX = (x: number): void => {
    scrollX = clamp(x, 0, maxScroll());
    applyScroll();
  };

  const layoutWorld = (): void => {
    world.y = railY(app.renderer.height);
    app.stage.hitArea = new Rectangle(0, 0, app.renderer.width, app.renderer.height);
    setScrollX(scrollX);
  };

  const setSelection = (card: ScheduledCard | null): void => {
    selection = card;
    if (showOverlay) renderScheduledCard(cardEl, card);
    options.onSelect?.(card);
  };

  const pickNearestLaunch = (worldX: number): RailLaunch | undefined => {
    let best: RailLaunch | undefined;
    let bestDist = Infinity;
    for (const mark of marks) {
      if (mark.kind !== 'item') continue;
      const launch = launches.get(mark.id);
      if (!launch) continue;
      const dist = Math.abs(mark.x - worldX);
      if (dist < bestDist) {
        bestDist = dist;
        best = launch;
      }
    }
    return bestDist <= 24 ? best : undefined;
  };

  const showLaunch = (launch: RailLaunch): ScheduledCard | null => {
    focusedId = launch.id;
    if (launch.greyed) {
      const card = scheduledCard(launch);
      setSelection(card);
      syncViewport();
      return card;
    }
    setSelection(null);
    syncViewport();
    return null;
  };

  const resolveLaunch = async (launch: RailLaunch): Promise<void> => {
    const gen = ++selectGen;
    let current = launches.get(launch.id) ?? launch;

    if (options.fetchLaunch) {
      try {
        const detail = await followLaunchRedirect(
          options.fetchLaunch,
          launch.publicId,
        );
        if (destroyed || gen !== selectGen) return;
        const survivorId = detail.redirectTo ?? detail.publicId;
        const target =
          launches.get(survivorId) ??
          launches.get(detail.publicId) ??
          current;
        current = applyLaunchDetail(target, detail);
        launches.set(current.publicId, current);
        focusedId = current.id;
      } catch {
        // Stay on index/card data if the launch GET fails.
      }
    }

    if (
      current.greyed &&
      options.fetchSources &&
      current.sources.length === 0
    ) {
      try {
        const sources = await options.fetchSources(current.publicId);
        if (destroyed || gen !== selectGen) return;
        current = { ...current, sources };
        launches.set(current.publicId, current);
      } catch {
        // Scheduled card still works without sources.
      }
    }

    if (destroyed || gen !== selectGen) return;
    showLaunch(current);
  };

  const selectLaunch = (launch: RailLaunch): ScheduledCard | null => {
    const card = showLaunch(launch);
    void resolveLaunch(launch);
    return card;
  };

  app.stage.eventMode = 'static';
  app.stage.cursor = 'grab';
  layoutWorld();

  let dragging = false;
  let pointerMoved = false;
  let lastPointerX = 0;
  let downPointerX = 0;

  const onPointerDown = (event: { global: { x: number } }): void => {
    dragging = true;
    pointerMoved = false;
    lastPointerX = event.global.x;
    downPointerX = event.global.x;
    app.stage.cursor = 'grabbing';
  };

  const onPointerMove = (event: { global: { x: number } }): void => {
    const next = event.global.x;
    if (dragging) {
      if (Math.abs(next - downPointerX) > CLICK_SLOP_PX) pointerMoved = true;
      setScrollX(scrollX - (next - lastPointerX));
      lastPointerX = next;
      return;
    }
    const launch = pickNearestLaunch(next + scrollX);
    const nextHover = launch?.id ?? null;
    if (nextHover !== hoverId) {
      hoverId = nextHover;
      syncViewport();
    }
  };

  const onPointerUp = (event: { global: { x: number } }): void => {
    const wasDrag = pointerMoved;
    dragging = false;
    pointerMoved = false;
    app.stage.cursor = 'grab';
    if (wasDrag) return;
    const launch = pickNearestLaunch(event.global.x + scrollX);
    if (launch) selectLaunch(launch);
  };

  const onPointerUpEmpty = (): void => {
    dragging = false;
    pointerMoved = false;
    app.stage.cursor = 'grab';
  };

  app.stage.on('pointerdown', onPointerDown);
  app.stage.on('globalpointermove', onPointerMove);
  app.stage.on('pointerup', onPointerUp);
  app.stage.on('pointerupoutside', onPointerUpEmpty);

  const onVisibility = (): void => {
    if (document.visibilityState === 'visible') scheduleHydrate();
  };
  document.addEventListener('visibilitychange', onVisibility);

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const delta = event.deltaX !== 0 ? event.deltaX : event.deltaY;
    setScrollX(scrollX + delta);
  };

  app.canvas.addEventListener('wheel', onWheel, { passive: false });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== 'Space') return;
    event.preventDefault();
    const launch = focusedId ? launches.get(focusedId) : undefined;
    if (!launch) return;
    if (launch.greyed) {
      selectLaunch(launch);
      return;
    }
    playLaunch(launch);
  };
  app.canvas.addEventListener('keydown', onKeyDown);

  const onResize = (): void => {
    layoutWorld();
  };
  app.renderer.on('resize', onResize);

  const play = (id?: string): PlayResult => {
    const launch = id
      ? launches.get(id)
      : focusedId
        ? launches.get(focusedId)
        : undefined;
    const result = playLaunch(launch);
    if (result.reason === 'greyed' && result.card) {
      focusedId = result.card.publicId;
      setSelection(result.card);
      syncViewport();
    }
    return result;
  };

  return {
    getScrollX: () => scrollX,
    setScrollX,
    getLayout: () => layout,
    getSelection: () => selection,
    play,
    destroy: () => {
      destroyed = true;
      if (hydrateTimer !== undefined) clearTimeout(hydrateTimer);
      if (retryTimer !== undefined) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisibility);
      app.stage.off('pointerdown', onPointerDown);
      app.stage.off('globalpointermove', onPointerMove);
      app.stage.off('pointerup', onPointerUp);
      app.stage.off('pointerupoutside', onPointerUpEmpty);
      app.renderer.off('resize', onResize);
      app.canvas.removeEventListener('wheel', onWheel);
      app.canvas.removeEventListener('keydown', onKeyDown);
      if (showOverlay) cardEl.remove();
      app.destroy({ removeView: true }, { children: true });
    },
  };
}
