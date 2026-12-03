import * as THREE from 'three';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import {
  AccessoryPose,
  AccessorySlot,
  EditorInteractionMode,
  PonyCharacterConfig,
} from '../types/pony';
import { CutieMarkSystem } from './CutieMarkSystem';
import { EyeSystem } from './EyeSystem';
import { PonyRigReferences } from './PonyMeshBuilder';
import { SceneManager } from './SceneManager';
import { SplineHairSystem } from './SplineHairSystem';

export interface DirectEditCallbacks {
  onConfigMutated: (commitHistory: boolean) => void;
  onStrandSelected: (strandId: string | null, pointIndex: number | null) => void;
  onModeChanged: (mode: EditorInteractionMode) => void;
  onStatusToast: (msg: string) => void;
  onHairToolChanged?: (tool: 'translate' | 'rotate') => void;
  onAccessoryTargetChanged?: (slot: AccessorySlot) => void;
}

/**
 * Direct Viewport Mouse Click & Drag Controller.
 * Allows users to directly edit:
 * 1. Mane & Tail 3D splines (via TransformControls gizmo or direct plane dragging + mousewheel thickness)
 * 2. Eye gaze direction & pupil/iris scale directly on the 3D eye surface
 * 3. Cutie Mark position, scale, and rotation directly on the pony's flank surface
 */
export class DirectEditController {
  private sceneManager: SceneManager;
  private hairSystem: SplineHairSystem;
  private eyeSystem: EyeSystem;
  private cutieMarkSystem: CutieMarkSystem;
  private callbacks: DirectEditCallbacks;

  private config: PonyCharacterConfig;
  private rig: PonyRigReferences | null = null;
  private mode: EditorInteractionMode = 'hair_spline';

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private transformControls: TransformControls;

  // Whole-strand edit: the gizmo drives a pivot at the root, and the pivot's
  // transform since the last commit is applied to a snapshot of the strand points.
  private hairTool: 'translate' | 'rotate' = 'translate';
  private accessorySlot: AccessorySlot = 'headwear';
  private accessoryTool: 'translate' | 'rotate' = 'translate';
  private strandPivot = new THREE.Object3D();
  private pivotStrandId: string | null = null;
  private pivotRoot = new THREE.Vector3();
  private pivotSnapshot: THREE.Vector3[] = [];

  // Surface dragging state for Eye and Cutie Mark
  private isDraggingEye = false;
  private isDraggingCutieMark = false;
  private dragStartPointer = new THREE.Vector2();
  private dragStartGaze = { x: 0, y: 0 };

  constructor(
    sceneManager: SceneManager,
    hairSystem: SplineHairSystem,
    eyeSystem: EyeSystem,
    cutieMarkSystem: CutieMarkSystem,
    initialConfig: PonyCharacterConfig,
    callbacks: DirectEditCallbacks
  ) {
    this.sceneManager = sceneManager;
    this.hairSystem = hairSystem;
    this.eyeSystem = eyeSystem;
    this.cutieMarkSystem = cutieMarkSystem;
    this.config = initialConfig;
    this.callbacks = callbacks;

    this.transformControls = new TransformControls(
      this.sceneManager.camera,
      this.sceneManager.renderer.domElement
    );
    this.transformControls.setSize(0.72);
    this.transformControls.setMode('translate');
    this.sceneManager.scene.add(this.transformControls.getHelper());

    // Disable OrbitControls while dragging 3D spline handle
    this.transformControls.addEventListener('dragging-changed', (event) => {
      const isDragging = Boolean(event.value);
      this.sceneManager.orbitControls.enabled = !isDragging;
      if (!isDragging) {
        if (this.transformControls.object === this.strandPivot && this.pivotStrandId) {
          this.resetPivot(this.pivotStrandId);
        }
        this.callbacks.onConfigMutated(true);
      }
    });

    this.transformControls.addEventListener('objectChange', () => {
      const obj = this.transformControls.object;
      if (obj === this.strandPivot) {
        this.applyPivotToStrand();
        return;
      }
      if (obj?.name.startsWith('Accessory_')) {
        this.writeAccessoryPose(obj);
        return;
      }
      if (!obj || !obj.userData?.isHairControlHandle) return;

      const strandId = obj.userData.strandId as string;
      const pointIndex = obj.userData.pointIndex as number;
      const built = this.hairSystem.getBuiltStrand(strandId);
      if (!built) return;

      const pt = built.config.points[pointIndex];
      if (pt) {
        pt.x = Number(obj.position.x.toFixed(4));
        pt.y = Number(obj.position.y.toFixed(4));
        pt.z = Number(obj.position.z.toFixed(4));
        this.hairSystem.updateStrandGeometry(strandId, this.config);
        this.callbacks.onConfigMutated(false);
      }
    });

    this.bindDomEvents();
    window.addEventListener('keydown', this.onKeyDown);
  }

