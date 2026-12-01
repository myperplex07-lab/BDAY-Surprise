import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { EffectComposer, Bloom, Vignette, Noise, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { useAppStore } from './store';
import { ErrorBoundary } from './ErrorBoundary';
import { AudioEngine } from './audio';
import {
  captureKeepsake,
  downloadDataUrl,
  sampleTextFormation,
  sampleHaloFormation,
  sampleHorizonFormation,
  createTapRipple,
  initCursorGlow,
  vibrate,
} from './helpers';
import { goldParticleVertex, goldParticleFragment, backdropVertex, backdropFragment } from './shaders';
import { Fallback2DExperience } from './Fallback';

type AfterglowFormation = 'cosmos' | 'twentytwo' | 'halo' | 'horizon';

const FORMATIONS: { id: AfterglowFormation; label: string }[] = [
  { id: 'cosmos', label: 'Cosmos' },
  { id: 'twentytwo', label: '22' },
  { id: 'halo', label: 'Halo' },
  { id: 'horizon', label: 'Horizon' },
];

// ─── Warm Afterglow Backdrop ───

function AfterglowBackdrop({ micRef }: { micRef: { current: boolean } }) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWarmth: { value: 1.0 },
      uAudio: { value: 0.0 },
      uBurst: { value: 0.45 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    }),
    [],
  );

  useFrame((_, rawDelta) => {
    if (!matRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    const audio = AudioEngine.getInstance().getAudioEnergy();
    const mic = micRef.current ? AudioEngine.getInstance().getMicLevel() : 0;

    matRef.current.uniforms.uTime.value += delta * (reducedMotion ? 0.25 : 1.0);
    matRef.current.uniforms.uAudio.value = Math.min(1, audio.overall * 0.8 + mic * 0.9);
  });

  return (
    <mesh position={[0, 0, -18]} scale={[42, 28, 1]}>
      <planeGeometry args={[1, 1]} />
      <shaderMaterial
        ref={matRef}
        vertexShader={backdropVertex}
        fragmentShader={backdropFragment}
        uniforms={uniforms}
        depthWrite={false}
      />
    </mesh>
  );
}

// ─── Interactive GPU Morphing Particles ───

