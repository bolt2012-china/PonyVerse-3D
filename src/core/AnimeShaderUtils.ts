import * as THREE from 'three';

/**
 * Two-tone cel material whose lit side renders exactly at `hexColor`.
 * Relies on the light rig in SceneManager: ambient contributes 0.62·c and the key light
 * contributes up to 0.38·c (both after three.js' 1/π Lambert factor). Emissive must stay 0,
 * otherwise colors overexpose and shadowed areas read as dark patches.
 */
export function createAnimeVectorMaterial(
  hexColor: string,
  gradientMap: THREE.DataTexture,
  options?: {
    vertexColors?: boolean;
    outlineThickness?: number;
  }
): THREE.MeshToonMaterial {
  const baseColor = new THREE.Color(hexColor);

  const mat = new THREE.MeshToonMaterial({
    color: options?.vertexColors ? new THREE.Color('#ffffff') : baseColor,
    vertexColors: Boolean(options?.vertexColors),
    gradientMap,
  });

  const hsl = { h: 0, s: 0, l: 0 };
  baseColor.getHSL(hsl);
  const outlineColor = new THREE.Color().setHSL(
    hsl.h,
    Math.min(1.0, hsl.s * 1.1 + 0.1),
    Math.max(0.12, hsl.l * 0.45)
  );

  // Read by OutlineEffect.
  mat.userData.outlineParameters = {
    thickness: options?.outlineThickness ?? 0.004,
    color: [outlineColor.r, outlineColor.g, outlineColor.b],
    alpha: 1.0,
    visible: true,
    keepAlive: true,
  };

  return mat;
}
