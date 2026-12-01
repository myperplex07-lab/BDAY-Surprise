import { TIMEZONE_OVERRIDE, getUnlockTimestamp } from './config';
import { useAppStore } from './store';

export function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);
    promise
      .then((val) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(val);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
}

// ─── Wake Lock ───

let wakeLockSentinel: WakeLockSentinel | null = null;
let noSleepVideo: HTMLVideoElement | null = null;
let wakeLockVisBound = false;

export async function requestWakeLock(): Promise<boolean> {
  // Try native Wake Lock API
  if ('wakeLock' in navigator && navigator.wakeLock) {
    try {
      if (!wakeLockSentinel) {
        wakeLockSentinel = await withTimeout(navigator.wakeLock.request('screen'), 900, null);
        if (wakeLockSentinel) {
          wakeLockSentinel.addEventListener('release', () => {
            wakeLockSentinel = null;
            useAppStore.getState().setWakeLockActive(!!noSleepVideo);
          });
        }
      }
      if (wakeLockSentinel) {
        if (!wakeLockVisBound) {
          wakeLockVisBound = true;
          document.addEventListener('visibilitychange', async () => {
            if (document.visibilityState === 'visible' && !wakeLockSentinel) {
              try {
                wakeLockSentinel = await navigator.wakeLock!.request('screen');
                wakeLockSentinel.addEventListener('release', () => {
                  wakeLockSentinel = null;
                  useAppStore.getState().setWakeLockActive(!!noSleepVideo);
                });
                useAppStore.getState().setWakeLockActive(true);
              } catch {
                /* ignore */
              }
            }
          });
        }
        return true;
      }
    } catch {
      // Fall through to NoSleep fallback
    }
  }

  // NoSleep-style fallback: invisible muted CanvasStream video (zero invalid binary data)
  try {
    if (!noSleepVideo) {
      noSleepVideo = document.createElement('video');
      noSleepVideo.setAttribute('playsinline', '');
      noSleepVideo.setAttribute('muted', '');
      noSleepVideo.style.position = 'fixed';
      noSleepVideo.style.top = '-1px';
      noSleepVideo.style.left = '-1px';
      noSleepVideo.style.width = '1px';
      noSleepVideo.style.height = '1px';
      noSleepVideo.style.opacity = '0.01';
      noSleepVideo.style.pointerEvents = 'none';
      const tinyCanvas = document.createElement('canvas');
      tinyCanvas.width = 2;
      tinyCanvas.height = 2;
      const stream = (tinyCanvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.(1);
      if (stream) {
        noSleepVideo.srcObject = stream;
      } else {
        return false;
      }
      noSleepVideo.loop = true;
      noSleepVideo.muted = true;
      document.body.appendChild(noSleepVideo);
    }
    const played = await withTimeout(
      noSleepVideo.play().then(() => true),
      600,
      false,
    );
    return played;
  } catch {
    return false;
  }
}

export function releaseWakeLock(): void {
  if (wakeLockSentinel) {
    wakeLockSentinel.release().catch(() => {});
    wakeLockSentinel = null;
  }
  if (noSleepVideo) {
    noSleepVideo.pause();
    noSleepVideo.remove();
    noSleepVideo = null;
  }
  useAppStore.getState().setWakeLockActive(false);
}

// ─── Fullscreen ───

let fsListenerBound = false;

export async function requestFullscreen(): Promise<boolean> {
  try {
    if (!fsListenerBound) {
      fsListenerBound = true;
      document.addEventListener('fullscreenchange', () => {
        useAppStore.getState().setIsFullscreen(!!document.fullscreenElement);
      });
    }
    const el = document.documentElement;
    if (el.requestFullscreen && !document.fullscreenElement) {
      return await withTimeout(
        el.requestFullscreen().then(() => {
          useAppStore.getState().setIsFullscreen(true);
          return true;
        }),
        600,
        false,
      );
    }
    const webkitEl = el as unknown as { webkitRequestFullscreen?: () => Promise<void> };
    if (webkitEl.webkitRequestFullscreen) {
      return await withTimeout(
        Promise.resolve(webkitEl.webkitRequestFullscreen()).then(() => {
          useAppStore.getState().setIsFullscreen(true);
          return true;
        }),
        600,
        false,
      );
    }
  } catch {
    // ignore - user may decline or browser/iframe disallows
  }
  return false;
}

// ─── Haptics ───

export function vibrate(pattern: number | number[]): void {
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // not available
  }
}

// ─── Tap Ripple ───

export function createTapRipple(x: number, y: number, warm = false): void {
  if (useAppStore.getState().reducedMotion) return;
  const ripple = document.createElement('div');
  ripple.className = warm ? 'tap-ripple tap-ripple-warm' : 'tap-ripple';
  ripple.style.left = `${x}px`;
  ripple.style.top = `${y}px`;
  document.body.appendChild(ripple);
  ripple.addEventListener('animationend', () => ripple.remove(), { once: true });
}

