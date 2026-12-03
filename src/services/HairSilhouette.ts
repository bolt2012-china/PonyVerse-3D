import { CategoryMask, SEG } from './PortraitSegmentationService';

/** Hair read from a side or back view, where there are no face landmarks to measure against. */
export interface HairSilhouette {
  kind: 'side' | 'back';
  /** How far the hair reaches below chin level, in inter-ocular distances (negative = ends above). */
  reach: number;
  tie: 'none' | 'ponytail' | 'bun';
  debug: Record<string, number>;
}

const GRID_MAX = 192;

/**
 * Works on the person segmentation alone. Head size stands in for the missing eye distance:
 * forehead-to-chin in profile is about 2.9 inter-ocular distances, head breadth from behind about
 * 2.45, top of head to chin about 3.6.
 *
 * - Loose long hair is a wide curtain below the chin; a ponytail or braid is a narrow strip.
 * - A bun shows only where it changes the outline: a knot on top, at the nape, or behind the head
 *   in profile. A bun that sits inside the outline of the head, seen straight from behind, does
 *   not show and is not found.
 */
export function measureHairSilhouette(mask: CategoryMask): HairSilhouette | null {
  const k = GRID_MAX / Math.max(mask.imageWidth, mask.imageHeight);
  const gw = Math.max(1, Math.round(mask.imageWidth * k));
  const gh = Math.max(1, Math.round(mask.imageHeight * k));
  const n = gw * gh;
  const isHair = new Uint8Array(n);
  const isHead = new Uint8Array(n);
  const isFace = new Uint8Array(n);
  for (let y = 0; y < gh; y++) {
    for (let x = 0; x < gw; x++) {
      const c = mask.at((x + 0.5) / k, (y + 0.5) / k);
      const i = y * gw + x;
      if (c === SEG.hair) isHair[i] = isHead[i] = 1;
      else if (c === SEG.faceSkin) isFace[i] = isHead[i] = 1;
    }
  }

  // Keep the biggest head; stray patches and other people are dropped.
  const comps = components(isHead, gw, gh);
  if (comps.length === 0) return null;
  const main = comps.reduce((a, b) => (b.cells.length > a.cells.length ? b : a));
  const inMain = new Uint8Array(n);
  for (const i of main.cells) inMain[i] = 1;
  let hairArea = 0;
  let faceArea = 0;
  let hairSumX = 0;
  let faceSumX = 0;
  for (const i of main.cells) {
    if (isHair[i]) {
      hairArea++;
      hairSumX += i % gw;
    } else {
      faceArea++;
      faceSumX += i % gw;
    }
  }
  if (hairArea < 0.004 * n) return null;

  const hairRow = new Int32Array(gh);
  const faceRow = new Int32Array(gh);
  const headWidth = new Int32Array(gh);
  for (let y = 0; y < gh; y++) {
    let x0 = -1;
    let x1 = -1;
    for (let x = 0; x < gw; x++) {
      const i = y * gw + x;
      if (!inMain[i]) continue;
      if (isHair[i]) hairRow[y]++;
      else faceRow[y]++;
      if (x0 < 0) x0 = x;
      x1 = x;
    }
    headWidth[y] = x0 < 0 ? 0 : x1 - x0 + 1;
  }
  let top = 0;
  while (top < gh && headWidth[top] < 2) top++;
  if (top >= gh) return null;

  const kind: HairSilhouette['kind'] = faceArea > 0.12 * (faceArea + hairArea) ? 'side' : 'back';

  // Widest row of the skull: the widest point is never more than about 0.75 widths below the top.
  let skullW = 0;
  for (let y = top; y < gh; y++) {
    skullW = Math.max(skullW, headWidth[y]);
    if (y - top > 6 && y - top > 0.75 * skullW) break;
  }
  let iod: number;
  let chinRow: number;
  let faceTop = top;
  let faceBottom = top;
  if (kind === 'side') {
    while (faceTop < gh && faceRow[faceTop] < 2) faceTop++;
    faceBottom = gh - 1;
    while (faceBottom > faceTop && faceRow[faceBottom] < 2) faceBottom--;
    iod = (faceBottom - faceTop + 1) / 2.9;
    chinRow = faceBottom;
    // A face strip far too short or long for the skull above it is a bad mask; trust the skull then.
    const fromSkull = skullW / 3.0;
    if (iod < 0.6 * fromSkull || iod > 1.6 * fromSkull) {
      iod = fromSkull;
      chinRow = top + 3.6 * iod;
    }
  } else {
    iod = skullW / 2.45;
    chinRow = top + 3.6 * iod;
  }
  if (iod < 3) return null;

  // Where the hair ends.
  const minRun = Math.max(2, 0.12 * iod);
  let bottom = top;
  let gap = 0;
  for (let y = top; y < gh; y++) {
    if (hairRow[y] >= minRun) {
      bottom = y;
      gap = 0;
    } else if (++gap > 0.35 * iod) {
      break;
    }
  }
  const reach = (bottom - chinRow) / iod;

  // Below the chin: a curtain or a strip?
  const widths: number[] = [];
  for (let y = Math.round(chinRow + 0.1 * iod); y <= Math.min(bottom, chinRow + 1.7 * iod); y++) {
    if (hairRow[y] >= minRun) widths.push(hairRow[y]);
  }
  widths.sort((a, b) => a - b);
  const lowWidth = widths.length ? widths[Math.floor(widths.length / 2)] / iod : 0;

  // A bun or a tied tail shows as a second swelling of the outline: the hair narrows to a waist
  // and widens again. Rows give knots on top and at the nape, columns a bun behind a profile.
  const rowHair = smooth(Array.from(hairRow.subarray(top, bottom + 1)));
  const above = swelling(rowHair, -1, iod);
  const below = swelling(rowHair, 1, iod);
  let behind: Swelling | null = null;
  if (kind === 'side') {
    const colHair = new Array<number>(gw).fill(0);
    const yEnd = Math.min(gh - 1, Math.round(chinRow));
    for (let y = top; y <= yEnd; y++) {
      for (let x = 0; x < gw; x++) {
        const i = y * gw + x;
        if (inMain[i] && isHair[i]) colHair[x]++;
      }
    }
    // The back of the head is the side away from the face.
    const faceLeft = faceSumX / Math.max(1, faceArea) < hairSumX / hairArea;
    behind = swelling(smooth(colHair), faceLeft ? 1 : -1, iod);
  }

  // A knot on top is narrow where a bare head is already wide: half an eye distance below the
  // top, the dome of a head measures about 2 eye distances across, a bun about 1.2.
  const nearTop = rowHair[Math.min(rowHair.length - 1, Math.round(0.5 * iod))] ?? 0;
  const widest = Math.max(...rowHair);
  const topKnot = rowHair.length > 1.6 * iod && nearTop < 0.6 * widest && nearTop < 1.5 * iod;

  let tie: HairSilhouette['tie'] = 'none';
  const hangs = widths.length >= 0.3 * iod;
  if (hangs && lowWidth < (kind === 'side' ? 0.95 : 1.75)) {
    // Loose hair from behind is about as wide as the head (2.3 to 3 here); a tail is a strip.
    tie = 'ponytail';
  } else if (below && below.waist < 0.6 * below.main && reach > 0.6) {
    // Gathered at the nape, then fanning out again further down.
    tie = 'ponytail';
  } else if (!hangs || reach < 0.6) {
    const knot = [above, below, behind].find((s) => s !== null && s.extent >= 0.45 * iod && s.extent <= 2.2 * iod);
    if (knot || topKnot) tie = 'bun';
  }

  return {
    kind,
    reach,
    tie,
    debug: {
      viewIod: iod / k,
      viewLowWidth: lowWidth,
      viewAbove: above ? above.peak / iod : 0,
      viewBelow: below ? below.peak / iod : 0,
      viewBelowWaist: below ? below.waist / below.main : 1,
      viewBehind: behind ? behind.peak / iod : 0,
      viewNearTop: nearTop / Math.max(1, widest),
      viewFaceShare: faceArea / (faceArea + hairArea),
      viewCut: bottom >= gh - 2 ? 1 : 0,
    },
  };
}

