import {
  BodyProportions,
  HairStrandConfig,
  ManePresetId,
  PonyBodyType,
  PonyCharacterConfig,
  PonyEyeShape,
  PonySpecies,
  TailPresetId,
} from '../types/pony';

export interface SpeciesMeta {
  id: PonySpecies;
  label: string;
  labelEn: string;
  description: string;
  hasHorn: boolean;
  hasWings: boolean;
  wingStyle: 'feathered' | 'bat' | 'none';
  earStyle: 'equine' | 'bat_tufted' | 'kirin_fluffy';
  hornStyle: 'spiral' | 'kirin_antler' | 'none';
}

export const SPECIES_PRESETS: Record<PonySpecies, SpeciesMeta> = {
  earth_pony: {
    id: 'earth_pony',
    label: '陆马',
    labelEn: 'Earth Pony',
    description: '没有角和翅膀。如苹果嘉儿、碧琪。',
    hasHorn: false,
    hasWings: false,
    wingStyle: 'none',
    earStyle: 'equine',
    hornStyle: 'none',
  },
  pegasus: {
    id: 'pegasus',
    label: '飞马',
    labelEn: 'Pegasus',
    description: '有翅膀。如云宝、柔柔。',
    hasHorn: false,
    hasWings: true,
    wingStyle: 'feathered',
    earStyle: 'equine',
    hornStyle: 'none',
  },
  unicorn: {
    id: 'unicorn',
    label: '独角兽',
    labelEn: 'Unicorn',
    description: '有角。如珍奇、星光熠熠。',
    hasHorn: true,
    hasWings: false,
    wingStyle: 'none',
    earStyle: 'equine',
    hornStyle: 'spiral',
  },
  alicorn: {
    id: 'alicorn',
    label: '天角兽',
    labelEn: 'Alicorn',
    description: '有角也有翅膀。如紫悦、宇宙公主。',
    hasHorn: true,
    hasWings: true,
    wingStyle: 'feathered',
    earStyle: 'equine',
    hornStyle: 'spiral',
  },
  bat_pony: {
    id: 'bat_pony',
    label: '夜骐',
    labelEn: 'Bat Pony',
    description: '蝙蝠翼、尖耳、竖瞳。露娜的夜卫。',
    hasHorn: false,
    hasWings: true,
    wingStyle: 'bat',
    earStyle: 'bat_tufted',
    hornStyle: 'none',
  },
  kirin: {
    id: 'kirin',
    label: '麒麟',
    labelEn: 'Kirin',
    description: '分叉的角。如秋焰。',
    hasHorn: true,
    hasWings: false,
    wingStyle: 'none',
    earStyle: 'kirin_fluffy',
    hornStyle: 'kirin_antler',
  },
};

export interface BodyTypeMeta {
  id: PonyBodyType;
  label: string;
  description: string;
  proportions: BodyProportions;
}

export const BODY_TYPE_PRESETS: Record<PonyBodyType, BodyTypeMeta> = {
  standard_mare: {
    id: 'standard_mare',
    label: '标准',
    description: '动画里主角们的比例。',
    proportions: {
      heightScale: 1.0,
      torsoLength: 0.96,
      torsoThickness: 0.98,
      legLength: 1.0,
      legThickness: 0.98,
      neckLength: 1.02,
      headScale: 1.08,
      muzzleLength: 0.92,
      muzzleSquareness: 0.05,
      hornLength: 1.0,
      wingSpan: 1.0,
      wingFold: 0.22,
    },
  },
  filly: {
    id: 'filly',
    label: '幼驹',
    description: '头大腿短，如小萍花。',
    proportions: {
      heightScale: 0.78,
      torsoLength: 0.84,
      torsoThickness: 0.96,
      legLength: 0.8,
      legThickness: 0.96,
      neckLength: 0.84,
      headScale: 1.24,
      muzzleLength: 0.78,
      muzzleSquareness: 0.0,
      hornLength: 0.72,
      wingSpan: 0.76,
      wingFold: 0.28,
    },
  },
  slender_tall: {
    id: 'slender_tall',
    label: '高挑',
    description: '脖子和腿更长，如露娜。',
    proportions: {
      heightScale: 1.12,
      torsoLength: 1.02,
      torsoThickness: 0.88,
      legLength: 1.18,
      legThickness: 0.88,
      neckLength: 1.22,
      headScale: 0.98,
      muzzleLength: 1.04,
      muzzleSquareness: 0.1,
      hornLength: 1.24,
      wingSpan: 1.18,
      wingFold: 0.15,
    },
  },
  stallion_buff: {
    id: 'stallion_buff',
    label: '壮实',
    description: '胸宽、嘴方，如大麦。',
    proportions: {
      heightScale: 1.14,
      torsoLength: 1.12,
      torsoThickness: 1.2,
      legLength: 1.06,
      legThickness: 1.24,
      neckLength: 1.08,
      headScale: 1.02,
      muzzleLength: 1.2,
      muzzleSquareness: 0.85,
      hornLength: 1.05,
      wingSpan: 1.15,
      wingFold: 0.2,
    },
  },
  royal_alicorn: {
    id: 'royal_alicorn',
    label: '公主',
    description: '更高，角和翅膀更长，如宇宙公主。',
    proportions: {
      heightScale: 1.22,
      torsoLength: 1.08,
      torsoThickness: 0.94,
      legLength: 1.26,
      legThickness: 0.9,
      neckLength: 1.32,
      headScale: 0.96,
      muzzleLength: 1.12,
      muzzleSquareness: 0.15,
      hornLength: 1.48,
      wingSpan: 1.38,
      wingFold: 0.08,
    },
  },
};

export interface EyeShapeMeta {
  id: PonyEyeShape;
  label: string;
  description: string;
}

export const EYE_SHAPE_PRESETS: Record<PonyEyeShape, EyeShapeMeta> = {
  twilight_round: {
    id: 'twilight_round',
    label: '圆眼（紫悦）',
    description: '大而圆，三根睫毛。',
  },
  rarity_glamour: {
    id: 'rarity_glamour',
    label: '猫眼（珍奇）',
    description: '眼尾上挑，带眼影，睫毛浓。',
  },
  fluttershy_gentle: {
    id: 'fluttershy_gentle',
    label: '垂眼（柔柔）',
    description: '眼尾往下，看起来很温柔。',
  },
  rainbow_sporty: {
    id: 'rainbow_sporty',
    label: '半眯（云宝）',
    description: '上眼皮压低，睫毛短。',
  },
  applejack_classic: {
    id: 'applejack_classic',
    label: '方圆眼（苹果嘉儿）',
    description: '略方，脸上有雀斑。',
  },
  bat_slit: {
    id: 'bat_slit',
    label: '竖瞳（夜骐）',
    description: '尖眼角，竖着的瞳孔。',
  },
};

export type P = [number, number, number];
const pts = (list: P[]) => list.map(([x, y, z]) => ({ x, y, z }));

/** A strand plus its mirror across the head's center plane (pony right = -x, left = +x). */
function mirroredPair(
  id: string,
  names: [string, string],
  points: P[],
  props: Omit<HairStrandConfig, 'id' | 'name' | 'region' | 'points'>
): HairStrandConfig[] {
  return [
    { id: `${id}_l`, name: names[0], region: 'mane', points: pts(points), ...props },
    {
      id: `${id}_r`,
      name: names[1],
      region: 'mane',
      points: pts(points.map(([x, y, z]) => [-x, y, z] as P)),
      ...props,
      twist: -props.twist,
    },
  ];
}

