import type { AnimeFaceBox } from './AnimeFaceDetector';
import { CategoryMask, SEG } from './PortraitSegmentationService';

export interface AnimeRgb {
  r: number;
  g: number;
  b: number;
}

export interface AnimePoint {
  x: number;
  y: number;
}

/** What can be read off a drawn face once its box is known. Positions are canvas pixels. */
export interface AnimeReading {
  /** Eye centers, image-left then image-right. */
  eyes: [AnimePoint, AnimePoint];
  /** False when the eyes could not be located and sit at their usual place in the box instead. */
  eyesFound: boolean;
  /** Eye height over box height. */
  eyeHeight: number;
  iris: AnimeRgb;
  skin: AnimeRgb;
  hair: AnimeRgb;
  hairStreak: AnimeRgb | null;
  /** Hair, face skin and body skin, grown outward from the face over areas of matching flat color. */
  mask: CategoryMask;
  debug: Record<string, number>;
}

const GRID_MAX = 256;

/**
 * Drawn faces are flat color: one skin tone, a few hair tones, big saturated irises. So instead of
 * a learned segmenter (which is trained on photos), the hair and skin colors are sampled next to
 * the detected face and grown outward over pixels of the same color.
 */
export function readAnimeFace(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: AnimeFaceBox
): AnimeReading {
  const px = (x: number, y: number): AnimeRgb | null => {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= width || yi >= height) return null;
    const o = (yi * width + xi) * 4;
    if (rgba[o + 3] < 80) return null;
    return { r: rgba[o], g: rgba[o + 1], b: rgba[o + 2] };
  };
  const region = (fx0: number, fx1: number, fy0: number, fy1: number, step: number): AnimeRgb[] => {
    const out: AnimeRgb[] = [];
    for (let y = box.y + fy0 * box.h; y <= box.y + fy1 * box.h; y += step) {
      for (let x = box.x + fx0 * box.w; x <= box.x + fx1 * box.w; x += step) {
        const c = px(x, y);
        if (c) out.push(c);
      }
    }
    return out;
  };

  // Skin: the nose and cheeks, which are plain skin in almost every style.
  const skin = median(region(0.3, 0.7, 0.58, 0.8, Math.max(1, box.w / 40))) ?? { r: 245, g: 215, b: 200 };
  const skinLike = (p: AnimeRgb) => dist(p, skin) < 55;

  const background = uniformBorder(px, width, height);

  // Hair: the fringe and the strip just above the box.
  const above = region(0.12, 0.88, -0.2, 0.14, Math.max(1, box.w / 50)).filter(
    (p) => dist(p, skin) > 50 && (!background || dist(p, background) > 30)
  );
  const clusters = twoClusters(above);
  const hair = clusters[0]?.center ?? { r: 70, g: 50, b: 45 };
  const hairHsl = hsl(hair);
  const hairChromatic = chroma(hair) >= 0.12;
  const second = clusters[1] && clusters[1].share > 0.15 ? clusters[1].center : null;
  const secondHsl = second ? hsl(second) : null;
  // The second cluster is either the same hair in shadow or light, or a second hair color.
  const sameHairTone =
    second !== null &&
    secondHsl !== null &&
    (hairChromatic && chroma(second) >= 0.08
      ? hueGap(hairHsl.h, secondHsl.h) < 0.08
      : !hairChromatic && chroma(second) < 0.14 && Math.abs(hairHsl.l - secondHsl.l) < 0.35);
  const hairStreak =
    second !== null &&
    secondHsl !== null &&
    !sameHairTone &&
    clusters[1].share > 0.3 &&
    chroma(second) > 0.15 &&
    (!hairChromatic || hueGap(hairHsl.h, secondHsl.h) > 0.1)
      ? second
      : null;
  const tones = [hair, ...(second && (sameHairTone || hairStreak) ? [second] : [])];
  const streakHsl = hairStreak ? hsl(hairStreak) : null;
  const hairLike = (p: AnimeRgb): boolean => {
    let nearest = Infinity;
    for (const t of tones) nearest = Math.min(nearest, dist(p, t));
    let match = nearest < 42;
    if (!match && chroma(p) >= 0.05) {
      // Same hue at any brightness: shading and highlights of colored hair.
      const h = hsl(p);
      if (h.l > 0.1) {
        if (hairChromatic && hueGap(h.h, hairHsl.h) < 0.06) match = true;
        else if (streakHsl && hueGap(h.h, streakHsl.h) < 0.06) match = true;
      }
    }
    if (!match) return false;
    if (!hairChromatic && chroma(p) > 0.2 && nearest >= 42) return false;
    return !(skinLike(p) && dist(p, skin) <= nearest);
  };

  // --- Mask: classify cells, then grow hair and skin from where they are known to be. ---
  const g = Math.min(1, GRID_MAX / Math.max(width, height));
  const gw = Math.max(1, Math.round(width * g));
  const gh = Math.max(1, Math.round(height * g));
  const cellW = width / gw;
  const cellH = height / gh;
  const HAIR = 1;
  const SKIN = 2;
  const BG = 4;
  const kind = new Uint8Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) {
    for (let gx = 0; gx < gw; gx++) {
      let nHair = 0;
      let nSkin = 0;
      let nBg = 0;
      for (const [ox, oy] of [
        [0.25, 0.25],
        [0.75, 0.25],
        [0.25, 0.75],
        [0.75, 0.75],
      ]) {
        const c = px((gx + ox) * cellW, (gy + oy) * cellH);
        if (!c) {
          nBg++;
          continue;
        }
        if (background && dist(c, background) < 25) nBg++;
        if (hairLike(c)) nHair++;
        else if (skinLike(c)) nSkin++;
      }
      kind[gy * gw + gx] = (nHair >= 2 ? HAIR : nSkin >= 2 ? SKIN : 0) | (nBg === 4 ? BG : 0);
    }
  }

  const grow = (seeds: number[], pass: (i: number) => boolean, reach: number): Uint8Array => {
    const seen = new Uint8Array(gw * gh);
    const queue: number[] = [];
    for (const s of seeds) {
      if (!seen[s] && pass(s)) {
        seen[s] = 1;
        queue.push(s);
      }
    }
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const cx = i % gw;
      const cy = (i - cx) / gw;
      for (let dy = -reach; dy <= reach; dy++) {
        for (let dx = -reach; dx <= reach; dx++) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const n = ny * gw + nx;
          if (seen[n] || !pass(n)) continue;
          seen[n] = 1;
          queue.push(n);
        }
      }
    }
    return seen;
  };
  const cellsIn = (fx0: number, fx1: number, fy0: number, fy1: number): number[] => {
    const out: number[] = [];
    const x0 = Math.max(0, Math.floor((box.x + fx0 * box.w) / cellW));
    const x1 = Math.min(gw - 1, Math.floor((box.x + fx1 * box.w) / cellW));
    const y0 = Math.max(0, Math.floor((box.y + fy0 * box.h) / cellH));
    const y1 = Math.min(gh - 1, Math.floor((box.y + fy1 * box.h) / cellH));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * gw + x);
    return out;
  };

  // Plain background reachable from the border is never hair, even if it is the hair's color.
  const border: number[] = [];
  for (let x = 0; x < gw; x++) border.push(x, (gh - 1) * gw + x);
  for (let y = 0; y < gh; y++) border.push(y * gw, y * gw + gw - 1);
  const outside = background ? grow(border, (i) => (kind[i] & BG) !== 0, 1) : new Uint8Array(gw * gh);

  // Line art splits hair into strands; a reach of 2 cells steps over the lines.
  const hairCells = grow(
    cellsIn(0.1, 0.9, -0.3, 0.15),
    (i) => (kind[i] & HAIR) !== 0 && !outside[i],
    2
  );
  // Pale skin is close to white paper, so skin is also kept to the neighborhood of the face.
  const skinX0 = (box.x - 0.6 * box.w) / cellW;
  const skinX1 = (box.x + 1.6 * box.w) / cellW;
  const skinY0 = (box.y - 0.4 * box.h) / cellH;
  const skinY1 = (box.y + 3 * box.h) / cellH;
  const skinCells = grow(
    cellsIn(0.3, 0.7, 0.5, 0.85),
    (i) => {
      if ((kind[i] & SKIN) === 0 || hairCells[i] || outside[i]) return false;
      const x = i % gw;
      const y = (i - x) / gw;
      return x >= skinX0 && x <= skinX1 && y >= skinY0 && y <= skinY1;
    },
    1
  );
  const faceBottom = (box.y + 1.08 * box.h) / cellH;
  const data = new Uint8Array(gw * gh);
  let hairCount = 0;
  for (let i = 0; i < data.length; i++) {
    if (hairCells[i]) {
      data[i] = SEG.hair;
      hairCount++;
    } else if (skinCells[i]) {
      data[i] = Math.floor(i / gw) <= faceBottom ? SEG.faceSkin : SEG.bodySkin;
    }
  }
  const mask = new CategoryMask(data, gw, gh, width, height);

  // --- Eyes: whatever inside the face is neither skin nor hair, one blob per half. ---
  const step = Math.max(1, box.w / 90);
  const bandY0 = box.y + 0.18 * box.h;
  const bandY1 = box.y + 0.74 * box.h;
  const findEye = (fx0: number, fx1: number, guessFx: number) => {
    const samples: Array<{ x: number; y: number; w: number }> = [];
    for (let y = bandY0; y <= bandY1; y += step) {
      for (let x = box.x + fx0 * box.w; x <= box.x + fx1 * box.w; x += step) {
        const c = px(x, y);
        if (!c || skinLike(c)) continue;
        samples.push({ x, y, w: hairLike(c) ? 0.15 : 1 });
      }
    }
    let cx = box.x + guessFx * box.w;
    let cy = box.y + 0.5 * box.h;
    const hw = 0.2 * box.w;
    const hh = 0.2 * box.h;
    let mass = 0;
    let sx = 0;
    let sy = 0;
    for (let iter = 0; iter < 4; iter++) {
      let m = 0;
      let mx = 0;
      let my = 0;
      for (const s of samples) {
        if (Math.abs(s.x - cx) > hw || Math.abs(s.y - cy) > hh) continue;
        m += s.w;
        mx += s.w * s.x;
        my += s.w * s.y;
      }
      if (m === 0) break;
      cx = mx / m;
      cy = my / m;
      mass = m;
    }
    if (mass > 0) {
      for (const s of samples) {
        if (Math.abs(s.x - cx) > hw || Math.abs(s.y - cy) > hh) continue;
        sx += s.w * (s.x - cx) ** 2;
        sy += s.w * (s.y - cy) ** 2;
      }
      sx = Math.sqrt(sx / mass);
      sy = Math.sqrt(sy / mass);
    }
    return { x: cx, y: cy, sx, sy, mass: (mass * step * step) / (box.w * box.h) };
  };
  const eyeA = findEye(0.06, 0.5, 0.27);
  const eyeB = findEye(0.5, 0.94, 0.73);
  const eyesFound =
    eyeA.mass > 0.006 &&
    eyeB.mass > 0.006 &&
    Math.abs(eyeA.y - eyeB.y) < 0.18 * box.h &&
    eyeB.x - eyeA.x > 0.3 * box.w &&
    eyeB.x - eyeA.x < 0.7 * box.w;
  const eyes: [AnimePoint, AnimePoint] = eyesFound
    ? [
        { x: eyeA.x, y: eyeA.y },
        { x: eyeB.x, y: eyeB.y },
      ]
    : [
        { x: box.x + 0.27 * box.w, y: box.y + 0.52 * box.h },
        { x: box.x + 0.73 * box.w, y: box.y + 0.52 * box.h },
      ];

  // --- Iris: the commonest strong hue inside the two eye areas. ---
  // Shaded skin and blush around the eye are light and warm; a red or brown iris is darker.
  const skinHue = hsl(skin).h;
  const skinShade = (p: AnimeRgb) => {
    const c = hsl(p);
    return c.l > 0.55 && (hueGap(c.h, skinHue) < 0.05 || c.h < 0.09 || c.h > 0.93);
  };
  // Each pixel counts for more near the middle of the eye, where the iris is; lash lines and
  // brows (often a strong brown in soft styles) run along the rim.
  const eyePixels: Array<{ p: AnimeRgb; w: number }> = [];
  [eyeA, eyeB].forEach((e, i) => {
    const rx = eyesFound ? Math.max(2.2 * e.sx, 0.09 * box.w) : 0.12 * box.w;
    const ry = eyesFound ? Math.max(2.2 * e.sy, 0.09 * box.h) : 0.12 * box.h;
    const c = eyes[i];
    for (let y = c.y - ry; y <= c.y + ry; y += step) {
      for (let x = c.x - rx; x <= c.x + rx; x += step) {
        const r2 = ((x - c.x) / rx) ** 2 + ((y - c.y) / ry) ** 2;
        if (r2 > 1) continue;
        const p = px(x, y);
        if (!p || skinLike(p) || skinShade(p)) continue;
        const { l } = hsl(p);
        // Too dark is pupil and line art; pale and weakly colored is the eye white and its shading.
        if (l < 0.15 || (l > 0.86 && chroma(p) < 0.12) || (l > 0.68 && chroma(p) < 0.25)) continue;
        eyePixels.push({ p, w: 1 - 0.8 * r2 });
      }
    }
  });
  const colored = eyePixels.filter((s) => chroma(s.p) >= 0.14);
  // Locks of fringe over the eyes are left out, unless the eyes are the hair's color themselves.
  const notHair = colored.filter((s) => !hairLike(s.p));
  const vivid = notHair.length >= Math.max(6, 0.2 * colored.length) ? notHair : colored;
  const plain = eyePixels.map((s) => s.p);
  let iris: AnimeRgb =
    median(plain.filter((p) => hsl(p).l < 0.7)) ?? median(plain) ?? { r: 90, g: 60, b: 45 };
  let irisVividShare = 0;
  if (eyePixels.length > 0) irisVividShare = vivid.length / eyePixels.length;
  if (vivid.length >= 6) {
    const BINS = 16;
    const weight = new Float32Array(BINS);
    const members: AnimeRgb[][] = Array.from({ length: BINS }, () => []);
    for (const s of vivid) {
      const b = Math.min(BINS - 1, Math.floor(hsl(s.p).h * BINS));
      weight[b] += s.w;
      members[b].push(s.p);
    }
    const around = (b: number) => [
      ...members[(b + BINS - 1) % BINS],
      ...members[b],
      ...members[(b + 1) % BINS],
    ];
    const order = [...weight.keys()].sort((a, b) => weight[b] - weight[a]);
    let pick = order[0];
    // A lock of hair over the eye can outweigh the iris; take the runner-up if it is a different color.
    const first = median(members[pick]);
    if (first && hairLike(first)) {
      const other = order.find((b) => {
        const gap = Math.min(Math.abs(b - pick), BINS - Math.abs(b - pick));
        const m = median(members[b]);
        return gap >= 3 && weight[b] >= 0.5 * weight[pick] && m !== null && !hairLike(m);
      });
      if (other !== undefined) pick = other;
    }
    // Lash lines and lids are drawn in dark warm tones, so a warm winner may just be line art.
    // A sizeable cool color in the eye can only be the iris.
    const isWarm = (b: number) => b <= 1 || b >= BINS - 1;
    if (isWarm(pick)) {
      const cool = order.find((b) => b >= 3 && b <= BINS - 2 && weight[b] >= 0.35 * weight[pick]);
      if (cool !== undefined) pick = cool;
    }
    const group = around(pick).sort((a, b) => chroma(b) - chroma(a));
    iris = median(group.slice(0, Math.max(3, Math.ceil(group.length * 0.6)))) ?? iris;
  }

  return {
    eyes,
    eyesFound,
    eyeHeight: eyesFound ? (2 * (eyeA.sy + eyeB.sy)) / box.h : 0.2,
    iris,
    skin,
    hair,
    hairStreak,
    mask,
    debug: {
      animeEyeMassA: eyeA.mass,
      animeEyeMassB: eyeB.mass,
      animeHairCells: hairCount / (gw * gh),
      animeIrisVivid: irisVividShare,
      animeHits: box.hits,
    },
  };
}

