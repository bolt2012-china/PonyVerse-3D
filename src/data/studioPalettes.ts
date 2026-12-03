export type GeneratorMoodId = 'any' | 'pastel' | 'celestial' | 'cream' | 'pop' | 'forest';

export interface CuratedPalette {
  id: string;
  label: string;
  coat: string;
  coatSec: string;
  hoof: string;
  mane1: string;
  mane2: string;
  mane3: string;
  iris1: string;
  iris2: string;
  accent: string;
}

export const CURATED_PALETTES: CuratedPalette[] = [
  {
    id: 'sakura_milk',
    label: '樱花粉',
    coat: '#fff0f4',
    coatSec: '#f6d5e0',
    hoof: '#e9c1cf',
    mane1: '#e86a92',
    mane2: '#ffc2d4',
    mane3: '#fff5f8',
    iris1: '#9e3358',
    iris2: '#f598b6',
    accent: '#f4a261',
  },
  {
    id: 'sea_salt',
    label: '海盐蓝',
    coat: '#eaf6ff',
    coatSec: '#cde7fb',
    hoof: '#bddcf5',
    mane1: '#2e6de0',
    mane2: '#5cc8ff',
    mane3: '#e8f7ff',
    iris1: '#1d4ea8',
    iris2: '#7bd3ff',
    accent: '#ffcf56',
  },
  {
    id: 'midnight_star',
    label: '夜空',
    coat: '#3b426b',
    coatSec: '#50598a',
    hoof: '#2a3052',
    mane1: '#1d2247',
    mane2: '#6a7bff',
    mane3: '#b9e3ff',
    iris1: '#4936a8',
    iris2: '#9ab4ff',
    accent: '#ffd166',
  },
  {
    id: 'matcha_oat',
    label: '抹茶绿',
    coat: '#f6f3e4',
    coatSec: '#e5dfc6',
    hoof: '#d8cfb0',
    mane1: '#4e8a5b',
    mane2: '#8bc48a',
    mane3: '#dff2cf',
    iris1: '#356b43',
    iris2: '#95d69b',
    accent: '#e76f51',
  },
  {
    id: 'caramel_latte',
    label: '焦糖棕',
    coat: '#f7e5cf',
    coatSec: '#e8cba8',
    hoof: '#c99e72',
    mane1: '#7c4527',
    mane2: '#c97b43',
    mane3: '#f7d1a1',
    iris1: '#5c3119',
    iris2: '#e3a668',
    accent: '#d62839',
  },
  {
    id: 'lavender_haze',
    label: '丁香紫',
    coat: '#efe7fb',
    coatSec: '#dcd0f5',
    hoof: '#cab9eb',
    mane1: '#5c3fa8',
    mane2: '#b388eb',
    mane3: '#f7aef8',
    iris1: '#48288a',
    iris2: '#c39ef3',
    accent: '#ffbe0b',
  },
];

export const COAT_SWATCHES = [
  '#ffffff',
  '#fff0f4',
  '#f8e4cc',
  '#fff5c4',
  '#e7f7e9',
  '#e3f3ff',
  '#ede4ff',
  '#d3a7eb',
  '#9bd9ff',
  '#ffd0e0',
  '#555b7a',
  '#2f3241',
];

export const MANE_SWATCHES = [
  '#232738',
  '#2b356e',
  '#5c3fa8',
  '#e85086',
  '#d62839',
  '#f07c41',
  '#f4c430',
  '#3fa36c',
  '#2c82e0',
  '#8c5a3c',
  '#f7b2c4',
  '#f5f7fb',
];