/**
 * A bun around (cx, cy, cz): the lock comes up from the scalp and winds a little more than
 * once round a ring tighter than the lock is thick, so the turns close up into a ball.
 * Use it with a round, blunt lock about 0.7 × `radius` thick.
 */
export function bunCoil(cx: number, cy: number, cz: number, radius: number): P[] {
  const ring = radius * 0.55;
  const out: P[] = [[cx * 0.86, cy - radius, cz]];
  const steps = 8;
  for (let k = 0; k <= steps; k++) {
    const t = k / steps;
    const a = t * Math.PI * 2.5;
    out.push([cx + Math.cos(a) * ring, cy + t * radius * 0.3, cz + Math.sin(a) * ring]);
  }
  return out;
}

/** Straight blunt fringe split into three panels so it hugs the curve of the forehead. */
function bluntFringe(cutY: number, streakRatio: number): HairStrandConfig[] {
  return [
    {
      id: 'fringe_center',
      name: '刘海',
      region: 'mane',
      // Runs over the skull (radius 0.275) with just the lock's own thickness in between.
      points: pts([
        [0, 0.25, 0.0],
        [0, 0.292, 0.1],
        [0, 0.24, 0.2],
        [0, cutY, 0.287],
      ]),
      baseRadius: 0.115,
      flatness: 0.19,
      twist: 0,
      streakRatio,
      tipStyle: 'blunt',
    },
    ...mirroredPair(
      'fringe_side',
      ['左刘海', '右刘海'],
      [
        [0.07, 0.25, 0.0],
        [0.105, 0.275, 0.09],
        [0.14, 0.225, 0.165],
        [0.155, cutY, 0.237],
      ],
      { baseRadius: 0.09, flatness: 0.24, twist: 0, streakRatio: 0, tipStyle: 'blunt' }
    ),
  ];
}

/** Point on a sphere around the head center; polar 0 = top, azimuth 0 = face (+z), 90 = pony left (+x). */
export function onHead(polarDeg: number, azimuthDeg: number, r: number, dy = 0): P {
  const p = (polarDeg * Math.PI) / 180;
  const a = (azimuthDeg * Math.PI) / 180;
  return [r * Math.sin(p) * Math.sin(a), r * Math.cos(p) + dy, r * Math.sin(p) * Math.cos(a)];
}

/** Stable per-strand variation so presets look hand-cut but rebuild identically. */
function jitter(seed: number): number {
  const s = Math.sin(seed * 12.9898) * 43758.5453;
  return s - Math.floor(s) - 0.5;
}

/**
 * One choppy layer piece: lies along the scalp from `from` to `to` (polar degrees),
 * puffs out mid-way for volume and flicks up and out at the tip.
 */
function shagLock(
  id: string,
  name: string,
  azimuth: number,
  from: number,
  to: number,
  opts: { r?: number; puff?: number; flick?: number; drift?: number; radius: number; streak?: number }
): HairStrandConfig {
  const r = opts.r ?? 0.29;
  const puff = opts.puff ?? 0.025;
  const flick = opts.flick ?? 0.03;
  const drift = opts.drift ?? 0;
  const lerp = (t: number) => from + (to - from) * t;
  return {
    id,
    name,
    region: 'mane',
    points: pts([
      onHead(from, azimuth, r - 0.012),
      onHead(lerp(0.38), azimuth + drift * 0.35, r + puff),
      onHead(lerp(0.75), azimuth + drift * 0.75, r + puff * 1.1),
      onHead(to, azimuth + drift, r + puff + flick, flick * 0.5),
    ]),
    baseRadius: opts.radius,
    flatness: 0.38,
    twist: 0.15 * Math.sign(azimuth || 1),
    streakRatio: opts.streak ?? 0,
  };
}

/**
 * Wolf cut = shag on top + mullet at the back: dense choppy crown layers that round out the
 * top, wispy curtain bangs, shorter sides around the ears, long thin nape pieces flicking out.
 */
function wolfCutStrands(): HairStrandConfig[] {
  const out: HairStrandConfig[] = [];
  const both = (deg: number) => [deg, -deg];
  const base = (id: string, name: string, points: P[], radius: number): HairStrandConfig => ({
    id,
    name,
    region: 'mane',
    points: pts(points),
    baseRadius: radius,
    flatness: 0.34,
    twist: 0,
    streakRatio: 0,
  });

  // Under-layer that covers the scalp, so the choppy pieces on top never show skin between them.
  out.push(
    base('wolf_base_back', '底层', [onHead(2, 180, 0.278), onHead(45, 180, 0.284), onHead(85, 180, 0.284), onHead(105, 180, 0.28)], 0.2)
  );
  both(105).forEach((a, k) =>
    out.push(base(`wolf_base_side_${k ? 'r' : 'l'}`, '底层', [onHead(8, a, 0.278), onHead(40, a, 0.284), onHead(78, a, 0.282)], 0.15))
  );
  both(40).forEach((a, k) =>
    out.push(base(`wolf_base_front_${k ? 'r' : 'l'}`, '底层', [onHead(4, a, 0.278), onHead(30, a, 0.284), onHead(58, a, 0.282)], 0.13))
  );

  // Curtain bangs: wisps parting at the center and sweeping out, the outer ones longer.
  [
    [6, 64],
    [18, 68],
    [32, 74],
  ].forEach(([az, to], i) =>
    both(az).forEach((a, k) =>
      out.push(
        shagLock(`wolf_bang_${i}${k ? 'r' : 'l'}`, '碎刘海', a, 6, to + jitter(i * 7 + k) * 5, {
          radius: 0.055,
          puff: 0.018,
          flick: 0.012,
          drift: Math.sign(a) * (8 + i * 6),
          streak: i === 0 ? 0.3 : 0,
        })
      )
    )
  );

  // Face-framing pieces down past the cheeks.
  [
    [48, 98],
    [64, 108],
  ].forEach(([az, to], i) =>
    both(az).forEach((a, k) =>
      out.push(
        shagLock(`wolf_frame_${i}${k ? 'r' : 'l'}`, '脸侧碎发', a, 14, to + jitter(i * 5 + k + 20) * 8, {
          radius: 0.048,
          puff: 0.022,
          flick: 0.035,
          drift: Math.sign(a) * 10,
        })
      )
    )
  );

  // Crown shag: short choppy pieces all round the top, set slightly off the scalp for volume.
  [40, 60, 80, 100, 120, 140, 160].forEach((az, i) =>
    both(az).forEach((a, k) =>
      out.push(
        shagLock(`wolf_crown_${i}${k ? 'r' : 'l'}`, '头顶碎发', a, 4, 54 + jitter(i * 3 + k + 40) * 12, {
          r: 0.295,
          radius: 0.075,
          puff: 0.026,
          flick: 0.026,
          drift: Math.sign(a) * 8,
          streak: i % 3 === 0 ? 0.25 : 0,
        })
      )
    )
  );
  out.push(
    shagLock('wolf_crown_back', '头顶碎发', 180, 4, 58, { r: 0.295, radius: 0.08, puff: 0.026, flick: 0.026 })
  );

  // Sides kept short: they end around the ears so the silhouette narrows below the crown.
  [86, 108].forEach((az, i) =>
    both(az).forEach((a, k) =>
      out.push(
        shagLock(`wolf_side_${i}${k ? 'r' : 'l'}`, '侧边碎发', a, 32, 92 + jitter(i + k + 60) * 6, {
          radius: 0.055,
          puff: 0.02,
          flick: 0.04,
          drift: Math.sign(a) * 6,
        })
      )
    )
  );

  // Back layer between the crown and the nape tails.
  [132, 158, 180].forEach((az, i) =>
    (az === 180 ? [180] : both(az)).forEach((a, k) =>
      out.push(
        shagLock(`wolf_mid_${i}${k ? 'r' : 'l'}`, '后层碎发', a, 30, 100 + jitter(i + k + 80) * 8, {
          radius: 0.065,
          puff: 0.03,
          flick: 0.04,
          drift: a === 180 ? 0 : Math.sign(a) * 6,
        })
      )
    )
  );

  // Mullet tails down the neck: thin, staggered lengths, tips flicking outward.
  [-0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15].forEach((x, i) => {
    const side = Math.sign(x);
    const len = 0.42 + (3 - Math.abs(i - 3)) * 0.05 + jitter(i + 100) * 0.06;
    const az = 180 - (x / 0.15) * 34;
    out.push({
      id: `wolf_tail_${i}`,
      name: '狼尾',
      region: 'mane',
      points: pts([
        onHead(76, az, 0.288),
        [x * 1.05, -0.1, -0.315],
        [x * 1.15, -0.1 - len * 0.55, -0.3],
        [x * 1.5 + side * 0.07, -0.1 - len, -0.24],
      ]),
      baseRadius: i === 3 ? 0.055 : 0.045,
      flatness: 0.42,
      twist: 0.3 * (side || 1),
      streakRatio: i === 3 ? 0.35 : 0,
    });
  });

  return out;
}

