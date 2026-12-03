// Puts the MediaPipe runtime and the two models next to the site (public/), so the photo
// feature does not depend on storage.googleapis.com, which is unreachable from mainland China.
// Runs before `dev` and `build`. Never fails the build: without these files the page falls
// back to the remote URLs.
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const WASM_FILES = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_nosimd_internal.js',
  'vision_wasm_nosimd_internal.wasm',
];

// Official Google models (Apache-2.0). The hash pins the exact file whichever host serves it.
const MODELS = [
  {
    file: 'face_landmarker.task',
    sha256: '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff',
    sources: [
      'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
      'https://huggingface.co/litert-community/MediaPipe-FaceLandmarker/resolve/cfb66f449dc5cb9f8dada3d52174d4cdae1c9ef1/face_landmarker.task',
      'https://hf-mirror.com/litert-community/MediaPipe-FaceLandmarker/resolve/cfb66f449dc5cb9f8dada3d52174d4cdae1c9ef1/face_landmarker.task',
    ],
  },
  {
    file: 'selfie_multiclass_256x256.tflite',
    sha256: 'c6748b1253a99067ef71f7e26ca71096cd449baefa8f101900ea23016507e0e0',
    sources: [
      'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite',
      'https://huggingface.co/litert-community/MediaPipe-Selfie-Segmentation/resolve/d22c1f5ea6f5bf3643fb267c04b9a800ad393483/selfie_multiclass.tflite',
      'https://hf-mirror.com/litert-community/MediaPipe-Selfie-Segmentation/resolve/d22c1f5ea6f5bf3643fb267c04b9a800ad393483/selfie_multiclass.tflite',
    ],
  },
];

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

function copyWasm() {
  const from = join(root, 'node_modules', '@mediapipe', 'tasks-vision', 'wasm');
  const to = join(root, 'public', 'mediapipe', 'wasm');
  if (!existsSync(from)) {
    console.warn('[vision-assets] @mediapipe/tasks-vision is not installed, skipping wasm copy');
    return;
  }
  mkdirSync(to, { recursive: true });
  for (const name of WASM_FILES) copyFileSync(join(from, name), join(to, name));
}

async function fetchModel(model) {
  const dir = join(root, 'public', 'models');
  const target = join(dir, model.file);
  if (existsSync(target) && sha256(readFileSync(target)) === model.sha256) return;
  mkdirSync(dir, { recursive: true });
  for (const url of model.sources) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (sha256(buf) !== model.sha256) throw new Error('checksum mismatch');
      writeFileSync(target, buf);
      console.log(`[vision-assets] ${model.file} <- ${new URL(url).host}`);
      return;
    } catch (err) {
      console.warn(`[vision-assets] ${new URL(url).host}: ${err.message}`);
    }
  }
  console.warn(`[vision-assets] could not fetch ${model.file}; the page will load it remotely`);
}

try {
  copyWasm();
  for (const model of MODELS) await fetchModel(model);
} catch (err) {
  console.warn('[vision-assets]', err);
}
