import * as THREE from 'three';
import { DecalGeometry } from 'three/examples/jsm/geometries/DecalGeometry.js';
import { PonyCharacterConfig } from '../types/pony';

/**
 * Cutie Mark (可爱标志) 3D Surface Decal Projector.
 * Projects user-uploaded PNG/JPG/SVG/WebP images onto the pony's flank mesh
 * using THREE.DecalGeometry with proper disposal and optional bilateral symmetry.
 */
export class CutieMarkSystem {
  private currentTexture: THREE.Texture | null = null;
  private lastDataUrl = '';
  private rightDecalMesh: THREE.Mesh | null = null;
  private leftDecalMesh: THREE.Mesh | null = null;
  private gizmoMarker: THREE.Mesh | null = null;
  private gizmoVisible = false;

  public async updateCutieMark(
    config: PonyCharacterConfig,
    bodyMesh: THREE.Mesh,
    rootGroup: THREE.Group
  ): Promise<void> {
    this.clearDecals(rootGroup);

    const cm = config.cutieMark;
    if (!cm.enabled || !cm.imageDataUrl) {
      return;
    }

    if (cm.imageDataUrl !== this.lastDataUrl || !this.currentTexture) {
      this.currentTexture = await this.loadTextureFromUrl(cm.imageDataUrl);
      this.lastDataUrl = cm.imageDataUrl;
    }

    if (!this.currentTexture) return;

    // Decals are parented to rootGroup, so project in rootGroup space (bodyMesh has identity
    // transform there). Using bodyMesh directly would bake in the turntable rotation.
    const surface = new THREE.Mesh(bodyMesh.geometry);
    surface.updateMatrixWorld(true);

    const decalSize = new THREE.Vector3(cm.scale, cm.scale, cm.scale * 0.95);

    // 1. Right flank (+X side) projection
    const rightPos = new THREE.Vector3(
      Math.abs(cm.position.x),
      cm.position.y,
      cm.position.z
    );
    const rightEuler = new THREE.Euler(0, Math.PI / 2, cm.rotation, 'XYZ');
    const rightGeo = new DecalGeometry(surface, rightPos, rightEuler, decalSize);

    const decalMat = new THREE.MeshBasicMaterial({
      map: this.currentTexture,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      side: THREE.FrontSide,
    });

    this.rightDecalMesh = new THREE.Mesh(rightGeo, decalMat);
    this.rightDecalMesh.name = 'CutieMarkDecalRight';
    this.rightDecalMesh.userData = { isCutieMarkDecal: true, side: 'right' };
    rootGroup.add(this.rightDecalMesh);

    // 2. Bilateral mirrored Left flank (-X side) projection
    if (cm.mirrorBothSides) {
      const leftPos = new THREE.Vector3(
        -Math.abs(cm.position.x),
        cm.position.y,
        cm.position.z
      );
      const leftEuler = new THREE.Euler(0, -Math.PI / 2, -cm.rotation, 'XYZ');
      const leftGeo = new DecalGeometry(surface, leftPos, leftEuler, decalSize);
      this.leftDecalMesh = new THREE.Mesh(leftGeo, decalMat);
      this.leftDecalMesh.name = 'CutieMarkDecalLeft';
      this.leftDecalMesh.userData = { isCutieMarkDecal: true, side: 'left' };
      rootGroup.add(this.leftDecalMesh);
    }

    // 3. Interactive handle ring on flank when in Cutie Mark Drag Mode
    const ringGeo = new THREE.RingGeometry(cm.scale * 0.54, cm.scale * 0.62, 36);
    ringGeo.rotateY(Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#ffbe0b',
      side: THREE.DoubleSide,
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });
    this.gizmoMarker = new THREE.Mesh(ringGeo, ringMat);
    this.gizmoMarker.position.copy(rightPos);
    this.gizmoMarker.visible = this.gizmoVisible;
    this.gizmoMarker.renderOrder = 14;
    rootGroup.add(this.gizmoMarker);
  }

  public setGizmoVisible(visible: boolean): void {
    this.gizmoVisible = visible;
    if (this.gizmoMarker) {
      this.gizmoMarker.visible = visible;
    }
  }

  /**
   * Rasterizes the image onto a canvas first: SVG data URLs uploaded directly as WebGL
   * textures come out fully transparent in Chromium.
   */
  private loadTextureFromUrl(dataUrl: string): Promise<THREE.Texture> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const size = 512;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d')!;
        const fit = Math.min(size / (img.width || size), size / (img.height || size));
        const w = (img.width || size) * fit;
        const h = (img.height || size) * fit;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        const tex = new THREE.CanvasTexture(canvas);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        resolve(tex);
      };
      img.onerror = (err) => reject(err);
      img.src = dataUrl;
    });
  }

  public clearDecals(rootGroup: THREE.Group): void {
    if (this.rightDecalMesh) {
      rootGroup.remove(this.rightDecalMesh);
      this.rightDecalMesh.geometry.dispose();
      (this.rightDecalMesh.material as THREE.Material).dispose();
      this.rightDecalMesh = null;
    }
    if (this.leftDecalMesh) {
      rootGroup.remove(this.leftDecalMesh);
      this.leftDecalMesh.geometry.dispose();
      this.leftDecalMesh = null;
    }
    if (this.gizmoMarker) {
      rootGroup.remove(this.gizmoMarker);
      this.gizmoMarker.geometry.dispose();
      (this.gizmoMarker.material as THREE.Material).dispose();
      this.gizmoMarker = null;
    }
  }
}
