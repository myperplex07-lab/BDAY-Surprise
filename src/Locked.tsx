import React, { useEffect, useRef, useState, useCallback } from 'react';
import { useAppStore } from './store';
import { startClock, syncTime, updateTabTitle, startRehearsal, isUnlocked, isRehearsalActive, getMsUntilUnlock } from './clock';
import { AudioEngine } from './audio';
import { formatMs, formatUnlockDate, vibrate, createTapRipple } from './helpers';

export function Locked() {
  const phase = useAppStore((s) => s.phase);
  const setPhase = useAppStore((s) => s.setPhase);
  const setMsUntilUnlock = useAppStore((s) => s.setMsUntilUnlock);
  const graphicsReady = useAppStore((s) => s.graphicsReady);
  const audioReady = useAppStore((s) => s.audioReady);
  const clockSynced = useAppStore((s) => s.clockSynced);
  const wakeLockActive = useAppStore((s) => s.wakeLockActive);
  const soundEnabled = useAppStore((s) => s.soundEnabled);
  const toggleSound = useAppStore((s) => s.toggleSound);
  const setAudioReady = useAppStore((s) => s.setAudioReady);
  const rehearsalMode = useAppStore((s) => s.rehearsalMode);
  const setRehearsalMode = useAppStore((s) => s.setRehearsalMode);
  const hasVisited = useAppStore((s) => s.hasVisited);

  const [countdown, setCountdown] = useState(() => formatMs(Math.max(0, getMsUntilUnlock())));
  const [preflightBright, setPreflightBright] = useState(true);
  const [glowIntensity, setGlowIntensity] = useState(0);
  const [mounted, setMounted] = useState(false);

  const tapTimesRef = useRef<number[]>([]);
  const ambientStartedRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Fade in cleanly
  useEffect(() => {
    const t = setTimeout(() => setMounted(true), 80);
    return () => clearTimeout(t);
  }, []);

  // Keep pre-flight bright for 8s then settle into quiet ambient state
  useEffect(() => {
    const t = setTimeout(() => setPreflightBright(false), 8000);
    return () => clearTimeout(t);
  }, []);

  // Ensure rehearsal mode is armed if arrived with ?rehearsal=1 directly
  useEffect(() => {
    if (rehearsalMode && !isRehearsalActive()) {
      startRehearsal();
      void syncTime();
    }
  }, [rehearsalMode]);

  // If already unlocked and NOT in rehearsal mode, skip waiting immediately
  useEffect(() => {
    if (!rehearsalMode && !isRehearsalActive() && isUnlocked()) {
      setPhase(hasVisited ? 'afterglow' : 'crossing');
    }
  }, [rehearsalMode, hasVisited, setPhase]);

  // Master clock loop + ambient sound
  useEffect(() => {
    if (!rehearsalMode && !isRehearsalActive() && isUnlocked()) {
      return;
    }

    if (!ambientStartedRef.current) {
      ambientStartedRef.current = true;
      try {
        AudioEngine.getInstance().startAmbient();
      } catch {
        /* audio may not be ready */
      }
    }

    const cleanup = startClock({
      onSecond: (ms) => {
        setMsUntilUnlock(ms);
        setCountdown(formatMs(ms));
        updateTabTitle(ms);

        const currentPhase = phaseRef.current;
        if (ms <= 0) return;

        if (ms <= 10_000 && currentPhase !== 'final10' && currentPhase !== 'crossing') {
          setPhase('final10');
        } else if (
          ms <= 60_000 &&
          currentPhase !== 'final60' &&
          currentPhase !== 'final10' &&
          currentPhase !== 'crossing'
        ) {
          setPhase('final60');
        }
      },
      onFrame: (ms) => {
        if (ms > 0 && ms <= 60_000) {
          const progress = 1 - ms / 60_000;
          setGlowIntensity(progress);
          try {
            AudioEngine.getInstance().setTension(progress);
          } catch {
            /* ignore */
          }
        }
      },
      onUnlock: () => {
        updateTabTitle(0);
        try {
          AudioEngine.getInstance().playImpact();
        } catch {
          /* ignore */
        }
        vibrate([50, 30, 80, 30, 120]);
        setPhase('crossing');
      },
    });

    return () => {
      cleanup();
    };
  }, [rehearsalMode, setPhase, setMsUntilUnlock]);

  // Hidden 7-tap top-left rehearsal trigger
  const handleRehearsalTap = useCallback(() => {
    const now = Date.now();
    tapTimesRef.current.push(now);
    tapTimesRef.current = tapTimesRef.current.filter((t) => now - t < 2500);
    if (tapTimesRef.current.length >= 7) {
      tapTimesRef.current = [];
      startRehearsal();
      setRehearsalMode(true);
      setPhase('locked');
      setCountdown(formatMs(20_000));
      vibrate(50);
    }
  }, [setRehearsalMode, setPhase]);

  const handleSoundToggle = useCallback(() => {
    toggleSound();
    const nextEnabled = !soundEnabled;
    try {
      const audio = AudioEngine.getInstance();
      if (!audio.isRunning()) {
        void audio.init().then(() => {
          setAudioReady(audio.isRunning());
          audio.setEnabled(nextEnabled);
          if (nextEnabled) audio.startAmbient();
        });
      } else {
        audio.setEnabled(nextEnabled);
      }
    } catch {
      /* ignore */
    }
  }, [soundEnabled, toggleSound, setAudioReady]);

  const handleTestSound = useCallback(() => {
    try {
      const audio = AudioEngine.getInstance();
      if (!audio.isRunning()) {
        void audio.init().then(() => {
          setAudioReady(audio.isRunning());
          audio.playTestTone();
        });
      } else {
        audio.playTestTone();
      }
    } catch {
      /* ignore */
    }
  }, [setAudioReady]);

  const handleTouch = useCallback((e: React.TouchEvent) => {
    const touch = e.touches[0];
    if (touch) createTapRipple(touch.clientX, touch.clientY, false);
  }, []);

  const unlockDateStr = formatUnlockDate();

  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center"
      style={{
        zIndex: 10,
        opacity: mounted ? 1 : 0,
        transition: 'opacity 1s cubic-bezier(0.16, 1, 0.3, 1)',
        pointerEvents: phase === 'final10' ? 'none' : 'auto',
      }}
      onTouchStart={handleTouch}
    >
      {/* Hidden top-left 7-tap rehearsal trigger */}
      <div
        onClick={handleRehearsalTap}
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: 48,
          height: 48,
          zIndex: 999,
          cursor: 'default',
        }}
        aria-hidden="true"
      />

      {/* Pre-flight status row */}
      <div
        style={{
          position: 'fixed',
          top: 'clamp(16px, 4.5vh, 36px)',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: '12px 16px',
          alignItems: 'center',
          maxWidth: 'calc(100vw - 32px)',
          opacity: preflightBright ? 0.85 : 0.28,
          transition: 'opacity 0.9s ease',
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '0.9';
        }}
        onMouseLeave={(e) => {
          if (!preflightBright) e.currentTarget.style.opacity = '0.28';
        }}
      >
        <StatusDot label="Graphics ready" ready={graphicsReady} />
        <StatusDot label="Sound armed" ready={audioReady} />
        <StatusDot label="Clock synced" ready={clockSynced} />
        <StatusDot label="Screen awake" ready={wakeLockActive} />
        <button
          type="button"
          onClick={handleTestSound}
          style={{
            fontFamily: "'Inter', sans-serif",
            fontSize: '0.64rem',
            color: '#e8e0ff',
            opacity: 0.72,
            background: 'rgba(106,61,232,0.14)',
            border: '1px solid rgba(106,61,232,0.24)',
            borderRadius: 999,
            padding: '4px 11px',
            cursor: 'pointer',
            transition: 'all 0.3s ease',
            letterSpacing: '0.03em',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.opacity = '1';
            e.currentTarget.style.borderColor = 'rgba(106,61,232,0.5)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.opacity = '0.72';
            e.currentTarget.style.borderColor = 'rgba(106,61,232,0.24)';
          }}
        >
          Test sound
        </button>
      </div>

      {/* Main countdown (hidden when final 10s full-screen ritual takes over) */}
      <div
        style={{
          textAlign: 'center',
          position: 'relative',
          opacity: phase === 'final10' ? 0 : 1,
          transition: 'opacity 0.5s ease',
        }}
      >
        {countdown.days > 0 && (
          <div
            style={{
              fontFamily: "'Space Grotesk', sans-serif",
              fontSize: 'clamp(1rem, 3vw, 1.5rem)',
              fontWeight: 300,
              color: '#e8e0ff',
              opacity: 0.65,
              marginBottom: 8,
              letterSpacing: '0.1em',
            }}
          >
            <span className="tabular-nums">{countdown.days}</span>
            <span style={{ fontSize: '0.7em', marginLeft: 5, opacity: 0.7 }}>
              {countdown.days === 1 ? 'day' : 'days'}
            </span>
          </div>
        )}

        <div
          className="tabular-nums"
          style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 'clamp(2.5rem, 12vw, 6.2rem)',
            fontWeight: 300,
            color: '#e8e0ff',
            letterSpacing: '0.04em',
            lineHeight: 1,
            textShadow: `0 0 ${22 + glowIntensity * 65}px rgba(106,61,232,${0.22 + glowIntensity * 0.52}), 0 0 ${44 + glowIntensity * 110}px rgba(106,61,232,${0.12 + glowIntensity * 0.34})`,
            transition: 'text-shadow 0.4s ease',
          }}
        >
          {countdown.hours}
          <span style={{ opacity: 0.38, margin: '0 3px' }}>:</span>
          {countdown.minutes}
          <span style={{ opacity: 0.38, margin: '0 3px' }}>:</span>
          {countdown.seconds}
        </div>

        <p
          style={{
            fontFamily: "'Inter', sans-serif",
            fontSize: 'clamp(0.68rem, 1.8vw, 0.82rem)',
            color: '#e8e0ff',
            opacity: 0.72,
            marginTop: 'clamp(16px, 3.2vh, 26px)',
            letterSpacing: '0.04em',
            fontWeight: 400,
            padding: '6px 16px',
            borderRadius: 999,
            background: 'rgba(5, 5, 16, 0.48)',
            textShadow: '0 1px 10px rgba(5,5,16,0.9)',
            display: 'inline-block',
          }}
        >
          Opens {unlockDateStr}
        </p>
      </div>

      {/* Sound toggle */}
      <button
        type="button"
        onClick={handleSoundToggle}
        aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
        style={{
          position: 'fixed',
          bottom: 'clamp(20px, 4vh, 40px)',
          right: 'clamp(20px, 4vw, 40px)',
          width: 42,
          height: 42,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(106,61,232,0.12)',
          border: '1px solid rgba(106,61,232,0.2)',
          borderRadius: '50%',
          cursor: 'pointer',
          color: '#e8e0ff',
          opacity: 0.6,
          transition: 'all 0.3s ease',
          zIndex: 20,
        }}
        onMouseEnter={(e) => {
          e.currentTarget.style.opacity = '0.95';
          e.currentTarget.style.borderColor = 'rgba(106,61,232,0.5)';
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.opacity = '0.6';
          e.currentTarget.style.borderColor = 'rgba(106,61,232,0.2)';
        }}
      >
        {soundEnabled ? (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
          </svg>
        ) : (
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <line x1="23" y1="9" x2="17" y2="15" />
            <line x1="17" y1="9" x2="23" y2="15" />
          </svg>
        )}
      </button>
    </div>
  );
}

// ─── Status Indicator ───

function StatusDot({ label, ready }: { label: string; ready: boolean }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
      <div
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: ready ? '#4ade80' : 'rgba(232,224,255,0.22)',
          boxShadow: ready ? '0 0 6px rgba(74,222,128,0.45)' : 'none',
          transition: 'all 0.5s ease',
        }}
      />
      <span
        style={{
          fontFamily: "'Inter', sans-serif",
          fontSize: '0.62rem',
          color: '#e8e0ff',
          opacity: ready ? 0.68 : 0.35,
          letterSpacing: '0.04em',
          transition: 'opacity 0.5s ease',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    </div>
  );
}
