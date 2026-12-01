import {
  getUnlockTimestamp,
  REHEARSAL_COUNTDOWN_MS,
} from './config';
import { useAppStore } from './store';

// ─── State ───

let anchorServerMs = typeof Date !== 'undefined' ? Date.now() : 0;
let anchorPerfMs = typeof performance !== 'undefined' ? performance.now() : 0;
let hasServerSync = false;
let syncInFlight: Promise<boolean> | null = null;
let rehearsalUnlockTs: number | null = null;
let unlockFiredFlag = false;
let lastTitleStr = '';

// ─── Time Sync ───

async function fetchServerClock(url: string, requireJsonTime: boolean): Promise<{ serverNow: number; perfAtSample: number } | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);

  try {
    const perf0 = performance.now();
    const res = await fetch(url, {
      method: 'HEAD',
      signal: controller.signal,
      cache: 'no-store',
    });
    const perf1 = performance.now();
    clearTimeout(timeout);

    if (!res.ok) return null;

    if (requireJsonTime) {
      const ct = res.headers.get('content-type') || '';
      const exactMsStr = res.headers.get('x-server-time');
      if (exactMsStr && /^\d+$/.test(exactMsStr)) {
        const rtt = Math.max(0, perf1 - perf0);
        return {
          serverNow: Number(exactMsStr) + rtt / 2,
          perfAtSample: perf1,
        };
      }
      // If a static SPA fallback returned HTML for /api/time without x-server-time, ignore it here
      if (ct.includes('text/html')) return null;
    }

    const serverDateStr = res.headers.get('date');
    if (serverDateStr) {
      const parsed = new Date(serverDateStr).getTime();
      if (Number.isFinite(parsed)) {
        const rtt = Math.max(0, perf1 - perf0);
        return {
          serverNow: parsed + rtt / 2,
          perfAtSample: perf1,
        };
      }
    }
    return null;
  } catch {
    clearTimeout(timeout);
    return null;
  }
}

export async function syncTime(): Promise<boolean> {
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    try {
      // 1. Try dedicated /api/time endpoint (HEAD)
      let sample = await fetchServerClock('/api/time', true);

      // 2. Fallback to HEAD request on document origin (Date header) without a backend server
      if (!sample && typeof window !== 'undefined') {
        sample = await fetchServerClock(window.location.pathname || '/', false);
      }

      if (sample) {
        anchorServerMs = sample.serverNow;
        anchorPerfMs = sample.perfAtSample;
        hasServerSync = true;
        useAppStore.getState().setClockSynced(true);
        return true;
      }
    } catch {
      // Fall through to local fallback
    }

    // Silent fallback to device clock only if we don't already have a synced server anchor
    if (!hasServerSync) {
      anchorServerMs = Date.now();
      anchorPerfMs = performance.now();
    }
    useAppStore.getState().setClockSynced(true);
    return false;
  })();

  try {
    return await syncInFlight;
  } finally {
    syncInFlight = null;
  }
}

// ─── Trusted Time ───

export function getNow(): number {
  const perfDelta = Math.max(0, performance.now() - anchorPerfMs);
  return anchorServerMs + perfDelta;
}

export function isClockServerSynced(): boolean {
  return hasServerSync;
}

// ─── Unlock Calculation ───

export function getEffectiveUnlockTs(): number {
  if (rehearsalUnlockTs !== null) return rehearsalUnlockTs;
  return getUnlockTimestamp();
}

export function getMsUntilUnlock(): number {
  return getEffectiveUnlockTs() - getNow();
}

export function isUnlocked(): boolean {
  return getNow() >= getEffectiveUnlockTs();
}

// ─── Rehearsal Mode ───

export function startRehearsal(): void {
  rehearsalUnlockTs = getNow() + REHEARSAL_COUNTDOWN_MS;
  unlockFiredFlag = false;
  useAppStore.getState().setUnlockFired(false);
}

export function clearRehearsal(): void {
  rehearsalUnlockTs = null;
  unlockFiredFlag = false;
  useAppStore.getState().setUnlockFired(false);
}

