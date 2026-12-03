import {
  BODY_TYPE_PRESETS,
  buildManePresetStrands,
  buildTailPresetStrands,
} from '../data/mlpLorePresets';
import {
  EyeExpression,
  HairStrandConfig,
  ManePresetId,
  MouthExpression,
  PonyAccessoriesConfig,
  PonyBodyType,
  PonyCharacterConfig,
  PonyEyeShape,
  PonySpecies,
  TailPresetId,
} from '../types/pony';
import { AnimeFaceBox, AnimeFaceDetector } from './AnimeFaceDetector';
import { readAnimeFace } from './AnimeFaceReader';
import { FaceDetection, FaceLandmarkService, PixelPoint } from './FaceLandmarkService';
import { measureHairSilhouette } from './HairSilhouette';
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
type HairTie = 'none' | 'twin_tails' | 'buns' | 'tied_back';
type FringeKind = 'full' | 'side' | 'part' | 'none';
type MarkGlyph = 'star' | 'heart' | 'flower' | 'moon' | 'bolt' | 'leaf';
export type EyeColor =
  | 'black'
  | 'dark_brown'
  | 'brown'
  | 'amber'
  | 'hazel'
  | 'green'
  | 'blue'
  | 'gray'
  | 'red'
  | 'yellow'
  | 'purple'
  | 'pink';

/** Expression read from the face, each 0..1. */
export interface PhotoExpression {
  smile: number;
  /** Positive when the image-right mouth corner smiles more. */
  smileSkew: number;
  mouthOpen: number;
  pucker: number;
  frown: number;
  /** Eye closure, image-left eye then image-right eye. */
  blinkA: number;
  blinkB: number;
  squint: number;
  eyeWide: number;
  browDown: number;
  browUp: number;
}

const NEUTRAL_EXPRESSION: PhotoExpression = {
  smile: 0,
  smileSkew: 0,
  mouthOpen: 0,
  pucker: 0,
  frown: 0,
  blinkA: 0,
  blinkB: 0,
  squint: 0,
  eyeWide: 0,
  browDown: 0,
  browUp: 0,
};

/** Measurements taken from the photo. Geometry is in inter-ocular-distance (IOD) units. */
export interface PhotoFeatures {
  /** A real face with landmarks, a drawn face, or no face at all. */
  source: 'landmarks' | 'anime' | 'colors_only';
  /** How many of the uploaded pictures were used. */
  views: number;
  skin: Rgb;
  hair: Rgb;
  hairStreak: Rgb | null;
  iris: Rgb;
  eyeColor: EyeColor;
  /** False when the eye color is a fallback guess; it is then left out of the description. */
  eyeColorSure: boolean;
  /**
   * The iris measured against the eye white beside it, when that could be read: `rho` is how
   * bright it is by comparison (0.2 near black, 0.3 dark brown, 0.5 and up light eyes), `warmth`
   * is red over blue reflectance (above 1.26 brown, below 1 blue).
   */
  eyeShade: { rho: number; warmth: number } | null;
  eyeOpenness: number;
  /** Radians, positive = outer corner higher than inner corner. */
  eyeTilt: number;
  eyeWidth: number;
  faceRoundness: number;
  jawSquareness: number;
  hairLength: HairLength;
  hasBangs: boolean;
  fringe: FringeKind;
  hairTexture: number;
  hairVolume: number;
  /** True when hair/skin/clothes came from the segmentation mask rather than color guesses. */
  segmented: boolean;
  /** -1..1, which side the fringe falls to; + = image right (the subject's left). */
  bangsSide: number;
  /** Hair on both temples but a bare strip down the middle of the forehead. */
  centerPart: boolean;
  /** Thickness multiplier for the mane, from how far the hair sticks out beside the temples. */
  hairVolumeScale: number;
  clothes: Rgb | null;
  glasses: 'none' | 'clear' | 'dark';
  hat: Rgb | null;
  /** How far the hair reaches below the chin (negative = ends above it), longer side. */
  hairReach: number;
  /** Reach on the image-left and image-right side, for hair worn over one shoulder. */
  hairReachSides: [number, number];
  hairTie: HairTie;
  /** Zig-zag of the hair outline; straight hair is near 0. */
  hairWave: number;
  /** Share of the forehead covered by hair, 0..1. */
  foreheadCover: number;
  /** Almost no hair found (shaved or bald). */
  hairSparse: boolean;
  beard: boolean;
  /** Clothing comes right up under the chin (scarf, hoodie, turtleneck). */
  clothesAtNeck: boolean;
  /** Small accessory in the hair (clip, bow, band). */
  hairOrnament: Rgb | null;
  expression: PhotoExpression;
  /** Head turn, roughly -1..1; 0 is facing the camera. */
  yaw: number;
  /** Raw numbers behind the yes/no decisions above, for tuning. */
  debug: Record<string, number>;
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
  noseTip: 1,
  lipBottom: 17,
  // Face outline, forehead top to chin, down each side.
  ovalA: [10, 109, 67, 103, 54, 21, 162, 127, 234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152],
  ovalB: [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152],
};

const DEFAULT_GEOMETRY = {
  eyeOpenness: 0.34,
  eyeTilt: 0.05,
  eyeWidth: 0.47,
  faceRoundness: 0.78,
  jawSquareness: 0.4,
};

const ANALYSIS_MAX_DIM = 640;
/** Pictures of the same subject read together: one front view plus sides and back. */
export const MAX_VIEWS = 4;
/**
 * Skin this uniform between eyes and mouth is paint, not a photograph. On 30 portraits the two
 * measures topped out at 0.32 and 0.32; on 13 drawings the photo models accepted they started at
 * 0.36 and 0.54.
 */
const MIN_FACE_SKIN_SHARE = 0.6;
const MIN_DRAWN_BOX_FLAT = 0.1;
const DRAWN_TONE_SHARE = 0.34;
const DRAWN_FLAT_SHARE = 0.43;
/** Drawn faces are often tilted further than the detector tolerates; these turns are tried next. */
const ANIME_RETRY_ANGLES = [0.42, -0.42];

const EYE_COLOR_NAMES: Record<EyeColor, string> = {
  black: '黑眼睛',
  dark_brown: '深棕色眼睛',
  brown: '棕色眼睛',
  amber: '琥珀色眼睛',
  hazel: '榛色眼睛',
  green: '绿眼睛',
  blue: '蓝眼睛',
  gray: '灰眼睛',
  red: '红眼睛',
  yellow: '金色眼睛',
  purple: '紫眼睛',
  pink: '粉色眼睛',
};

interface ManeTraits {
  /** 0 = cropped, 0.5 = chin length, 1 = well past the shoulders. */
  length: number;
  /** Fringe types this style suits, best first. */
  fringe: FringeKind[];
  curl: number;
  tie: HairTie;
  tail: TailPresetId;
}

/** What each mane template looks like, in the same terms as the photo measurements. */
const MANE_TRAITS: Record<ManePresetId, ManeTraits> = {
  twilight_straight: { length: 0.6, fringe: ['full', 'side'], curl: 0, tie: 'none', tail: 'twilight_straight' },
  rainbow_spiky: { length: 0.05, fringe: ['none', 'side'], curl: 0.3, tie: 'none', tail: 'rainbow_layered' },
  pinkie_curly: { length: 0.5, fringe: ['full', 'side', 'none'], curl: 1, tie: 'none', tail: 'pinkie_poofy' },
  rarity_coils: { length: 0.82, fringe: ['side', 'none'], curl: 0.7, tie: 'none', tail: 'rarity_curled' },
  fluttershy_flowing: { length: 1, fringe: ['side', 'none'], curl: 0.1, tie: 'none', tail: 'fluttershy_swept' },
  applejack_tied: { length: 0.55, fringe: ['side', 'none', 'part'], curl: 0.1, tie: 'tied_back', tail: 'applejack_banded' },
  hime_cut: { length: 1, fringe: ['full'], curl: 0, tie: 'none', tail: 'twilight_straight' },
  center_part: { length: 0.85, fringe: ['part', 'none'], curl: 0.1, tie: 'none', tail: 'fluttershy_swept' },
  twin_tails: { length: 0.9, fringe: ['full', 'side'], curl: 0.1, tie: 'twin_tails', tail: 'rainbow_layered' },
  odango_buns: { length: 0.4, fringe: ['full', 'side'], curl: 0.1, tie: 'buns', tail: 'pinkie_poofy' },
  wolf_cut: { length: 0.25, fringe: ['full', 'side'], curl: 0.25, tie: 'none', tail: 'rainbow_layered' },
};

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

/** Where the head is, in face-local units. */
interface HeadBox {
  frame: FaceFrame;
  /** Top of the forehead (roughly the hairline). */
  topY: number;
  chinY: number;
  browY: number;
  /** Bottom of the lower lip. */
  lipY: number;
  /** Widest points of the face at local -x and +x. */
  leftX: number;
  rightX: number;
  /** Face outline x at a local y, on the -x side (dir -1) or the +x side (dir 1). */
  edge: (y: number, dir: -1 | 1) => number;
}

type HairMeasure = Pick<
  PhotoFeatures,
  | 'hairLength'
  | 'hasBangs'
  | 'fringe'
  | 'bangsSide'
  | 'centerPart'
  | 'hairVolume'
  | 'hairVolumeScale'
  | 'hairReach'
  | 'hairReachSides'
  | 'hairTie'
  | 'hairWave'
  | 'foreheadCover'
  | 'hairSparse'
> & { debug: Record<string, number> };

type ExtrasMeasure = Pick<
  PhotoFeatures,
  'glasses' | 'hat' | 'hairOrnament' | 'clothes' | 'clothesAtNeck' | 'beard'
> & { debug: Record<string, number> };

/** A rectangle of the source photo, in source pixels. */
interface SourceBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface View {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  box: SourceBox;
  /** Canvas pixels per source pixel. */
  scale: number;
  /** Radians the photo was turned about the middle of the box when drawn. */
  angle: number;
}

interface Pass {
  face: FaceDetection | null;
  mask: CategoryMask | null;
  modelFailed: boolean;
}

/** One uploaded picture after the models have run on it. */
interface Analysis {
  fileName: string;
  dataUrl: string;
  img: HTMLImageElement;
  view: View;
  pass: Pass;
  /** Drawn face, when the picture is a drawing; in view-canvas pixels. */
  anime: AnimeFaceBox | null;
  /** Skin flatness where the photo models found a face; see skinFlatness. */
  flatness: { tone: number; flat: number } | null;
  /** The same on the drawn-face box; see boxFlatness. */
  boxFlatness: { tone: number; flat: number } | null;
  /** The photo segmenter's mask, kept even when `pass.mask` was replaced by the drawn-face one. */
  photoMask: CategoryMask | null;
  /** Share of face landmarks lying on segmented face skin; -1 when it could not be checked. */
  faceSkinShare: number;
}

/** What the last run looked at, for checking by eye during development. */
export interface PonifyDebugView {
  canvas: HTMLCanvasElement;
  mask: CategoryMask | null;
  marks: Array<{ x: number; y: number; w?: number; h?: number; r?: number; color?: string }>;
}

/**
 * Picture -> pony:
 * 1. face landmarks + person segmentation, re-run on a head-and-shoulders crop when the face is small;
 *    if they see no face, a drawn-face detector and flat-color segmentation take over,
 * 2. measurements in a face-aligned frame (colors, hair outline, fringe, accessories, expression),
 * 3. with several pictures, the most frontal one is measured and the others only add what a front
 *    view hides: how far the hair goes down the back, and whether it is tied,
 * 4. the mane template is the best-scoring match to the measured hair, then bent toward the picture,
 * 5. the rest maps onto editor parameters with mild cartoon exaggeration.
 * Falls back to color clustering when no face of either kind is found.
 */
export class CharacterPonifier {
  private faceService = new FaceLandmarkService();
  private segService = new PortraitSegmentationService();
  private animeDetector = new AnimeFaceDetector();
  /** Development aid: keep a marked-up copy of the last analysed view in `lastDebug`. */
  public keepDebugView = false;
  public lastDebug: PonifyDebugView | null = null;

  public ponifyFromImageFile(file: File): Promise<PonifyAnalysisResult> {
    return this.ponifyFromImageFiles([file]);
  }

