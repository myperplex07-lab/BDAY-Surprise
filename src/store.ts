import { create } from 'zustand';
import { type Phase, isRehearsalFromURL } from './config';

// ─── Quality Tier ───

export type QualityTier = 'low' | 'medium' | 'high';

// ─── Store ───

interface AppState {
  // Phase management
  phase: Phase;
  setPhase: (p: Phase) => void;

  // System readiness
  audioReady: boolean;
  setAudioReady: (v: boolean) => void;
  clockSynced: boolean;
  setClockSynced: (v: boolean) => void;
  wakeLockActive: boolean;
  setWakeLockActive: (v: boolean) => void;
  graphicsReady: boolean;
  setGraphicsReady: (v: boolean) => void;

  // Audio
  soundEnabled: boolean;
  toggleSound: () => void;
  setSoundEnabled: (v: boolean) => void;

  // Performance
  qualityTier: QualityTier;
  setQualityTier: (t: QualityTier) => void;
  dpr: number;
  setDpr: (d: number) => void;
  particleCount: number;
  setParticleCount: (n: number) => void;

  // Accessibility
  reducedMotion: boolean;
  setReducedMotion: (v: boolean) => void;

  // Rehearsal
  rehearsalMode: boolean;
  setRehearsalMode: (v: boolean) => void;

  // Visit tracking
  hasVisited: boolean;
  setHasVisited: (v: boolean) => void;

  // Time
  msUntilUnlock: number;
  setMsUntilUnlock: (ms: number) => void;
  unlocked: boolean;
  setUnlocked: (v: boolean) => void;
  unlockFired: boolean;
  setUnlockFired: (v: boolean) => void;

  // Interaction & Replay
  cursorPos: { x: number; y: number };
  setCursorPos: (pos: { x: number; y: number }) => void;
  replayNonce: number;
  triggerReplay: () => void;

  // WebGL availability
  webglAvailable: boolean;
  setWebglAvailable: (v: boolean) => void;

  // Fullscreen
  isFullscreen: boolean;
  setIsFullscreen: (v: boolean) => void;
}

function readVisited(): boolean {
  try {
    return localStorage.getItem('_s_visited') === '1';
  } catch {
    return false;
  }
}

function writeVisited(val: boolean): void {
  try {
    if (val) {
      localStorage.setItem('_s_visited', '1');
    } else {
      localStorage.removeItem('_s_visited');
    }
  } catch {
    // silently fail
  }
}

function checkReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

function checkWebGL(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    return !!gl;
  } catch {
    return false;
  }
}

function detectInitialQuality(): { tier: QualityTier; dpr: number; count: number } {
  if (typeof window === 'undefined') {
    return { tier: 'high', dpr: 1.5, count: 60000 };
  }
  const cores = navigator.hardwareConcurrency || 4;
  const rawDpr = window.devicePixelRatio || 1;
  if (cores <= 2) {
    return { tier: 'low', dpr: 1, count: 18000 };
  }
  if (cores <= 4 || window.innerWidth < 768) {
    return { tier: 'medium', dpr: Math.min(rawDpr, 1.5), count: 35000 };
  }
  return { tier: 'high', dpr: Math.min(rawDpr, 2), count: 65000 };
}

const initialQuality = detectInitialQuality();

export const useAppStore = create<AppState>((set) => ({
  phase: 'gate',
  setPhase: (p) => set({ phase: p }),

  audioReady: false,
  setAudioReady: (v) => set({ audioReady: v }),
  clockSynced: false,
  setClockSynced: (v) => set({ clockSynced: v }),
  wakeLockActive: false,
  setWakeLockActive: (v) => set({ wakeLockActive: v }),
  graphicsReady: false,
  setGraphicsReady: (v) => set({ graphicsReady: v }),

  soundEnabled: true,
  toggleSound: () => set((s) => ({ soundEnabled: !s.soundEnabled })),
  setSoundEnabled: (v) => set({ soundEnabled: v }),

  qualityTier: initialQuality.tier,
  setQualityTier: (t) => set({ qualityTier: t }),
  dpr: initialQuality.dpr,
  setDpr: (d) => set({ dpr: d }),
  particleCount: initialQuality.count,
  setParticleCount: (n) => set({ particleCount: n }),

  reducedMotion: checkReducedMotion(),
  setReducedMotion: (v) => set({ reducedMotion: v }),

  rehearsalMode: isRehearsalFromURL(),
  setRehearsalMode: (v) => set({ rehearsalMode: v }),

  hasVisited: readVisited(),
  setHasVisited: (v) => {
    writeVisited(v);
    set({ hasVisited: v });
  },

  msUntilUnlock: Infinity,
  setMsUntilUnlock: (ms) => set({ msUntilUnlock: ms }),
  unlocked: false,
  setUnlocked: (v) => set({ unlocked: v }),
  unlockFired: false,
  setUnlockFired: (v) => set({ unlockFired: v }),

  cursorPos: { x: 0, y: 0 },
  setCursorPos: (pos) => set({ cursorPos: pos }),
  replayNonce: 0,
  triggerReplay: () => set((s) => ({ replayNonce: s.replayNonce + 1, phase: 'crossing' })),

  webglAvailable: checkWebGL(),
  setWebglAvailable: (v) => set({ webglAvailable: v }),

  isFullscreen: false,
  setIsFullscreen: (v) => set({ isFullscreen: v }),
}));
