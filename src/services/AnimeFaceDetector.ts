/**
 * Drawn-face detector. MediaPipe's face model is trained on real people and rarely fires on
 * anime art, so this runs nagadomi's `lbpcascade_animeface` (MIT, the file keeps its licence
 * header) with a small evaluator that follows OpenCV's LBP cascade: 24x24 window, 3x3-cell
 * local binary patterns over an integral image, boosted stumps in stages.
 */

export interface AnimeFaceBox {
  x: number;
  y: number;
  w: number;
  h: number;
  /** How many overlapping raw detections were merged into this one. */
  hits: number;
}

interface Stump {
  feature: number;
  subset: Int32Array;
  onBit: number;
  offBit: number;
}

interface Stage {
  threshold: number;
  stumps: Stump[];
}

interface Cascade {
  size: number;
  stages: Stage[];
  /** x, y, cell width, cell height per feature. */
  rects: Int32Array;
}

const CASCADE_PATH = 'cascade/lbpcascade_animeface.xml';
const SCALE_STEP = 1.1;
const MIN_HITS = 3;

export class AnimeFaceDetector {
  private cascadePromise: Promise<Cascade> | null = null;

  /**
   * Faces in the canvas, best first. `minFace` is the smallest face side to look for, in canvas
   * pixels; smaller faces cost most of the time and are re-found on a closer crop anyway.
   */
  public async detect(canvas: HTMLCanvasElement, minFace = 40): Promise<AnimeFaceBox[]> {
    const cascade = await this.getCascade();
    const { width, height } = canvas;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx || width < cascade.size || height < cascade.size) return [];

