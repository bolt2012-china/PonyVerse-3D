import * as THREE from 'three';
import { EyeConfig, PonyCharacterConfig, PonyEyeShape } from '../types/pony';

interface EyeExpressionState {
  eye: EyeConfig;
  closed: boolean;
  lidSlant: number;
  brow: 'none' | 'raised' | 'sad' | 'angry';
}

/**
 * Show-Accurate My Little Pony G4 Vector Eye Renderer.
 * Every single PonyEyeShape uses a bespoke custom Bezier silhouette, distinct lash architecture,
 * eyeshadow makeup, cheek freckles, and specular catchlight style so the 6 eye types look
 * unmistakably different at a glance!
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

    const eyeGeo = this.createCurvedEyePatchGeometry(0.135, 0.155);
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
      ringPts.push(new THREE.Vector3(Math.cos(a) * 0.125, Math.sin(a) * 0.142, 0.028));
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
    const probe = new THREE.Mesh(headSurface.geometry, new THREE.MeshBasicMaterial());
    const raycaster = new THREE.Raycaster();
    const origin = new THREE.Vector3();
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      origin.set(pos.getX(i), pos.getY(i), 0.5).applyMatrix4(anchorMatrix);
      raycaster.set(origin, dir);
      const hit = raycaster.intersectObject(probe, false)[0];
      if (!hit) continue;
      const local = hit.point.applyMatrix4(anchorInverse);
      pos.setZ(i, local.z + lift);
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
   * Traces one of 6 dramatically distinct Bezier eye silhouettes!
   * `dir` is +1 for Right Eye (outer corner on +X) and -1 for Left Eye (outer corner on -X).
   */
  private traceBespokeEyePath(
    ctx: CanvasRenderingContext2D,
    shape: PonyEyeShape,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    dir: 1 | -1
  ): void {
    ctx.beginPath();

    const innerX = cx - dir * rx * 0.92;
    const outerX = cx + dir * rx * 0.98;

    switch (shape) {
      case 'twilight_round': {
        // 1. Twilight Sparkle: Large almond-round anime eye with slight outer lift
        ctx.moveTo(innerX, cy + ry * 0.12);
        ctx.bezierCurveTo(
          cx - dir * rx * 0.65,
          cy - ry * 1.05,
          cx + dir * rx * 0.65,
          cy - ry * 1.08,
          outerX,
          cy - ry * 0.08
        );
        ctx.bezierCurveTo(
          cx + dir * rx * 0.65,
          cy + ry * 0.96,
          cx - dir * rx * 0.55,
          cy + ry * 0.92,
          innerX,
          cy + ry * 0.12
        );
        break;
      }

      case 'rarity_glamour': {
        // 2. Rarity: Dramatic upturned cat-eye / almond wing with sharp outer point!
        const sharpOuterX = cx + dir * rx * 1.12;
        const sharpOuterY = cy - ry * 0.34;
        ctx.moveTo(innerX, cy + ry * 0.22);
        ctx.bezierCurveTo(
          cx - dir * rx * 0.45,
          cy - ry * 0.85,
          cx + dir * rx * 0.55,
          cy - ry * 1.05,
          sharpOuterX,
          sharpOuterY
        );
        ctx.bezierCurveTo(
          cx + dir * rx * 0.78,
          cy + ry * 0.88,
          cx - dir * rx * 0.35,
          cy + ry * 0.92,
          innerX,
          cy + ry * 0.22
        );
        break;
      }

      case 'fluttershy_gentle': {
        // 3. Fluttershy: Teardrop drooping outer corner, super gentle sad/sweet upper arch
        const droopOuterX = cx + dir * rx * 1.04;
        const droopOuterY = cy + ry * 0.34;
        ctx.moveTo(innerX, cy - ry * 0.04);
        ctx.bezierCurveTo(
          cx - dir * rx * 0.45,
          cy - ry * 1.02,
          cx + dir * rx * 0.55,
          cy - ry * 0.65,
          droopOuterX,
          droopOuterY
        );
        ctx.bezierCurveTo(
          cx + dir * rx * 0.45,
          cy + ry * 1.02,
          cx - dir * rx * 0.65,
          cy + ry * 0.82,
          innerX,
          cy - ry * 0.04
        );
        break;
      }

      case 'rainbow_sporty': {
        // 4. Rainbow Dash: Bold flat-topped sporty diagonal upper lid (cool & confident)
        ctx.moveTo(innerX, cy - ry * 0.15);
        // Straighter diagonal athletic upper brow line
        ctx.lineTo(cx + dir * rx * 0.25, cy - ry * 0.82);
        ctx.quadraticCurveTo(
          cx + dir * rx * 0.95,
          cy - ry * 0.75,
          outerX,
          cy - ry * 0.05
        );
        ctx.bezierCurveTo(
          cx + dir * rx * 0.72,
          cy + ry * 0.88,
          cx - dir * rx * 0.62,
          cy + ry * 0.88,
          innerX,
          cy - ry * 0.15
        );
        break;
      }

      case 'applejack_classic': {
        // 5. Applejack: Wide, honest, warm rounded-square country eyes
        ctx.moveTo(innerX, cy);
        ctx.bezierCurveTo(
          innerX,
          cy - ry * 1.06,
          outerX,
          cy - ry * 1.04,
          outerX,
          cy
        );
        ctx.bezierCurveTo(
          outerX,
          cy + ry * 0.98,
          innerX,
          cy + ry * 0.98,
          innerX,
          cy
        );
        break;
      }

      case 'bat_slit': {
        // 6. Bat Pony / Dragon: Sharp angular diamond-viper eye
        const fangOuterX = cx + dir * rx * 1.12;
        ctx.moveTo(innerX, cy + ry * 0.18);
        ctx.lineTo(cx - dir * rx * 0.18, cy - ry * 0.88);
        ctx.lineTo(fangOuterX, cy - ry * 0.28);
        ctx.lineTo(cx + dir * rx * 0.35, cy + ry * 0.86);
        ctx.closePath();
        break;
      }
    }
    ctx.closePath();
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

    // 0. Draw Rarity/Princess Eyeshadow Wing BEFORE eye clip if glamour or custom eyeshadow
    if (eye.shape === 'rarity_glamour') {
      ctx.save();
      this.traceBespokeEyePath(ctx, eye.shape, cx, cy - 22, rx * 1.06, ry * 1.04, dir);
      ctx.fillStyle = eye.eyeshadowColor || '#6ec6ff';
      ctx.fill();
      ctx.restore();
    }

    // 1. Define bespoke eye aperture path & fill Sclera
    this.traceBespokeEyePath(ctx, eye.shape, cx, cy, rx, ry, dir);
    ctx.fillStyle = eye.scleraColor;
    ctx.fill();

    // Clip interior
    ctx.save();
    ctx.clip();

    // Soft anime upper sclera shadow
    const scleraGrad = ctx.createLinearGradient(cx, cy - ry, cx, cy + ry * 0.15);
    scleraGrad.addColorStop(0, 'rgba(65, 40, 105, 0.25)');
    scleraGrad.addColorStop(0.4, 'rgba(65, 40, 105, 0.0)');
    ctx.fillStyle = scleraGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Large Expressive Iris (shifted by interactive gazeX / gazeY)
    const irisX = cx + eye.gazeX * rx * 0.85;
    const irisY = cy - eye.gazeY * ry * 0.85;
    const irisRx = rx * 0.72 * eye.irisScale;
    const irisRy = ry * 0.78 * eye.irisScale;

    // Outer dark iris ring
    ctx.beginPath();
    ctx.ellipse(irisX, irisY, irisRx, irisRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = eye.irisPrimaryColor;
    ctx.fill();

    // Rich MLP multi-stop vertical gradient inside iris
    const irisGrad = ctx.createLinearGradient(
      irisX,
      irisY - irisRy,
      irisX,
      irisY + irisRy
    );
    irisGrad.addColorStop(0.0, '#1c0d30');
    irisGrad.addColorStop(0.25, eye.irisPrimaryColor);
    irisGrad.addColorStop(0.7, eye.irisSecondaryColor);
    irisGrad.addColorStop(1.0, '#ffffff');

    ctx.beginPath();
    ctx.ellipse(irisX, irisY, irisRx * 0.9, irisRy * 0.9, 0, 0, Math.PI * 2);
    ctx.fillStyle = irisGrad;
    ctx.fill();

    // Glowing bottom crescent inside iris
    ctx.beginPath();
    ctx.ellipse(
      irisX,
      irisY + irisRy * 0.22,
      irisRx * 0.74,
      irisRy * 0.56,
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = eye.irisSecondaryColor;
    ctx.globalAlpha = 0.75;
    ctx.fill();
    ctx.globalAlpha = 1.0;

    // 3. Pupil (Oval vs Cat-Slit)
    const isSlit = eye.shape === 'bat_slit';
    const pupilRx = isSlit
      ? irisRx * 0.18 * eye.pupilScale
      : irisRx * 0.52 * eye.pupilScale;
    const pupilRy = isSlit
      ? irisRy * 0.78 * eye.pupilScale
      : irisRy * 0.62 * eye.pupilScale;

    ctx.beginPath();
    if (isSlit) {
      // Sharp vertical dragon/bat slit pupil
      ctx.moveTo(irisX, irisY - pupilRy);
      ctx.quadraticCurveTo(irisX + pupilRx * 1.4, irisY, irisX, irisY + pupilRy);
      ctx.quadraticCurveTo(irisX - pupilRx * 1.4, irisY, irisX, irisY - pupilRy);
    } else {
      ctx.ellipse(irisX, irisY, pupilRx, pupilRy, 0, 0, Math.PI * 2);
    }
    ctx.fillStyle = '#12081c';
    ctx.fill();

    // 4. Specular Catchlights (Distinct per style & shape)
    const hlOffsetX = -dir * irisRx * 0.28;
    const hlOffsetY = -irisRy * 0.26;

    if (eye.highlightStyle === 'heart') {
      // Heart-shaped anime catchlight
      ctx.fillStyle = '#ffffff';
      const hx = irisX + hlOffsetX;
      const hy = irisY + hlOffsetY;
      const hs = irisRx * 0.28;
      ctx.beginPath();
      ctx.moveTo(hx, hy + hs * 0.6);
      ctx.bezierCurveTo(hx - hs, hy - hs * 0.2, hx - hs * 0.5, hy - hs, hx, hy - hs * 0.3);
      ctx.bezierCurveTo(hx + hs * 0.5, hy - hs, hx + hs, hy - hs * 0.2, hx, hy + hs * 0.6);
      ctx.fill();
    } else {
      // Main large catchlight
      ctx.beginPath();
      ctx.ellipse(
        irisX + hlOffsetX,
        irisY + hlOffsetY,
        irisRx * 0.27,
        irisRy * 0.29,
        -0.2 * dir,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Secondary lower catchlight
      ctx.beginPath();
      ctx.arc(
        irisX - hlOffsetX * 0.78,
        irisY + irisRy * 0.35,
        irisRx * 0.12,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = '#ffffff';
      ctx.fill();

      // Fluttershy & Sparkle extra water-shimmer droplets
      if (eye.highlightStyle === 'sparkle' || eye.shape === 'fluttershy_gentle') {
        ctx.beginPath();
        ctx.arc(
          irisX + hlOffsetX * 1.25,
          irisY + irisRy * 0.18,
          irisRx * 0.085,
          0,
          Math.PI * 2
        );
        ctx.arc(
          irisX - hlOffsetX * 1.1,
          irisY - irisRy * 0.22,
          irisRx * 0.065,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }
    }

    // 5. Expression Eyelids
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
      ctx.strokeStyle = '#1b0f29';
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.moveTo(innerX, innerY);
      ctx.quadraticCurveTo(cx, midY, outerX, outerY);
      ctx.stroke();
    }

    if (eye.eyelidLower > 0.01) {
      const lidY = cy + ry - ry * 1.6 * eye.eyelidLower;
      ctx.fillStyle = coatColor;
      ctx.fillRect(0, lidY, W, H - lidY);
      ctx.strokeStyle = '#1b0f29';
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(cx - rx * 1.25, lidY);
      ctx.quadraticCurveTo(cx, lidY - 12, cx + rx * 1.25, lidY);
      ctx.stroke();
    }

    ctx.restore(); // End eye interior clip

    // 6. Bold Anime Eyeliner Stroke around Bespoke Eye Silhouette
    this.traceBespokeEyePath(ctx, eye.shape, cx, cy, rx, ry, dir);
    ctx.strokeStyle = '#1a0e28';
    ctx.lineWidth = eye.shape === 'rarity_glamour' ? 14 : 11;
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 7. Distinct Eyelash Architecture per Eye Shape!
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
      ctx.strokeStyle = '#1a0e28';
      ctx.lineWidth = 12;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(innerX, innerY);
      ctx.quadraticCurveTo((innerX + outerX) / 2, (innerY + outerY) / 2 + bend, outerX, outerY);
      ctx.stroke();
    }

    // 8. Applejack / Country Cute Cheek Freckles below outer eye corner
    if (eye.freckles || eye.shape === 'applejack_classic') {
      ctx.fillStyle = 'rgba(135, 68, 25, 0.72)';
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
    ctx.strokeStyle = '#1a0e28';
    ctx.lineCap = 'round';
    ctx.lineWidth = 16;
    ctx.beginPath();
    ctx.moveTo(innerX, cy + ry * 0.28);
    ctx.quadraticCurveTo(cx, cy - ry * 0.62, outerX, outerY);
    ctx.stroke();
    if (!eye.eyelashes) return;
    ctx.lineWidth = 10;
    for (let i = 0; i < 2; i++) {
      const sx = outerX - dir * (14 + i * 30);
      const sy = outerY - 10 - i * 22;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(sx + dir * 14, sy - 22, sx + dir * 34, sy - 26);
      ctx.stroke();
    }
  }

  private drawDistinctEyelashes(
    ctx: CanvasRenderingContext2D,
    shape: PonyEyeShape,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    dir: 1 | -1
  ): void {
    ctx.strokeStyle = '#180d26';
    ctx.fillStyle = '#180d26';
    ctx.lineCap = 'round';

    switch (shape) {
      case 'rarity_glamour': {
        // Rarity: 5 long curled upper glamour lashes + 3 dainty lower lashes!
        ctx.lineWidth = 10;
        for (let i = 0; i < 5; i++) {
          const t = i / 4;
          const sx = cx + dir * rx * THREE.MathUtils.lerp(-0.15, 0.98, t);
          const sy = cy - ry * Math.sin(THREE.MathUtils.lerp(1.4, 0.45, t));
          const ex = sx + dir * (28 + i * 11);
          const ey = sy - (42 - i * 4);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(sx + dir * 8, sy - 28, ex, ey);
          ctx.stroke();
        }
        // Lower lashes
        ctx.lineWidth = 7;
        for (let i = 0; i < 3; i++) {
          const t = i / 2;
          const sx = cx + dir * rx * THREE.MathUtils.lerp(0.25, 0.82, t);
          const sy = cy + ry * THREE.MathUtils.lerp(0.82, 0.48, t);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + dir * 16, sy + 20);
          ctx.stroke();
        }
        break;
      }

      case 'fluttershy_gentle': {
        // Fluttershy: 3 long, soft, downward-sweeping side lashes
        ctx.lineWidth = 9.5;
        for (let i = 0; i < 3; i++) {
          const sx = cx + dir * rx * (0.62 + i * 0.18);
          const sy = cy - ry * (0.55 - i * 0.35);
          const ex = sx + dir * (42 + i * 6);
          const ey = sy + (-8 + i * 14);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo(sx + dir * 24, sy - 14, ex, ey);
          ctx.stroke();
        }
        break;
      }

      case 'rainbow_sporty': {
        // Rainbow Dash: 3 swept-back aerodynamic straight wing lashes
        ctx.lineWidth = 10.5;
        for (let i = 0; i < 3; i++) {
          const sx = cx + dir * rx * (0.35 + i * 0.26);
          const sy = cy - ry * (0.76 - i * 0.22);
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + dir * (38 + i * 8), sy - (22 - i * 5));
          ctx.stroke();
        }
        break;
      }

      case 'applejack_classic': {
        // Applejack: 3 thick, spaced-out upright country lashes
        ctx.lineWidth = 11.5;
        for (let i = 0; i < 3; i++) {
          const angle =
            dir === 1
              ? THREE.MathUtils.lerp(-Math.PI * 0.58, -Math.PI * 0.22, i / 2)
              : THREE.MathUtils.lerp(-Math.PI * 0.42, -Math.PI * 0.78, i / 2);
          const sx = cx + Math.cos(angle) * rx * 0.96;
          const sy = cy + Math.sin(angle) * ry * 0.96;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.lineTo(sx + Math.cos(angle) * 34, sy + Math.sin(angle) * 34);
          ctx.stroke();
        }
        break;
      }

      default: {
        // Twilight Classic: 3 graceful curved radial lashes
        ctx.lineWidth = 10;
        for (let i = 0; i < 3; i++) {
          const angle =
            dir === 1
              ? THREE.MathUtils.lerp(-Math.PI * 0.6, -Math.PI * 0.22, i / 2)
              : THREE.MathUtils.lerp(-Math.PI * 0.4, -Math.PI * 0.78, i / 2);
          const sx = cx + Math.cos(angle) * rx * 0.95;
          const sy = cy + Math.sin(angle) * ry * 0.95;
          const outAngle = angle - dir * 0.22;
          const ex = sx + Math.cos(outAngle) * 38;
          const ey = sy + Math.sin(outAngle) * 38;
          ctx.beginPath();
          ctx.moveTo(sx, sy);
          ctx.quadraticCurveTo((sx + ex) * 0.5, sy - 14, ex, ey);
          ctx.stroke();
        }
        break;
      }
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
