import type {
  ActiveDifficulty,
  CalibrationConfig,
  DodgeBarSpec,
  DodgeWaveFormation,
  Drill,
  EndlessLevel,
  HandSide,
  PunchSpec,
  RoundMode,
  SpatialMode,
  SpeedPreset,
  Stance,
} from './types';

export const CALIB_STORAGE_KEY = 'tg_calib_v12';

export const DEFAULT_CALIB: CalibrationConfig = {
  alignMode: 'native',
  showJointDots: false,
  spatialMode: 'occlusion-wireframe',
  clampToWalls: true,
  gloveScale: 0.58,
  gloveForwardOffset: -0.008,
  gloveDorsalOffset: 0.0,
  glovePitchDeg: 0,
  gloveYawDeg: 0,
  gloveRollDeg: 0,
};

export const SPATIAL_MODES: { id: SpatialMode; label: string; short: string; desc: string }[] = [
  {
    id: 'occlusion-wireframe',
    label: 'Occlusion + Mesh',
    short: 'OCC + GRID',
    desc: 'Walls hide far targets with subtle room wireframe',
  },
  {
    id: 'wireframe',
    label: 'Mesh Wireframe',
    short: 'WIREFRAME',
    desc: 'Visible room scan mesh for boundary awareness',
  },
  {
    id: 'occlusion',
    label: 'Depth Occlusion',
    short: 'OCCLUSION',
    desc: 'Invisible real-world depth mask only',
  },
  {
    id: 'off',
    label: 'Off',
    short: 'OFF',
    desc: 'Disable spatial room mesh rendering',
  },
];

export const ALIGN_MODES: { id: CalibrationConfig['alignMode']; label: string; desc: string }[] = [
  { id: 'native', label: 'Native', desc: 'Direct middle metacarpal anchor' },
  { id: 'wrist', label: 'Wrist', desc: 'Anchored to wrist joint offset forward' },
  { id: 'palm', label: 'Palm Basis', desc: '4-joint rigid plane for closed fists' },
];

