import * as THREE from 'three';
import * as BufferGeometryUtils from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SPECIES_PRESETS } from '../data/mlpLorePresets';
import { AccessoryPose, MouthExpression, PonyCharacterConfig } from '../types/pony';
import { createAnimeVectorMaterial } from './AnimeShaderUtils';

export interface PonyRigReferences {
  rootGroup: THREE.Group;
  bodyMesh: THREE.Mesh;
  headGroup: THREE.Group;
  headMesh: THREE.Mesh;
  maneAnchor: THREE.Group;
  tailAnchor: THREE.Group;
  leftEyeAnchor: THREE.Group;
  rightEyeAnchor: THREE.Group;
  hornGroup: THREE.Group;
  wingsGroup: THREE.Group;
  accessoriesGroup: THREE.Group;
  customGlbContainer: THREE.Group;
}

/**
 * Builds an authentic Lauren Faust / MLP:FiM G4 Show-Accurate Organic Pony Mesh:
 * - Smooth S-curved bean torso + swan neck lofted along a continuous spline (no rigid cylinder joints!)
 * - Cute upturned anime button nose / snout seamlessly blended into big round cheeks
 * - Graceful curved legs that sweep back at the hock and flare softly at the hooves
 * - Accessories (tiara, glasses, bow, scarf, socks, etc.)
 */
export class PonyMeshBuilder {
  private gradientMap: THREE.DataTexture;

  constructor(gradientMap: THREE.DataTexture) {
    this.gradientMap = gradientMap;
  }

