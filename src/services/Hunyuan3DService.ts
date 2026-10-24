import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { PonyCharacterConfig } from '../types/pony';

export interface HunyuanGenerateOptions {
  endpointUrl: string; // e.g., http://localhost:8080/generate
  prompt?: string;
  imageBase64?: string;
  octreeResolution?: number;
  numInferenceSteps?: number;
  guidanceScale?: number;
  texture?: boolean;
}

/**
 * Tencent Hunyuan3D-2 (混元3D) Integration & GLB Asset Loader.
 * Connects to a local or cloud Hunyuan3D-2 `api_server.py` (`POST /generate`)
 * or loads any user-provided `.glb`/`.gltf` generated from Hunyuan3D web/Spaces,
 * normalizing bounding boxes and mounting onto the Pony rig.
 */
export class Hunyuan3DService {
  private gltfLoader = new GLTFLoader();

  /**
   * Builds a rich English + Chinese 3D generation prompt from the current MLP Pony configuration,
   * ready for Hunyuan3D-2 Text-to-3D or Image-to-3D synthesis.
   */
  public buildHunyuanPrompt(config: PonyCharacterConfig): string {
    return (
      `Stylized 3D character model of a My Little Pony: Friendship is Magic (${config.species.replace('_', ' ')}), ` +
      `body type ${config.bodyType.replace('_', ' ')}, coat color ${config.coatColor}, ` +
      `mane and tail in ${config.manePrimaryColor} with ${config.maneSecondaryColor} streaks, ` +
      `large expressive ${config.eye.irisPrimaryColor} anime pony eyes, clean topology, cel-shaded game-ready 3D asset, T-pose standing.`
    );
  }

  /**
   * Calls Tencent Hunyuan3D-2 official `api_server.py` endpoint (`POST /generate`)
   * which accepts `{ image: base64, text: prompt, texture: true }` and returns a binary `.glb` blob.
   */
  public async generateGlbFromHunyuanApi(
    options: HunyuanGenerateOptions
  ): Promise<Blob> {
    const payload: Record<string, unknown> = {
      octree_resolution: options.octreeResolution ?? 256,
      num_inference_steps: options.numInferenceSteps ?? 30,
      guidance_scale: options.guidanceScale ?? 5.5,
      texture: options.texture ?? true,
    };

    if (options.imageBase64) {
      // Strip data:image/png;base64, prefix if present, as Hunyuan3D-2 api_server expects raw base64
      payload.image = options.imageBase64.replace(/^data:image\/\w+;base64,/, '');
    }
    if (options.prompt) {
      payload.text = options.prompt;
    }

    const response = await fetch(options.endpointUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => response.statusText);
      throw new Error(`Hunyuan3D API 请求失败 (${response.status}): ${errText}`);
    }

    return await response.blob();
  }

  /**
   * Loads a `.glb` or `.gltf` file/blob, auto-normalizes its bounding box to match the pony stage scale,
   * enables shadows, and mounts it into `targetContainer`.
   */
  public async loadAndMountGlb(
    source: Blob | File | string,
    targetContainer: THREE.Group,
    targetHeightMeters = 1.45
  ): Promise<THREE.Group> {
    const url =
      typeof source === 'string' ? source : URL.createObjectURL(source);

    try {
      const gltf = await this.gltfLoader.loadAsync(url);
      const modelRoot = gltf.scene;
      modelRoot.name = 'Hunyuan3DImportedModel';

      // Clear previous custom GLB
      while (targetContainer.children.length > 0) {
        const child = targetContainer.children[0];
        targetContainer.remove(child);
      }

      // Compute bounding box and normalize scale + ground alignment
      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);

      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      const scale = targetHeightMeters / maxDim;
      modelRoot.scale.setScalar(scale);

      // Recompute after scale so bottom sits at y=0 and X/Z are centered
      const scaledBox = new THREE.Box3().setFromObject(modelRoot);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);

      modelRoot.position.set(
        -scaledCenter.x,
        -scaledBox.min.y,
        -scaledCenter.z
      );

      modelRoot.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.castShadow = true;
          m.receiveShadow = true;
        }
      });

      targetContainer.add(modelRoot);
      return modelRoot;
    } finally {
      if (typeof source !== 'string') {
        URL.revokeObjectURL(url);
      }
    }
  }
}
