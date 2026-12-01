// ─── Unlock Configuration ───

export const UNLOCK_DATE = new Date(2026, 9, 1, 0, 0, 0, 0); // Oct 1, 2026, 00:00:00 local
export const TIMEZONE_OVERRIDE: string | null = null; // IANA tz string (e.g. 'Asia/Kolkata') or null for device tz
export const REHEARSAL_COUNTDOWN_MS = 20_000;
export const BIRTH_DATE = new Date(2004, 9, 1, 0, 0, 0, 0); // Oct 1, 2004

// ─── Phase Definitions ───

export type Phase =
  | 'gate'
  | 'locked'
  | 'final60'
  | 'final10'
  | 'crossing'
  | 'act1'
  | 'act2'
  | 'act3'
  | 'afterglow';

export const PHASE_ORDER: Phase[] = [
  'gate', 'locked', 'final60', 'final10',
  'crossing', 'act1', 'act2', 'act3', 'afterglow',
];

// ─── Design Tokens ───

export const COLORS = {
  bgDeep: '#050510',
  indigoDark: '#0a0a2e',
  indigo: '#1a1a4e',
  violetGlow: '#6a3de8',
  blueGlow: '#3d7de8',
  whiteGlow: '#e8e0ff',
  gold: '#c9a84c',
  amber: '#e8a849',
  warmWhite: '#fff8f0',
  cream: '#f5e6cc',
} as const;

export const EASINGS = {
  dramatic: 'cubic-bezier(0.16, 1, 0.3, 1)',
  smooth: 'cubic-bezier(0.4, 0, 0.2, 1)',
  spring: 'cubic-bezier(0.34, 1.56, 0.64, 1)',
} as const;

export const FONTS = {
  display: "'Space Grotesk', system-ui, sans-serif",
  body: "'Inter', system-ui, sans-serif",
} as const;

// ─── Helpers ───

function getZoneWallAsUtcMs(utcMs: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(utcMs));

  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value ?? '0');

  return Date.UTC(
    pick('year'),
    pick('month') - 1,
    pick('day'),
    pick('hour'),
    pick('minute'),
    pick('second'),
  );
}

export function getUnlockTimestamp(): number {
  if (!TIMEZONE_OVERRIDE) {
    return UNLOCK_DATE.getTime();
  }

  try {
    const targetWallUtc = Date.UTC(
      UNLOCK_DATE.getFullYear(),
      UNLOCK_DATE.getMonth(),
      UNLOCK_DATE.getDate(),
      UNLOCK_DATE.getHours(),
      UNLOCK_DATE.getMinutes(),
      UNLOCK_DATE.getSeconds(),
    );
    let estimate = targetWallUtc;
    for (let i = 0; i < 3; i++) {
      const observed = getZoneWallAsUtcMs(estimate, TIMEZONE_OVERRIDE);
      const diff = targetWallUtc - observed;
      if (diff === 0) break;
      estimate += diff;
    }
    return estimate + UNLOCK_DATE.getMilliseconds();
  } catch {
    return UNLOCK_DATE.getTime();
  }
}

export function isRehearsalFromURL(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('rehearsal') === '1';
  } catch {
    return false;
  }
}

export function getDaysLived(now: number): number {
  return Math.max(0, Math.floor((now - BIRTH_DATE.getTime()) / 86_400_000));
}

export function getHoursLived(now: number): number {
  return Math.max(0, Math.floor((now - BIRTH_DATE.getTime()) / 3_600_000));
}

export function getOrbitBillionKm(now: number): string {
  // Mean Earth orbital speed around the Sun ~ 2,573,222 km/day
  const days = Math.max(0, (now - BIRTH_DATE.getTime()) / 86_400_000);
  const billions = (days * 2_573_222) / 1_000_000_000;
  return billions.toFixed(1);
}

export function getYearsCompleted(now: number): number {
  const d = new Date(now);
  let years = d.getFullYear() - BIRTH_DATE.getFullYear();
  const monthDiff = d.getMonth() - BIRTH_DATE.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && d.getDate() < BIRTH_DATE.getDate())) {
    years--;
  }
  return years;
}