/**
 * Show-accurate plush 3D spline strands for Mane presets in Head-local coordinates.
 */
export function buildManePresetStrands(preset: ManePresetId): HairStrandConfig[] {
  switch (preset) {
    // Hime cut: three blunt sections - brow-length fringe, cheek-length sidelocks, long straight back.
    case 'hime_cut':
      return [
        ...bluntFringe(0.13, 0.3),
        ...mirroredPair(
          'hime_sidelock',
          ['左鬓发', '右鬓发'],
          [
            [0.16, 0.22, 0.05],
            [0.25, 0.14, 0.11],
            [0.29, 0.0, 0.12],
            [0.29, -0.13, 0.11],
          ],
          { baseRadius: 0.075, flatness: 0.34, twist: 0, streakRatio: 0, tipStyle: 'blunt' }
        ),
        {
          id: 'hime_back',
          name: '后发',
          region: 'mane',
          points: pts([
            [0, 0.25, -0.06],
            [0, 0.18, -0.26],
            [0, -0.12, -0.33],
            [0, -0.46, -0.3],
            [0, -0.78, -0.26],
          ]),
          baseRadius: 0.17,
          flatness: 0.38,
          twist: 0,
          streakRatio: 0.3,
          tipStyle: 'blunt',
        },
        ...mirroredPair(
          'hime_back_side',
          ['左后发', '右后发'],
          [
            [0.09, 0.22, -0.04],
            [0.2, 0.08, -0.2],
            [0.22, -0.2, -0.26],
            [0.2, -0.5, -0.22],
            [0.18, -0.78, -0.18],
          ],
          { baseRadius: 0.12, flatness: 0.4, twist: 0.06, streakRatio: 0, tipStyle: 'blunt' }
        ),
      ];

    // Center part: two symmetric curtain locks lifting off the part and curving past the cheeks.
    case 'center_part':
      return [
        ...mirroredPair(
          'curtain',
          ['左帘', '右帘'],
          [
            [0.015, 0.27, 0.04],
            [0.08, 0.3, 0.17],
            [0.2, 0.2, 0.24],
            [0.27, 0.04, 0.19],
            [0.28, -0.16, 0.1],
          ],
          { baseRadius: 0.1, flatness: 0.36, twist: 0.12, streakRatio: 0.35 }
        ),
        ...mirroredPair(
          'center_back',
          ['左后发', '右后发'],
          [
            [0.03, 0.25, -0.05],
            [0.14, 0.14, -0.24],
            [0.19, -0.14, -0.29],
            [0.19, -0.44, -0.23],
            [0.15, -0.68, -0.17],
          ],
          { baseRadius: 0.14, flatness: 0.4, twist: 0.1, streakRatio: 0.3 }
        ),
      ];

    // Twin tails: tied level, a bit above the ears; each tail springs up and out before it falls.
    case 'twin_tails':
      return [
        ...bluntFringe(0.14, 0.25),
        {
          id: 'twin_back',
          name: '后脑',
          region: 'mane',
          points: pts([
            [0, 0.25, -0.08],
            [0, 0.12, -0.25],
            [0, -0.06, -0.28],
          ]),
          baseRadius: 0.16,
          flatness: 0.42,
          twist: 0,
          streakRatio: 0,
        },
        ...mirroredPair(
          'twin_tail',
          ['左马尾', '右马尾'],
          [
            [0.19, 0.21, -0.07],
            [0.32, 0.28, -0.12],
            [0.43, 0.1, -0.16],
            [0.45, -0.24, -0.14],
            [0.4, -0.62, -0.1],
          ],
          { baseRadius: 0.095, flatness: 0.72, twist: 0.2, streakRatio: 0.35 }
        ),
        ...mirroredPair(
          'twin_tie',
          ['左发圈', '右发圈'],
          [
            [0.2, 0.215, -0.075],
            [0.245, 0.235, -0.09],
          ],
          {
            baseRadius: 0.08,
            flatness: 1,
            twist: 0,
            streakRatio: 0,
            tipStyle: 'blunt',
            primaryColor: '#ff5c9a',
          }
        ),
      ];

    // Odango: two round buns set high, about 45 degrees off the crown, not over the ears.
    case 'odango_buns':
      return [
        ...bluntFringe(0.15, 0.2),
        {
          id: 'odango_back',
          name: '后脑',
          region: 'mane',
          points: pts([
            [0, 0.25, -0.07],
            [0, 0.1, -0.26],
            [0, -0.1, -0.27],
          ]),
          baseRadius: 0.17,
          flatness: 0.42,
          twist: 0,
          streakRatio: 0,
        },
        {
          id: 'odango_bun_l',
          name: '左丸子',
          region: 'mane',
          points: pts(bunCoil(0.155, 0.325, -0.06, 0.088)),
          baseRadius: 0.062,
          flatness: 1,
          twist: 0,
          streakRatio: 0.2,
          tipStyle: 'blunt',
        },
        {
          id: 'odango_bun_r',
          name: '右丸子',
          region: 'mane',
          points: pts(bunCoil(-0.155, 0.325, -0.06, 0.088)),
          baseRadius: 0.062,
          flatness: 1,
          twist: 0,
          streakRatio: 0.2,
          tipStyle: 'blunt',
        },
        ...mirroredPair(
          'odango_tendril',
          ['左鬓角', '右鬓角'],
          [
            [0.17, 0.2, 0.08],
            [0.25, 0.08, 0.14],
            [0.27, -0.06, 0.13],
          ],
          { baseRadius: 0.035, flatness: 0.5, twist: 0.3, streakRatio: 0 }
        ),
      ];

    // Wolf cut: short choppy volume on the crown, wispy face-framing pieces, long tapered nape.
    case 'wolf_cut':
      return wolfCutStrands();
    case 'twilight_straight':
      return [
        {
          id: 'mane_bang_center',
          name: '刘海',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.24, z: -0.02 },
            { x: 0.0, y: 0.292, z: 0.1 },
            { x: 0.0, y: 0.24, z: 0.2 },
            { x: 0.0, y: 0.135, z: 0.29 },
          ],
          baseRadius: 0.17,
          flatness: 0.135,
          twist: 0.0,
          streakRatio: 0.42,
          tipStyle: 'blunt',
        },
        {
          id: 'mane_bang_right',
          name: '右侧鬓发',
          region: 'mane',
          points: [
            { x: 0.06, y: 0.23, z: 0.0 },
            { x: 0.14, y: 0.245, z: 0.11 },
            { x: 0.19, y: 0.14, z: 0.2 },
            { x: 0.2, y: 0.02, z: 0.235 },
          ],
          baseRadius: 0.105,
          flatness: 0.38,
          twist: 0.18,
          streakRatio: 0.0,
          tipStyle: 'blunt',
        },
        {
          id: 'mane_crest_back',
          name: '后颈长发',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.24, z: -0.05 },
            { x: 0.06, y: 0.14, z: -0.26 },
            { x: 0.12, y: -0.14, z: -0.32 },
            { x: 0.14, y: -0.4, z: -0.26 },
            { x: 0.13, y: -0.62, z: -0.22 },
          ],
          baseRadius: 0.165,
          flatness: 0.4,
          twist: 0.12,
          streakRatio: 0.4,
          tipStyle: 'blunt',
        },
        {
          id: 'mane_neck_secondary',
          name: '左侧鬓发',
          region: 'mane',
          points: [
            { x: -0.04, y: 0.21, z: -0.08 },
            { x: -0.12, y: 0.04, z: -0.26 },
            { x: -0.13, y: -0.3, z: -0.3 },
            { x: -0.12, y: -0.6, z: -0.26 },
          ],
          baseRadius: 0.125,
          flatness: 0.42,
          twist: -0.12,
          streakRatio: 0.28,
          tipStyle: 'blunt',
        },
      ];

    case 'rainbow_spiky':
      return [
        {
          id: 'mane_spike_front_1',
          name: '刘海',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.23, z: 0.02 },
            { x: 0.03, y: 0.33, z: 0.18 },
            { x: 0.08, y: 0.28, z: 0.34 },
            { x: 0.12, y: 0.2, z: 0.42 },
          ],
          baseRadius: 0.13,
          flatness: 0.44,
          twist: 0.12,
          streakRatio: 0.5,
        },
        {
          id: 'mane_spike_front_2',
          name: '侧边碎发',
          region: 'mane',
          points: [
            { x: 0.06, y: 0.22, z: 0.02 },
            { x: 0.17, y: 0.24, z: 0.16 },
            { x: 0.24, y: 0.16, z: 0.31 },
            { x: 0.28, y: 0.08, z: 0.38 },
          ],
          baseRadius: 0.1,
          flatness: 0.45,
          twist: 0.22,
          streakRatio: 0.52,
        },
        {
          id: 'mane_spike_back_upper',
          name: '头顶翘发',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.24, z: -0.04 },
            { x: 0.0, y: 0.26, z: -0.25 },
            { x: 0.03, y: 0.16, z: -0.44 },
            { x: 0.05, y: 0.1, z: -0.58 },
          ],
          baseRadius: 0.135,
          flatness: 0.45,
          twist: 0.0,
          streakRatio: 0.5,
        },
        {
          id: 'mane_spike_back_lower',
          name: '后颈碎发',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.14, z: -0.12 },
            { x: 0.06, y: -0.06, z: -0.32 },
            { x: 0.1, y: -0.28, z: -0.46 },
            { x: 0.12, y: -0.46, z: -0.54 },
          ],
          baseRadius: 0.14,
          flatness: 0.45,
          twist: 0.1,
          streakRatio: 0.5,
        },
      ];

    case 'pinkie_curly':
      return [
        {
          id: 'mane_poof_front',
          name: '前卷',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.23, z: 0.03 },
            { x: -0.07, y: 0.36, z: 0.17 },
            { x: 0.11, y: 0.33, z: 0.29 },
            { x: -0.03, y: 0.19, z: 0.35 },
            { x: 0.06, y: 0.13, z: 0.28 },
          ],
          baseRadius: 0.165,
          flatness: 0.85,
          twist: 0.85,
          streakRatio: 0.22,
        },
        {
          id: 'mane_poof_crown',
          name: '头顶卷',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.24, z: -0.04 },
            { x: 0.13, y: 0.34, z: -0.18 },
            { x: -0.11, y: 0.2, z: -0.32 },
            { x: 0.14, y: 0.0, z: -0.36 },
            { x: 0.02, y: -0.2, z: -0.29 },
          ],
          baseRadius: 0.18,
          flatness: 0.9,
          twist: 1.1,
          streakRatio: 0.25,
        },
        {
          id: 'mane_poof_neck',
          name: '后颈卷',
          region: 'mane',
          points: [
            { x: 0.03, y: -0.02, z: -0.16 },
            { x: 0.16, y: -0.22, z: -0.32 },
            { x: -0.06, y: -0.42, z: -0.35 },
            { x: 0.1, y: -0.58, z: -0.24 },
          ],
          baseRadius: 0.165,
          flatness: 0.88,
          twist: 0.9,
          streakRatio: 0.2,
        },
      ];

    case 'rarity_coils':
      return [
        {
          id: 'mane_coil_front',
          name: '前波浪',
          region: 'mane',
          points: [
            { x: -0.04, y: 0.24, z: 0.04 },
            { x: 0.14, y: 0.31, z: 0.19 },
            { x: 0.23, y: 0.16, z: 0.26 },
            { x: 0.17, y: -0.02, z: 0.21 },
            { x: 0.25, y: -0.1, z: 0.28 },
          ],
          baseRadius: 0.145,
          flatness: 0.56,
          twist: 1.25,
          streakRatio: 0.36,
        },
        {
          id: 'mane_coil_back_main',
          name: '大卷',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.23, z: -0.05 },
            { x: 0.16, y: 0.14, z: -0.25 },
            { x: 0.07, y: -0.12, z: -0.36 },
            { x: 0.22, y: -0.36, z: -0.3 },
            { x: 0.11, y: -0.58, z: -0.2 },
            { x: 0.2, y: -0.68, z: -0.28 },
          ],
          baseRadius: 0.165,
          flatness: 0.62,
          twist: 1.55,
          streakRatio: 0.38,
        },
        {
          id: 'mane_coil_back_inner',
          name: '内层卷',
          region: 'mane',
          points: [
            { x: -0.04, y: 0.18, z: -0.1 },
            { x: -0.15, y: -0.04, z: -0.28 },
            { x: -0.07, y: -0.32, z: -0.33 },
            { x: -0.16, y: -0.54, z: -0.24 },
          ],
          baseRadius: 0.125,
          flatness: 0.58,
          twist: -1.15,
          streakRatio: 0.28,
        },
      ];

    case 'fluttershy_flowing':
      return [
        {
          id: 'mane_flow_swept_bang',
          name: '侧刘海',
          region: 'mane',
          points: [
            { x: -0.04, y: 0.24, z: 0.03 },
            { x: 0.12, y: 0.26, z: 0.2 },
            { x: 0.23, y: 0.08, z: 0.25 },
            { x: 0.24, y: -0.2, z: 0.21 },
            { x: 0.16, y: -0.42, z: 0.26 },
          ],
          baseRadius: 0.14,
          flatness: 0.42,
          twist: 0.3,
          streakRatio: 0.28,
        },
        {
          id: 'mane_flow_drape_long',
          name: '长发',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.24, z: -0.05 },
            { x: 0.13, y: 0.08, z: -0.26 },
            { x: 0.2, y: -0.24, z: -0.3 },
            { x: 0.18, y: -0.58, z: -0.22 },
            { x: 0.25, y: -0.82, z: -0.12 },
          ],
          baseRadius: 0.165,
          flatness: 0.44,
          twist: 0.25,
          streakRatio: 0.32,
        },
        {
          id: 'mane_flow_left_soft',
          name: '左侧长发',
          region: 'mane',
          points: [
            { x: -0.05, y: 0.2, z: -0.07 },
            { x: -0.15, y: -0.02, z: -0.24 },
            { x: -0.17, y: -0.34, z: -0.26 },
            { x: -0.1, y: -0.62, z: -0.18 },
          ],
          baseRadius: 0.125,
          flatness: 0.46,
          twist: -0.2,
          streakRatio: 0.22,
        },
      ];

    case 'applejack_tied':
      return [
        {
          id: 'mane_aj_forelock',
          name: '刘海',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.24, z: 0.04 },
            { x: 0.08, y: 0.28, z: 0.21 },
            { x: 0.14, y: 0.16, z: 0.31 },
            { x: 0.11, y: 0.04, z: 0.32 },
          ],
          baseRadius: 0.135,
          flatness: 0.44,
          twist: 0.12,
          streakRatio: 0.22,
        },
        {
          id: 'mane_aj_ponytail',
          name: '马尾',
          region: 'mane',
          points: [
            { x: 0.0, y: 0.23, z: -0.05 },
            { x: 0.04, y: 0.02, z: -0.26 },
            { x: 0.06, y: -0.28, z: -0.32 },
            { x: 0.04, y: -0.48, z: -0.28 },
            { x: 0.08, y: -0.7, z: -0.36 },
          ],
          baseRadius: 0.16,
          flatness: 0.56,
          twist: 0.08,
          streakRatio: 0.25,
        },
      ];
  }
}

