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
import { dummyItems } from './dummy.js';
import { railItemsFromIndex } from './from-index.js';
import { playLaunch, scheduledCard, statusCard } from './greyed.js';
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
import { createPlayView } from './play-view.js';
import {
  bindingFromStatus,
  createTakeoffPlayer,
} from './player.js';
import { createPool } from './pool.js';
import type {
  LaunchCard,
  LayoutItem,
  MountTimelineOptions,
  PlayResult,
  RailLaunch,
  RailMark,
  TimelineHandle,
  TimelineLayout,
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

export async function mountTimeline(
  el: HTMLElement,
  options: MountTimelineOptions = {},
): Promise<TimelineHandle> {
  const startMs = options.startMs ?? DEFAULT_START_MS;
  const endMs = options.endMs ?? DEFAULT_END_MS;
  const pixelsPerYear = options.pixelsPerYear ?? DEFAULT_PIXELS_PER_YEAR;
  const items: LayoutItem[] = options.index
    ? railItemsFromIndex(options.index, options.railFilter)
    : options.items
      ? options.items.slice()
      : dummyItems(options.dummyCount ?? DEFAULT_DUMMY_COUNT, startMs, endMs);

  const launches = new Map<string, RailLaunch>();
  for (const item of items) {
    if (isRailLaunch(item)) launches.set(item.id, item);
  }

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
  let selection: LaunchCard | null = null;
  const player = createTakeoffPlayer();
  const playView = createPlayView(world);
  let playOrigin = { x: 0, y: 0 };
  const playStackPx = families
    ? lodSpriteLayout(
        resolveFamily(families).lod.detailed,
        lodTargetWidth('detailed'),
      ).height
    : SPRITE_HEIGHT;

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
    sprite.visible = player.getPlayingId() !== mark.id;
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

  const applyScroll = (): void => {
    world.x = -scrollX;
    syncViewport();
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

  const setSelection = (card: LaunchCard | null): void => {
    selection = card;
    if (showOverlay) renderScheduledCard(cardEl, card);
    options.onSelect?.(card);
  };

  const markOrigin = (id: string): { x: number; y: number } => {
    const mark = marks.find((row) => row.id === id && row.kind === 'item');
    return mark ? { x: mark.x, y: mark.y } : { x: 0, y: 0 };
  };

  const renderPlay = (): void => {
    const state = player.getState();
    if (state.status === 'idle') {
      playView.clear();
      syncViewport();
      return;
    }
    playView.sync(state, playOrigin, playStackPx);
    if (state.frozen && state.publicId) {
      const launch = launches.get(state.publicId);
      if (launch && !selection) setSelection(statusCard(launch));
    }
    syncViewport();
  };

  const onPlayTick = (): void => {
    const state = player.tick(app.ticker.deltaMS);
    renderPlay();
    if (state.status !== 'playing') app.ticker.remove(onPlayTick);
  };

  const stopPlay = (): void => {
    player.stop();
    playView.clear();
    app.ticker.remove(onPlayTick);
    syncViewport();
  };

  const startPlay = (launch: RailLaunch): PlayResult => {
    if (!families) {
      return { ok: false, reason: 'no_player' };
    }
    const spec = resolveFamily(families, launch.familyId);
    const result = player.play({
      launch,
      spec,
      binding: bindingFromStatus(launch.status),
    });
    if (!result.ok) return result;
    focusedId = launch.id;
    playOrigin = markOrigin(launch.id);
    if (player.getState().status === 'frozen') {
      setSelection(statusCard(launch));
    } else {
      setSelection(null);
    }
    app.ticker.remove(onPlayTick);
    app.ticker.add(onPlayTick);
    renderPlay();
    return result;
  };

  const promptLaunch = (
    launch: RailLaunch,
    source: 'click' | 'space' | 'api',
  ): PlayResult => {
    const gate = playLaunch(launch);
    if (!gate.ok) {
      focusedId = launch.id;
      if (gate.card) setSelection(gate.card);
      syncViewport();
      return gate;
    }

    const playingId = player.getPlayingId();
    const state = player.getState();
    if (playingId === launch.id && state.status === 'playing') {
      if (source !== 'api') setSelection(statusCard(launch));
      return { ok: true, publicId: launch.publicId };
    }
    if (
      playingId === launch.id &&
      state.status === 'frozen' &&
      source === 'click'
    ) {
      setSelection(statusCard(launch));
      return { ok: true, publicId: launch.publicId };
    }
    return startPlay(launch);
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

  const selectLaunch = (launch: RailLaunch): LaunchCard | null => {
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
    if (!launch) {
      stopPlay();
      setSelection(null);
      focusedId = null;
      syncViewport();
      return;
    }
    if (launch.greyed) {
      selectLaunch(launch);
      return;
    }
    promptLaunch(launch, 'click');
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

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const delta = event.deltaX !== 0 ? event.deltaX : event.deltaY;
    setScrollX(scrollX + delta);
  };

  app.canvas.addEventListener('wheel', onWheel, { passive: false });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code === 'Escape') {
      event.preventDefault();
      stopPlay();
      setSelection(null);
      syncViewport();
      return;
    }
    if (event.code !== 'Space') return;
    event.preventDefault();
    const launch = focusedId ? launches.get(focusedId) : undefined;
    if (!launch) return;
    promptLaunch(launch, 'space');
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
    if (!launch) return { ok: false, reason: 'not_found' };
    return promptLaunch(launch, 'api');
  };

  return {
    getScrollX: () => scrollX,
    setScrollX,
    getLayout: () => layout,
    getSelection: () => selection,
    getPlayingId: () => player.getPlayingId(),
    play,
    stopPlay,
    destroy: () => {
      stopPlay();
      playView.destroy();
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