interface Swelling {
  /** Profile value at the main peak, at the waist, and at the second peak beyond it. */
  main: number;
  waist: number;
  peak: number;
  /** How many profile steps the swelling beyond the waist covers. */
  extent: number;
}

/** Median of three, to drop single-row notches in the mask. */
function smooth(p: number[]): number[] {
  return p.map((v, i) => {
    const a = p[Math.max(0, i - 1)];
    const b = p[Math.min(p.length - 1, i + 1)];
    return Math.max(Math.min(a, v), Math.min(Math.max(a, v), b));
  });
}

/**
 * Walks a width profile from its highest point toward one end and reports the first place where
 * it narrows and then clearly widens again.
 */
function swelling(p: number[], dir: -1 | 1, iod: number): Swelling | null {
  if (p.length < 3) return null;
  let iMax = 0;
  for (let i = 1; i < p.length; i++) if (p[i] > p[iMax]) iMax = i;
  const main = p[iMax];
  let waist = main;
  let iWaist = iMax;
  for (let i = iMax + dir; i >= 0 && i < p.length; i += dir) {
    if (p[i] < waist) {
      waist = p[i];
      iWaist = i;
    } else if (waist <= 0.75 * main && p[i] >= Math.max(1.3 * waist, waist + 0.3 * iod)) {
      let peak = p[i];
      let extent = 0;
      for (let j = iWaist + dir; j >= 0 && j < p.length && p[j] > 0; j += dir) {
        peak = Math.max(peak, p[j]);
        extent++;
      }
      return peak >= 0.6 * iod ? { main, waist, peak, extent } : null;
    }
  }
  return null;
}

interface Component {
  cells: number[];
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function components(set: Uint8Array, gw: number, gh: number): Component[] {
  const seen = new Uint8Array(set.length);
  const out: Component[] = [];
  for (let start = 0; start < set.length; start++) {
    if (!set[start] || seen[start]) continue;
    const comp: Component = { cells: [], x0: gw, y0: gh, x1: -1, y1: -1 };
    const queue = [start];
    seen[start] = 1;
    for (let head = 0; head < queue.length; head++) {
      const i = queue[head];
      const x = i % gw;
      const y = (i - x) / gw;
      comp.cells.push(i);
      if (x < comp.x0) comp.x0 = x;
      if (x > comp.x1) comp.x1 = x;
      if (y < comp.y0) comp.y0 = y;
      if (y > comp.y1) comp.y1 = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= gw || ny >= gh) continue;
          const j = ny * gw + nx;
          if (set[j] && !seen[j]) {
            seen[j] = 1;
            queue.push(j);
          }
        }
      }
    }
    out.push(comp);
  }
  return out;
}
