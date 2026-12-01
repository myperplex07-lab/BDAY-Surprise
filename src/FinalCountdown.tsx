import React, { useEffect, useRef, useState } from 'react';
import { useAppStore } from './store';
import { getMsUntilUnlock } from './clock';
import { AudioEngine } from './audio';
import { vibrate } from './helpers';

export function FinalCountdown() {
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const [currentNumber, setCurrentNumber] = useState(10);
  const [silence, setSilence] = useState(false);
  const [opacity, setOpacity] = useState(0);
  const [letterbox, setLetterbox] = useState(false);
  const [numberVisible, setNumberVisible] = useState(true);

  const currentNumberRef = useRef(11);
  const lastBeatRef = useRef(11);
  const silencedRef = useRef(false);

  // Cinema framing entrance
  useEffect(() => {
    const t = setTimeout(() => setOpacity(1), 40);
    const lb = setTimeout(() => setLetterbox(true), 120);
    return () => {
      clearTimeout(t);
      clearTimeout(lb);
    };
  }, []);

  // Single mount RAF loop — never resets per second
  useEffect(() => {
    let rafId = 0;
    let pulseTimeout: ReturnType<typeof setTimeout> | null = null;
    let stopped = false;

    function tick() {
      if (stopped) return;

      const ms = getMsUntilUnlock();
      const secondsLeft = Math.ceil(ms / 1000);
      const clamped = Math.max(1, Math.min(10, secondsLeft));

      // Enter dramatic hush in the final ~750ms right before midnight
      if (ms <= 750 && !silencedRef.current) {
        silencedRef.current = true;
        setSilence(true);
        try {
          AudioEngine.getInstance().fadeToSilence(0.22);
        } catch {
          /* ignore */
        }
      }

      if (ms > 750 && clamped !== currentNumberRef.current) {
        currentNumberRef.current = clamped;
        setCurrentNumber(clamped);

        setNumberVisible(false);
        if (pulseTimeout) clearTimeout(pulseTimeout);
        pulseTimeout = setTimeout(() => {
          if (!stopped) setNumberVisible(true);
        }, 70);
      }

      if (ms > 750 && clamped < lastBeatRef.current && clamped >= 1) {
        lastBeatRef.current = clamped;
        try {
          AudioEngine.getInstance().playCountdownBeat(clamped);
        } catch {
          /* ignore */
        }
        vibrate(clamped <= 3 ? [30, 20, 30] : 20);
      }

      if (ms > 0) {
        rafId = requestAnimationFrame(tick);
      }
    }

    rafId = requestAnimationFrame(tick);

    return () => {
      stopped = true;
      cancelAnimationFrame(rafId);
      if (pulseTimeout) clearTimeout(pulseTimeout);
    };
  }, []);

  const numberScale = currentNumber <= 3 ? 1.18 + (3 - currentNumber) * 0.14 : 1;
  const numberGlow = currentNumber <= 5 ? 0.5 + (5 - currentNumber) * 0.14 : 0.3;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 30,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        opacity,
        transition: 'opacity 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
        pointerEvents: 'none',
      }}
    >
      {/* Letterbox bars */}
      <div
        className="letterbox-bar letterbox-top"
        style={{ height: letterbox ? 'clamp(32px, 6.5vh, 64px)' : 0 }}
      />
      <div
        className="letterbox-bar letterbox-bottom"
        style={{ height: letterbox ? 'clamp(32px, 6.5vh, 64px)' : 0 }}
      />

      {/* Vignette overlay */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: silence
            ? 'radial-gradient(circle at 50% 50%, rgba(5,5,16,0.35) 0%, rgba(5,5,16,0.92) 72%)'
            : `radial-gradient(ellipse at 50% 50%, rgba(5,5,16,0.28) 12%, rgba(5,5,16,${0.48 + (10 - currentNumber) * 0.045}) 100%)`,
          transition: 'background 0.35s ease',
          pointerEvents: 'none',
        }}
      />

      {/* Final 10s numeral */}
      {!silence && (
        <div
          className="tabular-nums"
          style={{
            fontFamily: "'Space Grotesk', sans-serif",
            fontSize: 'clamp(6rem, 30vw, 16rem)',
            fontWeight: 300,
            color: '#e8e0ff',
            lineHeight: 1,
            textAlign: 'center',
            transform: `scale(${numberVisible ? numberScale : 0.84})`,
            opacity: numberVisible ? 1 : 0,
            transition: reducedMotion
              ? 'all 0.15s ease'
              : 'transform 0.38s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.12s ease',
            textShadow: `
              0 0 ${32 + numberGlow * 80}px rgba(106,61,232,${numberGlow}),
              0 0 ${64 + numberGlow * 120}px rgba(106,61,232,${numberGlow * 0.6}),
              0 0 ${110 + numberGlow * 190}px rgba(106,61,232,${numberGlow * 0.3})
            `,
            filter: currentNumber <= 3 ? `brightness(${1 + (3 - currentNumber) * 0.18})` : 'none',
          }}
        >
          {currentNumber}
        </div>
      )}

      {/* Dramatic breathless singularity right before midnight */}
      {silence && (
        <div
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: '#fff8f0',
            boxShadow: '0 0 28px 14px rgba(232,224,255,0.45), 0 0 64px 28px rgba(106,61,232,0.4)',
            transition: 'transform 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
            transform: 'scale(1.25)',
          }}
        />
      )}

      {/* Edge glow */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          boxShadow: silence
            ? 'inset 0 0 120px 24px rgba(5,5,16,0.9)'
            : `inset 0 0 ${40 + (10 - currentNumber) * 14}px ${10 + (10 - currentNumber) * 4}px rgba(106,61,232,${0.12 + (10 - currentNumber) * 0.04})`,
          transition: 'box-shadow 0.35s ease',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