  /** Several pictures of the same person: one from the front, the rest from the side or behind. */
  public async ponifyFromImageFiles(files: File[]): Promise<PonifyAnalysisResult> {
    const analyses: Analysis[] = [];
    for (const file of files.slice(0, MAX_VIEWS)) analyses.push(await this.analyzeFile(file));
    if (analyses.length === 0) throw new Error('no image');

    // The main picture is the one facing the camera most squarely.
    const rank = (a: Analysis) =>
      a.pass.face ? 3 - Math.abs(this.yawOf(a.pass.face.points)) : a.anime ? 1 : 0;
    let main = analyses[0];
    for (const a of analyses) if (rank(a) > rank(main)) main = a;

    const { view, pass } = main;
    const image = this.imageOf(view);
    const buf = new PixelBuffer(image.data, image.width, image.height);
    this.lastDebug = null;
    if (this.keepDebugView) {
      const copy = document.createElement('canvas');
      copy.width = image.width;
      copy.height = image.height;
      copy.getContext('2d')!.putImageData(image, 0, 0);
      this.lastDebug = { canvas: copy, mask: pass.mask, marks: [] };
    }
    let features = pass.face
      ? this.extractFromLandmarks(buf, pass.face, pass.mask, main)
      : main.anime
        ? this.extractFromAnime(buf, image, main.anime, pass.mask)
        : this.extractColorsOnly(buf, pass.mask);
    const others = analyses.filter((a) => a !== main);
    if (others.length > 0) features = this.addOtherViews(features, others);
    features.views = analyses.length;
    if (main.flatness) {
      features.debug.animeSkinTone = main.flatness.tone;
      features.debug.animeSkinFlat = main.flatness.flat;
    }
    features.debug.viewFaceSkin = main.faceSkinShare;
    if (main.boxFlatness) {
      features.debug.animeBoxTone = main.boxFlatness.tone;
      features.debug.animeBoxFlat = main.boxFlatness.flat;
    }

    const generatedConfig = this.mapFeaturesToPony(features, this.ponyName(main.fileName));

    return {
      thumbnailDataUrl: main.dataUrl,
      extractedPalette: [
        generatedConfig.coatColor,
        generatedConfig.manePrimaryColor,
        generatedConfig.maneSecondaryColor,
        generatedConfig.eye.irisPrimaryColor,
      ],
      features,
      summaryText: this.describe(features, pass.modelFailed),
      generatedConfig,
    };
  }

  // ---------------------------------------------------------------------------
  // Stage 1: models
  // ---------------------------------------------------------------------------

  private async analyzeFile(file: File): Promise<Analysis> {
    const dataUrl = await this.readFileAsDataUrl(file);
    const img = await this.loadImageElement(dataUrl);

    const full = this.drawView(img, { x: 0, y: 0, w: img.width, h: img.height });
    let view = full;
    let pass = await this.analyze(view.canvas);
    const crop = this.portraitCrop(img, view, pass);
    if (crop) {
      const closer = this.drawView(img, crop);
      const second = await this.analyze(closer.canvas);
      if (second.face || !pass.face) {
        view = closer;
        pass = second;
      }
    }

    // The landmark model now and then sees a face in a bun or a pattern. A real face has segmented
    // face skin under nearly all of its landmarks: 0.84 to 1.00 on 30 portraits.
    let faceSkinShare = -1;
    if (pass.face && pass.mask) {
      const points = pass.face.points;
      let onSkin = 0;
      let n = 0;
      for (let i = 0; i < Math.min(468, points.length); i += 3) {
        n++;
        if (pass.mask.at(points[i].x, points[i].y) === SEG.faceSkin) onSkin++;
      }
      faceSkinShare = n ? onSkin / n : 0;
      if (faceSkinShare < MIN_FACE_SKIN_SHARE) pass = { ...pass, face: null };
    }

    // The photo models sometimes accept a drawn face, then read it badly (hair taken for clothes,
    // shading for a beard). A face painted in flat color goes to the drawn-face path instead.
    const flatness = pass.face ? this.skinFlatness(img, view, pass.face.points) : null;
    let anime: AnimeFaceBox | null = null;
    let boxFlatness: { tone: number; flat: number } | null = null;
    const photoMask = pass.mask;
    const painted =
      flatness !== null && flatness.tone > DRAWN_TONE_SHARE && flatness.flat > DRAWN_FLAT_SHARE;
    if (!pass.face || painted) {
      const drawn = await this.findAnimeFace(img, full).catch((err) => {
        console.warn('Anime face detector unavailable.', err);
        return null;
      });
      // The drawn-face detector also fires on photos now and then (the back of a head, twice).
      // Photographed surfaces are never flat: those two measured 0 and 0.04, 37 drawings 0.18 and up.
      const found = drawn ? this.boxFlatness(drawn.view, drawn.box) : null;
      if (drawn && (!found || found.flat > MIN_DRAWN_BOX_FLAT)) {
        boxFlatness = found;
        view = drawn.view;
        anime = drawn.box;
        pass = { ...pass, face: null, mask: drawn.mask };
      }
    }
    return {
      fileName: file.name,
      dataUrl,
      img,
      view,
      pass,
      anime,
      flatness,
      boxFlatness,
      photoMask,
      faceSkinShare,
    };
  }

