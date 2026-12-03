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
import { MANE_STRAND_TEMPLATES, mirrorStrandShape } from './data/strandTemplates';
import {
  ACCENT_SWATCHES,
  COAT_SWATCHES,
  CURATED_PALETTES,
  GeneratorMoodId,
  MANE_SWATCHES,
  generateHarmoniousPalette,
} from './data/studioPalettes';
import { CharacterPonifier, MAX_VIEWS } from './services/CharacterPonifier';
import { Hunyuan3DService } from './services/Hunyuan3DService';
import { composeSharePoster } from './services/SharePoster';
import {
  AccessorySlot,
  EditorInteractionMode,
  EyeExpression,
  EyewearId,
  HairStrandConfig,
  HeadwearId,
  LegwearId,
  ManePresetId,
  MouthExpression,
  NeckwearId,
  PonyBodyType,
  PonyCharacterConfig,
  PonyEyeShape,
  PonySpecies,
  TailPresetId,
} from './types/pony';
import {
  exportPngDataUrl,
  exportPonyConfigJson,
  exportPonyToGlb,
} from './utils/exporters';

type StudioTabId = 'generate' | 'body' | 'face' | 'hair' | 'wardrobe' | 'files';

const MANE_LABELS: Record<ManePresetId, string> = {
  twilight_straight: '直发齐刘海',
  rainbow_spiky: '短碎发',
  pinkie_curly: '蓬蓬卷',
  rarity_coils: '大波浪',
  fluttershy_flowing: '侧披长发',
  applejack_tied: '低马尾',
  hime_cut: '姬发齐刘海',
  center_part: '中分',
  twin_tails: '双马尾',
  odango_buns: '丸子头',
  wolf_cut: '狼尾',
};

const RANDOM_PONY_NAMES = [
  '栗子', '奶糖', '云朵', '年糕', '麦芽', '豆包', '汤圆', '橘子',
  '芝麻', '雪球', '薄荷', '布丁', '可可', '桃桃', '星星', '小满',
];

const ACCESSORY_SLOT_META: Record<
  AccessorySlot,
  {
    label: string;
    scaleLabel: string;
    scaleKey: 'headwearScale' | 'eyewearScale' | 'neckwearScale' | 'legwearScale';
    min: number;
    max: number;
    items: Array<{ id: string; label: string }>;
  }
> = {
  headwear: {
    label: '头饰',
    scaleLabel: '头饰大小',
    scaleKey: 'headwearScale',
    min: 0.5,
    max: 1.8,
    items: [
      { id: 'none', label: '无' },
      { id: 'princess_tiara', label: '皇冠' },
      { id: 'hair_bow', label: '蝴蝶结' },
      { id: 'cowboy_hat', label: '牛仔帽' },
      { id: 'magical_witch_hat', label: '巫师帽' },
    ],
  },
  eyewear: {
    label: '眼镜',
    scaleLabel: '眼镜大小',
    scaleKey: 'eyewearScale',
    min: 0.6,
    max: 1.5,
    items: [
      { id: 'none', label: '无' },
      { id: 'round_glasses', label: '圆框眼镜' },
      { id: 'wonderbolt_goggles', label: '护目镜' },
      { id: 'star_shades', label: '星星墨镜' },
    ],
  },
  neckwear: {
    label: '颈饰',
    scaleLabel: '颈饰大小',
    scaleKey: 'neckwearScale',
    min: 0.6,
    max: 1.6,
    items: [
      { id: 'none', label: '无' },
      { id: 'cozy_scarf', label: '围巾' },
      { id: 'royal_peytral', label: '金胸饰' },
      { id: 'bowtie_collar', label: '领结' },
    ],
  },
  legwear: {
    label: '腿饰',
    scaleLabel: '袜子长度',
    scaleKey: 'legwearScale',
    min: 0.4,
    max: 1.6,
    items: [
      { id: 'none', label: '无' },
      { id: 'striped_socks', label: '条纹袜' },
      { id: 'golden_shoes', label: '金蹄靴' },
    ],
  },
};

class ManyPonyStudioApp {
  private sceneManager: SceneManager;
  private meshBuilder: PonyMeshBuilder;
  private hairSystem: SplineHairSystem;
  private eyeSystem: EyeSystem;
  private cutieMarkSystem: CutieMarkSystem;
  private directEditController: DirectEditController;
  private hunyuanService: Hunyuan3DService;
  private ponifier: CharacterPonifier;
  /** The pictures behind the current photo pony, kept so a side or back view can be added. */
  private ponifyFiles: File[] = [];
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
  private activeMood: GeneratorMoodId = 'any';
  private activeAccessorySlot: AccessorySlot = 'headwear';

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
    this.ponifier.keepDebugView = location.hostname === 'localhost';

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
        onAccessoryTargetChanged: (slot) => {
          this.activeAccessorySlot = slot;
          this.renderAccessorySlotItems();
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

    this.initStaticPickers();
    this.rebuildEntirePony();
    this.bindUiEvents();
    this.syncUiFromConfig();
    this.directEditController.setMode('camera');
    this.sceneManager.focusCameraOn('full');
  }