export function buildTailPresetStrands(preset: TailPresetId): HairStrandConfig[] {
  switch (preset) {
    case 'twilight_straight':
      return [
        {
          id: 'tail_twilight_main',
          name: '尾巴',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: 0.0, y: 0.14, z: -0.22 },
            { x: 0.0, y: -0.06, z: -0.42 },
            { x: 0.0, y: -0.4, z: -0.47 },
            { x: 0.0, y: -0.7, z: -0.45 },
          ],
          baseRadius: 0.185,
          flatness: 0.46,
          twist: 0.0,
          streakRatio: 0.42,
          tipStyle: 'blunt',
        },
        {
          id: 'tail_twilight_side',
          name: '尾巴内层',
          region: 'tail',
          points: [
            { x: 0.02, y: -0.01, z: -0.01 },
            { x: 0.05, y: 0.08, z: -0.2 },
            { x: 0.04, y: -0.18, z: -0.38 },
            { x: 0.03, y: -0.66, z: -0.4 },
          ],
          baseRadius: 0.14,
          flatness: 0.48,
          twist: 0.08,
          streakRatio: 0.28,
          tipStyle: 'blunt',
        },
      ];

    case 'rainbow_layered':
      return [
        {
          id: 'tail_rd_top',
          name: '上层',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: 0.0, y: 0.22, z: -0.22 },
            { x: 0.04, y: 0.14, z: -0.48 },
            { x: 0.06, y: -0.04, z: -0.64 },
          ],
          baseRadius: 0.15,
          flatness: 0.48,
          twist: 0.12,
          streakRatio: 0.5,
        },
        {
          id: 'tail_rd_mid',
          name: '中层',
          region: 'tail',
          points: [
            { x: 0.0, y: -0.01, z: 0.0 },
            { x: -0.04, y: 0.08, z: -0.26 },
            { x: -0.06, y: -0.14, z: -0.5 },
            { x: -0.04, y: -0.36, z: -0.62 },
          ],
          baseRadius: 0.155,
          flatness: 0.48,
          twist: -0.12,
          streakRatio: 0.5,
        },
        {
          id: 'tail_rd_low',
          name: '下层',
          region: 'tail',
          points: [
            { x: 0.0, y: -0.02, z: 0.0 },
            { x: 0.03, y: -0.05, z: -0.22 },
            { x: 0.05, y: -0.32, z: -0.44 },
            { x: 0.02, y: -0.58, z: -0.52 },
          ],
          baseRadius: 0.14,
          flatness: 0.48,
          twist: 0.08,
          streakRatio: 0.5,
        },
      ];

    case 'pinkie_poofy':
      return [
        {
          id: 'tail_pinkie_cloud_1',
          name: '蓬蓬尾',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: 0.12, y: 0.24, z: -0.22 },
            { x: -0.14, y: 0.08, z: -0.44 },
            { x: 0.14, y: -0.22, z: -0.5 },
            { x: -0.06, y: -0.48, z: -0.34 },
            { x: 0.08, y: -0.56, z: -0.42 },
          ],
          baseRadius: 0.21,
          flatness: 0.9,
          twist: 1.2,
          streakRatio: 0.25,
        },
        {
          id: 'tail_pinkie_cloud_2',
          name: '副卷',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: -0.14, y: 0.16, z: -0.2 },
            { x: 0.1, y: -0.08, z: -0.36 },
            { x: -0.12, y: -0.34, z: -0.4 },
          ],
          baseRadius: 0.175,
          flatness: 0.88,
          twist: -1.0,
          streakRatio: 0.2,
        },
      ];

    case 'rarity_curled':
      return [
        {
          id: 'tail_rarity_spiral',
          name: '卷尾',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: 0.12, y: 0.18, z: -0.22 },
            { x: -0.1, y: -0.04, z: -0.42 },
            { x: 0.16, y: -0.3, z: -0.44 },
            { x: -0.06, y: -0.54, z: -0.34 },
            { x: 0.12, y: -0.66, z: -0.42 },
          ],
          baseRadius: 0.185,
          flatness: 0.64,
          twist: 1.65,
          streakRatio: 0.36,
        },
      ];

    case 'fluttershy_swept':
      return [
        {
          id: 'tail_flutter_long',
          name: '长尾',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: 0.04, y: 0.1, z: -0.22 },
            { x: 0.08, y: -0.2, z: -0.42 },
            { x: 0.06, y: -0.58, z: -0.46 },
            { x: 0.12, y: -0.78, z: -0.3 },
            { x: 0.16, y: -0.8, z: -0.14 },
          ],
          baseRadius: 0.19,
          flatness: 0.48,
          twist: 0.32,
          streakRatio: 0.3,
        },
      ];

    case 'applejack_banded':
      return [
        {
          id: 'tail_aj_banded',
          name: '扎束尾',
          region: 'tail',
          points: [
            { x: 0.0, y: 0.0, z: 0.0 },
            { x: 0.0, y: 0.12, z: -0.2 },
            { x: 0.0, y: -0.16, z: -0.36 },
            { x: 0.0, y: -0.44, z: -0.38 },
            { x: 0.02, y: -0.68, z: -0.46 },
          ],
          baseRadius: 0.18,
          flatness: 0.58,
          twist: 0.05,
          streakRatio: 0.25,
        },
      ];
  }
}