  public getHairTool(): 'translate' | 'rotate' {
    return this.hairTool;
  }

  public setHairTool(tool: 'translate' | 'rotate'): void {
    this.hairTool = tool;
    this.callbacks.onHairToolChanged?.(tool);
    if (this.mode !== 'hair_spline') return;
    const { strandId, pointIndex } = this.hairSystem.getSelection();
    if (strandId) {
      this.selectHairNode(strandId, tool === 'rotate' ? 0 : pointIndex ?? 0);
    }
    this.callbacks.onStatusToast(tool === 'rotate' ? '旋转整缕（绕根部）' : '移动控制点；选根部则整缕平移');
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
    const key = event.key.toLowerCase();
    if (this.mode === 'accessory') {
      if (key === 'r') this.editAccessory(this.accessorySlot, 'rotate');
      else if (key === 'g' || key === 't') this.editAccessory(this.accessorySlot, 'translate');
      return;
    }
    if (this.mode !== 'hair_spline') return;
    if (key === 'r') this.setHairTool('rotate');
    else if (key === 'g' || key === 't') this.setHairTool('translate');
  };

  private resetPivot(strandId: string): void {
    const built = this.hairSystem.getBuiltStrand(strandId);
    if (!built) return;
    if (this.strandPivot.parent !== built.anchorGroup) {
      built.anchorGroup.add(this.strandPivot);
    }
    const root = built.config.points[0];
    this.pivotStrandId = strandId;
    this.pivotRoot.set(root.x, root.y, root.z);
    this.pivotSnapshot = built.config.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    this.strandPivot.position.copy(this.pivotRoot);
    this.strandPivot.quaternion.identity();
    this.strandPivot.scale.setScalar(1);
    this.strandPivot.updateMatrix();
  }

  private applyPivotToStrand(): void {
    if (!this.pivotStrandId) return;
    const built = this.hairSystem.getBuiltStrand(this.pivotStrandId);
    if (!built) return;
    this.strandPivot.updateMatrix();
    const m = new THREE.Matrix4()
      .copy(this.strandPivot.matrix)
      .multiply(new THREE.Matrix4().makeTranslation(-this.pivotRoot.x, -this.pivotRoot.y, -this.pivotRoot.z));
    const v = new THREE.Vector3();
    built.config.points.forEach((pt, idx) => {
      const src = this.pivotSnapshot[idx];
      if (!src) return;
      v.copy(src).applyMatrix4(m);
      pt.x = Number(v.x.toFixed(4));
      pt.y = Number(v.y.toFixed(4));
      pt.z = Number(v.z.toFixed(4));
    });
    this.hairSystem.updateStrandGeometry(this.pivotStrandId, this.config);
    this.callbacks.onConfigMutated(false);
  }

  public setRigAndConfig(rig: PonyRigReferences, config: PonyCharacterConfig): void {
    this.rig = rig;
    this.config = config;
    this.rebindActiveSelection();
  }

