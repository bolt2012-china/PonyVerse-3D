import type { Object3D } from 'three';
import { CutieMarkSystem } from './core/CutieMarkSystem';
import { DirectEditController } from './core/DirectEditController';
import { EyeSystem } from './core/EyeSystem';
import { PonyMeshBuilder, PonyRigReferences } from './core/PonyMeshBuilder';
import { SceneManager } from './core/SceneManager';
import { SplineHairSystem } from './core/SplineHairSystem';
import {
  BODY_TYPE_PRESETS,
  BUILTIN_CUTIE_MARKS,
  CHARACTER_TEMPLATES,
  EYE_SHAPE_PRESETS,
  SPECIES_PRESETS,
  buildManePresetStrands,
  buildTailPresetStrands,
} from './data/mlpLorePresets';
import { CharacterPonifier } from './services/CharacterPonifier';
import { Hunyuan3DService } from './services/Hunyuan3DService';
import { composeSharePoster } from './services/SharePoster';
import { MANE_STRAND_TEMPLATES, mirrorStrandShape } from './data/strandTemplates';
import {
  EditorInteractionMode,
  EyewearId,
  HairStrandConfig,
  HeadwearId,
  LegwearId,
  ManePresetId,
  NeckwearId,
  PonyBodyType,
  PonyCharacterConfig,
  PonyEyeShape,
  EyeExpression,
  MouthExpression,
  PonySpecies,
  TailPresetId,
} from './types/pony';
import {
  exportPngDataUrl,
  exportPonyConfigJson,
  exportPonyToGlb,
} from './utils/exporters';

class ManyPonyStudioApp {
  private sceneManager: SceneManager;
  private meshBuilder: PonyMeshBuilder;
  private hairSystem: SplineHairSystem;
  private eyeSystem: EyeSystem;
  private cutieMarkSystem: CutieMarkSystem;
  private directEditController: DirectEditController;
  private hunyuanService: Hunyuan3DService;
  private ponifier: CharacterPonifier;
  private sharePosterBlob: Blob | null = null;
  private shareView: 'hero' | 'current' = 'hero';
  /** Set while an imported mesh (without editable pony data) is the only thing on stage. */
  private importedGlb: Object3D | null = null;
  private importedGlbLabel: string | null = null;
  private warnedWhileImported = false;

  private config: PonyCharacterConfig;
  private currentRig: PonyRigReferences | null = null;
  private undoStack: string[] = [];
  private redoStack: string[] = [];
  private turntableActive = false;

  constructor() {
    const container = document.getElementById('canvas-container');
    if (!container) {
      throw new Error('Missing #canvas-container');
    }

    this.config = CHARACTER_TEMPLATES[0].createConfig();
    this.undoStack.push(JSON.stringify(this.config));

    this.sceneManager = new SceneManager(container);
    this.meshBuilder = new PonyMeshBuilder(this.sceneManager.toonGradientMap);
    this.hairSystem = new SplineHairSystem(this.sceneManager.toonGradientMap);
    this.eyeSystem = new EyeSystem();
    this.cutieMarkSystem = new CutieMarkSystem();
    this.hunyuanService = new Hunyuan3DService();
    this.ponifier = new CharacterPonifier();

    this.directEditController = new DirectEditController(
      this.sceneManager,
      this.hairSystem,
      this.eyeSystem,
      this.cutieMarkSystem,
      this.config,
      {
        onConfigMutated: (commitHistory) => {
          this.syncUiFromConfig();
          if (commitHistory) {
            this.pushHistorySnapshot();
          }
        },
        onStrandSelected: (strandId) => {
          this.syncSelectedStrandPanel(strandId);
        },
        onModeChanged: (mode) => {
          this.updateModeButtonsUI(mode);
          this.syncAccessoryEditUi();
        },
        onAccessoryTargetChanged: () => {
          this.syncAccessoryEditUi();
        },
        onStatusToast: (msg) => {
          this.showToast(msg);
        },
        onHairToolChanged: (tool) => {
          document
            .getElementById('btn-hair-tool-translate')
            ?.classList.toggle('active', tool === 'translate');
          document
            .getElementById('btn-hair-tool-rotate')
            ?.classList.toggle('active', tool === 'rotate');
        },
      }
    );

    // Ethereal (Celestia/Luna style) hair animation
    this.sceneManager.onFrame((_dt, elapsed) => {
      if (this.config.etherealHairFlow) {
        this.hairSystem.animateHairBreeze(this.config, elapsed);
      }
    });

    this.initSelectOptions();
    this.rebuildEntirePony();
    this.bindUiEvents();
    this.syncUiFromConfig();
    this.directEditController.setMode('camera');
    this.sceneManager.focusCameraOn('full');
  }

  private pushHistorySnapshot(): void {
    const snap = JSON.stringify(this.config);
    if (this.undoStack[this.undoStack.length - 1] === snap) return;
    this.undoStack.push(snap);
    if (this.undoStack.length > 40) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.updateUndoRedoButtons();
  }

  private undo(): void {
    if (this.undoStack.length <= 1) return;
    const current = this.undoStack.pop()!;
    this.redoStack.push(current);
    const prev = this.undoStack[this.undoStack.length - 1];
    this.config = JSON.parse(prev) as PonyCharacterConfig;
    this.rebuildEntirePony();
    this.syncUiFromConfig();
    this.updateUndoRedoButtons();
  }

  private redo(): void {
    if (this.redoStack.length === 0) return;
    const next = this.redoStack.pop()!;
    this.undoStack.push(next);
    this.config = JSON.parse(next) as PonyCharacterConfig;
    this.rebuildEntirePony();
    this.syncUiFromConfig();
    this.updateUndoRedoButtons();
  }

  private updateUndoRedoButtons(): void {
    const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
    const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
    if (btnUndo) btnUndo.disabled = this.undoStack.length <= 1;
    if (btnRedo) btnRedo.disabled = this.redoStack.length === 0;
  }

  private rebuildEntirePony(): void {
    if (this.importedGlb?.parent) this.importedGlb.removeFromParent();

    while (this.sceneManager.ponyRoot.children.length > 0) {
      const child = this.sceneManager.ponyRoot.children[0];
      this.sceneManager.ponyRoot.remove(child);
    }

    this.currentRig = this.meshBuilder.buildPonyRig(this.config);
    this.sceneManager.ponyRoot.add(this.currentRig.rootGroup);

    this.hairSystem.buildAllHair(
      this.config,
      this.currentRig.maneAnchor,
      this.currentRig.tailAnchor
    );

    this.eyeSystem.mountEyes(
      this.config,
      this.currentRig.leftEyeAnchor,
      this.currentRig.rightEyeAnchor,
      this.currentRig.headMesh
    );

    void this.cutieMarkSystem.updateCutieMark(
      this.config,
      this.currentRig.bodyMesh,
      this.currentRig.rootGroup
    );

    this.directEditController.setRigAndConfig(this.currentRig, this.config);
    this.applyImportedGlbVisibility();
    if (this.importedGlb && !this.warnedWhileImported) {
      this.warnedWhileImported = true;
      this.showToast('改动已记下。画面仍是导入的模型，点「移除 GLB」查看可编辑小马');
    }
  }