export const BUILTIN_CUTIE_MARKS: Record<
  string,
  { id: string; label: string; svgDataUrl: string }
> = {
  twilight_star: {
    id: 'twilight_star',
    label: '紫悦 · 星星',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <g transform="translate(128,128)">
          <polygon points="0,-92 20,-28 84,-42 36,6 84,48 18,32 0,96 -18,32 -84,48 -36,6 -84,-42 -20,-28" fill="#e14189"/>
          <polygon points="0,-54 11,-15 48,-24 20,4 48,26 10,18 0,56 -10,18 -48,26 -20,4 -48,-24 -11,-15" fill="#ffffff" opacity="0.35"/>
          <polygon points="0,-112 4,-98 18,-94 4,-90 0,-76 -4,-90 -18,-94 -4,-98" fill="#ffffff"/>
          <polygon points="78,-78 82,-64 96,-60 82,-56 78,-42 74,-56 60,-60 74,-64" fill="#ffffff"/>
          <polygon points="92,18 96,32 110,36 96,40 92,54 88,40 74,36 88,32" fill="#ffffff"/>
          <polygon points="-78,-74 -74,-60 -60,-56 -74,-52 -78,-38 -82,-52 -96,-56 -82,-60" fill="#ffffff"/>
          <polygon points="-86,28 -82,42 -68,46 -82,50 -86,64 -90,50 -104,46 -90,42" fill="#ffffff"/>
        </g>
      </svg>`),
  },
  rainbow_lightning: {
    id: 'rainbow_lightning',
    label: '云宝 · 闪电云',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <polygon points="118,95 76,162 114,162 92,232 162,146 124,146 154,95" fill="#ff3b30"/>
        <polygon points="132,95 92,162 124,162 106,224 172,146 138,146 166,95" fill="#ffcc00"/>
        <polygon points="146,95 108,162 136,162 120,214 184,146 152,146 178,95" fill="#007aff"/>
        <path d="M64,108 C42,108 32,88 48,72 C52,50 82,42 102,56 C118,38 156,42 166,66 C192,66 204,92 184,108 Z" fill="#ffffff" stroke="#8ecae6" stroke-width="6"/>
      </svg>`),
  },
  pinkie_balloons: {
    id: 'pinkie_balloons',
    label: '碧琪 · 气球',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <path d="M84,126 Q92,175 112,224" stroke="#5cc8ff" stroke-width="5" fill="none"/>
        <path d="M128,110 Q128,168 124,224" stroke="#ffe047" stroke-width="5" fill="none"/>
        <path d="M172,130 Q162,178 136,224" stroke="#5cc8ff" stroke-width="5" fill="none"/>
        <ellipse cx="82" cy="88" rx="30" ry="38" fill="#5cc8ff"/>
        <ellipse cx="128" cy="68" rx="32" ry="40" fill="#ffe047"/>
        <ellipse cx="174" cy="92" rx="30" ry="38" fill="#5cc8ff"/>
      </svg>`),
  },
  rarity_diamonds: {
    id: 'rarity_diamonds',
    label: '珍奇 · 宝石',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <polygon points="128,24 162,76 128,128 94,76" fill="#3da5ff" stroke="#1b5ea8" stroke-width="5"/>
        <polygon points="82,110 114,158 82,206 50,158" fill="#5cb8ff" stroke="#1b5ea8" stroke-width="5"/>
        <polygon points="174,110 206,158 174,206 142,158" fill="#5cb8ff" stroke="#1b5ea8" stroke-width="5"/>
      </svg>`),
  },
  applejack_apples: {
    id: 'applejack_apples',
    label: '苹果嘉儿 · 苹果',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <g transform="translate(128,74)">
          <circle cx="-12" cy="4" r="24" fill="#e63946"/>
          <circle cx="12" cy="4" r="24" fill="#e63946"/>
          <path d="M0,-22 L6,-36" stroke="#6b4423" stroke-width="6" stroke-linecap="round"/>
          <ellipse cx="14" cy="-30" rx="12" ry="6" transform="rotate(-20 14 -30)" fill="#52b788"/>
        </g>
        <g transform="translate(82,156)">
          <circle cx="-11" cy="4" r="22" fill="#e63946"/>
          <circle cx="11" cy="4" r="22" fill="#e63946"/>
          <path d="M0,-20 L5,-32" stroke="#6b4423" stroke-width="5" stroke-linecap="round"/>
          <ellipse cx="12" cy="-26" rx="10" ry="5" transform="rotate(-20 12 -26)" fill="#52b788"/>
        </g>
        <g transform="translate(174,156)">
          <circle cx="-11" cy="4" r="22" fill="#e63946"/>
          <circle cx="11" cy="4" r="22" fill="#e63946"/>
          <path d="M0,-20 L5,-32" stroke="#6b4423" stroke-width="5" stroke-linecap="round"/>
          <ellipse cx="12" cy="-26" rx="10" ry="5" transform="rotate(-20 12 -26)" fill="#52b788"/>
        </g>
      </svg>`),
  },
  fluttershy_butterflies: {
    id: 'fluttershy_butterflies',
    label: '柔柔 · 蝴蝶',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <g transform="translate(128,72)">
          <ellipse cx="-18" cy="-8" rx="18" ry="14" transform="rotate(-25 -18 -8)" fill="#ff85c0"/>
          <ellipse cx="18" cy="-8" rx="18" ry="14" transform="rotate(25 18 -8)" fill="#ff85c0"/>
          <ellipse cx="-14" cy="12" rx="13" ry="10" transform="rotate(20 -14 12)" fill="#ffadd2"/>
          <ellipse cx="14" cy="12" rx="13" ry="10" transform="rotate(-20 14 12)" fill="#ffadd2"/>
          <rect x="-3" y="-18" width="6" height="36" rx="3" fill="#2ec4b6"/>
        </g>
        <g transform="translate(80,156)">
          <ellipse cx="-16" cy="-7" rx="16" ry="12" transform="rotate(-25 -16 -7)" fill="#ff85c0"/>
          <ellipse cx="16" cy="-7" rx="16" ry="12" transform="rotate(25 16 -7)" fill="#ff85c0"/>
          <rect x="-3" y="-15" width="6" height="30" rx="3" fill="#2ec4b6"/>
        </g>
        <g transform="translate(176,156)">
          <ellipse cx="-16" cy="-7" rx="16" ry="12" transform="rotate(-25 -16 -7)" fill="#ff85c0"/>
          <ellipse cx="16" cy="-7" rx="16" ry="12" transform="rotate(25 16 -7)" fill="#ff85c0"/>
          <rect x="-3" y="-15" width="6" height="30" rx="3" fill="#2ec4b6"/>
        </g>
      </svg>`),
  },
  celestia_sun: {
    id: 'celestia_sun',
    label: '宇宙公主 · 太阳',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <g transform="translate(128,128)">
          <polygon points="0,-104 16,-54 58,-88 38,-38 94,-48 52,-10 104,12 50,24 84,68 32,46 38,100 0,58 -38,100 -32,46 -84,68 -50,24 -104,12 -52,-10 -94,-48 -38,-38 -58,-88 -16,-54" fill="#ffb703"/>
          <circle cx="0" cy="0" r="46" fill="#ffd166" stroke="#fb8500" stroke-width="6"/>
        </g>
      </svg>`),
  },
  luna_moon: {
    id: 'luna_moon',
    label: '露娜 · 月亮',
    svgDataUrl:
      'data:image/svg+xml;utf8,' +
      encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256">
        <ellipse cx="128" cy="132" rx="86" ry="74" fill="#1d1848"/>
        <path d="M138,68 A54,54 0 1,0 166,172 A42,42 0 1,1 138,68 Z" fill="#a9def9"/>
      </svg>`),
  },
};