  public setMode(mode: EditorInteractionMode): void {
    this.mode = mode;
    this.transformControls.detach();

    this.hairSystem.setHandlesVisible(mode === 'hair_spline');
    this.eyeSystem.setEditHighlight(mode === 'eye_gaze');
    this.cutieMarkSystem.setGizmoVisible(mode === 'cutie_mark');

    const isTouch = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 960;
    if (mode === 'hair_spline') {
      this.rebindActiveSelection();
      this.callbacks.onStatusToast(
        isTouch ? '点头发选中；拖粉色发根整缕移动' : '点一缕头发选中；拖粉色根部整缕平移，按 R 旋转、G 移动'
      );
    } else if (mode === 'eye_gaze') {
      this.sceneManager.focusCameraOn('head');
      this.callbacks.onStatusToast(
        isTouch ? '在眼睛上拖动改视线' : '在眼睛上拖动改视线，滚轮调虹膜'
      );
    } else if (mode === 'cutie_mark') {
      this.sceneManager.focusCameraOn('flank');
      this.callbacks.onStatusToast(
        isTouch ? '在臀部拖动标志换位置' : '拖动标志换位置，滚轮缩放，Shift+滚轮旋转'
      );
    } else if (mode === 'accessory') {
      this.attachAccessoryGizmo(true);
    } else {
      this.callbacks.onStatusToast(
        isTouch ? '单指拖动旋转，双指缩放与平移' : '拖动旋转，右键平移，滚轮缩放'
      );
    }

    this.callbacks.onModeChanged(mode);
  }

  public getMode(): EditorInteractionMode {
    return this.mode;
  }

  public getAccessorySlot(): AccessorySlot {
    return this.accessorySlot;
  }

  public getAccessoryTool(): 'translate' | 'rotate' {
    return this.accessoryTool;
  }

  /** Remember which slot the next 移动/旋转 acts on. Rebinds the gizmo if already editing. */
  public rememberAccessorySlot(slot: AccessorySlot): void {
    this.accessorySlot = slot;
    if (this.mode === 'accessory') this.attachAccessoryGizmo(true);
    else this.callbacks.onAccessoryTargetChanged?.(slot);
  }

  public editAccessory(slot: AccessorySlot, tool: 'translate' | 'rotate'): void {
    const entering = this.mode !== 'accessory';
    const slotChanged = slot !== this.accessorySlot;
    this.accessorySlot = slot;
    this.accessoryTool = tool;
    if (entering) this.setMode('accessory');
    else this.attachAccessoryGizmo(slotChanged);
  }

  private accessorySlotOf(obj: THREE.Object3D): AccessorySlot | null {
    let cur: THREE.Object3D | null = obj;
    while (cur) {
      if (cur.name.startsWith('Accessory_')) {
        const slot = cur.name.slice('Accessory_'.length);
        if (slot === 'headwear' || slot === 'eyewear' || slot === 'neckwear' || slot === 'legwear') {
          return slot;
        }
      }
      cur = cur.parent;
    }
    return null;
  }

  private findAccessoryPivots(slot: AccessorySlot): THREE.Object3D[] {
    if (!this.rig) return [];
    const found: THREE.Object3D[] = [];
    const name = `Accessory_${slot}`;
    this.rig.rootGroup.traverse((obj) => {
      if (obj.name === name) found.push(obj);
    });
    return found;
  }

  private attachAccessoryGizmo(focus: boolean): void {
    this.transformControls.detach();
    let pivots = this.findAccessoryPivots(this.accessorySlot);
    if (pivots.length === 0) {
      const order: AccessorySlot[] = ['headwear', 'eyewear', 'neckwear', 'legwear'];
      for (const candidate of order) {
        const found = this.findAccessoryPivots(candidate);
        if (found.length > 0) {
          this.accessorySlot = candidate;
          pivots = found;
          break;
        }
      }
    }
    this.transformControls.setMode(this.accessoryTool);
    this.callbacks.onAccessoryTargetChanged?.(this.accessorySlot);
    if (pivots.length === 0) {
      this.callbacks.onStatusToast('先给小马戴上一件配饰，再来移动或旋转');
      return;
    }
    this.transformControls.attach(pivots[0]);
    if (focus) {
      this.sceneManager.focusCameraOn(this.accessorySlot === 'legwear' ? 'full' : 'head');
    }
    const label = { headwear: '头饰', eyewear: '眼镜', neckwear: '颈饰', legwear: '腿饰' }[
      this.accessorySlot
    ];
    const verb = this.accessoryTool === 'rotate' ? '旋转' : '移动';
    this.callbacks.onStatusToast(`${verb}${label}：拖坐标轴，R 旋转，G 移动`);
  }

