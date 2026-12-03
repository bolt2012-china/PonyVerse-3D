import { HairStrandConfig } from '../types/pony';
import { bunCoil, onHead, P } from './mlpLorePresets';

export type StrandShape = Omit<HairStrandConfig, 'id' | 'name' | 'region'>;

export interface ManeStrandTemplate {
  id: string;
  label: string;
  /** Pieces that sit on the center line (ponytail, ahoge) are never mirrored. */
  mirrorable: boolean;
  /** Head-local shape on the pony's left side (+x). */
  build(): StrandShape;
}

const pts = (list: P[]) => list.map(([x, y, z]) => ({ x, y, z }));

/** Hanging corkscrew below `start`, centred on (cx, cz). */
function corkscrew(start: P, cx: number, cz: number, top: number, bottom: number, radius: number): P[] {
  const out: P[] = [start];
  const steps = 13;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const a = t * Math.PI * 2 * 3;
    out.push([cx + Math.cos(a) * radius, top + (bottom - top) * t, cz + Math.sin(a) * radius]);
  }
  return out;
}

export const MANE_STRAND_TEMPLATES: ManeStrandTemplate[] = [
  {
    id: 'long_lock',
    label: '长发',
    mirrorable: true,
    build: () => ({
      points: pts([
        onHead(10, 140, 0.28),
        onHead(60, 150, 0.3),
        [0.17, -0.15, -0.3],
        [0.15, -0.5, -0.26],
        [0.12, -0.76, -0.2],
      ]),
      baseRadius: 0.12,
      flatness: 0.4,
      twist: 0.1,
      streakRatio: 0.3,
    }),
  },
  {
    id: 'blunt_bang',
    label: '齐刘海',
    mirrorable: true,
    build: () => ({
      points: pts([
        onHead(6, 20, 0.278),
        [0.06, 0.3, 0.15],
        [0.08, 0.23, 0.27],
        [0.085, 0.13, 0.295],
      ]),
      baseRadius: 0.085,
      flatness: 0.3,
      twist: 0,
      streakRatio: 0,
      tipStyle: 'blunt',
    }),
  },
  {
    id: 'wispy_bang',
    label: '碎刘海',
    mirrorable: true,
    build: () => ({
      points: pts([onHead(6, 15, 0.28), onHead(30, 20, 0.3), onHead(50, 26, 0.305), onHead(68, 32, 0.31, 0.006)]),
      baseRadius: 0.05,
      flatness: 0.38,
      twist: 0.15,
      streakRatio: 0,
    }),
  },
  {
    id: 'side_lock',
    label: '鬓发',
    mirrorable: true,
    build: () => ({
      points: pts([onHead(25, 60, 0.28), [0.24, 0.14, 0.14], [0.29, 0.0, 0.13], [0.29, -0.16, 0.1]]),
      baseRadius: 0.07,
      flatness: 0.34,
      twist: 0,
      streakRatio: 0,
    }),
  },
  {
    id: 'flick',
    label: '外翘碎发',
    mirrorable: true,
    build: () => ({
      points: pts([onHead(40, 95, 0.28), onHead(75, 100, 0.3), onHead(98, 102, 0.32), onHead(106, 110, 0.38, 0.06)]),
      baseRadius: 0.06,
      flatness: 0.38,
      twist: 0.2,
      streakRatio: 0,
    }),
  },
  {
    id: 'curl',
    label: '卷发',
    mirrorable: true,
    build: () => ({
      points: pts(corkscrew(onHead(62, 112, 0.29), 0.27, -0.06, -0.02, -0.42, 0.045)),
      baseRadius: 0.04,
      flatness: 0.8,
      twist: 0,
      streakRatio: 0.2,
    }),
  },
  {
    id: 'ponytail',
    label: '马尾',
    mirrorable: false,
    build: () => ({
      points: pts([
        onHead(30, 175, 0.29),
        [0.02, 0.23, -0.34],
        [0.04, 0.13, -0.46],
        [0.05, -0.15, -0.5],
        [0.03, -0.46, -0.42],
      ]),
      baseRadius: 0.1,
      flatness: 0.5,
      twist: 0.2,
      streakRatio: 0.35,
    }),
  },
  {
    id: 'bun',
    label: '丸子',
    mirrorable: true,
    build: () => ({
      points: pts(bunCoil(0.155, 0.325, -0.06, 0.088)),
      baseRadius: 0.062,
      flatness: 1,
      twist: 0,
      streakRatio: 0.2,
      tipStyle: 'blunt',
    }),
  },
  {
    id: 'ahoge',
    label: '呆毛',
    mirrorable: false,
    build: () => ({
      points: pts([
        [0, 0.272, -0.04],
        [0.015, 0.35, 0.03],
        [0.035, 0.41, 0.11],
        [0.065, 0.385, 0.18],
      ]),
      baseRadius: 0.028,
      flatness: 0.5,
      twist: 0,
      streakRatio: 0,
    }),
  },
  {
    id: 'free',
    label: '自由一缕',
    mirrorable: true,
    build: () => ({
      points: pts([
        [0.0, 0.25, 0.02],
        [0.16, 0.3, 0.14],
        [0.24, 0.14, 0.25],
        [0.2, -0.08, 0.3],
      ]),
      baseRadius: 0.13,
      flatness: 0.44,
      twist: 0.2,
      streakRatio: 0.38,
    }),
  },
];

/** Mirror of a shape across the head's center plane. */
export function mirrorStrandShape(shape: StrandShape): StrandShape {
  return {
    ...shape,
    points: shape.points.map((p) => ({ ...p, x: -p.x })),
    twist: -shape.twist,
  };
}
