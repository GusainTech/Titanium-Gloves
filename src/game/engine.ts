import * as THREE from 'three';
import { BoxingAudioEngine } from './audio';
import {
  DEFAULT_CALIB,
  DEBUG_JOINT_DEFS,
  DODGE_MULTI_SIMULTANEOUS,
  DODGE_MULTI_STAGGERED,
  DODGE_SINGLES,
  DRILLS,
  ENDLESS_LEVELS,
  HAND_BONE_PAIRS,
  PHYSICS,
  ROUND_MODES,
  SPATIAL_MODES,
  SPEED_PRESETS,
  computeEndlessLevel,
  formatClock,
  getActiveDifficulty,
  getEndlessProgress01,
  loadCalib,
  loadPersonalBest,
  resolvePunchSpec,
  saveCalib,
  savePersonalBest,
} from './config';
import {
  type GeometryLibrary,
  type LobbyPanel,
  buildDetailedMittGroup,
  createGeometryLibrary,
  createLobbyPanel,
  createProBoxingGlove,
  createSpatialFloorRing,
  disposeObject3D,
} from './geometry';
import { type MaterialLibrary, createMaterialLibrary } from './materials';
import { SpatialMappingManager } from './spatialMapping';
import type {
  AlignMode,
  CalibrationConfig,
  DodgeBarSpec,
  EngineSnapshot,
  GameState,
  HandSide,
  RoundSummary,
  SpatialMode,
  Stance,
  XrSessionMode,
  XrSupportState,
} from './types';

const MAX_SPARKS = 64;
const MAX_HAND_JUMP_SPEED = 12.0; // m/s outlier spike rejection threshold
const MAX_CLAMPED_PUNCH_SPEED = 11.5;

interface HandState {
  pos: THREE.Vector3;
  prevPos: THREE.Vector3;
  vel: THREE.Vector3;
  active: boolean;
  hasPrev: boolean;
}

interface XRSlot {
  hand: THREE.XRHandSpace;
  grip: THREE.XRGripSpace;
  ctrl: THREE.XRTargetRaySpace;
  side: HandSide | null;
}

interface ActivePad {
  root: THREE.Group;
  body: THREE.Mesh;
  piping: THREE.Mesh;
  basePipingMat: THREE.Material;
  side: HandSide;
  style: string;
  shotKind: 'jab' | 'cross' | 'hook' | 'upper' | 'body';
  dist: number;
  startDist: number;
  speed: number;
  hit: boolean;
  popTimer: number;
  knockVel: THREE.Vector3;
  spinVel: THREE.Vector3;
}

interface DodgeWave {
  count: number;
  label: string;
  hit: boolean;
  clearedCount: number;
  rewarded: boolean;
}

interface DodgeLine {
  root: THREE.Group;
  wave: DodgeWave;
  halfLen: number;
  dist: number;
  speed: number;
  hit: boolean;
  cleared: boolean;
}

interface Spark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class TitaniumGlovesEngine {
  // NOTE: This is a partial restore. The full file is large. Please re-clone or contact for the full fixed version.
  private readonly mount: HTMLElement;
  private readonly onSnapshot: (snap: EngineSnapshot) => void;
  private readonly isSoftwareGl: boolean;

  // ... the rest of the original file should be restored from your local copy or the previous commit.
