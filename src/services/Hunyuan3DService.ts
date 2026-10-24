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
   * Loads a `.glb` or `.gltf`, scales it to the pony stage and grounds it at y = 0.
   * Does not attach it to the scene. `ponyConfig` is set when the file was exported
   * from this app and still carries the editable pony description.
   */
  public async loadGlb(
    source: Blob | File | string,
    targetHeightMeters = 1.45
  ): Promise<{ model: THREE.Group; ponyConfig: PonyCharacterConfig | null }> {
    const url = typeof source === 'string' ? source : URL.createObjectURL(source);

    try {
      const gltf = await this.gltfLoader.loadAsync(url);
      const modelRoot = gltf.scene;
      modelRoot.name = 'ImportedGlbModel';
      const ponyConfig = this.readEmbeddedPonyConfig(modelRoot);

      const box = new THREE.Box3().setFromObject(modelRoot);
      const size = new THREE.Vector3();
      box.getSize(size);
      const maxDim = Math.max(size.x, size.y, size.z, 0.001);
      modelRoot.scale.setScalar(targetHeightMeters / maxDim);

      const scaledBox = new THREE.Box3().setFromObject(modelRoot);
      const scaledCenter = new THREE.Vector3();
      scaledBox.getCenter(scaledCenter);
      modelRoot.position.set(-scaledCenter.x, -scaledBox.min.y, -scaledCenter.z);

      modelRoot.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
      });

      return { model: modelRoot, ponyConfig };
    } finally {
      if (typeof source !== 'string') URL.revokeObjectURL(url);
    }
  }

  private readEmbeddedPonyConfig(root: THREE.Object3D): PonyCharacterConfig | null {
    let found: PonyCharacterConfig | null = null;
    root.traverse((obj) => {
      if (found) return;
      const raw = obj.userData?.ponyConfig as unknown;
      const parsed = typeof raw === 'string' ? this.tryParse(raw) : raw;
      if (this.isPonyConfig(parsed)) found = parsed;
    });
    return found;
  }

  private tryParse(raw: string): unknown {
    try {
      return JSON.parse(raw) as unknown;
    } catch {
      return null;
    }
  }

  private isPonyConfig(value: unknown): value is PonyCharacterConfig {
    if (!value || typeof value !== 'object') return false;
    const cfg = value as Partial<PonyCharacterConfig>;
    return typeof cfg.species === 'string' && Array.isArray(cfg.maneStrands) && Array.isArray(cfg.tailStrands);
  }
}