// ─── Cursor Glow ───

let cursorEl: HTMLDivElement | null = null;
let cursorInitialized = false;

export function initCursorGlow(): void {
  if (typeof window === 'undefined' || cursorInitialized) return;
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? !('ontouchstart' in window);
  if (!hasFinePointer) return;

  cursorInitialized = true;
  cursorEl = document.createElement('div');
  cursorEl.className = 'cursor-glow';
  cursorEl.style.opacity = '0';
  document.body.appendChild(cursorEl);

  document.addEventListener('mousemove', (e) => {
    if (cursorEl) {
      cursorEl.style.left = `${e.clientX}px`;
      cursorEl.style.top = `${e.clientY}px`;
      cursorEl.style.opacity = '1';
    }
  });

  document.addEventListener('mouseleave', () => {
    if (cursorEl) cursorEl.style.opacity = '0';
  });
}

// ─── Number Formatting ───

export function padTwo(n: number): string {
  return n.toString().padStart(2, '0');
}

export function formatMs(ms: number): {
  days: number;
  hours: string;
  minutes: string;
  seconds: string;
  totalSeconds: number;
} {
  const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = padTwo(Math.floor((totalSeconds % 86400) / 3600));
  const minutes = padTwo(Math.floor((totalSeconds % 3600) / 60));
  const seconds = padTwo(totalSeconds % 60);
  return { days, hours, minutes, seconds, totalSeconds };
}

// ─── Prevent default unwanted mobile gestures ───

let gesturesBound = false;

export function blockGestures(): void {
  if (gesturesBound) return;
  gesturesBound = true;
  document.body.style.overscrollBehavior = 'none';

  let lastTouchEnd = 0;
  document.addEventListener(
    'touchend',
    (e) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, [role="button"], input')) return;
      const now = Date.now();
      if (now - lastTouchEnd < 300) {
        e.preventDefault();
      }
      lastTouchEnd = now;
    },
    { passive: false },
  );

  document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
  document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });
}

// ─── Particle Formation Samplers (Offscreen Canvas + Parametric) ───