export function isRehearsalActive(): boolean {
  return rehearsalUnlockTs !== null;
}

// ─── Clock Loop ───

let clockCleanup: (() => void) | null = null;

export function startClock(callbacks: {
  onSecond?: (msRemaining: number) => void;
  onFrame?: (msRemaining: number) => void;
  onUnlock: () => void;
}): () => void {
  if (clockCleanup) clockCleanup();

  const { onSecond, onFrame, onUnlock } = callbacks;
  let rafId = 0;
  let intervalId: ReturnType<typeof setInterval> | null = null;
  let syncIntervalId: ReturnType<typeof setInterval> | null = null;
  let lastWholeSecond = -1;
  let lastT60SyncTs = 0;
  let stopped = false;

  function processTick(fromRaf: boolean) {
    if (stopped) return;

    const ms = getMsUntilUnlock();
    const wholeSecond = ms <= 0 ? 0 : Math.ceil(ms / 1000);

    if (wholeSecond !== lastWholeSecond) {
      lastWholeSecond = wholeSecond;
      onSecond?.(ms);
    }

    if (fromRaf) {
      onFrame?.(ms);
    }

    // Fire unlock exactly once
    if (ms <= 0 && !unlockFiredFlag) {
      unlockFiredFlag = true;
      useAppStore.getState().setUnlockFired(true);
      stopped = true;
      onUnlock();
      return;
    }

    // Re-sync cleanly once on entering final 60s window
    const now = getNow();
    if (ms > 0 && ms <= 60_000 && now - lastT60SyncTs > 35_000) {
      lastT60SyncTs = now;
      void syncTime();
    }
  }

  function rafLoop() {
    if (stopped) return;
    processTick(true);
    if (!stopped) {
      rafId = requestAnimationFrame(rafLoop);
    }
  }

  // Immediate check before scheduling loops
  processTick(false);

  if (!stopped) {
    // Primary: RAF-driven loop (sub-16ms unlock precision while active)
    rafId = requestAnimationFrame(rafLoop);

    // Fallback: 250ms interval for background/throttled tabs
    intervalId = setInterval(() => {
      processTick(false);
    }, 250);

    // Periodic re-sync every 60s
    syncIntervalId = setInterval(() => {
      if (!stopped) void syncTime();
    }, 60_000);
  }

  // Visibility, focus, pageshow, and online recovery (sleep/wake safe)
  async function handleResume() {
    if (stopped) return;

    // Immediate local check first
    processTick(false);
    if (stopped) return;

    const synced = await syncTime();
    // Offline sleep fallback only when no server anchor was ever established
    if (!synced && !hasServerSync) {
      const wallNow = Date.now();
      if (wallNow > getNow()) {
        anchorServerMs = wallNow;
        anchorPerfMs = performance.now();
      }
    }
    processTick(false);
  }

  function onVisibilityChange() {
    if (document.visibilityState === 'visible') {
      void handleResume();
    }
  }

  function onFocusOrPageShow() {
    void handleResume();
  }

  function onOnline() {
    void handleResume();
  }

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('focus', onFocusOrPageShow);
  window.addEventListener('pageshow', onFocusOrPageShow);
  window.addEventListener('online', onOnline);

  function cleanup() {
    stopped = true;
    if (rafId) cancelAnimationFrame(rafId);
    if (intervalId) clearInterval(intervalId);
    if (syncIntervalId) clearInterval(syncIntervalId);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('focus', onFocusOrPageShow);
    window.removeEventListener('pageshow', onFocusOrPageShow);
    window.removeEventListener('online', onOnline);
  }

  clockCleanup = cleanup;
  return cleanup;
}

// ─── Tab Title Updater ───

export function formatCountdownForTitle(ms: number): string {
  if (ms <= 0) return '✦';
  const totalSeconds = Math.ceil(ms / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (days > 0) {
    return `${days}d ${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function updateTabTitle(ms: number): void {
  if (typeof document === 'undefined') return;
  const next = formatCountdownForTitle(ms);
  if (next !== lastTitleStr) {
    lastTitleStr = next;
    document.title = next;
  }
}