  /**
   * How flat the skin between the eyes and the mouth is, read from the photo at full resolution:
   * `tone` is the share of pixels within a hair of the median color, `flat` the share with no
   * brightness change to their neighbors. Photographed skin has shading, pores and sensor noise;
   * cel-shaded skin is one color.
   */
  private skinFlatness(
    img: HTMLImageElement,
    view: View,
    lm: PixelPoint[]
  ): { tone: number; flat: number } | null {
    const a = this.toSource(view, lm[LM.irisR]);
    const b = this.toSource(view, lm[LM.irisL]);
    const iod = Math.hypot(b.x - a.x, b.y - a.y);
    if (iod < 12) return null;
    const cx = (a.x + b.x) / 2;
    const cy = (a.y + b.y) / 2 + 0.55 * iod;
    const hw = 0.6 * iod;
    const hh = 0.35 * iod;
    const k = Math.min(1, 96 / (2 * hw));
    const w = Math.max(8, Math.round(2 * hw * k));
    const h = Math.max(6, Math.round(2 * hh * k));
    const patch = document.createElement('canvas');
    patch.width = w;
    patch.height = h;
    const ctx = patch.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, cx - hw, cy - hh, 2 * hw, 2 * hh, 0, 0, w, h);
    return this.flatnessOf(ctx.getImageData(0, 0, w, h).data, w, h);
  }

  /** The same measure on the cheeks and nose of a drawn-face box, to weed out false hits on photos. */
  private boxFlatness(view: View, box: AnimeFaceBox): { tone: number; flat: number } | null {
    const x = Math.max(0, Math.round(box.x + 0.3 * box.w));
    const y = Math.max(0, Math.round(box.y + 0.58 * box.h));
    const w = Math.min(view.canvas.width - x, Math.round(0.4 * box.w));
    const h = Math.min(view.canvas.height - y, Math.round(0.22 * box.h));
    if (w < 8 || h < 5) return null;
    return this.flatnessOf(view.ctx.getImageData(x, y, w, h).data, w, h);
  }

  private flatnessOf(data: Uint8ClampedArray, w: number, h: number): { tone: number; flat: number } | null {
    const pixels: Rgb[] = [];
    for (let i = 0; i < w * h; i++) {
      if (data[i * 4 + 3] >= 80) pixels.push({ r: data[i * 4], g: data[i * 4 + 1], b: data[i * 4 + 2] });
    }
    const mid = this.median(pixels);
    if (!mid || pixels.length < 40) return null;
    const tone = pixels.filter((p) => this.dist(p, mid) < 12).length / pixels.length;
    const luma = (x: number, y: number) => {
      const o = (y * w + x) * 4;
      return 0.299 * data[o] + 0.587 * data[o + 1] + 0.114 * data[o + 2];
    };
    let flat = 0;
    let n = 0;
    for (let y = 0; y < h - 1; y++) {
      for (let x = 0; x < w - 1; x++) {
        const l0 = luma(x, y);
        if (Math.abs(luma(x + 1, y) - l0) + Math.abs(luma(x, y + 1) - l0) <= 2) flat++;
        n++;
      }
    }
    return { tone, flat: n ? flat / n : 0 };
  }

  /**
   * Draws a rectangle of the photo, optionally turned about its middle. Parts of the rectangle
   * outside the photo stay transparent, which every sampler treats as "no pixel".
   */
  private drawView(img: HTMLImageElement, box: SourceBox, angle = 0): View {
    const scale = Math.min(1, ANALYSIS_MAX_DIM / Math.max(box.w, box.h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(box.w * scale));
    canvas.height = Math.max(1, Math.round(box.h * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.drawImage(img, -(box.x + box.w / 2), -(box.y + box.h / 2));
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    return { canvas, ctx, box, scale, angle };
  }

  private imageOf(view: View): ImageData {
    return view.ctx.getImageData(0, 0, view.canvas.width, view.canvas.height);
  }

  /** View-canvas pixel -> photo pixel. */
  private toSource(view: View, p: PixelPoint): PixelPoint {
    const dx = (p.x - view.canvas.width / 2) / view.scale;
    const dy = (p.y - view.canvas.height / 2) / view.scale;
    const cos = Math.cos(view.angle);
    const sin = Math.sin(view.angle);
    return {
      x: view.box.x + view.box.w / 2 + dx * cos + dy * sin,
      y: view.box.y + view.box.h / 2 - dx * sin + dy * cos,
    };
  }

  /** Photo pixel -> view-canvas pixel. */
  private fromSource(view: View, p: PixelPoint): PixelPoint {
    const dx = p.x - (view.box.x + view.box.w / 2);
    const dy = p.y - (view.box.y + view.box.h / 2);
    const cos = Math.cos(view.angle);
    const sin = Math.sin(view.angle);
    return {
      x: view.canvas.width / 2 + (dx * cos - dy * sin) * view.scale,
      y: view.canvas.height / 2 + (dx * sin + dy * cos) * view.scale,
    };
  }

  /**
   * Looks for a drawn face in the whole picture (turning it if the head is tilted), then again on
   * a closer crop around the head so the hair and eyes have enough pixels.
   */
  private async findAnimeFace(
    img: HTMLImageElement,
    full: View
  ): Promise<{ view: View; box: AnimeFaceBox; mask: CategoryMask | null } | null> {
    let view = full;
    let faces = await this.animeDetector.detect(view.canvas);
    if (faces.length === 0) {
      // Padded so that turning the picture does not push its corners out of the canvas.
      const padded = { x: -0.15 * img.width, y: -0.15 * img.height, w: 1.3 * img.width, h: 1.3 * img.height };
      for (const angle of ANIME_RETRY_ANGLES) {
        const turned = this.drawView(img, padded, angle);
        const found = await this.animeDetector.detect(turned.canvas);
        if (found.length > 0) {
          view = turned;
          faces = found;
          break;
        }
      }
    }
    if (faces.length === 0) return null;
    let box = faces[0];

    const center = this.toSource(view, { x: box.x + box.w / 2, y: box.y + box.h / 2 });
    const side = box.w / view.scale;
    let crop: SourceBox = { x: center.x - 2.1 * side, y: center.y - 1.9 * side, w: 4.2 * side, h: 5.2 * side };
    if (view.angle === 0) {
      const x0 = Math.max(0, crop.x);
      const y0 = Math.max(0, crop.y);
      const x1 = Math.min(img.width, crop.x + crop.w);
      const y1 = Math.min(img.height, crop.y + crop.h);
      crop = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    if (crop.w >= 48 && crop.h >= 48 && crop.w * crop.h < 0.6 * img.width * img.height) {
      const closer = this.drawView(img, crop, view.angle);
      const expected = this.fromSource(closer, center);
      const size = side * closer.scale;
      const again = (await this.animeDetector.detect(closer.canvas, 0.5 * size)).filter(
        (f) => Math.hypot(f.x + f.w / 2 - expected.x, f.y + f.h / 2 - expected.y) < 0.6 * size
      );
      box = again[0] ?? {
        x: expected.x - size / 2,
        y: expected.y - size / 2,
        w: size,
        h: size,
        hits: box.hits,
      };
      view = closer;
    }

    // The photo segmenter is still worth a try for the clothes.
    const mask = await this.segService.segment(view.canvas).catch(() => null);
    return { view, box, mask };
  }

  private async analyze(canvas: HTMLCanvasElement): Promise<Pass> {
    const [faceRes, segRes] = await Promise.allSettled([
      this.faceService.detect(canvas),
      this.segService.segment(canvas),
    ]);
    if (faceRes.status === 'rejected') console.warn('Face landmarker unavailable.', faceRes.reason);
    if (segRes.status === 'rejected') console.warn('Segmenter unavailable.', segRes.reason);
    let mask = segRes.status === 'fulfilled' ? segRes.value : null;
    // The selfie model is trained on real people; on flat drawings it often finds no hair at all.
    if (mask && mask.count(SEG.hair) + mask.count(SEG.faceSkin) < 0.01 * mask.width * mask.height) {
      mask = null;
    }
    return {
      face: faceRes.status === 'fulfilled' ? faceRes.value : null,
      mask,
      modelFailed: faceRes.status === 'rejected',
    };
  }

  /**
   * Head-and-shoulders rectangle for a second, closer pass. Both models shrink their input to a
   * couple of hundred pixels, so a face that is small in the photo comes out with too little detail.
   */
  private portraitCrop(img: HTMLImageElement, view: View, pass: Pass): SourceBox | null {
    let box: SourceBox | null = null;
    if (pass.face) {
      const a = pass.face.points[LM.irisR];
      const b = pass.face.points[LM.irisL];
      const iod = Math.hypot(b.x - a.x, b.y - a.y) / view.scale;
      const cx = (a.x + b.x) / 2 / view.scale;
      const cy = (a.y + b.y) / 2 / view.scale;
      box = { x: cx - 3.5 * iod, y: cy - 3.6 * iod, w: 7 * iod, h: 9.4 * iod };
    } else if (pass.mask) {
      const head = pass.mask.bounds([SEG.faceSkin, SEG.hair]);
      if (head) {
        box = {
          x: (head.x - head.w * 0.35) / view.scale,
          y: (head.y - head.h * 0.2) / view.scale,
          w: (head.w * 1.7) / view.scale,
          h: (head.h * 1.6) / view.scale,
        };
      }
    }
    if (!box) return null;
    const x0 = Math.max(0, box.x);
    const y0 = Math.max(0, box.y);
    const x1 = Math.min(img.width, box.x + box.w);
    const y1 = Math.min(img.height, box.y + box.h);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 48 || h < 48) return null;
    if (w * h > 0.6 * img.width * img.height) return null;
    return { x: x0, y: y0, w, h };
  }

  // ---------------------------------------------------------------------------
  // Stage 2: measurements
  // ---------------------------------------------------------------------------

  private headFromLandmarks(lm: PixelPoint[]): HeadBox {
    const frame = new FaceFrame(lm[LM.irisR], lm[LM.irisL], lm[LM.chin]);
    const L = (i: number) => frame.toLocal(lm[i]);
    const sideA = L(LM.faceSideR);
    const sideB = L(LM.faceSideL);
    const leftX = Math.min(sideA.x, sideB.x);
    const rightX = Math.max(sideA.x, sideB.x);
    const outline = [...LM.ovalA, ...LM.ovalB].map(L);
    const byHeight = (dir: -1 | 1) =>
      outline.filter((p) => p.x * dir > 0.02).sort((p, q) => p.y - q.y);
    const sides = { neg: byHeight(-1), pos: byHeight(1) };
    const edge = (y: number, dir: -1 | 1): number => {
      const pts = dir < 0 ? sides.neg : sides.pos;
      if (pts.length === 0) return dir < 0 ? leftX : rightX;
      if (y <= pts[0].y) return pts[0].x;
      for (let i = 1; i < pts.length; i++) {
        if (y <= pts[i].y) {
          const t = (y - pts[i - 1].y) / Math.max(1e-4, pts[i].y - pts[i - 1].y);
          return pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t;
        }
      }
      return pts[pts.length - 1].x;
    };
    return {
      frame,
      topY: L(LM.foreheadTop).y,
      chinY: L(LM.chin).y,
      browY: (L(LM.browR).y + L(LM.browL).y) / 2,
      lipY: L(LM.lipBottom).y,
      leftX,
      rightX,
      edge,
    };
  }

  /** No landmarks: a rough head box from the face-skin area of the mask, eyes assumed at typical height. */
  private headFromMask(mask: CategoryMask): HeadBox | null {
    const face = mask.bounds([SEG.faceSkin], 60);
    if (!face || face.w < 12 || face.h < 12) return null;
    const cx = face.x + face.w / 2;
    const eyeY = face.y + face.h * 0.42;
    const frame = new FaceFrame(
      { x: cx - face.w * 0.21, y: eyeY },
      { x: cx + face.w * 0.21, y: eyeY },
      { x: cx, y: face.y + face.h }
    );
    const leftX = frame.toLocal({ x: face.x, y: eyeY }).x;
    const rightX = frame.toLocal({ x: face.x + face.w, y: eyeY }).x;
    const topY = frame.toLocal({ x: cx, y: face.y }).y;
    const chinY = frame.toLocal({ x: cx, y: face.y + face.h }).y;
    const edge = (y: number, dir: -1 | 1): number => {
      const t = this.clamp((y - chinY * 0.4) / Math.max(0.1, chinY * 0.6), 0, 1);
      return (dir < 0 ? leftX : rightX) * (1 - 0.6 * t * t);
    };
    return { frame, topY, chinY, browY: topY * 0.35, lipY: chinY * 0.72, leftX, rightX, edge };
  }

  /** Head turn from the landmarks alone, roughly -1..1. */
  private yawOf(lm: PixelPoint[]): number {
    const head = this.headFromLandmarks(lm);
    const halfW = (head.rightX - head.leftX) / 2;
    const nose = head.frame.toLocal(lm[LM.noseTip]);
    return this.clamp((nose.x - (head.leftX + head.rightX) / 2) / Math.max(0.2, halfW), -1, 1);
  }

  private extractFromLandmarks(
    buf: PixelBuffer,
    face: FaceDetection,
    mask: CategoryMask | null,
    origin: { img: HTMLImageElement; view: View }
  ): PhotoFeatures {
    const lm = face.points;
    const head = this.headFromLandmarks(lm);
    const { frame, topY, chinY, leftX, rightX } = head;
    const L = (i: number) => frame.toLocal(lm[i]);
    const expression = this.readExpression(face.blendshapes);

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
    // A smile or a half blink narrows the eyes; undo that so the eye shape is the person's, not the moment's.
    const closure = Math.max(expression.squint * 0.6, (expression.blinkA + expression.blinkB) / 2);
    const eyeOpenness = avg((m) => m.open) * (1 + 0.6 * this.clamp(closure, 0, 0.7));

    const halfW = (rightX - leftX) / 2;
    const top = L(LM.foreheadTop);
    const chin = L(LM.chin);
    const faceH = Math.hypot(chin.x - top.x, chin.y - top.y);
    const jawW = Math.hypot(L(LM.jawL).x - L(LM.jawR).x, L(LM.jawL).y - L(LM.jawR).y);
    const yaw = this.clamp((L(LM.noseTip).x - (leftX + rightX) / 2) / Math.max(0.2, halfW), -1, 1);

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

    const closeUp = this.readIris(origin.img, origin.view, lm);
    const iris = closeUp.iris ??
      this.median([
        ...this.sampleIris(buf, lm[LM.irisR], LM.irisRingR.map((i) => lm[i])),
        ...this.sampleIris(buf, lm[LM.irisL], LM.irisRingL.map((i) => lm[i])),
      ]) ?? { r: 110, g: 70, b: 50 };
    if (this.lastDebug) {
      for (const i of [LM.irisR, LM.irisL]) {
        this.lastDebug.marks.push({ x: lm[i].x, y: lm[i].y, r: Math.max(3, frame.iod * 0.1), color: '#00ffff' });
      }
    }

    const maskHair = mask ? this.maskPixels(buf, mask, SEG.hair) : [];
    // A mask that found the face but next to no hair is still a mask: the head is shaved or bald.
    // Guessing by color there would pick up the background as hair.
    const segmented = mask !== null && (maskHair.length > 60 || maskSkin.length > 150);
    let hair: Rgb;
    let hairStreak: Rgb | null;
    let isHair: PixelTest;
    if (segmented) {
      ({ hair, hairStreak } =
        maskHair.length > 0
          ? this.hairColorsFromPixels(maskHair)
          : { hair: { r: 60, g: 45, b: 38 }, hairStreak: null });
      isHair = (x, y) => mask!.at(x, y) === SEG.hair;
    } else {
      ({ hair, hairStreak, isHair } = this.hairColorsByGuess(buf, frame, skin, leftX, rightX, topY));
    }

    const hairShape = this.measureHair(buf, head, isHair, segmented);
    if (hairShape.hairSparse) {
      // Too little hair to read a color from; the eyebrows are the same color.
      const brows = [LM.browR, LM.browL].flatMap((i) => {
        const b = L(i);
        return this.sampleLocal(buf, frame, b.x - 0.22, b.x + 0.22, b.y - 0.05, b.y + 0.07, 0.025);
      });
      const luma = (p: Rgb) => 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
      brows.sort((a, b) => luma(a) - luma(b));
      hair = this.median(brows.slice(0, Math.ceil(brows.length * 0.35))) ?? hair;
      hairStreak = null;
    }
    const extras = this.measureExtras(buf, head, mask, skin, hair);
    // Without a mask, glasses can still show as a hard step across the nose bridge (under 0.5 on
    // bare faces, 0.85 and up with frames). A fringe hanging between the eyes does the same, so skip then.
    if (
      !mask &&
      extras.glasses === 'none' &&
      (extras.debug.bridgeContrast ?? 0) > 0.68 &&
      hairShape.debug.fringeC < 0.3
    ) {
      extras.glasses = 'clear';
    }

    // The color is only trusted when the eye white could be read, and not through lenses on a
    // small eye: glare and tint there once turned a dark brown eye blue.
    const behindLens = extras.glasses !== 'none' && (closeUp.debug.irisRadius ?? 0) < 10;
    const eyeColorSure = closeUp.named !== null && !behindLens;
    let eyeColor = closeUp.named?.color ?? this.eyeColorOf(iris, 'landmarks');
    let eyeShade = closeUp.named ? { rho: closeUp.named.rho, warmth: closeUp.named.warmth } : null;
    const hairLuma = 0.299 * hair.r + 0.587 * hair.g + 0.114 * hair.b;
    if (!eyeColorSure && hairLuma < 70 && !['black', 'dark_brown', 'brown'].includes(eyeColor)) {
      // An unreadable eye under dark hair is most likely dark.
      eyeColor = 'dark_brown';
      eyeShade = null;
    }

    return {
      source: 'landmarks',
      views: 1,
      skin,
      hair,
      hairStreak,
      iris,
      eyeColor,
      eyeColorSure,
      eyeShade,
      eyeOpenness,
      eyeTilt: avg((m) => m.tilt),
      eyeWidth: avg((m) => m.w),
      faceRoundness: (2 * halfW) / Math.max(1e-3, faceH),
      jawSquareness: this.clamp((jawW / Math.max(1e-3, 2 * halfW) - 0.72) / 0.18, 0, 1),
      hairTexture: this.hairTexture(buf, frame, topY, isHair),
      segmented,
      ...hairShape,
      ...extras,
      expression,
      yaw,
      debug: { ...hairShape.debug, ...extras.debug, ...closeUp.debug, chinY },
    };
  }

  /**
   * Iris color from the photo at full resolution. The analysis canvas leaves an iris only a few
   * pixels wide, where lashes, pupil and catchlights swamp the color. Here the ring between pupil
   * and rim is read between the lids, and the white of the eye corrects the lighting's color cast.
   */
  private readIris(
    img: HTMLImageElement,
    view: View,
    lm: PixelPoint[]
  ): {
    iris: Rgb | null;
    named: { color: EyeColor; rho: number; warmth: number } | null;
    debug: Record<string, number>;
  } {
    const ring: Rgb[] = [];
    const whites: Rgb[] = [];
    const pupil: Rgb[] = [];
    let radius = 0;
    const eyes = [
      { center: LM.irisR, rim: LM.irisRingR, lids: LM.eyeR },
      { center: LM.irisL, rim: LM.irisRingL, lids: LM.eyeL },
    ];
    for (const eye of eyes) {
      const c = lm[eye.center];
      const rCanvas =
        eye.rim.reduce((acc, i) => acc + Math.hypot(lm[i].x - c.x, lm[i].y - c.y), 0) / eye.rim.length;
      const rSrc = rCanvas / view.scale;
      if (rSrc < 2.5) continue;
      // Patch pixels per photo pixel; never enlarges, that adds nothing.
      const k = Math.min(1, 30 / rSrc);
      const half = 3.2 * rSrc;
      const mid = this.toSource(view, c);
      const size = Math.max(8, Math.round(2 * half * k));
      const patch = document.createElement('canvas');
      patch.width = size;
      patch.height = size;
      const pctx = patch.getContext('2d', { willReadFrequently: true })!;
      pctx.drawImage(img, mid.x - half, mid.y - half, 2 * half, 2 * half, 0, 0, size, size);
      const data = pctx.getImageData(0, 0, size, size).data;
      if (this.lastDebug) {
        // The eye close-ups go in the bottom corners of the debug copy.
        const dbg = this.lastDebug.canvas;
        const s = dbg.width * 0.3;
        const x = eye === eyes[0] ? 0 : dbg.width - s;
        dbg.getContext('2d')!.drawImage(patch, x, dbg.height - s, s, s);
      }
      const R = rSrc * k;
      const cx = size / 2;
      const cy = size / 2;
      const lidY = (i: number) => (this.toSource(view, lm[i]).y - mid.y) * k + cy;
      const yMin = Math.max(cy - R, lidY(eye.lids.upper) + 0.15 * R);
      const yMax = Math.min(cy + R, lidY(eye.lids.lower) - 0.05 * R);
      for (let y = Math.ceil(yMin); y <= yMax; y++) {
        for (let x = 0; x < size; x++) {
          const d = Math.hypot(x - cx, y - cy);
          const inRing = d > 0.5 * R && d < 0.88 * R;
          const inWhite = d > 1.3 * R && d < 2.3 * R && Math.abs(y - cy) < 0.4 * R;
          const inPupil = d < 0.3 * R;
          if (!inRing && !inWhite && !inPupil) continue;
          const o = (y * size + x) * 4;
          if (data[o + 3] < 80) continue;
          (inRing ? ring : inWhite ? whites : pupil).push({ r: data[o], g: data[o + 1], b: data[o + 2] });
        }
      }
      radius = Math.max(radius, R);
    }
    if (ring.length < 12) return { iris: null, named: null, debug: { irisRadius: radius } };

    const luma = (p: Rgb) => 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
    // Darkest quarter is pupil edge, lashes and the rim; brightest tenth is catchlight.
    ring.sort((a, b) => luma(a) - luma(b));
    const body = ring.slice(Math.floor(ring.length * 0.25), Math.ceil(ring.length * 0.9));
    let iris = this.median(body)!;

    // White balance: the eye white is the nearest thing to a gray card in a portrait. The band
    // beside the iris also catches lid skin and lashes, so only pale, weakly colored pixels count.
    const raw = iris;
    const irisLuma = luma(raw);
    const pale = whites.filter((p) => this.chroma(p) < 0.2 && luma(p) > irisLuma + 20);
    pale.sort((a, b) => luma(b) - luma(a));
    const sclera = pale.length >= 12 ? this.median(pale.slice(0, Math.ceil(pale.length * 0.5))) : null;
    let scleraLuma = 0;
    if (sclera) {
      scleraLuma = luma(sclera);
      const mean = (sclera.r + sclera.g + sclera.b) / 3;
      // Eye whites are a little pink themselves, so only most of the cast is taken out.
      const gain = (v: number) => this.clamp(1 + 0.7 * (mean / Math.max(1, v) - 1), 0.82, 1.22);
      iris = {
        r: Math.min(255, Math.round(iris.r * gain(sclera.r))),
        g: Math.min(255, Math.round(iris.g * gain(sclera.g))),
        b: Math.min(255, Math.round(iris.b * gain(sclera.b))),
      };
    }
    const named = sclera ? this.eyeColorByWhite(raw, sclera) : null;
    pupil.sort((a, b) => luma(a) - luma(b));
    const pupilDark = this.median(pupil.slice(0, Math.ceil(pupil.length * 0.5)));
    const pupilLuma = pupilDark ? luma(pupilDark) : 0;
    return {
      iris,
      named,
      debug: {
        irisPupil: pupilLuma,
        irisLift: sclera ? (irisLuma - pupilLuma) / Math.max(1, scleraLuma - pupilLuma) : 0,
        irisRadius: radius,
        irisSamples: body.length,
        scleraLuma,
        irisRho: named?.rho ?? 0,
        irisWarmth: named?.warmth ?? 0,
        irisRawR: raw.r,
        irisRawG: raw.g,
        irisRawB: raw.b,
        scleraR: sclera?.r ?? 0,
        scleraG: sclera?.g ?? 0,
        scleraB: sclera?.b ?? 0,
      },
    };
  }

  /**
   * Names a real eye from how much of each channel the iris reflects compared with the eye white
   * next to it. The absolute color says little: a gray eye in a dim photo is as dark as a brown
   * one in a bright photo, but against its own eye white the brown one is darker and redder.
   * Thresholds come from 24 portraits: brown eyes had warmth 1.28 to 1.87 and rho 0.23 to 0.32,
   * light eyes warmth 0.87 to 1.24 and rho 0.37 to 0.72.
   */
  private eyeColorByWhite(iris: Rgb, white: Rgb): { color: EyeColor; rho: number; warmth: number } {
    const luma = (p: Rgb) => 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
    const r = iris.r / Math.max(1, white.r);
    const g = iris.g / Math.max(1, white.g);
    const b = iris.b / Math.max(1, white.b);
    const rho = luma(iris) / Math.max(1, luma(white));
    const warmth = r / Math.max(1e-3, b);
    let color: EyeColor;
    if (warmth >= 1.26) {
      color = rho < 0.24 ? 'black' : rho < 0.31 ? 'dark_brown' : rho < 0.44 ? 'brown' : 'amber';
    } else if (rho < 0.2) {
      color = 'black';
    } else if (rho < 0.3 && warmth >= 1) {
      color = 'dark_brown';
    } else if (g > 1.04 * b && g > 0.97 * r) {
      color = 'green';
    } else if (warmth >= 1.08) {
      color = 'hazel';
    } else {
      color = warmth < 0.975 ? 'blue' : 'gray';
    }
    return { color, rho, warmth };
  }

  /**
   * Names the eye color from the color alone, for drawings and for photos where the eye white
   * could not be read. Photos and drawings need different rules: no real iris is red or purple.
   */
  private eyeColorOf(iris: Rgb, source: PhotoFeatures['source']): EyeColor {
    const { h, l } = this.rgbToHsl(iris);
    const c = this.chroma(iris);
    // A painted face the photo models accepted can still have eyes no person has.
    const unreal = c > 0.34 || (h > 0.72 && h < 0.95 && c > 0.18);
    if (source === 'landmarks' && !unreal) {
      if (c < 0.07) return l < 0.2 ? 'black' : l < 0.38 ? 'dark_brown' : 'gray';
      if (h < 0.105 || h > 0.92) {
        return l < 0.16 ? 'black' : l < 0.25 ? 'dark_brown' : l < 0.37 ? 'brown' : 'amber';
      }
      if (h < 0.19) return l < 0.24 ? 'dark_brown' : 'hazel';
      if (h < 0.47) return 'green';
      if (h < 0.72) return c < 0.1 && l > 0.42 ? 'gray' : 'blue';
      return l < 0.25 ? 'dark_brown' : 'brown';
    }
    if (c < 0.1) return l < 0.3 ? 'black' : 'gray';
    // Red needs to be strong; a dull red is a brown eye.
    if (h < 0.035 || h > 0.95) return c > 0.38 ? 'red' : l < 0.6 ? 'brown' : 'amber';
    if (h < 0.1) return l < 0.4 ? 'brown' : 'amber';
    if (h < 0.19) return 'yellow';
    if (h < 0.47) return 'green';
    if (h < 0.72) return 'blue';
    if (h < 0.84) return 'purple';
    return 'pink';
  }

  /** A drawn face: eyes and colors from flat-color analysis, hair outline from the mask grown out of it. */
  private extractFromAnime(
    buf: PixelBuffer,
    image: ImageData,
    box: AnimeFaceBox,
    photoMask: CategoryMask | null
  ): PhotoFeatures {
    const drawn = readAnimeFace(image.data, image.width, image.height, box);
    const chin = { x: box.x + box.w / 2, y: box.y + box.h };
    const frame = new FaceFrame(drawn.eyes[0], drawn.eyes[1], chin);
    const eyeY = (drawn.eyes[0].y + drawn.eyes[1].y) / 2;
    const leftX = frame.toLocal({ x: box.x, y: eyeY }).x;
    const rightX = frame.toLocal({ x: box.x + box.w, y: eyeY }).x;
    const chinY = frame.toLocal(chin).y;
    // The detector's box starts around the middle of the forehead.
    const topY = frame.toLocal({ x: chin.x, y: box.y }).y - 0.25;
    const browY = -Math.max(0.3, (drawn.eyeHeight * box.h) / frame.iod / 2 + 0.15);
    const edge = (y: number, dir: -1 | 1): number => {
      const t = this.clamp(y / Math.max(0.2, chinY), 0, 1);
      return (dir < 0 ? leftX : rightX) * (1 - 0.55 * t * t);
    };
    const head: HeadBox = { frame, topY, chinY, browY, lipY: chinY * 0.72, leftX, rightX, edge };

    const mask = drawn.mask;
    const hairShape = this.measureHair(buf, head, (x, y) => mask.at(x, y) === SEG.hair, true, true);

    const clothPixels = photoMask ? this.maskPixels(buf, photoMask, SEG.clothes) : [];
    let clothes = clothPixels.length > 80 ? this.median(clothPixels) : null;
    if (!clothes) {
      const below = this.sampleLocal(buf, frame, -0.5, 0.5, chinY + 0.5, chinY + 1.2, 0.05).filter(
        (p) => this.dist(p, drawn.skin) > 60 && this.dist(p, drawn.hair) > 50
      );
      if (below.length >= 20) clothes = this.median(below);
    }

    if (this.lastDebug) {
      this.lastDebug.mask = mask;
      this.lastDebug.marks.push({ x: box.x, y: box.y, w: box.w, h: box.h, color: '#ffffff' });
      for (const e of drawn.eyes) {
        this.lastDebug.marks.push({ x: e.x, y: e.y, r: box.w * 0.08, color: drawn.eyesFound ? '#00ffff' : '#ff0000' });
      }
    }

    return {
      source: 'anime',
      views: 1,
      skin: drawn.skin,
      hair: drawn.hair,
      hairStreak: drawn.hairStreak,
      iris: drawn.iris,
      eyeColor: this.eyeColorOf(drawn.iris, 'anime'),
      eyeColorSure: drawn.eyesFound,
      eyeShade: null,
      ...DEFAULT_GEOMETRY,
      // Drawn eyes are large and wide open.
      eyeOpenness: 0.42,
      eyeWidth: 0.55,
      faceRoundness: 0.8,
      hairTexture: 0.05,
      segmented: true,
      ...hairShape,
      hairSparse: false,
      glasses: 'none',
      hat: null,
      hairOrnament: null,
      clothes,
      clothesAtNeck: false,
      beard: false,
      expression: { ...NEUTRAL_EXPRESSION, smile: 0.25 },
      yaw: 0,
      debug: { ...hairShape.debug, ...drawn.debug, animeEyesFound: drawn.eyesFound ? 1 : 0, chinY },
    };
  }

  /**
   * Side and back views add what the front view cannot show: hair hanging down the back, and
   * hair gathered into a ponytail or bun. Everything else stays as measured from the front.
   */
  private addOtherViews(f: PhotoFeatures, others: Analysis[]): PhotoFeatures {
    let reach = f.hairReach;
    let tie = f.hairTie;
    const debug: Record<string, number> = {};
    let used = 0;
    for (const a of others) {
      let seenReach: number | null = null;
      let seenTie: 'none' | 'ponytail' | 'bun' = 'none';
      // Side and back views are read from the photo segmentation. The drawn-face detector
      // sometimes fires on the back of a head, so its mask is not used here.
      const mask = a.photoMask;
      if (!mask) continue;
      if (a.pass.face) {
        // A second face-on or three-quarter view: measure it the same way as the first.
        const image = this.imageOf(a.view);
        const hairShape = this.measureHair(
          new PixelBuffer(image.data, image.width, image.height),
          this.headFromLandmarks(a.pass.face.points),
          (x, y) => mask.at(x, y) === SEG.hair,
          true
        );
        seenReach = Math.max(...hairShape.hairReachSides);
        seenTie = hairShape.hairTie === 'tied_back' ? 'ponytail' : hairShape.hairTie === 'buns' ? 'bun' : 'none';
      } else {
        const outline = measureHairSilhouette(mask);
        if (outline) {
          seenReach = outline.reach;
          seenTie = outline.tie;
          Object.assign(debug, outline.debug, { viewKind: outline.kind === 'side' ? 1 : 2 });
        }
      }
      if (seenReach === null) continue;
      used++;
      debug.viewReach = Math.max(debug.viewReach ?? -9, seenReach);
      debug.viewTie = Math.max(debug.viewTie ?? 0, seenTie === 'ponytail' ? 1 : seenTie === 'bun' ? 2 : 0);
      if (tie === 'none' && seenTie === 'ponytail') tie = 'tied_back';
      if (tie === 'none' && seenTie === 'bun') tie = 'buns';
      // From behind, a short cut also ends at the nape, 0.5 to 0.9 above chin level, lower than
      // the front view shows. Only hair hanging below the nape says the hair is longer.
      if (a.pass.face || seenReach > -0.3) reach = Math.max(reach, seenReach);
    }
    if (used === 0) return f;

    const longer = reach > f.hairReach + 0.25;
    const sides: [number, number] =
      longer && tie === 'none'
        ? [Math.max(f.hairReachSides[0], reach), Math.max(f.hairReachSides[1], reach)]
        : f.hairReachSides;
    const hairReach = longer ? reach : f.hairReach;
    return {
      ...f,
      hairReach,
      hairReachSides: sides,
      hairLength: hairReach > 0.5 ? 'long' : hairReach < -0.7 ? 'short' : 'medium',
      hairTie: tie,
      hairSparse: f.hairSparse && tie === 'none' && !longer,
      debug: { ...f.debug, ...debug, viewsUsed: used },
    };
  }

  /** Everything about the hair's outline: how far down it goes, the fringe, volume, buns and tails. */
  private measureHair(
    buf: PixelBuffer,
    head: HeadBox,
    isHair: PixelTest,
    segmented: boolean,
    drawn = false
  ): HairMeasure {
    const { frame, topY, chinY, browY, leftX, rightX } = head;
    const halfW = Math.max(0.3, (rightX - leftX) / 2);
    const dirs = [-1, 1] as const;
    const share = (x0: number, x1: number, y0: number, y1: number) =>
      this.regionShare(buf, frame, x0, x1, y0, y1, isHair);
    const hairAt = (x: number, y: number): boolean | null => {
      const p = frame.toPixel(x, y);
      const c = buf.get(p.x, p.y);
      return c ? isHair(p.x, p.y, c) : null;
    };

    // Where the hair ends on each side, scanning down beside the face. Below the jaw the box also
    // reaches inward, where hair hanging behind the neck shows.
    const outward = segmented ? 1.0 : 0.7;
    const minShare = segmented ? 0.07 : 0.14;
    const reachSides = dirs.map((dir) => {
      const sideX = dir < 0 ? leftX : rightX;
      let bottom: number | null = null;
      let misses = 0;
      for (let y = -0.4; y < chinY + 3.6; y += 0.12) {
        const inward = segmented && y > chinY * 0.7 ? 0.45 : 0.1;
        const xa = sideX - dir * inward;
        const xb = sideX + dir * outward;
        const s = share(Math.min(xa, xb), Math.max(xa, xb), y, y + 0.12);
        if (s === null) break;
        if (s > minShare) {
          bottom = y + 0.12;
          misses = 0;
        } else if (bottom !== null ? ++misses >= 3 : y > 0.8) {
          break;
        }
      }
      return (bottom ?? topY) - chinY;
    }) as [number, number];
    // Hair that is clearly long on one side counts as long (swept over one
    // shoulder). Below that, a big gap between the sides is usually a turned
    // head showing the back of a short cut, so the two sides are averaged.
    const longer = Math.max(reachSides[0], reachSides[1]);
    const shorter = Math.min(reachSides[0], reachSides[1]);
    const hairReach = longer <= 0.5 && longer - shorter > 0.8 ? (longer + shorter) / 2 : longer;
    let hairLength: HairLength = 'medium';
    if (hairReach > 0.5) hairLength = 'long';
    else if (hairReach < -0.7) hairLength = 'short';

    // Fringe: hair over the forehead proper (hairline down to the brows), in left / center / right thirds.
    const bandY1 = browY - 0.1;
    const bandY0 = Math.min(topY + 0.05, bandY1 - 0.4);
    const xs = 0.72 * halfW;
    const fringeL = share(-xs, -0.28, bandY0, bandY1) ?? 0;
    const fringeC = share(-0.28, 0.28, bandY0, bandY1) ?? 0;
    const fringeR = share(0.28, xs, bandY0, bandY1) ?? 0;
    let fringe: FringeKind = 'none';
    if (fringeC > 0.4 && Math.min(fringeL, fringeR) > 0.3) fringe = 'full';
    else if (fringeC < 0.22 && fringeL > 0.25 && fringeR > 0.25) fringe = 'part';
    else if (Math.max(fringeL, fringeC, fringeR) > 0.3) fringe = 'side';
    const bangsSide = this.clamp((fringeR - fringeL) / Math.max(0.2, fringeR + fringeL), -1, 1);

    // Hair height above the eye line (a normal skull top is about 1.9 IOD).
    let volumeTop: number | null = null;
    for (let y = browY - 0.2; y > -4.5; y -= 0.1) {
      const s = share(-0.6, 0.6, y - 0.1, y);
      if (s === null) break;
      if (s > 0.3) volumeTop = y - 0.1;
      else if (volumeTop !== null) break;
    }
    const hairVolume = volumeTop === null ? 1.9 : -volumeTop;

    // How far hair sticks out beside the temples, relative to half the face width.
    const sideExtent = (dir: -1 | 1) => {
      const x0 = dir < 0 ? leftX : rightX;
      let ext = 0;
      for (let d = 0; d < 1.6; d += 0.06) {
        const x = x0 + dir * d;
        const s = share(x - 0.03, x + 0.03, -0.55, -0.15);
        if (s === null || s < 0.3) break;
        ext = d;
      }
      return ext;
    };
    const widthRatio = (sideExtent(-1) + sideExtent(1)) / 2 / halfW;

    // Total hair area around the head, in IOD^2. A full head of short hair is about 2.
    let hairArea = 0;
    for (let y = topY - 1.6; y <= chinY + 1.5; y += 0.1) {
      for (let x = leftX - 1.5; x <= rightX + 1.5; x += 0.1) {
        if (hairAt(x, y)) hairArea += 0.01;
      }
    }

    // Buns: the hair's top edge, column by column. A plain head is highest in the middle.
    const topAt = (x: number): number | null => {
      for (let y = topY - 2.6; y < browY; y += 0.06) {
        const h = hairAt(x, y);
        if (h) return y;
      }
      return null;
    };
    const highest = (x0: number, x1: number): number | null => {
      let best: number | null = null;
      for (let x = x0; x <= x1 + 1e-6; x += 0.1) {
        const t = topAt(x);
        if (t !== null && (best === null || t < best)) best = t;
      }
      return best;
    };
    const crown = highest(-0.2, 0.2);
    const lobeL = highest(-1.5, -0.7);
    const lobeR = highest(0.7, 1.5);
    // Drawn heads carry ribbons, ears and tufts up there, so they need a bigger bump.
    const bump = drawn ? 0.45 : 0.2;
    const twoBuns =
      crown !== null && lobeL !== null && lobeR !== null && lobeL < crown - bump && lobeR < crown - bump;
    // One bun on top: the hair is tall but narrow just under its top.
    let topKnotWidth = 9;
    if (crown !== null) {
      let x0 = 0;
      let x1 = 0;
      while (x0 > -2 && hairAt(x0 - 0.06, crown + 0.35)) x0 -= 0.06;
      while (x1 < 2 && hairAt(x1 + 0.06, crown + 0.35)) x1 += 0.06;
      topKnotWidth = x1 - x0;
    }
    // Narrower than 0.4 is a stray lock (or a drawn character's antenna hair), not a bun.
    const topBun = hairVolume > 2.7 && topKnotWidth < 1.3 && topKnotWidth > 0.4;

    // Tails: below ear level, hair that starts well away from the cheek instead of hugging it.
    // Drawn characters usually keep a lock beside the cheek as well, so there a clear gap
    // followed by more hair further out counts too.
    const tails = dirs.map((dir) => {
      let rows = 0;
      let detached = 0;
      const yFrom = drawn ? chinY * 0.2 : chinY * 0.55;
      const yTo = drawn ? chinY + 0.5 : chinY;
      for (let y = yFrom; y <= yTo; y += 0.1) {
        rows++;
        const e = head.edge(y, dir);
        let first: number | null = null;
        let gapStart: number | null = null;
        let run = 0;
        let split = false;
        for (let d = 0; d < (drawn ? 2.8 : 1.9); d += 0.05) {
          const h = hairAt(e + dir * d, y);
          if (h === null) break;
          if (h) {
            if (first === null) {
              first = d;
              if (!drawn) break;
            }
            if (gapStart !== null) {
              if (d - gapStart >= 0.25) {
                run += 0.05;
                if (run >= 0.2) {
                  split = true;
                  break;
                }
              } else {
                gapStart = null;
              }
            }
          } else if (first !== null) {
            if (gapStart === null) gapStart = d;
            run = 0;
          }
        }
        if ((first !== null && first > 0.4) || split) detached++;
      }
      return rows ? detached / rows : 0;
    });

    // Outline waviness: how much the outer edge of the hair zig-zags going down.
    const waves: number[] = [];
    for (const dir of dirs) {
      const xsOut: number[] = [];
      const yEnd = Math.min(chinY + 1.2, chinY + reachSides[dir < 0 ? 0 : 1]);
      for (let y = 0; y <= yEnd; y += 0.1) {
        const e = head.edge(y, dir);
        let outer: number | null = null;
        for (let d = 1.9; d >= -0.1; d -= 0.04) {
          if (hairAt(e + dir * d, y)) {
            outer = d;
            break;
          }
        }
        if (outer !== null) xsOut.push(outer);
      }
      if (xsOut.length >= 6) {
        // Only reversals count: a bob curves in smoothly, curls go in and out.
        let sum = 0;
        for (let i = 1; i < xsOut.length - 1; i++) {
          const a = xsOut[i] - xsOut[i - 1];
          const b = xsOut[i + 1] - xsOut[i];
          if (a * b < 0) sum += Math.min(Math.abs(a), Math.abs(b));
        }
        waves.push(sum / (xsOut.length - 2));
      }
    }
    const hairWave = waves.length ? waves.reduce((a, b) => a + b, 0) / waves.length : 0;

    // Drawn twin tails: under the chin there is hair far out on both sides and none near the
    // neck, where loose long hair would hang.
    let outerL = 0;
    let outerR = 0;
    let inner = 1;
    if (drawn) {
      const y0 = chinY + 0.15;
      const y1 = chinY + 0.9;
      const far = Math.max(1.3, halfW + 0.35);
      outerL = share(-far - 1.4, -far, y0, y1) ?? 0;
      outerR = share(far, far + 1.4, y0, y1) ?? 0;
      inner = share(-far + 0.3, far - 0.3, y0, y1) ?? 1;
    }
    const drawnTwin = drawn && outerL > 0.22 && outerR > 0.22 && inner < 0.12;

    let hairTie: HairTie = 'none';
    if (segmented) {
      const [reachA, reachB] = reachSides;
      if (twoBuns || topBun) hairTie = 'buns';
      else if (drawnTwin) hairTie = 'twin_tails';
      else if (Math.min(tails[0], tails[1]) > (drawn ? 0.45 : 0.5) && Math.min(reachA, reachB) > -0.3) {
        hairTie = 'twin_tails';
      }
      else if (
        // Not for drawings: there one long side is usually the pose, not a side ponytail.
        !drawn &&
        ((tails[0] > 0.5 && reachA > 0 && reachB < -0.5) || (tails[1] > 0.5 && reachB > 0 && reachA < -0.5))
      ) {
        hairTie = 'tied_back';
      }
    }

    return {
      hairLength,
      hasBangs: fringe === 'full' || fringe === 'side',
      fringe,
      bangsSide: fringe === 'none' ? 0 : bangsSide,
      centerPart: fringe === 'part',
      hairVolume,
      hairVolumeScale: this.clamp(0.85 + 0.45 * widthRatio, 0.85, 1.3),
      hairReach,
      hairReachSides: reachSides,
      hairTie,
      hairWave,
      foreheadCover: (fringeL + fringeC + fringeR) / 3,
      hairSparse: segmented && hairArea < 0.6,
      debug: {
        fringeL,
        fringeC,
        fringeR,
        hairArea,
        widthRatio,
        crown: crown ?? 0,
        lobeL: lobeL ?? 0,
        lobeR: lobeR ?? 0,
        topKnotWidth,
        tailA: tails[0],
        tailB: tails[1],
        animeOuterL: outerL,
        animeOuterR: outerR,
        animeInner: inner,
      },
    };
  }

  /** Glasses, hat, hair clip, clothes and beard. Most of it needs the segmentation mask. */
  private measureExtras(
    buf: PixelBuffer,
    head: HeadBox,
    mask: CategoryMask | null,
    skin: Rgb,
    hair: Rgb
  ): ExtrasMeasure {
    const { frame, topY, chinY, lipY } = head;
    const debug: Record<string, number> = {};
    let glasses: PhotoFeatures['glasses'] = 'none';
    let hat: Rgb | null = null;
    let hairOrnament: Rgb | null = null;
    let clothes: Rgb | null = null;
    let clothesAtNeck = false;

    // Beard: the chin is closer to the hair color than to the cheeks.
    const chinPixels = this.sampleLocal(buf, frame, -0.32, 0.32, lipY + 0.12, chinY - 0.04, 0.04);
    let beardShare = 0;
    if (chinPixels.length > 12 && this.dist(hair, skin) > 70) {
      const hits = chinPixels.filter((p) => this.dist(p, hair) < this.dist(p, skin) * 0.85).length;
      beardShare = hits / chinPixels.length;
    }
    debug.beard = beardShare;

    if (mask) {
      const is = (category: number): PixelTest => (x, y) => mask.at(x, y) === category;
      const share = (x0: number, x1: number, y0: number, y1: number, test: PixelTest) =>
        this.regionShare(buf, frame, x0, x1, y0, y1, test);

      const eyeAcc =
        this.avgDefined([
          share(-0.85, -0.15, -0.25, 0.25, is(SEG.accessory)),
          share(0.15, 0.85, -0.25, 0.25, is(SEG.accessory)),
        ]) ?? 0;
      const bridgeAcc = share(-0.12, 0.12, -0.2, 0.08, is(SEG.accessory)) ?? 0;
      debug.eyeAcc = eyeAcc;
      debug.bridgeAcc = bridgeAcc;
      if (eyeAcc > 0.1 || bridgeAcc > 0.15) {
        const lens = this.sampleLocal(buf, frame, -0.65, -0.35, -0.12, 0.12, 0.03).concat(
          this.sampleLocal(buf, frame, 0.35, 0.65, -0.12, 0.12, 0.03)
        );
        const lensColor = this.median(lens);
        // Sunglasses: the lens area is near black and far darker than the face, not just in shade.
        const lensL = lensColor ? this.rgbToHsl(lensColor).l : 1;
        glasses = lensL < 0.16 && lensL < this.rgbToHsl(skin).l * 0.45 ? 'dark' : 'clear';
      }

      const headAcc = share(-0.9, 0.9, topY - 1.0, topY - 0.1, is(SEG.accessory)) ?? 0;
      debug.headAcc = headAcc;
      if (headAcc > 0.04) {
        const color = this.median(
          this.collectLocal(buf, frame, -0.9, 0.9, topY - 1.0, topY - 0.1, 0.05, is(SEG.accessory))
        );
        if (headAcc > 0.3) hat = color;
        else hairOrnament = color;
      }

      const clothPixels = this.maskPixels(buf, mask, SEG.clothes);
      if (clothPixels.length > 80) clothes = this.median(clothPixels);
      const neckCloth = share(-0.5, 0.5, chinY + 0.15, chinY + 0.75, is(SEG.clothes)) ?? 0;
      debug.neckCloth = neckCloth;
      clothesAtNeck = neckCloth > 0.55;

      const chinHair = share(-0.32, 0.32, lipY + 0.12, chinY - 0.04, is(SEG.hair)) ?? 0;
      debug.chinHair = chinHair;
      beardShare = Math.max(beardShare, chinHair);
    }

    // Glasses bridge shows as a hard dark-light step across the top of the nose.
    const bridge: number[] = [];
    for (let y = -0.3; y <= 0.2; y += 0.02) {
      const p = frame.toPixel(0, y);
      const l = buf.luma(p.x, p.y);
      if (l !== null) bridge.push(l);
    }
    if (bridge.length > 6) {
      const sorted = [...bridge].sort((a, b) => a - b);
      const lo = sorted[Math.floor(sorted.length * 0.1)];
      const hi = sorted[Math.floor(sorted.length * 0.9)];
      debug.bridgeContrast = (hi - lo) / Math.max(40, hi);
    }

    return { glasses, hat, hairOrnament, clothes, clothesAtNeck, beard: beardShare > 0.5, debug };
  }

  private readExpression(shapes: Record<string, number>): PhotoExpression {
    if (Object.keys(shapes).length === 0) return { ...NEUTRAL_EXPRESSION };
    const s = (name: string) => shapes[name] ?? 0;
    const both = (name: string) => (s(`${name}Left`) + s(`${name}Right`)) / 2;
    return {
      smile: both('mouthSmile'),
      // "Left" in the model is the subject's left, which is image right.
      smileSkew: s('mouthSmileLeft') - s('mouthSmileRight'),
      mouthOpen: s('jawOpen'),
      pucker: s('mouthPucker'),
      frown: both('mouthFrown'),
      blinkA: s('eyeBlinkRight'),
      blinkB: s('eyeBlinkLeft'),
      squint: both('eyeSquint'),
      eyeWide: both('eyeWide'),
      browDown: both('browDown'),
      browUp: s('browInnerUp'),
    };
  }

  /** Main hair color = median of all hair pixels; a streak only if a second cluster differs in hue, not just in shading. */
  private hairColorsFromPixels(pixels: Rgb[]): { hair: Rgb; hairStreak: Rgb | null } {
    const clusters = this.kMeans2(pixels);
    // Hair reads as the color of its lit half; the plain median is dragged down by shadowed strands.
    const luma = (p: Rgb) => 0.299 * p.r + 0.587 * p.g + 0.114 * p.b;
    const byLuma = [...pixels].sort((a, b) => luma(a) - luma(b));
    const all = this.median(byLuma.slice(Math.floor(byLuma.length * 0.4)))!;
    if (clusters.length < 2 || clusters[1].share < 0.2) return { hair: all, hairStreak: null };
    const a = this.rgbToHsl(clusters[0].center);
    const b = this.rgbToHsl(clusters[1].center);
    const hueGap = Math.min(Math.abs(a.h - b.h), 1 - Math.abs(a.h - b.h));
    const distinct =
      (hueGap > 0.07 && Math.min(this.chroma(clusters[0].center), this.chroma(clusters[1].center)) > 0.16) ||
      Math.abs(a.l - b.l) > 0.42;
    return distinct
      ? { hair: clusters[0].center, hairStreak: clusters[1].center }
      : { hair: all, hairStreak: null };
  }

  /** No mask: hair = pixels above/beside the head that are neither skin nor background. */
  private hairColorsByGuess(
    buf: PixelBuffer,
    frame: FaceFrame,
    skin: Rgb,
    leftX: number,
    rightX: number,
    topY: number
  ): { hair: Rgb; hairStreak: Rgb | null; isHair: PixelTest } {
    const background = this.estimateBackground(buf);
    const isCandidateHair = (p: Rgb) =>
      this.dist(p, skin) > 45 && (!background || this.dist(p, background) > 30);
    const aboveHead = this.sampleLocal(buf, frame, -1.0, 1.0, topY - 1.0, topY - 0.12, 0.05);
    const temples = [
      ...this.sampleLocal(buf, frame, leftX - 0.5, leftX - 0.05, -0.6, 0.3, 0.05),
      ...this.sampleLocal(buf, frame, rightX + 0.05, rightX + 0.5, -0.6, 0.3, 0.05),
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

    // With a mask the hair outline can still be measured around a rough head box.
    const head = mask && segmented ? this.headFromMask(mask) : null;
    if (head) {
      // Drawn eyes are big and saturated: the commonest vivid hue on the face that is neither skin nor hair.
      const vivid = this.sampleLocal(buf, head.frame, head.leftX * 0.85, head.rightX * 0.85, head.topY, head.chinY * 0.45, 0.04).filter((p) => {
        const { s, l } = this.rgbToHsl(p);
        return s > 0.3 && l > 0.15 && l < 0.8 && this.dist(p, skin) > 70 && this.dist(p, hair) > 50;
      });
      if (vivid.length > 12) {
        const bins: Rgb[][] = Array.from({ length: 12 }, () => []);
        for (const p of vivid) bins[Math.min(11, Math.floor(this.rgbToHsl(p).h * 12))].push(p);
        bins.sort((a, b) => b.length - a.length);
        iris = this.median(bins[0]) ?? iris;
      }
    }
    const hairShape: HairMeasure = head
      ? this.measureHair(buf, head, (x, y) => mask!.at(x, y) === SEG.hair, true)
      : {
          hairLength: 'medium',
          hasBangs: true,
          fringe: 'full',
          bangsSide: 0,
          centerPart: false,
          hairVolume: 1.9,
          hairVolumeScale: 1,
          hairReach: 0,
          hairReachSides: [0, 0],
          hairTie: 'none',
          hairWave: 0,
          foreheadCover: 0.6,
          hairSparse: false,
          debug: {},
        };
    const clothPixels = mask ? this.maskPixels(buf, mask, SEG.clothes) : [];
    const extras: ExtrasMeasure = head
      ? this.measureExtras(buf, head, mask, skin, hair)
      : {
          glasses: 'none',
          hat: null,
          hairOrnament: null,
          clothes: clothPixels.length > 80 ? this.median(clothPixels) : null,
          clothesAtNeck: false,
          beard: false,
          debug: {},
        };

    return {
      source: 'colors_only',
      views: 1,
      skin,
      hair,
      hairStreak,
      iris,
      eyeColor: this.eyeColorOf(iris, 'colors_only'),
      eyeColorSure: false,
      eyeShade: null,
      ...DEFAULT_GEOMETRY,
      hairTexture: 0.05,
      segmented,
      ...hairShape,
      ...extras,
      // A rough head box is not good enough to tell a beard or glasses from shading.
      beard: false,
      glasses: 'none',
      expression: { ...NEUTRAL_EXPRESSION },
      yaw: 0,
      debug: { ...hairShape.debug, ...extras.debug },
    };
  }

  // ---------------------------------------------------------------------------
  // Stage 3-4: measurements -> editor parameters
  // ---------------------------------------------------------------------------

  /** 0 = cropped, 0.5 = chin length, 1 = well past the shoulders. */
  private hairLengthIndex(f: PhotoFeatures): number {
    return this.clamp((f.hairReach + 1.3) / 2.6, 0, 1);
  }

  private hairCurl(f: PhotoFeatures): number {
    const texture = this.clamp((f.hairTexture - 0.08) / 0.07, 0, 1);
    if (!f.segmented) return texture;
    const wave = this.clamp((f.hairWave - 0.015) / 0.03, 0, 1);
    // Drawn hair is all big volume and line art; only the outline says anything about curls.
    if (f.source === 'anime') return this.clamp((f.hairWave - 0.03) / 0.04, 0, 1);
    // Hair that stands far off the head (an afro, a big perm) counts as curly whatever the strands show.
    const poof = Math.max(
      this.clamp((f.hairVolume - 2.4) / 0.6, 0, 1),
      this.clamp(((f.debug.widthRatio ?? 0) - 0.75) / 0.25, 0, 1)
    );
    return this.clamp(Math.max(0.6 * texture + 0.5 * wave, poof), 0, 1);
  }

  /** Scores every mane template against the measured hair and returns the closest. */
  private pickMane(f: PhotoFeatures): ManePresetId {
    const length = this.hairLengthIndex(f);
    const curl = this.hairCurl(f);
    let best: ManePresetId = 'twilight_straight';
    let bestScore = -Infinity;
    for (const id of Object.keys(MANE_TRAITS) as ManePresetId[]) {
      const t = MANE_TRAITS[id];
      let score = -2.4 * Math.abs(t.length - length) - 2 * Math.abs(t.curl - curl);
      const rank = t.fringe.indexOf(f.fringe);
      score += rank === 0 ? 1 : rank === 1 ? 0.6 : rank === 2 ? 0.3 : 0;
      if (t.tie !== 'none') score += t.tie === f.hairTie ? 3 : id === 'applejack_tied' ? -0.9 : -3;
      else if (f.hairTie !== 'none') score -= 1;
      if (score > bestScore) {
        bestScore = score;
        best = id;
      }
    }
    return best;
  }

  private mapFeaturesToPony(f: PhotoFeatures, name: string): PonyCharacterConfig {
    const manePreset = f.hairSparse ? 'rainbow_spiky' : this.pickMane(f);
    const tailPreset = MANE_TRAITS[manePreset].tail;
    const maneStrands = this.fitManeToPhoto(buildManePresetStrands(manePreset), manePreset, f);
    const e = f.expression;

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
    // Thresholds sit at the edges of what real portraits measure (tilt 0..0.17, openness 0.29..0.45).
    // The narrow shape looks fierce, so it is not used when the eyes are only narrowed by a smile.
    if (f.eyeOpenness < 0.31 && e.smile < 0.4) eyeShape = 'rainbow_sporty';
    else if (f.eyeTilt > 0.14) eyeShape = 'rarity_glamour';
    else if (f.eyeTilt < 0.03) eyeShape = 'fluttershy_gentle';
    else if (f.jawSquareness > 0.62) eyeShape = 'applejack_classic';
    const eyeTilt = this.clamp((f.eyeTilt - shapeBaseTilt[eyeShape]) * 1.3, -0.2, 0.2);

    let eyeExpression: EyeExpression = 'normal';
    const blink = (e.blinkA + e.blinkB) / 2;
    if (Math.abs(e.blinkA - e.blinkB) > 0.4 && Math.max(e.blinkA, e.blinkB) > 0.6) eyeExpression = 'wink';
    else if (blink > 0.55) eyeExpression = e.smile > 0.35 ? 'smiling' : 'closed';
    else if (e.eyeWide > 0.4) eyeExpression = 'wide';
    // Low brows alone score around 0.5 on calm faces, so anger needs more than that.
    else if (e.browDown > 0.72 && e.smile < 0.15) eyeExpression = 'angry';
    else if (e.browUp > 0.5 && e.frown > 0.2) eyeExpression = 'sad';
    else if (blink > 0.35 && e.smile < 0.3) eyeExpression = 'half';

    let mouthExpression: MouthExpression = 'neutral';
    if (e.mouthOpen > 0.3 && e.smile > 0.35) mouthExpression = 'laugh';
    else if (e.mouthOpen > 0.35) mouthExpression = 'o';
    else if (e.smile > 0.6) mouthExpression = 'grin';
    else if (e.smile > 0.2 && Math.abs(e.smileSkew) > 0.3) mouthExpression = 'smirk';
    else if (e.smile > 0.12) mouthExpression = 'smile';
    // A closed, relaxed mouth already scores above 0.5 here.
    else if (e.pucker > 0.8) mouthExpression = 'pout';
    else if (e.frown > 0.3) mouthExpression = 'frown';

    let bodyType: PonyBodyType = 'standard_mare';
    if (f.beard || (f.jawSquareness > 0.75 && f.faceRoundness < 0.78)) bodyType = 'stallion_buff';
    // Real faces measure 0.74..0.93 for roundness and 0.39..0.46 for eye width.
    else if (f.eyeWidth > 0.455 && f.faceRoundness > 0.86) bodyType = 'filly';
    else if (f.faceRoundness < 0.76) bodyType = 'slender_tall';
    const proportions = { ...BODY_TYPE_PRESETS[bodyType].proportions };
    proportions.muzzleSquareness = this.clamp(f.jawSquareness * 0.8, 0, 1);
    proportions.headScale = this.clamp(
      proportions.headScale + (f.faceRoundness - 0.78) * 0.4,
      0.9,
      1.3
    );

    // Coat follows the skin tone, lifted toward pastel but keeping light / tan / dark apart.
    const skin = this.rgbToHsl(f.skin);
    const coatS = this.clamp(skin.s * 1.2 + 0.1, 0.35, 0.8);
    const coatL = this.clamp(0.21 + skin.l * 0.9, 0.42, 0.9);
    const coat = this.hslToHex(skin.h, coatS, coatL);
    const coatSecondary = this.hslToHex(skin.h, this.clamp(coatS + 0.08, 0.3, 0.8), coatL - 0.08);
    const hoof = this.hslToHex(skin.h, coatS, coatL - 0.12);

    // Mane keeps the hair color. Black, grey and white stay neutral instead of being pushed to a hue.
    const hair = this.rgbToHsl(f.hair);
    const hairNeutral = this.chroma(f.hair) < 0.1;
    const maneL = this.clamp(hair.l, 0.17, 0.8);
    // Dark browns already measure as saturated; pushing them further turns them red.
    const maneS = hairNeutral
      ? Math.min(hair.s, 0.14)
      : hair.l < 0.3
        ? this.clamp(hair.s * 0.9, 0.18, 0.6)
        : this.clamp(hair.s * 1.15 + 0.08, 0.3, 0.9);
    const manePrimary = this.hslToHex(hair.h, maneS, maneL);
    const streak = f.hairStreak ? this.rgbToHsl(f.hairStreak) : null;
    const maneSecondary =
      streak && f.hairStreak
        ? this.hslToHex(
            streak.h,
            this.chroma(f.hairStreak) < 0.1 ? Math.min(streak.s, 0.14) : this.clamp(streak.s * 1.1 + 0.1, 0.3, 0.92),
            this.clamp(streak.l, 0.22, 0.82)
          )
        : this.hslToHex(hair.h, maneS, this.clamp(maneL + 0.1, 0.25, 0.86));
    const maneTernary = this.hslToHex(hair.h, maneS, this.clamp(maneL + 0.2, 0.34, 0.9));

    const { irisPrimary, irisSecondary } = this.irisColors(f);

    const vivid = (c: Rgb) => {
      const h = this.rgbToHsl(c);
      return this.hslToHex(
        h.h,
        this.chroma(c) < 0.08 ? h.s : this.clamp(h.s * 1.2 + 0.1, 0.35, 0.9),
        this.clamp(h.l, 0.25, 0.75)
      );
    };
    const accentSource = f.hat ?? f.hairOrnament ?? f.clothes;
    const accent = accentSource ? vivid(accentSource) : maneSecondary;
    const accessories: PonyAccessoriesConfig = {
      headwear: f.hat ? 'cowboy_hat' : f.hairOrnament ? 'hair_bow' : 'none',
      eyewear: f.glasses === 'dark' ? 'star_shades' : f.glasses === 'clear' ? 'round_glasses' : 'none',
      // Cloth right under the chin: a plain dark or white collar reads as shirt and tie, color as a scarf.
      neckwear:
        f.clothesAtNeck && f.clothes
          ? this.chroma(f.clothes) < 0.14
            ? 'bowtie_collar'
            : 'cozy_scarf'
          : 'none',
      legwear: 'none',
      accentColor: accent,
    };

    // A hat sits where the horn would be. Otherwise: lively faces get wings, quiet ones a horn.
    let species: PonySpecies = 'earth_pony';
    if (!f.hat && f.source === 'landmarks') {
      if (mouthExpression === 'laugh' || mouthExpression === 'grin') species = 'pegasus';
      else if (f.glasses !== 'none' || mouthExpression === 'neutral') species = 'unicorn';
    } else if (f.source === 'anime') {
      // No expression to go by on a drawing, so the hair decides.
      if (f.hairTie !== 'none') species = 'pegasus';
      else if (f.hairLength === 'long') species = 'unicorn';
    }

    let glyph: MarkGlyph = 'moon';
    if (f.glasses !== 'none') glyph = 'star';
    else if (e.smile > 0.5) glyph = 'heart';
    else if (this.hairCurl(f) > 0.6) glyph = 'leaf';
    else if (f.hairLength === 'long') glyph = 'flower';
    else if (f.hairLength === 'short') glyph = 'bolt';

    // Middle of the haunch, from the same body measurements the mesh builder uses.
    const hs = proportions.heightScale;
    const torsoRadius = 0.215 * proportions.torsoThickness * hs;
    const torsoY = 0.62 * proportions.legLength * hs + 0.14 * proportions.torsoThickness * hs;
    const torsoLen = 0.56 * proportions.torsoLength * hs;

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
      hornGlowActive: species === 'unicorn',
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
        freckles: false,
        pupilScale: 0.85,
        irisScale: this.clamp(0.95 + (f.eyeWidth - 0.47) * 0.9, 0.88, 1.2),
        gazeX: 0,
        gazeY: 0,
        eyelidUpper: this.clamp((0.36 - f.eyeOpenness) * 1.2, 0, 0.4),
        eyelidLower: 0,
        eyelashes: !f.beard,
        highlightStyle: 'classic_dual',
        tilt: eyeTilt,
      },
      eyeExpression,
      mouthExpression,
      blush: e.smile > 0.5,
      maneStrands,
      tailStrands: buildTailPresetStrands(tailPreset),
      cutieMark: {
        enabled: true,
        imageDataUrl: this.drawCutieMark(glyph, irisPrimary, accent, maneTernary),
        presetName: 'custom_ponified_cm',
        position: {
          x: Number((torsoRadius * 0.96).toFixed(3)),
          y: Number((torsoY + 0.01 * hs).toFixed(3)),
          z: Number((-torsoLen * 0.36 - 0.035 * hs).toFixed(3)),
        },
        scale: Number((0.25 * this.clamp(hs, 0.8, 1.1)).toFixed(3)),
        rotation: 0,
        mirrorBothSides: true,
      },
      accessories,
      etherealHairFlow: false,
      customGlbMode: 'none',
    };
  }

  /**
   * Pony iris colors. Each named eye color has its own hue, saturation and depth, so that dark
   * brown, brown, amber and hazel come out visibly different instead of one average brown; within
   * a color the measured lightness still nudges the result.
   */
  private irisColors(f: PhotoFeatures): { irisPrimary: string; irisSecondary: string } {
    const { h, s, l } = this.rgbToHsl(f.iris);
    const warm = h > 0.5 ? h - 1 : h;
    const dull = this.chroma(f.iris) < 0.07;
    let H = h;
    let S = this.clamp(s * 1.2 + 0.1, 0.5, 0.95);
    let L = this.clamp(l * 0.85, 0.28, 0.46);
    switch (f.eyeColor) {
      case 'black':
        [H, S, L] = [0.065, 0.2, 0.17];
        break;
      case 'dark_brown':
        [H, S, L] = [dull ? 0.065 : this.clamp(warm, 0.04, 0.09), 0.5, 0.25];
        break;
      case 'brown':
        [H, S, L] = [this.clamp(warm, 0.045, 0.09), 0.62, 0.33];
        break;
      case 'amber':
        [H, S, L] = [this.clamp(warm, 0.07, 0.11), 0.78, 0.42];
        break;
      case 'hazel':
        [H, S, L] = [this.clamp(h, 0.11, 0.17), 0.52, 0.36];
        break;
      case 'green':
        [H, S, L] = [this.clamp(h, 0.22, 0.45), this.clamp(s * 1.6 + 0.2, 0.45, 0.8), 0.36];
        break;
      case 'blue':
        [H, S, L] = [this.clamp(h, 0.5, 0.68), this.clamp(s * 1.6 + 0.2, 0.5, 0.85), 0.42];
        break;
      case 'gray':
        [H, S, L] = [0.58, 0.14, 0.46];
        break;
      default:
        break;
    }
    if (f.eyeShade) {
      // Measured against the eye white, so two dark eyes of different depth come out different.
      const { rho, warmth } = f.eyeShade;
      const t = this.clamp((warmth - 1.26) / 0.6, 0, 1);
      switch (f.eyeColor) {
        case 'black':
          [H, S, L] = [0.06, 0.22, this.clamp(0.08 + 0.4 * rho, 0.13, 0.19)];
          break;
        case 'dark_brown':
        case 'brown':
        case 'amber':
          // Redder browns sit nearer chestnut, weaker ones nearer honey.
          H = 0.09 - 0.045 * t;
          S = this.clamp(0.25 + rho, 0.45, 0.8);
          L = this.clamp(0.02 + 0.82 * rho, 0.2, 0.45);
          break;
        case 'hazel':
          [H, S, L] = [0.12, 0.5, this.clamp(0.14 + 0.45 * rho, 0.3, 0.42)];
          break;
        case 'green':
          [H, S, L] = [warmth > 1.08 ? 0.24 : 0.36, 0.5, this.clamp(0.16 + 0.4 * rho, 0.32, 0.42)];
          break;
        case 'blue':
          [H, S, L] = [0.57, this.clamp(0.5 + (0.975 - warmth) * 3, 0.5, 0.8), this.clamp(0.2 + 0.4 * rho, 0.36, 0.48)];
          break;
        default:
          break;
      }
    } else if (f.source === 'landmarks') {
      L += this.clamp((l - 0.25) * 0.25, -0.03, 0.04);
    }
    H = (H + 1) % 1;
    return {
      irisPrimary: this.hslToHex(H, S, L),
      irisSecondary: this.hslToHex(H, this.clamp(S + 0.05, 0.2, 0.95), Math.min(0.82, L + 0.3)),
    };
  }

  /**
   * Bend the template toward the photo: back strands follow where the hair ends (each side
   * separately), thickness follows how far it sticks out, the fringe is mirrored to the side it
   * falls to and pulled back when the forehead is bare.
   */
  private fitManeToPhoto(
    strands: HairStrandConfig[],
    preset: ManePresetId,
    f: PhotoFeatures
  ): HairStrandConfig[] {
    const isFringe = (s: HairStrandConfig) => s.points[s.points.length - 1].z > 0.15;
    const round = (v: number) => Number(v.toFixed(4));
    const stretch = (s: HairStrandConfig, k: number) => {
      const root = s.points[0];
      s.points = s.points.map((p, i) =>
        i === 0
          ? p
          : {
              x: round(root.x + (p.x - root.x) * k),
              y: round(root.y + (p.y - root.y) * k),
              z: round(root.z + (p.z - root.z) * k),
            }
      );
    };

    const lengthScale = this.clamp(
      1 + 0.7 * (this.hairLengthIndex(f) - MANE_TRAITS[preset].length),
      0.72,
      1.4
    );
    // Image right is the subject's left, which is the pony's +x.
    const [reachMinusX, reachPlusX] = f.hairReachSides;
    const sideScale = (x: number) => {
      if (Math.abs(x) < 0.04 || f.hairTie !== 'none') return 1;
      const own = x > 0 ? reachPlusX : reachMinusX;
      return this.clamp(1 + 0.22 * (own - f.hairReach), 0.7, 1);
    };
    const thickness = f.hairSparse ? 0.7 : f.hairVolumeScale;

    for (const s of strands) {
      s.baseRadius = Number(this.clamp(s.baseRadius * thickness, 0.04, 0.28).toFixed(3));
      if (isFringe(s)) {
        // The spiky crop's front locks stand up rather than hang, so they are left alone.
        if (f.source === 'landmarks' && f.foreheadCover < 0.15 && preset !== 'rainbow_spiky') {
          stretch(s, 0.62);
        }
        continue;
      }
      stretch(s, (f.hairSparse ? 0.6 : lengthScale) * sideScale(s.points[s.points.length - 1].x));
    }

    // Lopsided templates are flipped so their heavy side is the photo's: the side the fringe
    // falls to if there is one, otherwise the side where the hair hangs longer.
    const tipX = (list: HairStrandConfig[]) =>
      list.reduce((acc, s) => acc + s.points[s.points.length - 1].x, 0) / Math.max(1, list.length);
    const fringe = strands.filter(isFringe);
    const back = strands.filter((s) => !isFringe(s));
    let flip = false;
    if (Math.abs(f.bangsSide) > 0.35 && fringe.length && Math.abs(tipX(fringe)) > 0.02) {
      flip = Math.sign(tipX(fringe)) !== Math.sign(f.bangsSide);
    } else if (
      Math.abs(reachPlusX - reachMinusX) > 0.8 &&
      Math.max(reachPlusX, reachMinusX) > -0.3 &&
      Math.abs(tipX(back)) > 0.03
    ) {
      flip = Math.sign(tipX(back)) !== Math.sign(reachPlusX - reachMinusX);
    }
    if (flip) {
      for (const s of strands) {
        s.points = s.points.map((p) => ({ ...p, x: -p.x }));
        s.twist = -s.twist;
      }
    }
    return strands;
  }

  /** File names straight off a camera or a chat app make poor names. */
  private ponyName(fileName: string): string {
    const base = fileName.replace(/\.[^/.]+$/, '').trim();
    const junk =
      base.length === 0 ||
      base.length > 14 ||
      /\d{4,}/.test(base) ||
      /^(img|dsc|pxl|mmexport|wx_camera|screenshot|image|photo|pic|截图|截屏|屏幕截图|微信图片|图片|照片|未命名|新建)/i.test(base);
    return junk ? '我的小马' : base;
  }

  private hairColorName(c: Rgb): string {
    const { h, s, l } = this.rgbToHsl(c);
    if (this.chroma(c) < 0.1 || s < 0.12) return l < 0.3 ? '黑' : l > 0.72 ? '白' : '灰';
    if (l < 0.16) return '黑';
    if (h < 0.035 || h > 0.9) {
      if (l < 0.3) return '深棕';
      if (l > 0.68) return '粉';
      // A dull red is brown; drawn brown hair is often this hue.
      if (s < 0.45 && h < 0.5) return l < 0.45 ? '棕' : '浅棕';
      return h > 0.9 && h <= 0.95 ? '粉' : '红';
    }
    if (h < 0.14) return l < 0.4 ? '棕' : h > 0.09 || (h > 0.06 && l > 0.72) ? '金' : '浅棕';
    if (h < 0.2) return '金';
    if (h < 0.45) return '绿';
    if (h < 0.7) return '蓝';
    if (h < 0.83) return '紫';
    return '粉';
  }

  private describe(f: PhotoFeatures, modelFailed: boolean): string {
    if (f.source === 'colors_only') {
      const base = modelFailed ? '人脸模型没加载出来' : '没找到正脸';
      return `${base}，这匹是按图里的颜色配的。`;
    }
    const length = { short: '短', medium: '中长', long: '长' }[f.hairLength];
    const curly = this.hairCurl(f) > 0.6 ? '卷' : '';
    const tie = { none: '', twin_tails: '双马尾', buns: '丸子头', tied_back: '扎了辫子' }[f.hairTie];
    const fringe = { full: '齐刘海', side: '斜刘海', part: '中分', none: '露额头' }[f.fringe];
    const e = f.expression;
    const mood =
      e.mouthOpen > 0.3 && e.smile > 0.35 ? '笑得很开' : e.smile > 0.2 ? '在笑' : '';
    const parts = [
      f.hairSparse ? '头发很短' : `${this.hairColorName(f.hair)}色${length}${curly}发`,
      f.hairSparse ? '' : tie || fringe,
      // Behind dark lenses there is no eye color to report, and a guess is not reported either.
      f.glasses === 'dark' || !f.eyeColorSure ? '' : EYE_COLOR_NAMES[f.eyeColor],
      f.glasses === 'dark' ? '戴墨镜' : f.glasses === 'clear' ? '戴眼镜' : '',
      f.hat ? '戴帽子' : '',
      f.beard ? '有胡子' : '',
      mood,
    ].filter(Boolean);
    const notes = [
      f.segmented ? '' : '头发没分出来，发型是估的。',
      f.glasses !== 'dark' && !f.eyeColorSure ? '眼睛颜色没看清，是估的。' : '',
      f.views > 1 ? (f.debug.viewsUsed ? `${f.views} 张一起看的。` : '另外几张没用上。') : '',
    ].join('');
    return `${parts.join('，')}。${notes}`;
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

  /** One large glyph and two small ones, each with a white rim. */
  private drawCutieMark(glyph: MarkGlyph, mainHex: string, accentHex: string, lightHex: string): string {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;

    const shape = (c: CanvasRenderingContext2D, cx: number, cy: number, r: number) => {
      c.save();
      c.translate(cx, cy);
      c.beginPath();
      switch (glyph) {
        case 'star':
          for (let i = 0; i < 10; i++) {
            const rr = i % 2 === 0 ? r : r * 0.45;
            const a = -Math.PI / 2 + (i * Math.PI) / 5;
            if (i === 0) c.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
            else c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          c.closePath();
          c.fill();
          break;
        case 'heart':
          c.moveTo(0, r * 0.92);
          c.bezierCurveTo(-r * 1.3, r * 0.1, -r * 0.78, -r, 0, -r * 0.34);
          c.bezierCurveTo(r * 0.78, -r, r * 1.3, r * 0.1, 0, r * 0.92);
          c.fill();
          break;
        case 'flower':
          for (let i = 0; i < 5; i++) {
            const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
            c.beginPath();
            c.ellipse(Math.cos(a) * r * 0.52, Math.sin(a) * r * 0.52, r * 0.46, r * 0.33, a, 0, Math.PI * 2);
            c.fill();
          }
          c.beginPath();
          c.arc(0, 0, r * 0.3, 0, Math.PI * 2);
          c.fill();
          break;
        case 'moon':
          c.arc(0, 0, r, 0, Math.PI * 2);
          c.fill();
          c.globalCompositeOperation = 'destination-out';
          c.beginPath();
          c.arc(r * 0.42, -r * 0.2, r * 0.82, 0, Math.PI * 2);
          c.fill();
          break;
        case 'bolt': {
          const pts = [
            [0.15, -1],
            [-0.55, 0.12],
            [-0.08, 0.12],
            [-0.3, 1],
            [0.6, -0.18],
            [0.1, -0.18],
            [0.42, -1],
          ];
          pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x * r, y * r) : c.lineTo(x * r, y * r)));
          c.closePath();
          c.fill();
          break;
        }
        case 'leaf':
          c.rotate(0.6);
          c.moveTo(0, -r);
          c.quadraticCurveTo(r * 1.05, -r * 0.1, 0, r);
          c.quadraticCurveTo(-r * 1.05, -r * 0.1, 0, -r);
          c.fill();
          break;
      }
      c.restore();
    };

    const layer = (fill: string, cx: number, cy: number, r: number): HTMLCanvasElement => {
      const l = document.createElement('canvas');
      l.width = size;
      l.height = size;
      const c = l.getContext('2d')!;
      c.fillStyle = fill;
      shape(c, cx, cy, r);
      return l;
    };

    const stamp = (fill: string, cx: number, cy: number, r: number, rim: number) => {
      const white = layer('#ffffff', cx, cy, r);
      for (let i = 0; i < 12; i++) {
        const a = (i * Math.PI) / 6;
        ctx.drawImage(white, Math.cos(a) * rim, Math.sin(a) * rim);
      }
      ctx.drawImage(layer(fill, cx, cy, r), 0, 0);
      if (glyph === 'flower') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(cx, cy, r * 0.2, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    stamp(mainHex, 128, 140, 80, 6);
    stamp(accentHex, 58, 62, 32, 4);
    stamp(lightHex, 204, 68, 26, 4);
    return canvas.toDataURL('image/png');
  }

  /** Colorfulness, 0..1; unlike HSL saturation it stays low for near-black and near-white. */
  private chroma({ r, g, b }: Rgb): number {
    return (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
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
