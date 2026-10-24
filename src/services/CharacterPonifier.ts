import {
  BODY_TYPE_PRESETS,
  buildManePresetStrands,
  buildTailPresetStrands,
} from '../data/mlpLorePresets';
import {
  HairStrandConfig,
  ManePresetId,
  PonyAccessoriesConfig,
  PonyBodyType,
  PonyCharacterConfig,
  PonyEyeShape,
  PonySpecies,
  TailPresetId,
} from '../types/pony';
import { FaceLandmarkService, PixelPoint } from './FaceLandmarkService';
import { CategoryMask, PortraitSegmentationService, SEG } from './PortraitSegmentationService';

export interface PonifyAnalysisResult {
  thumbnailDataUrl: string;
  extractedPalette: string[];
  features: PhotoFeatures;
  summaryText: string;
  generatedConfig: PonyCharacterConfig;
}

interface Rgb {
  r: number;
  g: number;
  b: number;
}

type HairLength = 'short' | 'medium' | 'long';

/** Measurements taken from the photo. Geometry is in inter-ocular-distance (IOD) units. */
export interface PhotoFeatures {
  source: 'landmarks' | 'colors_only';
  skin: Rgb;
  hair: Rgb;
  hairStreak: Rgb | null;
  iris: Rgb;
  eyeOpenness: number;
  /** Radians, positive = outer corner higher than inner corner. */
  eyeTilt: number;
  eyeWidth: number;
  faceRoundness: number;
  jawSquareness: number;
  hairLength: HairLength;
  hasBangs: boolean;
  hairTexture: number;
  hairVolume: number;
  /** True when hair/skin/clothes came from the segmentation mask rather than color guesses. */
  segmented: boolean;
  /** -1..1, which side the fringe falls to; + = image right (the subject's left). */
  bangsSide: number;
  /** Hair on both temples but a bare strip down the middle of the forehead. */
  centerPart: boolean;
  /** Multipliers for the mane: length from where the hair ends, thickness from its width. */
  hairLengthScale: number;
  hairVolumeScale: number;
  clothes: Rgb | null;
  glasses: 'none' | 'clear' | 'dark';
  hat: Rgb | null;
}

type PixelTest = (x: number, y: number, c: Rgb) => boolean;

// MediaPipe face-mesh indices.
const LM = {
  irisR: 468,
  irisL: 473,
  irisRingR: [469, 470, 471, 472],
  irisRingL: [474, 475, 476, 477],
  eyeR: { outer: 33, inner: 133, upper: 159, lower: 145 },
  eyeL: { outer: 263, inner: 362, upper: 386, lower: 374 },
  foreheadTop: 10,
  chin: 152,
  faceSideR: 234,
  faceSideL: 454,
  jawR: 172,
  jawL: 397,
  browR: 105,
  browL: 334,
  cheeks: [50, 280, 205, 425],
};

const DEFAULT_GEOMETRY = {
  eyeOpenness: 0.34,
  eyeTilt: 0.05,
  eyeWidth: 0.47,
  faceRoundness: 0.78,
  jawSquareness: 0.4,
};

const ANALYSIS_MAX_DIM = 640;

class PixelBuffer {
  constructor(
    private readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number
  ) {}

  get(x: number, y: number): Rgb | null {
    const xi = Math.round(x);
    const yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= this.width || yi >= this.height) return null;
    const i = (yi * this.width + xi) * 4;
    if (this.data[i + 3] < 80) return null;
    return { r: this.data[i], g: this.data[i + 1], b: this.data[i + 2] };
  }

  luma(x: number, y: number): number | null {
    const p = this.get(x, y);
    return p ? 0.299 * p.r + 0.587 * p.g + 0.114 * p.b : null;
  }
}

/**
 * Face-aligned frame: origin between the iris centers, x toward the image-right eye,
 * y pointing down the face, unit = inter-ocular distance. Removes scale and roll.
 */
class FaceFrame {
  readonly iod: number;
  private readonly ox: number;
  private readonly oy: number;
  private readonly ux: number;
  private readonly uy: number;

  constructor(irisA: PixelPoint, irisB: PixelPoint, chin: PixelPoint) {
    // Order the eyes so that local +y points from the eyes toward the chin.
    const cross =
      (irisB.x - irisA.x) * (chin.y - irisA.y) - (irisB.y - irisA.y) * (chin.x - irisA.x);
    if (cross < 0) [irisA, irisB] = [irisB, irisA];
    const dx = irisB.x - irisA.x;
    const dy = irisB.y - irisA.y;
    this.iod = Math.max(1e-3, Math.hypot(dx, dy));
    this.ux = dx / this.iod;
    this.uy = dy / this.iod;
    this.ox = (irisA.x + irisB.x) / 2;
    this.oy = (irisA.y + irisB.y) / 2;
  }

  toLocal(p: PixelPoint): PixelPoint {
    const px = p.x - this.ox;
    const py = p.y - this.oy;
    return {
      x: (px * this.ux + py * this.uy) / this.iod,
      y: (-px * this.uy + py * this.ux) / this.iod,
    };
  }

  toPixel(x: number, y: number): PixelPoint {
    return {
      x: this.ox + (x * this.ux - y * this.uy) * this.iod,
      y: this.oy + (x * this.uy + y * this.ux) * this.iod,
    };
  }
}