export function loadCalib(): CalibrationConfig {
  try {
    const raw = localStorage.getItem(CALIB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CalibrationConfig>;
      return { ...DEFAULT_CALIB, ...parsed };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_CALIB };
}

export function saveCalib(calib: CalibrationConfig): void {
  try {
    localStorage.setItem(CALIB_STORAGE_KEY, JSON.stringify(calib));
  } catch {
    // ignore storage errors
  }
}

export const PHYSICS = {
  mittBaseSpeed: 2.75,
  dodgeBaseSpeed: 4.50,
  mittSpawnDist: 3.45,
  dodgeSpawnDist: 4.55,
  minSafeSpawnDist: 1.65,
  wallSafetyBuffer: 0.35,
  hitboxRadius: 0.21,
  bullseyeRadius: 0.088,
  minPunchSpeed: 0.72,
};

export const SPEED_PRESETS: SpeedPreset[] = [
  { name: 'WARM-UP', short: '0.75x', mult: 0.75 },
  { name: 'STANDARD', short: '1.00x', mult: 1.00 },
  { name: 'FIGHT PACE', short: '1.30x', mult: 1.30 },
  { name: 'PRO', short: '1.60x', mult: 1.60 },
];

export const ROUND_MODES: RoundMode[] = [
  { label: 'ENDLESS', sec: 0 },
  { label: '2 MIN', sec: 120 },
  { label: '3 MIN', sec: 180 },
];

export const ENDLESS_LEVELS: EndlessLevel[] = [
  { lvl: 1, name: 'MEDIUM', mult: 1.00, hits: 0, diagChance: 0.18, crossChance: 0.06, multiDodge: 0.24 },
  { lvl: 2, name: 'SHARP', mult: 1.09, hits: 12, diagChance: 0.26, crossChance: 0.10, multiDodge: 0.32 },
  { lvl: 3, name: 'TEMPO', mult: 1.18, hits: 26, diagChance: 0.34, crossChance: 0.15, multiDodge: 0.40 },
  { lvl: 4, name: 'FAST', mult: 1.28, hits: 44, diagChance: 0.42, crossChance: 0.20, multiDodge: 0.48 },
  { lvl: 5, name: 'CONTENDER', mult: 1.38, hits: 65, diagChance: 0.48, crossChance: 0.24, multiDodge: 0.56 },
  { lvl: 6, name: 'FIGHT PACE', mult: 1.48, hits: 90, diagChance: 0.54, crossChance: 0.28, multiDodge: 0.64 },
  { lvl: 7, name: 'PRO', mult: 1.60, hits: 120, diagChance: 0.60, crossChance: 0.32, multiDodge: 0.72 },
  { lvl: 8, name: 'CHAMPION', mult: 1.72, hits: 155, diagChance: 0.65, crossChance: 0.36, multiDodge: 0.80 },
];

export function computeEndlessLevel(hits: number): number {
  let lvl = 1;
  for (const entry of ENDLESS_LEVELS) {
    if (hits >= entry.hits) lvl = entry.lvl;
  }
  return lvl;
}

export function getEndlessProgress01(hits: number, endlessLevel: number): number {
  const idx = Math.min(ENDLESS_LEVELS.length - 1, Math.max(0, endlessLevel - 1));
  if (idx >= ENDLESS_LEVELS.length - 1) return 1.0;
  const startHits = ENDLESS_LEVELS[idx].hits;
  const nextHits = ENDLESS_LEVELS[idx + 1].hits;
  return Math.max(0, Math.min(1, (hits - startHits) / Math.max(1, nextHits - startHits)));
}

export function getActiveDifficulty(
  isEndless: boolean,
  endlessLevel: number,
  timedSpeedMult: number,
  currentPresetIdx: number
): ActiveDifficulty {
  if (isEndless) {
    return ENDLESS_LEVELS[Math.min(ENDLESS_LEVELS.length - 1, Math.max(0, endlessLevel - 1))];
  }
  const t = Math.max(0, Math.min(1, (timedSpeedMult - 0.75) / 0.85));
  return {
    lvl: 0,
    name: SPEED_PRESETS[currentPresetIdx] ? SPEED_PRESETS[currentPresetIdx].name : 'CUSTOM',
    mult: timedSpeedMult,
    diagChance: 0.22 + t * 0.36,
    crossChance: 0.08 + t * 0.24,
    multiDodge: 0.26 + t * 0.44,
  };
}

export function getBestKey(roundIdx: number, timedSpeedMult: number): string {
  const mode = ROUND_MODES[roundIdx];
  return mode.sec === 0
    ? 'tg_best_v12_ENDLESS'
    : `tg_best_v12_${mode.sec}_${Math.round(timedSpeedMult * 100)}`;
}

export function loadPersonalBest(roundIdx: number, timedSpeedMult: number): number {
  try {
    return Number(localStorage.getItem(getBestKey(roundIdx, timedSpeedMult)) || 0);
  } catch {
    return 0;
  }
}

export function savePersonalBest(roundIdx: number, timedSpeedMult: number, val: number): boolean {
  try {
    const prev = loadPersonalBest(roundIdx, timedSpeedMult);
    if (val > prev) {
      localStorage.setItem(getBestKey(roundIdx, timedSpeedMult), String(val));
      return true;
    }
  } catch {
    // ignore storage errors
  }
  return false;
}

export const DRILLS: Drill[] = [
  { name: '1 - 2', steps: [{ p: '1', d: 0.46 }, { p: '2', d: 0.96 }] },
  { name: '1 - 1 - 2', steps: [{ p: '1', d: 0.36 }, { p: '1', d: 0.42 }, { p: '2', d: 0.98 }] },
  { name: '1 - 2 - 3', steps: [{ p: '1', d: 0.44 }, { p: '2', d: 0.44 }, { p: '3', d: 1.02 }] },
  { name: '1 - 2 - 3 - 2', steps: [{ p: '1', d: 0.42 }, { p: '2', d: 0.42 }, { p: '3', d: 0.46 }, { p: '2', d: 1.02 }] },
  { name: '2 - 3 - 2', steps: [{ p: '2', d: 0.44 }, { p: '3', d: 0.44 }, { p: '2', d: 0.98 }] },
  { name: '1 - 2 - 5 - 2', steps: [{ p: '1', d: 0.42 }, { p: '2', d: 0.44 }, { p: '5', d: 0.48 }, { p: '2', d: 1.02 }] },
  { name: '1 - 6 - 3 - 2', steps: [{ p: '1', d: 0.44 }, { p: '6', d: 0.48 }, { p: '3', d: 0.44 }, { p: '2', d: 1.02 }] },
  { name: '1 - 2 - 3b - 3', steps: [{ p: '1', d: 0.44 }, { p: '2', d: 0.44 }, { p: '3b', d: 0.50 }, { p: '3', d: 1.02 }] },
  { name: '1 - 2  SLIP  2 - 3', steps: [{ p: '1', d: 0.44 }, { p: '2', d: 0.56 }, { dodge: 'slip', d: 0.92 }, { p: '2', d: 0.44 }, { p: '3', d: 1.02 }] },
  { name: '1 - 2 - 3  ROLL  3 - 2', steps: [{ p: '1', d: 0.42 }, { p: '2', d: 0.44 }, { p: '3', d: 0.58 }, { dodge: 'roll', d: 0.94 }, { p: '3', d: 0.44 }, { p: '2', d: 1.02 }] },
  { name: '1 - 2 - 1 - 2 - 1 - 2', steps: [{ p: '1', d: 0.34 }, { p: '2', d: 0.34 }, { p: '1', d: 0.34 }, { p: '2', d: 0.34 }, { p: '1', d: 0.34 }, { p: '2', d: 1.05 }] },
  { name: '1 - 2 - 4d - 3d', steps: [{ p: '1', d: 0.42 }, { p: '2', d: 0.44 }, { p: '4d', d: 0.50 }, { p: '3d', d: 1.04 }] },
  { name: '1b - 2 - 3 - 4', steps: [{ p: '1b', d: 0.48 }, { p: '2', d: 0.44 }, { p: '3', d: 0.46 }, { p: '4', d: 1.04 }] },
];

export function resolvePunchSpec(code: string, stance: Stance, diff: ActiveDifficulty): PunchSpec {
  const lead: HandSide = stance === 'orthodox' ? 'left' : 'right';
  const rear: HandSide = stance === 'orthodox' ? 'right' : 'left';
  const isLead = code.startsWith('1') || code.startsWith('3') || code.startsWith('5');
  const side: HandSide = isLead ? lead : rear;
  const baseS = side === 'left' ? -1 : 1;

  const isBody = code.includes('b');
  const isCrossover = !isBody && Math.random() < diff.crossChance;
  const s = isCrossover ? -baseS : baseS;
  const useDiag = code.endsWith('d') || (!isBody && Math.random() < diff.diagChance);
  const baseCode = code.replace('d', '');

  let spec: PunchSpec;
  switch (baseCode) {
    case '1':
      spec = {
        side,
        style: isCrossover ? 'CROSSOVER JAB' : useDiag ? 'DIAG JAB' : 'JAB',
        shotKind: 'jab',
        x: s * (isCrossover ? 0.14 : 0.11),
        y: -0.06,
        rotY: s * 0.16,
        rotX: 0.04,
        rotZ: useDiag ? s * 0.48 : 0,
        isCrossover,
      };
      break;
    case '2':
      spec = {
        side,
        style: isCrossover ? 'CROSSOVER 2' : useDiag ? 'DIAG CROSS' : 'CROSS',
        shotKind: 'cross',
        x: s * (isCrossover ? 0.15 : 0.12),
        y: -0.07,
        rotY: s * 0.08,
        rotX: 0.04,
        rotZ: useDiag ? -s * 0.50 : 0,
        isCrossover,
      };
      break;
    case '1b':
      spec = {
        side,
        style: 'BODY JAB',
        shotKind: 'body',
        x: s * 0.10,
        y: -0.34,
        rotY: s * 0.12,
        rotX: -0.14,
        rotZ: useDiag ? s * 0.35 : 0,
        isCrossover,
      };
      break;
    case '2b':
      spec = {
        side,
        style: 'BODY CROSS',
        shotKind: 'body',
        x: s * 0.12,
        y: -0.34,
        rotY: s * 0.08,
        rotX: -0.16,
        rotZ: useDiag ? -s * 0.35 : 0,
        isCrossover,
      };
      break;
    case '3':
    case '4':
      spec = {
        side,
        style: useDiag ? 'DIAG HOOK' : isLead ? 'LEAD HOOK' : 'REAR HOOK',
        shotKind: 'hook',
        x: s * (isCrossover ? 0.21 : 0.24),
        y: useDiag ? -0.03 : -0.06,
        rotY: s * (isCrossover ? 0.55 : 1.18),
        rotX: useDiag ? 0.28 : 0.04,
        rotZ: useDiag ? -s * 0.62 : -s * 0.10,
        isCrossover,
      };
      break;
    case '3b':
    case '4b':
      spec = {
        side,
        style: 'BODY HOOK',
        shotKind: 'body',
        x: s * 0.23,
        y: -0.33,
        rotY: s * 1.12,
        rotX: -0.06,
        rotZ: -s * 0.26,
        isCrossover,
      };
      break;
    case '5':
    case '6':
      spec = {
        side,
        style: useDiag ? 'DIAG UPPER' : 'UPPERCUT',
        shotKind: 'upper',
        x: s * 0.11,
        y: -0.23,
        rotY: s * (useDiag ? 0.48 : 0.12),
        rotX: useDiag ? 0.72 : 0.96,
        rotZ: useDiag ? -s * 0.45 : 0,
        isCrossover,
      };
      break;
    default:
      spec = {
        side,
        style: 'STRIKE',
        shotKind: 'cross',
        x: s * 0.12,
        y: -0.07,
        rotY: s * 0.08,
        rotX: 0,
        rotZ: 0,
        isCrossover,
      };
  }

  if (isCrossover) {
    spec.rotY = baseS * 0.28;
    if (!spec.style.includes('CROSSOVER')) spec.style = `X-OVER ${spec.style}`;
  }
  return spec;
}

export const DODGE_SINGLES: {
  roll: Array<DodgeBarSpec & { label: string }>;
  slip: Array<DodgeBarSpec & { label: string }>;
} = {
  roll: [
    { label: 'DUCK / ROLL', tilt: 0.00, xOff: 0.00, yOff: -0.09, len: 1.50 },
    { label: 'ROLL RIGHT', tilt: 0.56, xOff: -0.08, yOff: -0.10, len: 1.48 },
    { label: 'ROLL LEFT', tilt: -0.56, xOff: 0.08, yOff: -0.10, len: 1.48 },
  ],
  slip: [
    { label: 'SLIP RIGHT', tilt: 1.57, xOff: -0.14, yOff: -0.14, len: 1.15 },
    { label: 'SLIP LEFT', tilt: 1.57, xOff: 0.14, yOff: -0.14, len: 1.15 },
    { label: 'WEAVE RIGHT', tilt: 0.96, xOff: -0.11, yOff: -0.12, len: 1.38 },
    { label: 'WEAVE LEFT', tilt: -0.96, xOff: 0.11, yOff: -0.12, len: 1.38 },
  ],
};

export const DODGE_MULTI_SIMULTANEOUS: DodgeWaveFormation[] = [
  {
    label: 'DOUBLE L-RIGHT  |  DUCK & SLIP',
    bars: [
      { tilt: 0.00, xOff: 0.00, yOff: -0.08, len: 1.50 },
      { tilt: 1.57, xOff: -0.25, yOff: -0.18, len: 1.15 },
    ],
  },
  {
    label: 'DOUBLE L-LEFT  |  DUCK & SLIP',
    bars: [
      { tilt: 0.00, xOff: 0.00, yOff: -0.08, len: 1.50 },
      { tilt: 1.57, xOff: 0.25, yOff: -0.18, len: 1.15 },
    ],
  },
  {
    label: 'DOUBLE X-CHEVRON  |  DUCK LOW',
    bars: [
      { tilt: 0.48, xOff: -0.10, yOff: -0.04, len: 1.42 },
      { tilt: -0.48, xOff: 0.10, yOff: -0.04, len: 1.42 },
    ],
  },
  {
    label: 'TWIN RAILS  |  HOLD CENTER',
    bars: [
      { tilt: 1.57, xOff: -0.28, yOff: -0.12, len: 1.25 },
      { tilt: 1.57, xOff: 0.28, yOff: -0.12, len: 1.25 },
    ],
  },
  {
    label: 'TRIPLE PORTAL  |  DUCK CENTER',
    bars: [
      { tilt: 0.00, xOff: 0.00, yOff: -0.05, len: 1.45 },
      { tilt: 1.57, xOff: -0.32, yOff: -0.16, len: 1.20 },
      { tilt: 1.57, xOff: 0.32, yOff: -0.16, len: 1.20 },
    ],
  },
  {
    label: 'TRIPLE V-CAGE  |  CROUCH LOW',
    bars: [
      { tilt: 0.00, xOff: 0.00, yOff: -0.05, len: 1.50 },
      { tilt: 1.08, xOff: -0.34, yOff: -0.16, len: 1.20 },
      { tilt: -1.08, xOff: 0.34, yOff: -0.16, len: 1.20 },
    ],
  },
];

export const DODGE_MULTI_STAGGERED: DodgeWaveFormation[] = [
  {
    label: 'DOUBLE WAVE  |  SLIP R -> L',
    bars: [
      { tilt: 1.57, xOff: -0.14, yOff: -0.14, len: 1.15, zGap: 0.0 },
      { tilt: 1.57, xOff: 0.14, yOff: -0.14, len: 1.15, zGap: 1.95 },
    ],
  },
  {
    label: 'DOUBLE WAVE  |  WEAVE -> ROLL',
    bars: [
      { tilt: 0.56, xOff: -0.08, yOff: -0.10, len: 1.46, zGap: 0.0 },
      { tilt: -0.56, xOff: 0.08, yOff: -0.10, len: 1.46, zGap: 2.05 },
    ],
  },
  {
    label: 'TRIPLE WAVE  |  SLIP R-L-DUCK',
    bars: [
      { tilt: 1.57, xOff: -0.15, yOff: -0.14, len: 1.15, zGap: 0.0 },
      { tilt: 1.57, xOff: 0.15, yOff: -0.14, len: 1.15, zGap: 1.85 },
      { tilt: 0.00, xOff: 0.00, yOff: -0.09, len: 1.50, zGap: 3.70 },
    ],
  },
  {
    label: 'TRIPLE WAVE  |  DIAG MATRIX',
    bars: [
      { tilt: 0.65, xOff: -0.08, yOff: -0.10, len: 1.45, zGap: 0.0 },
      { tilt: -0.65, xOff: 0.08, yOff: -0.10, len: 1.45, zGap: 1.95 },
      { tilt: 0.00, xOff: 0.00, yOff: -0.09, len: 1.50, zGap: 3.85 },
    ],
  },
];

export const DEBUG_JOINT_DEFS = [
  { key: 'wrist', color: 0xf5c842 },
  { key: 'index-finger-metacarpal', color: 0x3b8eff },
  { key: 'middle-finger-metacarpal', color: 0xffffff },
  { key: 'pinky-finger-metacarpal', color: 0xff4444 },
  { key: 'middle-finger-phalanx-proximal', color: 0x33dd77 },
] as const;

export const HAND_BONE_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ['wrist', 'index-finger-metacarpal'],
  ['wrist', 'middle-finger-metacarpal'],
  ['wrist', 'pinky-finger-metacarpal'],
  ['index-finger-metacarpal', 'middle-finger-metacarpal'],
  ['middle-finger-metacarpal', 'pinky-finger-metacarpal'],
  ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal'],
];

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}