/** Median of the image border when most of it is one color, else null. */
function uniformBorder(
  px: (x: number, y: number) => AnimeRgb | null,
  width: number,
  height: number
): AnimeRgb | null {
  const border: AnimeRgb[] = [];
  const n = 48;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1);
    for (const [x, y] of [
      [t * (width - 1), 0],
      [t * (width - 1), height - 1],
      [0, t * (height - 1)],
      [width - 1, t * (height - 1)],
    ]) {
      const c = px(x, y);
      if (c) border.push(c);
    }
  }
  const m = median(border);
  if (!m) return null;
  const close = border.filter((p) => dist(p, m) < 30).length;
  return close / border.length > 0.6 ? m : null;
}

function twoClusters(pixels: AnimeRgb[]): Array<{ center: AnimeRgb; share: number }> {
  if (pixels.length === 0) return [];
  const luma = (p: AnimeRgb) => 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
  const sorted = [...pixels].sort((a, b) => luma(a) - luma(b));
  let centers = [sorted[Math.floor(sorted.length * 0.2)], sorted[Math.floor(sorted.length * 0.8)]];
  let groups: AnimeRgb[][] = [[], []];
  for (let iter = 0; iter < 8; iter++) {
    groups = [[], []];
    for (const p of pixels) groups[dist(p, centers[0]) <= dist(p, centers[1]) ? 0 : 1].push(p);
    centers = groups.map((grp, i) => median(grp) ?? centers[i]);
  }
  return groups
    .map((grp, i) => ({ center: centers[i], share: grp.length / pixels.length }))
    .filter((c) => c.share > 0)
    .sort((a, b) => b.share - a.share);
}

function median(pixels: AnimeRgb[]): AnimeRgb | null {
  if (pixels.length === 0) return null;
  const mid = (vals: number[]) => {
    vals.sort((a, b) => a - b);
    return vals[Math.floor(vals.length / 2)];
  };
  return {
    r: mid(pixels.map((p) => p.r)),
    g: mid(pixels.map((p) => p.g)),
    b: mid(pixels.map((p) => p.b)),
  };
}

function dist(a: AnimeRgb, b: AnimeRgb): number {
  return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
}

function chroma({ r, g, b }: AnimeRgb): number {
  return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
}

function hueGap(a: number, b: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, 1 - d);
}

function hsl({ r, g, b }: AnimeRgb): { h: number; s: number; l: number } {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
  else if (max === gn) h = (bn - rn) / d + 2;
  else h = (rn - gn) / d + 4;
  return { h: h / 6, s, l };
}
