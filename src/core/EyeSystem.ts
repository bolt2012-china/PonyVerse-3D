import * as THREE from 'three';
import { EyeConfig, PonyCharacterConfig, PonyEyeShape } from '../types/pony';

/** Line colour for lashes, lid lines and brows: a deep plum, softer than black. */
const INK = '#2a1838';

const scratchColor = new THREE.Color();
const scratchHsl = { h: 0, s: 0, l: 0 };

/** The colour with its lightness multiplied by `lightness` and its saturation raised by `saturate`. */
function shade(color: string, lightness: number, saturate: number): string {
  scratchColor.set(color).getHSL(scratchHsl);
  scratchColor.setHSL(
    scratchHsl.h,
    THREE.MathUtils.clamp(scratchHsl.s + saturate, 0, 1),
    THREE.MathUtils.clamp(scratchHsl.l * lightness, 0, 1)
  );
  return `#${scratchColor.getHexString()}`;
}

function withAlpha(color: string, alpha: number): string {
  scratchColor.set(color);
  const r = Math.round(scratchColor.r * 255);
  const g = Math.round(scratchColor.g * 255);
  const b = Math.round(scratchColor.b * 255);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** One cubic curve: start, two control points, end. */
type Cubic = readonly [number, number, number, number, number, number, number, number];

interface EyeOutline {
  /** Upper lid, from the inner corner to the outer corner. */
  upper: Cubic[];
  /** Lower lid, from the outer corner back to the inner corner. */
  lower: Cubic[];
}

/**
 * The six eye silhouettes, in units of the eye's radii around its centre: x grows toward the
 * outer corner, y downward.
 */
const EYE_OUTLINES: Record<PonyEyeShape, EyeOutline> = {
  // Big and round, outer corner a touch higher.
  twilight_round: {
    upper: [[-0.92, 0.08, -0.84, -1.2, 0.9, -1.26, 0.98, -0.06]],
    lower: [[0.98, -0.06, 0.88, 1.14, -0.78, 1.1, -0.92, 0.08]],
  },
  // Upturned almond with a pointed outer corner.
  rarity_glamour: {
    upper: [[-0.92, 0.22, -0.45, -0.85, 0.55, -1.05, 1.12, -0.34]],
    lower: [[1.12, -0.34, 0.78, 0.88, -0.35, 0.92, -0.92, 0.22]],
  },
  // Teardrop whose outer corner droops.
  fluttershy_gentle: {
    upper: [[-0.92, -0.04, -0.45, -1.02, 0.55, -0.65, 1.04, 0.34]],
    lower: [[1.04, 0.34, 0.45, 1.02, -0.65, 0.82, -0.92, -0.04]],
  },
  // Straight slanted upper lid that turns down sharply at the outer end.
  rainbow_sporty: {
    upper: [
      [-0.92, -0.15, -0.55, -0.6, -0.1, -0.84, 0.3, -0.84],
      [0.3, -0.84, 0.733, -0.8, 0.96, -0.537, 0.98, -0.05],
    ],
    lower: [[0.98, -0.05, 0.72, 0.88, -0.62, 0.88, -0.92, -0.15]],
  },
  // Wide rounded square.
  applejack_classic: {
    upper: [[-0.92, 0, -0.92, -1.06, 0.98, -1.04, 0.98, 0]],
    lower: [[0.98, 0, 0.98, 0.98, -0.92, 0.98, -0.92, 0]],
  },
  // Slanted almond with two sharp corners.
  bat_slit: {
    upper: [[-0.92, 0.18, -0.62, -0.66, -0.02, -1.0, 1.12, -0.3]],
    lower: [[1.12, -0.3, 0.86, 0.62, 0.2, 1.0, -0.92, 0.18]],
  },
};

interface LashSpec {
  lid: 'upper' | 'lower';
  /** Where the lash grows, 0–1 along the lid in its drawing direction. */
  at: number;
  /** Direction: 0 points straight up, π/2 straight toward the outer side, π straight down. */
  angle: number;
  /** Length and root width in canvas pixels. */
  length: number;
  width: number;
  /** 0 = straight; toward 1 the lash leaves the lid at a right angle and then bends over. */
  curl: number;
}

function lashes(
  lid: 'upper' | 'lower',
  width: number,
  curl: number,
  list: Array<[at: number, angle: number, length: number]>
): LashSpec[] {
  return list.map(([at, angle, length]) => ({ lid, at, angle, length, width, curl }));
}

const EYE_LASHES: Record<PonyEyeShape, LashSpec[]> = {
  twilight_round: lashes('upper', 18, 0.6, [
    [0.6, 0.35, 40],
    [0.76, 0.75, 46],
    [0.9, 1.15, 42],
  ]),
  rarity_glamour: [
    ...lashes('upper', 16, 0.7, [
      [0.42, 0.1, 44],
      [0.56, 0.4, 50],
      [0.7, 0.7, 56],
      [0.84, 1.0, 60],
      [0.97, 1.3, 62],
    ]),
    ...lashes('lower', 9, 0.3, [
      [0.1, 2.2, 20],
      [0.2, 2.45, 20],
      [0.3, 2.7, 18],
    ]),
  ],
  fluttershy_gentle: lashes('upper', 15, 0.6, [
    [0.8, 1.2, 46],
    [0.9, 1.5, 50],
    [0.99, 1.8, 46],
  ]),
  rainbow_sporty: lashes('upper', 17, 0, [
    [0.5, 0.9, 40],
    [0.72, 1.0, 46],
    [0.92, 1.15, 44],
  ]),
  applejack_classic: lashes('upper', 18, 0, [
    [0.5, 0.0, 32],
    [0.68, 0.4, 32],
    [0.86, 0.8, 32],
  ]),
  bat_slit: lashes('upper', 18, 0.3, [[1.0, 1.0, 54]]),
};

/** Point and tangent on a chain of cubic curves, `t` running 0–1 over the whole chain. */
function pointOnCurves(curves: Cubic[], t: number): { x: number; y: number; tx: number; ty: number } {
  const scaled = THREE.MathUtils.clamp(t, 0, 1) * curves.length;
  const index = Math.min(Math.floor(scaled), curves.length - 1);
  const u = scaled - index;
  const v = 1 - u;
  const [x0, y0, x1, y1, x2, y2, x3, y3] = curves[index];
  return {
    x: v * v * v * x0 + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u * u * u * x3,
    y: v * v * v * y0 + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u * u * u * y3,
    tx: 3 * v * v * (x1 - x0) + 6 * v * u * (x2 - x1) + 3 * u * u * (x3 - x2),
    ty: 3 * v * v * (y1 - y0) + 6 * v * u * (y2 - y1) + 3 * u * u * (y3 - y2),
  };
}

interface EyeExpressionState {
  eye: EyeConfig;
  closed: boolean;
  lidSlant: number;
  brow: 'none' | 'raised' | 'sad' | 'angry';
}

/**
 * Paints the two eyes on canvases and wraps them onto the head.
 * Each eye shape has its own silhouette and lashes (see EYE_OUTLINES and EYE_LASHES); the
 * iris, pupil, catchlights, lids and brows are drawn the same way for all of them.
 */
export class EyeSystem {
  private leftCanvas: HTMLCanvasElement;
  private rightCanvas: HTMLCanvasElement;
  private leftTexture: THREE.CanvasTexture;
  private rightTexture: THREE.CanvasTexture;
  private leftMesh: THREE.Mesh | null = null;
  private rightMesh: THREE.Mesh | null = null;
  private editRingLeft: THREE.Line | null = null;
  private editRingRight: THREE.Line | null = null;

  constructor() {
    this.leftCanvas = document.createElement('canvas');
    this.leftCanvas.width = 512;
    this.leftCanvas.height = 512;
    this.leftTexture = new THREE.CanvasTexture(this.leftCanvas);
    this.leftTexture.colorSpace = THREE.SRGBColorSpace;
    this.leftTexture.anisotropy = 4;

    this.rightCanvas = document.createElement('canvas');
    this.rightCanvas.width = 512;
    this.rightCanvas.height = 512;
    this.rightTexture = new THREE.CanvasTexture(this.rightCanvas);
    this.rightTexture.colorSpace = THREE.SRGBColorSpace;
    this.rightTexture.anisotropy = 4;
  }

  public mountEyes(
    config: PonyCharacterConfig,
    leftEyeAnchor: THREE.Group,
    rightEyeAnchor: THREE.Group,
    headSurface?: THREE.Mesh
  ): void {
    this.disposeMeshes(leftEyeAnchor, rightEyeAnchor);

    const eyeGeo = this.createCurvedEyePatchGeometry(0.15, 0.172);
    const leftGeo = headSurface
      ? this.conformPatchToSurface(eyeGeo.clone(), leftEyeAnchor, headSurface)
      : eyeGeo.clone();
    const rightGeo = headSurface
      ? this.conformPatchToSurface(eyeGeo.clone(), rightEyeAnchor, headSurface)
      : eyeGeo.clone();
    eyeGeo.dispose();

    const leftMat = new THREE.MeshBasicMaterial({
      map: this.leftTexture,
      transparent: true,
      alphaTest: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });
    const rightMat = new THREE.MeshBasicMaterial({
      map: this.rightTexture,
      transparent: true,
      alphaTest: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -3,
    });

    this.leftMesh = new THREE.Mesh(leftGeo, leftMat);
    this.leftMesh.name = 'LeftEyeSurfaceMesh';
    this.leftMesh.userData = { isEyeMesh: true, side: 'left' };
    leftEyeAnchor.add(this.leftMesh);

    this.rightMesh = new THREE.Mesh(rightGeo, rightMat);
    this.rightMesh.name = 'RightEyeSurfaceMesh';
    this.rightMesh.userData = { isEyeMesh: true, side: 'right' };
    rightEyeAnchor.add(this.rightMesh);

    const ringPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      ringPts.push(new THREE.Vector3(Math.cos(a) * 0.138, Math.sin(a) * 0.157, 0.028));
    }
    const ringGeo = new THREE.BufferGeometry().setFromPoints(ringPts);
    const ringMat = new THREE.LineBasicMaterial({
      color: '#ffbe0b',
      depthTest: false,
      transparent: true,
      opacity: 0.9,
    });

    this.editRingLeft = new THREE.Line(ringGeo, ringMat);
    this.editRingLeft.visible = false;
    this.editRingLeft.renderOrder = 15;
    leftEyeAnchor.add(this.editRingLeft);

    this.editRingRight = new THREE.Line(ringGeo.clone(), ringMat);
    this.editRingRight.visible = false;
    this.editRingRight.renderOrder = 15;
    rightEyeAnchor.add(this.editRingRight);

    this.updateEyes(config);
  }

  public updateEyes(config: PonyCharacterConfig): void {
    this.renderEyeCanvas(this.leftCanvas, config.coatColor, 'left', this.expressionState(config, 'left'));
    this.renderEyeCanvas(this.rightCanvas, config.coatColor, 'right', this.expressionState(config, 'right'));
    this.leftTexture.needsUpdate = true;
    this.rightTexture.needsUpdate = true;
  }

  /** The expression adjusts a copy of the eye config; the user's own eye settings stay untouched. */
  private expressionState(config: PonyCharacterConfig, side: 'left' | 'right'): EyeExpressionState {
    const eye = { ...config.eye };
    const state: EyeExpressionState = { eye, closed: false, lidSlant: 0, brow: 'none' };
    switch (config.eyeExpression ?? 'normal') {
      case 'closed':
        state.closed = true;
        break;
      case 'wink':
        state.closed = side === 'left';
        eye.eyelidLower = Math.max(eye.eyelidLower, 0.12);
        break;
      case 'smiling':
        eye.eyelidLower = Math.max(eye.eyelidLower, 0.16);
        break;
      case 'half':
        eye.eyelidUpper = Math.max(eye.eyelidUpper, 0.36);
        eye.eyelidLower = Math.max(eye.eyelidLower, 0.1);
        break;
      case 'wide':
        eye.eyelidUpper = 0;
        eye.eyelidLower = 0;
        eye.irisScale *= 0.8;
        eye.pupilScale *= 0.55;
        state.brow = 'raised';
        break;
      case 'sad':
        eye.eyelidUpper = Math.max(eye.eyelidUpper, 0.2);
        state.lidSlant = 1;
        state.brow = 'sad';
        break;
      case 'angry':
        eye.eyelidUpper = Math.max(eye.eyelidUpper, 0.26);
        state.lidSlant = -1;
        state.brow = 'angry';
        break;
    }
    return state;
  }

  public setEditHighlight(visible: boolean): void {
    if (this.editRingLeft) this.editRingLeft.visible = visible;
    if (this.editRingRight) this.editRingRight.visible = visible;
  }

  public getInteractiveEyeMeshes(): THREE.Mesh[] {
    const meshes: THREE.Mesh[] = [];
    if (this.leftMesh) meshes.push(this.leftMesh);
    if (this.rightMesh) meshes.push(this.rightMesh);
    return meshes;
  }

  /**
   * Projects every patch vertex along the anchor's -Z onto the head surface (plus a small lift),
   * so cheeks/snout can never poke through the eye. Anchor and head mesh must share a parent,
   * with the head mesh at identity transform.
   */
  private conformPatchToSurface(
    geo: THREE.BufferGeometry,
    anchor: THREE.Object3D,
    headSurface: THREE.Mesh
  ): THREE.BufferGeometry {
    const lift = 0.004;
    anchor.updateMatrix();
    const anchorMatrix = anchor.matrix;
    const anchorInverse = anchorMatrix.clone().invert();
    const dir = new THREE.Vector3(0, 0, -1).transformDirection(anchorMatrix);
    // The sculpted head exposes an exact surface query; imported meshes fall back to ray-casting.
    const trace = headSurface.userData.traceSurface as
      | ((origin: THREE.Vector3, dir: THREE.Vector3) => THREE.Vector3 | null)
      | undefined;
    const probe = new THREE.Mesh(headSurface.geometry, new THREE.MeshBasicMaterial());
    const raycaster = new THREE.Raycaster();
    const origin = new THREE.Vector3();
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      origin.set(pos.getX(i), pos.getY(i), 0.5).applyMatrix4(anchorMatrix);
      let point: THREE.Vector3 | null;
      if (trace) {
        point = trace(origin, dir);
      } else {
        raycaster.set(origin, dir);
        point = raycaster.intersectObject(probe, false)[0]?.point ?? null;
      }
      if (!point) continue;
      pos.setZ(i, point.applyMatrix4(anchorInverse).z + lift);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    (probe.material as THREE.Material).dispose();
    return geo;
  }

  private createCurvedEyePatchGeometry(width: number, height: number): THREE.BufferGeometry {
    const geo = new THREE.PlaneGeometry(width * 2, height * 2, 24, 24);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const rSq = (x / width) ** 2 + (y / height) ** 2;
      const z = 0.032 * Math.max(0, 1 - 0.52 * rSq);
      pos.setZ(i, z);
    }
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Traces the silhouette of an eye shape.
   * `dir` is +1 for the right eye (outer corner on +X) and -1 for the left eye.
   */
  private traceBespokeEyePath(
    ctx: CanvasRenderingContext2D,
    shape: PonyEyeShape,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    dir: 1 | -1,
    /** Trace only the upper lid, inner corner to outer corner, and leave the path open. */
    upperOnly = false
  ): void {
    const outline = EYE_OUTLINES[shape];
    const sx = dir * rx;
    const curves = upperOnly ? outline.upper : [...outline.upper, ...outline.lower];
    ctx.beginPath();
    ctx.moveTo(cx + sx * curves[0][0], cy + ry * curves[0][1]);
    for (const c of curves) {
      ctx.bezierCurveTo(
        cx + sx * c[2],
        cy + ry * c[3],
        cx + sx * c[4],
        cy + ry * c[5],
        cx + sx * c[6],
        cy + ry * c[7]
      );
    }
    if (!upperOnly) ctx.closePath();
  }

  private renderEyeCanvas(
    canvas: HTMLCanvasElement,
    coatColor: string,
    side: 'left' | 'right',
    state: EyeExpressionState
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const eye = state.eye;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);

    const dir: 1 | -1 = side === 'right' ? 1 : -1;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const rx = W * 0.35;
    const ry = H * 0.39;

    // Line colours: a deep plum instead of black, and a darker coat tone for the lower lid.
    const ink = INK;
    const softLine = shade(coatColor, 0.58, 0.12);
    const irisDeep = shade(eye.irisPrimaryColor, 0.5, 0.08);
    const irisDark = shade(eye.irisPrimaryColor, 0.3, 0.05);
    const irisGlow = shade(eye.irisSecondaryColor, 1.12, 0);

    ctx.save();

    // Positive tilt raises the outer corner (outer side is +dir in canvas x).
    const tilt = eye.tilt ?? 0;
    if (tilt !== 0) {
      ctx.translate(cx, cy);
      ctx.rotate(-dir * tilt);
      ctx.translate(-cx, -cy);
    }

    if (state.closed) {
      this.drawClosedEye(ctx, eye, cx, cy, rx, ry, dir);
      ctx.restore();
      return;
    }

    // Eyeshadow sits behind the eye and shows as a band above the upper lid.
    if (eye.shape === 'rarity_glamour') {
      this.traceBespokeEyePath(ctx, eye.shape, cx, cy - 22, rx * 1.06, ry * 1.04, dir);
      ctx.fillStyle = eye.eyeshadowColor || '#6ec6ff';
      ctx.fill();
    }

    // 1. Eye white.
    this.traceBespokeEyePath(ctx, eye.shape, cx, cy, rx, ry, dir);
    ctx.fillStyle = eye.scleraColor;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // Shadow the upper lid casts on the white.
    const scleraGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy - ry * 0.2);
    scleraGrad.addColorStop(0, 'rgba(92, 78, 132, 0.34)');
    scleraGrad.addColorStop(1, 'rgba(92, 78, 132, 0)');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Iris: a tall oval that fills most of the eye, as in the show.
    const irisRx = rx * 0.75 * eye.irisScale;
    const irisRy = ry * 0.86 * eye.irisScale;
    const irisX = cx + eye.gazeX * rx * 0.7;
    const irisY = cy + ry * 0.05 - eye.gazeY * ry * 0.7;
    const irisPath = (grow = 1): void => {
      ctx.beginPath();
      ctx.ellipse(irisX, irisY, irisRx * grow, irisRy * grow, 0, 0, Math.PI * 2);
    };

    irisPath();
    const irisGrad = ctx.createLinearGradient(irisX, irisY - irisRy, irisX, irisY + irisRy);
    irisGrad.addColorStop(0, irisDeep);
    irisGrad.addColorStop(0.4, eye.irisPrimaryColor);
    irisGrad.addColorStop(0.78, eye.irisSecondaryColor);
    irisGrad.addColorStop(1, irisGlow);
    ctx.fillStyle = irisGrad;
    ctx.fill();

    ctx.save();
    irisPath();
    ctx.clip();

    // Fine rays out from the pupil give the iris some grain.
    ctx.fillStyle = 'rgba(255, 255, 255, 0.045)';
    const rays = 30;
    for (let i = 0; i < rays; i++) {
      const a = (i / rays) * Math.PI * 2 + 0.1;
      const half = (Math.PI / rays) * (i % 2 === 0 ? 0.42 : 0.22);
      ctx.beginPath();
      ctx.moveTo(irisX + Math.cos(a) * irisRx * 0.3, irisY + Math.sin(a) * irisRy * 0.3);
      ctx.lineTo(irisX + Math.cos(a - half) * irisRx, irisY + Math.sin(a - half) * irisRy);
      ctx.lineTo(irisX + Math.cos(a + half) * irisRx, irisY + Math.sin(a + half) * irisRy);
      ctx.closePath();
      ctx.fill();
    }

    // Light pooling in the lower half.
    const glow = ctx.createRadialGradient(
      irisX,
      irisY + irisRy * 0.62,
      irisRy * 0.05,
      irisX,
      irisY + irisRy * 0.62,
      irisRy * 0.72
    );
    glow.addColorStop(0, withAlpha(irisGlow, 0.9));
    glow.addColorStop(1, withAlpha(irisGlow, 0));
    ctx.fillStyle = glow;
    ctx.fillRect(irisX - irisRx, irisY - irisRy, irisRx * 2, irisRy * 2);

    // Shadow of the lid across the top of the iris: a crescent that follows its upper edge.
    ctx.beginPath();
    ctx.ellipse(irisX, irisY, irisRx * 1.05, irisRy * 1.05, 0, 0, Math.PI * 2);
    ctx.ellipse(irisX, irisY + irisRy * 0.36, irisRx * 1.12, irisRy * 1.05, 0, 0, Math.PI * 2);
    ctx.fillStyle = withAlpha(irisDark, 0.36);
    ctx.fill('evenodd');
    ctx.restore();

    // Darker rim.
    irisPath(0.965);
    ctx.strokeStyle = irisDeep;
    ctx.lineWidth = irisRx * 0.075;
    ctx.stroke();

    // 3. Pupil (oval, or a slit for bat ponies).
    const isSlit = eye.shape === 'bat_slit';
    const pupilRx = irisRx * (isSlit ? 0.17 : 0.45) * eye.pupilScale;
    const pupilRy = irisRy * (isSlit ? 0.8 : 0.55) * eye.pupilScale;
    const pupilGrad = ctx.createLinearGradient(irisX, irisY - pupilRy, irisX, irisY + pupilRy);
    pupilGrad.addColorStop(0, '#140a1e');
    pupilGrad.addColorStop(0.55, '#1c0f2a');
    pupilGrad.addColorStop(1, irisDark);
    ctx.beginPath();
    if (isSlit) {
      ctx.moveTo(irisX, irisY - pupilRy);
      ctx.quadraticCurveTo(irisX + pupilRx * 1.4, irisY, irisX, irisY + pupilRy);
      ctx.quadraticCurveTo(irisX - pupilRx * 1.4, irisY, irisX, irisY - pupilRy);
    } else {
      ctx.ellipse(irisX, irisY, pupilRx, pupilRy, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = pupilGrad;
    ctx.fill();

    // 4. Catchlights. Both eyes carry them on the same side, where the stage light is.
    const hx = irisX + irisRx * 0.34;
    const hy = irisY - irisRy * 0.36;
    ctx.fillStyle = '#ffffff';
    if (eye.highlightStyle === 'heart') {
      const hs = irisRx * 0.3;
      ctx.beginPath();
      ctx.moveTo(hx, hy + hs * 0.6);
      ctx.bezierCurveTo(hx - hs, hy - hs * 0.2, hx - hs * 0.5, hy - hs, hx, hy - hs * 0.3);
      ctx.bezierCurveTo(hx + hs * 0.5, hy - hs, hx + hs, hy - hs * 0.2, hx, hy + hs * 0.6);
      ctx.fill();
    } else {
      const big = eye.highlightStyle === 'minimal' ? 0.72 : 1;
      ctx.beginPath();
      ctx.ellipse(hx, hy, irisRx * 0.29 * big, irisRy * 0.2 * big, -0.55, 0, Math.PI * 2);
      ctx.fill();
    }
    if (eye.highlightStyle !== 'minimal') {
      ctx.beginPath();
      ctx.arc(irisX - irisRx * 0.36, irisY + irisRy * 0.42, irisRx * 0.115, 0, Math.PI * 2);
      ctx.fill();
    }
    if (eye.highlightStyle === 'sparkle' || eye.shape === 'fluttershy_gentle') {
      ctx.beginPath();
      ctx.arc(irisX + irisRx * 0.62, irisY - irisRy * 0.04, irisRx * 0.06, 0, Math.PI * 2);
      ctx.arc(irisX - irisRx * 0.12, irisY + irisRy * 0.62, irisRx * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Expression eyelids.
    if (eye.eyelidUpper > 0.01) {
      // lidSlant > 0 drops the outer corner (sad), < 0 drops the inner corner (angry).
      const lidY = cy - ry + ry * 1.85 * eye.eyelidUpper;
      const innerX = cx - dir * rx * 1.25;
      const outerX = cx + dir * rx * 1.25;
      const innerY = lidY - state.lidSlant * ry * 0.32;
      const outerY = lidY + state.lidSlant * ry * 0.32 - (state.lidSlant === 0 ? 10 : 0);
      const midY = (innerY + outerY) / 2 + 14;
      ctx.fillStyle = eye.shape === 'rarity_glamour' ? eye.eyeshadowColor : coatColor;
      ctx.beginPath();
      ctx.moveTo(innerX, innerY);
      ctx.quadraticCurveTo(cx, midY, outerX, outerY);
      ctx.lineTo(outerX, -10);
      ctx.lineTo(innerX, -10);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = ink;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(innerX, innerY);
      ctx.quadraticCurveTo(cx, midY, outerX, outerY);
      ctx.stroke();
    }

    if (eye.eyelidLower > 0.01) {
      const lidY = cy + ry - ry * 1.6 * eye.eyelidLower;
      ctx.fillStyle = coatColor;
      ctx.beginPath();
      ctx.moveTo(cx - rx * 1.25, lidY);
      ctx.quadraticCurveTo(cx, lidY - 16, cx + rx * 1.25, lidY);
      ctx.lineTo(cx + rx * 1.25, H);
      ctx.lineTo(cx - rx * 1.25, H);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = softLine;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.moveTo(cx - rx * 1.25, lidY);
      ctx.quadraticCurveTo(cx, lidY - 16, cx + rx * 1.25, lidY);
      ctx.stroke();
    }

    ctx.restore(); // end of the clip to the eye opening

    // 6. Lines: a thin soft line round the lower lid, a bold lash line along the upper one.
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    this.traceBespokeEyePath(ctx, eye.shape, cx, cy, rx, ry, dir);
    ctx.strokeStyle = softLine;
    ctx.lineWidth = 5;
    ctx.stroke();

    this.traceBespokeEyePath(ctx, eye.shape, cx, cy, rx, ry, dir, true);
    ctx.strokeStyle = ink;
    ctx.lineWidth = eye.shape === 'rarity_glamour' ? 21 : 18;
    ctx.stroke();

    // 7. Lashes, different for every eye shape.
    if (eye.eyelashes) {
      this.drawDistinctEyelashes(ctx, eye.shape, cx, cy, rx, ry, dir);
    }

    if (state.brow !== 'none') {
      const innerX = cx - dir * rx * 0.62;
      const outerX = cx + dir * rx * 0.35;
      const [innerY, outerY, bend] = {
        raised: [cy - ry * 1.14, cy - ry * 1.12, -26],
        sad: [cy - ry * 1.16, cy - ry * 0.98, -6],
        angry: [cy - ry * 0.86, cy - ry * 1.14, 6],
      }[state.brow];
      ctx.strokeStyle = ink;
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(innerX, innerY);
      ctx.quadraticCurveTo((innerX + outerX) / 2, (innerY + outerY) / 2 + bend, outerX, outerY);
      ctx.stroke();
    }

    // 8. Freckles under the outer corner.
    if (eye.freckles || eye.shape === 'applejack_classic') {
      ctx.fillStyle = withAlpha(shade(coatColor, 0.62, 0.15), 0.8);
      const fx = cx + dir * rx * 0.48;
      const fy = cy + ry * 1.12;
      const dots = [
        { dx: -22, dy: 0, r: 5.5 },
        { dx: 0, dy: 8, r: 6.0 },
        { dx: 22, dy: -2, r: 5.0 },
      ];
      for (const d of dots) {
        ctx.beginPath();
        ctx.arc(fx + d.dx, fy + d.dy, d.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  /** Happy closed eye: an upward arc ("^") with a couple of lashes at the outer end. */
  private drawClosedEye(
    ctx: CanvasRenderingContext2D,
    eye: EyeConfig,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    dir: 1 | -1
  ): void {
    const innerX = cx - dir * rx * 0.85;
    const outerX = cx + dir * rx * 0.9;
    const outerY = cy + ry * 0.12;
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineCap = 'round';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(innerX, cy + ry * 0.28);
    ctx.quadraticCurveTo(cx, cy - ry * 0.62, outerX, outerY);
    ctx.stroke();
    if (!eye.eyelashes) return;
    for (let i = 0; i < 2; i++) {
      const sx = outerX - dir * (14 + i * 30);
      const sy = outerY - 10 - i * 22;
      this.drawLash(ctx, sx, sy, sx + dir * 14, sy - 22, sx + dir * 38, sy - 28, 15);
    }
  }

  /** One lash: a curved wedge, wide where it leaves the lid and coming to a point. */
  private drawLash(
    ctx: CanvasRenderingContext2D,
    sx: number,
    sy: number,
    bendX: number,
    bendY: number,
    ex: number,
    ey: number,
    width: number
  ): void {
    const len = Math.hypot(ex - sx, ey - sy) || 1;
    const nx = (-(ey - sy) / len) * width * 0.5;
    const ny = ((ex - sx) / len) * width * 0.5;
    ctx.beginPath();
    ctx.moveTo(sx - nx, sy - ny);
    ctx.quadraticCurveTo(bendX - nx * 0.55, bendY - ny * 0.55, ex, ey);
    ctx.quadraticCurveTo(bendX + nx * 0.55, bendY + ny * 0.55, sx + nx, sy + ny);
    ctx.closePath();
    ctx.fill();
  }

  /** Lashes grow out of the lid line itself, so they follow whatever the eye shape is. */
  private drawDistinctEyelashes(
    ctx: CanvasRenderingContext2D,
    shape: PonyEyeShape,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    dir: 1 | -1
  ): void {
    ctx.fillStyle = INK;
    const outline = EYE_OUTLINES[shape];
    for (const lash of EYE_LASHES[shape]) {
      const p = pointOnCurves(outline[lash.lid], lash.at);
      const px = cx + dir * rx * p.x;
      const py = cy + ry * p.y;

      // Normal of the lid at the root, pointing away from the eye.
      let nx = -ry * p.ty;
      let ny = dir * rx * p.tx;
      const nl = Math.hypot(nx, ny) || 1;
      nx /= nl;
      ny /= nl;
      if (nx * (px - cx) + ny * (py - cy) < 0) {
        nx = -nx;
        ny = -ny;
      }

      const dx = dir * Math.sin(lash.angle);
      const dy = -Math.cos(lash.angle);
      const half = lash.length * 0.5;
      this.drawLash(
        ctx,
        px - nx * 5,
        py - ny * 5,
        px + (nx * lash.curl + dx * (1 - lash.curl)) * half,
        py + (ny * lash.curl + dy * (1 - lash.curl)) * half,
        px + dx * lash.length,
        py + dy * lash.length,
        lash.width
      );
    }
  }

  private disposeMeshes(leftEyeAnchor: THREE.Group, rightEyeAnchor: THREE.Group): void {
    if (this.leftMesh) {
      leftEyeAnchor.remove(this.leftMesh);
      this.leftMesh.geometry.dispose();
      (this.leftMesh.material as THREE.Material).dispose();
      this.leftMesh = null;
    }
    if (this.rightMesh) {
      rightEyeAnchor.remove(this.rightMesh);
      this.rightMesh.geometry.dispose();
      (this.rightMesh.material as THREE.Material).dispose();
      this.rightMesh = null;
    }
    if (this.editRingLeft) {
      leftEyeAnchor.remove(this.editRingLeft);
      this.editRingLeft.geometry.dispose();
      this.editRingLeft = null;
    }
    if (this.editRingRight) {
      rightEyeAnchor.remove(this.editRingRight);
      this.editRingRight.geometry.dispose();
      this.editRingRight = null;
    }
  }
}