export interface CharacterTemplate {
  id: string;
  label: string;
  subtitle: string;
  createConfig: () => PonyCharacterConfig;
}

export const CHARACTER_TEMPLATES: CharacterTemplate[] = [
  {
    id: 'twilight_sparkle',
    label: '紫悦',
    subtitle: '天角兽',
    createConfig: () => ({
      name: 'Twilight Sparkle',
      characterPresetId: 'twilight_sparkle',
      species: 'alicorn',
      bodyType: 'standard_mare',
      proportions: { ...BODY_TYPE_PRESETS.standard_mare.proportions },
      coatColor: '#d3a7eb',
      coatSecondaryColor: '#be8ee0',
      hoofColor: '#c797e3',
      hornGlowColor: '#ff5cb8',
      hornGlowActive: true,
      manePrimaryColor: '#2b356e',
      maneSecondaryColor: '#ef3e96',
      maneTernaryColor: '#854ec2',
      manePreset: 'twilight_straight',
      tailPreset: 'twilight_straight',
      eye: {
        shape: 'twilight_round',
        irisPrimaryColor: '#5c2a86',
        irisSecondaryColor: '#c38ef0',
        scleraColor: '#ffffff',
        eyeshadowColor: '#b382d4',
        freckles: false,
        pupilScale: 0.85,
        irisScale: 1.02,
        gazeX: 0.0,
        gazeY: 0.0,
        eyelidUpper: 0.05,
        eyelidLower: 0.0,
        eyelashes: true,
        highlightStyle: 'classic_dual',
      },
      maneStrands: buildManePresetStrands('twilight_straight'),
      tailStrands: buildTailPresetStrands('twilight_straight'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.twilight_star.svgDataUrl,
        presetName: 'twilight_star',
        position: { x: 0.21, y: 0.8, z: -0.3 },
        scale: 0.22,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'princess_tiara',
        eyewear: 'none',
        neckwear: 'none',
        legwear: 'none',
        accentColor: '#ffd166',
      },
      etherealHairFlow: false,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'rainbow_dash',
    label: '云宝',
    subtitle: '飞马',
    createConfig: () => ({
      name: 'Rainbow Dash',
      characterPresetId: 'rainbow_dash',
      species: 'pegasus',
      bodyType: 'standard_mare',
      proportions: {
        ...BODY_TYPE_PRESETS.standard_mare.proportions,
        wingFold: 0.05,
        wingSpan: 1.12,
      },
      coatColor: '#98dbf7',
      coatSecondaryColor: '#78c8eb',
      hoofColor: '#88d2f2',
      hornGlowColor: '#5ce1e6',
      hornGlowActive: false,
      manePrimaryColor: '#ff4238',
      maneSecondaryColor: '#ffea54',
      maneTernaryColor: '#1eaaf1',
      manePreset: 'rainbow_spiky',
      tailPreset: 'rainbow_layered',
      eye: {
        shape: 'rainbow_sporty',
        irisPrimaryColor: '#c91f75',
        irisSecondaryColor: '#ff7eb6',
        scleraColor: '#ffffff',
        eyeshadowColor: '#78c8eb',
        freckles: false,
        pupilScale: 0.82,
        irisScale: 0.98,
        gazeX: 0.04,
        gazeY: 0.02,
        eyelidUpper: 0.14,
        eyelidLower: 0.0,
        eyelashes: true,
        highlightStyle: 'classic_dual',
      },
      maneStrands: buildManePresetStrands('rainbow_spiky'),
      tailStrands: buildTailPresetStrands('rainbow_layered'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.rainbow_lightning.svgDataUrl,
        presetName: 'rainbow_lightning',
        position: { x: 0.21, y: 0.8, z: -0.3 },
        scale: 0.23,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'none',
        eyewear: 'wonderbolt_goggles',
        neckwear: 'none',
        legwear: 'none',
        accentColor: '#ffd166',
      },
      etherealHairFlow: false,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'pinkie_pie',
    label: '碧琪',
    subtitle: '陆马',
    createConfig: () => ({
      name: 'Pinkie Pie',
      characterPresetId: 'pinkie_pie',
      species: 'earth_pony',
      bodyType: 'standard_mare',
      proportions: {
        ...BODY_TYPE_PRESETS.standard_mare.proportions,
        torsoThickness: 1.03,
      },
      coatColor: '#fcb8d6',
      coatSecondaryColor: '#f59bc4',
      hoofColor: '#f7a6cb',
      hornGlowColor: '#ff66b2',
      hornGlowActive: false,
      manePrimaryColor: '#ed458d',
      maneSecondaryColor: '#ff70b8',
      maneTernaryColor: '#d81b60',
      manePreset: 'pinkie_curly',
      tailPreset: 'pinkie_poofy',
      eye: {
        shape: 'twilight_round',
        irisPrimaryColor: '#2996d8',
        irisSecondaryColor: '#8ae0ff',
        scleraColor: '#ffffff',
        eyeshadowColor: '#ff85c0',
        freckles: false,
        pupilScale: 0.9,
        irisScale: 1.08,
        gazeX: 0.0,
        gazeY: 0.0,
        eyelidUpper: 0.0,
        eyelidLower: 0.1,
        eyelashes: true,
        highlightStyle: 'sparkle',
      },
      maneStrands: buildManePresetStrands('pinkie_curly'),
      tailStrands: buildTailPresetStrands('pinkie_poofy'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.pinkie_balloons.svgDataUrl,
        presetName: 'pinkie_balloons',
        position: { x: 0.22, y: 0.8, z: -0.3 },
        scale: 0.22,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'hair_bow',
        eyewear: 'none',
        neckwear: 'bowtie_collar',
        legwear: 'striped_socks',
        accentColor: '#5cc8ff',
      },
      etherealHairFlow: false,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'rarity',
    label: '珍奇',
    subtitle: '独角兽',
    createConfig: () => ({
      name: 'Rarity',
      characterPresetId: 'rarity',
      species: 'unicorn',
      bodyType: 'slender_tall',
      proportions: {
        ...BODY_TYPE_PRESETS.slender_tall.proportions,
        heightScale: 1.03,
      },
      coatColor: '#f5f6fa',
      coatSecondaryColor: '#e4e7f2',
      hoofColor: '#eaecf5',
      hornGlowColor: '#66c2ff',
      hornGlowActive: true,
      manePrimaryColor: '#5e3c96',
      maneSecondaryColor: '#8658c2',
      maneTernaryColor: '#432870',
      manePreset: 'rarity_coils',
      tailPreset: 'rarity_curled',
      eye: {
        shape: 'rarity_glamour',
        irisPrimaryColor: '#1b6ca8',
        irisSecondaryColor: '#72c3fc',
        scleraColor: '#ffffff',
        eyeshadowColor: '#5cb8ff',
        freckles: false,
        pupilScale: 0.82,
        irisScale: 0.98,
        gazeX: -0.04,
        gazeY: 0.0,
        eyelidUpper: 0.16,
        eyelidLower: 0.0,
        eyelashes: true,
        highlightStyle: 'classic_dual',
      },
      maneStrands: buildManePresetStrands('rarity_coils'),
      tailStrands: buildTailPresetStrands('rarity_curled'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.rarity_diamonds.svgDataUrl,
        presetName: 'rarity_diamonds',
        position: { x: 0.2, y: 0.84, z: -0.3 },
        scale: 0.22,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'none',
        eyewear: 'none',
        neckwear: 'royal_peytral',
        legwear: 'none',
        accentColor: '#5cb8ff',
      },
      etherealHairFlow: false,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'fluttershy',
    label: '柔柔',
    subtitle: '飞马',
    createConfig: () => ({
      name: 'Fluttershy',
      characterPresetId: 'fluttershy',
      species: 'pegasus',
      bodyType: 'standard_mare',
      proportions: {
        ...BODY_TYPE_PRESETS.standard_mare.proportions,
        wingFold: 0.68,
      },
      coatColor: '#fff6a6',
      coatSecondaryColor: '#f7e782',
      hoofColor: '#faec91',
      hornGlowColor: '#ff99cc',
      hornGlowActive: false,
      manePrimaryColor: '#ffa6c9',
      maneSecondaryColor: '#ffc2dc',
      maneTernaryColor: '#f08bb4',
      manePreset: 'fluttershy_flowing',
      tailPreset: 'fluttershy_swept',
      eye: {
        shape: 'fluttershy_gentle',
        irisPrimaryColor: '#169c8f',
        irisSecondaryColor: '#76e5d9',
        scleraColor: '#ffffff',
        eyeshadowColor: '#80ed99',
        freckles: false,
        pupilScale: 0.86,
        irisScale: 1.0,
        gazeX: 0.0,
        gazeY: -0.05,
        eyelidUpper: 0.12,
        eyelidLower: 0.0,
        eyelashes: true,
        highlightStyle: 'classic_dual',
      },
      maneStrands: buildManePresetStrands('fluttershy_flowing'),
      tailStrands: buildTailPresetStrands('fluttershy_swept'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.fluttershy_butterflies.svgDataUrl,
        presetName: 'fluttershy_butterflies',
        position: { x: 0.21, y: 0.8, z: -0.3 },
        scale: 0.22,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'hair_bow',
        eyewear: 'none',
        neckwear: 'none',
        legwear: 'none',
        accentColor: '#76e5d9',
      },
      etherealHairFlow: false,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'applejack',
    label: '苹果嘉儿',
    subtitle: '陆马',
    createConfig: () => ({
      name: 'Applejack',
      characterPresetId: 'applejack',
      species: 'earth_pony',
      bodyType: 'standard_mare',
      proportions: {
        ...BODY_TYPE_PRESETS.standard_mare.proportions,
        legThickness: 1.04,
      },
      coatColor: '#faae4b',
      coatSecondaryColor: '#eb9831',
      hoofColor: '#f2a13a',
      hornGlowColor: '#ffd166',
      hornGlowActive: false,
      manePrimaryColor: '#fff282',
      maneSecondaryColor: '#ffe352',
      maneTernaryColor: '#e63946',
      manePreset: 'applejack_tied',
      tailPreset: 'applejack_banded',
      eye: {
        shape: 'applejack_classic',
        irisPrimaryColor: '#3a9e49',
        irisSecondaryColor: '#8be296',
        scleraColor: '#ffffff',
        eyeshadowColor: '#f2a13a',
        freckles: true,
        pupilScale: 0.84,
        irisScale: 1.0,
        gazeX: 0.0,
        gazeY: 0.0,
        eyelidUpper: 0.04,
        eyelidLower: 0.0,
        eyelashes: true,
        highlightStyle: 'classic_dual',
      },
      maneStrands: buildManePresetStrands('applejack_tied'),
      tailStrands: buildTailPresetStrands('applejack_banded'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.applejack_apples.svgDataUrl,
        presetName: 'applejack_apples',
        position: { x: 0.21, y: 0.8, z: -0.3 },
        scale: 0.22,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'cowboy_hat',
        eyewear: 'none',
        neckwear: 'none',
        legwear: 'none',
        accentColor: '#e63946',
      },
      etherealHairFlow: false,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'princess_celestia',
    label: '宇宙公主',
    subtitle: '天角兽',
    createConfig: () => ({
      name: 'Princess Celestia',
      characterPresetId: 'princess_celestia',
      species: 'alicorn',
      bodyType: 'royal_alicorn',
      proportions: { ...BODY_TYPE_PRESETS.royal_alicorn.proportions },
      coatColor: '#fffafd',
      coatSecondaryColor: '#f7ebf2',
      hoofColor: '#ffd166',
      hornGlowColor: '#ffe066',
      hornGlowActive: true,
      manePrimaryColor: '#5ce1e6',
      maneSecondaryColor: '#80ffdb',
      maneTernaryColor: '#ff99e6',
      manePreset: 'fluttershy_flowing',
      tailPreset: 'fluttershy_swept',
      eye: {
        shape: 'rarity_glamour',
        irisPrimaryColor: '#9d4edd',
        irisSecondaryColor: '#e0aaff',
        scleraColor: '#ffffff',
        eyeshadowColor: '#d0a3ff',
        freckles: false,
        pupilScale: 0.8,
        irisScale: 0.96,
        gazeX: 0.0,
        gazeY: 0.0,
        eyelidUpper: 0.1,
        eyelidLower: 0.0,
        eyelashes: true,
        highlightStyle: 'sparkle',
      },
      maneStrands: buildManePresetStrands('fluttershy_flowing'),
      tailStrands: buildTailPresetStrands('fluttershy_swept'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.celestia_sun.svgDataUrl,
        presetName: 'celestia_sun',
        position: { x: 0.21, y: 0.96, z: -0.33 },
        scale: 0.25,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'princess_tiara',
        eyewear: 'none',
        neckwear: 'royal_peytral',
        legwear: 'golden_shoes',
        accentColor: '#ffd166',
      },
      etherealHairFlow: true,
      customGlbMode: 'none',
    }),
  },
  {
    id: 'night_guard_bat',
    label: '夜卫',
    subtitle: '夜骐',
    createConfig: () => ({
      name: 'Echo Nocturne',
      characterPresetId: 'night_guard_bat',
      species: 'bat_pony',
      bodyType: 'slender_tall',
      proportions: {
        ...BODY_TYPE_PRESETS.slender_tall.proportions,
        wingFold: 0.08,
      },
      coatColor: '#484b6a',
      coatSecondaryColor: '#343652',
      hoofColor: '#2d2f47',
      hornGlowColor: '#72efdd',
      hornGlowActive: false,
      manePrimaryColor: '#48bfe3',
      maneSecondaryColor: '#6930c3',
      maneTernaryColor: '#80ffdb',
      manePreset: 'rainbow_spiky',
      tailPreset: 'rainbow_layered',
      eye: {
        shape: 'bat_slit',
        irisPrimaryColor: '#ffb703',
        irisSecondaryColor: '#fb8500',
        scleraColor: '#fff8d6',
        eyeshadowColor: '#3a0ca3',
        freckles: false,
        pupilScale: 0.78,
        irisScale: 1.0,
        gazeX: 0.0,
        gazeY: 0.0,
        eyelidUpper: 0.14,
        eyelidLower: 0.0,
        eyelashes: false,
        highlightStyle: 'classic_dual',
      },
      maneStrands: buildManePresetStrands('rainbow_spiky'),
      tailStrands: buildTailPresetStrands('rainbow_layered'),
      cutieMark: {
        enabled: true,
        imageDataUrl: BUILTIN_CUTIE_MARKS.luna_moon.svgDataUrl,
        presetName: 'luna_moon',
        position: { x: 0.2, y: 0.86, z: -0.31 },
        scale: 0.23,
        rotation: 0.0,
        mirrorBothSides: true,
      },
      accessories: {
        headwear: 'none',
        eyewear: 'none',
        neckwear: 'royal_peytral',
        legwear: 'none',
        accentColor: '#48bfe3',
      },
      etherealHairFlow: true,
      customGlbMode: 'none',
    }),
  },
];
