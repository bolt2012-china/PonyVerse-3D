import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OutlineEffect } from 'three/examples/jsm/effects/OutlineEffect.js';

export class SceneManager {
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;
  public readonly outlineEffect: OutlineEffect;
  public readonly orbitControls: OrbitControls;
  public readonly toonGradientMap: THREE.DataTexture;
  public readonly ponyRoot: THREE.Group;

  private container: HTMLElement;
  private animationFrameId: number | null = null;
  private onFrameCallbacks: Array<(dt: number, elapsed: number) => void> = [];
  private clock = new THREE.Clock();
  private pedestalGroup: THREE.Group;
  private sparklesMesh: THREE.Points;
  private turntableSpeed = 0;

  constructor(container: HTMLElement) {
    this.container = container;
    this.scene = new THREE.Scene();

    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    // Narrower telephoto FOV (28 deg) eliminates 3D perspective distortion and looks like 2D anime drawing
    this.camera = new THREE.PerspectiveCamera(28, width / height, 0.05, 100);
    this.camera.position.set(3.55, 1.45, 1.75);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = false;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;

    // Colored 2D Vector Outline Effect (matches MLP G4 colored stroke around coat & hair)
    this.outlineEffect = new OutlineEffect(this.renderer, {
      defaultThickness: 0.0042,
      defaultColor: [0.28, 0.14, 0.42],
      defaultAlpha: 0.95,
      defaultKeepAlive: true,
    });

    container.innerHTML = '';
    container.appendChild(this.renderer.domElement);

    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.08;
    this.orbitControls.target.set(0, 0.96, 0.08);
    this.orbitControls.minDistance = 0.9;
    this.orbitControls.maxDistance = 8.5;
    this.orbitControls.maxPolarAngle = Math.PI * 0.53;

    this.toonGradientMap = this.createFlatAnimeGradientTexture();

    this.setupLighting();
    this.pedestalGroup = this.createStagePedestal();
    this.scene.add(this.pedestalGroup);

    this.sparklesMesh = this.createMagicSparkles();
    this.scene.add(this.sparklesMesh);

    this.ponyRoot = new THREE.Group();
    this.ponyRoot.name = 'PonyCharacterRoot';
    this.scene.add(this.ponyRoot);

    window.addEventListener('resize', this.handleResize);
    this.startLoop();
  }

  private createFlatAnimeGradientTexture(): THREE.DataTexture {
    // Toon shading only samples the red channel. Two steps: 0.45 (shade side) and 1.0 (lit side).
    const colors = new Uint8Array([115, 115, 115, 255, 255, 255, 255, 255]);
    const texture = new THREE.DataTexture(colors, 2, 1, THREE.RGBAFormat);
    texture.minFilter = THREE.NearestFilter;
    texture.magFilter = THREE.NearestFilter;
    texture.generateMipmaps = false;
    texture.needsUpdate = true;
    return texture;
  }

  private setupLighting(): void {
    // Calibrated so lit = 1.0·color and shade ≈ 0.79·color (three.js divides by π).
    // No hemisphere light, no emissive, no shadow maps: those produced the blotchy patches.
    const ambientLight = new THREE.AmbientLight('#ffffff', 0.62 * Math.PI);
    this.scene.add(ambientLight);

    const keyLight = new THREE.DirectionalLight('#ffffff', 0.38 * Math.PI);
    keyLight.position.set(3.2, 5.0, 4.5);
    this.scene.add(keyLight);
  }

