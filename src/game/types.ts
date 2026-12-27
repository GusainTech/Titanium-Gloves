export type Stance = 'orthodox' | 'southpaw';

export type AlignMode = 'native' | 'wrist' | 'palm';

export type SpatialMode = 'occlusion-wireframe' | 'wireframe' | 'occlusion' | 'off';

export type GameState = 'idle' | 'lobby' | 'countdown' | 'playing' | 'paused' | 'calibrate';

export type ShotKind = 'jab' | 'cross' | 'hook' | 'upper' | 'body';

export type HandSide = 'left' | 'right';

export type XrSessionMode = 'immersive-ar' | 'immersive-vr';

export interface CalibrationConfig {
  alignMode: AlignMode;
  showJointDots: boolean;
  spatialMode: SpatialMode;
  clampToWalls: boolean;
  gloveScale: number;
  gloveForwardOffset: number;
  gloveDorsalOffset: number;
  glovePitchDeg: number;
  gloveYawDeg: number;
  gloveRollDeg: number;
}

export interface SpeedPreset {
  name: string;
  short: string;
  mult: number;
}

export interface RoundMode {
  label: string;
  sec: number;
}

export interface EndlessLevel {
  lvl: number;
  name: string;
  mult: number;
  hits: number;
  diagChance: number;
  crossChance: number;
  multiDodge: number;
}

export interface ActiveDifficulty {
  lvl: number;
  name: string;
  mult: number;
  diagChance: number;
  crossChance: number;
  multiDodge: number;
}

export interface DrillStep {
  p?: string;
  dodge?: 'slip' | 'roll';
  d: number;
}

export interface Drill {
  name: string;
  steps: DrillStep[];
}

export interface PunchSpec {
  side: HandSide;
  style: string;
  shotKind: ShotKind;
  x: number;
  y: number;
  rotY: number;
  rotX: number;
  rotZ: number;
  isCrossover: boolean;
}

export interface DodgeBarSpec {
  label?: string;
  tilt: number;
  xOff: number;
  yOff: number;
  len: number;
  zGap?: number;
}

export interface DodgeWaveFormation {
  label: string;
  bars: DodgeBarSpec[];
}

export interface XrSupportState {
  checked: boolean;
  available: boolean;
  arSupported: boolean;
  vrSupported: boolean;
  message: string;
}

export interface SpatialStats {
  meshCount: number;
  planeCount: number;
  wallDistance: number | null;
  floorDetected: boolean;
  spawnClampedDist: number;
  activeMode: SpatialMode;
}

export interface PreviewStats {
  score: number;
  streak: number;
  bestStreak: number;
  dodges: number;
  level: number;
  levelName: string;
  hits: number;
  misses: number;
  roundRemaining: number;
  callout: string;
}

export interface RoundSummary {
  score: number;
  bestScore: number;
  isNewBest: boolean;
  hits: number;
  misses: number;
  accuracy: number;
  dodges: number;
  bestStreak: number;
  level: number;
  levelName: string;
  modeLabel: string;
  roundCompleted: boolean;
  elapsedSec: number;
}

export interface EngineSnapshot {
  inXR: boolean;
  xrLaunching: boolean;
  previewActive: boolean;
  gameState: GameState;
  stance: Stance;
  currentRoundIdx: number;
  currentPresetIdx: number;
  timedSpeedMult: number;
  personalBest: number;
  muted: boolean;
  calib: CalibrationConfig;
  xrSupport: XrSupportState;
  spatial: SpatialStats;
  previewStats: PreviewStats;
  roundSummary: RoundSummary | null;
  webglError: string | null;
  statusMessage: string;
}
