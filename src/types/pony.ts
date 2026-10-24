export type PonySpecies =
  | 'earth_pony'
  | 'pegasus'
  | 'unicorn'
  | 'alicorn'
  | 'bat_pony'
  | 'kirin';

export type PonyBodyType =
  | 'standard_mare'
  | 'filly'
  | 'slender_tall'
  | 'stallion_buff'
  | 'royal_alicorn';

export type PonyEyeShape =
  | 'twilight_round'
  | 'rarity_glamour'
  | 'fluttershy_gentle'
  | 'rainbow_sporty'
  | 'applejack_classic'
  | 'bat_slit';

export type ManePresetId =
  | 'twilight_straight'
  | 'rainbow_spiky'
  | 'pinkie_curly'
  | 'rarity_coils'
  | 'fluttershy_flowing'
  | 'applejack_tied'
  | 'hime_cut'
  | 'center_part'
  | 'twin_tails'
  | 'odango_buns'
  | 'wolf_cut';

export type EyeExpression =
  | 'normal'
  | 'smiling'
  | 'closed'
  | 'wink'
  | 'half'
  | 'wide'
  | 'sad'
  | 'angry';

export type MouthExpression =
  | 'smile'
  | 'neutral'
  | 'grin'
  | 'laugh'
  | 'tongue'
  | 'smirk'
  | 'o'
  | 'frown'
  | 'pout';

export type TailPresetId =
  | 'twilight_straight'
  | 'rainbow_layered'
  | 'pinkie_poofy'
  | 'rarity_curled'
  | 'fluttershy_swept'
  | 'applejack_banded';

export type EditorInteractionMode =
  | 'camera'
  | 'hair_spline'
  | 'eye_gaze'
  | 'cutie_mark'
  | 'accessory';

/** Which wardrobe slot the viewport gizmo is editing. */
export type AccessorySlot = 'headwear' | 'eyewear' | 'neckwear' | 'legwear';

/** Extra pose on top of the accessory's built-in placement. Meters and radians, parent-local. */
export interface AccessoryPose {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
}

export type HeadwearId =
  | 'none'
  | 'princess_tiara'
  | 'cowboy_hat'
  | 'hair_bow'
  | 'magical_witch_hat';

export type EyewearId =
  | 'none'
  | 'round_glasses'
  | 'star_shades'
  | 'wonderbolt_goggles';

export type NeckwearId =
  | 'none'
  | 'royal_peytral'
  | 'cozy_scarf'
  | 'bowtie_collar';

export type LegwearId =
  | 'none'
  | 'striped_socks'
  | 'golden_shoes';

export interface PonyAccessoriesConfig {
  headwear: HeadwearId;
  eyewear: EyewearId;
  neckwear: NeckwearId;
  legwear: LegwearId;
  accentColor: string;
  /** Per-slot size multipliers, default 1. For legwear it scales how far up the leg it reaches. */
  headwearScale?: number;
  eyewearScale?: number;
  neckwearScale?: number;
  legwearScale?: number;
  /** User offset on top of the authored placement. Omitted means zero. */
  headwearPose?: AccessoryPose;
  eyewearPose?: AccessoryPose;
  neckwearPose?: AccessoryPose;
  legwearPose?: AccessoryPose;
}

export interface Vec3Tuple {
  x: number;
  y: number;
  z: number;
}

export interface HairStrandConfig {
  id: string;
  name: string;
  region: 'mane' | 'tail';
  /** 3D spline control points in local anchor frame */
  points: Vec3Tuple[];
  /** Base radius in meters */
  baseRadius: number;
  /** Cross-section flatness (1.0 = round, 0.38 = stylized flat anime lock) */
  flatness: number;
  /** Twist angle along strand in radians */
  twist: number;
  /** Primary & streak color overrides */
  primaryColor?: string;
  streakColor?: string;
  streakRatio: number;
  /** 'blunt' keeps full width to the end and caps it flat (straight-cut bangs/tail). */
  tipStyle?: 'taper' | 'blunt';
}

export interface BodyProportions {
  heightScale: number;
  torsoLength: number;
  torsoThickness: number;
  legLength: number;
  legThickness: number;
  neckLength: number;
  headScale: number;
  muzzleLength: number;
  muzzleSquareness: number;
  hornLength: number;
  wingSpan: number;
  wingFold: number;
}

export interface EyeConfig {
  shape: PonyEyeShape;
  irisPrimaryColor: string;
  irisSecondaryColor: string;
  scleraColor: string;
  eyeshadowColor: string;
  freckles: boolean;
  pupilScale: number;
  irisScale: number;
  gazeX: number;
  gazeY: number;
  eyelidUpper: number;
  eyelidLower: number;
  eyelashes: boolean;
  highlightStyle: 'classic_dual' | 'sparkle' | 'heart' | 'minimal';
  /** Radians; positive raises the outer eye corner. */
  tilt?: number;
}

export interface CutieMarkConfig {
  enabled: boolean;
  imageDataUrl: string;
  presetName: string;
  position: Vec3Tuple;
  scale: number;
  rotation: number;
  mirrorBothSides: boolean;
}

export interface PonyCharacterConfig {
  name: string;
  characterPresetId: string;
  species: PonySpecies;
  bodyType: PonyBodyType;
  proportions: BodyProportions;
  coatColor: string;
  coatSecondaryColor: string;
  hoofColor: string;
  hornGlowColor: string;
  hornGlowActive: boolean;
  manePrimaryColor: string;
  maneSecondaryColor: string;
  maneTernaryColor: string;
  manePreset: ManePresetId;
  tailPreset: TailPresetId;
  eye: EyeConfig;
  /** Defaults to 'normal'. Adjusts eyelids/brows on top of `eye` without changing it. */
  eyeExpression?: EyeExpression;
  /** Defaults to 'smile'. */
  mouthExpression?: MouthExpression;
  blush?: boolean;
  maneStrands: HairStrandConfig[];
  tailStrands: HairStrandConfig[];
  cutieMark: CutieMarkConfig;
  accessories: PonyAccessoriesConfig;
  etherealHairFlow: boolean;
  customGlbMode: 'none' | 'replace_body' | 'accessory';
}