  private createStagePedestal(): THREE.Group {
    const group = new THREE.Group();
    group.name = 'StagePedestal';

    const baseGeo = new THREE.CylinderGeometry(1.08, 1.18, 0.07, 64);
    const baseMat = new THREE.MeshBasicMaterial({
      color: '#fce4f8',
    });
    baseMat.userData.outlineParameters = {
      thickness: 0.003,
      color: [0.85, 0.55, 0.82],
    };
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.035;
    group.add(baseMesh);

    const rimGeo = new THREE.TorusGeometry(1.08, 0.022, 16, 96);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshBasicMaterial({ color: '#ff85c0' });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.y = 0.002;
    group.add(rimMesh);

    // Soft pastel shadow disc under pony
    const shadowGeo = new THREE.CircleGeometry(0.62, 48);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: '#d8b4e2',
      transparent: true,
      opacity: 0.45,
    });
    const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat);
    shadowDisc.position.y = 0.003;
    group.add(shadowDisc);

    return group;
  }

  private createMagicSparkles(): THREE.Points {
    const count = 75;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const radius = 0.85 + Math.random() * 1.4;
      positions[i * 3] = Math.cos(angle) * radius;
      positions[i * 3 + 1] = 0.2 + Math.random() * 2.0;
      positions[i * 3 + 2] = Math.sin(angle) * radius;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({
      color: '#ffffff',
      size: 0.038,
      transparent: true,
      opacity: 0.75,
    });
    return new THREE.Points(geo, mat);
  }

  public setTurntable(enabled: boolean): void {
    this.turntableSpeed = enabled ? 0.5 : 0;
  }

  public focusCameraOn(region: 'full' | 'head' | 'flank' | 'tail'): void {
    const mobileScale = this.camera.aspect < 0.95 ? Math.min(1.38, 1.05 / Math.max(this.camera.aspect, 0.55)) : 1;
    switch (region) {
      case 'full':
        this.camera.position.set(3.55 * mobileScale, 1.45, 1.75 * mobileScale);
        this.orbitControls.target.set(0, 0.96, 0.08);
        break;
      case 'head':
        this.camera.position.set(1.25 * mobileScale, 1.46, 1.48 * mobileScale);
        this.orbitControls.target.set(0, 1.32, 0.36);
        break;
      case 'flank':
        this.camera.position.set(1.65 * mobileScale, 1.0, -0.32);
        this.orbitControls.target.set(0, 0.9, -0.32);
        break;
      case 'tail':
        this.camera.position.set(1.85 * mobileScale, 1.05, -1.45 * mobileScale);
        this.orbitControls.target.set(0, 0.85, -0.68);
        break;
    }
    this.orbitControls.update();
  }

  public onFrame(cb: (dt: number, elapsed: number) => void): void {
    this.onFrameCallbacks.push(cb);
  }

  public capturePngDataUrl(transparentBackground = true): string {
    const prevPedestalVisible = this.pedestalGroup.visible;
    const prevSparklesVisible = this.sparklesMesh.visible;

    if (transparentBackground) {
      this.pedestalGroup.visible = false;
      this.sparklesMesh.visible = false;
    }

    this.outlineEffect.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');

    this.pedestalGroup.visible = prevPedestalVisible;
    this.sparklesMesh.visible = prevSparklesVisible;
    this.outlineEffect.render(this.scene, this.camera);

    return dataUrl;
  }

  /**
   * Renders just the pony (no stage, no sparkles, transparent background) into a new canvas,
   * framed to fill it. `view` 'hero' uses a fixed three-quarter front angle; 'current' keeps
   * the user's orbit direction.
   */
  public renderPortrait(width: number, height: number, view: 'hero' | 'current' = 'hero'): HTMLCanvasElement {
    const box = new THREE.Box3().setFromObject(this.ponyRoot);
    const center = box.getCenter(new THREE.Vector3());
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (i) =>
        new THREE.Vector3(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z
        )
    );
    const dir =
      view === 'current'
        ? this.camera.position.clone().sub(this.orbitControls.target).normalize()
        : new THREE.Vector3(0.95, 0.3, 1.0).normalize();

    const cam = new THREE.PerspectiveCamera(this.camera.fov, width / height, 0.05, 100);
    let dist = box.getSize(new THREE.Vector3()).length();
    // Two refinement passes: measure the projected extent and pull in/out so it fills ~90%.
    for (let pass = 0; pass < 3; pass++) {
      cam.position.copy(center).addScaledVector(dir, dist);
      cam.lookAt(center);
      cam.updateMatrixWorld();
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const c of corners) {
        const p = c.clone().project(cam);
        minX = Math.min(minX, p.x);
        maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y);
        maxY = Math.max(maxY, p.y);
      }
      // Re-aim at the projected center so the figure isn't off to one side.
      const offset = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, 0.5).unproject(cam);
      const shift = offset.sub(cam.position).normalize().multiplyScalar(dist).add(cam.position).sub(center);
      center.add(shift);
      const extent = Math.max(maxX - minX, maxY - minY) / 2;
      dist *= extent / 0.9;
    }
    cam.position.copy(center).addScaledVector(dir, dist);
    cam.lookAt(center);
    cam.updateProjectionMatrix();

    const prevSize = this.renderer.getSize(new THREE.Vector2());
    const prevRatio = this.renderer.getPixelRatio();
    const prevPedestal = this.pedestalGroup.visible;
    const prevSparkles = this.sparklesMesh.visible;
    this.pedestalGroup.visible = false;
    this.sparklesMesh.visible = false;
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(width, height, false);
    this.outlineEffect.render(this.scene, cam);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    out.getContext('2d')!.drawImage(this.renderer.domElement, 0, 0);

    this.pedestalGroup.visible = prevPedestal;
    this.sparklesMesh.visible = prevSparkles;
    this.renderer.setPixelRatio(prevRatio);
    this.renderer.setSize(prevSize.x, prevSize.y, false);
    this.outlineEffect.render(this.scene, this.camera);
    return out;
  }

  private handleResize = (): void => {
    const width = Math.max(this.container.clientWidth, 320);
    const height = Math.max(this.container.clientHeight, 320);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.outlineEffect.setSize(width, height);
  };

  private startLoop(): void {
    const tick = (): void => {
      this.animationFrameId = requestAnimationFrame(tick);
      const dt = Math.min(this.clock.getDelta(), 0.1);
      const elapsed = this.clock.getElapsedTime();

      if (this.turntableSpeed !== 0) {
        this.ponyRoot.rotation.y += this.turntableSpeed * dt;
      }

      this.sparklesMesh.rotation.y = elapsed * 0.1;

      for (const cb of this.onFrameCallbacks) {
        cb(dt, elapsed);
      }

      this.orbitControls.update();
      this.outlineEffect.render(this.scene, this.camera);
    };
    tick();
  }

  public dispose(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
    }
    window.removeEventListener('resize', this.handleResize);
    this.renderer.dispose();
  }
}
