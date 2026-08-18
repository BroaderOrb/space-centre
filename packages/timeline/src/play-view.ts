import { Container, Graphics } from 'pixi.js';

import type { PlayerState, StagePose } from './player.js';

const ROLE_FILL: Record<string, number> = {
  booster: 0x7a828c,
  core: 0x8d949e,
  upper: 0xb7bec7,
  kick: 0x9aa3ad,
  payload: 0xd5dbe2,
  escape_tower: 0xc3cad2,
  fairing: 0xc3cad2,
  shuttle_orbiter: 0xb7bec7,
  shuttle_et: 0xc4a574,
  shuttle_srm: 0x7a828c,
};

const FROZEN_FILL = 0x8b9098;
const PLUME_FILL = 0xd9c4a0;

const ROLE_SIZE: Record<string, { w: number; h: number }> = {
  booster: { w: 0.16, h: 0.4 },
  core: { w: 0.18, h: 0.42 },
  upper: { w: 0.16, h: 0.28 },
  kick: { w: 0.12, h: 0.12 },
  payload: { w: 0.1, h: 0.1 },
  escape_tower: { w: 0.06, h: 0.14 },
  fairing: { w: 0.16, h: 0.16 },
  shuttle_orbiter: { w: 0.22, h: 0.28 },
  shuttle_et: { w: 0.16, h: 0.45 },
  shuttle_srm: { w: 0.1, h: 0.36 },
};

function stageKey(pose: StagePose): string {
  return `${pose.stageId}:${pose.instance}`;
}

export interface PlayOrigin {
  x: number;
  y: number;
}

/** 2D stage stack. Family +Y is altitude; screen-Y is inverted. */
export function createPlayView(parent: Container) {
  const root = new Container();
  root.visible = false;
  parent.addChild(root);

  const layers = new Map<string, Graphics>();

  const acquire = (key: string): Graphics => {
    let g = layers.get(key);
    if (!g) {
      g = new Graphics();
      root.addChild(g);
      layers.set(key, g);
    }
    return g;
  };

  const sync = (
    state: PlayerState,
    origin: PlayOrigin,
    stackPx: number,
  ): void => {
    if (state.status === 'idle' || state.poses.length === 0) {
      root.visible = false;
      return;
    }
    root.visible = true;
    const live = new Set<string>();
    const scale = stackPx > 0 ? stackPx : 1;

    for (const pose of state.poses) {
      const key = stageKey(pose);
      live.add(key);
      const g = acquire(key);
      const size = ROLE_SIZE[pose.role] ?? { w: 0.14, h: 0.24 };
      const w = size.w * scale;
      const h = size.h * scale;
      const fill = state.frozen
        ? FROZEN_FILL
        : (ROLE_FILL[pose.role] ?? 0x8d949e);
      g.clear();
      g.rect(-w / 2, -h, w, h);
      g.fill({ color: fill });
      if (pose.plume && !state.frozen) {
        g.moveTo(-w * 0.28, 0);
        g.lineTo(w * 0.28, 0);
        g.lineTo(0, h * 0.22);
        g.closePath();
        g.fill({ color: PLUME_FILL, alpha: 0.7 });
      }
      g.x = origin.x + pose.x * scale;
      g.y = origin.y - pose.y * scale;
      g.rotation = -pose.rotation;
      g.visible = pose.visible;
    }

    for (const [key, g] of layers) {
      if (live.has(key)) continue;
      g.visible = false;
    }
  };

  const clear = (): void => {
    root.visible = false;
    for (const g of layers.values()) g.visible = false;
  };

  const destroy = (): void => {
    root.destroy({ children: true });
    layers.clear();
  };

  return { sync, clear, destroy };
}

export type PlayView = ReturnType<typeof createPlayView>;
