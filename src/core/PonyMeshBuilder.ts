import * as THREE from 'three';
import { SPECIES_PRESETS } from '../data/mlpLorePresets';
import {
  AccessoryPose,
  BodyProportions,
  MouthExpression,
  PonyCharacterConfig,
} from '../types/pony';
import { createAnimeVectorMaterial } from './AnimeShaderUtils';
import {
  Sdf,
  polygonizeSdf,
  sdEllipsoid,
  sdMirrorX,
  sdRoundCone,
  sdScaled,
  sdSmoothIntersect,
  sdSmoothUnion,
  sdSphere,
  traceSdf,
} from './SdfSculpt';

interface Sculpt {
  sdf: Sdf;
  geometry: THREE.BufferGeometry;
}

/** One leg as three joints from shoulder/thigh down to the sole, at x = +x (mirrored for the other side). */
interface LegShape {
  isBack: boolean;
  x: number;
  points: Array<{ y: number; z: number; r: number }>;
}

/** Rig measurements in root space, meters. */
interface BodyFrame {
  heightScale: number;
  legHeight: number;
  torsoY: number;
  torsoLen: number;
  torsoRadius: number;
  headScale: number;
  headCenter: THREE.Vector3;
  neckBase: THREE.Vector3;
  neckTop: THREE.Vector3;
  neckBaseRadius: number;
  neckTopRadius: number;
  legs: LegShape[];
}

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
  private bodyCache = new Map<string, Sculpt>();
  private headCache = new Map<string, Sculpt>();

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

    // 1. Proportions: big head on a short neck, compact body, sturdy legs.
    const frame = this.measureBody(p);
    const { legHeight, torsoY, torsoLen, torsoRadius, headScale } = frame;

    // 2. Body, neck and legs are one blended surface, so nothing meets at a seam.
    const body = this.getBodySculpt(frame);
    const bodyMesh = new THREE.Mesh(body.geometry, coatMat);
    bodyMesh.name = 'PonyBodyFlankMesh';
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    rootGroup.add(bodyMesh);

    // 3. Hooves and legwear sit over the leg ends.
    const legGroup = new THREE.Group();
    legGroup.name = 'PonyLegsGroup';
    for (const leg of frame.legs) {
      for (const side of [1, -1] as const) {
        const legEnd = this.createHoofAndLegwear(frame, leg, hoofMat, config);
        legEnd.name = `${leg.isBack ? 'Back' : 'Front'}${side === 1 ? 'Right' : 'Left'}Leg`;
        legEnd.position.x = side * leg.x;
        legGroup.add(legEnd);
      }
    }
    rootGroup.add(legGroup);

    // 4. Head: round cranium with a short muzzle blended in.
    const headGroup = new THREE.Group();
    headGroup.name = 'PonyHeadGroup';
    headGroup.position.copy(frame.headCenter);
    headGroup.scale.setScalar(headScale);
    rootGroup.add(headGroup);

    const head = this.getHeadSculpt(p.muzzleLength, p.muzzleSquareness);
    const headMesh = new THREE.Mesh(head.geometry, coatMat);
    headMesh.name = 'PonyHeadMesh';
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    // Lets eyes, mouth and blush find the surface without ray-casting thousands of triangles.
    headMesh.userData.traceSurface = (origin: THREE.Vector3, dir: THREE.Vector3) =>
      traceSdf(head.sdf, origin, dir);
    headGroup.add(headMesh);

    headGroup.add(this.buildMouth(head.sdf, config.mouthExpression ?? 'smile'));
    if (config.blush) {
      headGroup.add(this.buildBlush(head.sdf));
    }

    // Curved leaf-shaped MLP Ears (placed higher and tilted expressively)
    const rightEar = this.createLeafEar(speciesMeta.earStyle, coatMat, secondaryCoatMat, 1);
    const leftEar = this.createLeafEar(speciesMeta.earStyle, coatMat, secondaryCoatMat, -1);
    headGroup.add(rightEar, leftEar);

    // 5. Large Front-Facing Anime Eye Anchors (Angled at 24 deg so both eyes look huge & expressive from front-3/4 view!)
    const rightEyeAnchor = new THREE.Group();
    rightEyeAnchor.name = 'RightEyeAnchor';
    rightEyeAnchor.position.set(0.137, 0.018, 0.223);
    rightEyeAnchor.rotation.set(-0.04, 0.55, 0);
    headGroup.add(rightEyeAnchor);

    const leftEyeAnchor = new THREE.Group();
    leftEyeAnchor.name = 'LeftEyeAnchor';
    leftEyeAnchor.position.set(-0.137, 0.018, 0.223);
    leftEyeAnchor.rotation.set(-0.04, -0.55, 0);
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
    const accessoriesGroup = this.buildAccessories(config, headGroup, frame, body.sdf);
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
  private buildMouth(headGeo: Sdf, expression: MouthExpression): THREE.Group {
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
  private buildBlush(headSdf: Sdf): THREE.Group {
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
        const hit = traceSdf(headSdf, origin, dir);
        if (hit) pos.setZ(i, hit.applyMatrix4(inv).z + 0.003);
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
  private projectOntoFront(headSdf: Sdf, x: number, y: number, lift: number): THREE.Vector3 {
    const hit = traceSdf(headSdf, new THREE.Vector3(x, y, 0.8), new THREE.Vector3(0, 0, -1));
    return hit ? hit.setZ(hit.z + lift) : new THREE.Vector3(x, y, 0.3);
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

  /** Key lengths and joint positions shared by the body surface, hooves and accessories. */
  private measureBody(p: BodyProportions): BodyFrame {
    const hs = p.heightScale;
    const legHeight = 0.62 * p.legLength * hs;
    const torsoRadius = 0.215 * p.torsoThickness * hs;
    const torsoY = legHeight + 0.14 * p.torsoThickness * hs;
    const torsoLen = 0.56 * p.torsoLength * hs;
    const neckLen = 0.3 * p.neckLength * hs;
    const headScale = 1.1 * p.headScale * hs;
    const legRadius = 0.09 * p.legThickness * hs;

    const headCenter = new THREE.Vector3(
      0,
      torsoY + torsoRadius * 0.78 + neckLen * 0.92 + 0.14 * headScale,
      torsoLen * 0.5 + 0.06 * p.neckLength * hs
    );
    const neckBase = new THREE.Vector3(0, torsoY + torsoRadius * 0.4, torsoLen * 0.3);
    const neckTop = new THREE.Vector3(
      0,
      headCenter.y - 0.17 * headScale,
      headCenter.z - 0.05 * headScale
    );

    const hipX = Math.max(torsoRadius * 0.56, legRadius * 1.22);
    const frontZ = torsoLen * 0.36;
    const backZ = -torsoLen * 0.44;
    const legs: LegShape[] = [
      {
        isBack: false,
        x: hipX,
        points: [
          { y: torsoY - torsoRadius * 0.1, z: frontZ, r: legRadius * 1.18 },
          { y: legHeight * 0.48, z: frontZ - 0.012 * hs, r: legRadius * 0.9 },
          { y: 0, z: frontZ + 0.004 * hs, r: legRadius * 1.1 },
        ],
      },
      {
        isBack: true,
        x: hipX * 1.04,
        points: [
          { y: torsoY - torsoRadius * 0.12, z: backZ + 0.06 * hs, r: legRadius * 1.6 },
          { y: legHeight * 0.5, z: backZ - 0.038 * hs, r: legRadius * 0.94 },
          { y: 0, z: backZ - 0.004 * hs, r: legRadius * 1.1 },
        ],
      },
    ];

    return {
      heightScale: hs,
      legHeight,
      torsoY,
      torsoLen,
      torsoRadius,
      headScale,
      headCenter,
      neckBase,
      neckTop,
      neckBaseRadius: torsoRadius * 0.6,
      neckTopRadius: torsoRadius * 0.46,
      legs,
    };
  }

  private getBodySculpt(f: BodyFrame): Sculpt {
    const key = JSON.stringify([
      f.heightScale,
      f.legHeight,
      f.torsoY,
      f.torsoLen,
      f.torsoRadius,
      f.headScale,
      f.headCenter.y,
      f.headCenter.z,
      f.legs[0].points[0].r,
    ]);
    const cached = this.bodyCache.get(key);
    if (cached) return cached;

    const hs = f.heightScale;
    const R = f.torsoRadius;
    const L = f.torsoLen;
    const Y = f.torsoY;

    // Torso: round rump, slightly slimmer barrel, round chest. The dip between them is the back.
    const rump = sdEllipsoid(0, Y + 0.012 * hs, -L * 0.36, R * 0.96, R * 1.0, R * 1.02);
    const barrel = sdScaled(
      sdRoundCone(0, Y - 0.006 * hs, -L * 0.3, 0, Y - 0.002 * hs, L * 0.26, R * 0.86, R * 0.86),
      0,
      Y,
      0,
      0.96,
      1,
      1
    );
    const chest = sdEllipsoid(0, Y + 0.006 * hs, L * 0.32, R * 0.9, R * 0.95, R * 0.92);
    let shape = sdSmoothUnion(sdSmoothUnion(rump, barrel, 0.07 * hs), chest, 0.07 * hs);

    const neck = sdRoundCone(
      0,
      f.neckBase.y,
      f.neckBase.z,
      0,
      f.neckTop.y,
      f.neckTop.z,
      f.neckBaseRadius,
      f.neckTopRadius
    );
    shape = sdSmoothUnion(shape, neck, 0.1 * hs);

    const legShapes = f.legs.map((leg) => {
      const [a, b, c] = leg.points;
      const upper = sdRoundCone(leg.x, a.y, a.z, leg.x, b.y, b.z, a.r, b.r);
      const lower = sdRoundCone(leg.x, b.y, b.z, leg.x, c.y, c.z, b.r, c.r);
      return sdSmoothUnion(upper, lower, 0.03 * hs);
    });
    const legPair = sdMirrorX((x, y, z) => Math.min(legShapes[0](x, y, z), legShapes[1](x, y, z)));
    shape = sdSmoothUnion(shape, legPair, 0.07 * hs);

    // Flat soles on the ground.
    const sdf = sdSmoothIntersect(shape, (_x, y) => 0.002 - y, 0.012 * hs);

    const legReach = f.legs[1].x + f.legs[1].points[0].r;
    const halfWidth = Math.max(R * 1.05, legReach) + 0.05;
    const min = new THREE.Vector3(-halfWidth, -0.03, -L * 0.36 - R * 1.02 - 0.06);
    const max = new THREE.Vector3(
      halfWidth,
      f.neckTop.y + f.neckTopRadius + 0.04,
      Math.max(L * 0.32 + R * 0.92, f.neckTop.z + f.neckTopRadius) + 0.06
    );
    const sculpt: Sculpt = { sdf, geometry: polygonizeSdf(sdf, min, max, 0.011 * Math.max(hs, 0.8)) };
    this.remember(this.bodyCache, key, sculpt);
    return sculpt;
  }

  /**
   * Head in head-local units: a 0.275 sphere (the mane is authored on it) with a short,
   * slightly upturned muzzle blended into the lower face.
   */
  private getHeadSculpt(muzzleLength: number, muzzleSquareness: number): Sculpt {
    const key = `${muzzleLength.toFixed(3)}|${muzzleSquareness.toFixed(3)}`;
    const cached = this.headCache.get(key);
    if (cached) return cached;

    const tipR = 0.082 + 0.02 * muzzleSquareness;
    const tipZ = 0.318 + 0.045 * muzzleLength;
    const cranium = sdSphere(0, 0, 0, 0.275);
    const muzzle = sdScaled(
      sdRoundCone(0, -0.118, 0.13, 0, -0.1, tipZ - tipR, 0.138, tipR),
      0,
      -0.105,
      0.13,
      1.12 + 0.14 * muzzleSquareness,
      0.82,
      1
    );
    const sdf = sdSmoothUnion(cranium, muzzle, 0.055);
    const sculpt: Sculpt = {
      sdf,
      geometry: polygonizeSdf(
        sdf,
        new THREE.Vector3(-0.31, -0.31, -0.31),
        new THREE.Vector3(0.31, 0.31, tipZ + 0.05),
        0.009
      ),
    };
    this.remember(this.headCache, key, sculpt);
    return sculpt;
  }

  private remember(cache: Map<string, Sculpt>, key: string, sculpt: Sculpt): void {
    cache.set(key, sculpt);
    if (cache.size <= 12) return;
    // Oldest entry may still be on stage; its buffers are simply re-uploaded if reused.
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }

  /** Leg centre line (z) and radius at a height, matching the body surface. */
  private legAt(leg: LegShape, y: number): { z: number; r: number } {
    const [a, b, c] = leg.points;
    const [hi, lo] = y >= b.y ? [a, b] : [b, c];
    const t = THREE.MathUtils.clamp((hi.y - y) / (hi.y - lo.y), 0, 1);
    return { z: THREE.MathUtils.lerp(hi.z, lo.z, t), r: THREE.MathUtils.lerp(hi.r, lo.r, t) };
  }

  /** Hoof flush with the leg (no ring), plus the optional sock or shoe. Built at x = 0. */
  private createHoofAndLegwear(
    f: BodyFrame,
    leg: LegShape,
    hoofMat: THREE.Material,
    config: PonyCharacterConfig
  ): THREE.Group {
    const group = new THREE.Group();
    const hs = f.heightScale;

    const hoofHeight = 0.085 * hs;
    const sole = this.legAt(leg, 0);
    const rim = this.legAt(leg, hoofHeight);
    const grow = (r: number) => r * 1.012 + 0.0016 * hs;
    // Same colour as the coat: the leg already ends in a flat sole, nothing to add.
    const coatLike = config.hoofColor.toLowerCase() === config.coatColor.toLowerCase();
    const profile = [
      new THREE.Vector2(1e-4, 0),
      new THREE.Vector2(grow(sole.r) - 0.008 * hs, 0),
      new THREE.Vector2(grow(sole.r), 0.008 * hs),
      new THREE.Vector2(grow(this.legAt(leg, hoofHeight * 0.5).r), hoofHeight * 0.5),
      new THREE.Vector2(grow(rim.r), hoofHeight),
      new THREE.Vector2(rim.r * 0.8, hoofHeight + 0.002 * hs),
    ];
    const hoofGeo = new THREE.LatheGeometry(profile, 28);
    // Lean the hoof along the leg's centre line.
    const lean = (rim.z - sole.z) / hoofHeight;
    const hoofPos = hoofGeo.attributes.position;
    for (let i = 0; i < hoofPos.count; i++) {
      hoofPos.setZ(i, hoofPos.getZ(i) + sole.z + lean * hoofPos.getY(i));
    }
    hoofGeo.computeVertexNormals();
    const hoofMesh = new THREE.Mesh(hoofGeo, hoofMat);
    hoofMesh.castShadow = true;
    if (!coatLike) group.add(hoofMesh);

    const legwear = config.accessories?.legwear;
    if (legwear && legwear !== 'none') {
      const sockMat = createAnimeVectorMaterial(
        legwear === 'golden_shoes' ? '#ffd166' : config.accessories.accentColor || '#ff85c0',
        this.gradientMap,
        { outlineThickness: 0.0035 }
      );
      const reach = THREE.MathUtils.clamp(0.52 * (config.accessories.legwearScale ?? 1), 0.15, 0.88);
      const topY = f.legHeight * reach;
      const steps = 12;
      const path: THREE.Vector3[] = [];
      for (let i = 0; i <= steps; i++) {
        const y = topY * (1 - i / steps);
        path.push(new THREE.Vector3(0, y, this.legAt(leg, y).z));
      }
      const curve = new THREE.CatmullRomCurve3(path);
      const sockGeo = this.createOrganicSpineLoft(curve, 24, 22, (t) => {
        const r = this.legAt(leg, topY * (1 - t)).r * 1.06 + 0.006 * hs;
        // First ring tucks into the leg so the top edge is closed; then a small rolled cuff.
        if (t < 1e-3) return { rx: r * 0.82, ry: r * 0.82 };
        const cuff = t < 0.13 ? 1 + 0.05 * Math.sin((t / 0.13) * Math.PI) : 1;
        return { rx: r * cuff, ry: r * cuff };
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

    const tall = earStyle === 'bat_tufted' ? 0.29 : 0.245;
    const earCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(side * 0.018, tall * 0.4, -0.008),
      new THREE.Vector3(side * 0.03, tall * 0.8, 0.006),
      new THREE.Vector3(side * 0.022, tall, 0.018),
    ]);

    // Leaf outline: widest a third of the way up, then a clean taper to a soft point.
    const leaf = (t: number): number => {
      if (t < 0.34) return 0.62 + 0.38 * Math.sin((t / 0.34) * (Math.PI / 2));
      return Math.max(0.03, 1 - Math.pow((t - 0.34) / 0.66, 1.7));
    };
    const halfWidth = 0.078;
    const halfDepth = 0.036;

    const outerGeo = this.createOrganicSpineLoft(earCurve, 22, 18, (t) => ({
      rx: halfWidth * leaf(t),
      ry: halfDepth * leaf(t),
    }));
    const outerMesh = new THREE.Mesh(outerGeo, coatMat);
    outerMesh.castShadow = true;
    earGroup.add(outerMesh);

    // Inner ear: a thin leaf lying on the front face, so it reads as one clean inset shape.
    const innerFrom = 0.14;
    const innerTo = 0.86;
    const innerPath: THREE.Vector3[] = [];
    for (let i = 0; i <= 8; i++) {
      const t = THREE.MathUtils.lerp(innerFrom, innerTo, i / 8);
      const p = earCurve.getPointAt(t);
      p.z += halfDepth * leaf(t) * 0.82;
      innerPath.push(p);
    }
    const innerCurve = new THREE.CatmullRomCurve3(innerPath);
    const innerGeo = this.createOrganicSpineLoft(innerCurve, 16, 12, (u) => {
      const t = THREE.MathUtils.lerp(innerFrom, innerTo, u);
      const env = Math.pow(Math.sin(u * Math.PI), 0.6);
      return { rx: halfWidth * leaf(t) * 0.62 * env + 1e-4, ry: 0.009 * env + 1e-4 };
    });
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
      if (side === -1) this.mirrorGeometryX(webGeo);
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
    if (side === -1) this.mirrorGeometryX(extrudeGeo);
    const wingMesh = new THREE.Mesh(extrudeGeo, coatMat);
    wingMesh.castShadow = true;
    wingGroup.add(wingMesh);

    return wingPivot;
  }

  /** Mirrors across x and re-winds the triangles, so the mirrored copy is not inside-out. */
  private mirrorGeometryX(geo: THREE.BufferGeometry): THREE.BufferGeometry {
    geo.scale(-1, 1, 1);
    const index = geo.index;
    if (index) {
      for (let i = 0; i < index.count; i += 3) {
        const b = index.getX(i + 1);
        index.setX(i + 1, index.getX(i + 2));
        index.setX(i + 2, b);
      }
      index.needsUpdate = true;
    } else {
      for (const name of Object.keys(geo.attributes)) {
        const attr = geo.attributes[name] as THREE.BufferAttribute;
        const tmp = new Array<number>(attr.itemSize);
        for (let i = 0; i < attr.count; i += 3) {
          for (let k = 0; k < attr.itemSize; k++) {
            tmp[k] = attr.getComponent(i + 1, k);
            attr.setComponent(i + 1, k, attr.getComponent(i + 2, k));
            attr.setComponent(i + 2, k, tmp[k]);
          }
        }
        attr.needsUpdate = true;
      }
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Builds accessory meshes.
   */
  private buildAccessories(
    config: PonyCharacterConfig,
    headGroup: THREE.Group,
    frame: BodyFrame,
    bodySdf: Sdf
  ): THREE.Group {
    const torsoRadius = frame.torsoRadius;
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
      const rightLoop = this.mirrorGeometryX(leftLoop.clone());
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
    // Lenses sit in front of each eye and turn with it (eyes face ±EYE_YAW off centre).
    const eyewearPivot = new THREE.Vector3(0, 0.018, 0.2);
    const lensRadius = acc.eyewear === 'wonderbolt_goggles' ? 0.112 : 0.106;
    const lensOffset = 0.05;
    const placeLens = (geo: THREE.BufferGeometry, side: 1 | -1): THREE.BufferGeometry => {
      geo.rotateY(side * 0.55);
      geo.translate(
        side * (0.137 + Math.sin(0.55) * lensOffset) - eyewearPivot.x,
        0.018 - eyewearPivot.y,
        0.223 + Math.cos(0.55) * lensOffset - eyewearPivot.z
      );
      return geo;
    };
    // Inner edge of a lens, where the bridge attaches.
    const bridgeHalf = 0.137 + Math.sin(0.55) * lensOffset - Math.cos(0.55) * lensRadius;
    const bridgeZ = 0.223 + Math.cos(0.55) * lensOffset + Math.sin(0.55) * lensRadius - eyewearPivot.z;

    if (acc.eyewear === 'round_glasses' || acc.eyewear === 'wonderbolt_goggles') {
      const glassesGroup = new THREE.Group();
      glassesGroup.position.copy(eyewearPivot);
      const goggles = acc.eyewear === 'wonderbolt_goggles';
      const frameMat = goggles ? goldMat : darkMat;
      const tube = goggles ? 0.014 : 0.009;

      for (const side of [1, -1] as const) {
        const rim = placeLens(new THREE.TorusGeometry(lensRadius, tube, 12, 40), side);
        glassesGroup.add(new THREE.Mesh(rim, frameMat));
      }
      const bridge = new THREE.CylinderGeometry(tube * 0.8, tube * 0.8, bridgeHalf * 2 + 0.01, 8);
      bridge.rotateZ(Math.PI / 2);
      bridge.translate(0, 0.02, bridgeZ - 0.004);
      glassesGroup.add(new THREE.Mesh(bridge, frameMat));
      eyeItem = glassesGroup;
    } else if (acc.eyewear === 'star_shades') {
      const shadesGroup = new THREE.Group();
      shadesGroup.position.copy(eyewearPivot);
      const starShape = new THREE.Shape();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 0.118 : 0.058;
        const a = Math.PI / 2 + (i / 10) * Math.PI * 2;
        if (i === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      starShape.closePath();
      for (const side of [1, -1] as const) {
        const star = new THREE.ExtrudeGeometry(starShape, {
          depth: 0.012,
          bevelEnabled: true,
          bevelThickness: 0.004,
          bevelSize: 0.004,
          bevelSegments: 2,
        });
        shadesGroup.add(new THREE.Mesh(placeLens(star, side), accentMat));
      }
      const bridge = new THREE.CylinderGeometry(0.008, 0.008, bridgeHalf * 2 + 0.03, 8);
      bridge.rotateZ(Math.PI / 2);
      bridge.translate(0, 0.02, bridgeZ - 0.006);
      shadesGroup.add(new THREE.Mesh(bridge, accentMat));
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
    // The collar sits a given fraction up the neck, measured against the real body surface.
    const neckAxis = frame.neckTop.clone().sub(frame.neckBase).normalize();
    const collar = (along: number) => {
      const center = frame.neckBase.clone().lerp(frame.neckTop, along);
      const reach = (dir: THREE.Vector3): number => {
        const from = center.clone().addScaledVector(dir, 0.6);
        const hit = traceSdf(bodySdf, from, dir.clone().negate(), 0.6);
        return hit ? hit.distanceTo(center) : torsoRadius * 0.55;
      };
      const front = new THREE.Vector3(1, 0, 0).cross(neckAxis).normalize();
      const sideways = reach(new THREE.Vector3(1, 0, 0));
      const depth = (reach(front) + reach(front.clone().negate())) / 2;
      return { center, radius: (sideways + depth) / 2 };
    };
    // Torus geometry lies in XY; this turns its axis onto the neck axis.
    const tilt = Math.atan2(neckAxis.y, -neckAxis.z);

    const neckGroup = new THREE.Group();
    if (acc.neckwear === 'royal_peytral') {
      const fit = collar(0.22);
      neckGroup.position.copy(fit.center);
      const peytralTilt = tilt - 0.3;
      const ringR = fit.radius + 0.006;
      const peytralGeo = new THREE.TorusGeometry(ringR, 0.026, 14, 40);
      peytralGeo.scale(1, 1, 1.5);
      peytralGeo.rotateX(peytralTilt);
      neckGroup.add(new THREE.Mesh(peytralGeo, goldMat));

      const centerGem = new THREE.OctahedronGeometry(0.042, 0);
      centerGem.scale(1, 1.25, 0.7);
      centerGem.translate(
        0,
        (ringR + 0.012) * Math.cos(peytralTilt),
        (ringR + 0.012) * Math.sin(peytralTilt)
      );
      neckGroup.add(new THREE.Mesh(centerGem, gemMat));
    } else if (acc.neckwear === 'cozy_scarf') {
      const fit = collar(0.5);
      neckGroup.position.copy(fit.center);
      this.buildCozyScarf(neckGroup, accentMat, fit.radius + 0.014, tilt, torsoRadius);
    } else if (acc.neckwear === 'bowtie_collar') {
      const fit = collar(0.5);
      neckGroup.position.copy(fit.center);
      const ringR = fit.radius + 0.004;
      const bandGeo = new THREE.TorusGeometry(ringR, 0.02, 14, 36);
      bandGeo.scale(1, 1, 1.6);
      bandGeo.rotateX(tilt);
      neckGroup.add(new THREE.Mesh(bandGeo, accentMat));

      // The bow itself, at the front of the collar.
      const bow = new THREE.Group();
      const wing = (side: 1 | -1) => {
        // Cone tip at the knot, wide end outwards.
        const geo = new THREE.ConeGeometry(0.05, 0.085, 14);
        geo.rotateZ((side * Math.PI) / 2);
        geo.scale(1, 1, 0.42);
        geo.translate(side * 0.047, 0, 0);
        return new THREE.Mesh(geo, accentMat);
      };
      const knot = new THREE.SphereGeometry(0.02, 14, 12);
      bow.add(wing(-1), wing(1), new THREE.Mesh(knot, accentMat));
      bow.position.set(
        0,
        (ringR + 0.016) * Math.cos(tilt),
        (ringR + 0.016) * Math.sin(tilt)
      );
      neckGroup.add(bow);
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
    wrapR: number,
    tilt: number,
    torsoRadius: number
  ): void {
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
