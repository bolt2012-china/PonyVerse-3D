import type { FaceLandmarker } from '@mediapipe/tasks-vision';

// Keep in sync with the installed @mediapipe/tasks-vision version.
const TASKS_VISION_VERSION = '0.10.35';
const REMOTE_WASM_ROOT = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const REMOTE_MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/**
 * Copies shipped with the site (see scripts/fetch-vision-assets.mjs) are used when present;
 * the remote hosts are only a fallback, because Google's bucket is unreachable for many users.
 */
async function preferLocal(localPath: string, remoteUrl: string): Promise<string> {
  const local = new URL(localPath, document.baseURI).href;
  try {
    const res = await fetch(local, { method: 'HEAD' });
    const type = res.headers.get('content-type') ?? '';
    // Dev servers answer unknown paths with index.html, so also reject HTML.
    if (res.ok && !type.includes('text/html')) return local;
  } catch {
    // fall through to the remote copy
  }
  return remoteUrl;
}

let wasmRootPromise: Promise<string> | null = null;
export function resolveWasmRoot(): Promise<string> {
  wasmRootPromise ??= preferLocal(
    'mediapipe/wasm/vision_wasm_internal.wasm',
    `${REMOTE_WASM_ROOT}/vision_wasm_internal.wasm`
  ).then((url) => url.slice(0, url.lastIndexOf('/')));
  return wasmRootPromise;
}

export function resolveModelUrl(fileName: string, remoteUrl: string): Promise<string> {
  return preferLocal(`models/${fileName}`, remoteUrl);
}

export interface PixelPoint {
  x: number;
  y: number;
}

export interface FaceDetection {
  /** 478 face-mesh points (468 mesh + 10 iris) in pixel coordinates of the canvas. */
  points: PixelPoint[];
  /** ARKit-style expression scores, 0..1 (mouthSmileLeft, jawOpen, eyeBlinkLeft, ...). */
  blendshapes: Record<string, number>;
}

/** Lazily loads MediaPipe Face Landmarker (Apache-2.0). */
export class FaceLandmarkService {
  private landmarkerPromise: Promise<FaceLandmarker> | null = null;

  public async detect(canvas: HTMLCanvasElement): Promise<FaceDetection | null> {
    const landmarker = await this.getLandmarker();
    const result = landmarker.detect(canvas);
    const face = result.faceLandmarks?.[0];
    if (!face || face.length < 478) return null;
    const blendshapes: Record<string, number> = {};
    for (const c of result.faceBlendshapes?.[0]?.categories ?? []) {
      blendshapes[c.categoryName] = c.score;
    }
    return {
      points: face.map((p) => ({ x: p.x * canvas.width, y: p.y * canvas.height })),
      blendshapes,
    };
  }

  private getLandmarker(): Promise<FaceLandmarker> {
    if (!this.landmarkerPromise) {
      this.landmarkerPromise = this.createLandmarker().catch((err) => {
        this.landmarkerPromise = null;
        throw err;
      });
    }
    return this.landmarkerPromise;
  }

  private async createLandmarker(): Promise<FaceLandmarker> {
    const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
    const [wasmRoot, modelUrl] = await Promise.all([
      resolveWasmRoot(),
      resolveModelUrl('face_landmarker.task', REMOTE_MODEL_URL),
    ]);
    const fileset = await FilesetResolver.forVisionTasks(wasmRoot);
    const create = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: modelUrl, delegate },
        runningMode: 'IMAGE',
        numFaces: 1,
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
        outputFaceBlendshapes: true,
      });
    try {
      return await create('GPU');
    } catch {
      return await create('CPU');
    }
  }
}
