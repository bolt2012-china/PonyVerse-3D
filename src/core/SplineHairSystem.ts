import * as THREE from 'three';
import { HairStrandConfig, PonyCharacterConfig } from '../types/pony';
import { createAnimeVectorMaterial } from './AnimeShaderUtils';

export interface BuiltHairStrand {
  config: HairStrandConfig;
  mesh: THREE.Mesh;
  curveLine: THREE.Line;
  controlHandles: THREE.Mesh[];
  anchorGroup: THREE.Group;
}

/**
 * Interactive 3D Spline Hair & Tail Engine (Upgraded for Soft Anime Flow).
 * - Uses Catmull-Rom splines + Parallel Transport (Bishop Frames)
 * - Soft flat anime ribbon locks with smooth root blending and wispy curved tips
 * - Supports real-time Princess Celestia / Luna ethereal breeze wave animation
 */
export class SplineHairSystem {
  private gradientMap: THREE.DataTexture;
  private strandMap = new Map<string, BuiltHairStrand>();
  private handlesVisible = false;
  private selectedStrandId: string | null = null;
  private selectedPointIndex: number | null = null;

  constructor(gradientMap: THREE.DataTexture) {
    this.gradientMap = gradientMap;
  }

  public buildAllHair(
    config: PonyCharacterConfig,
    maneAnchor: THREE.Group,
    tailAnchor: THREE.Group
  ): void {
    this.clearAll();

    for (const strand of config.maneStrands) {
      this.createStrandInstance(strand, config, maneAnchor);
    }

    for (const strand of config.tailStrands) {
      this.createStrandInstance(strand, config, tailAnchor);
    }

    this.setHandlesVisible(this.handlesVisible);
  }

