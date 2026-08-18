import {
  Application,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';

import { clusterYears, railMarks } from './cluster.js';
import { cullVisible } from './cull.js';
import { dummyItems } from './dummy.js';
import {
  DEFAULT_END_MS,
  DEFAULT_START_MS,
  layoutTimeline,
} from './layout.js';
import { createPool } from './pool.js';
import type {
  MountTimelineOptions,
  RailMark,
  TimelineHandle,
  TimelineLayout,
} from './types.js';

const DEFAULT_DUMMY_COUNT = 40;
const SPRITE_WIDTH = 6;
const SPRITE_HEIGHT = 28;
const SPRITE_TINT = 0x7d8aa3;
const RAIL_COLOR = 0x2a3142;
const TICK_COLOR = 0x4b5568;
const LABEL_COLOR = 0x6b7280;

function railY(height: number): number {
  return Math.round(height * 0.62);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export async function mountTimeline(
  el: HTMLElement,
  options: MountTimelineOptions = {},
): Promise<TimelineHandle> {
  const startMs = options.startMs ?? DEFAULT_START_MS;
  const endMs = options.endMs ?? DEFAULT_END_MS;
  const items = options.items
    ? options.items.slice()
    : dummyItems(options.dummyCount ?? DEFAULT_DUMMY_COUNT, startMs, endMs);
  const layout: TimelineLayout = layoutTimeline(items, options);
  const marks = railMarks(clusterYears(layout, { itemWidth: SPRITE_WIDTH }), {
    itemWidth: SPRITE_WIDTH,
  });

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
  el.appendChild(app.canvas);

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

  app.stage.eventMode = 'static';
  app.stage.cursor = 'grab';
  layoutWorld();

  let dragging = false;
  let lastPointerX = 0;

  const onPointerDown = (event: { global: { x: number } }): void => {
    dragging = true;
    lastPointerX = event.global.x;
    app.stage.cursor = 'grabbing';
  };

  const onPointerMove = (event: { global: { x: number } }): void => {
    if (!dragging) return;
    const next = event.global.x;
    setScrollX(scrollX - (next - lastPointerX));
    lastPointerX = next;
  };

  const onPointerUp = (): void => {
    dragging = false;
    app.stage.cursor = 'grab';
  };

  app.stage.on('pointerdown', onPointerDown);
  app.stage.on('globalpointermove', onPointerMove);
  app.stage.on('pointerup', onPointerUp);
  app.stage.on('pointerupoutside', onPointerUp);

  const onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const delta = event.deltaX !== 0 ? event.deltaX : event.deltaY;
    setScrollX(scrollX + delta);
  };

  app.canvas.addEventListener('wheel', onWheel, { passive: false });

  const onResize = (): void => {
    layoutWorld();
  };
  app.renderer.on('resize', onResize);

  return {
    getScrollX: () => scrollX,
    setScrollX,
    getLayout: () => layout,
    destroy: () => {
      app.stage.off('pointerdown', onPointerDown);
      app.stage.off('globalpointermove', onPointerMove);
      app.stage.off('pointerup', onPointerUp);
      app.stage.off('pointerupoutside', onPointerUp);
      app.renderer.off('resize', onResize);
      app.canvas.removeEventListener('wheel', onWheel);
      app.destroy({ removeView: true }, { children: true });
    },
  };
}
