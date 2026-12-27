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
  private readonly mount: HTMLElement;
  private readonly onSnapshot: (snap: EngineSnapshot) => void;
  private readonly isSoftwareGl: boolean;

  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly mats: MaterialLibrary;
  private readonly geos: GeometryLibrary;
  private readonly audio = new BoxingAudioEngine();
  private readonly spatial: SpatialMappingManager;

  // Groups
  private readonly showcaseGroup = new THREE.Group();
  private showcaseMitt: THREE.Group | null = null;
  private showcaseLeftGlove: THREE.Group | null = null;
  private showcaseRightGlove: THREE.Group | null = null;
  private readonly spatialFloorRing: THREE.Group;

  // Gloves & tracking
  private readonly gloves: Record<HandSide, THREE.Group>;
  private readonly handState: Record<HandSide, HandState>;
  private readonly slots: XRSlot[];
  private readonly debugDots: Record<HandSide, Record<string, THREE.Mesh>>;
  private readonly debugBoneLines: Record<HandSide, THREE.Line[]>;

  // 3D HUD & countdown dial
  private readonly hudCanvas: HTMLCanvasElement;
  private readonly hudCtx: CanvasRenderingContext2D;
  private readonly hudTex: THREE.CanvasTexture;
  private readonly hudMesh: THREE.Mesh;

  private readonly cdCanvas: HTMLCanvasElement;
  private readonly cdCtx: CanvasRenderingContext2D;
  private readonly cdTex: THREE.CanvasTexture;
  private readonly countdownMesh: THREE.Mesh;

  // 3D Menus
  private readonly lobbyGroup = new THREE.Group();
  private readonly startPadBtn: LobbyPanel;
  private readonly stancePadBtn: LobbyPanel;
  private readonly roundPadBtn: LobbyPanel;
  private readonly spatialPadBtn: LobbyPanel;
  private readonly lobbyFitBtn: LobbyPanel;
  private readonly lobbyQuitBtn: LobbyPanel;
  private readonly speedPadBtns: LobbyPanel[];

  private readonly pauseGroup = new THREE.Group();
  private readonly pauseResumeBtn: LobbyPanel;
  private readonly pauseRestartBtn: LobbyPanel;
  private readonly pauseLobbyBtn: LobbyPanel;
  private readonly pauseSpatialBtn: LobbyPanel;
  private readonly pauseFitBtn: LobbyPanel;
  private readonly pauseQuitBtn: LobbyPanel;

  private readonly calibGroup = new THREE.Group();
  private readonly calModeBtn: LobbyPanel;
  private readonly calDotsBtn: LobbyPanel;
  private readonly calDoneBtn: LobbyPanel;
  private readonly calResetBtn: LobbyPanel;
  private readonly calYawDec: LobbyPanel;
  private readonly calYawInc: LobbyPanel;
  private readonly calPitchDec: LobbyPanel;
  private readonly calPitchInc: LobbyPanel;
  private readonly calRollDec: LobbyPanel;
  private readonly calRollInc: LobbyPanel;
  private readonly calDepthDec: LobbyPanel;
  private readonly calDepthInc: LobbyPanel;
  private readonly calUpDec: LobbyPanel;
  private readonly calUpInc: LobbyPanel;
  private readonly calSizeDec: LobbyPanel;
  private readonly calSizeInc: LobbyPanel;

  private readonly stopPadBtn: LobbyPanel;
  private readonly allPanels: LobbyPanel[] = [];

  // State
  private calib: CalibrationConfig = loadCalib();
  private currentPresetIdx = 1;
  private currentRoundIdx = 0;
  private timedSpeedMult = 1.0;
  private endlessLevel = 1;
  private stance: Stance = 'orthodox';

  private activeSession: XRSession | null = null;
  private activeSessionEndHandler: (() => void) | null = null;
  private isLaunchingXR = false;
  private xrLaunchAttemptId = 0;
  private inXR = false;
  private previewActive = false;
  private gameState: GameState = 'idle';
  private calibReturnState: 'lobby' | 'paused' = 'lobby';
  private xrSupport: XrSupportState = {
    checked: false,
    available: false,
    arSupported: false,
    vrSupported: false,
    message: 'Checking HoloLens 2 WebXR support...',
  };
  private webglError: string | null = null;
  private statusMessage = 'Checking HoloLens 2 WebXR support...';
  private roundSummary: RoundSummary | null = null;

  private score = 0;
  private streak = 0;
  private bestStreak = 0;
  private dodges = 0;
  private hitsLanded = 0;
  private mittsMissed = 0;
  private hudAlertTimer = 0;
  private hudGoldTimer = 0;
  private lastHudCallout = '';
  private roundRemaining = 0;
  private roundElapsedSec = 0;
  private clapperPlayed = false;
  private lastRoundClockSec = -1;

  private resumeTimer = 0;
  private lastResumeInt = 4;
  private lockTimer = 0;
  private countdownRemaining = 10.0;
  private lastCountdownInt = 11;
  private countdownPop = 0;
  private fightBannerTimer = 0;
  private gloveTapCooldown = 0;

  private previewPunchAnim: Record<HandSide, number> = { left: 0, right: 0 };
  private previewHeadOffset = new THREE.Vector3(0, 0, 0);
  private previewDuckActive = false;
  private previewSlipDir = 0;
  private previewRecoil = 0;
  private snapshotThrottle = 0;
  private debugDotGeo: THREE.BufferGeometry | null = null;
  private boneLineMat: THREE.LineBasicMaterial | null = null;

  // Arena vectors (zero GC in loop)
  private readonly anchorPos = new THREE.Vector3(0, 0, 0);
  private readonly forwardDir = new THREE.Vector3(0, 0, -1);
  private readonly rightDir = new THREE.Vector3(1, 0, 0);
  private readonly upVec = new THREE.Vector3(0, 1, 0);

  private readonly activePads: ActivePad[] = [];
  private readonly dodgeLines: DodgeLine[] = [];
  private readonly sparks: Spark[] = [];

  private drillQueue: Array<{ p?: string; dodge?: 'slip' | 'roll'; d: number }> = [];
  private spawnTimer = 0.6;
  private drillsSinceDodge = 0;

  private readonly timer = new THREE.Timer();
  private disposed = false;
  private nonXrFrameId = 0;
  private elapsedShowcase = 0;

  // Pre-allocated math helpers
  private readonly _pWrist = new THREE.Vector3();
  private readonly _pMidProx = new THREE.Vector3();
  private readonly _pIndexM = new THREE.Vector3();
  private readonly _pPinkyM = new THREE.Vector3();
  private readonly _xAx = new THREE.Vector3();
  private readonly _yAx = new THREE.Vector3();
  private readonly _zAx = new THREE.Vector3();
  private readonly _basisM = new THREE.Matrix4();
  private readonly _dbgPos = new THREE.Vector3();
  private readonly _boneA = new THREE.Vector3();
  private readonly _boneB = new THREE.Vector3();
  private readonly _targetPos = new THREE.Vector3();
  private readonly _targetQuat = new THREE.Quaternion();
  private readonly _localOff = new THREE.Vector3();
  private readonly _calEuler = new THREE.Euler();
  private readonly _calQuat = new THREE.Quaternion();
  private readonly _knuckleHit = new THREE.Vector3();
  private readonly _rawVel = new THREE.Vector3();
  private readonly _headPos = new THREE.Vector3();
  private readonly _localHead = new THREE.Vector3();
  private readonly _midPt = new THREE.Vector3();
  private readonly _relVel = new THREE.Vector3();
  private readonly _ab = new THREE.Vector3();
  private readonly _ap = new THREE.Vector3();
  private readonly _cl = new THREE.Vector3();
  private readonly _tmpLook = new THREE.Vector3();
  private readonly _tmpTarget = new THREE.Vector3();

  private readonly handleResizeBound: () => void;
  private readonly handleContextLostBound: (e: Event) => void;
  private readonly handleContextRestoredBound: () => void;
  private readonly handleKeyDownBound: (e: KeyboardEvent) => void;
  private readonly handleKeyUpBound: (e: KeyboardEvent) => void;
  private readonly handlePointerDownBound: (e: PointerEvent) => void;

  constructor(mount: HTMLElement, onSnapshot: (snap: EngineSnapshot) => void) {
    this.mount = mount;
    this.onSnapshot = onSnapshot;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.timer.connect(document);

    const width = Math.max(1, mount.clientWidth || window.innerWidth);
    const height = Math.max(1, mount.clientHeight || window.innerHeight);

    this.camera = new THREE.PerspectiveCamera(54, width / height, 0.04, 30);
    this.camera.position.set(0, 0.06, 1.05);
    this.camera.lookAt(0, -0.06, 0);

    // Create an XR-compatible WebGL2 context up front so HoloLens 2 Edge does not
    // hit InvalidStateError inside Three.js WebXRManager.setSession(). Disable MSAA
    // on XR headsets (matching the working prototype) to avoid Adreno XRWebGLLayer issues.
    const isXrDevice = /HoloLens|Windows NT.*ARM|Quest|Oculus|Pico/i.test(navigator.userAgent);
    const useAntialias = !this.isSoftwareGl && !isXrDevice;
    const canvas = document.createElement('canvas');
    const glOpts: WebGLContextAttributes & { xrCompatible?: boolean } = {
      antialias: useAntialias,
      alpha: true,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      xrCompatible: true,
    };
    const glCtx =
      canvas.getContext('webgl2', glOpts) ||
      canvas.getContext('webgl', glOpts) ||
      undefined;

    this.renderer = glCtx
      ? new THREE.WebGLRenderer({ canvas, context: glCtx, alpha: true, antialias: useAntialias })
      : new THREE.WebGLRenderer({
          antialias: useAntialias,
          alpha: true,
          powerPreference: 'high-performance',
        });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height);
    this.renderer.setClearColor(0x090b0e, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local');
    mount.appendChild(this.renderer.domElement);

    this.mats = createMaterialLibrary(this.renderer);
    this.geos = createGeometryLibrary();
    this.scene.environment = this.mats.envTexture;
    this.scene.fog = new THREE.FogExp2(0x090b0e, 0.09);

    // 3-point gym lighting rig
    this.scene.add(new THREE.HemisphereLight(0xeef3fa, 0x262a33, 1.15));
    const keyLight = new THREE.DirectionalLight(0xfff5e6, 2.15);
    keyLight.position.set(1.4, 3.0, 2.2);
    this.scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0xb5d0ff, 1.25);
    rimLight.position.set(-1.9, 1.4, -1.5);
    this.scene.add(rimLight);
    const fillLight = new THREE.DirectionalLight(0xffffff, 0.65);
    fillLight.position.set(0.0, -0.6, 2.0);
    this.scene.add(fillLight);

    // Spatial mapping subsystem
    this.spatial = new SpatialMappingManager(this.scene, this.mats, this.calib.spatialMode);
    this.spatial.setClampToWalls(this.calib.clampToWalls);

    // Spatial safety floor ring
    this.spatialFloorRing = createSpatialFloorRing();
    this.spatialFloorRing.visible = false;
    this.scene.add(this.spatialFloorRing);

    // Hand tracking gloves
    this.gloves = {
      left: createProBoxingGlove('left', this.mats, this.geos, this.calib.gloveScale),
      right: createProBoxingGlove('right', this.mats, this.geos, this.calib.gloveScale),
    };
    this.gloves.left.visible = false;
    this.gloves.right.visible = false;
    this.scene.add(this.gloves.left, this.gloves.right);

    this.handState = {
      left: {
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        active: false,
        hasPrev: false,
      },
      right: {
        pos: new THREE.Vector3(),
        prevPos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        active: false,
        hasPrev: false,
      },
    };

    // XR hand/controller slots
    this.slots = [0, 1].map((i) => {
      const hand = this.renderer.xr.getHand(i);
      const grip = this.renderer.xr.getControllerGrip(i);
      const ctrl = this.renderer.xr.getController(i);
      this.scene.add(hand, grip, ctrl);
      const slot: XRSlot = { hand, grip, ctrl, side: null };
      const onConnect = (e: { data?: { handedness?: string } }) => {
        if (e.data && (e.data.handedness === 'left' || e.data.handedness === 'right')) {
          slot.side = e.data.handedness;
        }
      };
      hand.addEventListener('connected', onConnect);
      ctrl.addEventListener('connected', onConnect);
      return slot;
    });

    // Debug joint dots + subtle bone lines for Glove Fit calibration
    this.debugDotGeo = new THREE.SphereGeometry(0.0085, 8, 8);
    this.boneLineMat = new THREE.LineBasicMaterial({
      color: 0xc8a45d,
      depthTest: false,
      transparent: true,
      opacity: 0.72,
    });
    this.debugDots = { left: {}, right: {} };
    this.debugBoneLines = { left: [], right: [] };
    for (const side of ['left', 'right'] as HandSide[]) {
      for (const def of DEBUG_JOINT_DEFS) {
        const m = new THREE.Mesh(
          this.debugDotGeo,
          new THREE.MeshBasicMaterial({ color: def.color, depthTest: false })
        );
        m.renderOrder = 950;
        m.visible = false;
        this.scene.add(m);
        this.debugDots[side][def.key] = m;
      }
      for (let b = 0; b < HAND_BONE_PAIRS.length; b++) {
        const g = new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(),
          new THREE.Vector3(),
        ]);
        const line = new THREE.Line(g, this.boneLineMat);
        line.renderOrder = 948;
        line.visible = false;
        this.scene.add(line);
        this.debugBoneLines[side].push(line);
      }
    }

    // 3D HUD panel
    this.hudCanvas = document.createElement('canvas');
    this.hudCanvas.width = 768;
    this.hudCanvas.height = 176;
    this.hudCtx = this.hudCanvas.getContext('2d')!;
    this.hudTex = new THREE.CanvasTexture(this.hudCanvas);
    this.hudTex.colorSpace = THREE.SRGBColorSpace;
    const hudMat = new THREE.MeshBasicMaterial({
      map: this.hudTex,
      transparent: false,
      side: THREE.DoubleSide,
    });
    this.hudMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.156), hudMat);
    this.hudMesh.visible = false;
    this.hudMesh.frustumCulled = false;
    this.scene.add(this.hudMesh);

    // Always-on-top countdown dial
    this.cdCanvas = document.createElement('canvas');
    this.cdCanvas.width = 512;
    this.cdCanvas.height = 512;
    this.cdCtx = this.cdCanvas.getContext('2d')!;
    this.cdTex = new THREE.CanvasTexture(this.cdCanvas);
    this.cdTex.colorSpace = THREE.SRGBColorSpace;
    const cdMat = new THREE.MeshBasicMaterial({
      map: this.cdTex,
      transparent: false,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.countdownMesh = new THREE.Mesh(new THREE.CircleGeometry(0.22, 48), cdMat);
    this.countdownMesh.visible = false;
    this.countdownMesh.frustumCulled = false;
    this.countdownMesh.renderOrder = 999;
    this.scene.add(this.countdownMesh);

    // Build 3D menus
    this.startPadBtn = this.registerPanel('START ROUND', 'STRIKE TO BEGIN', 0.27, 0.118);
    this.stancePadBtn = this.registerPanel('ORTHODOX', 'LEFT LEAD', 0.175, 0.082);
    this.roundPadBtn = this.registerPanel('ENDLESS', 'L1 -> PRO', 0.175, 0.082);
    this.spatialPadBtn = this.registerPanel('SPATIAL', 'OCC + GRID', 0.175, 0.078);
    this.lobbyFitBtn = this.registerPanel('GLOVE FIT', 'CALIBRATE', 0.165, 0.078);
    this.lobbyQuitBtn = this.registerPanel('QUIT', 'EXIT XR', 0.155, 0.078);
    this.speedPadBtns = SPEED_PRESETS.map((p) => this.registerPanel(p.name, p.short, 0.155, 0.086));
    this.lobbyGroup.add(
      this.startPadBtn.group,
      this.stancePadBtn.group,
      this.roundPadBtn.group,
      this.spatialPadBtn.group,
      this.lobbyFitBtn.group,
      this.lobbyQuitBtn.group
    );
    this.speedPadBtns.forEach((b) => this.lobbyGroup.add(b.group));
    this.lobbyGroup.visible = false;
    this.scene.add(this.lobbyGroup);

    this.pauseResumeBtn = this.registerPanel('RESUME', 'CONTINUE', 0.25, 0.105);
    this.pauseRestartBtn = this.registerPanel('RESTART', 'NEW ROUND', 0.175, 0.086);
    this.pauseLobbyBtn = this.registerPanel('LOBBY', 'CHANGE MODE', 0.175, 0.086);
    this.pauseSpatialBtn = this.registerPanel('SPATIAL', 'OCC + GRID', 0.175, 0.086);
    this.pauseFitBtn = this.registerPanel('GLOVE FIT', 'ALIGN HANDS', 0.175, 0.086);
    this.pauseQuitBtn = this.registerPanel('QUIT', 'EXIT SESSION', 0.175, 0.086);
    this.pauseResumeBtn.draw(true, '#c8a45d');
    this.pauseQuitBtn.draw(false, '#d62828');
    this.pauseGroup.add(
      this.pauseResumeBtn.group,
      this.pauseRestartBtn.group,
      this.pauseLobbyBtn.group,
      this.pauseSpatialBtn.group,
      this.pauseFitBtn.group,
      this.pauseQuitBtn.group
    );
    this.pauseGroup.visible = false;
    this.scene.add(this.pauseGroup);

    this.calModeBtn = this.registerPanel('MODE: NATIVE', 'SWITCH', 0.185, 0.074);
    this.calDotsBtn = this.registerPanel('DOTS: OFF', 'JOINTS', 0.15, 0.074);
    this.calDoneBtn = this.registerPanel('DONE', 'SAVE & BACK', 0.16, 0.074);
    this.calResetBtn = this.registerPanel('RESET', 'DEFAULTS', 0.135, 0.068);
    this.calYawDec = this.registerPanel('YAW -', '-6°', 0.122, 0.065);
    this.calYawInc = this.registerPanel('YAW +', '+6°', 0.122, 0.065);
    this.calPitchDec = this.registerPanel('PITCH -', '-6°', 0.122, 0.065);
    this.calPitchInc = this.registerPanel('PITCH +', '+6°', 0.122, 0.065);
    this.calRollDec = this.registerPanel('ROLL -', '-6°', 0.122, 0.065);
    this.calRollInc = this.registerPanel('ROLL +', '+6°', 0.122, 0.065);
    this.calDepthDec = this.registerPanel('BACK', '-1cm', 0.122, 0.065);
    this.calDepthInc = this.registerPanel('FWD', '+1cm', 0.122, 0.065);
    this.calUpDec = this.registerPanel('DOWN', '-1cm', 0.122, 0.065);
    this.calUpInc = this.registerPanel('UP', '+1cm', 0.122, 0.065);
    this.calSizeDec = this.registerPanel('SIZE -', 'SMALLER', 0.122, 0.065);
    this.calSizeInc = this.registerPanel('SIZE +', 'BIGGER', 0.122, 0.065);
    this.calibGroup.add(
      this.calModeBtn.group,
      this.calDotsBtn.group,
      this.calDoneBtn.group,
      this.calResetBtn.group,
      this.calYawDec.group,
      this.calYawInc.group,
      this.calPitchDec.group,
      this.calPitchInc.group,
      this.calRollDec.group,
      this.calRollInc.group,
      this.calDepthDec.group,
      this.calDepthInc.group,
      this.calUpDec.group,
      this.calUpInc.group,
      this.calSizeDec.group,
      this.calSizeInc.group
    );
    this.calibGroup.visible = false;
    this.scene.add(this.calibGroup);

    this.stopPadBtn = this.registerPanel('PAUSE', 'MENU', 0.14, 0.08);
    this.stopPadBtn.draw(false, '#d62828');
    this.stopPadBtn.group.visible = false;
    this.scene.add(this.stopPadBtn.group);

    this.buildShowcaseScene();
    this.refreshLobbyVisuals();

    // Bind events
    this.handleResizeBound = () => this.onResize();
    this.handleContextLostBound = (e: Event) => {
      e.preventDefault();
      this.webglError = 'WebGL context lost. Waiting to restore...';
      this.emitSnapshot();
    };
    this.handleContextRestoredBound = () => {
      this.webglError = null;
      this.emitSnapshot();
    };
    this.handleKeyDownBound = (e: KeyboardEvent) => this.onKeyDown(e);
    this.handleKeyUpBound = (e: KeyboardEvent) => this.onKeyUp(e);
    this.handlePointerDownBound = (e: PointerEvent) => this.onCanvasPointerDown(e);

    window.addEventListener('resize', this.handleResizeBound);
    window.addEventListener('keydown', this.handleKeyDownBound);
    window.addEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDownBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleContextRestoredBound
    );

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.checkXRSupport();
    this.startLoops();
    this.emitSnapshot();
  }

  private registerPanel(title: string, sub: string, w: number, h: number): LobbyPanel {
    const p = createLobbyPanel(title, sub, this.mats, w, h);
    this.allPanels.push(p);
    return p;
  }

  private buildShowcaseScene(): void {
    // Showcase sculpted gloves + detailed concave pear focus mitt in the studio hero frame
    const leftG = createProBoxingGlove('left', this.mats, this.geos, 2.0);
    leftG.position.set(-0.34, -0.05, 0.08);
    leftG.rotation.set(0.18, 0.56, -0.22);

    const rightG = createProBoxingGlove('right', this.mats, this.geos, 2.0);
    rightG.position.set(0.34, -0.05, 0.08);
    rightG.rotation.set(0.18, -0.56, 0.22);

    const { root: mitt } = buildDetailedMittGroup(
      'right',
      this.mats.crossoverPipingMat,
      this.mats,
      this.geos
    );
    mitt.position.set(0, 0.08, -0.22);
    mitt.scale.setScalar(1.18);

    // Subtle spatial mapping studio pedestal grid beneath the showcase
    const ring = createSpatialFloorRing();
    ring.position.set(0, -0.34, -0.05);
    ring.scale.setScalar(0.85);

    this.showcaseLeftGlove = leftG;
    this.showcaseRightGlove = rightG;
    this.showcaseMitt = mitt;
    this.showcaseGroup.position.set(0, 0.16, 0);
    this.showcaseGroup.add(leftG, rightG, mitt, ring);
    this.scene.add(this.showcaseGroup);
  }

  private isEndlessMode(): boolean {
    return ROUND_MODES[this.currentRoundIdx].sec === 0;
  }

  private getSpatialModeMeta(mode: SpatialMode) {
    return SPATIAL_MODES.find((m) => m.id === mode) || SPATIAL_MODES[0];
  }

  public getSnapshot(): EngineSnapshot {
    const diff = getActiveDifficulty(
      this.isEndlessMode(),
      this.endlessLevel,
      this.timedSpeedMult,
      this.currentPresetIdx
    );
    return {
      inXR: this.inXR,
      xrLaunching: this.isLaunchingXR,
      previewActive: this.previewActive,
      gameState: this.gameState,
      stance: this.stance,
      currentRoundIdx: this.currentRoundIdx,
      currentPresetIdx: this.currentPresetIdx,
      timedSpeedMult: this.timedSpeedMult,
      personalBest: loadPersonalBest(this.currentRoundIdx, this.timedSpeedMult),
      muted: this.audio.isMuted(),
      calib: { ...this.calib },
      xrSupport: { ...this.xrSupport },
      spatial: this.spatial.getStats(),
      previewStats: {
        score: this.score,
        streak: this.streak,
        bestStreak: this.bestStreak,
        dodges: this.dodges,
        level: this.endlessLevel,
        levelName: diff.name,
        hits: this.hitsLanded,
        misses: this.mittsMissed,
        roundRemaining: this.roundRemaining,
        callout: this.lastHudCallout,
      },
      roundSummary: this.roundSummary,
      webglError: this.webglError,
      statusMessage: this.statusMessage,
    };
  }

  private emitSnapshot(): void {
    this.onSnapshot(this.getSnapshot());
  }

  // =========================================================================
  // PUBLIC CONTROLS (CALLED BY REACT UI)
  // =========================================================================
  public setStance(stance: Stance): void {
    this.stance = stance;
    this.refreshLobbyVisuals();
    this.emitSnapshot();
  }

  public setRoundMode(roundIdx: number): void {
    this.currentRoundIdx = Math.max(0, Math.min(ROUND_MODES.length - 1, roundIdx));
    this.updateHUD();
    this.refreshLobbyVisuals();
    this.emitSnapshot();
  }

  public setSpeedPreset(presetIdx: number): void {
    if (this.isEndlessMode()) {
      this.currentRoundIdx = 1;
    }
    this.currentPresetIdx = Math.max(0, Math.min(SPEED_PRESETS.length - 1, presetIdx));
    this.timedSpeedMult = SPEED_PRESETS[this.currentPresetIdx].mult;
    this.refreshLobbyVisuals();
    this.emitSnapshot();
  }

  public setTimedSpeedMult(mult: number): void {
    this.timedSpeedMult = Math.max(0.65, Math.min(1.75, +mult.toFixed(2)));
    const matchIdx = SPEED_PRESETS.findIndex((p) => Math.abs(p.mult - this.timedSpeedMult) < 0.01);
    this.currentPresetIdx = matchIdx;
    this.refreshLobbyVisuals();
    this.emitSnapshot();
  }

  public setSpatialMode(mode: SpatialMode): void {
    this.calib.spatialMode = mode;
    saveCalib(this.calib);
    this.spatial.setMode(mode);
    if (this.previewActive) {
      this.spatial.setDemoRoomVisible(mode === 'wireframe' || mode === 'occlusion-wireframe');
    }
    this.refreshLobbyVisuals();
    this.audio.playSpatialPing();
    this.emitSnapshot();
  }

  public cycleSpatialMode(): void {
    const idx = SPATIAL_MODES.findIndex((m) => m.id === this.calib.spatialMode);
    const next = SPATIAL_MODES[(idx + 1) % SPATIAL_MODES.length].id;
    this.setSpatialMode(next);
  }

  public setClampToWalls(clamp: boolean): void {
    this.calib.clampToWalls = clamp;
    saveCalib(this.calib);
    this.spatial.setClampToWalls(clamp);
    this.emitSnapshot();
  }

  public setAlignMode(mode: AlignMode): void {
    this.calib.alignMode = mode;
    saveCalib(this.calib);
    this.refreshCalibVisuals();
    this.emitSnapshot();
  }

  public setShowJointDots(show: boolean): void {
    this.calib.showJointDots = show;
    saveCalib(this.calib);
    this.refreshCalibVisuals();
    this.emitSnapshot();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.toggleMute();
    this.emitSnapshot();
  }

  public resetCalibration(): void {
    this.calib = { ...DEFAULT_CALIB };
    saveCalib(this.calib);
    this.spatial.setMode(this.calib.spatialMode);
    this.spatial.setClampToWalls(this.calib.clampToWalls);
    this.refreshCalibVisuals();
    this.refreshLobbyVisuals();
    this.emitSnapshot();
  }

  public startPreviewArena(): void {
    this.audio.unlock();
    if (this.inXR) return;
    this.roundSummary = null;
    this.previewActive = true;
    this.previewDuckActive = false;
    this.previewSlipDir = 0;
    this.previewRecoil = 0;
    this.previewPunchAnim.left = 0;
    this.previewPunchAnim.right = 0;
    this.showcaseGroup.visible = false;
    this.spatial.setDemoRoomVisible(true);
    this.spatialFloorRing.visible = true;
    this.spatialFloorRing.position.set(0, -1.08, 0);

    // First-person desktop preview camera
    this.camera.fov = 68;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0, 0);
    this.camera.lookAt(0, -0.05, -2.5);

    this.anchorPos.set(0, 0, 0);
    this.forwardDir.set(0, 0, -1);
    this.rightDir.set(1, 0, 0);

    // Show preview gloves in first-person guard stance
    this.gloves.left.visible = true;
    this.gloves.right.visible = true;
    this.gloves.left.scale.setScalar(1.0);
    this.gloves.right.scale.setScalar(1.0);

    this.clearArena();
    this.hideAllMenus();
    this.hudMesh.visible = false;
    this.countdownMesh.visible = false;

    this.endlessLevel = 1;
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.dodges = 0;
    this.hitsLanded = 0;
    this.mittsMissed = 0;
    this.roundElapsedSec = 0;
    this.drillQueue = [];
    this.spawnTimer = 0.45;
    this.drillsSinceDodge = 0;
    this.roundRemaining = ROUND_MODES[this.currentRoundIdx].sec;
    this.lastRoundClockSec = Math.ceil(this.roundRemaining);
    this.clapperPlayed = false;
    this.lastHudCallout = 'PRESS A / D TO PUNCH  ·  S TO DUCK  ·  P TO PAUSE';
    this.gameState = 'playing';

    this.audio.playSingleRingBell();
    this.emitSnapshot();
  }

  public pausePreviewArena(): void {
    if (!this.previewActive || this.gameState !== 'playing') return;
    this.gameState = 'paused';
    this.previewDuckActive = false;
    this.previewSlipDir = 0;
    this.emitSnapshot();
  }

  public resumePreviewArena(): void {
    if (!this.previewActive || this.gameState !== 'paused') return;
    this.audio.unlock();
    this.gameState = 'playing';
    this.timer.reset();
    this.emitSnapshot();
  }

  public restartPreviewArena(): void {
    this.roundSummary = null;
    this.startPreviewArena();
  }

  public dismissSummary(): void {
    this.roundSummary = null;
    this.emitSnapshot();
  }

  private buildRoundSummary(roundCompleted: boolean): RoundSummary {
    const isNewBest = savePersonalBest(this.currentRoundIdx, this.timedSpeedMult, this.score);
    const bestScore = loadPersonalBest(this.currentRoundIdx, this.timedSpeedMult);
    const total = this.hitsLanded + this.mittsMissed;
    const accuracy = total > 0 ? Math.round((this.hitsLanded / total) * 100) : 100;
    const diff = getActiveDifficulty(
      this.isEndlessMode(),
      this.endlessLevel,
      this.timedSpeedMult,
      this.currentPresetIdx
    );
    return {
      score: this.score,
      bestScore,
      isNewBest,
      hits: this.hitsLanded,
      misses: this.mittsMissed,
      accuracy,
      dodges: this.dodges,
      bestStreak: this.bestStreak,
      level: this.endlessLevel,
      levelName: diff.name,
      modeLabel: ROUND_MODES[this.currentRoundIdx]?.label || 'ENDLESS',
      roundCompleted,
      elapsedSec: Math.round(this.roundElapsedSec),
    };
  }

  public stopPreviewArena(roundCompleted = false): void {
    if (!this.previewActive) return;
    const hadActivity =
      roundCompleted || this.hitsLanded > 0 || this.dodges > 0 || this.mittsMissed > 0;
    const summary = hadActivity ? this.buildRoundSummary(roundCompleted) : null;

    this.previewActive = false;
    this.previewDuckActive = false;
    this.previewSlipDir = 0;
    this.previewRecoil = 0;
    this.clearArena();
    this.hideAllMenus();
    this.spatial.setDemoRoomVisible(false);
    this.spatialFloorRing.visible = false;
    this.gloves.left.visible = false;
    this.gloves.right.visible = false;
    this.gloves.left.scale.setScalar(this.calib.gloveScale);
    this.gloves.right.scale.setScalar(this.calib.gloveScale);

    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0.06, 1.05);
    this.camera.lookAt(0, -0.06, 0);

    this.showcaseGroup.visible = true;
    this.gameState = 'idle';
    this.roundSummary = summary;
    if (summary) {
      this.statusMessage = `Round finished · Score ${summary.score.toLocaleString()} · Accuracy ${summary.accuracy}%${summary.isNewBest ? ' · New Best' : ''}`;
    }
    this.emitSnapshot();
  }

  private computeStereoPan(worldPos: THREE.Vector3, refPos: THREE.Vector3): number {
    const dx = worldPos.x - refPos.x;
    const dz = worldPos.z - refPos.z;
    const lateral = dx * this.rightDir.x + dz * this.rightDir.z;
    return Math.max(-0.88, Math.min(0.88, lateral * 1.45));
  }

  public triggerPreviewPunch(side: HandSide): void {
    if (!this.previewActive || this.gameState !== 'playing') return;
    this.audio.unlock();
    this.previewPunchAnim[side] = 1.0;

    // Hit closest active mitt for this hand within generous preview strike window
    let bestIdx = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.activePads.length; i++) {
      const p = this.activePads[i];
      if (p.hit || p.side !== side) continue;
      if (p.dist < 1.85 && p.dist > -0.25 && p.dist < bestDist) {
        bestDist = p.dist;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      const p = this.activePads[bestIdx];
      p.hit = true;
      p.body.material = this.mats.hitFlashMat;
      const sideSign = side === 'left' ? -1 : 1;
      p.knockVel.set(sideSign * 1.4, 1.2, -3.6);
      p.spinVel.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, 0);

      const punchSpeed = 2.9 + Math.random() * 1.1;
      const isBullseye = p.dist > 0.35 && p.dist < 1.05;
      this.previewRecoil = Math.min(1, this.previewRecoil + (isBullseye ? 0.85 : 0.55));
      this.registerMittHit(
        p,
        punchSpeed,
        isBullseye,
        this.computeStereoPan(p.root.position, this.camera.position)
      );
      this.emitSnapshot();
    } else {
      this.audio.playMissWhiff(side === 'left' ? -0.52 : 0.52);
    }
  }

  public setPreviewDuck(active: boolean): void {
    this.previewDuckActive = active;
  }

  public setPreviewSlip(dir: -1 | 0 | 1): void {
    this.previewSlipDir = dir;
  }

  private onKeyDown(e: KeyboardEvent): void {
    if (!this.previewActive || e.repeat) return;
    const key = e.key.toLowerCase();
    if (key === 'escape' || key === 'p') {
      if (this.gameState === 'playing') this.pausePreviewArena();
      else if (this.gameState === 'paused') this.resumePreviewArena();
      return;
    }
    if (this.gameState !== 'playing') return;
    if (key === 'a' || key === 'arrowleft' || key === 'j') {
      this.triggerPreviewPunch('left');
    } else if (key === 'd' || key === 'arrowright' || key === 'l') {
      this.triggerPreviewPunch('right');
    } else if (key === 's' || key === 'arrowdown' || key === ' ') {
      this.previewDuckActive = true;
    } else if (key === 'q') {
      this.previewSlipDir = -1;
    } else if (key === 'e') {
      this.previewSlipDir = 1;
    }
  }

  private onKeyUp(e: KeyboardEvent): void {
    if (!this.previewActive) return;
    const key = e.key.toLowerCase();
    if (key === 's' || key === 'arrowdown' || key === ' ') {
      this.previewDuckActive = false;
    } else if (key === 'q' || key === 'e') {
      this.previewSlipDir = 0;
    }
  }

  private onCanvasPointerDown(e: PointerEvent): void {
    if (!this.previewActive || this.gameState !== 'playing') return;
    const rect = this.renderer.domElement.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    this.triggerPreviewPunch(relX < 0.5 ? 'left' : 'right');
  }

  // =========================================================================
  // WEBXR SUPPORT & LAUNCHER
  // =========================================================================
  private async checkXRSupport(): Promise<void> {
    if (!navigator.xr) {
      this.xrSupport = {
        checked: true,
        available: false,
        arSupported: false,
        vrSupported: false,
        message: 'WebXR unavailable in this browser. Use HoloLens 2 Edge over HTTPS, or launch Preview Arena.',
      };
      this.statusMessage = this.xrSupport.message;
      this.emitSnapshot();
      return;
    }

    const [arOk, vrOk] = await Promise.all([
      navigator.xr.isSessionSupported('immersive-ar').catch(() => false),
      navigator.xr.isSessionSupported('immersive-vr').catch(() => false),
    ]);

    const message =
      arOk || vrOk
        ? `Ready (AR=${arOk ? 'Yes' : 'No'}, VR=${vrOk ? 'Yes' : 'No'}). Tap Start AR to launch.`
        : 'No XR headset detected. Open on HoloLens 2 Edge for MR, or try Preview Arena.';

    this.xrSupport = {
      checked: true,
      available: true,
      arSupported: arOk,
      vrSupported: vrOk,
      message,
    };
    this.statusMessage = message;
    this.emitSnapshot();
  }

  private withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const timerId = window.setTimeout(() => {
        reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
      }, ms);
      promise.then(
        (value) => {
          window.clearTimeout(timerId);
          resolve(value);
        },
        (err) => {
          window.clearTimeout(timerId);
          reject(err);
        }
      );
    });
  }

  private async attachXRSessionCompat(session: XRSession): Promise<void> {
    // Ensure the WebGL context is XR-compatible before handing it to Three.js
    const gl = this.renderer.getContext() as WebGL2RenderingContext & {
      makeXRCompatible?: () => Promise<void>;
    };
    const attrs = gl.getContextAttributes?.() as (WebGLContextAttributes & { xrCompatible?: boolean }) | null;
    if (typeof gl.makeXRCompatible === 'function' && attrs?.xrCompatible !== true) {
      await this.withTimeout(gl.makeXRCompatible(), 8000, 'WebGL XR compatibility');
    }

    // Three.js 0.188 checks `'createProjectionLayer' in XRWebGLBinding.prototype` and attempts
    // XRProjectionLayer + updateRenderState({ layers }) even when the WebXR 'layers' feature is
    // not enabled on the session (which throws InvalidStateError on HoloLens 2 Edge).
    // Temporarily delete the property (setting it to undefined leaves the `in` check true!) so
    // Three.js uses the spec-compliant XRWebGLLayer baseLayer path matching the working prototype.
    const enabled = (session as XRSession & { enabledFeatures?: Iterable<string> }).enabledFeatures;
    const hasLayers = enabled ? Array.from(enabled).includes('layers') : false;
    const bindingProto =
      typeof window !== 'undefined'
        ? (window as unknown as { XRWebGLBinding?: { prototype?: Record<string, unknown> } })
            .XRWebGLBinding?.prototype
        : undefined;
    const originalDesc =
      !hasLayers && bindingProto
        ? Object.getOwnPropertyDescriptor(bindingProto, 'createProjectionLayer')
        : undefined;
    const shouldHideCreateProj = Boolean(bindingProto && originalDesc && originalDesc.configurable);

    if (shouldHideCreateProj && bindingProto) {
      delete bindingProto.createProjectionLayer;
    }

    try {
      // Match the working HoloLens 2 prototype: configure baseLayer FIRST via setSession('local')
      // rather than calling session.requestReferenceSpace() before updateRenderState().
      this.renderer.xr.setReferenceSpaceType('local');
      await this.withTimeout(this.renderer.xr.setSession(session), 10000, 'XR display layer setup');
    } finally {
      if (shouldHideCreateProj && bindingProto && originalDesc) {
        Object.defineProperty(bindingProto, 'createProjectionLayer', originalDesc);
      }
    }
  }

  private restoreNonXrScene(statusMsg: string): void {
    this.inXR = false;
    this.gameState = 'idle';
    this.handState.left.hasPrev = false;
    this.handState.right.hasPrev = false;
    this.clearArena();
    this.hideAllMenus();
    this.spatial.clearTracked();
    this.spatialFloorRing.visible = false;
    this.hudMesh.visible = false;
    this.countdownMesh.visible = false;
    this.fightBannerTimer = 0;
    this.resumeTimer = 0;
    this.scene.fog = new THREE.FogExp2(0x090b0e, 0.09);
    this.renderer.setClearColor(0x090b0e, 1);
    this.showcaseGroup.visible = true;
    this.gloves.left.visible = false;
    this.gloves.right.visible = false;
    this.camera.fov = 54;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(0, 0.06, 1.05);
    this.camera.lookAt(0, -0.06, 0);
    this.statusMessage = statusMsg;
    this.renderer.setAnimationLoop(null);
    this.startNonXrLoop();
    this.emitSnapshot();
  }

  public cancelXRLaunch(): void {
    if (!this.isLaunchingXR) return;
    this.xrLaunchAttemptId += 1;
    this.isLaunchingXR = false;
    if (this.activeSession) {
      if (this.activeSessionEndHandler) {
        this.activeSession.removeEventListener('end', this.activeSessionEndHandler);
        this.activeSessionEndHandler = null;
      }
      this.activeSession.end().catch(() => {});
      this.activeSession = null;
    }
    this.restoreNonXrScene('XR launch cancelled. Tap Start AR to retry.');
  }

  public async launchXR(mode: XrSessionMode): Promise<void> {
    try {
      this.audio.unlock();
    } catch {
      // Never let audio setup block WebXR launch
    }
    if (this.isLaunchingXR) return;
    if (this.previewActive) this.stopPreviewArena();
    if (!navigator.xr) {
      this.statusMessage = 'WebXR API unavailable in this browser.';
      this.emitSnapshot();
      return;
    }

    const attemptId = ++this.xrLaunchAttemptId;
    this.isLaunchingXR = true;
    let createdSession: XRSession | null = null;

    try {
      // End any lingering previous session cleanly before requesting a new one
      if (this.activeSession) {
        try {
          if (this.activeSessionEndHandler) {
            this.activeSession.removeEventListener('end', this.activeSessionEndHandler);
            this.activeSessionEndHandler = null;
          }
          await this.withTimeout(this.activeSession.end(), 4000, 'Ending previous XR session');
        } catch {
          // Ignore if already ended
        }
        this.activeSession = null;
      }

      if (this.xrLaunchAttemptId !== attemptId || this.disposed) return;

      this.statusMessage = `Step 1/3: Requesting ${mode} session...`;
      this.emitSnapshot();

      // Match the exact proven-working HoloLens 2 feature list (avoid unsupported/hanging
      // optional features like hit-test, anchors, mesh-detection, plane-detection, or
      // strict requiredFeatures that can stall or reject on HoloLens 2 Edge).
      const sessionPromise = navigator.xr.requestSession(mode, {
        optionalFeatures: ['hand-tracking', 'local-floor', 'unbounded'],
      });
      // Prevent orphaned sessions if requestSession resolves after cancel/timeout
      sessionPromise.then(
        (lateSession) => {
          if (this.xrLaunchAttemptId !== attemptId || this.disposed) {
            lateSession.end().catch(() => {});
          }
        },
        () => {}
      );

      const session = await this.withTimeout(sessionPromise, 25000, 'XR session request');
      if (this.xrLaunchAttemptId !== attemptId || this.disposed) {
        session.end().catch(() => {});
        return;
      }
      createdSession = session;

      this.activeSession = session;
      this.activeSessionEndHandler = () => {
        if (this.activeSession && this.activeSessionEndHandler) {
          this.activeSession.removeEventListener('end', this.activeSessionEndHandler);
        }
        this.activeSessionEndHandler = null;
        this.activeSession = null;
        this.isLaunchingXR = false;
        this.restoreNonXrScene('XR session ended.');
      };
      session.addEventListener('end', this.activeSessionEndHandler);

      this.statusMessage = 'Step 2/3: Attaching WebXR display layer...';
      this.emitSnapshot();

      // Switch renderer to transparent optical see-through mode for HoloLens 2
      this.stopNonXrLoop();
      this.scene.fog = null;
      this.showcaseGroup.visible = false;
      this.spatial.setDemoRoomVisible(false);
      this.renderer.setClearColor(0x000000, 0);

      await this.attachXRSessionCompat(session);
      if (this.xrLaunchAttemptId !== attemptId || this.disposed) {
        session.end().catch(() => {});
        return;
      }

      this.statusMessage = 'Step 3/3: Starting XR render loop...';
      this.emitSnapshot();

      this.inXR = true;
      this.gameState = 'idle';
      this.lockTimer = 0.35;
      this.statusMessage = 'XR session active.';
      this.timer.reset();
      this.renderer.setAnimationLoop((_time, xrFrame) => {
        if (this.disposed || !this.inXR) return;
        this.timer.update();
        const dt = Math.min(this.timer.getDelta(), 0.05);
        this.stepXR(dt, xrFrame);
        this.renderer.render(this.scene, this.camera);
      });
      this.emitSnapshot();
    } catch (err) {
      if (this.xrLaunchAttemptId !== attemptId) return;
      if (createdSession) {
        if (this.activeSessionEndHandler) {
          createdSession.removeEventListener('end', this.activeSessionEndHandler);
          this.activeSessionEndHandler = null;
        }
        createdSession.end().catch(() => {});
        this.activeSession = null;
      }
      const e = err as { name?: string; message?: string };
      const detail = `Failed (${mode}): ${e.name || 'Error'} — ${e.message || String(err)}`;
      this.restoreNonXrScene(detail);
    } finally {
      if (this.xrLaunchAttemptId === attemptId) {
        this.isLaunchingXR = false;
        this.emitSnapshot();
      }
    }
  }

  public quitXR(): void {
    if (this.activeSession) {
      this.activeSession.end().catch(() => {});
    }
  }

  // =========================================================================
  // 3D MENU VISUALS & LAYOUT
  // =========================================================================
  private refreshLobbyVisuals(): void {
    const spMeta = this.getSpatialModeMeta(this.calib.spatialMode);
    this.startPadBtn.draw(true, '#c8a45d');
    this.stancePadBtn.draw(
      false,
      '#c8a45d',
      this.stance.toUpperCase(),
      this.stance === 'orthodox' ? 'LEFT LEAD' : 'RIGHT LEAD'
    );
    this.roundPadBtn.draw(
      this.isEndlessMode(),
      '#c8a45d',
      ROUND_MODES[this.currentRoundIdx].label,
      this.isEndlessMode() ? 'L1 -> PRO' : 'TIMED'
    );
    this.spatialPadBtn.draw(this.calib.spatialMode !== 'off', '#6ea8d8', 'SPATIAL', spMeta.short);
    this.pauseSpatialBtn.draw(this.calib.spatialMode !== 'off', '#6ea8d8', 'SPATIAL', spMeta.short);
    this.lobbyFitBtn.draw(false, '#c8a45d');
    this.lobbyQuitBtn.draw(false, '#d62828');
    this.speedPadBtns.forEach((b, i) =>
      b.draw(!this.isEndlessMode() && i === this.currentPresetIdx, '#c8a45d')
    );
  }

  private refreshCalibVisuals(): void {
    this.calModeBtn.draw(true, '#c8a45d', `MODE: ${this.calib.alignMode.toUpperCase()}`, 'TAP TO SWITCH');
    this.calDotsBtn.draw(
      this.calib.showJointDots,
      '#33ccff',
      this.calib.showJointDots ? 'DOTS: ON' : 'DOTS: OFF',
      'JOINTS'
    );
    this.calDoneBtn.draw(true, '#33cc77');
    this.calResetBtn.draw(false, '#d62828');
    this.updateHUD(
      `Y:${this.calib.gloveYawDeg}° P:${this.calib.glovePitchDeg}° R:${this.calib.gloveRollDeg}°  |  D:${(this.calib.gloveForwardOffset * 100).toFixed(1)}cm  U:${(this.calib.gloveDorsalOffset * 100).toFixed(1)}cm  SZ:${this.calib.gloveScale.toFixed(2)}`
    );
  }

  private placePanel(btn: LobbyPanel, fwdDist: number, xOff: number, yOff: number): void {
    btn.group.position
      .copy(this.anchorPos)
      .addScaledVector(this.forwardDir, fwdDist)
      .addScaledVector(this.rightDir, xOff);
    btn.group.position.y = this.anchorPos.y + yOff;
    this._tmpLook.copy(this.anchorPos);
    this._tmpLook.y = this.anchorPos.y + yOff;
    btn.group.lookAt(this._tmpLook);
  }

  private layoutLobbyPanels(): void {
    this.placePanel(this.startPadBtn, 0.64, 0.0, -0.09);
    this.placePanel(this.stancePadBtn, 0.66, -0.105, -0.22);
    this.placePanel(this.roundPadBtn, 0.66, 0.105, -0.22);
    this.placePanel(this.spatialPadBtn, 0.68, -0.195, -0.34);
    this.placePanel(this.lobbyFitBtn, 0.68, 0.0, -0.34);
    this.placePanel(this.lobbyQuitBtn, 0.68, 0.195, -0.34);
    const xs = [-0.265, -0.088, 0.088, 0.265];
    this.speedPadBtns.forEach((b, i) =>
      this.placePanel(b, 0.68 - Math.abs(xs[i]) * 0.14, xs[i], 0.09)
    );
  }

  private layoutPausePanels(): void {
    this.placePanel(this.pauseResumeBtn, 0.64, 0.0, 0.04);
    this.placePanel(this.pauseRestartBtn, 0.66, -0.105, -0.09);
    this.placePanel(this.pauseLobbyBtn, 0.66, 0.105, -0.09);
    this.placePanel(this.pauseSpatialBtn, 0.67, -0.195, -0.22);
    this.placePanel(this.pauseFitBtn, 0.67, 0.0, -0.22);
    this.placePanel(this.pauseQuitBtn, 0.67, 0.195, -0.22);
  }

  private layoutCalibPanels(): void {
    this.placePanel(this.calModeBtn, 0.66, -0.19, 0.16);
    this.placePanel(this.calDotsBtn, 0.66, 0.01, 0.16);
    this.placePanel(this.calDoneBtn, 0.66, 0.2, 0.16);

    this.placePanel(this.calYawDec, 0.65, -0.23, 0.05);
    this.placePanel(this.calYawInc, 0.65, -0.08, 0.05);
    this.placePanel(this.calPitchDec, 0.65, 0.08, 0.05);
    this.placePanel(this.calPitchInc, 0.65, 0.23, 0.05);

    this.placePanel(this.calRollDec, 0.65, -0.23, -0.05);
    this.placePanel(this.calRollInc, 0.65, -0.08, -0.05);
    this.placePanel(this.calDepthDec, 0.65, 0.08, -0.05);
    this.placePanel(this.calDepthInc, 0.65, 0.23, -0.05);

    this.placePanel(this.calUpDec, 0.66, -0.23, -0.15);
    this.placePanel(this.calUpInc, 0.66, -0.08, -0.15);
    this.placePanel(this.calSizeDec, 0.66, 0.08, -0.15);
    this.placePanel(this.calSizeInc, 0.66, 0.23, -0.15);

    this.placePanel(this.calResetBtn, 0.66, 0.0, -0.25);
  }

  private hideAllMenus(): void {
    this.lobbyGroup.visible = false;
    this.pauseGroup.visible = false;
    this.calibGroup.visible = false;
    this.stopPadBtn.group.visible = false;
  }

  private lockArenaToStance(xrCam: THREE.Camera): void {
    xrCam.getWorldPosition(this.anchorPos);
    xrCam.getWorldDirection(this.forwardDir);
    this.forwardDir.y = 0;
    if (this.forwardDir.lengthSq() < 0.001) this.forwardDir.set(0, 0, -1);
    this.forwardDir.normalize();
    this.rightDir.crossVectors(this.forwardDir, this.upVec).normalize();

    this.hudMesh.position
      .copy(this.anchorPos)
      .addScaledVector(this.forwardDir, 1.5)
      .add(new THREE.Vector3(0, 0.43, 0));
    this.hudMesh.lookAt(this.anchorPos);
    this.hudMesh.visible = true;

    const floorY = this.spatial.getFloorY();
    this.spatialFloorRing.position.set(
      this.anchorPos.x,
      floorY !== null ? floorY + 0.01 : this.anchorPos.y - 1.55,
      this.anchorPos.z
    );
    this.spatialFloorRing.rotation.set(0, Math.atan2(-this.forwardDir.x, -this.forwardDir.z), 0);
  }

  private clearArena(): void {
    this.activePads.forEach((p) => this.scene.remove(p.root));
    this.activePads.length = 0;
    this.dodgeLines.forEach((b) => this.scene.remove(b.root));
    this.dodgeLines.length = 0;
  }

  private setArenaObjectsVisible(vis: boolean): void {
    this.activePads.forEach((p) => {
      p.root.visible = vis;
    });
    this.dodgeLines.forEach((b) => {
      b.root.visible = vis;
    });
  }

  private updateHUD(callout: string | null = null): void {
    if (callout !== null) this.lastHudCallout = callout;
    const borderCol =
      this.hudAlertTimer > 0 ? '#e02b2b' : this.hudGoldTimer > 0 ? '#e6c16c' : '#3a4352';
    const accentCol =
      this.hudAlertTimer > 0 ? '#e02b2b' : this.hudGoldTimer > 0 ? '#f0cf78' : '#c8a45d';

    const ctx = this.hudCtx;
    ctx.fillStyle = '#0d1016';
    ctx.fillRect(0, 0, 768, 176);
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = this.hudAlertTimer > 0 ? 6 : 3;
    ctx.strokeRect(3, 3, 762, 170);
    ctx.fillStyle = accentCol;
    ctx.fillRect(3, 3, 762, 6);

    const isEndless = this.isEndlessMode();
    ctx.fillStyle = '#8a94a6';
    ctx.font = '700 19px sans-serif';
    ctx.fillText('SCORE', 26, 38);
    ctx.fillText('STREAK', 230, 38);
    ctx.fillText('DODGES', 392, 38);
    ctx.fillText(isEndless ? 'LEVEL' : 'CLOCK', 575, 38);

    ctx.fillStyle = '#f2f5f8';
    ctx.font = '800 44px sans-serif';
    ctx.fillText(`${this.score}`, 26, 90);
    ctx.fillStyle = accentCol;
    ctx.fillText(`${this.streak}x`, 230, 90);
    ctx.fillStyle = '#f2f5f8';
    ctx.fillText(`${this.dodges}`, 392, 90);

    const diff = getActiveDifficulty(
      isEndless,
      this.endlessLevel,
      this.timedSpeedMult,
      this.currentPresetIdx
    );

    if (isEndless) {
      ctx.fillStyle = '#c8a45d';
      ctx.fillText(`L${diff.lvl}`, 575, 90);
      ctx.fillStyle = '#8a94a6';
      ctx.font = '700 17px sans-serif';
      ctx.fillText(`${diff.mult.toFixed(2)}x`, 662, 86);
    } else {
      const displaySec =
        this.gameState === 'playing' || this.gameState === 'paused'
          ? this.roundRemaining
          : ROUND_MODES[this.currentRoundIdx].sec;
      ctx.fillStyle =
        this.gameState === 'playing' && displaySec <= 10 ? '#ff5c5c' : '#f2f5f8';
      ctx.fillText(formatClock(displaySec), 575, 90);
    }

    ctx.fillStyle = '#242b36';
    ctx.fillRect(24, 110, 720, 4);
    if (isEndless && this.gameState === 'playing') {
      const prog = getEndlessProgress01(this.hitsLanded, this.endlessLevel);
      ctx.fillStyle = accentCol;
      ctx.fillRect(24, 110, Math.round(720 * prog), 4);
    }

    ctx.fillStyle = this.hudAlertTimer > 0 ? '#ff7a7a' : '#d2dae6';
    ctx.font = '700 24px sans-serif';
    const fallback = isEndless
      ? `ENDLESS L${this.endlessLevel}  |  ${diff.name}`
      : `${this.stance.toUpperCase()}  |  ${diff.name}`;
    ctx.fillText(this.lastHudCallout || fallback, 26, 151);
    this.hudTex.needsUpdate = true;
  }

  private drawCountdownDial(
    mainText: string,
    subText: string,
    progress01: number,
    isFinalThree: boolean
  ): void {
    const ctx = this.cdCtx;
    const cx = 256;
    const cy = 256;
    const r = 216;
    ctx.fillStyle = '#0b0e14';
    ctx.fillRect(0, 0, 512, 512);

    ctx.strokeStyle = '#242b37';
    ctx.lineWidth = 18;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();

    const arcCol = isFinalThree ? '#e02b2b' : '#c8a45d';
    if (progress01 > 0.005) {
      ctx.strokeStyle = arcCol;
      ctx.lineWidth = 18;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * progress01);
      ctx.stroke();
    }

    ctx.fillStyle = mainText === 'FIGHT' ? '#f0cf78' : '#f5f7fa';
    ctx.font = mainText === 'FIGHT' ? '900 108px sans-serif' : '900 168px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(mainText, cx, cy - 16);

    ctx.fillStyle = isFinalThree ? '#ff8888' : '#c8a45d';
    ctx.font = '800 32px sans-serif';
    ctx.fillText(subText, cx, cy + 108);

    this.cdTex.needsUpdate = true;
  }

  private enterLobby(xrCam: THREE.Camera, showSummary = false, wasRoundComplete = false): void {
    this.clearArena();
    this.lockArenaToStance(xrCam);
    this.hideAllMenus();
    this.gameState = 'lobby';
    this.countdownMesh.visible = false;
    this.fightBannerTimer = 0;
    this.resumeTimer = 0;
    this.hudAlertTimer = 0;
    this.hudGoldTimer = 0;
    this.spatialFloorRing.visible = true;

    const isNewBest = showSummary
      ? savePersonalBest(this.currentRoundIdx, this.timedSpeedMult, this.score)
      : false;
    this.layoutLobbyPanels();
    this.lobbyGroup.visible = true;
    this.refreshLobbyVisuals();

    if (showSummary && (this.hitsLanded > 0 || this.mittsMissed > 0 || this.dodges > 0)) {
      const total = this.hitsLanded + this.mittsMissed;
      const acc = total > 0 ? Math.round((this.hitsLanded / total) * 100) : 100;
      const tag = wasRoundComplete ? 'FINAL' : 'LAST';
      const lvlInfo = this.isEndlessMode() ? `  |  L${this.endlessLevel}` : '';
      const bestTag = isNewBest ? '  ★ NEW BEST' : '';
      this.updateHUD(`${tag}: ${this.score}  |  ACC ${acc}%${lvlInfo}${bestTag}`);
    } else {
      const spStats = this.spatial.getStats();
      const mapHint =
        spStats.meshCount > 0 ? `${spStats.meshCount} MESHES` : 'SCANNING ROOM';
      this.updateHUD(`STRIKE START ROUND  |  ${mapHint}`);
    }
    this.emitSnapshot();
  }

  private enterPause(xrCam: THREE.Camera): void {
    this.lockArenaToStance(xrCam);
    this.hideAllMenus();
    this.setArenaObjectsVisible(false);
    this.countdownMesh.visible = false;
    this.spatialFloorRing.visible = true;
    this.layoutPausePanels();
    this.pauseGroup.visible = true;
    this.refreshLobbyVisuals();
    this.gameState = 'paused';
    this.updateHUD('PAUSED  |  RESUME, RESTART OR QUIT');
    this.emitSnapshot();
  }

  private enterCalibrate(xrCam: THREE.Camera, returnTo: 'lobby' | 'paused'): void {
    this.calibReturnState = returnTo;
    this.lockArenaToStance(xrCam);
    this.hideAllMenus();
    this.setArenaObjectsVisible(false);
    this.countdownMesh.visible = false;
    this.spatialFloorRing.visible = true;
    this.layoutCalibPanels();
    this.calibGroup.visible = true;
    this.gameState = 'calibrate';
    this.refreshCalibVisuals();
    this.emitSnapshot();
  }

  private resumeFromPause(xrCam: THREE.Camera): void {
    this.hideAllMenus();
    this.lockArenaToStance(xrCam);
    this.placePanel(this.stopPadBtn, 0.72, -0.56, 0.28);
    this.stopPadBtn.group.visible = true;
    this.spatialFloorRing.visible = false;

    this.activePads.forEach((p) => {
      if (!p.hit && p.dist < 1.1) {
        const shift = 1.3 - p.dist;
        p.dist += shift;
        p.root.position.addScaledVector(this.forwardDir, shift);
      }
    });
    this.dodgeLines.forEach((b) => {
      if (b.dist < 1.4) {
        const shift = 1.8 - b.dist;
        b.dist += shift;
        b.root.position.addScaledVector(this.forwardDir, shift);
      }
    });
    this.setArenaObjectsVisible(true);

    this.resumeTimer = 3.0;
    this.lastResumeInt = 4;
    this.countdownPop = 1.0;
    this.countdownMesh.position
      .copy(this.anchorPos)
      .addScaledVector(this.forwardDir, 1.4)
      .add(new THREE.Vector3(0, -0.02, 0));
    this.countdownMesh.lookAt(this.anchorPos);
    this.countdownMesh.visible = true;
    this.drawCountdownDial('3', 'RESUMING', 1.0, true);
    this.gameState = 'playing';
    this.updateHUD('RESUMING IN 3...');
    this.emitSnapshot();
  }

  private beginCountdown(xrCam: THREE.Camera): void {
    this.clearArena();
    this.lockArenaToStance(xrCam);
    this.hideAllMenus();
    this.spatialFloorRing.visible = true;

    this.placePanel(this.stopPadBtn, 0.72, -0.56, 0.28);
    this.stopPadBtn.group.visible = true;

    this.countdownMesh.position
      .copy(this.anchorPos)
      .addScaledVector(this.forwardDir, 1.4)
      .add(new THREE.Vector3(0, -0.02, 0));
    this.countdownMesh.lookAt(this.anchorPos);
    this.countdownMesh.scale.setScalar(1.0);
    this.countdownMesh.visible = true;

    this.countdownRemaining = 10.0;
    this.lastCountdownInt = 11;
    this.countdownPop = 1.0;
    this.fightBannerTimer = 0;
    this.resumeTimer = 0;

    this.gameState = 'countdown';
    this.audio.playTripleRingBell();
    this.drawCountdownDial('10', 'PREPARE', 1.0, false);
    this.updateHUD('PREPARE  |  TOUCH GLOVES & GET IN STANCE');
    this.emitSnapshot();
  }

  private startLiveRound(xrCam: THREE.Camera): void {
    this.clearArena();
    this.lockArenaToStance(xrCam);
    this.spatialFloorRing.visible = false;

    this.placePanel(this.stopPadBtn, 0.72, -0.56, 0.28);
    this.stopPadBtn.group.visible = true;

    this.countdownMesh.position
      .copy(this.anchorPos)
      .addScaledVector(this.forwardDir, 1.4)
      .add(new THREE.Vector3(0, -0.02, 0));
    this.countdownMesh.lookAt(this.anchorPos);
    this.countdownMesh.scale.setScalar(1.05);
    this.drawCountdownDial('FIGHT', 'HANDS UP', 1.0, false);
    this.fightBannerTimer = 0.65;

    this.endlessLevel = 1;
    this.score = 0;
    this.streak = 0;
    this.bestStreak = 0;
    this.dodges = 0;
    this.hitsLanded = 0;
    this.mittsMissed = 0;
    this.drillQueue = [];
    this.spawnTimer = 0.45;
    this.drillsSinceDodge = 0;
    this.roundRemaining = ROUND_MODES[this.currentRoundIdx].sec;
    this.lastRoundClockSec = Math.ceil(this.roundRemaining);
    this.clapperPlayed = false;
    this.resumeTimer = 0;

    this.gameState = 'playing';
    this.audio.playSingleRingBell();
    this.updateHUD(
      this.isEndlessMode() ? 'FIGHT!  |  LEVEL 1  MEDIUM' : 'FIGHT!  KEEP YOUR GUARD UP'
    );
    this.emitSnapshot();
  }

  // =========================================================================
  // HAND TRACKING (TRIPLE-MODE ALIGNMENT + CALIBRATION BONES)
  // =========================================================================
  private readJoint(
    joints: XRHand | undefined,
    name: string,
    out: THREE.Vector3
  ): boolean {
    if (!joints) return false;
    const j = (joints as unknown as Record<string, THREE.Object3D | undefined>)[name];
    if (j && j.visible) {
      j.getWorldPosition(out);
      if (out.lengthSq() > 0.0001) return true;
    }
    return false;
  }

  private updateGloveFromHand(slot: XRSlot, dt: number): void {
    const side = slot.side;
    if (!side) return;
    const hs = this.handState[side];
    const glove = this.gloves[side];
    const joints = slot.hand?.joints as unknown as XRHand | undefined;

    for (const def of DEBUG_JOINT_DEFS) {
      const dotMesh = this.debugDots[side][def.key];
      if (this.calib.showJointDots && this.readJoint(joints, def.key, this._dbgPos)) {
        dotMesh.position.copy(this._dbgPos);
        dotMesh.visible = true;
      } else {
        dotMesh.visible = false;
      }
    }

    for (let b = 0; b < HAND_BONE_PAIRS.length; b++) {
      const line = this.debugBoneLines[side][b];
      if (
        this.calib.showJointDots &&
        this.readJoint(joints, HAND_BONE_PAIRS[b][0], this._boneA) &&
        this.readJoint(joints, HAND_BONE_PAIRS[b][1], this._boneB)
      ) {
        const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute;
        posAttr.setXYZ(0, this._boneA.x, this._boneA.y, this._boneA.z);
        posAttr.setXYZ(1, this._boneB.x, this._boneB.y, this._boneB.z);
        posAttr.needsUpdate = true;
        line.visible = true;
      } else {
        line.visible = false;
      }
    }

    let tracked = false;

    if (this.calib.alignMode === 'palm' && joints) {
      const okW = this.readJoint(joints, 'wrist', this._pWrist);
      const okM = this.readJoint(joints, 'middle-finger-phalanx-proximal', this._pMidProx);
      const okI = this.readJoint(joints, 'index-finger-metacarpal', this._pIndexM);
      const okP = this.readJoint(joints, 'pinky-finger-metacarpal', this._pPinkyM);
      if (okW && okM && okI && okP) {
        this._zAx.subVectors(this._pWrist, this._pMidProx);
        if (this._zAx.lengthSq() > 0.0004) {
          this._zAx.normalize();
          if (side === 'left') this._xAx.subVectors(this._pIndexM, this._pPinkyM);
          else this._xAx.subVectors(this._pPinkyM, this._pIndexM);
          if (this._xAx.lengthSq() > 0.0001) {
            this._xAx.normalize();
            this._yAx.crossVectors(this._zAx, this._xAx);
            if (this._yAx.lengthSq() > 0.0001) {
              this._yAx.normalize();
              this._xAx.crossVectors(this._yAx, this._zAx).normalize();
              this._basisM.makeBasis(this._xAx, this._yAx, this._zAx);
              this._targetQuat.setFromRotationMatrix(this._basisM);
              this._targetPos.lerpVectors(this._pWrist, this._pMidProx, 0.56);
              tracked = true;
            }
          }
        }
      }
    }

    if (!tracked && this.calib.alignMode === 'wrist' && joints) {
      const w = (joints as unknown as Record<string, THREE.Object3D | undefined>)['wrist'];
      if (w && w.visible) {
        w.getWorldPosition(this._targetPos);
        if (this._targetPos.lengthSq() > 0.0001) {
          w.getWorldQuaternion(this._targetQuat);
          this._localOff
            .set(0, 0, -0.068 * this.calib.gloveScale)
            .applyQuaternion(this._targetQuat);
          this._targetPos.add(this._localOff);
          tracked = true;
        }
      }
    }

    if (!tracked) {
      const rec = joints as unknown as Record<string, THREE.Object3D | undefined> | undefined;
      const palm = rec && (rec['middle-finger-metacarpal'] || rec['wrist']);
      const source = palm && palm.visible ? palm : slot.grip.visible ? slot.grip : slot.ctrl;
      source.getWorldPosition(this._targetPos);
      if (this._targetPos.lengthSq() <= 0.0001) return;
      source.getWorldQuaternion(this._targetQuat);
      tracked = true;
    }

    if (
      this.calib.glovePitchDeg !== 0 ||
      this.calib.gloveYawDeg !== 0 ||
      this.calib.gloveRollDeg !== 0
    ) {
      const s = side === 'left' ? 1 : -1;
      this._calEuler.set(
        THREE.MathUtils.degToRad(this.calib.glovePitchDeg),
        THREE.MathUtils.degToRad(this.calib.gloveYawDeg * s),
        THREE.MathUtils.degToRad(this.calib.gloveRollDeg * s)
      );
      this._calQuat.setFromEuler(this._calEuler);
      this._targetQuat.multiply(this._calQuat);
    }

    if (this.calib.gloveForwardOffset !== 0 || this.calib.gloveDorsalOffset !== 0) {
      this._localOff
        .set(0, this.calib.gloveDorsalOffset, this.calib.gloveForwardOffset)
        .applyQuaternion(this._targetQuat);
      this._targetPos.add(this._localOff);
    }

    glove.scale.setScalar(this.calib.gloveScale);

    const poseAlpha = 1 - Math.exp(-28 * Math.max(dt, 0.001));
    if (!glove.visible) {
      glove.position.copy(this._targetPos);
      glove.quaternion.copy(this._targetQuat);
      glove.visible = true;
    } else {
      glove.position.lerp(this._targetPos, poseAlpha);
      glove.quaternion.slerp(this._targetQuat, poseAlpha);
    }

    this._knuckleHit
      .set(0, 0, -0.095 * this.calib.gloveScale)
      .applyQuaternion(glove.quaternion)
      .add(glove.position);

    if (!hs.hasPrev) {
      hs.prevPos.copy(this._knuckleHit);
      hs.pos.copy(this._knuckleHit);
      hs.vel.set(0, 0, 0);
      hs.hasPrev = true;
    } else {
      const safeDt = Math.max(dt, 0.001);
      hs.prevPos.copy(hs.pos);
      hs.pos.copy(this._knuckleHit);
      this._rawVel.subVectors(hs.pos, hs.prevPos).divideScalar(safeDt);
      const rawSpeed = this._rawVel.length();

      // Reject optical hand-tracking teleport / re-acquisition spikes
      if (rawSpeed > MAX_HAND_JUMP_SPEED || !Number.isFinite(rawSpeed)) {
        hs.prevPos.copy(this._knuckleHit);
        hs.vel.multiplyScalar(0.5);
      } else {
        if (rawSpeed > MAX_CLAMPED_PUNCH_SPEED) {
          this._rawVel.multiplyScalar(MAX_CLAMPED_PUNCH_SPEED / rawSpeed);
        }
        const velAlpha = 1 - Math.exp(-18 * safeDt);
        hs.vel.lerp(this._rawVel, velAlpha);
      }
    }
    hs.active = true;
  }

  // =========================================================================
  // SPAWNERS & COMBAT PHYSICS
  // =========================================================================
  private spawnFocusMitt(code: string): void {
    const diff = getActiveDifficulty(
      this.isEndlessMode(),
      this.endlessLevel,
      this.timedSpeedMult,
      this.currentPresetIdx
    );
    const spec = resolvePunchSpec(code, this.stance, diff);
    const basePipingMat = spec.isCrossover
      ? this.mats.crossoverPipingMat
      : spec.side === 'left'
        ? this.mats.leftPipingMat
        : this.mats.rightPipingMat;

    const { root, body, piping } = buildDetailedMittGroup(
      spec.side,
      basePipingMat,
      this.mats,
      this.geos
    );

    const startDist = this.spatial.getSpawnDistance(PHYSICS.mittSpawnDist);
    this._tmpTarget
      .copy(this.anchorPos)
      .addScaledVector(this.rightDir, spec.x)
      .add(new THREE.Vector3(0, spec.y, 0));

    root.position.copy(this._tmpTarget).addScaledVector(this.forwardDir, startDist);
    root.lookAt(this._tmpTarget);
    root.rotateY(spec.rotY);
    root.rotateX(spec.rotX);
    root.rotateZ(spec.rotZ);
    root.scale.setScalar(0.45);
    this.scene.add(root);

    this.activePads.push({
      root,
      body,
      piping,
      basePipingMat,
      side: spec.side,
      style: spec.style,
      shotKind: spec.shotKind,
      dist: startDist,
      startDist,
      speed: PHYSICS.mittBaseSpeed * diff.mult,
      hit: false,
      popTimer: 0,
      knockVel: new THREE.Vector3(),
      spinVel: new THREE.Vector3(),
    });
  }

  private addDodgeBarMesh(
    pat: DodgeBarSpec,
    startDist: number,
    speed: number,
    waveObj: DodgeWave
  ): void {
    const root = new THREE.Group();
    // Reuse unit-length shared geometries scaled along X to eliminate runtime GPU allocations
    const outer = new THREE.Mesh(this.geos.dodgeOuterUnitGeo, this.mats.lineOuterMat);
    outer.scale.x = pat.len;
    const core = new THREE.Mesh(this.geos.dodgeCoreUnitGeo, this.mats.lineCoreMat);
    core.scale.x = pat.len;

    const capL = new THREE.Mesh(this.geos.dodgeCapGeo, this.mats.emitterMat);
    capL.position.x = -pat.len / 2;
    const capR = new THREE.Mesh(this.geos.dodgeCapGeo, this.mats.emitterMat);
    capR.position.x = pat.len / 2;
    root.add(outer, core, capL, capR);

    this._tmpTarget
      .copy(this.anchorPos)
      .addScaledVector(this.rightDir, pat.xOff)
      .add(new THREE.Vector3(0, pat.yOff, 0));
    root.position.copy(this._tmpTarget).addScaledVector(this.forwardDir, startDist);
    root.lookAt(this._tmpTarget);
    root.rotateZ(pat.tilt);

    this.scene.add(root);
    this.dodgeLines.push({
      root,
      wave: waveObj,
      halfLen: pat.len / 2,
      dist: startDist,
      speed,
      hit: false,
      cleared: false,
    });
  }

  private spawnDodgeWave(kind: 'any' | 'roll' | 'slip' = 'any'): number {
    const diff = getActiveDifficulty(
      this.isEndlessMode(),
      this.endlessLevel,
      this.timedSpeedMult,
      this.currentPresetIdx
    );
    const speed = PHYSICS.dodgeBaseSpeed * diff.mult;
    const baseDist = this.spatial.getSpawnDistance(PHYSICS.dodgeSpawnDist);

    if (Math.random() < diff.multiDodge) {
      const useStaggered = Math.random() < 0.48;
      if (useStaggered) {
        const seq =
          DODGE_MULTI_STAGGERED[Math.floor(Math.random() * DODGE_MULTI_STAGGERED.length)];
        this.audio.playLineCue(true);
        this.updateHUD(seq.label);
        for (const bar of seq.bars) {
          const w: DodgeWave = {
            count: 1,
            label: seq.label,
            hit: false,
            clearedCount: 0,
            rewarded: false,
          };
          this.addDodgeBarMesh(bar, baseDist + (bar.zGap || 0), speed, w);
        }
        return 1.35;
      } else {
        const gate =
          DODGE_MULTI_SIMULTANEOUS[
            Math.floor(Math.random() * DODGE_MULTI_SIMULTANEOUS.length)
          ];
        const w: DodgeWave = {
          count: gate.bars.length,
          label: gate.label,
          hit: false,
          clearedCount: 0,
          rewarded: false,
        };
        this.audio.playLineCue(true);
        this.updateHUD(gate.label);
        for (const bar of gate.bars) {
          this.addDodgeBarMesh(bar, baseDist, speed, w);
        }
        return 1.05;
      }
    }

    const pool =
      kind === 'roll'
        ? DODGE_SINGLES.roll
        : kind === 'slip'
          ? DODGE_SINGLES.slip
          : [...DODGE_SINGLES.roll, ...DODGE_SINGLES.slip];
    const pat = pool[Math.floor(Math.random() * pool.length)];
    const w: DodgeWave = {
      count: 1,
      label: pat.label,
      hit: false,
      clearedCount: 0,
      rewarded: false,
    };
    this.audio.playLineCue(false);
    this.updateHUD(`INCOMING  |  ${pat.label}`);
    this.addDodgeBarMesh(pat, baseDist, speed, w);
    return 0.86;
  }

  private spawnRestrainedImpact(
    pos: THREE.Vector3,
    mat: THREE.Material,
    count = 6
  ): void {
    const budget = Math.max(0, MAX_SPARKS - this.sparks.length);
    const spawnCount = Math.min(count, budget);
    for (let i = 0; i < spawnCount; i++) {
      const m = new THREE.Mesh(this.geos.sparkGeo, mat);
      m.position.copy(pos);
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2.5,
        (Math.random() - 0.2) * 2.1,
        (Math.random() - 0.5) * 2.5
      );
      this.scene.add(m);
      this.sparks.push({ mesh: m, vel, life: 0, maxLife: 0.22 });
    }
  }

  private registerMittHit(
    p: ActivePad,
    punchSpeed: number,
    isBullseye: boolean,
    pan = 0
  ): void {
    this.hitsLanded++;
    this.streak++;
    if (this.streak > this.bestStreak) this.bestStreak = this.streak;

    const power = Math.min(punchSpeed, 4.4);
    const pts = Math.round((isBullseye ? 20 : 15) * Math.min(this.streak, 10) * power);
    this.score += pts;

    this.audio.playLeatherSmash(punchSpeed, isBullseye, p.shotKind, pan);
    this.spawnRestrainedImpact(
      p.root.position,
      isBullseye
        ? this.mats.goldSparkMat
        : p.side === 'left'
          ? this.mats.leftSparkMat
          : this.mats.rightSparkMat,
      punchSpeed > 2.2 ? 9 : 5
    );

    if (this.isEndlessMode()) {
      const newLvl = computeEndlessLevel(this.hitsLanded);
      if (newLvl > this.endlessLevel) {
        this.endlessLevel = newLvl;
        const nd = getActiveDifficulty(
          true,
          this.endlessLevel,
          this.timedSpeedMult,
          this.currentPresetIdx
        );
        this.hudGoldTimer = 1.15;
        this.audio.playLevelUpChime();
        this.updateHUD(`LEVEL ${this.endlessLevel}  |  ${nd.name}  (${nd.mult.toFixed(2)}x)`);
        return;
      }
    }

    if (this.streak > 0 && this.streak % 5 === 0) {
      this.hudGoldTimer = 0.65;
      this.audio.playStreakCue();
      this.updateHUD(`${this.streak} HIT STREAK  |  ${p.style}  +${pts}`);
    } else {
      const grade = isBullseye ? 'CENTER' : punchSpeed > 2.4 ? 'HEAVY' : 'CLEAN';
      this.updateHUD(`${p.style}  |  ${grade}  ${punchSpeed.toFixed(1)} m/s`);
    }
  }

  private checkGloveTap(dt: number): void {
    this.gloveTapCooldown = Math.max(0, this.gloveTapCooldown - dt);
    if (this.gloveTapCooldown > 0 || !this.handState.left.active || !this.handState.right.active) {
      return;
    }
    if (this.gloves.left.position.distanceTo(this.gloves.right.position) < 0.13) {
      this._relVel.subVectors(this.handState.left.vel, this.handState.right.vel);
      if (this._relVel.length() > 0.45) {
        this.gloveTapCooldown = 0.38;
        this.audio.playGloveTap();
        this._midPt.lerpVectors(this.gloves.left.position, this.gloves.right.position, 0.5);
        this.spawnRestrainedImpact(this._midPt, this.mats.goldSparkMat, 4);
      }
    }
  }

  private distPointToSegment(pt: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
    this._ab.subVectors(b, a);
    this._ap.subVectors(pt, a);
    const lenSq = this._ab.lengthSq();
    const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, this._ap.dot(this._ab) / lenSq)) : 0;
    this._cl.copy(a).addScaledVector(this._ab, t);
    return pt.distanceTo(this._cl);
  }

  private checkPanelHit(btn: LobbyPanel, dt: number, onHit: () => void): boolean {
    btn.cooldown = Math.max(0, btn.cooldown - dt);
    if (btn.cooldown > 0) return false;
    for (const side of ['left', 'right'] as HandSide[]) {
      const hs = this.handState[side];
      if (!hs.active) continue;
      if (this.distPointToSegment(btn.group.position, hs.prevPos, hs.pos) < btn.radius + 0.045) {
        btn.cooldown = 0.42;
        onHit();
        return true;
      }
    }
    return false;
  }

  private updateCombatSpawning(dt: number): void {
    const diff = getActiveDifficulty(
      this.isEndlessMode(),
      this.endlessLevel,
      this.timedSpeedMult,
      this.currentPresetIdx
    );

    if (!this.isEndlessMode()) {
      this.roundRemaining -= dt;
      const secNow = Math.ceil(this.roundRemaining);
      if (!this.clapperPlayed && this.roundRemaining <= 10.0 && this.roundRemaining > 0) {
        this.clapperPlayed = true;
        this.hudGoldTimer = 1.0;
        this.audio.playTenSecClapper();
        this.updateHUD('10 SECONDS  |  PUSH THE PACE!');
      } else if (secNow !== this.lastRoundClockSec && this.roundRemaining > 0) {
        this.lastRoundClockSec = secNow;
        this.updateHUD();
      }
      if (this.roundRemaining <= 0) {
        this.audio.playTripleRingBell();
        if (this.inXR) {
          this.enterLobby(this.renderer.xr.getCamera(), true, true);
        } else {
          this.stopPreviewArena(true);
        }
        return;
      }
    }

    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      if (this.drillQueue.length === 0) {
        this.drillsSinceDodge++;
        if (this.drillsSinceDodge >= 2) {
          this.drillsSinceDodge = 0;
          const pauseAfter = this.spawnDodgeWave('any');
          this.spawnTimer = pauseAfter / Math.sqrt(diff.mult);
        } else {
          const drill = DRILLS[Math.floor(Math.random() * DRILLS.length)];
          this.drillQueue = drill.steps.slice();
          this.updateHUD(
            this.isEndlessMode()
              ? `L${this.endlessLevel}  |  ${drill.name}`
              : `COMBO  |  ${drill.name}`
          );
        }
      }
      if (this.drillQueue.length > 0) {
        const step = this.drillQueue.shift()!;
        if (step.dodge) {
          const pauseAfter = this.spawnDodgeWave(step.dodge);
          this.spawnTimer = pauseAfter / Math.sqrt(diff.mult);
        } else if (step.p) {
          this.spawnFocusMitt(step.p);
          this.spawnTimer = step.d / (1.35 * Math.sqrt(diff.mult));
        }
      }
    }
  }

  private updatePadsAndLines(dt: number, headPos: THREE.Vector3, checkHandCollisions: boolean): void {
    for (let i = this.activePads.length - 1; i >= 0; i--) {
      const p = this.activePads[i];
      if (p.hit) {
        p.popTimer += dt;
        p.knockVel.y -= 4.8 * dt;
        p.root.position.addScaledVector(p.knockVel, dt);
        p.root.rotation.x += p.spinVel.x * dt;
        p.root.rotation.y += p.spinVel.y * dt;
        p.root.scale.multiplyScalar(Math.pow(0.89, dt * 60));
        if (p.popTimer > 0.22) {
          this.scene.remove(p.root);
          this.activePads.splice(i, 1);
        }
        continue;
      }

      p.dist -= p.speed * dt;
      p.root.position.addScaledVector(this.forwardDir, -p.speed * dt);
      const scaleT = Math.min(1.0, 0.45 + (p.startDist - p.dist) * 0.4);
      p.root.scale.setScalar(scaleT);

      const inZone = p.dist < 0.94 && p.dist > 0.22;
      p.piping.material = inZone ? this.mats.sweetPipingMat : p.basePipingMat;

      if (checkHandCollisions) {
        const hs = this.handState[p.side];
        if (hs.active && p.dist < 1.38 && p.dist > -0.25) {
          const hitDist = this.distPointToSegment(p.root.position, hs.prevPos, hs.pos);
          const punchSpeed = hs.vel.length();
          // Require gentle forward component or strong lateral hook motion to prevent accidental retraction hits
          const forwardDot = hs.vel.dot(this.forwardDir);
          const validMotion = forwardDot > -0.25 || punchSpeed > 2.0;

          if (hitDist < PHYSICS.hitboxRadius && punchSpeed > PHYSICS.minPunchSpeed && validMotion) {
            p.hit = true;
            p.body.material = this.mats.hitFlashMat;
            p.knockVel.copy(hs.vel).multiplyScalar(0.85).addScaledVector(this.forwardDir, 2.5);
            p.spinVel.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 12, 0);
            this.registerMittHit(
              p,
              punchSpeed,
              hitDist < PHYSICS.bullseyeRadius,
              this.computeStereoPan(p.root.position, headPos)
            );
            continue;
          }
        }
      }

      if (p.dist < -0.28) {
        this.mittsMissed++;
        this.streak = 0;
        this.audio.playMissWhiff(this.computeStereoPan(p.root.position, headPos));
        this.updateHUD(`MISSED ${p.style}`);
        this.scene.remove(p.root);
        this.activePads.splice(i, 1);
      }
    }

    for (let i = this.dodgeLines.length - 1; i >= 0; i--) {
      const b = this.dodgeLines[i];
      b.dist -= b.speed * dt;
      b.root.position.addScaledVector(this.forwardDir, -b.speed * dt);

      if (!b.hit && Math.abs(b.dist) < 0.42) {
        b.root.updateMatrixWorld();
        this._localHead.copy(headPos);
        b.root.worldToLocal(this._localHead);

        if (
          Math.abs(this._localHead.z) < 0.17 &&
          Math.abs(this._localHead.y) < 0.13 &&
          Math.abs(this._localHead.x) < b.halfLen + 0.085
        ) {
          b.hit = true;
          if (!b.wave.hit) {
            b.wave.hit = true;
            this.streak = 0;
            this.hudAlertTimer = 0.48;
            this.audio.playLineClip(this.computeStereoPan(b.root.position, headPos));
            this.updateHUD(`CLIPPED  |  ${b.wave.label}`);
          }
        }
      }

      if (!b.cleared && b.dist < -0.14) {
        b.cleared = true;
        b.wave.clearedCount++;
        if (!b.wave.hit && !b.wave.rewarded && b.wave.clearedCount >= b.wave.count) {
          b.wave.rewarded = true;
          this.dodges += b.wave.count;
          const bonus = b.wave.count * 50;
          this.score += bonus;
          this.audio.playWhipDodge(
            b.wave.count,
            this.computeStereoPan(b.root.position, headPos)
          );
          const prefix =
            b.wave.count === 3
              ? 'TRIPLE DODGE'
              : b.wave.count === 2
                ? 'DOUBLE DODGE'
                : 'CLEAN DODGE';
          this.updateHUD(`${prefix}  |  +${bonus}`);
        }
      }

      if (b.dist < -0.52) {
        this.scene.remove(b.root);
        this.dodgeLines.splice(i, 1);
      }
    }
  }

  private updateSparks(dt: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life += dt;
      const t = s.life / s.maxLife;
      if (t >= 1) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
        continue;
      }
      s.vel.y -= 5.5 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.scale.setScalar(1 - t);
    }
  }

  // =========================================================================
  // RENDER LOOPS (SOFTWARE-WEBGL SAFE + FULL 60FPS XR LOOP)
  // =========================================================================
  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || !gl.fenceSync) {
      this.nonXrFrameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed || this.inXR) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.nonXrFrameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.nonXrFrameId = window.setTimeout(cb, 80);
      }
    };
    this.nonXrFrameId = window.setTimeout(poll, 5);
  }

  private startLoops(): void {
    this.startNonXrLoop();
  }

  private stopNonXrLoop(): void {
    cancelAnimationFrame(this.nonXrFrameId);
    window.clearTimeout(this.nonXrFrameId);
  }

  private startNonXrLoop(): void {
    this.stopNonXrLoop();
    const tick = () => {
      if (this.disposed || this.inXR) return;
      this.timer.update();
      const dt = Math.min(this.timer.getDelta(), 0.05);
      this.stepNonXr(dt);
      this.renderer.render(this.scene, this.camera);
      if (this.isSoftwareGl) this.afterDraw(tick);
      else this.nonXrFrameId = requestAnimationFrame(tick);
    };
    this.nonXrFrameId = requestAnimationFrame(tick);
  }

  private stepNonXr(dt: number): void {
    if (!this.previewActive) {
      this.elapsedShowcase += dt;
      const t = this.elapsedShowcase;
      if (this.showcaseLeftGlove) {
        this.showcaseLeftGlove.position.y = -0.05 + Math.sin(t * 1.4) * 0.018;
        this.showcaseLeftGlove.rotation.y = 0.56 + Math.sin(t * 0.85) * 0.08;
      }
      if (this.showcaseRightGlove) {
        this.showcaseRightGlove.position.y = -0.05 + Math.sin(t * 1.4 + 0.9) * 0.018;
        this.showcaseRightGlove.rotation.y = -0.56 - Math.sin(t * 0.85 + 0.6) * 0.08;
      }
      if (this.showcaseMitt) {
        this.showcaseMitt.position.y = 0.08 + Math.cos(t * 1.1) * 0.022;
        this.showcaseMitt.rotation.y = Math.sin(t * 0.7) * 0.22;
        this.showcaseMitt.rotation.z = Math.cos(t * 0.55) * 0.08;
      }
      return;
    }

    // Desktop interactive preview simulation
    if (this.gameState === 'paused') {
      return;
    }

    this.previewRecoil = Math.max(0, this.previewRecoil - dt * 5.2);
    const targetHeadY = this.previewDuckActive ? -0.34 : 0;
    const targetHeadX = this.previewSlipDir * 0.28;
    this.previewHeadOffset.x = THREE.MathUtils.damp(this.previewHeadOffset.x, targetHeadX, 14, dt);
    this.previewHeadOffset.y = THREE.MathUtils.damp(this.previewHeadOffset.y, targetHeadY, 14, dt);
    this.camera.position.set(
      this.previewHeadOffset.x,
      this.previewHeadOffset.y - this.previewRecoil * 0.012,
      this.previewRecoil * 0.032
    );

    for (const side of ['left', 'right'] as HandSide[]) {
      const sign = side === 'left' ? -1 : 1;
      this.previewPunchAnim[side] = Math.max(0, this.previewPunchAnim[side] - dt * 5.2);
      const punch = Math.sin(this.previewPunchAnim[side] * Math.PI);
      const g = this.gloves[side];
      g.position.set(
        this.previewHeadOffset.x + sign * (0.2 - punch * 0.07),
        this.previewHeadOffset.y - 0.16 + punch * 0.11,
        -0.42 - punch * 0.42
      );
      g.rotation.set(0.18 - punch * 0.22, -sign * (0.14 - punch * 0.12), -sign * 0.08);
    }

    this.hudAlertTimer = Math.max(0, this.hudAlertTimer - dt);
    this.hudGoldTimer = Math.max(0, this.hudGoldTimer - dt);

    if (this.gameState === 'playing') {
      this.roundElapsedSec += dt;
      this.updateCombatSpawning(dt);
      this.updatePadsAndLines(dt, this.camera.position, false);
    }
    this.updateSparks(dt);

    this.snapshotThrottle -= dt;
    if (this.snapshotThrottle <= 0) {
      this.snapshotThrottle = 0.08;
      this.emitSnapshot();
    }
  }

  private stepXR(dt: number, xrFrame?: XRFrame): void {
    const xrCam = this.renderer.xr.getCamera();
    xrCam.getWorldPosition(this._headPos);

    if (xrFrame) {
      const refSpace = this.renderer.xr.getReferenceSpace();
      this.spatial.updateFromXRFrame(xrFrame, refSpace, this._headPos, this.forwardDir, dt);
    }

    let hudNeedsRefresh = false;
    if (this.hudAlertTimer > 0) {
      this.hudAlertTimer = Math.max(0, this.hudAlertTimer - dt);
      if (this.hudAlertTimer === 0) hudNeedsRefresh = true;
    }
    if (this.hudGoldTimer > 0) {
      this.hudGoldTimer = Math.max(0, this.hudGoldTimer - dt);
      if (this.hudGoldTimer === 0) hudNeedsRefresh = true;
    }
    if (hudNeedsRefresh) this.updateHUD();

    this.handState.left.active = false;
    this.handState.right.active = false;
    for (const slot of this.slots) this.updateGloveFromHand(slot, dt);
    // Reset velocity tracking anchor on lost hands so re-acquisition never triggers a spike
    if (!this.handState.left.active) {
      this.handState.left.hasPrev = false;
      this.handState.left.vel.set(0, 0, 0);
    }
    if (!this.handState.right.active) {
      this.handState.right.hasPrev = false;
      this.handState.right.vel.set(0, 0, 0);
    }

    if (this.gameState === 'idle') {
      this.lockTimer -= dt;
      if (this.lockTimer <= 0) this.enterLobby(xrCam, false);
    } else if (this.gameState === 'lobby') {
      this.checkGloveTap(dt);
      if (
        this.checkPanelHit(this.startPadBtn, dt, () => {
          this.spawnRestrainedImpact(this.startPadBtn.group.position, this.mats.goldSparkMat, 7);
          this.beginCountdown(xrCam);
        })
      ) {
        return;
      }

      this.checkPanelHit(this.stancePadBtn, dt, () => {
        this.stance = this.stance === 'orthodox' ? 'southpaw' : 'orthodox';
        this.refreshLobbyVisuals();
        this.audio.playLeatherSmash(1.1, false, 'jab');
        this.updateHUD(`STANCE: ${this.stance.toUpperCase()}`);
      });

      this.checkPanelHit(this.roundPadBtn, dt, () => {
        this.currentRoundIdx = (this.currentRoundIdx + 1) % ROUND_MODES.length;
        this.refreshLobbyVisuals();
        this.audio.playLeatherSmash(1.1, false, 'jab');
        this.updateHUD(
          this.isEndlessMode()
            ? 'ENDLESS  |  L1 MEDIUM -> PRO'
            : `ROUND MODE: ${ROUND_MODES[this.currentRoundIdx].label}`
        );
      });

      this.checkPanelHit(this.spatialPadBtn, dt, () => {
        this.cycleSpatialMode();
        const meta = this.getSpatialModeMeta(this.calib.spatialMode);
        this.updateHUD(`SPATIAL MAPPING: ${meta.label.toUpperCase()}`);
      });

      if (
        this.checkPanelHit(this.lobbyFitBtn, dt, () => {
          this.audio.playLeatherSmash(1.0, false, 'jab');
          this.enterCalibrate(xrCam, 'lobby');
        })
      ) {
        return;
      }

      if (this.checkPanelHit(this.lobbyQuitBtn, dt, () => this.quitXR())) return;

      for (let i = 0; i < this.speedPadBtns.length; i++) {
        this.checkPanelHit(this.speedPadBtns[i], dt, () => {
          this.setSpeedPreset(i);
          this.audio.playLeatherSmash(1.2, false, 'cross');
          this.updateHUD(
            `PACE: ${SPEED_PRESETS[i].name} (${this.timedSpeedMult.toFixed(2)}x)`
          );
        });
      }
    } else if (this.gameState === 'paused') {
      this.checkGloveTap(dt);
      if (
        this.checkPanelHit(this.pauseResumeBtn, dt, () => {
          this.audio.playLeatherSmash(1.1, false, 'jab');
          this.resumeFromPause(xrCam);
        })
      ) {
        return;
      }
      if (
        this.checkPanelHit(this.pauseRestartBtn, dt, () => {
          this.spawnRestrainedImpact(
            this.pauseRestartBtn.group.position,
            this.mats.goldSparkMat,
            6
          );
          this.beginCountdown(xrCam);
        })
      ) {
        return;
      }
      if (
        this.checkPanelHit(this.pauseLobbyBtn, dt, () => {
          this.audio.playLeatherSmash(1.0, false, 'jab');
          this.enterLobby(xrCam, true, false);
        })
      ) {
        return;
      }
      this.checkPanelHit(this.pauseSpatialBtn, dt, () => {
        this.cycleSpatialMode();
        const meta = this.getSpatialModeMeta(this.calib.spatialMode);
        this.updateHUD(`SPATIAL MAPPING: ${meta.label.toUpperCase()}`);
      });
      if (
        this.checkPanelHit(this.pauseFitBtn, dt, () => {
          this.audio.playLeatherSmash(1.0, false, 'jab');
          this.enterCalibrate(xrCam, 'paused');
        })
      ) {
        return;
      }
      if (this.checkPanelHit(this.pauseQuitBtn, dt, () => this.quitXR())) return;
    } else if (this.gameState === 'calibrate') {
      const nudge = (fn: () => void) => {
        fn();
        saveCalib(this.calib);
        this.audio.playLeatherSmash(0.95, false, 'jab');
        this.refreshCalibVisuals();
      };
      const modes: AlignMode[] = ['native', 'wrist', 'palm'];

      this.checkPanelHit(this.calModeBtn, dt, () =>
        nudge(() => {
          const idx = modes.indexOf(this.calib.alignMode);
          this.calib.alignMode = modes[(idx + 1) % modes.length];
        })
      );
      this.checkPanelHit(this.calDotsBtn, dt, () =>
        nudge(() => {
          this.calib.showJointDots = !this.calib.showJointDots;
        })
      );
      this.checkPanelHit(this.calYawDec, dt, () =>
        nudge(() => {
          this.calib.gloveYawDeg = Math.max(-48, this.calib.gloveYawDeg - 6);
        })
      );
      this.checkPanelHit(this.calYawInc, dt, () =>
        nudge(() => {
          this.calib.gloveYawDeg = Math.min(48, this.calib.gloveYawDeg + 6);
        })
      );
      this.checkPanelHit(this.calPitchDec, dt, () =>
        nudge(() => {
          this.calib.glovePitchDeg = Math.max(-48, this.calib.glovePitchDeg - 6);
        })
      );
      this.checkPanelHit(this.calPitchInc, dt, () =>
        nudge(() => {
          this.calib.glovePitchDeg = Math.min(48, this.calib.glovePitchDeg + 6);
        })
      );
      this.checkPanelHit(this.calRollDec, dt, () =>
        nudge(() => {
          this.calib.gloveRollDeg = Math.max(-48, this.calib.gloveRollDeg - 6);
        })
      );
      this.checkPanelHit(this.calRollInc, dt, () =>
        nudge(() => {
          this.calib.gloveRollDeg = Math.min(48, this.calib.gloveRollDeg + 6);
        })
      );
      this.checkPanelHit(this.calDepthDec, dt, () =>
        nudge(() => {
          this.calib.gloveForwardOffset = Math.min(
            0.08,
            +(this.calib.gloveForwardOffset + 0.01).toFixed(3)
          );
        })
      );
      this.checkPanelHit(this.calDepthInc, dt, () =>
        nudge(() => {
          this.calib.gloveForwardOffset = Math.max(
            -0.08,
            +(this.calib.gloveForwardOffset - 0.01).toFixed(3)
          );
        })
      );
      this.checkPanelHit(this.calUpDec, dt, () =>
        nudge(() => {
          this.calib.gloveDorsalOffset = Math.max(
            -0.06,
            +(this.calib.gloveDorsalOffset - 0.01).toFixed(3)
          );
        })
      );
      this.checkPanelHit(this.calUpInc, dt, () =>
        nudge(() => {
          this.calib.gloveDorsalOffset = Math.min(
            0.06,
            +(this.calib.gloveDorsalOffset + 0.01).toFixed(3)
          );
        })
      );
      this.checkPanelHit(this.calSizeDec, dt, () =>
        nudge(() => {
          this.calib.gloveScale = Math.max(0.45, +(this.calib.gloveScale - 0.04).toFixed(2));
        })
      );
      this.checkPanelHit(this.calSizeInc, dt, () =>
        nudge(() => {
          this.calib.gloveScale = Math.min(0.85, +(this.calib.gloveScale + 0.04).toFixed(2));
        })
      );
      this.checkPanelHit(this.calResetBtn, dt, () =>
        nudge(() => {
          this.calib = { ...DEFAULT_CALIB };
        })
      );

      if (
        this.checkPanelHit(this.calDoneBtn, dt, () => {
          saveCalib(this.calib);
          this.audio.playLeatherSmash(1.1, true, 'cross');
          if (this.calibReturnState === 'paused') this.enterPause(xrCam);
          else this.enterLobby(xrCam, false);
        })
      ) {
        return;
      }
    } else if (this.gameState === 'countdown') {
      this.checkGloveTap(dt);
      if (
        this.checkPanelHit(this.stopPadBtn, dt, () => {
          this.audio.playLeatherSmash(1.0, false, 'jab');
          this.enterLobby(xrCam, false);
        })
      ) {
        return;
      }

      this.countdownRemaining -= dt;
      const sec = Math.ceil(this.countdownRemaining);
      if (sec < this.lastCountdownInt && sec >= 1) {
        this.lastCountdownInt = sec;
        this.countdownPop = 1.0;
        this.audio.playCountdownTick(sec);
        if (sec <= 3) this.updateHUD(`GET READY  |  ${sec}...`);
      }

      this.countdownPop = Math.max(0, this.countdownPop - dt * 4.5);
      this.countdownMesh.scale.setScalar(1.0 + 0.16 * (this.countdownPop * this.countdownPop));

      if (this.countdownRemaining <= 0) {
        this.startLiveRound(xrCam);
      } else {
        const sub = sec <= 3 ? 'GUARD UP' : 'PREPARE';
        this.drawCountdownDial(
          `${sec}`,
          sub,
          Math.max(0, this.countdownRemaining / 10.0),
          sec <= 3
        );
      }
    } else if (this.gameState === 'playing') {
      if (
        this.checkPanelHit(this.stopPadBtn, dt, () => {
          this.audio.playLeatherSmash(1.0, false, 'jab');
          this.enterPause(xrCam);
        })
      ) {
        return;
      }

      if (this.resumeTimer > 0) {
        this.resumeTimer -= dt;
        const rSec = Math.ceil(this.resumeTimer);
        if (rSec < this.lastResumeInt && rSec >= 1) {
          this.lastResumeInt = rSec;
          this.countdownPop = 1.0;
          this.audio.playCountdownTick(rSec);
        }
        this.countdownPop = Math.max(0, this.countdownPop - dt * 4.5);
        this.countdownMesh.scale.setScalar(1.0 + 0.15 * (this.countdownPop * this.countdownPop));
        if (this.resumeTimer <= 0) {
          this.countdownMesh.visible = false;
          this.countdownMesh.scale.setScalar(1.0);
          this.audio.playSingleRingBell();
          this.updateHUD('BOX!');
        } else {
          this.drawCountdownDial(`${rSec}`, 'RESUMING', Math.max(0, this.resumeTimer / 3.0), true);
        }
        return;
      }

      if (this.fightBannerTimer > 0) {
        this.fightBannerTimer -= dt;
        if (this.fightBannerTimer < 0.25) {
          this.countdownMesh.scale.setScalar(Math.max(0.01, this.fightBannerTimer / 0.25));
        }
        if (this.fightBannerTimer <= 0) {
          this.countdownMesh.visible = false;
          this.countdownMesh.scale.setScalar(1.0);
        }
      }

      this.updateCombatSpawning(dt);
      this.updatePadsAndLines(dt, this._headPos, true);
    }

    this.updateSparks(dt);
  }

  private onResize(): void {
    const width = Math.max(1, this.mount.clientWidth || window.innerWidth);
    const height = Math.max(1, this.mount.clientHeight || window.innerHeight);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopNonXrLoop();
    this.renderer.setAnimationLoop(null);
    this.timer.dispose();

    if (this.activeSession) {
      if (this.activeSessionEndHandler) {
        this.activeSession.removeEventListener('end', this.activeSessionEndHandler);
        this.activeSessionEndHandler = null;
      }
      this.activeSession.end().catch(() => {});
      this.activeSession = null;
    }

    window.removeEventListener('resize', this.handleResizeBound);
    window.removeEventListener('keydown', this.handleKeyDownBound);
    window.removeEventListener('keyup', this.handleKeyUpBound);
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDownBound);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLostBound);
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleContextRestoredBound
    );

    this.clearArena();
    this.sparks.forEach((s) => this.scene.remove(s.mesh));
    this.sparks.length = 0;

    // Collect shared library assets so recursive disposal never double-disposes them
    const sharedGeos = new Set<THREE.BufferGeometry>([
      this.geos.gloveBodyGeo,
      this.geos.mittBodyGeo,
      this.geos.mittPipingGeo,
      this.geos.mittInnerStitchGeo,
      this.geos.mittDotGeo,
      this.geos.mittDotStitchGeo,
      this.geos.mittHoodGeo,
      this.geos.mittFingerRibGeo,
      this.geos.mittWristStrapGeo,
      this.geos.sparkGeo,
      this.geos.dodgeCapGeo,
      this.geos.dodgeOuterUnitGeo,
      this.geos.dodgeCoreUnitGeo,
    ]);
    const sharedMats = new Set<THREE.Material>([
      this.mats.leftLeatherMat,
      this.mats.rightLeatherMat,
      this.mats.charcoalLeatherMat,
      this.mats.palmMeshMat,
      this.mats.strapDarkMat,
      this.mats.pipingStitchMat,
      this.mats.threadStitchMat,
      this.mats.hardwareMetalMat,
      this.mats.leftDotMat,
      this.mats.rightDotMat,
      this.mats.leftPipingMat,
      this.mats.rightPipingMat,
      this.mats.crossoverPipingMat,
      this.mats.sweetPipingMat,
      this.mats.hitFlashMat,
      this.mats.leftSparkMat,
      this.mats.rightSparkMat,
      this.mats.goldSparkMat,
      this.mats.cuffLabelMat,
      this.mats.lineCoreMat,
      this.mats.lineOuterMat,
      this.mats.emitterMat,
    ]);

    disposeObject3D(this.gloves.left, sharedGeos, sharedMats);
    disposeObject3D(this.gloves.right, sharedGeos, sharedMats);
    disposeObject3D(this.showcaseGroup, sharedGeos, sharedMats);
    disposeObject3D(this.spatialFloorRing, sharedGeos, sharedMats);

    for (const side of ['left', 'right'] as HandSide[]) {
      Object.values(this.debugDots[side]).forEach((m) => {
        (m.material as THREE.Material).dispose();
      });
      this.debugBoneLines[side].forEach((line) => {
        line.geometry.dispose();
      });
    }
    this.debugDotGeo?.dispose();
    this.boneLineMat?.dispose();

    this.allPanels.forEach((p) => p.dispose());
    this.spatial.dispose();
    this.audio.dispose();
    this.hudTex.dispose();
    this.cdTex.dispose();
    this.hudMesh.geometry.dispose();
    (this.hudMesh.material as THREE.Material).dispose();
    this.countdownMesh.geometry.dispose();
    (this.countdownMesh.material as THREE.Material).dispose();

    this.mats.dispose();
    this.geos.dispose();
    this.renderer.dispose();

    if (this.renderer.domElement.parentElement === this.mount) {
      this.mount.removeChild(this.renderer.domElement);
    }
  }
}