  /** While an imported mesh is active, the procedural pony stays off the stage so the two never overlap. */
  private applyImportedGlbVisibility(): void {
    const rig = this.currentRig?.rootGroup;
    if (!rig) return;
    if (this.importedGlb) {
      rig.removeFromParent();
      this.sceneManager.ponyRoot.add(this.importedGlb);
      return;
    }
    if (rig.parent !== this.sceneManager.ponyRoot) {
      this.sceneManager.ponyRoot.add(rig);
    }
  }

  private showOnlyImportedGlb(model: Object3D, label: string): void {
    if (this.importedGlb && this.importedGlb !== model) this.disposeObject3D(this.importedGlb);
    this.importedGlb?.removeFromParent();
    this.importedGlb = model;
    this.importedGlbLabel = label;
    this.warnedWhileImported = false;
    this.applyImportedGlbVisibility();
    if (this.directEditController.getMode() !== 'camera') {
      this.directEditController.setMode('camera');
    }
    this.syncStageBadge();
    this.sceneManager.focusCameraOn('full');
  }

  private clearImportedGlb(): void {
    if (this.importedGlb) this.disposeObject3D(this.importedGlb);
    this.importedGlb?.removeFromParent();
    this.importedGlb = null;
    this.importedGlbLabel = null;
    this.warnedWhileImported = false;
    this.applyImportedGlbVisibility();
    this.syncStageBadge();
    this.sceneManager.focusCameraOn('full');
  }

  private disposeObject3D(root: Object3D): void {
    root.traverse((node) => {
      const mesh = node as Object3D & {
        isMesh?: boolean;
        geometry?: { dispose: () => void };
        material?: { dispose: () => void; isTexture?: boolean } | { dispose: () => void }[];
      };
      if (!mesh.isMesh) return;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
      for (const material of materials) {
        const record = material as unknown as Record<string, { isTexture?: boolean; dispose?: () => void } | undefined>;
        for (const value of Object.values(record)) {
          if (value && typeof value === 'object' && value.isTexture) value.dispose?.();
        }
        material.dispose();
      }
    });
  }

  private restoreEditablePony(config: PonyCharacterConfig): void {
    if (this.importedGlb) this.disposeObject3D(this.importedGlb);
    this.importedGlb?.removeFromParent();
    this.importedGlb = null;
    this.importedGlbLabel = null;
    this.config = config;
    this.rebuildEntirePony();
    this.syncUiFromConfig();
    this.pushHistorySnapshot();
    this.sceneManager.focusCameraOn('full');
  }

  private initSelectOptions(): void {
    const presetGrid = document.getElementById('character-preset-grid')!;
    presetGrid.innerHTML = '';
    for (const tpl of CHARACTER_TEMPLATES) {
      const btn = document.createElement('button');
      btn.className = 'preset-btn';
      btn.dataset.presetId = tpl.id;
      btn.innerHTML = `<strong>${tpl.label}</strong><small>${tpl.subtitle}</small>`;
      btn.addEventListener('click', () => {
        this.config = tpl.createConfig();
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
        this.showToast(tpl.label);
      });
      presetGrid.appendChild(btn);
    }

    const speciesSelect = document.getElementById('select-species') as HTMLSelectElement;
    for (const sp of Object.values(SPECIES_PRESETS)) {
      const opt = document.createElement('option');
      opt.value = sp.id;
      opt.textContent = sp.label;
      speciesSelect.appendChild(opt);
    }

    const bodySelect = document.getElementById('select-body-type') as HTMLSelectElement;
    for (const bt of Object.values(BODY_TYPE_PRESETS)) {
      const opt = document.createElement('option');
      opt.value = bt.id;
      opt.textContent = bt.label;
      bodySelect.appendChild(opt);
    }

    const eyeSelect = document.getElementById('select-eye-shape') as HTMLSelectElement;
    for (const es of Object.values(EYE_SHAPE_PRESETS)) {
      const opt = document.createElement('option');
      opt.value = es.id;
      opt.textContent = es.label;
      eyeSelect.appendChild(opt);
    }

    const cmSelect = document.getElementById('select-cutie-preset') as HTMLSelectElement;
    for (const cm of Object.values(BUILTIN_CUTIE_MARKS)) {
      const opt = document.createElement('option');
      opt.value = cm.id;
      opt.textContent = cm.label;
      cmSelect.appendChild(opt);
    }
  }