export function sampleTextFormation(
  text: string,
  count: number,
  worldWidth = 7.5,
  worldHeight = 4.2,
): Float32Array {
  const out = new Float32Array(count * 3);
  if (typeof document === 'undefined') return out;

  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 320;
  const ctx = canvas.getContext('2d');
  if (!ctx) return out;

  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '500 220px "Space Grotesk", system-ui, sans-serif';

  // Draw bright crisp outline + balanced interior fill for sharp particle legibility
  ctx.lineWidth = 6;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
  ctx.strokeText(text, canvas.width / 2, canvas.height / 2 + 6);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
  ctx.fillText(text, canvas.width / 2, canvas.height / 2 + 6);

  const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  const edgeHits: number[] = [];
  const fillHits: number[] = [];

  for (let y = 0; y < canvas.height; y += 2) {
    for (let x = 0; x < canvas.width; x += 2) {
      const alpha = img[(y * canvas.width + x) * 4 + 3];
      if (alpha > 215) {
        edgeHits.push(x, y);
      } else if (alpha > 110) {
        fillHits.push(x, y);
      }
    }
  }

  if (edgeHits.length === 0 && fillHits.length === 0) {
    return sampleHaloFormation(count, 2.8);
  }

  const edgePairs = edgeHits.length / 2;
  const fillPairs = fillHits.length / 2;

  // Measure actual rendered glyph bounds so "22" always fills the target world frame crisply
  let minX = canvas.width;
  let maxX = 0;
  let minY = canvas.height;
  let maxY = 0;
  for (let i = 0; i < edgePairs; i++) {
    const x = edgeHits[i * 2];
    const y = edgeHits[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let i = 0; i < fillPairs; i++) {
    const x = fillHits[i * 2];
    const y = fillHits[i * 2 + 1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const spanX = Math.max(1, maxX - minX);
  const spanY = Math.max(1, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const aspectScale = Math.min(worldWidth / spanX, worldHeight / spanY);

  for (let i = 0; i < count; i++) {
    if (i < count * 0.9) {
      // Weight 75% along crisp glyph edges, 25% inside strokes
      const useEdge = edgePairs > 0 && (fillPairs === 0 || i % 4 !== 0);
      const list = useEdge ? edgeHits : fillHits;
      const pairs = useEdge ? edgePairs : fillPairs;
      const pairIdx = Math.floor(Math.random() * pairs);
      const px = list[pairIdx * 2];
      const py = list[pairIdx * 2 + 1];
      out[i * 3] = (px - cx) * aspectScale + (Math.random() - 0.5) * 0.03;
      out[i * 3 + 1] = (cy - py) * aspectScale + (Math.random() - 0.5) * 0.03;
      out[i * 3 + 2] = (Math.random() - 0.5) * 0.14;
    } else {
      // Sparse wide celestial field around the emblem
      const angle = Math.random() * Math.PI * 2;
      const r = 5.2 + Math.random() * 6.8;
      out[i * 3] = Math.cos(angle) * r;
      out[i * 3 + 1] = Math.sin(angle) * r * 0.65;
      out[i * 3 + 2] = -1.2 - Math.random() * 4.5;
    }
  }

  return out;
}

export function sampleHaloFormation(count: number, radius = 3.2): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const theta = Math.random() * Math.PI * 2;
    if (i < count * 0.65) {
      // Multi-ring astrolabe bands
      const band = i % 3;
      const r = radius * (0.65 + band * 0.25) + (Math.random() - 0.5) * 0.22;
      const tilt = band === 0 ? 0.25 : band === 1 ? -0.35 : 0.08;
      const x = Math.cos(theta) * r;
      const y = Math.sin(theta) * r;
      out[i * 3] = x;
      out[i * 3 + 1] = y * Math.cos(tilt);
      out[i * 3 + 2] = y * Math.sin(tilt) + (Math.random() - 0.5) * 0.15;
    } else {
      const phi = Math.acos(2 * Math.random() - 1);
      const r = Math.pow(Math.random(), 0.45) * 1.4;
      out[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      out[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      out[i * 3 + 2] = r * Math.cos(phi);
    }
  }
  return out;
}

export function sampleHorizonFormation(count: number): Float32Array {
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    if (i < count * 0.7) {
      // Rising dawn arc opening forward
      const angle = (Math.random() - 0.5) * Math.PI * 1.15;
      const r = 3.4 + (Math.random() - 0.5) * 0.5;
      out[i * 3] = Math.sin(angle) * r * 1.35;
      out[i * 3 + 1] = Math.cos(angle) * r * 0.75 - 1.6;
      out[i * 3 + 2] = (Math.random() - 0.5) * 1.2;
    } else {
      // Starfield canopy above
      out[i * 3] = (Math.random() - 0.5) * 14;
      out[i * 3 + 1] = Math.random() * 6 - 0.5;
      out[i * 3 + 2] = -2 - Math.random() * 6;
    }
  }
  return out;
}

// ─── Framed Keepsake Export ───

export function captureKeepsake(): string | null {
  const glCanvas = document.querySelector('canvas');
  if (!glCanvas) return null;

  try {
    const out = document.createElement('canvas');
    const w = Math.max(glCanvas.width, 1600);
    const aspect = glCanvas.height > 0 ? glCanvas.height / glCanvas.width : 9 / 16;
    const h = Math.round(w * aspect);
    out.width = w;
    out.height = h;

    const ctx = out.getContext('2d');
    if (!ctx) return glCanvas.toDataURL('image/png');

    // Deep backdrop
    ctx.fillStyle = '#050510';
    ctx.fillRect(0, 0, w, h);

    // Composite live 3D render
    ctx.drawImage(glCanvas, 0, 0, w, h);

    // Subtle warm radial glow vignette
    const grad = ctx.createRadialGradient(w * 0.5, h * 0.5, w * 0.12, w * 0.5, h * 0.5, w * 0.65);
    grad.addColorStop(0, 'rgba(201, 168, 76, 0.04)');
    grad.addColorStop(0.75, 'rgba(5, 5, 16, 0.15)');
    grad.addColorStop(1, 'rgba(5, 5, 16, 0.72)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Minimalist hairline frame
    const pad = Math.round(Math.min(w, h) * 0.045);
    ctx.strokeStyle = 'rgba(201, 168, 76, 0.28)';
    ctx.lineWidth = Math.max(1, Math.round(w / 900));
    ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

    // Subtle bottom inscription
    const fontSize = Math.max(14, Math.round(w * 0.013));
    ctx.font = `400 ${fontSize}px "Space Grotesk", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(245, 230, 204, 0.58)';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('XXII   ·   01 · 10 · 2026', w / 2, h - pad * 1.75);

    return out.toDataURL('image/png');
  } catch {
    try {
      return glCanvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }
}

export function downloadDataUrl(dataUrl: string, filename: string): void {
  const link = document.createElement('a');
  link.download = filename;
  link.href = dataUrl;
  link.click();
}

// ─── Locale Date Formatting ───

export function formatUnlockDate(): string {
  const d = new Date(getUnlockTimestamp());
  try {
    return d.toLocaleString(undefined, {
      ...(TIMEZONE_OVERRIDE ? { timeZone: TIMEZONE_OVERRIDE } : {}),
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'October 1, 2026 at 12:00 AM';
  }
}