    const gray = this.equalizedGray(ctx.getImageData(0, 0, width, height).data, width, height);
    const raw: AnimeFaceBox[] = [];
    for (
      let scale = Math.max(1, minFace / cascade.size);
      Math.min(width, height) / scale >= cascade.size;
      scale *= SCALE_STEP
    ) {
      const w = Math.floor(width / scale);
      const h = Math.floor(height / scale);
      const integral = this.integralOfResized(gray, width, height, w, h);
      const step = scale > 2 ? 1 : 2;
      for (let y = 0; y + cascade.size <= h; y += step) {
        for (let x = 0; x + cascade.size <= w; x += step) {
          if (this.passes(cascade, integral, w + 1, x, y)) {
            raw.push({ x: x * scale, y: y * scale, w: cascade.size * scale, h: cascade.size * scale, hits: 1 });
          }
        }
      }
    }
    return this.group(raw)
      .filter((f) => f.hits >= MIN_HITS)
      .sort((a, b) => b.hits * b.w - a.hits * a.w);
  }

  private passes(c: Cascade, sum: Int32Array, stride: number, wx: number, wy: number): boolean {
    const rects = c.rects;
    for (const stage of c.stages) {
      let score = 0;
      for (const s of stage.stumps) {
        const r = s.feature * 4;
        const cw = rects[r + 2];
        const ch = rects[r + 3];
        const x0 = wx + rects[r];
        const y0 = wy + rects[r + 1];
        // Sum of the cell at grid column cx, row cy.
        const cell = (cx: number, cy: number): number => {
          const a = (y0 + cy * ch) * stride + x0 + cx * cw;
          const b = a + ch * stride;
          return sum[a] - sum[a + cw] - sum[b] + sum[b + cw];
        };
        const center = cell(1, 1);
        const code =
          (cell(0, 0) >= center ? 128 : 0) |
          (cell(1, 0) >= center ? 64 : 0) |
          (cell(2, 0) >= center ? 32 : 0) |
          (cell(2, 1) >= center ? 16 : 0) |
          (cell(2, 2) >= center ? 8 : 0) |
          (cell(1, 2) >= center ? 4 : 0) |
          (cell(0, 2) >= center ? 2 : 0) |
          (cell(0, 1) >= center ? 1 : 0);
        score += s.subset[code >> 5] & (1 << (code & 31)) ? s.onBit : s.offBit;
      }
      if (score < stage.threshold) return false;
    }
    return true;
  }

  /** Luminance with its histogram stretched flat, as the cascade's author recommends. */
  private equalizedGray(rgba: Uint8ClampedArray, width: number, height: number): Uint8Array {
    const n = width * height;
    const gray = new Uint8Array(n);
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) {
      const o = i * 4;
      const v = (rgba[o] * 77 + rgba[o + 1] * 150 + rgba[o + 2] * 29) >> 8;
      gray[i] = v;
      hist[v]++;
    }
    const lut = new Uint8Array(256);
    let first = 0;
    while (first < 255 && hist[first] === 0) first++;
    const denom = n - hist[first];
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      lut[v] = denom > 0 ? Math.round(((acc - hist[first]) / denom) * 255) : v;
    }
    for (let i = 0; i < n; i++) gray[i] = lut[gray[i]];
    return gray;
  }

  /** Area-averaged resize straight into a (w+1) x (h+1) integral image. */
  private integralOfResized(
    gray: Uint8Array,
    srcW: number,
    srcH: number,
    w: number,
    h: number
  ): Int32Array {
    const out = new Int32Array((w + 1) * (h + 1));
    const fx = srcW / w;
    const fy = srcH / h;
    for (let y = 0; y < h; y++) {
      const sy0 = Math.floor(y * fy);
      const sy1 = Math.max(sy0 + 1, Math.min(srcH, Math.floor((y + 1) * fy)));
      let rowSum = 0;
      for (let x = 0; x < w; x++) {
        const sx0 = Math.floor(x * fx);
        const sx1 = Math.max(sx0 + 1, Math.min(srcW, Math.floor((x + 1) * fx)));
        let acc = 0;
        for (let sy = sy0; sy < sy1; sy++) {
          const row = sy * srcW;
          for (let sx = sx0; sx < sx1; sx++) acc += gray[row + sx];
        }
        rowSum += Math.round(acc / ((sy1 - sy0) * (sx1 - sx0)));
        out[(y + 1) * (w + 1) + x + 1] = out[y * (w + 1) + x + 1] + rowSum;
      }
    }
    return out;
  }

  /** Merges overlapping detections of about the same size, like OpenCV's groupRectangles. */
  private group(boxes: AnimeFaceBox[]): AnimeFaceBox[] {
    const parent = boxes.map((_, i) => i);
    const find = (i: number): number => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        const delta = 0.2 * Math.min(a.w, b.w);
        if (
          Math.abs(a.x - b.x) <= delta &&
          Math.abs(a.y - b.y) <= delta &&
          Math.abs(a.x + a.w - b.x - b.w) <= delta &&
          Math.abs(a.y + a.h - b.y - b.h) <= delta
        ) {
          parent[find(i)] = find(j);
        }
      }
    }
    const merged = new Map<number, AnimeFaceBox>();
    boxes.forEach((b, i) => {
      const root = find(i);
      const m = merged.get(root);
      if (!m) merged.set(root, { ...b });
      else {
        m.x += b.x;
        m.y += b.y;
        m.w += b.w;
        m.h += b.h;
        m.hits++;
      }
    });
    return [...merged.values()].map((m) => ({
      x: m.x / m.hits,
      y: m.y / m.hits,
      w: m.w / m.hits,
      h: m.h / m.hits,
      hits: m.hits,
    }));
  }

  private getCascade(): Promise<Cascade> {
    if (!this.cascadePromise) {
      this.cascadePromise = this.loadCascade().catch((err) => {
        this.cascadePromise = null;
        throw err;
      });
    }
    return this.cascadePromise;
  }

  private async loadCascade(): Promise<Cascade> {
    const res = await fetch(new URL(CASCADE_PATH, document.baseURI));
    if (!res.ok) throw new Error(`anime face cascade: HTTP ${res.status}`);
    const doc = new DOMParser().parseFromString(await res.text(), 'application/xml');
    const cascade = doc.querySelector('opencv_storage > cascade');
    if (!cascade) throw new Error('anime face cascade: unexpected file');
    const numbers = (el: Element | null): number[] =>
      (el?.textContent ?? '').trim().split(/\s+/).map(Number);
    const children = (el: Element | null, tag: string): Element[] =>
      el ? [...el.children].filter((c) => c.tagName === tag) : [];
    const child = (el: Element | null, tag: string): Element | null => children(el, tag)[0] ?? null;

    const stages: Stage[] = children(child(cascade, 'stages'), '_').map((stage) => ({
      threshold: numbers(child(stage, 'stageThreshold'))[0],
      stumps: children(child(stage, 'weakClassifiers'), '_').map((weak) => {
        // left child, right child, feature index, then 256 bits saying which patterns go left.
        const node = numbers(child(weak, 'internalNodes'));
        const leaves = numbers(child(weak, 'leafValues'));
        return {
          feature: node[2],
          subset: Int32Array.from(node.slice(3, 11)),
          onBit: leaves[0],
          offBit: leaves[1],
        };
      }),
    }));
    const rects = Int32Array.from(
      children(child(cascade, 'features'), '_').flatMap((f) => numbers(child(f, 'rect')).slice(0, 4))
    );
    const size = numbers(child(cascade, 'width'))[0];
    if (!stages.length || !rects.length || !size) throw new Error('anime face cascade: empty');
    return { size, stages, rects };
  }
}