export const ACCENT_SWATCHES = [
  '#d62839',
  '#ffbe0b',
  '#3d5afe',
  '#2a9d8f',
  '#e85086',
  '#2b2d42',
  '#8c5a3c',
  '#f4f6fa',
];

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360 / 360;
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const r = hue2rgb(p, q, hue + 1 / 3);
  const g = hue2rgb(p, q, hue);
  const b = hue2rgb(p, q, hue - 1 / 3);
  const toHex = (x: number) =>
    Math.round(Math.max(0, Math.min(1, x)) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

const randRange = (min: number, max: number) => min + Math.random() * (max - min);

/** Generates a harmonious color scheme for the chosen mood instead of clashing random RGB. */
export function generateHarmoniousPalette(mood: GeneratorMoodId): Omit<CuratedPalette, 'id' | 'label'> {
  const actualMood: Exclude<GeneratorMoodId, 'any'> =
    mood === 'any'
      ? (['pastel', 'celestial', 'cream', 'pop', 'forest'] as const)[Math.floor(Math.random() * 5)]
      : mood;

  if (actualMood === 'celestial') {
    const baseH = randRange(210, 275);
    const accentH = (baseH + randRange(125, 165)) % 360;
    return {
      coat: hslToHex(baseH, randRange(0.28, 0.45), randRange(0.26, 0.42)),
      coatSec: hslToHex(baseH, randRange(0.26, 0.4), randRange(0.36, 0.5)),
      hoof: hslToHex(baseH, randRange(0.3, 0.48), randRange(0.18, 0.28)),
      mane1: hslToHex(baseH + randRange(-15, 20), randRange(0.45, 0.65), randRange(0.16, 0.26)),
      mane2: hslToHex(baseH + randRange(25, 55), randRange(0.7, 0.9), randRange(0.58, 0.7)),
      mane3: hslToHex(accentH, randRange(0.75, 0.95), randRange(0.74, 0.86)),
      iris1: hslToHex(accentH, randRange(0.65, 0.85), randRange(0.42, 0.56)),
      iris2: hslToHex(accentH, randRange(0.75, 0.95), randRange(0.75, 0.88)),
      accent: hslToHex(45, 0.92, 0.62),
    };
  }

  if (actualMood === 'cream') {
    const baseH = randRange(22, 48);
    const maneH = randRange(8, 38);
    return {
      coat: hslToHex(baseH, randRange(0.35, 0.58), randRange(0.86, 0.94)),
      coatSec: hslToHex(baseH, randRange(0.32, 0.5), randRange(0.76, 0.84)),
      hoof: hslToHex(baseH - 4, randRange(0.35, 0.52), randRange(0.62, 0.72)),
      mane1: hslToHex(maneH, randRange(0.42, 0.65), randRange(0.26, 0.38)),
      mane2: hslToHex(maneH + randRange(8, 22), randRange(0.55, 0.72), randRange(0.48, 0.62)),
      mane3: hslToHex(baseH + 6, randRange(0.6, 0.8), randRange(0.78, 0.88)),
      iris1: hslToHex((maneH + 160) % 360, randRange(0.4, 0.6), randRange(0.32, 0.44)),
      iris2: hslToHex((maneH + 160) % 360, randRange(0.45, 0.65), randRange(0.65, 0.78)),
      accent: hslToHex(randRange(345, 365), 0.68, 0.46),
    };
  }

  if (actualMood === 'forest') {
    const baseH = randRange(75, 165);
    const maneH = baseH + randRange(-25, 30);
    return {
      coat: hslToHex(baseH, randRange(0.24, 0.42), randRange(0.84, 0.93)),
      coatSec: hslToHex(baseH, randRange(0.25, 0.4), randRange(0.74, 0.83)),
      hoof: hslToHex(32, randRange(0.32, 0.48), randRange(0.58, 0.7)),
      mane1: hslToHex(maneH, randRange(0.38, 0.56), randRange(0.32, 0.44)),
      mane2: hslToHex(maneH + 18, randRange(0.48, 0.68), randRange(0.54, 0.68)),
      mane3: hslToHex(52, randRange(0.65, 0.85), randRange(0.78, 0.88)),
      iris1: hslToHex(randRange(26, 48), randRange(0.65, 0.82), randRange(0.38, 0.48)),
      iris2: hslToHex(randRange(36, 56), randRange(0.72, 0.9), randRange(0.68, 0.8)),
      accent: hslToHex(randRange(14, 34), 0.78, 0.54),
    };
  }

  if (actualMood === 'pop') {
    const coatH = randRange(0, 360);
    const maneH = (coatH + randRange(130, 210)) % 360;
    const streakH = (maneH + randRange(35, 70)) % 360;
    return {
      coat: hslToHex(coatH, randRange(0.58, 0.78), randRange(0.82, 0.9)),
      coatSec: hslToHex(coatH, randRange(0.55, 0.72), randRange(0.72, 0.8)),
      hoof: hslToHex(coatH, randRange(0.55, 0.72), randRange(0.68, 0.78)),
      mane1: hslToHex(maneH, randRange(0.76, 0.92), randRange(0.42, 0.54)),
      mane2: hslToHex(streakH, randRange(0.82, 0.96), randRange(0.56, 0.68)),
      mane3: hslToHex((streakH + 45) % 360, randRange(0.78, 0.92), randRange(0.74, 0.84)),
      iris1: hslToHex(maneH, randRange(0.72, 0.9), randRange(0.38, 0.48)),
      iris2: hslToHex(maneH, randRange(0.75, 0.92), randRange(0.7, 0.82)),
      accent: hslToHex(streakH, 0.86, 0.54),
    };
  }

  // pastel (default soft anime pony)
  const coatH = randRange(0, 360);
  const maneH = (coatH + randRange(25, 90) * (Math.random() > 0.5 ? 1 : -1)) % 360;
  const eyeH = (coatH + randRange(150, 210)) % 360;
  return {
    coat: hslToHex(coatH, randRange(0.42, 0.64), randRange(0.86, 0.94)),
    coatSec: hslToHex(coatH, randRange(0.38, 0.58), randRange(0.77, 0.85)),
    hoof: hslToHex(coatH, randRange(0.38, 0.56), randRange(0.76, 0.84)),
    mane1: hslToHex(maneH, randRange(0.56, 0.76), randRange(0.46, 0.58)),
    mane2: hslToHex((maneH + 28) % 360, randRange(0.68, 0.86), randRange(0.66, 0.76)),
    mane3: hslToHex((maneH + 54) % 360, randRange(0.65, 0.84), randRange(0.8, 0.9)),
    iris1: hslToHex(eyeH, randRange(0.58, 0.78), randRange(0.36, 0.48)),
    iris2: hslToHex(eyeH, randRange(0.65, 0.85), randRange(0.72, 0.84)),
    accent: hslToHex(eyeH, 0.72, 0.56),
  };
}