  public createStrandInstance(
    strand: HairStrandConfig,
    characterConfig: PonyCharacterConfig,
    anchorGroup: THREE.Group
  ): BuiltHairStrand {
    const geo = this.generateBishopStrandGeometry(
      strand,
      characterConfig.manePrimaryColor,
      characterConfig.maneSecondaryColor,
      characterConfig.maneTernaryColor,
      0
    );

    const mat = createAnimeVectorMaterial(
      characterConfig.manePrimaryColor,
      this.gradientMap,
      {
        vertexColors: true,
        outlineThickness: 0.0044,
      }
    );
    mat.side = THREE.DoubleSide;

    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = `HairStrand_${strand.id}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData = {
      isHairStrand: true,
      strandId: strand.id,
      region: strand.region,
    };
    anchorGroup.add(mesh);

    const curvePoints = this.sampleCurvePoints(strand);
    const lineGeo = new THREE.BufferGeometry().setFromPoints(curvePoints);
    const lineMat = new THREE.LineBasicMaterial({
      color: '#ffe066',
      transparent: true,
      opacity: 0.85,
      depthTest: false,
    });
    const curveLine = new THREE.Line(lineGeo, lineMat);
    curveLine.renderOrder = 10;
    curveLine.visible = this.handlesVisible;
    anchorGroup.add(curveLine);

    const controlHandles: THREE.Mesh[] = [];
    strand.points.forEach((pt, idx) => {
      const isRoot = idx === 0;
      const sphereGeo = new THREE.SphereGeometry(isRoot ? 0.028 : 0.035, 16, 16);
      const sphereMat = new THREE.MeshBasicMaterial({
        color: isRoot ? '#ff758f' : '#4cc9f0',
        depthTest: false,
        transparent: true,
        opacity: 0.92,
      });
      const handle = new THREE.Mesh(sphereGeo, sphereMat);
      handle.position.set(pt.x, pt.y, pt.z);
      handle.renderOrder = 12;
      handle.visible = this.handlesVisible;
      handle.userData = {
        isHairControlHandle: true,
        strandId: strand.id,
        region: strand.region,
        pointIndex: idx,
      };
      anchorGroup.add(handle);
      controlHandles.push(handle);
    });

    const built: BuiltHairStrand = {
      config: strand,
      mesh,
      curveLine,
      controlHandles,
      anchorGroup,
    };
    this.strandMap.set(strand.id, built);
    return built;
  }

  /**
   * Gentle anime breeze / Royal Alicorn ethereal wave animation on hair tips
   */
  public animateHairBreeze(
    characterConfig: PonyCharacterConfig,
    elapsedTime: number
  ): void {
    if (!characterConfig.etherealHairFlow) return;
    let idx = 0;
    for (const built of this.strandMap.values()) {
      const oldGeo = built.mesh.geometry;
      built.mesh.geometry = this.generateBishopStrandGeometry(
        built.config,
        characterConfig.manePrimaryColor,
        characterConfig.maneSecondaryColor,
        characterConfig.maneTernaryColor,
        elapsedTime + idx * 0.7
      );
      oldGeo.dispose();
      idx++;
    }
  }

  public updateStrandGeometry(
    strandId: string,
    characterConfig: PonyCharacterConfig
  ): void {
    const built = this.strandMap.get(strandId);
    if (!built) return;

    const oldGeo = built.mesh.geometry;
    built.mesh.geometry = this.generateBishopStrandGeometry(
      built.config,
      characterConfig.manePrimaryColor,
      characterConfig.maneSecondaryColor,
      characterConfig.maneTernaryColor,
      0
    );
    oldGeo.dispose();

    const oldLineGeo = built.curveLine.geometry;
    built.curveLine.geometry = new THREE.BufferGeometry().setFromPoints(
      this.sampleCurvePoints(built.config)
    );
    oldLineGeo.dispose();

    built.config.points.forEach((pt, idx) => {
      if (built.controlHandles[idx]) {
        built.controlHandles[idx].position.set(pt.x, pt.y, pt.z);
      }
    });

    this.refreshHandleColors();
  }

  public setHandlesVisible(visible: boolean): void {
    this.handlesVisible = visible;
    this.refreshHandleColors();
  }

  public setSelection(strandId: string | null, pointIndex: number | null): void {
    this.selectedStrandId = strandId;
    this.selectedPointIndex = pointIndex;
    this.refreshHandleColors();
  }

  public getSelection(): { strandId: string | null; pointIndex: number | null } {
    return {
      strandId: this.selectedStrandId,
      pointIndex: this.selectedPointIndex,
    };
  }

  public getBuiltStrand(strandId: string): BuiltHairStrand | undefined {
    return this.strandMap.get(strandId);
  }

  /** Handles of the selected strand only; other strands show no handles. */
  public getVisibleControlHandles(): THREE.Mesh[] {
    if (!this.handlesVisible || !this.selectedStrandId) return [];
    return this.strandMap.get(this.selectedStrandId)?.controlHandles ?? [];
  }

  public getAllStrandMeshes(): THREE.Mesh[] {
    const list: THREE.Mesh[] = [];
    for (const built of this.strandMap.values()) {
      list.push(built.mesh);
    }
    return list;
  }

  private refreshHandleColors(): void {
    for (const [id, built] of this.strandMap.entries()) {
      const isSelectedStrand = id === this.selectedStrandId;
      const show = this.handlesVisible && isSelectedStrand;
      built.curveLine.visible = show;
      (built.curveLine.material as THREE.LineBasicMaterial).color.set('#ffbe0b');

      built.controlHandles.forEach((handle, idx) => {
        handle.visible = show;
        const mat = handle.material as THREE.MeshBasicMaterial;
        if (idx === this.selectedPointIndex) {
          mat.color.set('#ffbe0b');
          handle.scale.setScalar(1.3);
        } else if (idx === 0) {
          mat.color.set('#ff758f');
          handle.scale.setScalar(1.15);
        } else {
          mat.color.set('#4cc9f0');
          handle.scale.setScalar(1.0);
        }
      });
    }
  }

  private sampleCurvePoints(strand: HairStrandConfig): THREE.Vector3[] {
    const vecs = strand.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    if (vecs.length < 2) {
      vecs.push(new THREE.Vector3(0, -0.2, 0));
    }
    const curve = new THREE.CatmullRomCurve3(vecs, false, 'centripetal', 0.5);
    return curve.getPoints(40);
  }

  private generateBishopStrandGeometry(
    strand: HairStrandConfig,
    primaryHex: string,
    secondaryHex: string,
    ternaryHex: string,
    wavePhase: number
  ): THREE.BufferGeometry {
    const controlVecs = strand.points.map((p, idx) => {
      if (wavePhase !== 0 && idx > 0) {
        const w = idx / strand.points.length;
        return new THREE.Vector3(
          p.x + Math.sin(wavePhase * 2.2 + idx) * 0.018 * w,
          p.y + Math.cos(wavePhase * 1.8 + idx) * 0.014 * w,
          p.z
        );
      }
      return new THREE.Vector3(p.x, p.y, p.z);
    });
    if (controlVecs.length < 2) {
      controlVecs.push(new THREE.Vector3(0, -0.2, 0));
    }

    const curve = new THREE.CatmullRomCurve3(controlVecs, false, 'centripetal', 0.5);
    const tubularSegments = 46;
    const radialSegments = 20;

    const points = curve.getSpacedPoints(tubularSegments);
    const tangents: THREE.Vector3[] = [];
    for (let i = 0; i <= tubularSegments; i++) {
      tangents.push(curve.getTangentAt(i / tubularSegments).normalize());
    }

    const normals: THREE.Vector3[] = [];
    const binormals: THREE.Vector3[] = [];

    const t0 = tangents[0];
    const arbitrary =
      Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const n0 = new THREE.Vector3().crossVectors(t0, arbitrary).normalize();
    const b0 = new THREE.Vector3().crossVectors(t0, n0).normalize();
    normals.push(n0);
    binormals.push(b0);

    const rotAxis = new THREE.Vector3();
    const q = new THREE.Quaternion();

    for (let i = 1; i <= tubularSegments; i++) {
      const prevT = tangents[i - 1];
      const currT = tangents[i];
      const prevN = normals[i - 1].clone();

      rotAxis.crossVectors(prevT, currT);
      if (rotAxis.lengthSq() > 1e-6) {
        rotAxis.normalize();
        const dot = THREE.MathUtils.clamp(prevT.dot(currT), -1, 1);
        const angle = Math.acos(dot);
        q.setFromAxisAngle(rotAxis, angle);
        prevN.applyQuaternion(q);
      }
      prevN.addScaledVector(currT, -prevN.dot(currT)).normalize();
      const currB = new THREE.Vector3().crossVectors(currT, prevN).normalize();
      normals.push(prevN);
      binormals.push(currB);
    }

    const cPrimary = new THREE.Color(strand.primaryColor || primaryHex);
    const cSecondary = new THREE.Color(strand.streakColor || secondaryHex);
    const cTernary = new THREE.Color(ternaryHex);

    const blunt = strand.tipStyle === 'blunt';
    const positions: number[] = [];
    const colors: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= tubularSegments; i++) {
      const u = i / tubularSegments;
      const center = points[i];
      const N = normals[i];
      const B = binormals[i];

      // Silky anime hair lock envelope: smooth wide root, lush middle, delicate curved tip
      let envelope: number;
      if (u < 0.14) {
        envelope = 0.55 + 0.45 * Math.sin((u / 0.14) * (Math.PI / 2));
      } else if (blunt) {
        const t = (u - 0.14) / 0.86;
        envelope = 1 + 0.08 * Math.sin(t * Math.PI * 0.85);
      } else {
        const t = (u - 0.14) / 0.86;
        envelope = Math.cos(t * (Math.PI / 2)) ** 0.82 * (1 + 0.16 * Math.sin(t * Math.PI));
      }
      const radius = Math.max(0.002, strand.baseRadius * envelope);
      const twistAngle = u * strand.twist * Math.PI;
      const cosTwist = Math.cos(twistAngle);
      const sinTwist = Math.sin(twistAngle);

      const twistedN = new THREE.Vector3()
        .addScaledVector(N, cosTwist)
        .addScaledVector(B, sinTwist);
      const twistedB = new THREE.Vector3()
        .addScaledVector(N, -sinTwist)
        .addScaledVector(B, cosTwist);

      for (let j = 0; j <= radialSegments; j++) {
        const v = j / radialSegments;
        const theta = v * Math.PI * 2;

        // Smooth crescent/ribbon anime hair lock cross section
        const rx = Math.cos(theta) * radius;
        const ry =
          (Math.sin(theta) * strand.flatness + 0.12 * Math.cos(theta * 2)) *
          radius;

        const vx = center.x + twistedN.x * rx + twistedB.x * ry;
        const vy = center.y + twistedN.y * rx + twistedB.y * ry;
        const vz = center.z + twistedN.z * rx + twistedB.z * ry;

        positions.push(vx, vy, vz);
        uvs.push(u, v);

        let vertColor = cPrimary;
        if (strand.streakRatio > 0.01) {
          const bandPos = Math.abs(v - 0.5) * 2;
          if (bandPos < strand.streakRatio * 0.52) {
            vertColor = cSecondary;
          } else if (bandPos < strand.streakRatio) {
            vertColor = cTernary;
          }
        }
        colors.push(vertColor.r, vertColor.g, vertColor.b);
      }
    }

    const stride = radialSegments + 1;
    for (let i = 0; i < tubularSegments; i++) {
      for (let j = 0; j < radialSegments; j++) {
        const a = i * stride + j;
        const b = (i + 1) * stride + j;
        const c = (i + 1) * stride + (j + 1);
        const d = i * stride + (j + 1);

        // Counter-clockwise seen from outside, so normals point outward (OutlineEffect relies on it).
        indices.push(a, d, b, b, d, c);
      }
    }

    if (blunt) {
      // Flat cap with its own copy of the rim so the cut edge shades crisp.
      const tip = points[tubularSegments];
      const lastRing = tubularSegments * stride;
      const rimStart = positions.length / 3;
      for (let j = 0; j <= radialSegments; j++) {
        const k = (lastRing + j) * 3;
        positions.push(positions[k], positions[k + 1], positions[k + 2]);
        colors.push(colors[k], colors[k + 1], colors[k + 2]);
        uvs.push(1, j / radialSegments);
      }
      const centerStart = positions.length / 3;
      for (let j = 0; j <= radialSegments; j++) {
        const k = (lastRing + j) * 3;
        positions.push(tip.x, tip.y, tip.z);
        colors.push(colors[k], colors[k + 1], colors[k + 2]);
        uvs.push(1, j / radialSegments);
      }
      for (let j = 0; j < radialSegments; j++) {
        const a = rimStart + j;
        const d = rimStart + j + 1;
        const b = centerStart + j;
        const c = centerStart + j + 1;
        indices.push(a, d, b, b, d, c);
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setIndex(indices);
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.computeVertexNormals();

    return geometry;
  }

  public clearAll(): void {
    for (const built of this.strandMap.values()) {
      built.anchorGroup.remove(built.mesh);
      built.anchorGroup.remove(built.curveLine);
      built.mesh.geometry.dispose();
      (built.mesh.material as THREE.Material).dispose();
      built.curveLine.geometry.dispose();
      (built.curveLine.material as THREE.Material).dispose();

      for (const h of built.controlHandles) {
        built.anchorGroup.remove(h);
        h.geometry.dispose();
        (h.material as THREE.Material).dispose();
      }
    }
    this.strandMap.clear();
  }
}
