import type { ImageSegmenter } from '@mediapipe/tasks-vision';
import { resolveModelUrl, resolveWasmRoot } from './FaceLandmarkService';

const REMOTE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite';

/** Category ids of the MediaPipe multi-class selfie model. */
export const SEG = {
  background: 0,
  hair: 1,
  bodySkin: 2,
  faceSkin: 3,
  clothes: 4,
  accessory: 5,
} as const;

export class CategoryMask {
  private readonly sx: number;
  private readonly sy: number;

  constructor(
    private readonly data: Uint8Array,
    readonly width: number,
    readonly height: number,
    readonly imageWidth: number,
    readonly imageHeight: number
  ) {
    this.sx = width / imageWidth;
    this.sy = height / imageHeight;
  }

  /** Category at an image-pixel position, or -1 outside the image. */
  at(x: number, y: number): number {
    const mx = Math.floor(x * this.sx);
    const my = Math.floor(y * this.sy);
    if (mx < 0 || my < 0 || mx >= this.width || my >= this.height) return -1;
    return this.data[my * this.width + mx];
  }

  /** Bounding box, in image pixels, of all cells in the given categories; null if there are too few. */
  bounds(categories: number[], minCells = 30): { x: number; y: number; w: number; h: number } | null {
    let x0 = this.width;
    let y0 = this.height;
    let x1 = -1;
    let y1 = -1;
    let n = 0;
    for (let my = 0; my < this.height; my++) {
      for (let mx = 0; mx < this.width; mx++) {
        if (!categories.includes(this.data[my * this.width + mx])) continue;
        n++;
        if (mx < x0) x0 = mx;
        if (mx > x1) x1 = mx;
        if (my < y0) y0 = my;
        if (my > y1) y1 = my;
      }
    }
    if (n < minCells) return null;
    return {
      x: x0 / this.sx,
      y: y0 / this.sy,
      w: (x1 + 1 - x0) / this.sx,
      h: (y1 + 1 - y0) / this.sy,
    };
  }

  count(category: number): number {
    let n = 0;
    for (let i = 0; i < this.data.length; i++) if (this.data[i] === category) n++;
    return n;
  }
}

/**
 * Lazily loads the MediaPipe multi-class selfie segmenter (Apache-2.0):
 * per-pixel hair / face skin / body skin / clothes / accessories.
 */
export class PortraitSegmentationService {
  private segmenterPromise: Promise<ImageSegmenter> | null = null;

  public async segment(canvas: HTMLCanvasElement): Promise<CategoryMask | null> {
    const segmenter = await this.getSegmenter();
    const result = segmenter.segment(canvas);
    try {
      const mask = result.categoryMask;
      if (!mask) return null;
      const data = mask.getAsUint8Array().slice();
      return new CategoryMask(data, mask.width, mask.height, canvas.width, canvas.height);
    } finally {
      result.close();
    }
  }

  private getSegmenter(): Promise<ImageSegmenter> {
    if (!this.segmenterPromise) {
      this.segmenterPromise = this.createSegmenter().catch((err) => {
        this.segmenterPromise = null;
        throw err;
      });
    }
    return this.segmenterPromise;
  }

  private async createSegmenter(): Promise<ImageSegmenter> {
    const { ImageSegmenter, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const [wasmRoot, modelUrl] = await Promise.all([
      resolveWasmRoot(),
      resolveModelUrl('selfie_multiclass_256x256.tflite', REMOTE_MODEL_URL),
    ]);
    const fileset = await FilesetResolver.forVisionTasks(wasmRoot);
    return ImageSegmenter.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' },
      runningMode: 'IMAGE',
      outputCategoryMask: true,
      outputConfidenceMasks: false,
    });
  }
}
