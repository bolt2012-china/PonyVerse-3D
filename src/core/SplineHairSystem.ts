import * as THREE from 'three';
import { HairStrandConfig, PonyCharacterConfig } from '../types/pony';
import { createAnimeVectorMaterial } from './AnimeShaderUtils';
import { HairLock, HairMass, SCALP_CAP, buildHairMass } from './HairMass';
import type { HairMassRequest, HairMassResponse } from './hairMass.worker';

export interface BuiltHairStrand {
  config: HairStrandConfig;
  /** Tube for this strand alone. Hidden when the strand is part of the merged mass; still used for picking. */
  mesh: THREE.Mesh;
  curveLine: THREE.Line;
  controlHandles: THREE.Mesh[];
  anchorGroup: THREE.Group;
}

interface StrandFrames {
  points: THREE.Vector3[];
  across: THREE.Vector3[];
  through: THREE.Vector3[];
  radius: number[];
  length: number;
}

type HairRegion = 'mane' | 'tail';

interface BuiltMass {
  mesh: THREE.Mesh;
  anchor: THREE.Group;
  /** Strands in the mass, in the order the mass numbers its locks. */
  strands: HairStrandConfig[];
  mass: HairMass;
  /** Identifies the hair the mass was built from (shape only, not colours). */
  key: string;
  /** False while the coarse stand-in is shown. */
  fine: boolean;
}

/** A finished mass waiting to be built in the background. */
interface MassJob {
  id: number;
  region: HairRegion;
  key: string;
  locks: HairLock[];
}

/** Grid step of the finished mass, and of the quick stand-in shown until it is ready. */
const FINE_CELL = 0.011;
const DRAFT_CELL = 0.024;
/** How long a strand has to rest after an edit before the merged surface is rebuilt. */
const CATCH_UP_MS = 140;

/** Distance from the head centre up to which a lock wraps fully round the head, and where it stops. */
const HEAD_WRAP_FULL = 0.34;
const HEAD_WRAP_NONE = 0.45;

/** Strands with their own colour (hair ties) stay separate objects; the rest merge. */
function mergesIntoMass(strand: HairStrandConfig): boolean {
  return !strand.primaryColor;
}

/**
 * Hair and tail built from editable splines.
 * - Each strand is a Catmull-Rom curve with a twist-free frame carried along it.
 * - The strands of a region are meshed together as one sculpted mass (see HairMass), so the
 *   hair reads as a hairstyle and not as separate tubes.
 * - Every strand also keeps its own tube: invisible, used for picking in the viewport.
 */
export class SplineHairSystem {
  private gradientMap: THREE.DataTexture;
  private strandMap = new Map<string, BuiltHairStrand>();
  private masses = new Map<HairRegion, BuiltMass>();
  private anchors = new Map<HairRegion, THREE.Group>();
  /** Finished masses by hair shape, so going back to a hairstyle is instant. */
  private massCache = new Map<string, HairMass>();
  /** Regions edited since their mass was last built. */
  private stale = new Set<HairRegion>();
  private catchUpTimer: number | null = null;
  private worker: Worker | null = null;
  private workerBroken = false;
  private nextJobId = 1;
  private running: MassJob | null = null;
  /** Latest request per region; an older one that has not started yet is simply replaced. */
  private waiting = new Map<HairRegion, MassJob>();
  private settledWaiters: Array<() => void> = [];
  private lastConfig: PonyCharacterConfig | null = null;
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
    this.lastConfig = config;

    for (const strand of config.maneStrands) {
      this.createStrandInstance(strand, config, maneAnchor);
    }

    for (const strand of config.tailStrands) {
      this.createStrandInstance(strand, config, tailAnchor);
    }

    this.anchors.set('mane', maneAnchor);
    this.anchors.set('tail', tailAnchor);
    this.buildMass('mane', config, maneAnchor);
    this.buildMass('tail', config, tailAnchor);
    this.pump();