  private setActiveTab(tab: StudioTabId): void {
    document.querySelectorAll<HTMLButtonElement>('.dock-tab').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === tab);
    });
    document.querySelectorAll<HTMLElement>('.dock-pane').forEach((pane) => {
      pane.classList.toggle('active', pane.dataset.pane === tab);
    });
    const workspace = document.querySelector('.workspace') as HTMLElement | null;
    if (workspace && workspace.dataset.mobileFull === 'true') {
      workspace.dataset.mobileFull = 'false';
      const btn = document.getElementById('btn-mobile-fullscreen');
      if (btn) btn.textContent = '全屏';
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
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
    const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement | null;
    const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement | null;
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
      this.showToast('改好了，但画面上还是导入的模型。点「移除 GLB」才看得到');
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
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : mesh.material
          ? [mesh.material]
          : [];
      for (const material of materials) {
        const record = material as unknown as Record<
          string,
          { isTexture?: boolean; dispose?: () => void } | undefined
        >;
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

  private initStaticPickers(): void {
    // 1. Character starter templates with coat/mane/eye color dots
    const presetGrid = document.getElementById('character-preset-grid')!;
    presetGrid.innerHTML = '';
    for (const tpl of CHARACTER_TEMPLATES) {
      const sample = tpl.createConfig();
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-btn';
      btn.dataset.presetId = tpl.id;
      btn.innerHTML = `
        <div class="preset-info">
          <strong>${tpl.label}</strong>
          <small>${tpl.subtitle}</small>
        </div>
        <div class="preset-dots" aria-hidden="true">
          <i style="background:${sample.coatColor}"></i>
          <i style="background:${sample.manePrimaryColor}"></i>
          <i style="background:${sample.eye.irisPrimaryColor}"></i>
        </div>`;
      btn.addEventListener('click', () => {
        this.config = tpl.createConfig();
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
        this.showToast(`换成${tpl.label}了`);
      });
      presetGrid.appendChild(btn);
    }

    // 2. Species tile grid
    const speciesGrid = document.getElementById('species-tile-grid')!;
    speciesGrid.innerHTML = '';
    for (const sp of Object.values(SPECIES_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tile-btn';
      btn.dataset.species = sp.id;
      btn.textContent = sp.label;
      btn.addEventListener('click', () => {
        this.config.species = sp.id;
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
      speciesGrid.appendChild(btn);
    }

    // 3. Body type tile grid
    const bodyGrid = document.getElementById('body-type-grid')!;
    bodyGrid.innerHTML = '';
    for (const bt of Object.values(BODY_TYPE_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tile-btn';
      btn.dataset.bodyType = bt.id;
      btn.textContent = bt.label;
      btn.addEventListener('click', () => {
        this.config.bodyType = bt.id;
        this.config.proportions = { ...BODY_TYPE_PRESETS[bt.id].proportions };
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
      bodyGrid.appendChild(btn);
    }

    // 4. Curated harmonious palette cards
    const paletteGrid = document.getElementById('curated-palette-grid')!;
    paletteGrid.innerHTML = '';
    for (const pal of CURATED_PALETTES) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-card';
      btn.innerHTML = `
        <span>${pal.label}</span>
        <span class="palette-bars" aria-hidden="true">
          <i style="background:${pal.coat}"></i>
          <i style="background:${pal.mane1}"></i>
          <i style="background:${pal.mane2}"></i>
          <i style="background:${pal.iris1}"></i>
        </span>`;
      btn.addEventListener('click', () => {
        this.applyPalette(pal);
        this.showToast(`配色：${pal.label}`);
      });
      paletteGrid.appendChild(btn);
    }

    // 5. Quick color swatch rows
    this.buildSwatchRow('coat-swatch-row', COAT_SWATCHES, (hex) => {
      this.config.coatColor = hex;
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
    });
    this.buildSwatchRow('mane-swatch-row', MANE_SWATCHES, (hex) => {
      this.config.manePrimaryColor = hex;
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
    });
    this.buildSwatchRow('acc-swatch-row', ACCENT_SWATCHES, (hex) => {
      this.config.accessories.accentColor = hex;
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
    });

    // 6. Eye shape tile grid
    const eyeGrid = document.getElementById('eye-shape-grid')!;
    eyeGrid.innerHTML = '';
    for (const es of Object.values(EYE_SHAPE_PRESETS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tile-btn';
      btn.dataset.eyeShape = es.id;
      btn.textContent = es.label;
      btn.addEventListener('click', () => {
        this.config.eye.shape = es.id;
        if (es.id === 'applejack_classic') this.config.eye.freckles = true;
        this.eyeSystem.updateEyes(this.config);
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
        this.showToast(es.label);
      });
      eyeGrid.appendChild(btn);
    }

    // 7. Cutie mark SVG visual thumbnail grid
    const cmGrid = document.getElementById('cutie-preset-grid')!;
    cmGrid.innerHTML = '';
    for (const cm of Object.values(BUILTIN_CUTIE_MARKS)) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cutie-tile';
      btn.dataset.cutieId = cm.id;
      const shortName = cm.label.includes('·') ? cm.label.split('·')[1].trim() : cm.label;
      btn.title = cm.label;
      btn.innerHTML = `<img src="${cm.svgDataUrl}" alt="${shortName}" /><span>${shortName}</span>`;
      btn.addEventListener('click', () => {
        if (!this.currentRig) return;
        this.config.cutieMark.presetName = cm.id;
        this.config.cutieMark.imageDataUrl = cm.svgDataUrl;
        this.config.cutieMark.enabled = true;
        void this.cutieMarkSystem.updateCutieMark(
          this.config,
          this.currentRig.bodyMesh,
          this.currentRig.rootGroup
        );
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
      cmGrid.appendChild(btn);
    }

    // 8. Strand template dropdown
    const templateSelect = document.getElementById('select-strand-template') as HTMLSelectElement;
    templateSelect.innerHTML = '';
    for (const tpl of MANE_STRAND_TEMPLATES) {
      const opt = document.createElement('option');
      opt.value = tpl.id;
      opt.textContent = tpl.label;
      templateSelect.appendChild(opt);
    }

    // 9. Active accessory slot item tiles
    this.renderAccessorySlotItems();
  }

  private buildSwatchRow(containerId: string, hexes: string[], onPick: (hex: string) => void): void {
    const row = document.getElementById(containerId);
    if (!row) return;
    row.innerHTML = '';
    for (const hex of hexes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.background = hex;
      btn.title = hex;
      btn.addEventListener('click', () => onPick(hex));
      row.appendChild(btn);
    }
  }

  private renderAccessorySlotItems(): void {
    const slot = this.activeAccessorySlot;
    const meta = ACCESSORY_SLOT_META[slot];
    const grid = document.getElementById('acc-item-grid');
    if (!grid) return;
    grid.innerHTML = '';
    const currentValue = this.config.accessories[slot];
    for (const item of meta.items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'tile-btn';
      btn.classList.toggle('active', currentValue === item.id);
      btn.textContent = item.label;
      btn.addEventListener('click', () => {
        if (slot === 'headwear') this.config.accessories.headwear = item.id as HeadwearId;
        else if (slot === 'eyewear') this.config.accessories.eyewear = item.id as EyewearId;
        else if (slot === 'neckwear') this.config.accessories.neckwear = item.id as NeckwearId;
        else this.config.accessories.legwear = item.id as LegwearId;
        this.directEditController.rememberAccessorySlot(slot);
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
      grid.appendChild(btn);
    }

    // Sync active slot scale slider bounds and value
    const scaleLabel = document.getElementById('acc-scale-label');
    const scaleSlider = document.getElementById('slider-acc-active-scale') as HTMLInputElement | null;
    const scaleVal = document.getElementById('val-acc-active-scale');
    if (scaleLabel) scaleLabel.textContent = meta.scaleLabel;
    if (scaleSlider) {
      scaleSlider.min = String(meta.min);
      scaleSlider.max = String(meta.max);
      const val = this.config.accessories[meta.scaleKey] ?? 1;
      scaleSlider.value = String(val);
      if (scaleVal) scaleVal.textContent = val.toFixed(2);
    }

    // Highlight active slot tab & show dot on equipped slots
    document.querySelectorAll<HTMLButtonElement>('[data-acc-slot]').forEach((btn) => {
      const s = btn.dataset.accSlot as AccessorySlot;
      btn.classList.toggle('active', s === slot);
      btn.classList.toggle('has-item', this.config.accessories[s] !== 'none');
    });
  }

  private renderStrandChips(): void {
    const listEl = document.getElementById('strand-chip-list');
    const countEl = document.getElementById('strand-count-label');
    if (!listEl) return;
    const all = [...this.config.maneStrands, ...this.config.tailStrands];
    if (countEl) countEl.textContent = `${all.length} 缕`;
    const selectedId = this.hairSystem.getSelection().strandId;
    listEl.innerHTML = '';
    for (const s of all) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'strand-chip';
      btn.dataset.strandId = s.id;
      btn.classList.toggle('active', s.id === selectedId);
      btn.textContent = s.name;
      btn.addEventListener('click', () => {
        if (this.importedGlb) {
          this.showToast('画面上是导入的模型。先点「移除 GLB」再编辑头发');
          return;
        }
        if (this.directEditController.getMode() !== 'hair_spline') {
          this.directEditController.setMode('hair_spline');
        }
        this.directEditController.selectHairNode(s.id, 0);
      });
      listEl.appendChild(btn);
    }
  }

  private applyPalette(pal: {
    coat: string;
    coatSec: string;
    hoof: string;
    mane1: string;
    mane2: string;
    mane3: string;
    iris1: string;
    iris2: string;
    accent: string;
  }): void {
    this.config.coatColor = pal.coat;
    this.config.coatSecondaryColor = pal.coatSec;
    this.config.hoofColor = pal.hoof;
    this.config.manePrimaryColor = pal.mane1;
    this.config.maneSecondaryColor = pal.mane2;
    this.config.maneTernaryColor = pal.mane3;
    this.config.eye.irisPrimaryColor = pal.iris1;
    this.config.eye.irisSecondaryColor = pal.iris2;
    this.config.accessories.accentColor = pal.accent;
    this.rebuildEntirePony();
    this.syncUiFromConfig();
    this.pushHistorySnapshot();
  }

  /**
   * Pictures of one person or character. With `add`, they join the ones already read (a side or
   * back view after the front one); otherwise they replace them.
   */
  private async handlePonifyFiles(files: File[], add = false): Promise<void> {
    const images = files.filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return;
    const all = add ? [...this.ponifyFiles, ...images] : images;
    const tooMany = all.length > MAX_VIEWS;
    const used = all.slice(0, MAX_VIEWS);
    try {
      this.showToast('在看照片，第一次要多等几秒…');
      const result = await this.ponifier.ponifyFromImageFiles(used);
      this.ponifyFiles = used;

      const thumb = document.getElementById('ponify-preview-img') as HTMLImageElement | null;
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
          .map((hex) => `<span class="palette-dot" style="background:${hex}" title="${hex}"></span>`)
          .join('');
        summary.textContent = result.summaryText;
      }

      this.config = result.generatedConfig;
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
      this.sceneManager.focusCameraOn('full');
      this.showToast(tooMany ? `只看了前 ${MAX_VIEWS} 张。${result.summaryText}` : result.summaryText);
    } catch (err) {
      console.error(err);
      this.showToast('这张图没读出来，换一张试试');
    }
  }

  private bindUiEvents(): void {
    // Dock tab switching
    document.querySelectorAll<HTMLButtonElement>('.dock-tab').forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab as StudioTabId;
        this.setActiveTab(tab);
      });
    });

    // Mobile full-screen toggle
    document.getElementById('btn-mobile-fullscreen')?.addEventListener('click', (e) => {
      const workspace = document.querySelector('.workspace') as HTMLElement | null;
      if (!workspace) return;
      const next = workspace.dataset.mobileFull !== 'true';
      workspace.dataset.mobileFull = String(next);
      (e.currentTarget as HTMLButtonElement).textContent = next ? '收起' : '全屏';
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    });

    // 1. Photo-to-Pony: file picker, drag-drop, clipboard Ctrl+V
    const ponifyInput = document.getElementById('input-ponify-photo') as HTMLInputElement | null;
    ponifyInput?.addEventListener('change', () => {
      const files = Array.from(ponifyInput.files ?? []);
      // Cleared so that picking the same file again still fires.
      ponifyInput.value = '';
      void this.handlePonifyFiles(files);
    });
    const moreInput = document.getElementById('input-ponify-more') as HTMLInputElement | null;
    moreInput?.addEventListener('change', () => {
      const files = Array.from(moreInput.files ?? []);
      moreInput.value = '';
      void this.handlePonifyFiles(files, true);
    });
    document.getElementById('btn-ponify-more')?.addEventListener('click', () => moreInput?.click());

    const dropzone = document.getElementById('ponify-dropzone');
    if (dropzone) {
      dropzone.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropzone.classList.add('is-dragover');
      });
      dropzone.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
      dropzone.addEventListener('drop', (e) => {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
        void this.handlePonifyFiles(Array.from(e.dataTransfer?.files ?? []));
      });
    }

    window.addEventListener('paste', (e) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const files = Array.from(items)
        .filter((item) => item.type.startsWith('image/'))
        .map((item) => item.getAsFile())
        .filter((file): file is File => file !== null);
      if (files.length === 0) return;
      this.setActiveTab('generate');
      void this.handlePonifyFiles(files);
    });

    document.getElementById('btn-ponify-tweak')?.addEventListener('click', () => {
      this.setActiveTab('body');
    });

    // 2. Mood & smart generator buttons
    document.querySelectorAll<HTMLButtonElement>('[data-mood]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.activeMood = (btn.dataset.mood as GeneratorMoodId) || 'any';
        document
          .querySelectorAll<HTMLButtonElement>('[data-mood]')
          .forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    document.getElementById('btn-random-pony')?.addEventListener('click', () => this.randomizePony('all'));
    document.getElementById('btn-gen-full')?.addEventListener('click', () => this.randomizePony('all'));
    document.getElementById('btn-gen-palette')?.addEventListener('click', () => this.randomizePony('palette'));
    document.getElementById('btn-quick-palette')?.addEventListener('click', () => this.randomizePony('palette'));
    document.getElementById('btn-roll-palette-inline')?.addEventListener('click', () => this.randomizePony('palette'));
    document.getElementById('btn-gen-hair')?.addEventListener('click', () => this.randomizePony('hair'));
    document.getElementById('btn-quick-hair')?.addEventListener('click', () => this.randomizePony('hair'));
    document.getElementById('btn-gen-outfit')?.addEventListener('click', () => this.randomizePony('outfit'));

    // Mode switcher buttons
    document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mode = btn.dataset.mode as EditorInteractionMode;
        if (this.importedGlb && mode !== 'camera') {
          this.showToast('画面上是导入的模型。先点「移除 GLB」，再直接编辑');
          this.directEditController.setMode('camera');
          return;
        }
        this.directEditController.setMode(mode);
        if (mode === 'hair_spline') this.setActiveTab('hair');
        else if (mode === 'eye_gaze') this.setActiveTab('face');
        else if (mode === 'accessory' || mode === 'cutie_mark') this.setActiveTab('wardrobe');
      });
    });

    // Camera quick focus buttons
    document.querySelectorAll<HTMLButtonElement>('.cam-btn[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const region = btn.dataset.cam as 'full' | 'head' | 'flank' | 'tail';
        this.sceneManager.focusCameraOn(region);
      });
    });

    document.getElementById('btn-focus-eye')?.addEventListener('click', () => {
      this.sceneManager.focusCameraOn('head');
    });

    document.getElementById('btn-enter-eye-gaze')?.addEventListener('click', () => {
      this.directEditController.setMode('eye_gaze');
    });

    document.getElementById('btn-enter-cutie-drag')?.addEventListener('click', () => {
      this.directEditController.setMode('cutie_mark');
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
      (e.currentTarget as HTMLButtonElement).classList.toggle('active', this.turntableActive);
    });

    const saveScreenshot = async () => {
      await this.hairSystem.whenSettled();
      const prevMode = this.directEditController.getMode();
      this.directEditController.setMode('camera');
      const pngUrl = this.sceneManager.capturePngDataUrl(true);
      exportPngDataUrl(pngUrl, this.config.name);
      this.directEditController.setMode(prevMode);
      this.showToast('PNG 存好了');
    };
    document.getElementById('btn-screenshot')?.addEventListener('click', saveScreenshot);
    document.getElementById('btn-files-screenshot')?.addEventListener('click', saveScreenshot);

    document.getElementById('btn-share')?.addEventListener('click', () => this.openSharePoster());
    document.getElementById('btn-ponify-share')?.addEventListener('click', () => this.openSharePoster());
    document.getElementById('btn-files-share')?.addEventListener('click', () => this.openSharePoster());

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
      this.showToast('海报存好了');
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

    const handleExportGlb = async () => {
      if (!this.currentRig) return;
      this.showToast('导出 GLB 中…');
      await this.hairSystem.whenSettled();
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
        this.showToast('GLB 存好了');
      } catch (err) {
        this.showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        this.directEditController.setMode(prevMode);
      }
    };
    document.getElementById('btn-export-glb')?.addEventListener('click', handleExportGlb);
    document.getElementById('btn-files-export-glb')?.addEventListener('click', handleExportGlb);

    // Basic info & Body
    const nameInput = document.getElementById('input-pony-name') as HTMLInputElement;
    nameInput.addEventListener('input', () => {
      this.config.name = nameInput.value;
      this.syncStageBadge();
    });
    nameInput.addEventListener('change', () => this.pushHistorySnapshot());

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

    const etherealCheck = document.getElementById('check-ethereal-hair') as HTMLInputElement;
    etherealCheck?.addEventListener('change', () => {
      this.config.etherealHairFlow = etherealCheck.checked;
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
    });

    document.getElementById('btn-reset-body')?.addEventListener('click', () => {
      this.config.proportions = { ...BODY_TYPE_PRESETS[this.config.bodyType].proportions };
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
      this.showToast('体型改回默认了');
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
        this.syncStageBadge();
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
    document.querySelectorAll<HTMLButtonElement>('[data-acc-slot]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const slot = btn.dataset.accSlot as AccessorySlot;
        this.activeAccessorySlot = slot;
        this.directEditController.rememberAccessorySlot(slot);
        this.renderAccessorySlotItems();
        this.syncAccessoryEditUi();
      });
    });

    const accScaleSlider = document.getElementById(
      'slider-acc-active-scale'
    ) as HTMLInputElement | null;
    accScaleSlider?.addEventListener('input', () => {
      const meta = ACCESSORY_SLOT_META[this.activeAccessorySlot];
      const val = parseFloat(accScaleSlider.value);
      this.config.accessories[meta.scaleKey] = val;
      const valEl = document.getElementById('val-acc-active-scale');
      if (valEl) valEl.textContent = val.toFixed(2);
      this.rebuildEntirePony();
    });
    accScaleSlider?.addEventListener('change', () => this.pushHistorySnapshot());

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
      const slot = this.activeAccessorySlot;
      if (this.config.accessories[slot] === 'none') {
        this.showToast('先选一件配饰，再来移动或旋转');
        return;
      }
      this.directEditController.editAccessory(slot, tool);
    };
    document.getElementById('btn-acc-move')?.addEventListener('click', () => editAccessory('translate'));
    document.getElementById('btn-acc-rotate')?.addEventListener('click', () => editAccessory('rotate'));
    document.getElementById('btn-acc-reset')?.addEventListener('click', () => {
      const slot = this.activeAccessorySlot;
      if (slot === 'headwear') delete this.config.accessories.headwearPose;
      else if (slot === 'eyewear') delete this.config.accessories.eyewearPose;
      else if (slot === 'neckwear') delete this.config.accessories.neckwearPose;
      else delete this.config.accessories.legwearPose;
      this.rebuildEntirePony();
      this.pushHistorySnapshot();
      this.showToast('配饰已回到原位');
    });

    // Mane & Tail preset tile grids
    document.querySelectorAll<HTMLButtonElement>('[data-mane-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.manePreset as ManePresetId;
        this.config.manePreset = preset;
        this.config.maneStrands = buildManePresetStrands(preset);
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
    });

    document.querySelectorAll<HTMLButtonElement>('[data-tail-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const preset = btn.dataset.tailPreset as TailPresetId;
        this.config.tailPreset = preset;
        this.config.tailStrands = buildTailPresetStrands(preset);
        this.rebuildEntirePony();
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
    });

    // Selected Strand Sliders
    const radiusSlider = document.getElementById('slider-strand-radius') as HTMLInputElement;
    const twistSlider = document.getElementById('slider-strand-twist') as HTMLInputElement;
    const streakSlider = document.getElementById('slider-strand-streak') as HTMLInputElement;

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

    // Add / Duplicate / Delete custom hair strand
    const templateSelect = document.getElementById('select-strand-template') as HTMLSelectElement;
    const mirrorCheck = document.getElementById('check-strand-mirror') as HTMLInputElement;
    const syncMirrorAvailability = () => {
      const tpl = MANE_STRAND_TEMPLATES.find((t) => t.id === templateSelect.value);
      mirrorCheck.disabled = !tpl?.mirrorable;
    };
    templateSelect.addEventListener('change', syncMirrorAvailability);
    syncMirrorAvailability();

    document.getElementById('btn-add-mane-strand')?.addEventListener('click', () => {
      const tpl =
        MANE_STRAND_TEMPLATES.find((t) => t.id === templateSelect.value) ?? MANE_STRAND_TEMPLATES[0];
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
      this.renderStrandChips();
      this.pushHistorySnapshot();
      this.showToast(`加了${added.length > 1 ? '一对' : '一缕'}${tpl.label}，拖粉色发根挪位置`);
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
      this.renderStrandChips();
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
      this.renderStrandChips();
      this.pushHistorySnapshot();
      this.showToast('已复制，拖粉色发根挪到想要的位置');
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
      this.renderStrandChips();
      this.pushHistorySnapshot();
      this.showToast('删掉了');
    });

    // Eye highlight segmented row
    document.querySelectorAll<HTMLButtonElement>('[data-highlight]').forEach((btn) => {
      btn.addEventListener('click', () => {
        this.config.eye.highlightStyle =
          btn.dataset.highlight as PonyCharacterConfig['eye']['highlightStyle'];
        this.eyeSystem.updateEyes(this.config);
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      });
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
    bindEyeInput('slider-pupil-scale', (v) => (this.config.eye.pupilScale = parseFloat(v)));
    bindEyeInput('slider-eyelid-upper', (v) => (this.config.eye.eyelidUpper = parseFloat(v)));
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

    document.querySelectorAll<HTMLButtonElement>('[data-eye-expression]').forEach((btn) =>
      btn.addEventListener('click', () => {
        this.config.eyeExpression = btn.dataset.eyeExpression as EyeExpression;
        this.eyeSystem.updateEyes(this.config);
        this.syncUiFromConfig();
        this.pushHistorySnapshot();
      })
    );
    document.querySelectorAll<HTMLButtonElement>('[data-mouth-expression]').forEach((btn) =>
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

    // Cutie Mark Upload & Controls
    const cmUpload = document.getElementById('input-cutie-upload') as HTMLInputElement;
    cmUpload.addEventListener('change', () => {
      const file = cmUpload.files?.[0];
      if (!file || !this.currentRig) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && this.currentRig) {
          this.config.cutieMark.imageDataUrl = reader.result;
          this.config.cutieMark.presetName = 'custom';
          this.config.cutieMark.enabled = true;
          void this.cutieMarkSystem.updateCutieMark(
            this.config,
            this.currentRig.bodyMesh,
            this.currentRig.rootGroup
          );
          this.directEditController.setMode('cutie_mark');
          this.syncUiFromConfig();
          this.pushHistorySnapshot();
          this.showToast('已贴上，可以直接在身上拖动位置');
        }
      };
      reader.readAsDataURL(file);
    });

    const cmScaleSlider = document.getElementById('slider-cm-scale') as HTMLInputElement;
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

    const cmEnableCheck = document.getElementById('check-cm-enable') as HTMLInputElement;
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

    const cmMirrorCheck = document.getElementById('check-cm-mirror') as HTMLInputElement;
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
    document.getElementById('btn-hunyuan-generate')?.addEventListener('click', async () => {
      if (!this.currentRig) return;
      const endpointUrl = (
        document.getElementById('input-hunyuan-url') as HTMLInputElement
      ).value.trim();
      const prompt = this.hunyuanService.buildHunyuanPrompt(this.config);

      try {
        this.showToast('正在请求 Hunyuan3D…');
        await this.hairSystem.whenSettled();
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
        this.showToast(`生成失败：${message}`);
      }
    });

    const importGlbInput = document.getElementById('input-import-glb') as HTMLInputElement;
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
        console.error(err);
        this.showToast('这个文件打不开，确认是 .glb 吗');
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
      this.showToast('存档好了');
    });

    const loadJsonInput = document.getElementById('input-load-json') as HTMLInputElement;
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
          this.showToast(`读档：${parsed.name}`);
        } catch (err) {
          console.error(err);
          this.showToast('这个存档读不了');
        }
      };
      reader.readAsText(file);
    });
  }

  private randomizePony(scope: 'all' | 'palette' | 'hair' | 'outfit' = 'all'): void {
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
      'none',
      'princess_tiara',
      'hair_bow',
      'cowboy_hat',
      'magical_witch_hat',
    ];
    const eyewearList: EyewearId[] = [
      'none',
      'none',
      'none',
      'round_glasses',
      'wonderbolt_goggles',
      'star_shades',
    ];
    const neckwearList: NeckwearId[] = [
      'none',
      'none',
      'royal_peytral',
      'cozy_scarf',
      'bowtie_collar',
    ];
    const legwearList: LegwearId[] = ['none', 'none', 'striped_socks', 'golden_shoes'];
    const cmKeys = Object.keys(BUILTIN_CUTIE_MARKS);
    const pick = <T>(arr: T[]): T => arr[Math.floor(Math.random() * arr.length)];
    const pickDifferent = <T>(arr: T[], current: T): T => {
      const others = arr.filter((x) => x !== current);
      return others.length ? pick(others) : current;
    };

    if (scope === 'palette') {
      const pal = generateHarmoniousPalette(this.activeMood);
      this.applyPalette(pal);
      this.showToast('换了配色');
      return;
    }

    if (scope === 'hair') {
      const manePreset = pickDifferent(maneList, this.config.manePreset);
      const tailPreset = pick(tailList);
      this.config.manePreset = manePreset;
      this.config.tailPreset = tailPreset;
      this.config.maneStrands = buildManePresetStrands(manePreset);
      this.config.tailStrands = buildTailPresetStrands(tailPreset);
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
      this.showToast(`发型：${MANE_LABELS[manePreset]}`);
      return;
    }

    if (scope === 'outfit') {
      this.config.accessories = {
        headwear: pick(headwearList),
        eyewear: pick(eyewearList),
        neckwear: pick(neckwearList),
        legwear: pick(legwearList),
        accentColor: generateHarmoniousPalette(this.activeMood).accent,
      };
      this.rebuildEntirePony();
      this.syncUiFromConfig();
      this.pushHistorySnapshot();
      this.showToast('换了配饰');
      return;
    }

    const pal = generateHarmoniousPalette(this.activeMood);
    const manePreset = pick(maneList);
    const tailPreset = pick(tailList);
    const cmKey = pick(cmKeys);

    this.config = {
      ...this.config,
      name: pick(RANDOM_PONY_NAMES),
      characterPresetId: 'custom_random',
      species: pick(speciesList),
      coatColor: pal.coat,
      coatSecondaryColor: pal.coatSec,
      hoofColor: pal.hoof,
      manePrimaryColor: pal.mane1,
      maneSecondaryColor: pal.mane2,
      maneTernaryColor: pal.mane3,
      manePreset,
      tailPreset,
      maneStrands: buildManePresetStrands(manePreset),
      tailStrands: buildTailPresetStrands(tailPreset),
      eye: {
        ...this.config.eye,
        shape: pick(eyeList),
        irisPrimaryColor: pal.iris1,
        irisSecondaryColor: pal.iris2,
        eyeshadowColor: pal.mane3,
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
        accentColor: pal.accent,
      },
    };

    this.rebuildEntirePony();
    this.syncUiFromConfig();
    this.pushHistorySnapshot();
    this.showToast(`${this.config.name}：${SPECIES_PRESETS[this.config.species].label}，${MANE_LABELS[manePreset]}`);
  }

  private syncStageBadge(): void {
    const nameEl = document.getElementById('stage-pony-name');
    const tagEl = document.getElementById('stage-pony-tag');
    const dotEl = document.getElementById('stage-coat-dot');
    if (dotEl) dotEl.style.background = this.config.coatColor;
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

    document.querySelectorAll<HTMLButtonElement>('[data-species]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.species === c.species);
    });
    const speciesDesc = document.getElementById('species-desc');
    if (speciesDesc) speciesDesc.textContent = SPECIES_PRESETS[c.species].description;

    (document.getElementById('check-horn-glow') as HTMLInputElement).checked = c.hornGlowActive;
    (document.getElementById('color-horn-glow') as HTMLInputElement).value = c.hornGlowColor;

    const etherealEl = document.getElementById('check-ethereal-hair') as HTMLInputElement | null;
    if (etherealEl) etherealEl.checked = Boolean(c.etherealHairFlow);

    document.querySelectorAll<HTMLButtonElement>('[data-body-type]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.bodyType === c.bodyType);
    });
    const bodyDesc = document.getElementById('body-type-desc');
    if (bodyDesc) bodyDesc.textContent = BODY_TYPE_PRESETS[c.bodyType].description;

    const setSlider = (sliderId: string, valId: string, val: number): void => {
      const s = document.getElementById(sliderId) as HTMLInputElement | null;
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
    (document.getElementById('color-coat-sec') as HTMLInputElement).value = c.coatSecondaryColor;
    (document.getElementById('color-hoof') as HTMLInputElement).value = c.hoofColor;
    (document.getElementById('color-mane-1') as HTMLInputElement).value = c.manePrimaryColor;
    (document.getElementById('color-mane-2') as HTMLInputElement).value = c.maneSecondaryColor;
    (document.getElementById('color-mane-3') as HTMLInputElement).value = c.maneTernaryColor;

    // Accessories
    if (c.accessories) {
      (document.getElementById('color-acc-accent') as HTMLInputElement).value =
        c.accessories.accentColor || '#ffd166';
      this.renderAccessorySlotItems();
      this.syncAccessoryEditUi();
    }

    // Mane & tail tiles
    document.querySelectorAll<HTMLButtonElement>('[data-mane-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.manePreset === c.manePreset);
    });
    document.querySelectorAll<HTMLButtonElement>('[data-tail-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tailPreset === c.tailPreset);
    });

    // Eye shape & highlight tiles
    document.querySelectorAll<HTMLButtonElement>('[data-eye-shape]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.eyeShape === c.eye.shape);
    });
    const eyeDesc = document.getElementById('eye-shape-desc');
    if (eyeDesc) eyeDesc.textContent = EYE_SHAPE_PRESETS[c.eye.shape].description;

    document.querySelectorAll<HTMLButtonElement>('[data-highlight]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.highlight === c.eye.highlightStyle);
    });

    (document.getElementById('color-iris-1') as HTMLInputElement).value = c.eye.irisPrimaryColor;
    (document.getElementById('color-iris-2') as HTMLInputElement).value = c.eye.irisSecondaryColor;
    const eyeshadowInput = document.getElementById('color-eyeshadow') as HTMLInputElement | null;
    if (eyeshadowInput) eyeshadowInput.value = c.eye.eyeshadowColor || '#6ec6ff';

    setSlider('slider-iris-scale', 'val-iris-scale', c.eye.irisScale);
    setSlider('slider-pupil-scale', 'val-pupil-scale', c.eye.pupilScale);
    setSlider('slider-eyelid-upper', 'val-eyelid-upper', c.eye.eyelidUpper);
    setSlider('slider-eye-tilt', 'val-eye-tilt', c.eye.tilt ?? 0);
    (document.getElementById('check-eyelashes') as HTMLInputElement).checked = c.eye.eyelashes;
    const frecklesCheck = document.getElementById('check-freckles') as HTMLInputElement | null;
    if (frecklesCheck) frecklesCheck.checked = Boolean(c.eye.freckles);

    const eyeExpression = c.eyeExpression ?? 'normal';
    const mouthExpression = c.mouthExpression ?? 'smile';
    document
      .querySelectorAll<HTMLButtonElement>('[data-eye-expression]')
      .forEach((btn) => btn.classList.toggle('active', btn.dataset.eyeExpression === eyeExpression));
    document
      .querySelectorAll<HTMLButtonElement>('[data-mouth-expression]')
      .forEach((btn) =>
        btn.classList.toggle('active', btn.dataset.mouthExpression === mouthExpression)
      );
    const blushCheck = document.getElementById('check-blush') as HTMLInputElement | null;
    if (blushCheck) blushCheck.checked = Boolean(c.blush);

    // Cutie mark grid & sliders
    document.querySelectorAll<HTMLButtonElement>('[data-cutie-id]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.cutieId === c.cutieMark.presetName);
    });
    setSlider('slider-cm-scale', 'val-cm-scale', c.cutieMark.scale);
    setSlider('slider-cm-rot', 'val-cm-rot', c.cutieMark.rotation);
    (document.getElementById('check-cm-enable') as HTMLInputElement).checked = c.cutieMark.enabled;
    (document.getElementById('check-cm-mirror') as HTMLInputElement).checked =
      c.cutieMark.mirrorBothSides;

    const { strandId } = this.hairSystem.getSelection();
    this.syncSelectedStrandPanel(strandId);
    this.renderStrandChips();
    this.syncHunyuanPromptBox();
  }

  private syncSelectedStrandPanel(strandId: string | null): void {
    const labelEl = document.getElementById('selected-strand-label');
    document.querySelectorAll<HTMLButtonElement>('.strand-chip').forEach((btn) => {
      btn.classList.toggle('active', Boolean(strandId && btn.dataset.strandId === strandId));
    });
    if (!strandId) {
      if (labelEl) labelEl.textContent = '未选中';
      return;
    }
    const built = this.hairSystem.getBuiltStrand(strandId);
    if (!built) return;

    if (labelEl) labelEl.textContent = built.config.name;
    (document.getElementById('slider-strand-radius') as HTMLInputElement).value = String(
      built.config.baseRadius
    );
    document.getElementById('val-strand-radius')!.textContent = built.config.baseRadius.toFixed(2);

    (document.getElementById('slider-strand-twist') as HTMLInputElement).value = String(
      built.config.twist
    );
    document.getElementById('val-strand-twist')!.textContent = built.config.twist.toFixed(2);

    (document.getElementById('slider-strand-streak') as HTMLInputElement).value = String(
      built.config.streakRatio
    );
    document.getElementById('val-strand-streak')!.textContent = built.config.streakRatio.toFixed(2);
  }

  private syncHunyuanPromptBox(): void {
    const box = document.getElementById('textarea-hunyuan-prompt') as HTMLTextAreaElement | null;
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
    const slot = this.activeAccessorySlot;
    const target = document.getElementById('acc-edit-target');
    if (target) target.textContent = ACCESSORY_SLOT_META[slot].label;
    const editing =
      this.directEditController.getMode() === 'accessory' &&
      this.directEditController.getAccessorySlot() === slot;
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
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    await this.hairSystem.whenSettled();

    const prevMode = this.directEditController.getMode();
    this.directEditController.setMode('camera');
    const portrait = this.sceneManager.renderPortrait(1280, 1340, this.shareView);
    this.directEditController.setMode(prevMode);

    const c = this.config;
    const poster = composeSharePoster({
      portrait,
      name: c.name,
      subtitle: [SPECIES_PRESETS[c.species].label, MANE_LABELS[c.manePreset]]
        .filter(Boolean)
        .join(' · '),
      palette: [
        c.coatColor,
        c.manePrimaryColor,
        c.maneSecondaryColor,
        c.maneTernaryColor,
        c.eye.irisPrimaryColor,
      ],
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