  public buildPonyRig(config: PonyCharacterConfig): PonyRigReferences {
    const rootGroup = new THREE.Group();
    rootGroup.name = 'PonyProceduralRig';

    const p = config.proportions;
    const speciesMeta = SPECIES_PRESETS[config.species];

    const coatMat = createAnimeVectorMaterial(config.coatColor, this.gradientMap, {
      outlineThickness: 0.0046,
    });

    const secondaryCoatMat = createAnimeVectorMaterial(
      config.coatSecondaryColor,
      this.gradientMap,
      { outlineThickness: 0.0038 }
    );

    const hoofMat = createAnimeVectorMaterial(config.hoofColor, this.gradientMap, {
      outlineThickness: 0.0042,
    });

    // 1. Key G4 Anime Proportions (Bigger head, shorter compact bean body, graceful legs)
    const legHeight = 0.68 * p.legLength * p.heightScale;
    const torsoY = legHeight + 0.14 * p.torsoThickness * p.heightScale;
    const torsoLen = 0.56 * p.torsoLength * p.heightScale;
    const torsoRadius = 0.215 * p.torsoThickness * p.heightScale;
    const neckLen = 0.36 * p.neckLength * p.heightScale;

    // 2. Smooth Continuous Spline-Lofted Body (Rump -> Swayback Waist -> Proud Chest -> Swan Neck)
    const bodyGeometries: THREE.BufferGeometry[] = [];
    const spineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, torsoY + 0.04 * p.heightScale, -torsoLen * 0.58), // Round Rump / Flank back
      new THREE.Vector3(0, torsoY + 0.02 * p.heightScale, -torsoLen * 0.32), // Flank center
      new THREE.Vector3(0, torsoY - 0.015 * p.heightScale, 0.0),             // Cute swayback waist
      new THREE.Vector3(0, torsoY + 0.035 * p.heightScale, torsoLen * 0.42), // Proud chest
      new THREE.Vector3(0, torsoY + torsoRadius * 0.72 + neckLen * 0.42, torsoLen * 0.48), // Mid swan neck
      new THREE.Vector3(0, torsoY + torsoRadius * 0.85 + neckLen * 0.92, torsoLen * 0.43), // Neck top into head
    ]);

    const loftGeo = this.createOrganicSpineLoft(
      spineCurve,
      48,
      28,
      (t) => {
        // Radius profile along spine from rump (0) to neck top (1)
        if (t < 0.18) {
          // Plump rounded rump
          const u = t / 0.18;
          return {
            rx: torsoRadius * 1.02 * Math.sin(u * (Math.PI / 2) * 0.85 + 0.25),
            ry: torsoRadius * 1.12 * Math.sin(u * (Math.PI / 2) * 0.85 + 0.25),
          };
        } else if (t < 0.58) {
          // Smooth bean waist to chest
          const u = (t - 0.18) / 0.4;
          const belly = 1.0 - 0.08 * Math.sin(u * Math.PI);
          return {
            rx: torsoRadius * 0.96 * belly,
            ry: torsoRadius * 1.08 * belly,
          };
        } else {
          // Graceful tapering swan neck
          const u = (t - 0.58) / 0.42;
          const taper = THREE.MathUtils.lerp(0.84, 0.48, u);
          return {
            rx: torsoRadius * taper * 0.88,
            ry: torsoRadius * taper,
          };
        }
      }
    );
    bodyGeometries.push(loftGeo);

    // Smooth hemispherical caps at rump and chest so there are zero sharp seams
    const rumpCap = new THREE.SphereGeometry(torsoRadius * 1.02, 28, 24);
    rumpCap.scale(0.95, 1.08, 1.05);
    rumpCap.translate(0, torsoY + 0.035 * p.heightScale, -torsoLen * 0.46);
    bodyGeometries.push(rumpCap);

    const chestCap = new THREE.SphereGeometry(torsoRadius * 0.96, 28, 24);
    chestCap.scale(0.92, 1.06, 1.02);
    chestCap.translate(0, torsoY + 0.025 * p.heightScale, torsoLen * 0.36);
    bodyGeometries.push(chestCap);

    const mergedBodyGeo = BufferGeometryUtils.mergeGeometries(
      bodyGeometries.map((g) => g.toNonIndexed()),
      false
    );
    const weldedBodyGeo = BufferGeometryUtils.mergeVertices(mergedBodyGeo, 1e-4);
    weldedBodyGeo.computeVertexNormals();

    const bodyMesh = new THREE.Mesh(weldedBodyGeo, coatMat);
    bodyMesh.name = 'PonyBodyFlankMesh';
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    rootGroup.add(bodyMesh);

    // 3. Curved Show-Accurate Legs (curved hocks, dainty ankles, flared cute hooves)
    const legGroup = new THREE.Group();
    legGroup.name = 'PonyLegsGroup';

    const hipX = torsoRadius * 0.54;
    const frontZ = torsoLen * 0.34;
    const backZ = -torsoLen * 0.44;

    const legConfigs = [
      { name: 'FrontRightLeg', x: hipX, z: frontZ, isBack: false, side: 1 },
      { name: 'FrontLeftLeg', x: -hipX, z: frontZ, isBack: false, side: -1 },
      { name: 'BackRightLeg', x: hipX * 1.05, z: backZ, isBack: true, side: 1 },
      { name: 'BackLeftLeg', x: -hipX * 1.05, z: backZ, isBack: true, side: -1 },
    ];

    for (const lc of legConfigs) {
      const singleLeg = this.createCurvedShowLeg(
        legHeight,
        0.092 * p.legThickness * p.heightScale,
        lc.isBack,
        coatMat,
        hoofMat,
        config
      );
      singleLeg.name = lc.name;
      singleLeg.position.set(lc.x, 0, lc.z);
      legGroup.add(singleLeg);
    }
    rootGroup.add(legGroup);

    // 4. Expressive Anime Head (Large rounded cranium + chubby cheeks + upturned cute snout)
    const headY =
      torsoY + torsoRadius * 0.78 + neckLen * 0.92 + 0.14 * p.headScale * p.heightScale;
    const headZ = torsoLen * 0.45 + 0.05 * p.neckLength;
    const headGroup = new THREE.Group();
    headGroup.name = 'PonyHeadGroup';
    headGroup.position.set(0, headY, headZ);
    headGroup.scale.setScalar(p.headScale * p.heightScale);
    rootGroup.add(headGroup);

    const headGeo = this.createSculptedAnimeHeadGeometry(p.muzzleLength, p.muzzleSquareness);
    const headMesh = new THREE.Mesh(headGeo, coatMat);
    headMesh.name = 'PonyHeadMesh';
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    headGroup.add(headMesh);

    headGroup.add(this.buildMouth(headGeo, config.mouthExpression ?? 'smile'));
    if (config.blush) {
      headGroup.add(this.buildBlush(headMesh));
    }

    // Curved leaf-shaped MLP Ears (placed higher and tilted expressively)
    const rightEar = this.createLeafEar(speciesMeta.earStyle, coatMat, secondaryCoatMat, 1);
    const leftEar = this.createLeafEar(speciesMeta.earStyle, coatMat, secondaryCoatMat, -1);
    headGroup.add(rightEar, leftEar);

    // 5. Large Front-Facing Anime Eye Anchors (Angled at 24 deg so both eyes look huge & expressive from front-3/4 view!)
    const rightEyeAnchor = new THREE.Group();
    rightEyeAnchor.name = 'RightEyeAnchor';
    rightEyeAnchor.position.set(0.125, 0.035, 0.228);
    rightEyeAnchor.rotation.set(-0.04, 0.42, 0);
    headGroup.add(rightEyeAnchor);

    const leftEyeAnchor = new THREE.Group();
    leftEyeAnchor.name = 'LeftEyeAnchor';
    leftEyeAnchor.position.set(-0.125, 0.035, 0.228);
    leftEyeAnchor.rotation.set(-0.04, -0.42, 0);
    headGroup.add(leftEyeAnchor);

    // 6. Horn Group (Unicorn / Alicorn / Kirin)
    const hornGroup = new THREE.Group();
    hornGroup.name = 'PonyHornGroup';
    hornGroup.position.set(0, 0.215, 0.205);
    hornGroup.rotation.x = 0.58;
    if (speciesMeta.hasHorn) {
      const hornMesh = this.createHorn(
        speciesMeta.hornStyle,
        p.hornLength,
        coatMat,
        secondaryCoatMat,
        config.hornGlowColor,
        config.hornGlowActive
      );
      hornGroup.add(hornMesh);
    }
    headGroup.add(hornGroup);

    // 7. Soft Feathered Show Wings (Pegasus / Alicorn / Bat Pony)
    const wingsGroup = new THREE.Group();
    wingsGroup.name = 'PonyWingsGroup';
    wingsGroup.position.set(0, torsoY + torsoRadius * 0.52, torsoLen * 0.08);
    if (speciesMeta.hasWings) {
      const rightWing = this.createShowWing(
        speciesMeta.wingStyle,
        p.wingSpan * p.heightScale,
        p.wingFold,
        coatMat,
        secondaryCoatMat,
        1
      );
      const leftWing = this.createShowWing(
        speciesMeta.wingStyle,
        p.wingSpan * p.heightScale,
        p.wingFold,
        coatMat,
        secondaryCoatMat,
        -1
      );
      wingsGroup.add(rightWing, leftWing);
    }
    rootGroup.add(wingsGroup);

    // 8. Mane Anchor (Head space) & Tail Anchor (Rump space)
    const maneAnchor = new THREE.Group();
    maneAnchor.name = 'ManeSplineAnchor';
    headGroup.add(maneAnchor);

    const tailAnchor = new THREE.Group();
    tailAnchor.name = 'TailSplineAnchor';
    tailAnchor.position.set(
      0,
      torsoY + torsoRadius * 0.42,
      -torsoLen * 0.52 - torsoRadius * 0.65
    );
    rootGroup.add(tailAnchor);

    // 9. Accessories
    const accessoriesGroup = this.buildAccessories(
      config,
      headGroup,
      torsoY,
      torsoRadius,
      torsoLen
    );
    rootGroup.add(accessoriesGroup);

    // 10. Custom GLB Container
    const customGlbContainer = new THREE.Group();
    customGlbContainer.name = 'CustomGlbContainer';
    rootGroup.add(customGlbContainer);

    return {
      rootGroup,
      bodyMesh,
      headGroup,
      headMesh,
      maneAnchor,
      tailAnchor,
      leftEyeAnchor,
      rightEyeAnchor,
      hornGroup,
      wingsGroup,
      accessoriesGroup,
      customGlbContainer,
    };
  }

  /**
   * Mouth drawn on the front of the muzzle. Shapes are authored as 2D (x, y) points on the
   * head's front plane and projected onto the surface, so they follow any muzzle size.
   */
  private buildMouth(headGeo: THREE.BufferGeometry, expression: MouthExpression): THREE.Group {
    const group = new THREE.Group();
    group.name = 'MouthGroup';
    const ink = '#4a2342';
    type XY = [number, number];

    const line = (points: XY[], radius = 0.0045, closed = false) => {
      const curve = new THREE.CatmullRomCurve3(
        points.map(([x, y]) => this.projectOntoFront(headGeo, x, y, 0.003)),
        closed
      );
      const mesh = new THREE.Mesh(
        new THREE.TubeGeometry(curve, Math.max(20, points.length * 6), radius, 8, closed),
        new THREE.MeshBasicMaterial({ color: ink })
      );
      group.add(mesh);
    };
    const fill = (points: XY[], color: string, lift = 0.005) => {
      // Concentric rings from the centroid out, so interior vertices hug the curved muzzle too
      // (an outline-only triangulation cuts below the surface). Shapes must be star-shaped.
      const n = points.length;
      const rings = 4;
      const cx = points.reduce((s, p) => s + p[0], 0) / n;
      const cy = points.reduce((s, p) => s + p[1], 0) / n;
      const verts: number[] = [];
      const c = this.projectOntoFront(headGeo, cx, cy, lift);
      verts.push(c.x, c.y, c.z);
      for (let r = 1; r <= rings; r++) {
        const k = r / rings;
        for (const [x, y] of points) {
          const p = this.projectOntoFront(headGeo, cx + (x - cx) * k, cy + (y - cy) * k, lift);
          verts.push(p.x, p.y, p.z);
        }
      }
      const index: number[] = [];
      const at = (r: number, i: number) => (r === 0 ? 0 : 1 + (r - 1) * n + (i % n));
      for (let i = 0; i < n; i++) index.push(0, at(1, i), at(1, i + 1));
      for (let r = 1; r < rings; r++) {
        for (let i = 0; i < n; i++) {
          index.push(at(r, i), at(r + 1, i), at(r + 1, i + 1), at(r, i), at(r + 1, i + 1), at(r, i + 1));
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      geo.setIndex(index);
      geo.computeVertexNormals();
      const mat = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide });
      mat.userData.outlineParameters = { visible: false };
      group.add(new THREE.Mesh(geo, mat));
    };
    const ellipse = (cx: number, cy: number, rx: number, ry: number, n = 20): XY[] =>
      Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2;
        return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry] as XY;
      });
    const smile: XY[] = [
      [-0.045, -0.115],
      [-0.022, -0.127],
      [0.0, -0.131],
      [0.022, -0.127],
      [0.045, -0.115],
    ];
    // Open "D" mouth: gentle top lip, deep round bottom.
    const openMouth = (halfW: number, depth: number): XY[] => {
      const out: XY[] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        const x = -halfW + 2 * halfW * t;
        out.push([x, -0.113 - 0.006 * Math.sin(Math.PI * t)]);
      }
      for (let i = 1; i < 12; i++) {
        const a = (i / 12) * Math.PI;
        out.push([halfW * Math.cos(a), -0.116 - depth * Math.sin(a)]);
      }
      return out;
    };

    switch (expression) {
      case 'neutral':
        line([
          [-0.032, -0.126],
          [0, -0.128],
          [0.032, -0.126],
        ]);
        break;
      case 'grin':
        line([
          [-0.062, -0.104],
          [-0.032, -0.127],
          [0, -0.134],
          [0.032, -0.127],
          [0.062, -0.104],
        ]);
        line([
          [-0.066, -0.098],
          [-0.058, -0.11],
        ], 0.0035);
        line([
          [0.066, -0.098],
          [0.058, -0.11],
        ], 0.0035);
        break;
      case 'laugh': {
        line(openMouth(0.046, 0.04), 0.0045, true);
        break;
      }
      case 'tongue':
        line(smile);
        fill(ellipse(0.014, -0.139, 0.016, 0.013), '#ff7c9c', 0.006);
        line(
          [
            [-0.002, -0.131],
            [0.0, -0.141],
            [0.014, -0.153],
            [0.028, -0.141],
            [0.03, -0.129],
          ],
          0.0035
        );
        break;
      case 'smirk':
        line([
          [-0.04, -0.127],
          [-0.012, -0.131],
          [0.018, -0.126],
          [0.04, -0.116],
          [0.05, -0.106],
        ]);
        break;
      case 'o': {
        line(ellipse(0, -0.136, 0.017, 0.021), 0.0045, true);
        break;
      }
      case 'frown':
        line([
          [-0.04, -0.139],
          [-0.02, -0.128],
          [0, -0.125],
          [0.02, -0.128],
          [0.04, -0.139],
        ]);
        break;
      case 'pout':
        line([
          [-0.044, -0.136],
          [-0.018, -0.127],
          [0.012, -0.128],
          [0.044, -0.134],
        ], 0.005);
        break;
      default:
        line(smile);
    }
    return group;
  }

  /** Pink cheek blush with three hatch strokes, conformed onto the cheek below each eye. */
  private buildBlush(headMesh: THREE.Mesh): THREE.Group {
    const group = new THREE.Group();
    group.name = 'BlushGroup';
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 128;
    const ctx = canvas.getContext('2d')!;
    const grad = ctx.createRadialGradient(128, 64, 8, 128, 64, 120);
    grad.addColorStop(0, 'rgba(255, 110, 150, 0.75)');
    grad.addColorStop(0.55, 'rgba(255, 120, 160, 0.45)');
    grad.addColorStop(1, 'rgba(255, 130, 170, 0)');
    ctx.save();
    ctx.scale(1, 0.5);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 256);
    ctx.restore();
    ctx.strokeStyle = 'rgba(230, 70, 120, 0.85)';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(128 + i * 34 + 10, 42);
      ctx.lineTo(128 + i * 34 - 10, 86);
      ctx.stroke();
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;

    const probe = new THREE.Mesh(headMesh.geometry);
    const raycaster = new THREE.Raycaster();
    for (const side of [1, -1]) {
      const anchor = new THREE.Object3D();
      anchor.position.set(side * 0.2, -0.085, 0.2);
      anchor.rotation.set(-0.1, side * 0.75, 0);
      anchor.updateMatrix();
      const inv = anchor.matrix.clone().invert();
      const dir = new THREE.Vector3(0, 0, -1).transformDirection(anchor.matrix);
      const geo = new THREE.PlaneGeometry(0.11, 0.055, 12, 6);
      const pos = geo.attributes.position;
      const origin = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        origin.set(pos.getX(i), pos.getY(i), 0.3).applyMatrix4(anchor.matrix);
        raycaster.set(origin, dir);
        const hit = raycaster.intersectObject(probe, false)[0];
        if (hit) pos.setZ(i, hit.point.applyMatrix4(inv).z + 0.003);
      }
      const mat = new THREE.MeshBasicMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      mat.userData.outlineParameters = { visible: false };
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.copy(anchor.position);
      mesh.rotation.copy(anchor.rotation);
      group.add(mesh);
    }
    return group;
  }

  /** Point on the front (+Z facing) surface of `geo` at (x, y), lifted by `lift` along +Z. */
  private projectOntoFront(
    geo: THREE.BufferGeometry,
    x: number,
    y: number,
    lift: number
  ): THREE.Vector3 {
    const probe = new THREE.Mesh(geo);
    const raycaster = new THREE.Raycaster(
      new THREE.Vector3(x, y, 2),
      new THREE.Vector3(0, 0, -1)
    );
    const hit = raycaster.intersectObject(probe, false)[0];
    return hit ? hit.point.setZ(hit.point.z + lift) : new THREE.Vector3(x, y, 0.3);
  }

  /**
   * Lofts a smooth organic tube along a 3D spline with variable X/Y radii.
   */
  private createOrganicSpineLoft(
    curve: THREE.Curve<THREE.Vector3>,
    tubularSegments: number,
    radialSegments: number,
    radiusFn: (t: number) => { rx: number; ry: number }
  ): THREE.BufferGeometry {
    const frames = curve.computeFrenetFrames(tubularSegments, false);
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    const upVec = new THREE.Vector3(0, 1, 0);

    for (let i = 0; i <= tubularSegments; i++) {
      const u = i / tubularSegments;
      const pt = curve.getPointAt(u);
      const tangent = frames.tangents[i];

      // Right-handed frame (right, orthoUp, tangent) on every ring. Never flip orthoUp:
      // flipping reverses the winding of that segment and turns it inside-out.
      const right = new THREE.Vector3(1, 0, 0).addScaledVector(tangent, -tangent.x);
      if (right.lengthSq() < 1e-4) {
        right.copy(upVec).addScaledVector(tangent, -tangent.y);
      }
      right.normalize();
      const orthoUp = new THREE.Vector3().crossVectors(tangent, right).normalize();

      const { rx, ry } = radiusFn(u);

      for (let j = 0; j <= radialSegments; j++) {
        const v = j / radialSegments;
        const theta = v * Math.PI * 2;
        const cx = Math.cos(theta) * rx;
        const cy = Math.sin(theta) * ry;

        positions.push(
          pt.x + right.x * cx + orthoUp.x * cy,
          pt.y + right.y * cx + orthoUp.y * cy,
          pt.z + right.z * cx + orthoUp.z * cy
        );
        uvs.push(u, v);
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

    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Creates an authentic sculpted MLP G4 head:
   * - Big rounded forehead
   * - Soft puffed cheeks on lower sides
   * - Delicate upturned anime button snout (not a stuck-on pill cylinder!)
   */
  private createSculptedAnimeHeadGeometry(
    muzzleLength: number,
    muzzleSquareness: number
  ): THREE.BufferGeometry {
    const geo = new THREE.SphereGeometry(0.275, 48, 36);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      let x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);

      // Normalize coordinates (-1..1)
      const ny = y / 0.275;
      const nz = z / 0.275;

      // 1. Slightly wider, cute anime cheek puff in lower front
      if (ny < 0.1 && ny > -0.65 && nz > 0) {
        const cheekWeight = Math.max(0, 1 - Math.abs(ny + 0.25) * 2.5) * nz;
        x *= 1.0 + 0.12 * cheekWeight;
      }

      pos.setXYZ(i, x, y, z);
    }

    const cranium = BufferGeometryUtils.mergeVertices(geo.toNonIndexed(), 1e-4);
    cranium.computeVertexNormals();

    // Tapered muzzle: wide base buried in the lower face, narrowing to a rounded, slightly
    // upturned tip. Kept low so it sits under the eyes rather than in front of them.
    const length = 0.15 + 0.04 * muzzleLength;
    const baseR = 0.11;
    const tipR = 0.058 + 0.02 * muzzleSquareness;
    const profile: THREE.Vector2[] = [];
    const bodySteps = 10;
    for (let k = 0; k <= bodySteps; k++) {
      const t = k / bodySteps;
      const r = THREE.MathUtils.lerp(baseR, tipR, Math.pow(t, 1.25));
      profile.push(new THREE.Vector2(r, t * length));
    }
    const capSteps = 8;
    for (let k = 1; k <= capSteps; k++) {
      const a = (k / capSteps) * (Math.PI / 2);
      profile.push(new THREE.Vector2(Math.max(1e-4, tipR * Math.cos(a)), length + tipR * 0.8 * Math.sin(a)));
    }
    const muzzle = new THREE.LatheGeometry(profile, 32);
    muzzle.rotateX(Math.PI / 2); // lathe axis +Y -> +Z (forward); seam ends up underneath
    muzzle.scale(1.0 + 0.15 * muzzleSquareness, 0.78, 1.0);
    muzzle.rotateX(-0.14); // upturned tip
    muzzle.translate(0, -0.125, 0.11);
    muzzle.deleteAttribute('uv');
    cranium.deleteAttribute('uv');

    const head = BufferGeometryUtils.mergeGeometries([cranium, muzzle], false);
    if (!head) throw new Error('Failed to merge head geometry');
    return head;
  }

  /**
   * Builds a curved, show-accurate MLP leg with rear hock bend and optional socks/shoes.
   */
  private createCurvedShowLeg(
    legHeight: number,
    baseRadius: number,
    isBack: boolean,
    coatMat: THREE.Material,
    hoofMat: THREE.Material,
    config: PonyCharacterConfig
  ): THREE.Group {
    const group = new THREE.Group();

    const curve = isBack
      ? new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, legHeight * 1.04, 0.0),
          new THREE.Vector3(0, legHeight * 0.62, -0.055), // Authentic MLP hock curve backward
          new THREE.Vector3(0, legHeight * 0.26, -0.025),
          new THREE.Vector3(0, 0.0, 0.01),
        ])
      : new THREE.CatmullRomCurve3([
          new THREE.Vector3(0, legHeight * 1.04, 0.0),
          new THREE.Vector3(0, legHeight * 0.52, -0.015),
          new THREE.Vector3(0, 0.0, 0.015),
        ]);

    const legGeo = this.createOrganicSpineLoft(curve, 24, 20, (t) => {
      // t=0 is top thigh/shoulder, t=1 is bottom hoof sole
      let r: number;
      if (t < 0.55) {
        // Taper from plump thigh down to slender ankle
        r = baseRadius * THREE.MathUtils.lerp(isBack ? 1.24 : 1.02, 0.78, t / 0.55);
      } else {
        // Flare gracefully from ankle to cute wide hoof
        const u = (t - 0.55) / 0.45;
        r = baseRadius * THREE.MathUtils.lerp(0.78, 1.18, Math.pow(u, 0.85));
      }
      return { rx: r * 0.94, ry: r };
    });

    const legMesh = new THREE.Mesh(legGeo, coatMat);
    legMesh.castShadow = true;
    legMesh.receiveShadow = true;
    group.add(legMesh);

    // Rounded hoof cap at bottom
    const hoofCapGeo = new THREE.CylinderGeometry(
      baseRadius * 1.12,
      baseRadius * 1.19,
      legHeight * 0.14,
      20
    );
    hoofCapGeo.translate(0, legHeight * 0.07, 0.012);
    const hoofMesh = new THREE.Mesh(hoofCapGeo, hoofMat);
    group.add(hoofMesh);

    // Optional legwear
    if (config.accessories?.legwear && config.accessories.legwear !== 'none') {
      const sockMat = createAnimeVectorMaterial(
        config.accessories.legwear === 'golden_shoes'
          ? '#ffd166'
          : config.accessories.accentColor || '#ff85c0',
        this.gradientMap,
        { outlineThickness: 0.0035 }
      );
      const sockStart = THREE.MathUtils.clamp(
        1 - 0.52 * (config.accessories.legwearScale ?? 1),
        0.12,
        0.85
      );
      const sockGeo = this.createOrganicSpineLoft(curve, 16, 18, (t) => {
        if (t < sockStart) return { rx: 0.001, ry: 0.001 };
        const u = (t - sockStart) / (1 - sockStart);
        const r = baseRadius * THREE.MathUtils.lerp(0.82, 1.22, Math.pow(u, 0.85));
        return { rx: r * 0.96, ry: r * 1.02 };
      });
      const sockMesh = new THREE.Mesh(sockGeo, sockMat);
      const wearPivot = new THREE.Group();
      wearPivot.name = 'Accessory_legwear';
      wearPivot.add(sockMesh);
      this.stampAccessoryPose(wearPivot, config.accessories.legwearPose);
      group.add(wearPivot);
    }

    return group;
  }

  private createLeafEar(
    earStyle: 'equine' | 'bat_tufted' | 'kirin_fluffy',
    coatMat: THREE.Material,
    innerMat: THREE.Material,
    side: 1 | -1
  ): THREE.Group {
    const earGroup = new THREE.Group();
    earGroup.position.set(side * 0.175, 0.175, -0.02);
    earGroup.rotation.set(-0.18, side * 0.32, side * -0.26);

    const earCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.02, 0.09, -0.01),
      new THREE.Vector3(side * 0.03, 0.19, 0.01),
      new THREE.Vector3(side * 0.015, earStyle === 'bat_tufted' ? 0.26 : 0.22, 0.02),
    ]);

    const outerGeo = this.createOrganicSpineLoft(earCurve, 16, 16, (t) => {
      const env = Math.sin(t * Math.PI) * (1 - 0.25 * t);
      return { rx: 0.072 * env, ry: 0.042 * env };
    });
    const outerMesh = new THREE.Mesh(outerGeo, coatMat);
    outerMesh.castShadow = true;
    earGroup.add(outerMesh);

    const innerGeo = this.createOrganicSpineLoft(earCurve, 14, 12, (t) => {
      const env = Math.sin(t * Math.PI) * 0.65;
      return { rx: 0.055 * env, ry: 0.025 * env };
    });
    innerGeo.translate(0, 0, 0.018);
    earGroup.add(new THREE.Mesh(innerGeo, innerMat));

    return earGroup;
  }

  private createHorn(
    hornStyle: 'spiral' | 'kirin_antler' | 'none',
    hornLengthScale: number,
    coatMat: THREE.Material,
    secondaryMat: THREE.Material,
    glowColor: string,
    glowActive: boolean
  ): THREE.Group {
    const group = new THREE.Group();
    const len = 0.25 * hornLengthScale;

    if (hornStyle === 'kirin_antler') {
      const mainCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(0, len * 0.45, -0.03),
        new THREE.Vector3(0, len * 0.9, 0.04),
        new THREE.Vector3(0, len * 1.15, 0.08),
      ]);
      const mainGeo = new THREE.TubeGeometry(mainCurve, 20, 0.028, 12, false);
      group.add(new THREE.Mesh(mainGeo, secondaryMat));
      return group;
    }

    // Rounded tip spiral Unicorn horn
    const hornCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, len * 0.5, 0),
      new THREE.Vector3(0, len, 0),
    ]);
    const hornGeo = this.createOrganicSpineLoft(hornCurve, 24, 20, (t) => {
      const r = 0.048 * Math.pow(1 - t * 0.92, 0.78);
      const ridge = 1.0 + 0.08 * Math.sin(t * Math.PI * 8) * (1 - t);
      return { rx: r * ridge, ry: r * ridge };
    });
    const hornMesh = new THREE.Mesh(hornGeo, coatMat);
    group.add(hornMesh);

    if (glowActive) {
      const auraGeo = hornGeo.clone();
      auraGeo.scale(1.28, 1.05, 1.28);
      const auraMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(glowColor),
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
      });
      group.add(new THREE.Mesh(auraGeo, auraMat));
    }

    return group;
  }

  private createShowWing(
    wingStyle: 'feathered' | 'bat' | 'none',
    wingSpan: number,
    wingFold: number,
    coatMat: THREE.Material,
    secondaryMat: THREE.Material,
    side: 1 | -1
  ): THREE.Group {
    const wingPivot = new THREE.Group();
    wingPivot.position.set(side * 0.165, 0.02, 0);

    const openYaw = side * 0.22;
    const foldedYaw = side * 1.42;
    const openRoll = side * 0.28;
    const foldedRoll = side * -0.35;

    wingPivot.rotation.set(
      -0.12 * wingFold,
      THREE.MathUtils.lerp(openYaw, foldedYaw, wingFold),
      THREE.MathUtils.lerp(openRoll, foldedRoll, wingFold)
    );

    const wingGroup = new THREE.Group();
    wingGroup.scale.setScalar(wingSpan);
    wingPivot.add(wingGroup);

    if (wingStyle === 'bat') {
      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.quadraticCurveTo(0.26, 0.24, 0.54, 0.14);
      shape.quadraticCurveTo(0.42, -0.06, 0.34, -0.16);
      shape.quadraticCurveTo(0.22, -0.06, 0.16, -0.18);
      shape.quadraticCurveTo(0.06, -0.08, 0, -0.06);
      const webGeo = new THREE.ExtrudeGeometry(shape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.005,
      });
      if (side === -1) webGeo.scale(-1, 1, 1);
      wingGroup.add(new THREE.Mesh(webGeo, secondaryMat));
      return wingPivot;
    }

    // Authentic MLP G4 rounded overlapping feather silhouette
    const wingOutline = new THREE.Shape();
    wingOutline.moveTo(0, -0.04);
    wingOutline.bezierCurveTo(0.08, 0.14, 0.28, 0.22, 0.46, 0.16);
    wingOutline.bezierCurveTo(0.52, 0.12, 0.48, 0.03, 0.38, 0.02);
    wingOutline.bezierCurveTo(0.44, -0.01, 0.41, -0.08, 0.31, -0.07);
    wingOutline.bezierCurveTo(0.35, -0.1, 0.31, -0.16, 0.21, -0.14);
    wingOutline.bezierCurveTo(0.14, -0.16, 0.05, -0.11, 0, -0.04);

    const extrudeGeo = new THREE.ExtrudeGeometry(wingOutline, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.014,
      bevelSize: 0.012,
      bevelSegments: 5,
    });
    if (side === -1) extrudeGeo.scale(-1, 1, 1);
    const wingMesh = new THREE.Mesh(extrudeGeo, coatMat);
    wingMesh.castShadow = true;
    wingGroup.add(wingMesh);

    return wingPivot;
  }

  /**
   * Builds accessory meshes.
   */
  private buildAccessories(
    config: PonyCharacterConfig,
    headGroup: THREE.Group,
    torsoY: number,
    torsoRadius: number,
    torsoLen: number
  ): THREE.Group {
    const rootAcc = new THREE.Group();
    rootAcc.name = 'AccessoriesGroup';
    const acc = config.accessories || {
      headwear: 'none',
      eyewear: 'none',
      neckwear: 'none',
      legwear: 'none',
      accentColor: '#ffbe0b',
    };

    const goldMat = createAnimeVectorMaterial('#ffd166', this.gradientMap);
    const gemMat = createAnimeVectorMaterial('#ff4da6', this.gradientMap);
    const accentMat = createAnimeVectorMaterial(
      acc.accentColor || '#ff5d8f',
      this.gradientMap
    );
    const darkMat = createAnimeVectorMaterial('#2b2d42', this.gradientMap);

    let headItem: THREE.Group | null = null;
    let eyeItem: THREE.Group | null = null;

    // 1. Headwear attached to HeadGroup
    if (acc.headwear === 'princess_tiara') {
      const tiaraGroup = new THREE.Group();
      tiaraGroup.position.set(0, 0.255, 0.08);
      tiaraGroup.rotation.x = 0.22;

      const bandGeo = new THREE.TorusGeometry(0.12, 0.014, 12, 32, Math.PI * 1.1);
      bandGeo.rotateX(Math.PI / 2);
      bandGeo.rotateZ(-Math.PI * 0.05);
      tiaraGroup.add(new THREE.Mesh(bandGeo, goldMat));

      const peakGeo = new THREE.ConeGeometry(0.045, 0.11, 4);
      peakGeo.translate(0, 0.055, 0.12);
      tiaraGroup.add(new THREE.Mesh(peakGeo, goldMat));

      const starGem = new THREE.OctahedronGeometry(0.028, 0);
      starGem.translate(0, 0.05, 0.145);
      tiaraGroup.add(new THREE.Mesh(starGem, gemMat));
      headItem = tiaraGroup;
    } else if (acc.headwear === 'hair_bow') {
      const bowGroup = new THREE.Group();
      bowGroup.position.set(0, 0.26, -0.06);
      const leftLoop = new THREE.ConeGeometry(0.075, 0.14, 16);
      leftLoop.rotateZ(Math.PI / 2);
      leftLoop.scale(1, 1, 0.45);
      leftLoop.translate(-0.065, 0.02, 0);
      const rightLoop = leftLoop.clone().scale(-1, 1, 1);
      const knot = new THREE.SphereGeometry(0.032, 16, 16);
      knot.translate(0, 0.02, 0);
      bowGroup.add(
        new THREE.Mesh(leftLoop, accentMat),
        new THREE.Mesh(rightLoop, accentMat),
        new THREE.Mesh(knot, accentMat)
      );
      headItem = bowGroup;
    } else if (acc.headwear === 'cowboy_hat') {
      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, 0.24, -0.02);
      hatGroup.rotation.x = -0.15;
      const hatMat = createAnimeVectorMaterial('#d48c46', this.gradientMap);
      const brimGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.018, 32);
      brimGeo.scale(0.92, 1.0, 1.08);
      const crownGeo = new THREE.CylinderGeometry(0.15, 0.19, 0.14, 24);
      crownGeo.translate(0, 0.07, 0);
      hatGroup.add(new THREE.Mesh(brimGeo, hatMat), new THREE.Mesh(crownGeo, hatMat));
      headItem = hatGroup;
    } else if (acc.headwear === 'magical_witch_hat') {
      const hatGroup = new THREE.Group();
      hatGroup.position.set(0, 0.25, -0.01);
      hatGroup.rotation.x = -0.18;
      const brimGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.015, 32);
      const coneGeo = new THREE.ConeGeometry(0.18, 0.32, 24);
      coneGeo.translate(0, 0.16, 0);
      hatGroup.add(
        new THREE.Mesh(brimGeo, accentMat),
        new THREE.Mesh(coneGeo, accentMat)
      );
      headItem = hatGroup;
    }

    // 2. Eyewear attached to HeadGroup
    if (acc.eyewear === 'round_glasses' || acc.eyewear === 'wonderbolt_goggles') {
      const glassesGroup = new THREE.Group();
      glassesGroup.position.set(0, 0.02, 0.255);
      const frameMat = acc.eyewear === 'wonderbolt_goggles' ? goldMat : darkMat;

      const leftRim = new THREE.TorusGeometry(0.088, 0.009, 12, 32);
      leftRim.translate(-0.105, 0, 0);
      leftRim.rotateY(-0.28);
      const rightRim = new THREE.TorusGeometry(0.088, 0.009, 12, 32);
      rightRim.translate(0.105, 0, 0);
      rightRim.rotateY(0.28);
      const bridge = new THREE.CylinderGeometry(0.007, 0.007, 0.06, 8);
      bridge.rotateZ(Math.PI / 2);
      bridge.translate(0, 0.02, 0.02);

      glassesGroup.add(
        new THREE.Mesh(leftRim, frameMat),
        new THREE.Mesh(rightRim, frameMat),
        new THREE.Mesh(bridge, frameMat)
      );
      eyeItem = glassesGroup;
    } else if (acc.eyewear === 'star_shades') {
      const shadesGroup = new THREE.Group();
      shadesGroup.position.set(0, 0.03, 0.26);
      const starGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.012, 5);
      starGeo.rotateX(Math.PI / 2);
      const leftStar = starGeo.clone().translate(-0.11, 0, 0);
      const rightStar = starGeo.clone().translate(0.11, 0, 0);
      shadesGroup.add(
        new THREE.Mesh(leftStar, accentMat),
        new THREE.Mesh(rightStar, accentMat)
      );
      eyeItem = shadesGroup;
    }

    if (headItem) {
      headItem.name = 'Accessory_headwear';
      headItem.scale.setScalar(acc.headwearScale ?? 1);
      this.stampAccessoryPose(headItem, acc.headwearPose);
      headGroup.add(headItem);
    }
    if (eyeItem) {
      eyeItem.name = 'Accessory_eyewear';
      eyeItem.scale.setScalar(acc.eyewearScale ?? 1);
      this.stampAccessoryPose(eyeItem, acc.eyewearPose);
      headGroup.add(eyeItem);
    }

    // 3. Neckwear, built around a pivot at the neck base so it scales in place
    const neckGroup = new THREE.Group();
    neckGroup.position.set(0, torsoY + torsoRadius * 0.6, torsoLen * 0.43);
    if (acc.neckwear === 'royal_peytral') {
      const peytralGeo = new THREE.TorusGeometry(torsoRadius * 0.86, 0.026, 14, 36);
      peytralGeo.rotateX(Math.PI * 0.36);
      peytralGeo.translate(0, -torsoRadius * 0.05, -torsoLen * 0.01);
      neckGroup.add(new THREE.Mesh(peytralGeo, goldMat));

      const centerGem = new THREE.OctahedronGeometry(0.042, 0);
      centerGem.translate(0, -torsoRadius * 0.25, -torsoLen * 0.01 + torsoRadius * 0.85);
      neckGroup.add(new THREE.Mesh(centerGem, gemMat));
    } else if (acc.neckwear === 'cozy_scarf') {
      this.buildCozyScarf(neckGroup, accentMat, torsoRadius);
    } else if (acc.neckwear === 'bowtie_collar') {
      const bowGeo = new THREE.TorusGeometry(torsoRadius * 0.78, 0.022, 16, 32);
      bowGeo.rotateX(Math.PI * 0.42);
      bowGeo.translate(0, torsoRadius * 0.08, torsoLen * 0.01);
      neckGroup.add(new THREE.Mesh(bowGeo, accentMat));
    }
    if (acc.neckwear !== 'none') {
      neckGroup.name = 'Accessory_neckwear';
      neckGroup.scale.setScalar(acc.neckwearScale ?? 1);
      this.stampAccessoryPose(neckGroup, acc.neckwearPose);
    }
    rootAcc.add(neckGroup);

    return rootAcc;
  }

  /** Remembers the authored placement, then adds the user's offset and local rotation. */
  private stampAccessoryPose(group: THREE.Object3D, pose?: AccessoryPose): void {
    group.userData.accBasePosition = group.position.clone();
    group.userData.accBaseQuaternion = group.quaternion.clone();
    if (!pose) return;
    group.position.x += pose.x;
    group.position.y += pose.y;
    group.position.z += pose.z;
    group.quaternion.multiply(
      new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rx, pose.ry, pose.rz, 'XYZ'))
    );
  }

  /** Wrapped neck band plus two fringed tails hanging from one side. */
  private buildCozyScarf(
    neckGroup: THREE.Group,
    material: THREE.Material,
    torsoRadius: number
  ): void {
    const wrapR = torsoRadius * 0.72;
    const tilt = Math.PI * 0.56;
    const wrap = new THREE.TorusGeometry(wrapR, 0.042, 12, 40);
    wrap.rotateX(tilt);
    wrap.translate(0, 0.015, 0.01);
    neckGroup.add(new THREE.Mesh(wrap, material));

    // Both tails leave the band on the pony's right (-x) and hang down and out,
    // one in front of the other, like a scarf thrown over one shoulder.
    const phi = -0.5;
    const start = new THREE.Vector3(
      wrapR * Math.sin(phi),
      wrapR * Math.cos(phi) * Math.cos(tilt) + 0.015,
      wrapR * Math.cos(phi) * Math.sin(tilt) + 0.01
    );

    const hang = (dx: number, drop: number, outward: number, lift: number): void => {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(start.x + dx, start.y - 0.01, start.z + 0.025 + lift),
        new THREE.Vector3(
          start.x + dx - outward * 0.4,
          start.y - drop * 0.45,
          start.z + 0.075 + lift
        ),
        new THREE.Vector3(start.x + dx - outward, start.y - drop, start.z + 0.06 + lift),
      ]);
      const width = 0.074;
      neckGroup.add(new THREE.Mesh(this.scarfRibbonGeometry(curve, width, 0.022), material));

      const end = curve.getPoint(1);
      const tangent = curve.getTangent(1).normalize();
      const side = new THREE.Vector3(1, 0, 0).addScaledVector(tangent, -tangent.x).normalize();
      const fringeCount = 5;
      const span = width * 1.1 * 0.8;
      for (let k = 0; k < fringeCount; k++) {
        const offset = -span / 2 + (span * k) / (fringeCount - 1);
        const root = end.clone().addScaledVector(side, offset);
        const tip = root.clone().addScaledVector(tangent, 0.032);
        const fringe = new THREE.LineCurve3(root, tip);
        neckGroup.add(new THREE.Mesh(this.scarfRibbonGeometry(fringe, 0.009, 0.008), material));
      }
    };
    hang(0.03, torsoRadius * 1.25, 0.05, 0);
    hang(0, torsoRadius * 1.02, 0.11, 0.018);
  }

  /** Flat scarf tail. Width stays left-right, so the strip does not twist like a path extrude. */
  private scarfRibbonGeometry(
    curve: THREE.Curve<THREE.Vector3>,
    width: number,
    thickness: number
  ): THREE.BufferGeometry {
    const steps = 14;
    const hw = width / 2;
    const ht = thickness / 2;
    const positions: number[] = [];
    const indices: number[] = [];
    const p = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const corner = new THREE.Vector3();
    for (let i = 0; i <= steps; i++) {
      curve.getPoint(i / steps, p);
      curve.getTangent(i / steps, tangent).normalize();
      side.set(1, 0, 0).addScaledVector(tangent, -tangent.x);
      if (side.lengthSq() < 1e-8) side.set(0, 0, 1);
      side.normalize();
      normal.crossVectors(side, tangent).normalize();
      const flare = THREE.MathUtils.lerp(0.92, 1.1, i / steps);
      for (const [sx, sn] of [
        [-hw, -ht],
        [hw, -ht],
        [hw, ht],
        [-hw, ht],
      ] as const) {
        corner.copy(p).addScaledVector(side, sx * flare).addScaledVector(normal, sn);
        positions.push(corner.x, corner.y, corner.z);
      }
      if (i === 0) continue;
      const a = (i - 1) * 4;
      const b = i * 4;
      const edges: Array<[number, number]> = [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ];
      for (const [u, v] of edges) {
        indices.push(a + u, a + v, b + u, b + u, a + v, b + v);
      }
    }
    indices.push(0, 1, 2, 0, 2, 3);
    const e = steps * 4;
    indices.push(e, e + 2, e + 1, e, e + 3, e + 2);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }
}
