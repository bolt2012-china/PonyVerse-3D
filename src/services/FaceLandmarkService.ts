import type { FaceLandmarker } from '@mediapipe/tasks-vision';

// Keep in sync with the installed @mediapipe/tasks-vision version.
const TASKS_VISION_VERSION = '0.10.35';
export const WASM_ROOT = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${TASKS_VISION_VERSION}/wasm`;
const MODEL_URL =
  'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

export interface PixelPoint {
  x: number;
  y: number;
}

/**
 * Lazily loads MediaPipe Face Landmarker (Apache-2.0) and returns the 478 face-mesh points
 * (468 mesh + 10 iris) in pixel coordinates of the given canvas.
 */
export class FaceLandmarkService {
  private landmarkerPromise: Promise<FaceLandmarker> | null = null;

  public async detect(canvas: HTMLCanvasElement): Promise<PixelPoint[] | null> {
    const landmarker = await this.getLandmarker();
    const result = landmarker.detect(canvas);
    const face = result.faceLandmarks?.[0];
    if (!face || face.length < 478) return null;
    return face.map((p) => ({ x: p.x * canvas.width, y: p.y * canvas.height }));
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
    const fileset = await FilesetResolver.forVisionTasks(WASM_ROOT);
    const create = (delegate: 'GPU' | 'CPU') =>
      FaceLandmarker.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: MODEL_URL, delegate },
        runningMode: 'IMAGE',
        numFaces: 1,
        minFaceDetectionConfidence: 0.3,
        minFacePresenceConfidence: 0.3,
      });
    try {
      return await create('GPU');
    } catch {
      return await create('CPU');
    }
  }
}
