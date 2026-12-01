import React, { useEffect } from 'react';
import { useAppStore } from './store';
import { ErrorBoundary } from './ErrorBoundary';
import { Gate } from './Gate';
import { Locked } from './Locked';
import { ThreeCanvas } from './ThreeCanvas';
import { FinalCountdown } from './FinalCountdown';
import { Experience } from './Experience';
import { Afterglow } from './Afterglow';
import { Fallback2DExperience } from './Fallback';
import { getUnlockTimestamp } from './config';

// ─── Phase Renderer ───

function PhaseRenderer() {
  const phase = useAppStore((s) => s.phase);
  const webglAvailable = useAppStore((s) => s.webglAvailable);
  const replayNonce = useAppStore((s) => s.replayNonce);

  // Gate + Locked + Final Countdown share the live cosmic canvas seamlessly
  if (phase === 'gate' || phase === 'locked' || phase === 'final60' || phase === 'final10') {
    return (
      <>
        {webglAvailable ? <ThreeCanvas /> : <Fallback2DExperience />}
        {phase === 'gate' && <Gate />}
        {phase !== 'gate' && <Locked />}
        {phase === 'final10' && <FinalCountdown />}
      </>
    );
  }

  // Crossing / experience phases
  if (phase === 'crossing' || phase === 'act1' || phase === 'act2' || phase === 'act3') {
    return <Experience key={replayNonce} />;
  }

  // Afterglow
  if (phase === 'afterglow') {
    return <Afterglow />;
  }

  return null;
}

// ─── Reduced Motion Listener ───

function ReducedMotionListener() {
  const setReducedMotion = useAppStore((s) => s.setReducedMotion);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const handler = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [setReducedMotion]);

  return null;
}

// ─── Skip to Afterglow for Return Visitors ───

function ReturnVisitorCheck() {
  const setPhase = useAppStore((s) => s.setPhase);
  const hasVisited = useAppStore((s) => s.hasVisited);
  const rehearsalMode = useAppStore((s) => s.rehearsalMode);
  const phase = useAppStore((s) => s.phase);

  useEffect(() => {
    // Only redirect return visitors on initial mount when NOT in rehearsal mode
    if (phase === 'gate' && hasVisited && !rehearsalMode && Date.now() >= getUnlockTimestamp()) {
      setPhase('afterglow');
    }
  }, [phase, hasVisited, rehearsalMode, setPhase]);

  return null;
}

// ─── App ───

export default function App() {
  return (
    <ErrorBoundary>
      <ReducedMotionListener />
      <ReturnVisitorCheck />
      <PhaseRenderer />
    </ErrorBoundary>
  );
}
