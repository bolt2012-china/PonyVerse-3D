import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { PonyCharacterConfig } from '../types/pony';

export function exportPonyConfigJson(config: PonyCharacterConfig): void {
  const jsonStr = JSON.stringify(config, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json' });
  triggerDownload(blob, `${sanitizeFilename(config.name || 'my_pony')}_config.json`);
}

export function exportPngDataUrl(dataUrl: string, name: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = `${sanitizeFilename(name || 'my_pony')}_render.png`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export async function exportPonyToGlb(
  ponyRoot: THREE.Object3D,
  name: string
): Promise<void> {
  const exporter = new GLTFExporter();
  return new Promise((resolve, reject) => {
    exporter.parse(
      ponyRoot,
      (result) => {
        if (result instanceof ArrayBuffer) {
          const blob = new Blob([result], { type: 'model/gltf-binary' });
          triggerDownload(blob, `${sanitizeFilename(name || 'my_pony')}.glb`);
          resolve();
        } else {
          const jsonStr = JSON.stringify(result, null, 2);
          const blob = new Blob([jsonStr], { type: 'application/json' });
          triggerDownload(blob, `${sanitizeFilename(name || 'my_pony')}.gltf`);
          resolve();
        }
      },
      (err) => reject(err),
      { binary: true, onlyVisible: true }
    );
  });
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function sanitizeFilename(raw: string): string {
  return raw.trim().replace(/[^a-zA-Z0-9_\-\u4e00-\u9fa5]/g, '_');
}