/**
 * Photo -> pony, following the usual "AI face-sculpt" pipeline:
 * 1. face landmarks, 2. normalize (scale/roll) and symmetrize left/right,
 * 3. region colors via per-channel median, hairstyle cues from hair-colored area,
 * 4. map measurements onto editor parameters (with mild cartoon exaggeration).
 * Falls back to zone-based color clustering when no face is found (common for flat anime art).
 */
export class CharacterPonifier {
  private faceService = new FaceLandmarkService();
  private segService = new PortraitSegmentationService();

  public async ponifyFromImageFile(file: File): Promise<PonifyAnalysisResult> {
    const dataUrl = await this.readFileAsDataUrl(file);
    const img = await this.loadImageElement(dataUrl);

    const scale = Math.min(1, ANALYSIS_MAX_DIM / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const buf = new PixelBuffer(
      ctx.getImageData(0, 0, canvas.width, canvas.height).data,
      canvas.width,
      canvas.height
    );

    const [faceRes, segRes] = await Promise.allSettled([
      this.faceService.detect(canvas),
      this.segService.segment(canvas),
    ]);
    const landmarks = faceRes.status === 'fulfilled' ? faceRes.value : null;
    const modelFailed = faceRes.status === 'rejected';
    if (faceRes.status === 'rejected') console.warn('Face landmarker unavailable.', faceRes.reason);
    if (segRes.status === 'rejected') console.warn('Segmenter unavailable.', segRes.reason);
    let mask = segRes.status === 'fulfilled' ? segRes.value : null;
    // The selfie model is trained on real people; on flat drawings it often finds no hair at all.
    if (mask && mask.count(SEG.hair) + mask.count(SEG.faceSkin) < 0.01 * mask.width * mask.height) {
      mask = null;
    }

    const features = landmarks
      ? this.extractFromLandmarks(buf, landmarks, mask)
      : this.extractColorsOnly(buf, mask);

    const cleanName = file.name.replace(/\.[^/.]+$/, '').slice(0, 18) || 'My Pony';
    const generatedConfig = this.mapFeaturesToPony(features, cleanName);

    return {
      thumbnailDataUrl: dataUrl,
      extractedPalette: [
        generatedConfig.coatColor,
        generatedConfig.manePrimaryColor,
        generatedConfig.maneSecondaryColor,
        generatedConfig.eye.irisPrimaryColor,
      ],
      features,
      summaryText: this.describe(features, modelFailed),
      generatedConfig,
    };
  }

  // ---------------------------------------------------------------------------
  // Stage 1-3: measurements
  // ---------------------------------------------------------------------------

  private extractFromLandmarks(
    buf: PixelBuffer,
    lm: PixelPoint[],
    mask: CategoryMask | null
  ): PhotoFeatures {
    const frame = new FaceFrame(lm[LM.irisR], lm[LM.irisL], lm[LM.chin]);
    const L = (i: number) => frame.toLocal(lm[i]);

    // Eyes, averaged over both sides.
    const eyeMetrics = [LM.eyeR, LM.eyeL].map((e) => {
      const outer = L(e.outer);
      const inner = L(e.inner);
      const w = Math.hypot(inner.x - outer.x, inner.y - outer.y);
      const h = Math.hypot(L(e.upper).x - L(e.lower).x, L(e.upper).y - L(e.lower).y);
      const tilt = Math.atan2(inner.y - outer.y, Math.abs(inner.x - outer.x));
      return { w, open: h / Math.max(1e-3, w), tilt };
    });
    const avg = (f: (m: (typeof eyeMetrics)[number]) => number) =>
      (f(eyeMetrics[0]) + f(eyeMetrics[1])) / 2;

    // sideR = face side at local -x, sideL = at local +x.
    const [sideR, sideL] = [L(LM.faceSideR), L(LM.faceSideL)].sort((a, b) => a.x - b.x);
    const halfW = Math.abs(sideL.x - sideR.x) / 2;
    const top = L(LM.foreheadTop);
    const chin = L(LM.chin);
    const faceH = Math.hypot(chin.x - top.x, chin.y - top.y);
    const jawW = Math.hypot(L(LM.jawL).x - L(LM.jawR).x, L(LM.jawL).y - L(LM.jawR).y);
    const browY = (L(LM.browR).y + L(LM.browL).y) / 2;

    // Colors. With a mask every region is read from its own pixels; otherwise guess by color.
    const maskSkin = mask ? this.maskPixels(buf, mask, SEG.faceSkin) : [];
    let skin: Rgb;
    if (maskSkin.length > 40) {
      skin = this.median(this.midtones(maskSkin)) ?? this.median(maskSkin)!;
    } else {
      const skinPixels: Rgb[] = [];
      for (const idx of LM.cheeks) {
        const c = L(idx);
        skinPixels.push(...this.sampleLocal(buf, frame, c.x - 0.1, c.x + 0.1, c.y - 0.1, c.y + 0.1, 0.025));
      }
      skin = this.median(skinPixels) ?? { r: 240, g: 205, b: 185 };
    }

    const iris =
      this.median([
        ...this.sampleIris(buf, lm[LM.irisR], LM.irisRingR.map((i) => lm[i])),
        ...this.sampleIris(buf, lm[LM.irisL], LM.irisRingL.map((i) => lm[i])),
      ]) ?? { r: 110, g: 70, b: 50 };

    const maskHair = mask ? this.maskPixels(buf, mask, SEG.hair) : [];
    const segmented = mask !== null && maskHair.length > 60;
    let hair: Rgb;
    let hairStreak: Rgb | null;
    let isHair: PixelTest;
    if (segmented) {
      ({ hair, hairStreak } = this.hairColorsFromPixels(maskHair));
      isHair = (x, y) => mask!.at(x, y) === SEG.hair;
    } else {
      ({ hair, hairStreak, isHair } = this.hairColorsByGuess(buf, frame, skin, sideR.x, sideL.x, top.y));
    }

    // Hairstyle cues: share of hair pixels in face-local boxes.
    const share = (x0: number, x1: number, y0: number, y1: number, test: PixelTest = isHair) =>
      this.regionShare(buf, frame, x0, x1, y0, y1, test);
    const sidesShare = (y0: number, y1: number) =>
      this.avgDefined([
        share(sideR.x - 0.7, sideR.x + 0.1, y0, y1),
        share(sideL.x - 0.1, sideL.x + 0.7, y0, y1),
      ]);

    // Where the hair ends, scanning down beside the face.
    let hairBottom = top.y;
    let misses = 0;
    for (let y = -0.6; y < chin.y + 3.5; y += 0.15) {
      const s = sidesShare(y, y + 0.15);
      if (s === null) break;
      if (s > 0.12) {
        hairBottom = y + 0.15;
        misses = 0;
      } else if (++misses >= 2) {
        break;
      }
    }
    const belowChinRel = hairBottom - chin.y;
    let hairLength: HairLength = 'medium';
    if (belowChinRel > 0.6) hairLength = 'long';
    else if (belowChinRel < -0.7) hairLength = 'short';

    // Fringe band: from a bit above the mesh top (landmark 10 sits below the real hairline)
    // down to the brows, split into left / center / right so side-swept fringes count too.
    const bandY0 = top.y - 0.35;
    const bandY1 = browY - 0.12;
    const xs = 0.85 * halfW;
    const fringeL = share(-xs, -0.3, bandY0, bandY1) ?? 0;
    const fringeC = share(-0.3, 0.3, bandY0, bandY1) ?? 0;
    const fringeR = share(0.3, xs, bandY0, bandY1) ?? 0;
    const hasBangs = Math.max(fringeL, fringeC, fringeR) > (segmented ? 0.35 : 0.45);
    const bangsSide = this.clamp((fringeR - fringeL) / Math.max(0.2, fringeR + fringeL), -1, 1);

    // Hair height above the eye line (a normal skull top is about 1.9 IOD).
    let volumeTop: number | null = null;
    for (let y = browY - 0.2; y > -4; y -= 0.1) {
      const s = share(-0.6, 0.6, y - 0.1, y);
      if (s === null) break;
      if (s > 0.3) volumeTop = y - 0.1;
      else if (volumeTop !== null) break;
    }
    // How far hair sticks out beside the temples, relative to half the face width.
    const sideExtent = (dir: -1 | 1) => {
      const x0 = dir < 0 ? sideR.x : sideL.x;
      let ext = 0;
      for (let d = 0; d < 1.6; d += 0.06) {
        const x = x0 + dir * d;
        const s = share(x - 0.03, x + 0.03, -0.55, -0.15);
        if (s === null || s < 0.3) break;
        ext = d;
      }
      return ext;
    };
    const widthRatio = (sideExtent(-1) + sideExtent(1)) / 2 / Math.max(0.1, halfW);

    // Accessories from the mask's "others" class.
    let glasses: PhotoFeatures['glasses'] = 'none';
    let hat: Rgb | null = null;
    let clothes: Rgb | null = null;
    if (mask) {
      const isAcc: PixelTest = (x, y) => mask.at(x, y) === SEG.accessory;
      const eyeAcc = this.avgDefined([
        share(-0.85, -0.15, -0.25, 0.25, isAcc),
        share(0.15, 0.85, -0.25, 0.25, isAcc),
      ]);
      const bridgeAcc = share(-0.12, 0.12, -0.2, 0.08, isAcc) ?? 0;
      if ((eyeAcc ?? 0) > 0.1 || bridgeAcc > 0.15) {
        const lens = this.sampleLocal(buf, frame, -0.65, -0.35, -0.12, 0.12, 0.03).concat(
          this.sampleLocal(buf, frame, 0.35, 0.65, -0.12, 0.12, 0.03)
        );
        const lensL = this.median(lens);
        glasses = lensL && this.rgbToHsl(lensL).l < 0.2 ? 'dark' : 'clear';
      }
      if ((share(-0.9, 0.9, top.y - 1.0, top.y - 0.1, isAcc) ?? 0) > 0.3) {
        hat = this.median(this.collectLocal(buf, frame, -0.9, 0.9, top.y - 1.0, top.y - 0.1, 0.05, isAcc));
      }
      const clothPixels = this.maskPixels(buf, mask, SEG.clothes);
      if (clothPixels.length > 80) clothes = this.median(clothPixels);
    }

    return {
      source: 'landmarks',
      skin,
      hair,
      hairStreak,
      iris,
      eyeOpenness: avg((m) => m.open),
      eyeTilt: avg((m) => m.tilt),
      eyeWidth: avg((m) => m.w),
      faceRoundness: (2 * halfW) / Math.max(1e-3, faceH),
      jawSquareness: this.clamp((jawW / Math.max(1e-3, 2 * halfW) - 0.72) / 0.18, 0, 1),
      hairLength,
      hasBangs,
      hairTexture: this.hairTexture(buf, frame, top.y, isHair),
      hairVolume: volumeTop === null ? 1.9 : -volumeTop,
      segmented,
      bangsSide: hasBangs ? bangsSide : 0,
      centerPart: fringeC < 0.2 && fringeL > 0.3 && fringeR > 0.3 && Math.abs(bangsSide) < 0.35,
      hairLengthScale: this.clamp(1 + 0.2 * belowChinRel, 0.7, 1.45),
      hairVolumeScale: this.clamp(0.85 + 0.45 * widthRatio, 0.85, 1.3),
      clothes,
      glasses,
      hat,
    };
  }

  /** Main hair color = median of all hair pixels; a streak only if a second cluster differs in hue, not just in shading. */
  private hairColorsFromPixels(pixels: Rgb[]): { hair: Rgb; hairStreak: Rgb | null } {
    const clusters = this.kMeans2(pixels);
    const all = this.median(pixels)!;
    if (clusters.length < 2 || clusters[1].share < 0.2) return { hair: all, hairStreak: null };
    const a = this.rgbToHsl(clusters[0].center);
    const b = this.rgbToHsl(clusters[1].center);
    const hueGap = Math.min(Math.abs(a.h - b.h), 1 - Math.abs(a.h - b.h));
    const distinct = (hueGap > 0.07 && Math.min(a.s, b.s) > 0.22) || Math.abs(a.l - b.l) > 0.42;
    return distinct
      ? { hair: clusters[0].center, hairStreak: clusters[1].center }
      : { hair: all, hairStreak: null };
  }

  /** No mask: hair = pixels above/beside the head that are neither skin nor background. */
  private hairColorsByGuess(
    buf: PixelBuffer,
    frame: FaceFrame,
    skin: Rgb,
    sideRx: number,
    sideLx: number,
    topY: number
  ): { hair: Rgb; hairStreak: Rgb | null; isHair: PixelTest } {
    const background = this.estimateBackground(buf);
    const isCandidateHair = (p: Rgb) =>
      this.dist(p, skin) > 45 && (!background || this.dist(p, background) > 30);
    const aboveHead = this.sampleLocal(buf, frame, -1.0, 1.0, topY - 1.0, topY - 0.12, 0.05);
    const temples = [
      ...this.sampleLocal(buf, frame, sideRx - 0.5, sideRx - 0.05, -0.6, 0.3, 0.05),
      ...this.sampleLocal(buf, frame, sideLx + 0.05, sideLx + 0.5, -0.6, 0.3, 0.05),
    ];
    const candidates = [...aboveHead, ...temples].filter(isCandidateHair);
    const clusters = this.kMeans2(candidates.length >= 15 ? candidates : [...aboveHead, ...temples]);
    const hair = clusters[0]?.center ?? { r: 70, g: 45, b: 35 };
    const hairStreak =
      clusters[1] && clusters[1].share > 0.18 && this.dist(clusters[1].center, hair) > 55
        ? clusters[1].center
        : null;
    const isHair: PixelTest = (_x, _y, p) =>
      this.dist(p, hair) < 60 || (hairStreak !== null && this.dist(p, hairStreak) < 50);
    return { hair, hairStreak, isHair };
  }

  /** No face found: hair from the top band, coat from the middle band, iris from the most vivid color. */
  private extractColorsOnly(buf: PixelBuffer, mask: CategoryMask | null): PhotoFeatures {
    const background = this.estimateBackground(buf);
    const top: Rgb[] = [];
    const mid: Rgb[] = [];
    const all: Rgb[] = [];
    const step = Math.max(2, Math.round(Math.max(buf.width, buf.height) / 120));
    for (let y = 0; y < buf.height; y += step) {
      for (let x = 0; x < buf.width; x += step) {
        const p = buf.get(x, y);
        if (!p) continue;
        if (background && this.dist(p, background) < 30) continue;
        const l = this.rgbToHsl(p).l;
        if (l < 0.06 || l > 0.97) continue;
        all.push(p);
        const ny = y / buf.height;
        if (ny < 0.36) top.push(p);
        else if (ny < 0.7) mid.push(p);
      }
    }
    const clustersTop = this.kMeans2(top.length > 10 ? top : all);
    let hair = clustersTop[0]?.center ?? { r: 60, g: 70, b: 160 };
    let hairStreak = clustersTop[1] && clustersTop[1].share > 0.2 ? clustersTop[1].center : null;
    const maskHair = mask ? this.maskPixels(buf, mask, SEG.hair) : [];
    const segmented = maskHair.length > 60;
    if (segmented) ({ hair, hairStreak } = this.hairColorsFromPixels(maskHair));

    const maskSkin = mask ? this.maskPixels(buf, mask, SEG.faceSkin) : [];
    const skinCandidates = (mid.length > 10 ? mid : all).filter((p) => this.dist(p, hair) > 60);
    const skin =
      (maskSkin.length > 40 ? this.median(this.midtones(maskSkin)) : null) ??
      this.median(skinCandidates) ?? { r: 230, g: 190, b: 230 };
    const clothPixels = mask ? this.maskPixels(buf, mask, SEG.clothes) : [];

    let iris: Rgb = { r: 120, g: 60, b: 170 };
    let best = -1;
    for (const p of all) {
      const { s, l } = this.rgbToHsl(p);
      const score = s * (1 - Math.abs(l - 0.5)) - (this.dist(p, hair) < 50 ? 0.3 : 0);
      if (score > best) {
        best = score;
        iris = p;
      }
    }

    return {
      source: 'colors_only',
      skin,
      hair,
      hairStreak,
      iris,
      ...DEFAULT_GEOMETRY,
      hairLength: 'medium',
      hasBangs: true,
      hairTexture: 0.05,
      hairVolume: 1.9,
      segmented,
      bangsSide: 0,
      centerPart: false,
      hairLengthScale: 1,
      hairVolumeScale: 1,
      clothes: clothPixels.length > 80 ? this.median(clothPixels) : null,
      glasses: 'none',
      hat: null,
    };
  }

  // ---------------------------------------------------------------------------
  // Stage 4: measurements -> editor parameters
  // ---------------------------------------------------------------------------

  private mapFeaturesToPony(f: PhotoFeatures, name: string): PonyCharacterConfig {
    const curly = f.hairTexture > 0.09;
    const poofy = f.hairVolume > 2.6 || f.hairVolumeScale > 1.22;
    const swept = Math.abs(f.bangsSide) > 0.35;

    let manePreset: ManePresetId;
    let tailPreset: TailPresetId;
    if (f.centerPart && !curly) {
      [manePreset, tailPreset] = ['center_part', 'fluttershy_swept'];
    } else if (f.hairLength === 'long') {
      if (curly) [manePreset, tailPreset] = ['rarity_coils', 'rarity_curled'];
      else if (f.hasBangs && !swept) [manePreset, tailPreset] = ['hime_cut', 'twilight_straight'];
      else [manePreset, tailPreset] = ['fluttershy_flowing', 'fluttershy_swept'];
    } else if (f.hairLength === 'medium' && f.hairTexture > 0.07 && !curly && !(f.hasBangs && !swept)) {
      [manePreset, tailPreset] = ['wolf_cut', 'rainbow_layered'];
    } else if (poofy && curly) {
      [manePreset, tailPreset] = ['pinkie_curly', 'pinkie_poofy'];
    } else if (f.hairLength === 'short') {
      [manePreset, tailPreset] = ['rainbow_spiky', 'rainbow_layered'];
    } else if (f.hasBangs && !swept) {
      [manePreset, tailPreset] = ['twilight_straight', 'twilight_straight'];
    } else if (swept) {
      [manePreset, tailPreset] = curly
        ? ['rarity_coils', 'rarity_curled']
        : ['fluttershy_flowing', 'fluttershy_swept'];
    } else {
      [manePreset, tailPreset] = ['applejack_tied', 'applejack_banded'];
    }
    const maneStrands = this.fitManeToPhoto(buildManePresetStrands(manePreset), f);

    // Each eye shape already has a built-in slant; only the residual goes into eye.tilt.
    const shapeBaseTilt: Record<PonyEyeShape, number> = {
      twilight_round: 0.05,
      rarity_glamour: 0.15,
      fluttershy_gentle: -0.06,
      rainbow_sporty: 0.08,
      applejack_classic: 0.04,
      bat_slit: 0.15,
    };
    let eyeShape: PonyEyeShape = 'twilight_round';
    if (f.eyeOpenness < 0.24) eyeShape = 'rainbow_sporty';
    else if (f.eyeTilt > 0.11) eyeShape = 'rarity_glamour';
    else if (f.eyeTilt < -0.02) eyeShape = 'fluttershy_gentle';
    else if (f.jawSquareness > 0.65) eyeShape = 'applejack_classic';
    const eyeTilt = this.clamp((f.eyeTilt - shapeBaseTilt[eyeShape]) * 1.3, -0.2, 0.2);

    let bodyType: PonyBodyType = 'standard_mare';
    if (f.eyeWidth > 0.56 && f.faceRoundness > 0.8) bodyType = 'filly';
    else if (f.jawSquareness > 0.75 && f.faceRoundness < 0.78) bodyType = 'stallion_buff';
    const proportions = { ...BODY_TYPE_PRESETS[bodyType].proportions };
    proportions.muzzleSquareness = this.clamp(f.jawSquareness * 0.8, 0, 1);
    proportions.headScale = this.clamp(
      proportions.headScale + (f.faceRoundness - 0.78) * 0.4,
      0.9,
      1.3
    );

    const skin = this.rgbToHsl(f.skin);
    const coat = this.hslToHex(
      skin.h,
      this.clamp(skin.s * 0.9 + 0.05, 0.25, 0.75),
      this.clamp(skin.l * 0.5 + 0.45, 0.7, 0.9)
    );
    const coatSecondary = this.hslToHex(
      skin.h,
      this.clamp(skin.s + 0.08, 0.3, 0.8),
      this.clamp(skin.l * 0.5 + 0.36, 0.6, 0.82)
    );
    const hoof = this.hslToHex(
      skin.h,
      this.clamp(skin.s, 0.25, 0.7),
      this.clamp(skin.l * 0.5 + 0.32, 0.55, 0.78)
    );

    const hair = this.rgbToHsl(f.hair);
    const hairIsGray = hair.s < 0.12;
    const manePrimary = this.hslToHex(
      hair.h,
      hairIsGray ? hair.s : this.clamp(hair.s * 1.15 + 0.1, 0.3, 0.9),
      this.clamp(hair.l, 0.2, 0.72)
    );
    const streak = f.hairStreak ? this.rgbToHsl(f.hairStreak) : null;
    const maneSecondary = streak
      ? this.hslToHex(streak.h, this.clamp(streak.s * 1.1 + 0.1, 0.3, 0.92), this.clamp(streak.l, 0.3, 0.8))
      : this.hslToHex(hair.h, hairIsGray ? hair.s : this.clamp(hair.s + 0.1, 0.3, 0.9), this.clamp(hair.l + 0.18, 0.35, 0.82));
    const maneTernary = this.hslToHex(
      hair.h,
      hairIsGray ? hair.s : this.clamp(hair.s, 0.25, 0.85),
      this.clamp(hair.l + 0.32, 0.5, 0.88)
    );

    const iris = this.rgbToHsl(f.iris);
    const irisPrimary = this.hslToHex(iris.h, this.clamp(iris.s * 1.3 + 0.15, 0.45, 0.95), 0.38);
    const irisSecondary = this.hslToHex(iris.h, this.clamp(iris.s * 1.3 + 0.2, 0.5, 0.95), 0.72);

    const vivid = (c: Rgb) => {
      const h = this.rgbToHsl(c);
      return this.hslToHex(h.h, h.s < 0.1 ? h.s : this.clamp(h.s * 1.2 + 0.1, 0.35, 0.9), this.clamp(h.l, 0.3, 0.7));
    };
    const accent = f.hat ? vivid(f.hat) : f.clothes ? vivid(f.clothes) : maneSecondary;
    const accessories: PonyAccessoriesConfig = {
      headwear: f.hat ? 'cowboy_hat' : 'none',
      eyewear: f.glasses === 'dark' ? 'star_shades' : f.glasses === 'clear' ? 'round_glasses' : 'none',
      neckwear:
        f.clothes && this.rgbToHsl(f.clothes).s > 0.25 && this.rgbToHsl(f.clothes).l > 0.22
          ? 'cozy_scarf'
          : 'none',
      legwear: 'none',
      accentColor: accent,
    };

    const species: PonySpecies = 'unicorn';

    return {
      name,
      characterPresetId: 'custom_ponified',
      species,
      bodyType,
      proportions,
      coatColor: coat,
      coatSecondaryColor: coatSecondary,
      hoofColor: hoof,
      hornGlowColor: maneSecondary,
      hornGlowActive: true,
      manePrimaryColor: manePrimary,
      maneSecondaryColor: maneSecondary,
      maneTernaryColor: maneTernary,
      manePreset,
      tailPreset,
      eye: {
        shape: eyeShape,
        irisPrimaryColor: irisPrimary,
        irisSecondaryColor: irisSecondary,
        scleraColor: '#ffffff',
        eyeshadowColor: coatSecondary,
        freckles: eyeShape === 'applejack_classic',
        pupilScale: 0.85,
        irisScale: this.clamp(0.95 + (f.eyeWidth - 0.47) * 0.9, 0.88, 1.2),
        gazeX: 0,
        gazeY: 0,
        eyelidUpper: this.clamp((0.36 - f.eyeOpenness) * 1.2, 0, 0.4),
        eyelidLower: 0,
        eyelashes: true,
        highlightStyle: 'classic_dual',
        tilt: eyeTilt,
      },
      maneStrands,
      tailStrands: buildTailPresetStrands(tailPreset),
      cutieMark: {
        enabled: true,
        imageDataUrl: this.drawPaletteCutieMark(irisPrimary, accent, maneTernary),
        presetName: 'custom_ponified_cm',
        position: { x: 0.21, y: 0.8, z: -0.3 },
        scale: 0.22,
        rotation: 0,
        mirrorBothSides: true,
      },
      accessories,
      etherealHairFlow: false,
      customGlbMode: 'none',
    };
  }

  /**
   * Bend the preset toward the photo: back strands follow where the hair ends, thickness follows
   * how far it sticks out, and the fringe is mirrored to the side it falls to.
   */
  private fitManeToPhoto(strands: HairStrandConfig[], f: PhotoFeatures): HairStrandConfig[] {
    const isFringe = (s: HairStrandConfig) => s.points[s.points.length - 1].z > 0.15;
    for (const s of strands) {
      s.baseRadius = Number(this.clamp(s.baseRadius * f.hairVolumeScale, 0.04, 0.28).toFixed(3));
      if (isFringe(s)) continue;
      const root = s.points[0];
      s.points = s.points.map((p, i) =>
        i === 0
          ? p
          : {
              x: Number((root.x + (p.x - root.x) * f.hairLengthScale).toFixed(4)),
              y: Number((root.y + (p.y - root.y) * f.hairLengthScale).toFixed(4)),
              z: Number((root.z + (p.z - root.z) * f.hairLengthScale).toFixed(4)),
            }
      );
    }
    const fringe = strands.filter(isFringe);
    if (Math.abs(f.bangsSide) > 0.35 && fringe.length) {
      const fringeX =
        fringe.reduce((acc, s) => acc + s.points[s.points.length - 1].x, 0) / fringe.length;
      // Image right is the subject's left, which is the pony's +x.
      if (Math.abs(fringeX) > 0.02 && Math.sign(fringeX) !== Math.sign(f.bangsSide)) {
        for (const s of strands) {
          s.points = s.points.map((p) => ({ ...p, x: -p.x }));
          s.twist = -s.twist;
        }
      }
    }
    return strands;
  }

  private describe(f: PhotoFeatures, modelFailed: boolean): string {
    if (f.source === 'colors_only') {
      const base = modelFailed ? '人脸模型没加载上' : '没找到正脸';
      return f.segmented ? `${base}，按头发和皮肤颜色生成。` : `${base}，只按颜色生成。`;
    }
    const hair = { short: '短发', medium: '中长发', long: '长发' }[f.hairLength];
    const fringe = f.centerPart
      ? '中分'
      : !f.hasBangs
        ? '无刘海'
        : Math.abs(f.bangsSide) > 0.35
          ? '斜刘海'
          : '齐刘海';
    const extras = [
      f.glasses === 'dark' ? '戴墨镜' : f.glasses === 'clear' ? '戴眼镜' : '',
      f.hat ? '戴帽子' : '',
    ].filter(Boolean);
    const parts = [
      f.hairTexture > 0.09 ? `卷${hair}` : hair,
      fringe,
      ...extras,
      f.eyeOpenness < 0.24
        ? '眼睛细长'
        : f.eyeTilt > 0.11
          ? '眼角上翘'
          : f.eyeTilt < -0.02
            ? '眼角下垂'
            : '眼睛偏圆',
    ];
    return parts.join('，') + (f.segmented ? '。' : '。（没分出头发区域，发型是按颜色估的）');
  }

  // ---------------------------------------------------------------------------
  // Sampling helpers
  // ---------------------------------------------------------------------------

  private sampleLocal(
    buf: PixelBuffer,
    frame: FaceFrame,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    step: number
  ): Rgb[] {
    const out: Rgb[] = [];
    for (let y = y0; y <= y1; y += step) {
      for (let x = x0; x <= x1; x += step) {
        const p = frame.toPixel(x, y);
        const c = buf.get(p.x, p.y);
        if (c) out.push(c);
      }
    }
    return out;
  }

  private collectLocal(
    buf: PixelBuffer,
    frame: FaceFrame,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    step: number,
    test: PixelTest
  ): Rgb[] {
    const out: Rgb[] = [];
    for (let y = y0; y <= y1; y += step) {
      for (let x = x0; x <= x1; x += step) {
        const p = frame.toPixel(x, y);
        const c = buf.get(p.x, p.y);
        if (c && test(p.x, p.y, c)) out.push(c);
      }
    }
    return out;
  }

  /** Pixels of one mask category, subsampled to roughly 160 samples across. */
  private maskPixels(buf: PixelBuffer, mask: CategoryMask, category: number): Rgb[] {
    const out: Rgb[] = [];
    const step = Math.max(1, Math.round(Math.max(buf.width, buf.height) / 160));
    for (let y = 0; y < buf.height; y += step) {
      for (let x = 0; x < buf.width; x += step) {
        if (mask.at(x, y) !== category) continue;
        const c = buf.get(x, y);
        if (c) out.push(c);
      }
    }
    return out;
  }

  /** Drops deep shadows and blown highlights before taking a median. */
  private midtones(pixels: Rgb[]): Rgb[] {
    return pixels.filter((p) => {
      const l = this.rgbToHsl(p).l;
      return l > 0.15 && l < 0.93;
    });
  }

  /** Share of pixels passing `test` in a face-local box, or null if mostly outside the image. */
  private regionShare(
    buf: PixelBuffer,
    frame: FaceFrame,
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    test: PixelTest
  ): number | null {
    let total = 0;
    let valid = 0;
    let hits = 0;
    const step = 0.06;
    for (let y = y0; y <= y1; y += step) {
      for (let x = x0; x <= x1; x += step) {
        total++;
        const p = frame.toPixel(x, y);
        const c = buf.get(p.x, p.y);
        if (!c) continue;
        valid++;
        if (test(p.x, p.y, c)) hits++;
      }
    }
    if (total === 0 || valid < total * 0.4) return null;
    return hits / valid;
  }

  /** Mean luminance gradient over hair pixels above the forehead, scaled to 0..1. */
  private hairTexture(
    buf: PixelBuffer,
    frame: FaceFrame,
    topY: number,
    isHair: PixelTest
  ): number {
    const d = Math.max(1, frame.iod * 0.02);
    let sum = 0;
    let n = 0;
    for (let y = topY - 0.9; y <= topY - 0.1; y += 0.04) {
      for (let x = -0.8; x <= 0.8; x += 0.04) {
        const p = frame.toPixel(x, y);
        const c = buf.get(p.x, p.y);
        if (!c || !isHair(p.x, p.y, c)) continue;
        const l0 = buf.luma(p.x, p.y);
        const lx = buf.luma(p.x + d, p.y);
        const ly = buf.luma(p.x, p.y + d);
        if (l0 === null || lx === null || ly === null) continue;
        sum += Math.hypot(lx - l0, ly - l0) / 255;
        n++;
      }
    }
    return n > 10 ? sum / n : 0.05;
  }

  private sampleIris(buf: PixelBuffer, center: PixelPoint, ring: PixelPoint[]): Rgb[] {
    const r = ring.reduce((acc, p) => acc + Math.hypot(p.x - center.x, p.y - center.y), 0) / ring.length;
    const out: Rgb[] = [];
    if (r < 1.5) {
      const c = buf.get(center.x, center.y);
      return c ? [c] : out;
    }
    const step = Math.max(0.5, r / 8);
    for (let dy = -r; dy <= r; dy += step) {
      for (let dx = -r; dx <= r; dx += step) {
        const d = Math.hypot(dx, dy);
        if (d < r * 0.35 || d > r * 0.85) continue;
        const c = buf.get(center.x + dx, center.y + dy);
        if (!c) continue;
        const { s, l } = this.rgbToHsl(c);
        if (l < 0.06 || l > 0.9 || (s < 0.08 && l > 0.7)) continue;
        out.push(c);
      }
    }
    return out;
  }

  /** Median of the image border if it is fairly uniform, otherwise null. */
  private estimateBackground(buf: PixelBuffer): Rgb | null {
    const border: Rgb[] = [];
    const n = 40;
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      for (const [x, y] of [
        [t * (buf.width - 1), 0],
        [t * (buf.width - 1), buf.height - 1],
        [0, t * (buf.height - 1)],
        [buf.width - 1, t * (buf.height - 1)],
      ]) {
        const c = buf.get(x, y);
        if (c) border.push(c);
      }
    }
    const m = this.median(border);
    if (!m) return null;
    const close = border.filter((p) => this.dist(p, m) < 30).length;
    return close / border.length > 0.6 ? m : null;
  }

