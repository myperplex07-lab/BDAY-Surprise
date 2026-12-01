import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useAppStore } from './store';
import { AudioEngine } from './audio';
import { requestWakeLock, requestFullscreen, blockGestures, initCursorGlow } from './helpers';
import { syncTime, startRehearsal, isUnlocked } from './clock';

export function Gate() {
  const setPhase = useAppStore((s) => s.setPhase);
  const setAudioReady = useAppStore((s) => s.setAudioReady);
  const setWakeLockActive = useAppStore((s) => s.setWakeLockActive);
  const setGraphicsReady = useAppStore((s) => s.setGraphicsReady);
  const rehearsalMode = useAppStore((s) => s.rehearsalMode);
  const hasVisited = useAppStore((s) => s.hasVisited);
  const [entering, setEntering] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const breatheRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = requestAnimationFrame(() => setLoaded(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const handleEnter = useCallback(async () => {
    if (entering) return;
    setEntering(true);

    // Fire gesture-gated APIs synchronously in parallel before any await drops user activation
    const audio = AudioEngine.getInstance();
    const audioPromise = audio.init().then(() => audio.isInitialized()).catch(() => false);
    const wakePromise = requestWakeLock();
    const fullscreenPromise = requestFullscreen();

    // Prevent unwanted mobile zoom / pull-to-refresh & init cursor glow
    blockGestures();
    initCursorGlow();

    // Run audio, wake lock, fullscreen, and server time sync concurrently
    const [audioOk, wakeLock] = await Promise.all([
      audioPromise,
      wakePromise,
      fullscreenPromise,
      syncTime(),
    ]);

    setAudioReady(audioOk);
    setWakeLockActive(wakeLock);

    // Activate rehearsal timer after clock sync if ?rehearsal=1 was requested
    if (rehearsalMode) {
      startRehearsal();
    }

    // Mark graphics pipeline armed
    setGraphicsReady(true);

    await new Promise((r) => setTimeout(r, 550));

    if (!rehearsalMode && isUnlocked()) {
      if (hasVisited) {
        setPhase('afterglow');
      } else {
        try {
          AudioEngine.getInstance().playImpact();
        } catch {
          /* ignore */
        }
        setPhase('crossing');
      }
    } else {
      setPhase('locked');
    }
  }, [
    entering,
    rehearsalMode,
    hasVisited,
    setPhase,
    setAudioReady,
    setWakeLockActive,
    setGraphicsReady,
  ]);

  return (
    <div
      className="fixed inset-0 flex flex-col items-center justify-center"
      style={{
        background: 'radial-gradient(circle at 50% 48%, rgba(10,10,46,0.22) 0%, rgba(5,5,16,0.58) 72%)',
        backdropFilter: 'blur(2px)',
        transition: 'opacity 0.75s cubic-bezier(0.16, 1, 0.3, 1)',
        opacity: entering ? 0 : 1,
        zIndex: 50,
      }}
    >
      {/* Subtle aperture ring framing the waiting starlight */}
      <div
        ref={breatheRef}
        className="loading-breathe"
        style={{
          width: 44,
          height: 44,
          borderRadius: '50%',
          border: '1px solid rgba(139, 107, 255, 0.32)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: '0 0 36px rgba(106,61,232,0.24), inset 0 0 18px rgba(106,61,232,0.16)',
          marginBottom: 40,
        }}
      >
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#e8e0ff',
            boxShadow: '0 0 16px 6px rgba(139, 107, 255, 0.75)',
          }}
        />
      </div>

      {/* Mysterious tagline */}
      <p
        style={{
          fontFamily: "'Space Grotesk', system-ui, sans-serif",
          fontSize: 'clamp(1rem, 2.8vw, 1.32rem)',
          fontWeight: 300,
          color: '#f2ecff',
          opacity: loaded ? 0.94 : 0,
          transform: loaded ? 'translateY(0)' : 'translateY(6px)',
          transition: 'opacity 0.65s ease, transform 0.65s cubic-bezier(0.16, 1, 0.3, 1)',
          letterSpacing: '0.07em',
          textAlign: 'center',
          textShadow: '0 2px 24px rgba(5,5,16,0.85)',
          padding: '0 2rem',
          marginBottom: 38,
        }}
      >
        Something is waiting for you
      </p>

      {/* Tap to begin gate */}
      <button
        type="button"
        onClick={handleEnter}
        disabled={entering}
        aria-busy={entering}
        aria-label="Tap to begin"
        style={{
          fontFamily: "'Space Grotesk', system-ui, sans-serif",
          fontSize: 'clamp(0.78rem, 2vw, 0.9rem)',
          fontWeight: 500,
          letterSpacing: '0.18em',
          textTransform: 'uppercase',
          color: '#f4efff',
          background: 'rgba(106,61,232,0.14)',
          backdropFilter: 'blur(8px)',
          border: '1px solid rgba(145,112,255,0.48)',
          borderRadius: 999,
          padding: '15px 46px',
          cursor: entering ? 'default' : 'pointer',
          opacity: loaded ? (entering ? 0.5 : 0.96) : 0,
          transition: 'all 0.55s cubic-bezier(0.16, 1, 0.3, 1)',
          boxShadow: '0 0 28px rgba(106,61,232,0.18)',
          position: 'relative',
          overflow: 'hidden',
        }}
        onMouseEnter={(e) => {
          if (!entering) {
            e.currentTarget.style.borderColor = 'rgba(180,158,255,0.85)';
            e.currentTarget.style.background = 'rgba(106,61,232,0.26)';
            e.currentTarget.style.boxShadow = '0 0 36px rgba(106,61,232,0.34)';
          }
        }}
        onMouseLeave={(e) => {
          e.currentTarget.style.borderColor = 'rgba(145,112,255,0.48)';
          e.currentTarget.style.background = 'rgba(106,61,232,0.14)';
          e.currentTarget.style.boxShadow = '0 0 28px rgba(106,61,232,0.18)';
        }}
      >
        {entering ? 'Preparing...' : 'Begin'}
      </button>
    </div>
  );
}
