import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Eye,
  Glasses,
  Hand,
  Layers,
  Pause,
  Play,
  RotateCcw,
  Square,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ALIGN_MODES,
  DEFAULT_CALIB,
  ENDLESS_LEVELS,
  ROUND_MODES,
  SPATIAL_MODES,
  SPEED_PRESETS,
  formatClock,
} from './game/config';
import { TitaniumGlovesEngine } from './game/engine';
import type { EngineSnapshot } from './game/types';

const INITIAL_SNAPSHOT: EngineSnapshot = {
  inXR: false,
  xrLaunching: false,
  previewActive: false,
  gameState: 'idle',
  stance: 'orthodox',
  currentRoundIdx: 0,
  currentPresetIdx: 1,
  timedSpeedMult: 1.0,
  personalBest: 0,
  muted: false,
  calib: { ...DEFAULT_CALIB },
  xrSupport: {
    checked: false,
    available: false,
    arSupported: false,
    vrSupported: false,
    message: 'Checking HoloLens 2 WebXR support...',
  },
  spatial: {
    meshCount: 0,
    planeCount: 0,
    wallDistance: null,
    floorDetected: false,
    spawnClampedDist: 3.45,
    activeMode: DEFAULT_CALIB.spatialMode,
  },
  previewStats: {
    score: 0,
    streak: 0,
    bestStreak: 0,
    dodges: 0,
    level: 1,
    levelName: 'MEDIUM',
    hits: 0,
    misses: 0,
    roundRemaining: 0,
    callout: '',
  },
  roundSummary: null,
  webglError: null,
  statusMessage: 'Checking HoloLens 2 WebXR support...',
};