  private writeAccessoryPose(obj: THREE.Object3D): void {
    const basePos = obj.userData.accBasePosition as THREE.Vector3 | undefined;
    const baseQuat = obj.userData.accBaseQuaternion as THREE.Quaternion | undefined;
    if (!basePos || !baseQuat) return;
    const offset = obj.position.clone().sub(basePos);
    const userQ = baseQuat.clone().invert().multiply(obj.quaternion);
    const euler = new THREE.Euler().setFromQuaternion(userQ, 'XYZ');
    const pose: AccessoryPose = {
      x: Number(offset.x.toFixed(4)),
      y: Number(offset.y.toFixed(4)),
      z: Number(offset.z.toFixed(4)),
      rx: Number(euler.x.toFixed(4)),
      ry: Number(euler.y.toFixed(4)),
      rz: Number(euler.z.toFixed(4)),
    };
    const slot = this.accessorySlotOf(obj);
    if (!slot) return;
    if (slot === 'headwear') this.config.accessories.headwearPose = pose;
    else if (slot === 'eyewear') this.config.accessories.eyewearPose = pose;
    else if (slot === 'neckwear') this.config.accessories.neckwearPose = pose;
    else this.config.accessories.legwearPose = pose;

    if (slot === 'legwear' && this.rig) {
      this.rig.rootGroup.traverse((other) => {
        if (other !== obj && other.name === 'Accessory_legwear') {
          other.position.copy(obj.position);
          other.quaternion.copy(obj.quaternion);
        }
      });
    }
    this.callbacks.onConfigMutated(false);
  }

  private rebindActiveSelection(): void {
    if (this.mode === 'accessory') {
      this.attachAccessoryGizmo(false);
      return;
    }
    if (this.mode !== 'hair_spline') {
      this.transformControls.detach();
      return;
    }
    const { strandId, pointIndex } = this.hairSystem.getSelection();
    if (strandId && this.hairSystem.getBuiltStrand(strandId)) {
      this.selectHairNode(strandId, pointIndex ?? 0);
      return;
    }
    const firstStrand = this.config.maneStrands[0];
    if (firstStrand) {
      this.selectHairNode(firstStrand.id, 0);
    } else {
      this.hairSystem.setSelection(null, null);
      this.transformControls.detach();
    }
  }

  public selectHairNode(strandId: string, pointIndex: number): void {
    const built = this.hairSystem.getBuiltStrand(strandId);
    if (!built) return;
    const clampedIdx =
      this.hairTool === 'rotate'
        ? 0
        : Math.max(0, Math.min(pointIndex, built.config.points.length - 1));
    this.hairSystem.setSelection(strandId, clampedIdx);
    if (this.mode === 'hair_spline') {
      if (clampedIdx === 0) {
        this.resetPivot(strandId);
        this.transformControls.setMode(this.hairTool);
        this.transformControls.attach(this.strandPivot);
      } else {
        this.transformControls.setMode('translate');
        this.transformControls.attach(built.controlHandles[clampedIdx]);
      }
    }
    this.callbacks.onStrandSelected(strandId, clampedIdx);
  }

  private bindDomEvents(): void {
    const dom = this.sceneManager.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    dom.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
  }