    this.setHandlesVisible(this.handlesVisible);
  }

  /**
   * (Re)builds the merged surface of one region. A hairstyle seen before comes straight from
   * the cache. Otherwise a quick coarse surface is shown at once and the finished one is
   * worked out in the background and swapped in when it is ready.
   */
  private buildMass(region: HairRegion, config: PonyCharacterConfig, anchor: THREE.Group): void {
    const all = region === 'mane' ? config.maneStrands : config.tailStrands;
    const strands = all.filter(mergesIntoMass);
    this.waiting.delete(region);
    if (strands.length === 0) {
      this.disposeMass(region);
      return;
    }

    const key = `${region}|${JSON.stringify(
      strands.map((s) => [s.points, s.baseRadius, s.flatness, s.twist, s.tipStyle ?? ''])
    )}`;
    const finished = this.massCache.get(key);
    if (finished) {
      this.showMass(region, config, anchor, strands, finished, key, true);
      return;
    }

    const locks = strands.map((s) => this.strandToLock(s));
    // Hairstyles made of many small locks cost more per grid point, so their preview is coarser.
    const cell = strands.length > 16 ? DRAFT_CELL * 1.35 : DRAFT_CELL;
    const draft = buildHairMass(locks, cell, region === 'mane' ? SCALP_CAP : undefined);
    if (draft) this.showMass(region, config, anchor, strands, draft, key, false);
    else this.disposeMass(region);
    this.waiting.set(region, { id: this.nextJobId++, region, key, locks });
    this.pump();
  }

  /** Puts a mass on screen, replacing whatever the region showed before. */
  private showMass(
    region: HairRegion,
    config: PonyCharacterConfig,
    anchor: THREE.Group,
    strands: HairStrandConfig[],
    mass: HairMass,
    key: string,
    fine: boolean
  ): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(mass.positions.slice(), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(mass.normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(mass.positions.length), 3));
    geometry.setAttribute('aStreak', new THREE.BufferAttribute(new Float32Array(mass.lock.length), 1));
    // Grooves are shaded between two locks only, not where a lock runs into the scalp cap.
    const joint = new Float32Array(mass.mix2.length);
    for (let v = 0; v < joint.length; v++) {
      joint[v] = mass.lock[v] >= 0 && mass.lock2[v] >= 0 ? mass.mix2[v] : 0;
    }
    geometry.setAttribute('aJoint', new THREE.BufferAttribute(joint, 1));
    geometry.setIndex(new THREE.BufferAttribute(mass.indices, 1));
    geometry.computeBoundingSphere();

    const old = this.masses.get(region);
    let mesh = old?.mesh;
    if (mesh && old?.anchor === anchor) {
      mesh.geometry.dispose();
      mesh.geometry = geometry;
    } else {
      if (old) this.disposeMass(region);
      mesh = new THREE.Mesh(geometry, this.createMassMaterial(config));
      mesh.name = region === 'mane' ? 'ManeMass' : 'TailMass';
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      anchor.add(mesh);
    }
    const built: BuiltMass = { mesh, anchor, strands, mass, key, fine };
    this.masses.set(region, built);
    this.paintMass(built, config);
  }

  /** Starts the next background build if none is running. */
  private pump(): void {
    while (!this.running) {
      const job = this.waiting.values().next().value;
      if (!job) break;
      this.waiting.delete(job.region);

      // Another request for the same hair may have finished in the meantime.
      const finished = this.massCache.get(job.key);
      if (finished) {
        this.swapInFinished(job, finished);
        continue;
      }

      this.running = job;
      const worker = this.getWorker();
      if (worker) {
        const request: HairMassRequest = {
          id: job.id,
          locks: job.locks,
          cell: FINE_CELL,
          scalpCap: job.region === 'mane',
        };
        worker.postMessage(request);
      } else {
        // No worker in this browser: build it here, after the coarse surface has been painted.
        window.setTimeout(() => {
          const cap = job.region === 'mane' ? SCALP_CAP : undefined;
          this.finishJob(job.id, buildHairMass(job.locks, FINE_CELL, cap));
        }, 40);
      }
    }
    if (!this.running && this.waiting.size === 0 && this.catchUpTimer === null) {
      for (const done of this.settledWaiters.splice(0)) done();
    }
  }

  private finishJob(id: number, mass: HairMass | null): void {
    const job = this.running;
    if (!job || job.id !== id) return;
    this.running = null;
    if (mass) {
      this.massCache.set(job.key, mass);
      if (this.massCache.size > 8) {
        const oldest = this.massCache.keys().next().value;
        if (oldest !== undefined) this.massCache.delete(oldest);
      }
      this.swapInFinished(job, mass);
    }
    this.pump();
  }

  /** Shows a finished mass if the region still shows the coarse version of the same hair. */
  private swapInFinished(job: MassJob, mass: HairMass): void {
    const shown = this.masses.get(job.region);
    const config = this.lastConfig;
    if (!shown || !config || shown.key !== job.key || shown.fine) return;
    this.showMass(job.region, config, shown.anchor, shown.strands, mass, job.key, true);
  }

  private getWorker(): Worker | null {
    if (this.workerBroken) return null;
    if (!this.worker) {
      try {
        const worker = new Worker(new URL('./hairMass.worker.ts', import.meta.url), { type: 'module' });
        worker.onmessage = (event: MessageEvent<HairMassResponse>) => {
          this.finishJob(event.data.id, event.data.mass);
        };
        worker.onerror = () => {
          // Fall back to building on the main thread, starting with the job that was lost.
          this.workerBroken = true;
          this.worker = null;
          worker.terminate();
          const lost = this.running;
          this.running = null;
          if (lost && !this.waiting.has(lost.region)) this.waiting.set(lost.region, lost);
          this.pump();
        };
        this.worker = worker;
      } catch {
        this.workerBroken = true;
        return null;
      }
    }
    return this.worker;
  }

  /** Resolves once the hair on screen is the finished surface (use before exporting or taking a picture). */
  public whenSettled(): Promise<void> {
    if (!this.running && this.waiting.size === 0 && this.catchUpTimer === null) {
      return Promise.resolve();
    }
    return new Promise((resolve) => this.settledWaiters.push(resolve));
  }

  /**
   * Toon material for the merged hair. The streak pattern is a per-vertex number (`aStreak`:
   * below 0.52 streak colour, below 1 second streak colour, above that the base colour) that
   * the fragment shader cuts into bands, so the stripes stay sharp however coarse the mesh is.
   */
  private createMassMaterial(config: PonyCharacterConfig): THREE.MeshToonMaterial {
    const material = createAnimeVectorMaterial(config.manePrimaryColor, this.gradientMap, {
      vertexColors: true,
      outlineThickness: 0.0044,
    });
    const uniforms = {
      uHairBase: { value: new THREE.Color() },
      uHairStreak: { value: new THREE.Color() },
      uHairTernary: { value: new THREE.Color() },
    };
    material.userData.hairUniforms = uniforms;
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aStreak;\nattribute float aJoint;\nvarying float vStreak;\nvarying float vJoint;'
        )
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvStreak = aStreak;\nvJoint = aJoint;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vStreak;\nvarying float vJoint;\nuniform vec3 uHairBase;\nuniform vec3 uHairStreak;\nuniform vec3 uHairTernary;'
        )
        .replace(
          '#include <color_fragment>',
          [
            'float streakEdge = fwidth(vStreak) * 0.7 + 1e-4;',
            'vec3 hairColor = mix(uHairStreak, uHairTernary, smoothstep(0.52 - streakEdge, 0.52 + streakEdge, vStreak));',
            'hairColor = mix(hairColor, uHairBase, smoothstep(1.0 - streakEdge, 1.0 + streakEdge, vStreak));',
            // A slightly deeper tone in the groove where two locks meet keeps the locks readable.
            'hairColor *= 1.0 - 0.14 * smoothstep(0.25, 0.48, vJoint);',
            'diffuseColor.rgb = hairColor;',
          ].join('\n')
        );
    };
    return material;
  }

  /**
   * Colours of the mass: base colour, with each lock's streak along one of its edges.
   * Writes the streak number for the shader and plain vertex colours for GLB export.
   */
  private paintMass(built: BuiltMass, config: PonyCharacterConfig): void {
    const { mass, strands } = built;
    const geometry = built.mesh.geometry;
    const colors = geometry.attributes.color as THREE.BufferAttribute;
    const streak = geometry.attributes.aStreak as THREE.BufferAttribute;
    const out = colors.array as Float32Array;
    const streakOut = streak.array as Float32Array;
    const base = new THREE.Color(config.manePrimaryColor);
    const secondary = new THREE.Color(config.maneSecondaryColor);
    const ternary = new THREE.Color(config.maneTernaryColor);
    const uniforms = (built.mesh.material as THREE.Material).userData.hairUniforms as
      | Record<string, { value: THREE.Color }>
      | undefined;
    if (uniforms) {
      uniforms.uHairBase.value.copy(base);
      uniforms.uHairStreak.value.copy(secondary);
      uniforms.uHairTernary.value.copy(ternary);
    }

    const NONE = 2;
    const streakAt = (owner: number, band: number): number => {
      if (owner < 0) return NONE;
      const ratio = strands[owner].streakRatio;
      return ratio > 0.01 ? Math.min(NONE, band / ratio) : NONE;
    };
    for (let v = 0; v < mass.lock.length; v++) {
      const own = streakAt(mass.lock[v], mass.band[v]);
      const s = own + (streakAt(mass.lock2[v], mass.band2[v]) - own) * mass.mix2[v];
      streakOut[v] = s;
      const c = s < 0.52 ? secondary : s < 1 ? ternary : base;
      out[v * 3] = c.r;
      out[v * 3 + 1] = c.g;
      out[v * 3 + 2] = c.b;
    }
    colors.needsUpdate = true;
    streak.needsUpdate = true;
  }

  private disposeMass(region: HairRegion): void {
    const built = this.masses.get(region);
    if (!built) return;
    built.anchor.remove(built.mesh);
    built.mesh.geometry.dispose();
    (built.mesh.material as THREE.Material).dispose();
    this.masses.delete(region);
  }

  /**
   * After an edit, lets the merged surface catch up once the strand has been still for a
   * moment. Until then the strand's own tube shows where it is going.
   */
  private scheduleCatchUp(): void {
    if (this.catchUpTimer !== null) window.clearTimeout(this.catchUpTimer);
    this.catchUpTimer = window.setTimeout(() => {
      this.catchUpTimer = null;
      const config = this.lastConfig;
      for (const region of this.stale) {
        const anchor = this.anchors.get(region);
        if (!config || !anchor) continue;
        this.buildMass(region, config, anchor);
        for (const built of this.strandMap.values()) {
          if (built.config.region === region) built.mesh.visible = !mergesIntoMass(built.config);
        }
      }
      this.stale.clear();
      this.pump();
    }, CATCH_UP_MS);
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
    mesh.visible = !mergesIntoMass(strand);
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
      idx++;
      if (!built.mesh.visible) continue;
      const oldGeo = built.mesh.geometry;
      built.mesh.geometry = this.generateBishopStrandGeometry(
        built.config,
        characterConfig.manePrimaryColor,
        characterConfig.maneSecondaryColor,
        characterConfig.maneTernaryColor,
        elapsedTime + (idx - 1) * 0.7
      );
      oldGeo.dispose();
    }

    // The merged surface sways in place: each vertex follows the wave of the lock it sits on.
    for (const built of this.masses.values()) {
      const { mass, strands } = built;
      const position = built.mesh.geometry.attributes.position as THREE.BufferAttribute;
      const out = position.array as Float32Array;
      const rest = mass.positions;
      for (let v = 0; v < mass.lock.length; v++) {
        const owner = mass.lock[v];
        if (owner < 0) continue;
        const nodes = strands[owner].points.length;
        const node = mass.along[v] * (nodes - 1);
        const w = node / nodes;
        const phase = elapsedTime + owner * 0.7;
        out[v * 3] = rest[v * 3] + Math.sin(phase * 2.2 + node) * 0.018 * w;
        out[v * 3 + 1] = rest[v * 3 + 1] + Math.cos(phase * 1.8 + node) * 0.014 * w;
      }
      position.needsUpdate = true;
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

    this.lastConfig = characterConfig;
    // While a strand is being changed its own tube stands in for it, which costs next to
    // nothing per frame; the merged surface follows once the strand has come to rest.
    built.mesh.visible = true;
    if (mergesIntoMass(built.config)) {
      this.stale.add(built.config.region);
      this.scheduleCatchUp();
    }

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

  /**
   * Centre line of a strand with a twist-free frame carried along it (parallel transport),
   * then turned by the strand's own twist. `across` is the wide direction of the lock,
   * `through` the thin one; `radius` is the half-width after the root-to-tip envelope.
   */
  private sampleFrames(strand: HairStrandConfig, wavePhase: number, segments: number): StrandFrames {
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
    const points = curve.getSpacedPoints(segments);
    const tangents: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      tangents.push(curve.getTangentAt(i / segments).normalize());
    }

    const t0 = tangents[0];
    const arbitrary =
      Math.abs(t0.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
    const n0 = new THREE.Vector3().crossVectors(t0, arbitrary).normalize();
    const normals: THREE.Vector3[] = [n0];
    const binormals: THREE.Vector3[] = [new THREE.Vector3().crossVectors(t0, n0).normalize()];

    const rotAxis = new THREE.Vector3();
    const q = new THREE.Quaternion();
    for (let i = 1; i <= segments; i++) {
      const prevT = tangents[i - 1];
      const currT = tangents[i];
      const prevN = normals[i - 1].clone();

      rotAxis.crossVectors(prevT, currT);
      if (rotAxis.lengthSq() > 1e-6) {
        rotAxis.normalize();
        q.setFromAxisAngle(rotAxis, Math.acos(THREE.MathUtils.clamp(prevT.dot(currT), -1, 1)));
        prevN.applyQuaternion(q);
      }
      prevN.addScaledVector(currT, -prevN.dot(currT)).normalize();
      normals.push(prevN);
      binormals.push(new THREE.Vector3().crossVectors(currT, prevN).normalize());
    }

    const blunt = strand.tipStyle === 'blunt';
    const across: THREE.Vector3[] = [];
    const through: THREE.Vector3[] = [];
    const radius: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      // Lock envelope: narrower at the root, full in the middle, tapering to the tip.
      let envelope: number;
      if (u < 0.14) {
        envelope = 0.55 + 0.45 * Math.sin((u / 0.14) * (Math.PI / 2));
      } else if (blunt) {
        envelope = 1 + 0.08 * Math.sin(((u - 0.14) / 0.86) * Math.PI * 0.85);
      } else {
        const t = (u - 0.14) / 0.86;
        envelope = Math.cos(t * (Math.PI / 2)) ** 0.82 * (1 + 0.16 * Math.sin(t * Math.PI));
      }
      radius.push(Math.max(0.002, strand.baseRadius * envelope));

      const twistAngle = u * strand.twist * Math.PI;
      const cosTwist = Math.cos(twistAngle);
      const sinTwist = Math.sin(twistAngle);
      across.push(
        new THREE.Vector3().addScaledVector(normals[i], cosTwist).addScaledVector(binormals[i], sinTwist)
      );
      through.push(
        new THREE.Vector3().addScaledVector(normals[i], -sinTwist).addScaledVector(binormals[i], cosTwist)
      );
    }
    return { points, across, through, radius, length: curve.getLength() };
  }

  /** The strand as input for the merged mass: sampled densely enough to follow its curls. */
  private strandToLock(strand: HairStrandConfig): HairLock {
    const rough = strand.points.reduce((sum, p, i) => {
      if (i === 0) return 0;
      const o = strand.points[i - 1];
      return sum + Math.hypot(p.x - o.x, p.y - o.y, p.z - o.z);
    }, 0);
    // Thick locks hide small kinks, so they get by with longer pieces.
    const thickness = strand.baseRadius * Math.min(1, strand.flatness);
    const spacing = THREE.MathUtils.clamp(0.4 * thickness, 0.028, 0.06);
    const segments = THREE.MathUtils.clamp(Math.ceil(rough / spacing), 8, 56);
    const frames = this.sampleFrames(strand, 0, segments);
    const count = segments + 1;
    const center = new Float32Array(count * 3);
    const across = new Float32Array(count * 3);
    const through = new Float32Array(count * 3);
    // Mane locks lying on the head cup round it: the wider the lock, the more its edges would
    // otherwise stand off the skull. The head is a ball round the origin of the mane's space.
    const bend = strand.region === 'mane' ? new Float32Array(count) : undefined;
    for (let i = 0; i < count; i++) {
      const p = frames.points[i];
      p.toArray(center, i * 3);
      frames.across[i].toArray(across, i * 3);
      frames.through[i].toArray(through, i * 3);
      if (bend) {
        const r = Math.max(p.length(), 0.2);
        // 1 while the lock is on the head, fading out as it leaves it.
        const near = 1 - THREE.MathUtils.smoothstep(r, HEAD_WRAP_FULL, HEAD_WRAP_NONE);
        bend[i] = (near * frames.through[i].dot(p)) / (2 * r * r);
      }
    }
    return {
      count,
      center,
      across,
      through,
      halfWidth: new Float32Array(frames.radius),
      flatness: strand.flatness,
      blunt: strand.tipStyle === 'blunt',
      bend,
    };
  }

  private generateBishopStrandGeometry(
    strand: HairStrandConfig,
    primaryHex: string,
    secondaryHex: string,
    ternaryHex: string,
    wavePhase: number
  ): THREE.BufferGeometry {
    const tubularSegments = 46;
    const radialSegments = 20;
    const frames = this.sampleFrames(strand, wavePhase, tubularSegments);
    const points = frames.points;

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
      const radius = frames.radius[i];
      const twistedN = frames.across[i];
      const twistedB = frames.through[i];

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
    if (this.catchUpTimer !== null) {
      window.clearTimeout(this.catchUpTimer);
      this.catchUpTimer = null;
    }
    this.stale.clear();
    // A build already running carries on and lands in the cache; nothing else is waited for.
    this.waiting.clear();
    for (const region of [...this.masses.keys()]) this.disposeMass(region);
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
