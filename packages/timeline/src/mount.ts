import {
  Application,
  Container,
  Graphics,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';

import { dummyItems } from './dummy.js';
import {
  DEFAULT_END_MS,
  DEFAULT_START_MS,
  layoutTimeline,
} from './layout.js';
import type { MountTimelineOptions, TimelineHandle, TimelineLayout } from './types.js';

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
  const items = dummyItems(options.dummyCount ?? DEFAULT_DUMMY_COUNT, startMs, endMs);
  const layout: TimelineLayout = layoutTimeline(items, options);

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

  for (const item of layout.items) {
    const sprite = new Sprite(Texture.WHITE);
    sprite.tint = SPRITE_TINT;
    sprite.width = SPRITE_WIDTH;
    sprite.height = SPRITE_HEIGHT;
    sprite.anchor.set(0.5, 1);
    sprite.x = item.x;
    sprite.y = 0;
    world.addChild(sprite);
  }

  let scrollX = 0;

  const maxScroll = (): number =>
    Math.max(0, layout.contentWidth - app.renderer.width);

  const applyScroll = (): void => {
    world.x = -scrollX;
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