function InteractiveParticles({
  formation,
  pointerRef,
  holdRef,
  micRef,
}: {
  formation: AfterglowFormation;
  pointerRef: { current: { x: number; y: number; active: number } };
  holdRef: { current: number };
  micRef: { current: boolean };
}) {
  const geoRef = useRef<THREE.BufferGeometry>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const pointsRef = useRef<THREE.Points>(null);
  const { viewport } = useThree();
  const qualityTier = useAppStore((s) => s.qualityTier);
  const dpr = useAppStore((s) => s.dpr);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const MAX_COUNT = 45000;
  const activeCount = qualityTier === 'low' ? 12000 : qualityTier === 'medium' ? 28000 : MAX_COUNT;

  const { positions, sizes, phases, lives, haloFormation, targetBuffer } = useMemo(() => {
    const positions = new Float32Array(MAX_COUNT * 3);
    const sizes = new Float32Array(MAX_COUNT);
    const phases = new Float32Array(MAX_COUNT);
    const lives = new Float32Array(MAX_COUNT);

    for (let i = 0; i < MAX_COUNT; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = Math.pow(Math.random(), 0.5) * 11;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      sizes[i] = 0.35 + Math.random() * 1.7;
      phases[i] = Math.random();
      lives[i] = 0.35 + Math.random() * 0.65;
    }

    const haloFormation = sampleHaloFormation(MAX_COUNT, 3.3);
    const targetBuffer = new Float32Array(haloFormation);
    return { positions, sizes, phases, lives, haloFormation, targetBuffer };
  }, []);

  const [fontsVersion, setFontsVersion] = useState(0);

  useEffect(() => {
    let active = true;
    document.fonts?.ready
      .then(() => {
        if (active) setFontsVersion((v) => v + 1);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const formations = useMemo(
    () => ({
      cosmos: haloFormation,
      halo: haloFormation,
      twentytwo: sampleTextFormation('22', MAX_COUNT, 7.6, 4.3),
      horizon: sampleHorizonFormation(MAX_COUNT),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [haloFormation, fontsVersion],
  );

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uDpr: { value: dpr },
      uMorph: { value: 0 },
      uAudio: { value: 0 },
      uScatter: { value: 0 },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uHoldPower: { value: 0 },
      uPointerActive: { value: 0 },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (matRef.current) matRef.current.uniforms.uDpr.value = dpr;
  }, [dpr]);

  useEffect(() => {
    if (geoRef.current) geoRef.current.setDrawRange(0, activeCount);
  }, [activeCount]);

  useEffect(() => {
    if (!geoRef.current) return;
    const attr = geoRef.current.getAttribute('aTarget') as THREE.BufferAttribute;
    if (attr) {
      (attr.array as Float32Array).set(formations[formation]);
      attr.needsUpdate = true;
    }
  }, [formation, formations]);

  const targetMorph = formation === 'cosmos' ? 0.0 : formation === 'twentytwo' ? 1.0 : 0.96;

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.3 : 1.0;

    if (pointsRef.current) {
      const responsiveScale = formation === 'twentytwo' ? Math.min(1.0, Math.max(0.54, viewport.width / 8.8)) : 1.0;
      pointsRef.current.scale.x += (responsiveScale - pointsRef.current.scale.x) * delta * 3;
      pointsRef.current.scale.y += (responsiveScale - pointsRef.current.scale.y) * delta * 3;
    }

    if (!matRef.current) return;
    const audio = AudioEngine.getInstance().getAudioEnergy();
    const mic = micRef.current ? AudioEngine.getInstance().getMicLevel() : 0;
    const u = matRef.current.uniforms;

    u.uTime.value += delta * speed;
    u.uMorph.value += (targetMorph - u.uMorph.value) * delta * 4.2;
    u.uAudio.value = Math.min(1, audio.overall * 0.85 + mic * 0.95);

    const ptr = pointerRef.current;
    u.uPointer.value.lerp(new THREE.Vector2(ptr.x, ptr.y), delta * 7);
    u.uPointerActive.value += (ptr.active - u.uPointerActive.value) * delta * 5;
    u.uHoldPower.value += (holdRef.current - u.uHoldPower.value) * delta * 5;
  });

  const posArgs = useMemo(() => [positions, 3] as [Float32Array, number], [positions]);
  const sizeArgs = useMemo(() => [sizes, 1] as [Float32Array, number], [sizes]);
  const phaseArgs = useMemo(() => [phases, 1] as [Float32Array, number], [phases]);
  const lifeArgs = useMemo(() => [lives, 1] as [Float32Array, number], [lives]);
  const targetArgs = useMemo(() => [targetBuffer, 3] as [Float32Array, number], [targetBuffer]);

  return (
    <points ref={pointsRef} frustumCulled={false}>
      <bufferGeometry ref={geoRef}>
        <bufferAttribute attach="attributes-position" args={posArgs} />
        <bufferAttribute attach="attributes-aSize" args={sizeArgs} />
        <bufferAttribute attach="attributes-aPhase" args={phaseArgs} />
        <bufferAttribute attach="attributes-aLife" args={lifeArgs} />
        <bufferAttribute attach="attributes-aTarget" args={targetArgs} />
      </bufferGeometry>
      <shaderMaterial
        ref={matRef}
        vertexShader={goldParticleVertex}
        fragmentShader={goldParticleFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

// ─── Floating Golden Embers ───

function AfterglowEmbers() {
  const instRef = useRef<THREE.InstancedMesh>(null);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const count = qualityTier === 'low' ? 60 : 180;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const timeRef = useRef(0);

  const seeds = useMemo(
    () =>
      Array.from({ length: 180 }, () => ({
        r: 2.6 + Math.random() * 7.5,
        a: Math.random() * Math.PI * 2,
        y: (Math.random() - 0.5) * 6,
        speed: 0.08 + Math.random() * 0.22,
        scale: 0.009 + Math.random() * 0.015,
        phase: Math.random() * Math.PI * 2,
      })),
    [],
  );

  useEffect(() => {
    if (instRef.current) {
      instRef.current.count = count;
    }
  }, [count]);

  useFrame((_, rawDelta) => {
    if (!instRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    timeRef.current += delta * (reducedMotion ? 0.3 : 1.0);
    const t = timeRef.current;

    for (let i = 0; i < count; i++) {
      const s = seeds[i];
      const angle = s.a + t * s.speed;
      dummy.position.set(
        Math.cos(angle) * s.r,
        s.y + Math.sin(t * 0.5 + s.phase) * 0.5,
        Math.sin(angle) * s.r - 1.5,
      );
      dummy.rotation.set(t * 0.4 + s.phase, angle, 0);
      dummy.scale.set(s.scale * 0.55, s.scale * 1.75, s.scale * 0.55);
      dummy.updateMatrix();
      instRef.current.setMatrixAt(i, dummy.matrix);
    }
    instRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={instRef} args={[undefined, undefined, 180]}>
      <octahedronGeometry args={[1, 0]} />
      <meshStandardMaterial
        color="#f5e6cc"
        emissive="#c9a84c"
        emissiveIntensity={1.6}
        roughness={0.25}
        metalness={0.8}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

// ─── Afterglow 3D Scene ───

function AfterglowScene({
  formation,
  pointerRef,
  holdRef,
  tiltRef,
  micRef,
}: {
  formation: AfterglowFormation;
  pointerRef: { current: { x: number; y: number; active: number } };
  holdRef: { current: number };
  tiltRef: { current: { x: number; y: number } };
  micRef: { current: boolean };
}) {
  const { camera } = useThree();
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const timeRef = useRef(0);

  useEffect(() => {
    camera.position.set(0, 0, 8.2);
  }, [camera]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    timeRef.current += delta * (reducedMotion ? 0.25 : 1.0);
    const ptr = pointerRef.current;
    const tilt = tiltRef.current;

    const targetX = Math.sin(timeRef.current * 0.08) * 0.35 + ptr.x * 0.5 * ptr.active + tilt.x * 0.7;
    const targetY = Math.cos(timeRef.current * 0.06) * 0.22 + ptr.y * 0.35 * ptr.active + tilt.y * 0.5;

    camera.position.x += (targetX - camera.position.x) * delta * 1.5;
    camera.position.y += (targetY - camera.position.y) * delta * 1.5;
    camera.lookAt(0, 0, 0);
  });

  return (
    <>
      <ambientLight intensity={0.18} color="#c9a84c" />
      <pointLight position={[0, 0, 3]} intensity={1.4} color="#e8a849" distance={18} />

      <Environment resolution={128} frames={1}>
        <Lightformer form="ring" intensity={2.2} color="#c9a84c" scale={8} position={[0, 3, -5]} />
        <Lightformer form="circle" intensity={1.6} color="#fff8f0" scale={4} position={[4, 3, 4]} />
      </Environment>

      <AfterglowBackdrop micRef={micRef} />
      <InteractiveParticles
        formation={formation}
        pointerRef={pointerRef}
        holdRef={holdRef}
        micRef={micRef}
      />
      <AfterglowEmbers />

      {qualityTier !== 'low' && (
        <EffectComposer multisampling={0}>
          <Bloom
            intensity={0.82}
            luminanceThreshold={0.94}
            luminanceSmoothing={0.45}
            mipmapBlur
          />
          <Vignette offset={0.28} darkness={0.42} blendFunction={BlendFunction.NORMAL} />
          <Noise
            premultiply
            blendFunction={BlendFunction.ADD}
            opacity={qualityTier === 'high' ? 0.018 : 0}
          />
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
        </EffectComposer>
      )}
    </>
  );
}

// ─── Main Afterglow Component ───

export function Afterglow() {
  const triggerReplay = useAppStore((s) => s.triggerReplay);
  const soundEnabled = useAppStore((s) => s.soundEnabled);
  const toggleSound = useAppStore((s) => s.toggleSound);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const setQualityTier = useAppStore((s) => s.setQualityTier);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const setReducedMotion = useAppStore((s) => s.setReducedMotion);
  const webglAvailable = useAppStore((s) => s.webglAvailable);
  const dpr = useAppStore((s) => s.dpr);

  const [formation, setFormation] = useState<AfterglowFormation>('cosmos');
  const [showControls, setShowControls] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [opacity, setOpacity] = useState(0);
  const [keepsakeMsg, setKeepsakeMsg] = useState('');
  const [micActive, setMicActive] = useState(false);
  const [micSupported] = useState(
    () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia,
  );

  const pointerRef = useRef({ x: 0, y: 0, active: 0 });
  const holdRef = useRef(0);
  const tiltRef = useRef({ x: 0, y: 0 });
  const micRef = useRef(false);
  const lastChimeTsRef = useRef(0);
  const chimeIdxRef = useRef(0);

  micRef.current = micActive;

  useEffect(() => {
    document.title = 'Happy 22nd Birthday';
    initCursorGlow();
    const t = setTimeout(() => setOpacity(1), 220);
    const c = setTimeout(() => setShowControls(true), 1200);
    return () => {
      clearTimeout(t);
      clearTimeout(c);
    };
  }, []);

  // Arm or resume afterglow score cleanly
  const ensureAudioPlaying = useCallback(async () => {
    const audio = AudioEngine.getInstance();
    if (!audio.isRunning()) {
      await audio.init();
      audio.setEnabled(soundEnabled);
    }
    if (soundEnabled && audio.isRunning()) {
      audio.startScore('afterglow');
    }
  }, [soundEnabled]);

  useEffect(() => {
    const audio = AudioEngine.getInstance();
    if (audio.isRunning()) {
      audio.startScore('afterglow');
    }
    return () => {
      try {
        audio.setGatherHold(false, 0);
        audio.disableMicrophone();
      } catch {
        /* ignore */
      }
    };
  }, []);

  // Device tilt parallax
  useEffect(() => {
    function onOrient(e: DeviceOrientationEvent) {
      if (e.gamma == null || e.beta == null) return;
      tiltRef.current.x = Math.max(-1, Math.min(1, e.gamma / 35));
      tiltRef.current.y = Math.max(-1, Math.min(1, (e.beta - 35) / 35));
    }
    window.addEventListener('deviceorientation', onOrient, { passive: true });
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    pointerRef.current = {
      x: (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
      y: -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1),
      active: 1,
    };

    if (holdRef.current > 0.1) {
      const now = Date.now();
      if (now - lastChimeTsRef.current > 240) {
        lastChimeTsRef.current = now;
        try {
          AudioEngine.getInstance().playChime(chimeIdxRef.current++);
        } catch {
          /* ignore */
        }
      }
    }
  }, []);

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      if ((e.target as HTMLElement)?.closest('button')) return;
      void ensureAudioPlaying();

      pointerRef.current = {
        x: (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
        y: -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1),
        active: 1,
      };
      holdRef.current = 0.85;
      createTapRipple(e.clientX, e.clientY, true);
      vibrate(14);
      try {
        AudioEngine.getInstance().playChime(chimeIdxRef.current++);
      } catch {
        /* ignore */
      }
    },
    [ensureAudioPlaying],
  );

  const handlePointerUp = useCallback(() => {
    holdRef.current = 0;
  }, []);

  const handleReplay = useCallback(() => {
    try {
      AudioEngine.getInstance().disableMicrophone();
    } catch {
      /* ignore */
    }
    setMicActive(false);
    vibrate([30, 20, 60]);
    triggerReplay();

    // Arm audio synchronously on click gesture without delaying visual transition
    void ensureAudioPlaying().then(() => {
      try {
        AudioEngine.getInstance().playImpact();
      } catch {
        /* ignore */
      }
    });
  }, [ensureAudioPlaying, triggerReplay]);

  const handleKeepsake = useCallback(() => {
    const dataUrl = captureKeepsake();
    if (dataUrl) {
      downloadDataUrl(dataUrl, 'birthday-22-keepsake.png');
      setKeepsakeMsg('Saved');
      setTimeout(() => setKeepsakeMsg(''), 2200);
    } else {
      setKeepsakeMsg('Unavailable');
      setTimeout(() => setKeepsakeMsg(''), 2200);
    }
  }, []);

  const handleSoundToggle = useCallback(async () => {
    const next = !soundEnabled;
    toggleSound();
    const audio = AudioEngine.getInstance();
    if (!audio.isRunning() && next) {
      await audio.init();
      audio.setEnabled(true);
      audio.startScore('afterglow');
    } else {
      audio.setEnabled(next);
    }
  }, [soundEnabled, toggleSound]);

  const handleToggleMic = useCallback(async () => {
    if (micActive) {
      AudioEngine.getInstance().disableMicrophone();
      setMicActive(false);
    } else {
      const ok = await AudioEngine.getInstance().enableMicrophone();
      setMicActive(ok);
    }
  }, [micActive]);

  const handleFormationCycle = useCallback((nextForm: AfterglowFormation) => {
    setFormation(nextForm);
    void ensureAudioPlaying().then(() => {
      try {
        AudioEngine.getInstance().playChime(chimeIdxRef.current++);
      } catch {
        /* ignore */
      }
    });
  }, [ensureAudioPlaying]);

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        opacity,
        transition: 'opacity 1.4s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {/* 3D Canvas or Interactive Warm 2D Fallback */}
      {webglAvailable ? (
        <ErrorBoundary fallback={<Fallback2DExperience warm interactive />}>
          <div style={{ position: 'fixed', inset: 0, zIndex: 0 }}>
            <Canvas
              dpr={[1, dpr]}
              gl={{
                antialias: false,
                alpha: true,
                powerPreference: 'high-performance',
                preserveDrawingBuffer: true,
              }}
              camera={{ fov: 55, near: 0.1, far: 100, position: [0, 0, 8.2] }}
              style={{ background: '#050510' }}
            >
              <AfterglowScene
                formation={formation}
                pointerRef={pointerRef}
                holdRef={holdRef}
                tiltRef={tiltRef}
                micRef={micRef}
              />
            </Canvas>
          </div>
        </ErrorBoundary>
      ) : (
        <Fallback2DExperience warm interactive />
      )}

      {/* Subtle header greeting */}
      <div
        style={{
          position: 'fixed',
          top: 'clamp(22px, 4.5vh, 42px)',
          left: '50%',
          transform: 'translateX(-50%)',
          textAlign: 'center',
          pointerEvents: 'none',
          zIndex: 20,
          width: 'calc(100vw - 32px)',
          opacity: showControls ? 0.92 : 0,
          transition: 'opacity 1.2s ease',
        }}
      >
        <div
          style={{
            fontFamily: "'Space Grotesk', system-ui, sans-serif",
            fontSize: 'clamp(0.88rem, 2.3vw, 1.08rem)',
            fontWeight: 500,
            letterSpacing: '0.18em',
            textTransform: 'uppercase',
            color: '#d9b55c',
            textShadow: '0 1px 16px rgba(5,5,16,0.7)',
          }}
        >
          Happy 22nd Birthday
        </div>
        <div
          style={{
            fontFamily: "'Inter', system-ui, sans-serif",
            fontSize: '0.72rem',
            color: '#f5e6cc',
            opacity: 0.68,
            marginTop: 5,
            letterSpacing: '0.05em',
            textShadow: '0 1px 12px rgba(5,5,16,0.75)',
          }}
        >
          23 begins here · Touch, hold, or drag to shape the light
        </div>
      </div>

      {/* Formation selector pills */}
      {showControls && webglAvailable && (
        <div
          style={{
            position: 'fixed',
            bottom: 'clamp(84px, 14vh, 118px)',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            gap: 6,
            padding: '4px',
            background: 'rgba(10, 10, 26, 0.72)',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(201,168,76,0.24)',
            borderRadius: 999,
            zIndex: 25,
          }}
        >
          {FORMATIONS.map((f) => {
            const active = formation === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => handleFormationCycle(f.id)}
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '0.64rem',
                  letterSpacing: '0.05em',
                  padding: '5px 12px',
                  borderRadius: 999,
                  border: 'none',
                  background: active ? 'rgba(201,168,76,0.28)' : 'transparent',
                  color: active ? '#fff8f0' : 'rgba(245,230,204,0.58)',
                  cursor: 'pointer',
                  transition: 'all 0.25s ease',
                }}
              >
                {f.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Control bar */}
      {showControls && (
        <div
          style={{
            position: 'fixed',
            bottom: 'clamp(16px, 3.6vh, 34px)',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'center',
            gap: '8px',
            alignItems: 'center',
            zIndex: 25,
            width: 'max-content',
            maxWidth: 'calc(100vw - 24px)',
          }}
        >
          <ControlButton onClick={handleReplay} label="Replay from the start">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="1 4 1 10 7 10" />
              <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
            </svg>
          </ControlButton>

          <ControlButton onClick={handleKeepsake} label={keepsakeMsg || 'Keepsake'}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </ControlButton>

          <ControlButton onClick={handleSoundToggle} label={soundEnabled ? 'Sound on' : 'Sound off'}>
            {soundEnabled ? (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
              </svg>
            ) : (
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <line x1="23" y1="9" x2="17" y2="15" />
                <line x1="17" y1="9" x2="23" y2="15" />
              </svg>
            )}
          </ControlButton>

          <ControlButton onClick={() => setShowSettings((s) => !s)} label="Settings">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
            </svg>
          </ControlButton>
        </div>
      )}

      {/* Settings panel */}
      {showSettings && (
        <div
          style={{
            position: 'fixed',
            bottom: 'clamp(135px, 20vh, 175px)',
            left: '50%',
            transform: 'translateX(-50%)',
            background: 'rgba(10,10,24,0.9)',
            backdropFilter: 'blur(12px)',
            border: '1px solid rgba(201,168,76,0.28)',
            borderRadius: 12,
            padding: '14px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            zIndex: 30,
            minWidth: 230,
          }}
        >
          <SettingRow
            label="Quality"
            value={qualityTier}
            options={['low', 'medium', 'high']}
            onChange={(v) => setQualityTier(v as 'low' | 'medium' | 'high')}
          />
          <SettingRow
            label="Reduced motion"
            value={reducedMotion ? 'on' : 'off'}
            options={['off', 'on']}
            onChange={(v) => setReducedMotion(v === 'on')}
          />
          {micSupported && (
            <SettingRow
              label="Microphone"
              value={micActive ? 'on' : 'off'}
              options={['off', 'on']}
              onChange={() => {
                void handleToggleMic();
              }}
            />
          )}
        </div>
      )}
    </div>
  );
}

// ─── Control Button ───

function ControlButton({
  onClick,
  label,
  children,
}: {
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 4,
        background: 'rgba(15,12,24,0.68)',
        backdropFilter: 'blur(8px)',
        border: '1px solid rgba(201,168,76,0.24)',
        borderRadius: 10,
        padding: '8px 12px',
        color: '#fff8f0',
        cursor: 'pointer',
        transition: 'all 0.25s ease',
        minWidth: 56,
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.background = 'rgba(201,168,76,0.22)';
        e.currentTarget.style.borderColor = 'rgba(201,168,76,0.5)';
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.background = 'rgba(15,12,24,0.68)';
        e.currentTarget.style.borderColor = 'rgba(201,168,76,0.24)';
      }}
    >
      {children}
      <span
        style={{
          fontFamily: "'Inter', sans-serif",
          fontSize: '0.56rem',
          opacity: 0.72,
          letterSpacing: '0.03em',
          whiteSpace: 'nowrap',
        }}
      >
        {label}
      </span>
    </button>
  );
}

// ─── Setting Row ───

function SettingRow({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (v: string) => void;
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 14 }}>
      <span style={{ fontFamily: "'Inter', sans-serif", fontSize: '0.7rem', color: '#f5e6cc', opacity: 0.8 }}>
        {label}
      </span>
      <div style={{ display: 'flex', gap: 4 }}>
        {options.map((opt) => (
          <button
            key={opt}
            type="button"
            onClick={() => onChange(opt)}
            style={{
              fontFamily: "'Inter', sans-serif",
              fontSize: '0.62rem',
              padding: '3px 9px',
              borderRadius: 6,
              border: '1px solid',
              borderColor: value === opt ? 'rgba(201,168,76,0.65)' : 'rgba(201,168,76,0.2)',
              background: value === opt ? 'rgba(201,168,76,0.24)' : 'transparent',
              color: '#fff8f0',
              opacity: value === opt ? 1 : 0.55,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
              textTransform: 'capitalize',
            }}
          >
            {opt}
          </button>
        ))}
      </div>
    </div>
  );
}