  private kMeans2(pixels: Rgb[]): Array<{ center: Rgb; share: number }> {
    if (pixels.length === 0) return [];
    const luma = (p: Rgb) => 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
    const sorted = [...pixels].sort((a, b) => luma(a) - luma(b));
    let centers: Rgb[] = [
      sorted[Math.floor(sorted.length * 0.2)],
      sorted[Math.floor(sorted.length * 0.8)],
    ];
    let groups: Rgb[][] = [[], []];
    for (let iter = 0; iter < 8; iter++) {
      groups = [[], []];
      for (const p of pixels) {
        groups[this.dist(p, centers[0]) <= this.dist(p, centers[1]) ? 0 : 1].push(p);
      }
      centers = groups.map((g, i) => this.median(g) ?? centers[i]);
    }
    return groups
      .map((g, i) => ({ center: centers[i], share: g.length / pixels.length }))
      .filter((c) => c.share > 0)
      .sort((a, b) => b.share - a.share);
  }

  private median(pixels: Rgb[]): Rgb | null {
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

  private avgDefined(values: Array<number | null>): number | null {
    const v = values.filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  }

  private dist(a: Rgb, b: Rgb): number {
    return Math.hypot(a.r - b.r, a.g - b.g, a.b - b.b);
  }

  private clamp(v: number, lo: number, hi: number): number {
    return Math.min(hi, Math.max(lo, v));
  }

  // ---------------------------------------------------------------------------
  // Output helpers
  // ---------------------------------------------------------------------------

  private drawPaletteCutieMark(mainHex: string, accentHex: string, lightHex: string): string {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;

    const star = (cx: number, cy: number, outer: number, fill: string) => {
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outer : outer * 0.45;
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    };

    star(128, 134, 86, mainHex);
    star(58, 62, 34, accentHex);
    star(202, 70, 28, lightHex);
    return canvas.toDataURL('image/png');
  }

  private rgbToHsl({ r, g, b }: Rgb): { h: number; s: number; l: number } {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    let h = 0;
    let s = 0;
    if (max !== min) {
      const d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0);
      else if (max === gn) h = (bn - rn) / d + 2;
      else h = (rn - gn) / d + 4;
      h /= 6;
    }
    return { h, s, l };
  }

  private hslToHex(h: number, s: number, l: number): string {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    let r = l;
    let g = l;
    let b = l;
    if (s > 0) {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      r = hue2rgb(p, q, h + 1 / 3);
      g = hue2rgb(p, q, h);
      b = hue2rgb(p, q, h - 1 / 3);
    }
    const toHex = (x: number) =>
      Math.round(Math.max(0, Math.min(255, x * 255)))
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  private readFileAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = (e) => reject(e);
      reader.readAsDataURL(file);
    });
  }

  private loadImageElement(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      img.src = src;
    });
  }
}