type DockTab = 'session' | 'spatial';

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<TitaniumGlovesEngine | null>(null);
  const [snap, setSnap] = useState<EngineSnapshot>(INITIAL_SNAPSHOT);
  const [dockOpen, setDockOpen] = useState(true);
  const [dockTab, setDockTab] = useState<DockTab>('session');

  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;
    const engine = new TitaniumGlovesEngine(mount, (next) => setSnap(next));
    engineRef.current = engine;
    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement) return;
      if (e.key.toLowerCase() === 'h' && !snap.inXR && !snap.previewActive) {
        setDockOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [snap.inXR, snap.previewActive]);

  const isEndless = ROUND_MODES[snap.currentRoundIdx]?.sec === 0;
  const activeModeHint = isEndless
    ? `Starts ${ENDLESS_LEVELS[0].name} (1.00x) to Champion`
    : `${ROUND_MODES[snap.currentRoundIdx].label} timed round`;

  const spatialMeta =
    SPATIAL_MODES.find((m) => m.id === snap.calib.spatialMode) || SPATIAL_MODES[0];

  const totalSwings = snap.previewStats.hits + snap.previewStats.misses;
  const liveAccuracy =
    totalSwings > 0 ? Math.round((snap.previewStats.hits / totalSwings) * 100) : 100;
  const isPaused = snap.previewActive && snap.gameState === 'paused';

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#090b0e] text-[#e6e9ef] select-none">
      {/* Isolated Full-Viewport WebGL / WebXR Canvas */}
      <div
        ref={canvasMountRef}
        className="tg-canvas-mount absolute inset-0 h-full w-full"
        aria-label="Titanium Gloves 3D Mixed Reality Viewport"
      />

      {/* WebGL Context Fallback Banner */}
      {snap.webglError && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#090b0e] p-6">
          <div className="max-w-md border border-[#2a313d] bg-[#11151c] p-6 text-center">
            <h2 className="font-display text-2xl font-bold tracking-wide text-[#f3f5f8]">
              Graphics Context Interrupted
            </h2>
            <p className="mt-2 text-sm text-[#9ea8b8]">{snap.webglError}</p>
          </div>
        </div>
      )}

      {/* Hide 2D DOM completely while presenting inside HoloLens 2 WebXR or Round Summary */}
      {!snap.inXR && !snap.previewActive && !snap.roundSummary && (
        <>
          {/* Clean Top Bar */}
          <header className="pointer-events-none fixed inset-x-0 top-0 z-20 flex items-center justify-between gap-4 px-5 py-4 sm:px-7">
            <div className="pointer-events-auto flex flex-col">
              <h1 className="font-display text-[28px] leading-none font-extrabold tracking-[0.12em] text-[#f3f5f8] uppercase sm:text-[32px]">
                Titanium Gloves
              </h1>
              <div className="mt-1.5 flex items-center gap-2 text-xs text-[#8f99a8]">
                <span>Mixed Reality Focus Mitt Trainer</span>
                <span aria-hidden="true">·</span>
                <span>HoloLens 2 WebXR</span>
              </div>
            </div>

            <div className="pointer-events-auto flex items-center gap-2">
              {snap.personalBest > 0 && (
                <div className="hidden items-center gap-2 px-3 py-1.5 text-xs text-[#b7c0ce] sm:flex">
                  <span className="text-[#8b95a5]">Best</span>
                  <span className="font-mono text-sm font-semibold text-[#c8a45d] tabular-nums">
                    {snap.personalBest.toLocaleString()}
                  </span>
                </div>
              )}

              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                aria-label={snap.muted ? 'Unmute audio' : 'Mute audio'}
                className="flex h-10 w-10 items-center justify-center rounded-md border border-[#2a313d] bg-[#11151c]/90 text-[#cfd6e0] transition-colors hover:border-[#c8a45d] hover:text-white focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none"
              >
                {snap.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
            </div>
          </header>

          {/* Subtle Bottom Legend when Dock is collapsed */}
          {!dockOpen && (
            <div className="fixed bottom-4 left-1/2 z-20 -translate-x-1/2">
              <button
                type="button"
                onClick={() => setDockOpen(true)}
                className="flex items-center gap-2 rounded-md border border-[#2a313d] bg-[#11151c]/92 px-4 py-2 text-xs font-semibold tracking-wide text-[#e6e9ef] transition-colors hover:border-[#c8a45d] focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none whitespace-nowrap"
              >
                <ChevronUp className="h-3.5 w-3.5 text-[#c8a45d]" />
                Show Controls
              </button>
            </div>
          )}

          {/* Unified Collapsible Bottom Control Dock (Zero Center Occlusion) */}
          <div
            className={`fixed bottom-4 left-1/2 z-20 w-[min(920px,95vw)] -translate-x-1/2 transition-transform duration-200 ease-out ${
              dockOpen ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-[115%] opacity-0'
            }`}
          >
            {/* Collapse Toggle Handle */}
            <div className="mb-1.5 flex items-end justify-between gap-3 px-1">
              <div
                className={`text-xs leading-snug ${
                  snap.statusMessage.startsWith('Failed')
                    ? 'max-w-[75vw] rounded border border-[#cf2323]/60 bg-[#241315]/95 px-3 py-1.5 text-[#ffd6d6]'
                    : snap.xrLaunching
                      ? 'max-w-[75vw] rounded border border-[#c8a45d]/50 bg-[#231f16]/95 px-3 py-1.5 text-[#f3e3bd]'
                      : 'max-w-[68vw] truncate text-[#a8b2c2]'
                }`}
              >
                {snap.statusMessage}
              </div>
              <button
                type="button"
                onClick={() => setDockOpen(false)}
                className="flex items-center gap-1.5 rounded-t-md border border-b-0 border-[#242a34] bg-[#11151c]/94 px-3 py-1 text-[11px] font-medium text-[#9ea8b8] transition-colors hover:text-white focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none whitespace-nowrap"
              >
                <ChevronDown className="h-3.5 w-3.5" />
                Hide Controls
              </button>
            </div>

            <div className="rounded-lg border border-[#242a34] bg-[#11151c]/94 p-4 shadow-2xl">
              {/* Dock Tabs + Target Legend Row */}
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-[#1f2530] pb-3">
                <div className="flex items-center gap-1 rounded-md bg-[#0b0e13] p-1">
                  <button
                    type="button"
                    onClick={() => setDockTab('session')}
                    className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      dockTab === 'session'
                        ? 'bg-[#202733] text-white'
                        : 'text-[#8f99a8] hover:text-[#e6e9ef]'
                    }`}
                  >
                    <Play className="h-3.5 w-3.5" />
                    Session
                  </button>
                  <button
                    type="button"
                    onClick={() => setDockTab('spatial')}
                    className={`flex items-center gap-1.5 rounded px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      dockTab === 'spatial'
                        ? 'bg-[#202733] text-white'
                        : 'text-[#8f99a8] hover:text-[#e6e9ef]'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    Hand & Spatial
                  </button>
                </div>

                <div className="hidden items-center gap-4 text-[11px] text-[#9ea8b8] md:flex">
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#1f6fe0]" />
                    Left / Blue
                  </span>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#cf2323]" />
                    Right / Red
                  </span>
                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                    <span className="h-2.5 w-2.5 rounded-full bg-[#c8a45d]" />
                    Gold Trim = Crossover
                  </span>
                </div>
              </div>

              {dockTab === 'session' ? (
                <div className="grid gap-3.5 md:grid-cols-2">
                  {/* Left column: Stance + Round Mode */}
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#9ea8b8]">
                        <span>Boxing Stance</span>
                        <span className="text-[11px] text-[#7d8694]">
                          {snap.stance === 'orthodox' ? 'Left lead' : 'Right lead'}
                        </span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        {(['orthodox', 'southpaw'] as const).map((s) => (
                          <button
                            key={s}
                            type="button"
                            onClick={() => engineRef.current?.setStance(s)}
                            className={`rounded-md border px-3 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none ${
                              snap.stance === s
                                ? 'border-[#c8a45d] bg-[#222934] text-white'
                                : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8] hover:text-white'
                            }`}
                          >
                            {s === 'orthodox' ? 'Orthodox (L Lead)' : 'Southpaw (R Lead)'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#9ea8b8]">
                        <span>Round Mode</span>
                        <span className="text-[11px] text-[#c8a45d]">{activeModeHint}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {ROUND_MODES.map((m, idx) => (
                          <button
                            key={m.label}
                            type="button"
                            onClick={() => engineRef.current?.setRoundMode(idx)}
                            className={`rounded-md border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none ${
                              snap.currentRoundIdx === idx
                                ? 'border-[#c8a45d] bg-[#222934] text-white'
                                : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8] hover:text-white'
                            }`}
                          >
                            {m.sec === 0 ? 'Endless' : m.sec === 120 ? '2 Min' : '3 Min Pro'}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Right column: Training Pace + Fine Pace slider */}
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#9ea8b8]">
                        <span>Training Pace</span>
                        <span className="text-[11px] text-[#7d8694]">
                          {isEndless ? 'Select to switch to 2 Min' : 'Timed round speed'}
                        </span>
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {SPEED_PRESETS.map((p, idx) => {
                          const active = !isEndless && snap.currentPresetIdx === idx;
                          return (
                            <button
                              key={p.name}
                              type="button"
                              onClick={() => engineRef.current?.setSpeedPreset(idx)}
                              className={`rounded-md border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none ${
                                active
                                  ? 'border-[#c8a45d] bg-[#222934] text-white'
                                  : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8] hover:text-white'
                              }`}
                            >
                              {p.name === 'FIGHT PACE'
                                ? 'Fight'
                                : p.name === 'WARM-UP'
                                  ? 'Warm-Up'
                                  : p.name === 'STANDARD'
                                    ? 'Standard'
                                    : 'Pro'}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-col justify-end pt-1">
                      <div className="mb-1.5 flex items-center justify-between text-xs text-[#9ea8b8]">
                        <label htmlFor="fine-pace">Fine Pace Multiplier</label>
                        <span className="font-mono text-sm font-semibold text-[#f3f5f8] tabular-nums">
                          {snap.timedSpeedMult.toFixed(2)}x
                        </span>
                      </div>
                      <input
                        id="fine-pace"
                        type="range"
                        min={0.65}
                        max={1.75}
                        step={0.05}
                        value={snap.timedSpeedMult}
                        onChange={(e) =>
                          engineRef.current?.setTimedSpeedMult(parseFloat(e.target.value))
                        }
                        className="h-5 w-full cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              ) : (
                <div className="grid gap-3.5 md:grid-cols-2">
                  {/* Spatial Mapping Controls */}
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#9ea8b8]">
                        <span className="flex items-center gap-1.5">
                          <Layers className="h-3.5 w-3.5 text-[#6ea8d8]" />
                          Spatial Mapping Display
                        </span>
                        <span className="text-[11px] text-[#7d8694]">{spatialMeta.short}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                        {SPATIAL_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => engineRef.current?.setSpatialMode(m.id)}
                            className={`rounded-md border px-2 py-2 text-[11px] font-semibold transition-colors whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none ${
                              snap.calib.spatialMode === m.id
                                ? 'border-[#6ea8d8] bg-[#1a2533] text-white'
                                : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8] hover:text-white'
                            }`}
                          >
                            {m.short}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1.5 text-[11px] text-[#7d8694]">{spatialMeta.desc}</p>
                    </div>

                    <div className="flex items-center justify-between border-t border-[#1f2530] pt-2.5">
                      <div>
                        <div className="text-xs font-medium text-[#cfd6e0]">
                          Clamp Targets to Room Walls
                        </div>
                        <div className="text-[11px] text-[#7d8694]">
                          Uses detected mesh/plane depth to prevent spawning behind walls
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          engineRef.current?.setClampToWalls(!snap.calib.clampToWalls)
                        }
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          snap.calib.clampToWalls
                            ? 'border-[#c8a45d] bg-[#222934] text-white'
                            : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8]'
                        }`}
                      >
                        {snap.calib.clampToWalls ? 'Enabled' : 'Off'}
                      </button>
                    </div>
                  </div>

                  {/* Hand Tracking Controls */}
                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="mb-1.5 flex items-center justify-between text-xs font-medium text-[#9ea8b8]">
                        <span className="flex items-center gap-1.5">
                          <Hand className="h-3.5 w-3.5 text-[#c8a45d]" />
                          Hand Tracking Alignment
                        </span>
                        <span className="text-[11px] text-[#7d8694]">Saved locally</span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {ALIGN_MODES.map((m) => (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => engineRef.current?.setAlignMode(m.id)}
                            className={`rounded-md border px-2 py-2 text-xs font-semibold transition-colors whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none ${
                              snap.calib.alignMode === m.id
                                ? 'border-[#c8a45d] bg-[#222934] text-white'
                                : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8] hover:text-white'
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-[#1f2530] pt-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          engineRef.current?.setShowJointDots(!snap.calib.showJointDots)
                        }
                        className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                          snap.calib.showJointDots
                            ? 'border-[#33ccff] bg-[#162633] text-white'
                            : 'border-[#262d39] bg-[#161a22] text-[#9ea8b8] hover:text-white'
                        }`}
                      >
                        Joint Skeleton: {snap.calib.showJointDots ? 'On' : 'Off'}
                      </button>

                      <button
                        type="button"
                        onClick={() => engineRef.current?.resetCalibration()}
                        className="flex items-center gap-1.5 rounded-md border border-[#2a313d] bg-[#161a22] px-3 py-1.5 text-xs font-medium text-[#b7c0ce] transition-colors hover:border-[#cf2323] hover:text-white whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        Reset Fit
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Primary Launch Row */}
              <div className="mt-4 flex flex-col gap-2 border-t border-[#1f2530] pt-3.5 sm:flex-row">
                {snap.xrLaunching ? (
                  <button
                    type="button"
                    onClick={() => engineRef.current?.cancelXRLaunch()}
                    className="flex flex-1 items-center justify-center gap-2 rounded-md border border-[#cf2323]/60 bg-[#241315] px-4 py-3 text-sm font-bold tracking-wide text-[#ffd6d6] transition-colors hover:border-[#cf2323] whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none"
                  >
                    <Square className="h-3.5 w-3.5" />
                    Cancel XR Launch
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={!snap.xrSupport.arSupported}
                      onClick={() => engineRef.current?.launchXR('immersive-ar')}
                      className="flex flex-1 items-center justify-center gap-2 rounded-md bg-[#f0f2f5] px-4 py-3 text-sm font-bold tracking-wide text-[#0a0c10] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none"
                    >
                      <Glasses className="h-4 w-4" />
                      Start AR
                    </button>
                    <button
                      type="button"
                      disabled={!snap.xrSupport.vrSupported}
                      onClick={() => engineRef.current?.launchXR('immersive-vr')}
                      className="flex flex-1 items-center justify-center gap-2 rounded-md border border-[#3a4352] bg-[#1a2029] px-4 py-3 text-sm font-bold tracking-wide text-[#e6e9ef] transition-colors hover:border-[#c8a45d] disabled:cursor-not-allowed disabled:opacity-35 whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none"
                    >
                      <Glasses className="h-4 w-4" />
                      Start VR (See-Through)
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => engineRef.current?.startPreviewArena()}
                  className="flex items-center justify-center gap-2 rounded-md border border-[#c8a45d]/60 bg-[#231f16] px-4 py-3 text-sm font-semibold text-[#f3e3bd] transition-colors hover:border-[#c8a45d] hover:bg-[#2c2619] whitespace-nowrap focus-visible:ring-2 focus-visible:ring-[#c8a45d] focus-visible:outline-none"
                >
                  <Eye className="h-4 w-4" />
                  Preview Arena
                </button>
              </div>
            </div>
          </div>
        </>
      )}

      {/* Desktop Interactive Arena Preview HUD */}
      {snap.previewActive && !snap.inXR && (
        <>
          <div className="fixed inset-x-0 top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b border-[#242a34] bg-[#0d1016]/94 px-5 py-3">
            <div className="flex items-center gap-5 sm:gap-6">
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Score
                </div>
                <div className="font-mono text-2xl font-bold text-[#f2f5f8] tabular-nums">
                  {snap.previewStats.score.toLocaleString()}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Streak
                </div>
                <div className="font-mono text-2xl font-bold text-[#c8a45d] tabular-nums">
                  {snap.previewStats.streak}x
                </div>
              </div>
              <div className="hidden sm:block">
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Accuracy
                </div>
                <div className="font-mono text-2xl font-bold text-[#d2dae6] tabular-nums">
                  {liveAccuracy}%
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Dodges
                </div>
                <div className="font-mono text-2xl font-bold text-[#f2f5f8] tabular-nums">
                  {snap.previewStats.dodges}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  {isEndless ? 'Level' : 'Clock'}
                </div>
                <div className="font-mono text-2xl font-bold text-[#f2f5f8] tabular-nums">
                  {isEndless
                    ? `L${snap.previewStats.level}`
                    : formatClock(snap.previewStats.roundRemaining)}
                </div>
              </div>
              <div className="hidden text-sm font-medium text-[#d2dae6] lg:block">
                {snap.previewStats.callout}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => engineRef.current?.cycleSpatialMode()}
                className="flex items-center gap-1.5 rounded-md border border-[#2a313d] bg-[#161a22] px-3 py-2 text-xs font-semibold text-[#cfd6e0] hover:border-[#6ea8d8] hover:text-white whitespace-nowrap"
              >
                <Layers className="h-3.5 w-3.5 text-[#6ea8d8]" />
                {spatialMeta.short}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                aria-label={snap.muted ? 'Unmute audio' : 'Mute audio'}
                className="flex h-9 w-9 items-center justify-center rounded-md border border-[#2a313d] bg-[#161a22] text-[#cfd6e0] hover:border-[#c8a45d] hover:text-white"
              >
                {snap.muted ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() =>
                  isPaused
                    ? engineRef.current?.resumePreviewArena()
                    : engineRef.current?.pausePreviewArena()
                }
                aria-label={isPaused ? 'Resume round' : 'Pause round'}
                className="flex items-center gap-1.5 rounded-md border border-[#c8a45d]/60 bg-[#231f16] px-3 py-2 text-xs font-semibold text-[#f3e3bd] hover:border-[#c8a45d] whitespace-nowrap"
              >
                {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                {isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.stopPreviewArena()}
                className="flex items-center gap-1.5 rounded-md border border-[#cf2323]/60 bg-[#241315] px-3.5 py-2 text-xs font-semibold text-[#ffd6d6] hover:border-[#cf2323] whitespace-nowrap"
              >
                <Square className="h-3 w-3" />
                End Round
              </button>
            </div>
          </div>

          {/* Desktop Preview Pause Modal */}
          {isPaused && (
            <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090b0e]/82 p-4">
              <div className="w-full max-w-sm rounded-lg border border-[#2a313d] bg-[#11151c] p-6 shadow-2xl">
                <div className="flex items-center justify-between border-b border-[#1f2530] pb-3">
                  <div>
                    <h2 className="font-display text-3xl font-extrabold tracking-wider text-[#f3f5f8] uppercase">
                      Paused
                    </h2>
                    <p className="text-xs text-[#8f99a8]">
                      {ROUND_MODES[snap.currentRoundIdx]?.label} ·{' '}
                      {snap.stance === 'orthodox' ? 'Orthodox' : 'Southpaw'}
                    </p>
                  </div>
                  <div className="text-right font-mono text-sm font-bold text-[#c8a45d] tabular-nums">
                    {snap.previewStats.score.toLocaleString()} pts
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-2 py-2.5">
                    <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                      Hits
                    </div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-[#f3f5f8] tabular-nums">
                      {snap.previewStats.hits}
                    </div>
                  </div>
                  <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-2 py-2.5">
                    <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                      Accuracy
                    </div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-[#d2dae6] tabular-nums">
                      {liveAccuracy}%
                    </div>
                  </div>
                  <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-2 py-2.5">
                    <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                      Dodges
                    </div>
                    <div className="mt-0.5 font-mono text-lg font-bold text-[#f3f5f8] tabular-nums">
                      {snap.previewStats.dodges}
                    </div>
                  </div>
                </div>

                <div className="mt-5 flex flex-col gap-2">
                  <button
                    type="button"
                    onClick={() => engineRef.current?.resumePreviewArena()}
                    className="flex w-full items-center justify-center gap-2 rounded-md bg-[#f0f2f5] px-4 py-2.5 text-sm font-bold text-[#0a0c10] hover:opacity-90"
                  >
                    <Play className="h-4 w-4" />
                    Resume Round
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.restartPreviewArena()}
                    className="flex w-full items-center justify-center gap-2 rounded-md border border-[#2a313d] bg-[#161a22] px-4 py-2.5 text-sm font-semibold text-[#e6e9ef] hover:border-[#c8a45d]"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Restart Round
                  </button>
                  <button
                    type="button"
                    onClick={() => engineRef.current?.stopPreviewArena()}
                    className="flex w-full items-center justify-center gap-2 rounded-md border border-[#cf2323]/50 bg-[#241315] px-4 py-2.5 text-sm font-semibold text-[#ffd6d6] hover:border-[#cf2323]"
                  >
                    <Square className="h-3.5 w-3.5" />
                    End Round & View Summary
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="fixed bottom-4 left-1/2 z-20 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-lg border border-[#242a34] bg-[#11151c]/92 p-2.5">
            <button
              type="button"
              onClick={() => engineRef.current?.triggerPreviewPunch('left')}
              className="rounded-md border border-[#1f6fe0]/70 bg-[#14223a] px-4 py-2 text-xs font-bold text-[#e6f0ff] transition-colors hover:bg-[#1b3154] whitespace-nowrap"
            >
              Left Punch (A)
            </button>
            <button
              type="button"
              onPointerDown={() => engineRef.current?.setPreviewSlip(-1)}
              onPointerUp={() => engineRef.current?.setPreviewSlip(0)}
              onPointerLeave={() => engineRef.current?.setPreviewSlip(0)}
              className="rounded-md border border-[#2a313d] bg-[#171b22] px-3 py-2 text-xs font-semibold text-[#cfd6e0] hover:border-[#c8a45d] whitespace-nowrap"
            >
              Slip L (Q)
            </button>
            <button
              type="button"
              onPointerDown={() => engineRef.current?.setPreviewDuck(true)}
              onPointerUp={() => engineRef.current?.setPreviewDuck(false)}
              onPointerLeave={() => engineRef.current?.setPreviewDuck(false)}
              className="rounded-md border border-[#c8a45d]/60 bg-[#231f16] px-4 py-2 text-xs font-semibold text-[#f3e3bd] hover:border-[#c8a45d] whitespace-nowrap"
            >
              Duck (S)
            </button>
            <button
              type="button"
              onPointerDown={() => engineRef.current?.setPreviewSlip(1)}
              onPointerUp={() => engineRef.current?.setPreviewSlip(0)}
              onPointerLeave={() => engineRef.current?.setPreviewSlip(0)}
              className="rounded-md border border-[#2a313d] bg-[#171b22] px-3 py-2 text-xs font-semibold text-[#cfd6e0] hover:border-[#c8a45d] whitespace-nowrap"
            >
              Slip R (E)
            </button>
            <button
              type="button"
              onClick={() => engineRef.current?.triggerPreviewPunch('right')}
              className="rounded-md border border-[#cf2323]/70 bg-[#321515] px-4 py-2 text-xs font-bold text-[#ffe6e6] transition-colors hover:bg-[#471c1c] whitespace-nowrap"
            >
              Right Punch (D)
            </button>
          </div>
        </>
      )}

      {/* Post-Round Summary Overlay */}
      {!snap.inXR && !snap.previewActive && snap.roundSummary && (
        <div className="fixed inset-0 z-30 flex items-center justify-center bg-[#090b0e]/84 p-4">
          <div className="w-full max-w-md rounded-lg border border-[#2a313d] bg-[#11151c] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-[#1f2530] pb-4">
              <div>
                <h2 className="font-display text-3xl font-extrabold tracking-wider text-[#f3f5f8] uppercase">
                  {snap.roundSummary.roundCompleted ? 'Round Complete' : 'Session Summary'}
                </h2>
                <p className="mt-1 text-xs text-[#8f99a8]">
                  {snap.roundSummary.modeLabel} · {formatClock(snap.roundSummary.elapsedSec)} elapsed
                </p>
              </div>
              {snap.roundSummary.isNewBest && (
                <span className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#e6c16c] uppercase whitespace-nowrap">
                  <Trophy className="h-4 w-4" />
                  New Best
                </span>
              )}
            </div>

            <div className="mt-5 flex items-baseline justify-between">
              <span className="text-xs font-semibold tracking-wider text-[#8a94a6] uppercase">
                Final Score
              </span>
              <span className="font-mono text-4xl font-extrabold text-[#f3f5f8] tabular-nums">
                {snap.roundSummary.score.toLocaleString()}
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between text-xs text-[#7d8694]">
              <span>Personal Best</span>
              <span className="font-mono font-semibold text-[#c8a45d] tabular-nums">
                {snap.roundSummary.bestScore.toLocaleString()}
              </span>
            </div>

            <div className="mt-5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-3 py-2.5">
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Accuracy
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[#f3f5f8] tabular-nums">
                  {snap.roundSummary.accuracy}%
                </div>
              </div>
              <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-3 py-2.5">
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Hits / Miss
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[#f3f5f8] tabular-nums">
                  {snap.roundSummary.hits}/{snap.roundSummary.misses}
                </div>
              </div>
              <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-3 py-2.5">
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Best Streak
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[#c8a45d] tabular-nums">
                  {snap.roundSummary.bestStreak}x
                </div>
              </div>
              <div className="rounded-md border border-[#1f2530] bg-[#0b0e13] px-3 py-2.5">
                <div className="text-[10px] font-semibold tracking-wider text-[#8a94a6] uppercase">
                  Dodges
                </div>
                <div className="mt-1 font-mono text-xl font-bold text-[#f3f5f8] tabular-nums">
                  {snap.roundSummary.dodges}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col gap-2 sm:flex-row">
              <button
                type="button"
                onClick={() => engineRef.current?.restartPreviewArena()}
                className="flex flex-1 items-center justify-center gap-2 rounded-md bg-[#f0f2f5] px-4 py-3 text-sm font-bold text-[#0a0c10] hover:opacity-90"
              >
                <RotateCcw className="h-4 w-4" />
                Train Again
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.dismissSummary()}
                className="flex flex-1 items-center justify-center gap-2 rounded-md border border-[#2a313d] bg-[#161a22] px-4 py-3 text-sm font-semibold text-[#e6e9ef] hover:border-[#c8a45d]"
              >
                Back to Setup
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