  private updatePointerNdc(event: PointerEvent | WheelEvent): void {
    const rect = this.sceneManager.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  }

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || !this.rig) return;
    this.updatePointerNdc(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.sceneManager.camera);

    if (this.mode === 'accessory') {
      if ((this.transformControls as unknown as { axis: string | null }).axis !== null) return;
      const hits = this.raycaster.intersectObject(this.rig.rootGroup, true);
      for (const hit of hits) {
        const slot = this.accessorySlotOf(hit.object);
        if (!slot) continue;
        if (slot !== this.accessorySlot) {
          this.accessorySlot = slot;
          this.attachAccessoryGizmo(false);
        }
        return;
      }
      return;
    }

    // 1. Hair Spline Mode: pick control handle or hair strand mesh
    if (this.mode === 'hair_spline') {
      if ((this.transformControls as unknown as { axis: string | null }).axis !== null) {
        // User clicked directly on the TransformControls 3D arrows
        return;
      }

      const handles = this.hairSystem.getVisibleControlHandles();
      const handleHits = this.raycaster.intersectObjects(handles, false);
      if (handleHits.length > 0) {
        const hitObj = handleHits[0].object;
        const strandId = hitObj.userData.strandId as string;
        const pointIndex = hitObj.userData.pointIndex as number;
        this.selectHairNode(strandId, pointIndex);
        return;
      }

      // Clicking another strand selects it (root first); clicking the selected
      // strand picks its nearest control node.
      const strandMeshes = this.hairSystem.getAllStrandMeshes();
      const meshHits = this.raycaster.intersectObjects(strandMeshes, false);
      if (meshHits.length > 0) {
        const hit = meshHits[0];
        const strandId = hit.object.userData.strandId as string;
        const built = this.hairSystem.getBuiltStrand(strandId);
        if (built && strandId !== this.hairSystem.getSelection().strandId) {
          this.selectHairNode(strandId, 0);
        } else if (built) {
          let bestIdx = built.controlHandles.length - 1;
          let bestDist = Infinity;
          const worldPt = new THREE.Vector3();
          built.controlHandles.forEach((h, idx) => {
            h.getWorldPosition(worldPt);
            const d = worldPt.distanceToSquared(hit.point);
            if (d < bestDist) {
              bestDist = d;
              bestIdx = idx;
            }
          });
          this.selectHairNode(strandId, bestIdx);
        }
      }
      return;
    }

    // 2. Eye Gaze Edit Mode: click and drag on eye surface or head to steer iris/pupil gaze
    if (this.mode === 'eye_gaze') {
      const targets = [
        ...this.eyeSystem.getInteractiveEyeMeshes(),
        this.rig.headMesh,
      ];
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        this.isDraggingEye = true;
        this.sceneManager.orbitControls.enabled = false;
        this.sceneManager.renderer.domElement.setPointerCapture?.(event.pointerId);
        this.dragStartPointer.copy(this.pointerNdc);
        this.dragStartGaze = {
          x: this.config.eye.gazeX,
          y: this.config.eye.gazeY,
        };
      }
      return;
    }

    // 3. Cutie Mark Surface Drag Mode: raycast directly against pony body flank mesh
    if (this.mode === 'cutie_mark') {
      const hits = this.raycaster.intersectObject(this.rig.bodyMesh, false);
      if (hits.length > 0) {
        this.isDraggingCutieMark = true;
        this.sceneManager.orbitControls.enabled = false;
        this.sceneManager.renderer.domElement.setPointerCapture?.(event.pointerId);
        this.applyCutieMarkHitPoint(hits[0].point);
      }
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    if (!this.rig) return;
    this.updatePointerNdc(event);

    if (this.isDraggingEye) {
      const dx = (this.pointerNdc.x - this.dragStartPointer.x) * 1.6;
      const dy = (this.pointerNdc.y - this.dragStartPointer.y) * 1.6;
      this.config.eye.gazeX = Number(
        THREE.MathUtils.clamp(this.dragStartGaze.x + dx, -0.42, 0.42).toFixed(3)
      );
      this.config.eye.gazeY = Number(
        THREE.MathUtils.clamp(this.dragStartGaze.y + dy, -0.42, 0.42).toFixed(3)
      );
      this.eyeSystem.updateEyes(this.config);
      this.callbacks.onConfigMutated(false);
      return;
    }

    if (this.isDraggingCutieMark) {
      this.raycaster.setFromCamera(this.pointerNdc, this.sceneManager.camera);
      const hits = this.raycaster.intersectObject(this.rig.bodyMesh, false);
      if (hits.length > 0) {
        this.applyCutieMarkHitPoint(hits[0].point);
      }
    }
  };

  private onPointerUp = (): void => {
    if (this.isDraggingEye) {
      this.isDraggingEye = false;
      this.sceneManager.orbitControls.enabled = true;
      this.callbacks.onConfigMutated(true);
    }
    if (this.isDraggingCutieMark) {
      this.isDraggingCutieMark = false;
      this.sceneManager.orbitControls.enabled = true;
      this.callbacks.onConfigMutated(true);
    }
  };

  private onWheel = (event: WheelEvent): void => {
    if (!this.rig) return;
    this.updatePointerNdc(event);
    this.raycaster.setFromCamera(this.pointerNdc, this.sceneManager.camera);

    // In Hair Spline Mode: wheel over a hair strand or handle adjusts strand thickness or twist
    if (this.mode === 'hair_spline') {
      const targets = [
        ...this.hairSystem.getVisibleControlHandles(),
        ...this.hairSystem.getAllStrandMeshes(),
      ];
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        event.preventDefault();
        const strandId = hits[0].object.userData.strandId as string;
        const built = this.hairSystem.getBuiltStrand(strandId);
        if (built) {
          const delta = event.deltaY < 0 ? 1 : -1;
          if (event.shiftKey) {
            built.config.twist = Number(
              THREE.MathUtils.clamp(built.config.twist + delta * 0.15, -3.0, 3.0).toFixed(2)
            );
          } else {
            built.config.baseRadius = Number(
              THREE.MathUtils.clamp(
                built.config.baseRadius + delta * 0.008,
                0.04,
                0.28
              ).toFixed(3)
            );
          }
          this.hairSystem.updateStrandGeometry(strandId, this.config);
          this.callbacks.onConfigMutated(true);
        }
      }
      return;
    }

    // In Eye Mode: wheel over eye adjusts iris/pupil size
    if (this.mode === 'eye_gaze') {
      const hits = this.raycaster.intersectObjects(
        [...this.eyeSystem.getInteractiveEyeMeshes(), this.rig.headMesh],
        false
      );
      if (hits.length > 0) {
        event.preventDefault();
        const delta = event.deltaY < 0 ? 0.04 : -0.04;
        if (event.shiftKey) {
          this.config.eye.pupilScale = Number(
            THREE.MathUtils.clamp(this.config.eye.pupilScale + delta, 0.35, 1.35).toFixed(2)
          );
        } else {
          this.config.eye.irisScale = Number(
            THREE.MathUtils.clamp(this.config.eye.irisScale + delta, 0.65, 1.3).toFixed(2)
          );
        }
        this.eyeSystem.updateEyes(this.config);
        this.callbacks.onConfigMutated(true);
      }
      return;
    }

    // In Cutie Mark Mode: wheel over body scales or rotates the Cutie Mark decal
    if (this.mode === 'cutie_mark') {
      const hits = this.raycaster.intersectObject(this.rig.bodyMesh, false);
      if (hits.length > 0) {
        event.preventDefault();
        if (event.shiftKey) {
          const rotDelta = event.deltaY < 0 ? 0.1 : -0.1;
          this.config.cutieMark.rotation = Number(
            (this.config.cutieMark.rotation + rotDelta).toFixed(2)
          );
        } else {
          const scaleDelta = event.deltaY < 0 ? 0.015 : -0.015;
          this.config.cutieMark.scale = Number(
            THREE.MathUtils.clamp(
              this.config.cutieMark.scale + scaleDelta,
              0.08,
              0.48
            ).toFixed(3)
          );
        }
        void this.cutieMarkSystem.updateCutieMark(
          this.config,
          this.rig.bodyMesh,
          this.rig.rootGroup
        );
        this.callbacks.onConfigMutated(true);
      }
    }
  };

  private applyCutieMarkHitPoint(worldPoint: THREE.Vector3): void {
    if (!this.rig) return;
    const localPt = this.rig.rootGroup.worldToLocal(worldPoint.clone());
    // Constrain to flank region so it stays on the side of the body
    this.config.cutieMark.position = {
      x: Number(Math.max(0.14, Math.abs(localPt.x)).toFixed(3)),
      y: Number(THREE.MathUtils.clamp(localPt.y, 0.55, 1.35).toFixed(3)),
      z: Number(THREE.MathUtils.clamp(localPt.z, -0.68, 0.15).toFixed(3)),
    };
    void this.cutieMarkSystem.updateCutieMark(
      this.config,
      this.rig.bodyMesh,
      this.rig.rootGroup
    );
    this.callbacks.onConfigMutated(false);
  }
}