  private bindUiEvents(): void {
    // 1. Cartoon Character Photo -> Pony ("Ponify") Upload Handler
    const ponifyInput = document.getElementById(
      'input-ponify-photo'
    ) as HTMLInputElement;
    ponifyInput?.addEventListener('change', async () => {
      const file = ponifyInput.files?.[0];
      if (!file) return;
      try {
        this.showToast('识别中…');
        const result = await this.ponifier.ponifyFromImageFile(file);

        // Update thumbnail and palette bar
        const thumb = document.getElementById(
          'ponify-preview-img'
        ) as HTMLImageElement;
        if (thumb) {
          thumb.src = result.thumbnailDataUrl;
          thumb.hidden = false;
        }
        const bar = document.getElementById('ponify-result-bar');
        const dots = document.getElementById('ponify-palette-dots');
        const summary = document.getElementById('ponify-summary-text');
        if (bar && dots && summary) {
          bar.hidden = false;
          dots.innerHTML = result.extractedPalette
            .map(
              (hex) =>
                `<span class="palette-dot" style="background:${hex}" title="${hex}"></span>`
            )
            .join('');
          summary.textContent = result.summaryText;
        }

        this.config = result.generatedConfig;
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
        this.sceneManager.focusCameraOn('full');
        this.showToast(result.summaryText);
      } catch (err) {
        this.showToast(`识别失败：${String(err)}`);
      }
    });

    // 2. Randomize Blind-Box Pony
    document.getElementById('btn-random-pony')?.addEventListener('click', () => {
      this.randomizePony();
    });

    // Mode switcher buttons & mobile sheet switcher
    const setMobilePane = (pane: 'left' | 'right' | 'none') => {
      const workspace = document.querySelector('.workspace') as HTMLElement | null;
      if (!workspace) return;
      workspace.dataset.mobilePane = pane;
      document
        .querySelectorAll<HTMLButtonElement>('[data-mobile-pane]')
        .forEach((b) => b.classList.toggle('active', b.dataset.mobilePane === pane));
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    setMobilePane('left');
    document.querySelectorAll<HTMLButtonElement>('[data-mobile-pane]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const pane = (btn.dataset.mobilePane as 'left' | 'right' | 'none') || 'left';
        setMobilePane(pane);
      });
    });

    document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as EditorInteractionMode;
        if (this.importedGlb && mode !== 'camera') {
          this.showToast('画面上是导入的模型。先点「移除 GLB」，再改鬃毛、眼睛或标志');
          this.directEditController.setMode('camera');
          return;
        }
        this.directEditController.setMode(mode);
        if (mode !== 'camera' && window.innerWidth <= 960) {
          setMobilePane('right');
        }
      });
    });

    // Camera quick focus buttons
    document.querySelectorAll<HTMLButtonElement>('.cam-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const region = btn.dataset.cam as 'full' | 'head' | 'flank' | 'tail';
        this.sceneManager.focusCameraOn(region);
      });
    });

    document.getElementById('btn-focus-eye')?.addEventListener('click', () => {
      this.sceneManager.focusCameraOn('head');
    });

    // Undo / Redo / Turntable / Export
    document.getElementById('btn-undo')?.addEventListener('click', () => this.undo());
    document.getElementById('btn-redo')?.addEventListener('click', () => this.redo());

    window.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        this.undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
      }
    });

    document.getElementById('btn-turntable')?.addEventListener('click', (e) => {
      this.turntableActive = !this.turntableActive;
      this.sceneManager.setTurntable(this.turntableActive);
      (e.currentTarget as HTMLButtonElement).classList.toggle(
        'primary',
        this.turntableActive
      );
    });

    document.getElementById('btn-screenshot')?.addEventListener('click', () => {
      const prevMode = this.directEditController.getMode();
      this.directEditController.setMode('camera');
      const pngUrl = this.sceneManager.capturePngDataUrl(true);
      exportPngDataUrl(pngUrl, this.config.name);
      this.directEditController.setMode(prevMode);
      this.showToast('已保存图片');
    });

    document.getElementById('btn-share')?.addEventListener('click', () => this.openSharePoster());
    document.getElementById('btn-ponify-share')?.addEventListener('click', () => this.openSharePoster());
    const shareModal = document.getElementById('share-modal') as HTMLDivElement;
    const closeShare = () => (shareModal.hidden = true);
    document.getElementById('btn-share-close')?.addEventListener('click', closeShare);
    shareModal.addEventListener('click', (e) => {
      if (e.target === shareModal) closeShare();
    });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !shareModal.hidden) closeShare();
    });
    document.querySelectorAll<HTMLButtonElement>('[data-share-view]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.shareView = btn.dataset.shareView as 'hero' | 'current';
        document
          .querySelectorAll<HTMLButtonElement>('[data-share-view]')
          .forEach((b) => b.classList.toggle('active', b === btn));
        this.openSharePoster();
      })
    );
    document.getElementById('btn-share-save')?.addEventListener('click', () => {
      if (!this.sharePosterBlob) return;
      const link = document.createElement('a');
      link.href = URL.createObjectURL(this.sharePosterBlob);
      link.download = `${(this.config.name || 'my_pony').replace(/[\\/:*?"<>|\s]+/g, '_')}_海报.png`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      this.showToast('海报已保存');
    });
    document.getElementById('btn-share-native')?.addEventListener('click', async () => {
      const file = this.sharePosterFile();
      if (!file) return;
      try {
        await navigator.share({ files: [file], title: this.config.name, text: this.shareUrl() });
      } catch {
        // User cancelled the share sheet.
      }
    });

    document.getElementById('btn-export-glb')?.addEventListener('click', async () => {
      if (!this.currentRig) return;
      this.showToast('导出中…');
      const prevMode = this.directEditController.getMode();
      this.directEditController.setMode('camera');
      try {
        if (this.importedGlb) {
          await exportPonyToGlb(this.importedGlb, this.importedGlbLabel || this.config.name);
        } else {
          const rig = this.currentRig.rootGroup;
          const previous = rig.userData.ponyConfig as unknown;
          rig.userData.ponyConfig = JSON.parse(JSON.stringify(this.config)) as PonyCharacterConfig;
          try {
            await exportPonyToGlb(rig, this.config.name);
          } finally {
            if (previous === undefined) delete rig.userData.ponyConfig;
            else rig.userData.ponyConfig = previous;
          }
        }
        this.showToast('已导出 GLB');
      } catch (err) {
        this.showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        this.directEditController.setMode(prevMode);
      }
    });

    // Basic info & Species
    const nameInput = document.getElementById('input-pony-name') as HTMLInputElement;
    nameInput.addEventListener('input', () => {
      this.config.name = nameInput.value;
      this.syncStageBadge();
    });
    nameInput.addEventListener('change', () => this.pushHistorySnapshot());

    const speciesSelect = document.getElementById('select-species') as HTMLSelectElement;
    speciesSelect.addEventListener('change', () => {
      this.config.species = speciesSelect.value as PonySpecies;
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
    });

    const hornGlowCheck = document.getElementById('check-horn-glow') as HTMLInputElement;
    hornGlowCheck.addEventListener('change', () => {
      this.config.hornGlowActive = hornGlowCheck.checked;
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
    });

    const hornGlowColor = document.getElementById('color-horn-glow') as HTMLInputElement;
    hornGlowColor.addEventListener('input', () => {
      this.config.hornGlowColor = hornGlowColor.value;
      this.rebuildEntirePony();
    });

    const etherealCheck = document.getElementById(
      'check-ethereal-hair'
    ) as HTMLInputElement;
    etherealCheck?.addEventListener('change', () => {
      this.config.etherealHairFlow = etherealCheck.checked;
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
    });

    // Body Type & Sliders
    const bodySelect = document.getElementById('select-body-type') as HTMLSelectElement;
    bodySelect.addEventListener('change', () => {
      const bt = bodySelect.value as PonyBodyType;
      this.config.bodyType = bt;
      this.config.proportions = { ...BODY_TYPE_PRESETS[bt].proportions };
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
    });

    const bindProportionSlider = (
      id: string,
      key: keyof PonyCharacterConfig['proportions']
    ): void => {
      const el = document.getElementById(id) as HTMLInputElement;
      el.addEventListener('input', () => {
        this.config.proportions[key] = parseFloat(el.value);
        this.rebuildEntirePony();
        this.syncUiFromConfig();
      });
      el.addEventListener('change', () => this.pushHistorySnapshot());
    };

    bindProportionSlider('slider-height', 'heightScale');
    bindProportionSlider('slider-torso', 'torsoThickness');
    bindProportionSlider('slider-leg', 'legLength');
    bindProportionSlider('slider-head', 'headScale');
    bindProportionSlider('slider-muzzle', 'muzzleSquareness');
    bindProportionSlider('slider-horn', 'hornLength');
    bindProportionSlider('slider-wing-fold', 'wingFold');

    // Coat & Mane Colors
    const bindColorInput = (id: string, setter: (hex: string) => void): void => {
      const el = document.getElementById(id) as HTMLInputElement;
      el.addEventListener('input', () => {
        setter(el.value);
        this.rebuildEntirePony();
        this.syncHunyuanPromptBox();
      });
      el.addEventListener('change', () => this.pushHistorySnapshot());
    };

    bindColorInput('color-coat', (v) => (this.config.coatColor = v));
    bindColorInput('color-coat-sec', (v) => (this.config.coatSecondaryColor = v));
    bindColorInput('color-hoof', (v) => (this.config.hoofColor = v));
    bindColorInput('color-mane-1', (v) => (this.config.manePrimaryColor = v));
    bindColorInput('color-mane-2', (v) => (this.config.maneSecondaryColor = v));
    bindColorInput('color-mane-3', (v) => (this.config.maneTernaryColor = v));

    // Accessories
    const bindAccessorySelect = <K extends keyof PonyCharacterConfig['accessories']>(
      id: string,
      key: K
    ): void => {
      const el = document.getElementById(id) as HTMLSelectElement;
      el?.addEventListener('change', () => {
        this.config.accessories[key] = el.value as PonyCharacterConfig['accessories'][K];
        if (key === 'headwear' || key === 'eyewear' || key === 'neckwear' || key === 'legwear') {
          this.directEditController.rememberAccessorySlot(key);
        }
        this.rebuildEntirePony();
        this.pushHistorySnapshot();
      });
    };

    bindAccessorySelect('select-headwear', 'headwear');
    bindAccessorySelect('select-eyewear', 'eyewear');
    bindAccessorySelect('select-neckwear', 'neckwear');
    bindAccessorySelect('select-legwear', 'legwear');

    const bindAccessoryScale = (
      id: string,
      key: 'headwearScale' | 'eyewearScale' | 'neckwearScale' | 'legwearScale'
    ): void => {
      const el = document.getElementById(id) as HTMLInputElement;
      el?.addEventListener('input', () => {
        this.config.accessories[key] = parseFloat(el.value);
        this.rebuildEntirePony();
        this.syncUiFromConfig();
      });
      el?.addEventListener('change', () => this.pushHistorySnapshot());
    };
    bindAccessoryScale('slider-acc-head-scale', 'headwearScale');
    bindAccessoryScale('slider-acc-eye-scale', 'eyewearScale');
    bindAccessoryScale('slider-acc-neck-scale', 'neckwearScale');
    bindAccessoryScale('slider-acc-leg-scale', 'legwearScale');

    const accColorInput = document.getElementById('color-acc-accent') as HTMLInputElement;
    accColorInput?.addEventListener('input', () => {
      this.config.accessories.accentColor = accColorInput.value;
      this.rebuildEntirePony();
    });
    accColorInput?.addEventListener('change', () => this.pushHistorySnapshot());

    const editAccessory = (tool: 'translate' | 'rotate'): void => {
      if (this.importedGlb) {
        this.showToast('画面上是导入的模型。先点「移除 GLB」，再改配饰');
        return;
      }
      const slot = this.directEditController.getAccessorySlot();
      if (this.config.accessories[slot] === 'none') {
        this.showToast('先在上面选一件配饰');
        return;
      }
      this.directEditController.editAccessory(slot, tool);
    };
    document.getElementById('btn-acc-move')?.addEventListener('click', () => editAccessory('translate'));
    document
      .getElementById('btn-acc-rotate')
      ?.addEventListener('click', () => editAccessory('rotate'));
    document.getElementById('btn-acc-reset')?.addEventListener('click', () => {
      const slot = this.directEditController.getAccessorySlot();
      if (slot === 'headwear') delete this.config.accessories.headwearPose;
      else if (slot === 'eyewear') delete this.config.accessories.eyewearPose;
      else if (slot === 'neckwear') delete this.config.accessories.neckwearPose;
      else delete this.config.accessories.legwearPose;
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
      this.showToast('这件配饰回到原位');
    });

    // Mane & Tail Preset Selectors
    const manePresetSelect = document.getElementById(
      'select-mane-preset'
    ) as HTMLSelectElement;
    manePresetSelect.addEventListener('change', () => {
      const preset = manePresetSelect.value as ManePresetId;
      this.config.manePreset = preset;
      this.config.maneStrands = buildManePresetStrands(preset);
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
    });

    const tailPresetSelect = document.getElementById(
      'select-tail-preset'
    ) as HTMLSelectElement;
    tailPresetSelect.addEventListener('change', () => {
      const preset = tailPresetSelect.value as TailPresetId;
      this.config.tailPreset = preset;
      this.config.tailStrands = buildTailPresetStrands(preset);
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
    });

    // Selected Strand Sliders
    const radiusSlider = document.getElementById(
      'slider-strand-radius'
    ) as HTMLInputElement;
    const twistSlider = document.getElementById(
      'slider-strand-twist'
    ) as HTMLInputElement;
    const streakSlider = document.getElementById(
      'slider-strand-streak'
    ) as HTMLInputElement;

    const updateSelectedStrandProps = (commit: boolean): void => {
      const { strandId } = this.hairSystem.getSelection();
      if (!strandId) return;
      const built = this.hairSystem.getBuiltStrand(strandId);
      if (!built) return;
      built.config.baseRadius = parseFloat(radiusSlider.value);
      built.config.twist = parseFloat(twistSlider.value);
      built.config.streakRatio = parseFloat(streakSlider.value);
      this.hairSystem.updateStrandGeometry(strandId, this.config);
      this.syncSelectedStrandPanel(strandId);
      if (commit) this.pushHistorySnapshot();
    };

    radiusSlider.addEventListener('input', () => updateSelectedStrandProps(false));
    radiusSlider.addEventListener('change', () => updateSelectedStrandProps(true));
    twistSlider.addEventListener('input', () => updateSelectedStrandProps(false));
    twistSlider.addEventListener('change', () => updateSelectedStrandProps(true));
    streakSlider.addEventListener('input', () => updateSelectedStrandProps(false));
    streakSlider.addEventListener('change', () => updateSelectedStrandProps(true));

    // Add / Delete custom hair strand
    const templateSelect = document.getElementById('select-strand-template') as HTMLSelectElement;
    const mirrorCheck = document.getElementById('check-strand-mirror') as HTMLInputElement;
    for (const tpl of MANE_STRAND_TEMPLATES) {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = tpl.label;
      templateSelect.appendChild(opt);
    }
    const syncMirrorAvailability = () => {
      const tpl = MANE_STRAND_TEMPLATES.find((t) => t.id === templateSelect.value);
      mirrorCheck.disabled = !tpl?.mirrorable;
    };
    templateSelect.addEventListener('change', syncMirrorAvailability);
    syncMirrorAvailability();

    document.getElementById('btn-add-mane-strand')?.addEventListener('click', () => {
      const tpl = MANE_STRAND_TEMPLATES.find((t) => t.id === templateSelect.value) ?? MANE_STRAND_TEMPLATES[0];
      const stamp = Date.now().toString(36);
      const count = this.config.maneStrands.filter((s) => s.name.startsWith(tpl.label)).length;
      const shape = tpl.build();
      const added: HairStrandConfig[] = [
        { ...shape, id: `mane_${tpl.id}_${stamp}`, name: `${tpl.label} ${count + 1}`, region: 'mane' },
      ];
      if (tpl.mirrorable && mirrorCheck.checked) {
        added[0].name = `${tpl.label} ${count + 1} 左`;
        added.push({
          ...mirrorStrandShape(shape),
          id: `mane_${tpl.id}_${stamp}_r`,
          name: `${tpl.label} ${count + 1} 右`,
          region: 'mane',
        });
      }
      this.config.maneStrands.push(...added);
      this.rebuildEntirePony();
      this.directEditController.setMode('hair_spline');
      this.directEditController.selectHairNode(added[0].id, 0);
      this.pushHistorySnapshot();
      this.showToast(`加了${added.length > 1 ? '一对' : '一缕'}${tpl.label}，拖粉色根部挪位置`);
    });

    document.getElementById('btn-add-tail-strand')?.addEventListener('click', () => {
      const id = `custom_tail_${Date.now().toString().slice(-4)}`;
      const newStrand: HairStrandConfig = {
        id,
        name: `尾毛 ${this.config.tailStrands.length + 1}`,
        region: 'tail',
        points: [
          { x: 0.0, y: 0.0, z: 0.0 },
          { x: 0.12, y: 0.16, z: -0.22 },
          { x: 0.16, y: -0.12, z: -0.44 },
          { x: 0.1, y: -0.46, z: -0.5 },
        ],
        baseRadius: 0.16,
        flatness: 0.5,
        twist: 0.25,
        streakRatio: 0.38,
      };
      this.config.tailStrands.push(newStrand);
      this.rebuildEntirePony();
      this.directEditController.setMode('hair_spline');
      this.directEditController.selectHairNode(id, newStrand.points.length - 1);
      this.pushHistorySnapshot();
      this.showToast('加了一缕尾毛，拖控制点改形状');
    });

    const useHairTool = (tool: 'translate' | 'rotate') => {
      if (this.directEditController.getMode() !== 'hair_spline') {
        this.directEditController.setMode('hair_spline');
      }
      this.directEditController.setHairTool(tool);
    };
    document
      .getElementById('btn-hair-tool-translate')
      ?.addEventListener('click', () => useHairTool('translate'));
    document
      .getElementById('btn-hair-tool-rotate')
      ?.addEventListener('click', () => useHairTool('rotate'));

    const duplicateSelectedStrand = () => {
      const { strandId } = this.hairSystem.getSelection();
      if (!strandId) {
        this.showToast('先点选一缕头发');
        return;
      }
      const list = this.config.maneStrands.some((s) => s.id === strandId)
        ? this.config.maneStrands
        : this.config.tailStrands;
      const index = list.findIndex((s) => s.id === strandId);
      if (index < 0) return;
      const source = list[index];
      // Nudge the copy sideways (away from the center line) so it doesn't sit inside the original.
      const side = source.points[0].x < 0 ? -1 : 1;
      const copy: HairStrandConfig = {
        ...structuredClone(source),
        id: `${source.region}_copy_${Date.now().toString(36)}`,
        name: `${source.name} 副本`,
      };
      copy.points = copy.points.map((p) => ({ ...p, x: p.x + side * 0.035 }));
      list.splice(index + 1, 0, copy);
      this.rebuildEntirePony();
      this.directEditController.setMode('hair_spline');
      this.directEditController.selectHairNode(copy.id, 0);
      this.pushHistorySnapshot();
      this.showToast('已复制，拖粉色根部挪到想要的位置');
    };
    document.getElementById('btn-dup-strand')?.addEventListener('click', duplicateSelectedStrand);
    window.addEventListener('keydown', (event) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'd') return;
      if (this.directEditController.getMode() !== 'hair_spline') return;
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;
      event.preventDefault();
      duplicateSelectedStrand();
    });

    document.getElementById('btn-del-strand')?.addEventListener('click', () => {
      const { strandId } = this.hairSystem.getSelection();
      if (!strandId) return;
      this.config.maneStrands = this.config.maneStrands.filter((s) => s.id !== strandId);
      this.config.tailStrands = this.config.tailStrands.filter((s) => s.id !== strandId);
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
      this.showToast('已删除');
    });

    // Eye Controls
    const eyeShapeSelect = document.getElementById(
      'select-eye-shape'
    ) as HTMLSelectElement;
    eyeShapeSelect.addEventListener('change', () => {
      const shape = eyeShapeSelect.value as PonyEyeShape;
      this.config.eye.shape = shape;
      if (shape === 'applejack_classic') {
        this.config.eye.freckles = true;
      }
      this.eyeSystem.updateEyes(this.config);
      this.syncUiFromConfig();
      this.sceneManager.focusCameraOn('head');
      this.pushHistorySnapshot();
      this.showToast(EYE_SHAPE_PRESETS[shape].label);
    });

    const highlightSelect = document.getElementById(
      'select-eye-highlight'
    ) as HTMLSelectElement;
    highlightSelect?.addEventListener('change', () => {
      this.config.eye.highlightStyle =
        highlightSelect.value as PonyCharacterConfig['eye']['highlightStyle'];
      this.eyeSystem.updateEyes(this.config);
      this.pushHistorySnapshot();
    });

    const bindEyeInput = (id: string, fn: (val: string) => void): void => {
      const el = document.getElementById(id) as HTMLInputElement;
      el?.addEventListener('input', () => {
        fn(el.value);
        this.eyeSystem.updateEyes(this.config);
        this.syncUiFromConfig();
      });
      el?.addEventListener('change', () => this.pushHistorySnapshot());
    };

    bindEyeInput('color-iris-1', (v) => (this.config.eye.irisPrimaryColor = v));
    bindEyeInput('color-iris-2', (v) => (this.config.eye.irisSecondaryColor = v));
    bindEyeInput('color-eyeshadow', (v) => (this.config.eye.eyeshadowColor = v));
    bindEyeInput('slider-iris-scale', (v) => (this.config.eye.irisScale = parseFloat(v)));
    bindEyeInput(
      'slider-pupil-scale',
      (v) => (this.config.eye.pupilScale = parseFloat(v))
    );
    bindEyeInput(
      'slider-eyelid-upper',
      (v) => (this.config.eye.eyelidUpper = parseFloat(v))
    );
    bindEyeInput('slider-eye-tilt', (v) => (this.config.eye.tilt = parseFloat(v)));

    const lashesCheck = document.getElementById('check-eyelashes') as HTMLInputElement;
    lashesCheck.addEventListener('change', () => {
      this.config.eye.eyelashes = lashesCheck.checked;
      this.eyeSystem.updateEyes(this.config);
      this.pushHistorySnapshot();
    });

    const frecklesCheck = document.getElementById('check-freckles') as HTMLInputElement;
    frecklesCheck?.addEventListener('change', () => {
      this.config.eye.freckles = frecklesCheck.checked;
      this.eyeSystem.updateEyes(this.config);
      this.pushHistorySnapshot();
    });

    document
      .querySelectorAll<HTMLButtonElement>('[data-eye-expression]')
      .forEach((btn) =>
        btn.addEventListener('click', () => {
          this.config.eyeExpression = btn.dataset.eyeExpression as EyeExpression;
          this.eyeSystem.updateEyes(this.config);
          this.syncUiFromConfig();
          this.pushHistorySnapshot();
        })
      );
    document
      .querySelectorAll<HTMLButtonElement>('[data-mouth-expression]')
      .forEach((btn) =>
        btn.addEventListener('click', () => {
          this.config.mouthExpression = btn.dataset.mouthExpression as MouthExpression;
          this.rebuildEntirePony();
          this.syncUiFromConfig();
          this.pushHistorySnapshot();
        })
      );
    const blushCheck = document.getElementById('check-blush') as HTMLInputElement;
    blushCheck?.addEventListener('change', () => {
      this.config.blush = blushCheck.checked;
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
    });

    document.getElementById('btn-center-gaze')?.addEventListener('click', () => {
      this.config.eye.gazeX = 0;
      this.config.eye.gazeY = 0;
      this.eyeSystem.updateEyes(this.config);
      this.pushHistorySnapshot();
    });

    // Cutie Mark Preset & Custom Image Upload
    const cmSelect = document.getElementById(
      'select-cutie-preset'
    ) as HTMLSelectElement;
    cmSelect.addEventListener('change', () => {
      const preset = BUILTIN_CUTIE_MARKS[cmSelect.value];
      if (preset && this.currentRig) {
        this.config.cutieMark.presetName = preset.id;
        this.config.cutieMark.imageDataUrl = preset.svgDataUrl;
        void this.cutieMarkSystem.updateCutieMark(
          this.config,
          this.currentRig.bodyMesh,
          this.currentRig.rootGroup
        );
        this.pushHistorySnapshot();
      }
    });

    const cmUpload = document.getElementById('input-cutie-upload') as HTMLInputElement;
    cmUpload.addEventListener('change', () => {
      const file = cmUpload.files?.[0];
      if (!file || !this.currentRig) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && this.currentRig) {
          this.config.cutieMark.imageDataUrl = reader.result;
          this.config.cutieMark.enabled = true;
          void this.cutieMarkSystem.updateCutieMark(
            this.config,
            this.currentRig.bodyMesh,
            this.currentRig.rootGroup
          );
          this.directEditController.setMode('cutie_mark');
          this.pushHistorySnapshot();
          this.showToast('已贴上，可以直接拖动位置');
        }
      };
      reader.readAsDataURL(file);
    });

    const cmScaleSlider = document.getElementById(
      'slider-cm-scale'
    ) as HTMLInputElement;
    cmScaleSlider.addEventListener('input', () => {
      if (!this.currentRig) return;
      this.config.cutieMark.scale = parseFloat(cmScaleSlider.value);
      this.syncUiFromConfig();
      void this.cutieMarkSystem.updateCutieMark(
        this.config,
        this.currentRig.bodyMesh,
        this.currentRig.rootGroup
      );
    });
    cmScaleSlider.addEventListener('change', () => this.pushHistorySnapshot());

    const cmRotSlider = document.getElementById('slider-cm-rot') as HTMLInputElement;
    cmRotSlider.addEventListener('input', () => {
      if (!this.currentRig) return;
      this.config.cutieMark.rotation = parseFloat(cmRotSlider.value);
      this.syncUiFromConfig();
      void this.cutieMarkSystem.updateCutieMark(
        this.config,
        this.currentRig.bodyMesh,
        this.currentRig.rootGroup
      );
    });
    cmRotSlider.addEventListener('change', () => this.pushHistorySnapshot());

    const cmEnableCheck = document.getElementById(
      'check-cm-enable'
    ) as HTMLInputElement;
    cmEnableCheck.addEventListener('change', () => {
      if (!this.currentRig) return;
      this.config.cutieMark.enabled = cmEnableCheck.checked;
      void this.cutieMarkSystem.updateCutieMark(
        this.config,
        this.currentRig.bodyMesh,
        this.currentRig.rootGroup
      );
      this.pushHistorySnapshot();
    });

    const cmMirrorCheck = document.getElementById(
      'check-cm-mirror'
    ) as HTMLInputElement;
    cmMirrorCheck.addEventListener('change', () => {
      if (!this.currentRig) return;
      this.config.cutieMark.mirrorBothSides = cmMirrorCheck.checked;
      void this.cutieMarkSystem.updateCutieMark(
        this.config,
        this.currentRig.bodyMesh,
        this.currentRig.rootGroup
      );
      this.pushHistorySnapshot();
    });

    // Hunyuan3D-2 API & Local GLB Import
    document
      .getElementById('btn-hunyuan-generate')
      ?.addEventListener('click', async () => {
        if (!this.currentRig) return;
        const endpointUrl = (
          document.getElementById('input-hunyuan-url') as HTMLInputElement
        ).value.trim();
        const prompt = this.hunyuanService.buildHunyuanPrompt(this.config);

        try {
          this.showToast('正在请求 Hunyuan3D…');
          const referencePng = this.sceneManager.capturePngDataUrl(false);
          const glbBlob = await this.hunyuanService.generateGlbFromHunyuanApi({
            endpointUrl,
            prompt,
            imageBase64: referencePng,
          });
          const loaded = await this.hunyuanService.loadGlb(glbBlob);
          if (loaded.ponyConfig) {
            this.restoreEditablePony(loaded.ponyConfig);
            this.showToast('已载入这匹小马，可以继续改');
          } else {
            this.showOnlyImportedGlb(loaded.model, '生成的模型');
            this.showToast('模型已生成，画面只留这一份');
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.showToast(
            `生成失败：${message}`
          );
        }
      });

    const importGlbInput = document.getElementById(
      'input-import-glb'
    ) as HTMLInputElement;
    importGlbInput.addEventListener('change', async () => {
      const file = importGlbInput.files?.[0];
      importGlbInput.value = '';
      if (!file || !this.currentRig) return;
      try {
        this.showToast('加载中…');
        const loaded = await this.hunyuanService.loadGlb(file);
        if (loaded.ponyConfig) {
          this.disposeObject3D(loaded.model);
          this.restoreEditablePony(loaded.ponyConfig);
          this.showToast('已载入这匹小马，可以继续改');
        } else {
          const label = file.name.replace(/\.glb$/i, '').replace(/\.gltf$/i, '');
          this.showOnlyImportedGlb(loaded.model, label);
          this.showToast('只显示这个模型。点「移除 GLB」回到可编辑小马');
        }
      } catch (err) {
        this.showToast(`导入失败：${String(err)}`);
      }
    });

    document.getElementById('btn-clear-glb')?.addEventListener('click', () => {
      if (!this.importedGlb) {
        this.showToast('没有导入的模型');
        return;
      }
      this.clearImportedGlb();
      this.showToast('已回到可编辑小马');
    });

    // Save / Load JSON Config
    document.getElementById('btn-save-json')?.addEventListener('click', () => {
      exportPonyConfigJson(this.config);
      this.showToast('已保存');
    });

    const loadJsonInput = document.getElementById(
      'input-load-json'
    ) as HTMLInputElement;
    loadJsonInput.addEventListener('change', () => {
      const file = loadJsonInput.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result)) as PonyCharacterConfig;
          this.config = parsed;
          this.rebuildEntirePony();
          this.syncUiFromConfig();
          this.pushHistorySnapshot();
          this.showToast(`已读取 ${parsed.name}`);
        } catch (err) {
          this.showToast(`读取失败：${String(err)}`);
        }
      };
      reader.readAsText(file);
    });
  }

  private randomizePony(): void {
    const speciesList: PonySpecies[] = [
      'earth_pony',
      'pegasus',
      'unicorn',
      'alicorn',
      'bat_pony',
      'kirin',
    ];
    const eyeList: PonyEyeShape[] = [
      'twilight_round',
      'rarity_glamour',
      'fluttershy_gentle',
      'rainbow_sporty',
      'applejack_classic',
      'bat_slit',
    ];
    const maneList: ManePresetId[] = [
      'twilight_straight',
      'rainbow_spiky',
      'pinkie_curly',
      'rarity_coils',
      'fluttershy_flowing',
      'applejack_tied',
      'hime_cut',
      'center_part',
      'twin_tails',
      'odango_buns',
      'wolf_cut',
    ];
    const tailList: TailPresetId[] = [
      'twilight_straight',
      'rainbow_layered',
      'pinkie_poofy',
      'rarity_curled',
      'fluttershy_swept',
      'applejack_banded',
    ];
    const headwearList: HeadwearId[] = [
      'none',
      'princess_tiara',
      'hair_bow',
      'cowboy_hat',
      'magical_witch_hat',
    ];
    const eyewearList: EyewearId[] = [
      'none',
      'none',
      'round_glasses',
      'wonderbolt_goggles',
      'star_shades',
    ];
    const neckwearList: NeckwearId[] = [
      'none',
      'royal_peytral',
      'cozy_scarf',
      'bowtie_collar',
    ];
    const legwearList: LegwearId[] = ['none', 'striped_socks', 'golden_shoes'];
    const cmKeys = Object.keys(BUILTIN_CUTIE_MARKS);

    const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const randPastel = () => {
      const h = Math.floor(Math.random() * 360);
      return this.hslToHex(h / 360, 0.72, 0.8);
    };
    const randVivid = () => {
      const h = Math.floor(Math.random() * 360);
      return this.hslToHex(h / 360, 0.85, 0.52);
    };

    const manePreset = pick(maneList);
    const tailPreset = pick(tailList);
    const cmKey = pick(cmKeys);
    const coatHex = randPastel();

    this.config = {
      ...this.config,
      name: `Starlight OC #${Math.floor(100 + Math.random() * 900)}`,
      characterPresetId: 'custom_random',
      species: pick(speciesList),
      coatColor: coatHex,
      coatSecondaryColor: randPastel(),
      hoofColor: randPastel(),
      manePrimaryColor: randVivid(),
      maneSecondaryColor: randVivid(),
      maneTernaryColor: randPastel(),
      manePreset,
      tailPreset,
      maneStrands: buildManePresetStrands(manePreset),
      tailStrands: buildTailPresetStrands(tailPreset),
      eye: {
        ...this.config.eye,
        shape: pick(eyeList),
        irisPrimaryColor: randVivid(),
        irisSecondaryColor: randPastel(),
        eyeshadowColor: randPastel(),
      },
      cutieMark: {
        ...this.config.cutieMark,
        imageDataUrl: BUILTIN_CUTIE_MARKS[cmKey].svgDataUrl,
        presetName: cmKey,
      },
      accessories: {
        headwear: pick(headwearList),
        eyewear: pick(eyewearList),
        neckwear: pick(neckwearList),
        legwear: pick(legwearList),
        accentColor: randVivid(),
      },
    };

    this.rebuildEntirePony();
    this.syncUiFromConfig();
    this.pushHistorySnapshot();
    this.showToast('随机了一匹');
  }

  private hslToHex(h: number, s: number, l: number): string {
    const hue2rgb = (p: number, q: number, t: number) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const r = hue2rgb(p, q, h + 1 / 3);
    const g = hue2rgb(p, q, h);
    const b = hue2rgb(p, q, h - 1 / 3);
    const toHex = (x: number) =>
      Math.round(x * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
  }

  private syncStageBadge(): void {
    const nameEl = document.getElementById('stage-pony-name');
    const tagEl = document.getElementById('stage-pony-tag');
    if (this.importedGlbLabel) {
      if (nameEl) nameEl.textContent = this.importedGlbLabel;
      if (tagEl) tagEl.textContent = '导入的模型';
      return;
    }
    if (nameEl) nameEl.textContent = this.config.name;
    if (tagEl) {
      tagEl.textContent = SPECIES_PRESETS[this.config.species].label;
    }
  }

  private syncUiFromConfig(): void {
    const c = this.config;
    this.syncStageBadge();

    document.querySelectorAll<HTMLButtonElement>('.preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.presetId === c.characterPresetId);
    });

    (document.getElementById('input-pony-name') as HTMLInputElement).value = c.name;
    (document.getElementById('select-species') as HTMLSelectElement).value = c.species;
    document.getElementById('species-desc')!.textContent =
      SPECIES_PRESETS[c.species].description;

    (document.getElementById('check-horn-glow') as HTMLInputElement).checked =
      c.hornGlowActive;
    (document.getElementById('color-horn-glow') as HTMLInputElement).value =
      c.hornGlowColor;

    const etherealEl = document.getElementById(
      'check-ethereal-hair'
    ) as HTMLInputElement;
    if (etherealEl) etherealEl.checked = Boolean(c.etherealHairFlow);

    (document.getElementById('select-body-type') as HTMLSelectElement).value =
      c.bodyType;
    document.getElementById('body-type-desc')!.textContent =
      BODY_TYPE_PRESETS[c.bodyType].description;

    const setSlider = (sliderId: string, valId: string, val: number): void => {
      const s = document.getElementById(sliderId) as HTMLInputElement;
      const v = document.getElementById(valId);
      if (s) s.value = String(val);
      if (v) v.textContent = val.toFixed(2);
    };

    setSlider('slider-height', 'val-height', c.proportions.heightScale);
    setSlider('slider-torso', 'val-torso', c.proportions.torsoThickness);
    setSlider('slider-leg', 'val-leg', c.proportions.legLength);
    setSlider('slider-head', 'val-head', c.proportions.headScale);
    setSlider('slider-muzzle', 'val-muzzle', c.proportions.muzzleSquareness);
    setSlider('slider-horn', 'val-horn', c.proportions.hornLength);
    setSlider('slider-wing-fold', 'val-wing-fold', c.proportions.wingFold);

    (document.getElementById('color-coat') as HTMLInputElement).value = c.coatColor;
    (document.getElementById('color-coat-sec') as HTMLInputElement).value =
      c.coatSecondaryColor;
    (document.getElementById('color-hoof') as HTMLInputElement).value = c.hoofColor;
    (document.getElementById('color-mane-1') as HTMLInputElement).value =
      c.manePrimaryColor;
    (document.getElementById('color-mane-2') as HTMLInputElement).value =
      c.maneSecondaryColor;
    (document.getElementById('color-mane-3') as HTMLInputElement).value =
      c.maneTernaryColor;

    // Wardrobe selects
    if (c.accessories) {
      (document.getElementById('select-headwear') as HTMLSelectElement).value =
        c.accessories.headwear;
      (document.getElementById('select-eyewear') as HTMLSelectElement).value =
        c.accessories.eyewear;
      (document.getElementById('select-neckwear') as HTMLSelectElement).value =
        c.accessories.neckwear;
      (document.getElementById('select-legwear') as HTMLSelectElement).value =
        c.accessories.legwear;
      (document.getElementById('color-acc-accent') as HTMLInputElement).value =
        c.accessories.accentColor || '#ffd166';
      setSlider('slider-acc-head-scale', 'val-acc-head-scale', c.accessories.headwearScale ?? 1);
      setSlider('slider-acc-eye-scale', 'val-acc-eye-scale', c.accessories.eyewearScale ?? 1);
      setSlider('slider-acc-neck-scale', 'val-acc-neck-scale', c.accessories.neckwearScale ?? 1);
      setSlider('slider-acc-leg-scale', 'val-acc-leg-scale', c.accessories.legwearScale ?? 1);
    }

    (document.getElementById('select-mane-preset') as HTMLSelectElement).value =
      c.manePreset;
    (document.getElementById('select-tail-preset') as HTMLSelectElement).value =
      c.tailPreset;

    (document.getElementById('select-eye-shape') as HTMLSelectElement).value =
      c.eye.shape;
    const eyeDesc = document.getElementById('eye-shape-desc');
    if (eyeDesc) {
      eyeDesc.textContent = EYE_SHAPE_PRESETS[c.eye.shape].description;
    }

    const hlSelect = document.getElementById(
      'select-eye-highlight'
    ) as HTMLSelectElement;
    if (hlSelect) hlSelect.value = c.eye.highlightStyle;

    (document.getElementById('color-iris-1') as HTMLInputElement).value =
      c.eye.irisPrimaryColor;
    (document.getElementById('color-iris-2') as HTMLInputElement).value =
      c.eye.irisSecondaryColor;
    const eyeshadowInput = document.getElementById(
      'color-eyeshadow'
    ) as HTMLInputElement;
    if (eyeshadowInput) {
      eyeshadowInput.value = c.eye.eyeshadowColor || '#6ec6ff';
    }

    setSlider('slider-iris-scale', 'val-iris-scale', c.eye.irisScale);
    setSlider('slider-pupil-scale', 'val-pupil-scale', c.eye.pupilScale);
    setSlider('slider-eyelid-upper', 'val-eyelid-upper', c.eye.eyelidUpper);
    setSlider('slider-eye-tilt', 'val-eye-tilt', c.eye.tilt ?? 0);
    (document.getElementById('check-eyelashes') as HTMLInputElement).checked =
      c.eye.eyelashes;
    const frecklesCheck = document.getElementById(
      'check-freckles'
    ) as HTMLInputElement;
    if (frecklesCheck) frecklesCheck.checked = Boolean(c.eye.freckles);
    const eyeExpression = c.eyeExpression ?? 'normal';
    const mouthExpression = c.mouthExpression ?? 'smile';
    document
      .querySelectorAll<HTMLButtonElement>('[data-eye-expression]')
      .forEach((btn) => btn.classList.toggle('active', btn.dataset.eyeExpression === eyeExpression));
    document
      .querySelectorAll<HTMLButtonElement>('[data-mouth-expression]')
      .forEach((btn) => btn.classList.toggle('active', btn.dataset.mouthExpression === mouthExpression));
    const blushCheck = document.getElementById('check-blush') as HTMLInputElement | null;
    if (blushCheck) blushCheck.checked = Boolean(c.blush);

    setSlider('slider-cm-scale', 'val-cm-scale', c.cutieMark.scale);
    setSlider('slider-cm-rot', 'val-cm-rot', c.cutieMark.rotation);
    (document.getElementById('check-cm-enable') as HTMLInputElement).checked =
      c.cutieMark.enabled;
    (document.getElementById('check-cm-mirror') as HTMLInputElement).checked =
      c.cutieMark.mirrorBothSides;

    const { strandId } = this.hairSystem.getSelection();
    this.syncSelectedStrandPanel(strandId);
    this.syncHunyuanPromptBox();
  }

  private syncSelectedStrandPanel(strandId: string | null): void {
    const labelEl = document.getElementById('selected-strand-label')!;
    if (!strandId) {
      labelEl.textContent = '-';
      return;
    }
    const built = this.hairSystem.getBuiltStrand(strandId);
    if (!built) return;

    labelEl.textContent = built.config.name;
    (document.getElementById('slider-strand-radius') as HTMLInputElement).value =
      String(built.config.baseRadius);
    document.getElementById('val-strand-radius')!.textContent =
      built.config.baseRadius.toFixed(2);

    (document.getElementById('slider-strand-twist') as HTMLInputElement).value =
      String(built.config.twist);
    document.getElementById('val-strand-twist')!.textContent =
      built.config.twist.toFixed(2);

    (document.getElementById('slider-strand-streak') as HTMLInputElement).value =
      String(built.config.streakRatio);
    document.getElementById('val-strand-streak')!.textContent =
      built.config.streakRatio.toFixed(2);
  }

  private syncHunyuanPromptBox(): void {
    const box = document.getElementById(
      'textarea-hunyuan-prompt'
    ) as HTMLTextAreaElement;
    if (box) {
      box.value = this.hunyuanService.buildHunyuanPrompt(this.config);
    }
  }

  private updateModeButtonsUI(activeMode: EditorInteractionMode): void {
    document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.mode === activeMode);
    });
  }

  private syncAccessoryEditUi(): void {
    const slot = this.directEditController.getAccessorySlot();
    const label = { headwear: '头饰', eyewear: '眼镜', neckwear: '颈饰', legwear: '腿饰' }[slot];
    const target = document.getElementById('acc-edit-target');
    if (target) target.textContent = label;
    const editing = this.directEditController.getMode() === 'accessory';
    const tool = this.directEditController.getAccessoryTool();
    document
      .getElementById('btn-acc-move')
      ?.classList.toggle('active', editing && tool === 'translate');
    document
      .getElementById('btn-acc-rotate')
      ?.classList.toggle('active', editing && tool === 'rotate');
  }

  private shareUrl(): string {
    return `${location.origin}${location.pathname.replace(/index\.html$/, '')}`;
  }

  private sharePosterFile(): File | null {
    if (!this.sharePosterBlob) return null;
    return new File([this.sharePosterBlob], 'pony_poster.png', { type: 'image/png' });
  }

  private async openSharePoster(): Promise<void> {
    const modal = document.getElementById('share-modal') as HTMLDivElement;
    const img = document.getElementById('share-poster-img') as HTMLImageElement;
    const loading = document.getElementById('share-poster-loading') as HTMLDivElement;
    const nativeBtn = document.getElementById('btn-share-native') as HTMLButtonElement;
    modal.hidden = false;
    loading.hidden = false;
    // Let the dialog paint before the (blocking) high-res render.
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

    const prevMode = this.directEditController.getMode();
    this.directEditController.setMode('camera');
    const portrait = this.sceneManager.renderPortrait(1280, 1340, this.shareView);
    this.directEditController.setMode(prevMode);

    const maneSelect = document.getElementById('select-mane-preset') as HTMLSelectElement | null;
    const maneLabel = maneSelect?.selectedOptions[0]?.textContent?.replace(/（.*?）|\(.*?\)/g, '').trim();
    const c = this.config;
    const poster = composeSharePoster({
      portrait,
      name: c.name,
      subtitle: [SPECIES_PRESETS[c.species].label, maneLabel].filter(Boolean).join(' · '),
      palette: [c.coatColor, c.manePrimaryColor, c.maneSecondaryColor, c.maneTernaryColor, c.eye.irisPrimaryColor],
      accent: c.manePrimaryColor,
      url: this.shareUrl(),
    });
    this.sharePosterBlob = await new Promise<Blob | null>((r) => poster.toBlob(r, 'image/png'));
    if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    if (this.sharePosterBlob) img.src = URL.createObjectURL(this.sharePosterBlob);
    const file = this.sharePosterFile();
    nativeBtn.hidden = !(file && navigator.canShare?.({ files: [file] }));
    loading.hidden = true;
  }

  private showToast(msg: string): void {
    const toast = document.getElementById('status-toast');
    if (toast) {
      toast.textContent = msg;
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  const app = new ManyPonyStudioApp();
  if (location.hostname === 'localhost') (window as unknown as { __app: unknown }).__app = app;
});
