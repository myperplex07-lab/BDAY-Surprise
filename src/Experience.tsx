import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer } from '@react-three/drei';
import { EffectComposer, Bloom, ChromaticAberration, Vignette, Noise, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import gsap from 'gsap';
import { SplitText } from 'gsap/SplitText';
import { useAppStore } from './store';
import { ErrorBoundary } from './ErrorBoundary';
import { AudioEngine } from './audio';
import { getDaysLived, getHoursLived, getOrbitBillionKm } from './config';
import {
  goldParticleVertex,
  goldParticleFragment,
  backdropVertex,
  backdropFragment,
} from './shaders';
import {
  sampleTextFormation,
  sampleHaloFormation,
  sampleHorizonFormation,
  vibrate,
  createTapRipple,
} from './helpers';
import { getNow } from './clock';
import { Fallback2DExperience } from './Fallback';

gsap.registerPlugin(SplitText);

type SceneBeat =
  | 'crossing'
  | 'act1_text'
  | 'act1_gather'
  | 'act2_text'
  | 'act2_chimes'
  | 'act3_text'
  | 'act3_ignite'
  | 'peak';

type FormationType = 'cosmos' | 'halo' | 'twentytwo' | 'horizon';

const CHIME_COUNT = 7;

// ─── Procedural Warm Dawn Backdrop ───

function WarmBackdrop({
  burstRef,
  energyRef,
}: {
  burstRef: { current: number };
  energyRef: { current: number };
}) {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWarmth: { value: 1.0 },
      uAudio: { value: 0.0 },
      uBurst: { value: 1.0 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    }),
    [],
  );

  useFrame((_, rawDelta) => {
    if (!matRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    const audio = AudioEngine.getInstance().getAudioEnergy();

    matRef.current.uniforms.uTime.value += delta * (reducedMotion ? 0.25 : 1.0);
    matRef.current.uniforms.uAudio.value = Math.min(1, audio.overall * 0.9 + energyRef.current * 0.5);
    matRef.current.uniforms.uBurst.value += (burstRef.current - matRef.current.uniforms.uBurst.value) * delta * 2.5;
  });

  return (
    <mesh position={[0, 0, -18]} scale={[44, 28, 1]}>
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

// ─── Instanced Crossing Shards & Golden Embers ───

function ShatteredShards({ beatRef, holdRef }: { beatRef: { current: SceneBeat }; holdRef: { current: number } }) {
  const instRef = useRef<THREE.InstancedMesh>(null);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const count = qualityTier === 'low' ? 180 : qualityTier === 'medium' ? 380 : 620;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const timeRef = useRef(0);

  const shards = useMemo(() => {
    return Array.from({ length: 620 }, (_, i) => {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const dir = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi),
      );
      return {
        dir,
        radius: 3.6 + Math.random() * 8.0,
        speed: 0.35 + Math.random() * 1.1,
        rotSpeed: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(1.8),
        scale: (i < 160 ? 0.014 : 0.008) + Math.random() * 0.015,
        phase: Math.random() * Math.PI * 2,
      };
    });
  }, []);

  useEffect(() => {
    if (instRef.current) {
      instRef.current.count = count;
    }
  }, [count]);

  useFrame((_, rawDelta) => {
    if (!instRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    const speedMul = reducedMotion ? 0.3 : 1.0;
    timeRef.current += delta * speedMul;
    const t = timeRef.current;
    const beat = beatRef.current;
    const hold = holdRef.current;
    const audio = AudioEngine.getInstance().getAudioEnergy();

    const isPeak = beat === 'peak' || beat === 'act3_ignite';
    const crossingSpread = beat === 'crossing' ? Math.min(1, t * 0.38) : 1.0;

    for (let i = 0; i < count; i++) {
      const s = shards[i];
      if (beat === 'crossing') {
        const dist = crossingSpread * (3.0 + s.speed * 7.0);
        dummy.position.copy(s.dir).multiplyScalar(dist);
        dummy.position.y += Math.sin(t + s.phase) * 0.22;
      } else {
        const pull = 1.0 - hold * 0.35;
        const r = s.radius * pull;
        const a = s.phase + t * 0.1 * s.speed;
        dummy.position.set(
          Math.cos(a) * r,
          Math.sin(t * 0.42 + s.phase) * 3.0 + (isPeak ? ((t * 0.6 + i) % 8) - 4 : 0),
          Math.sin(a) * r - 2.2,
        );
      }
      dummy.rotation.set(t * s.rotSpeed.x, t * s.rotSpeed.y, t * s.rotSpeed.z);
      const pulse = 1.0 + audio.high * 0.4 + (beat === 'crossing' ? 0.4 : 0);
      const sc = s.scale * pulse;
      dummy.scale.set(sc * 0.55, sc * 1.85, sc * 0.55);
      dummy.updateMatrix();
      instRef.current.setMatrixAt(i, dummy.matrix);
    }
    instRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={instRef} args={[undefined, undefined, 620]}>
      <octahedronGeometry args={[1, 0]} />
      <meshStandardMaterial
        color="#f5e6cc"
        emissive="#e8a849"
        emissiveIntensity={2.1}
        roughness={0.2}
        metalness={0.85}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

// ─── Gold GPU Morphing Particles ───

function GoldSceneParticles({
  formation,
  morphTarget,
  pointerRef,
  holdRef,
  scatterRef,
  energyRef,
}: {
  formation: FormationType;
  morphTarget: number;
  pointerRef: { current: { x: number; y: number; active: number } };
  holdRef: { current: number };
  scatterRef: { current: number };
  energyRef: { current: number };
}) {
  const geoRef = useRef<THREE.BufferGeometry>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const pointsRef = useRef<THREE.Points>(null);
  const { viewport } = useThree();
  const qualityTier = useAppStore((s) => s.qualityTier);
  const dpr = useAppStore((s) => s.dpr);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const MAX_COUNT = 50000;
  const activeCount = qualityTier === 'low' ? 14000 : qualityTier === 'medium' ? 30000 : MAX_COUNT;

  const { positions, sizes, phases, lives, haloFormation, targetBuffer } = useMemo(() => {
    const positions = new Float32Array(MAX_COUNT * 3);
    const sizes = new Float32Array(MAX_COUNT);
    const phases = new Float32Array(MAX_COUNT);
    const lives = new Float32Array(MAX_COUNT);

    for (let i = 0; i < MAX_COUNT; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = Math.pow(Math.random(), 0.55) * 12;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      sizes[i] = 0.35 + Math.random() * 1.6;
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

  // Pre-sample targets cleanly once fonts are ready so "22" matches geometric display metrics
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
      uScatter: { value: 1.6 },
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

  const morphGoalRef = useRef(morphTarget);
  morphGoalRef.current = morphTarget;

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.3 : 1.0;

    if (pointsRef.current) {
      // Scale cleanly to keep "22" inside portrait mobile screens
      const responsiveScale = formation === 'twentytwo' ? Math.min(1.0, Math.max(0.54, viewport.width / 8.8)) : 1.0;
      pointsRef.current.scale.x += (responsiveScale - pointsRef.current.scale.x) * delta * 3;
      pointsRef.current.scale.y += (responsiveScale - pointsRef.current.scale.y) * delta * 3;
    }

    if (!matRef.current) return;
    const audio = AudioEngine.getInstance().getAudioEnergy();
    const u = matRef.current.uniforms;

    u.uTime.value += delta * speed;
    u.uMorph.value += (morphGoalRef.current - u.uMorph.value) * delta * 2.8;
    u.uScatter.value += (scatterRef.current - u.uScatter.value) * delta * 2.5;
    u.uAudio.value = Math.min(1, audio.overall * 0.9 + energyRef.current * 0.65);

    const ptr = pointerRef.current;
    u.uPointer.value.lerp(new THREE.Vector2(ptr.x, ptr.y), delta * 6);
    u.uPointerActive.value += (ptr.active - u.uPointerActive.value) * delta * 5;
    u.uHoldPower.value += (holdRef.current - u.uHoldPower.value) * delta * 4;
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

// ─── Cinematic Spline Camera Controller + Tilt Parallax ───

function SplineCameraController({
  beat,
  pointerRef,
  tiltRef,
}: {
  beat: SceneBeat;
  pointerRef: { current: { x: number; y: number; active: number } };
  tiltRef: { current: { x: number; y: number } };
}) {
  const { camera } = useThree();
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const spline = useMemo(
    () =>
      new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 11.5), // Crossing entrance
        new THREE.Vector3(0.4, 0.25, 9.2), // Act 1 text
        new THREE.Vector3(0, 0.1, 7.6), // Act 1 gather
        new THREE.Vector3(-0.35, 0.15, 7.8), // Act 2 "22" reveal
        new THREE.Vector3(0, -0.1, 6.9), // Act 2 chimes
        new THREE.Vector3(0.25, 0.2, 6.4), // Act 3 threshold
        new THREE.Vector3(0, 0.35, 5.4), // Act 3 ignite
        new THREE.Vector3(0, 0.15, 7.2), // Climax pull-back
      ]),
    [],
  );

  const progressMap: Record<SceneBeat, number> = {
    crossing: 0.0,
    act1_text: 0.16,
    act1_gather: 0.3,
    act2_text: 0.45,
    act2_chimes: 0.58,
    act3_text: 0.72,
    act3_ignite: 0.86,
    peak: 1.0,
  };

  const progressRef = useRef(0);
  const timeRef = useRef(0);
  const posTmp = useMemo(() => new THREE.Vector3(), []);

  useEffect(() => {
    camera.position.set(0, 0, 11.5);
  }, [camera]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.35 : 1.0;
    timeRef.current += delta * speed;

    const targetProg = progressMap[beat];
    progressRef.current += (targetProg - progressRef.current) * delta * 0.75;
    spline.getPointAt(Math.max(0, Math.min(1, progressRef.current)), posTmp);

    const ptr = pointerRef.current;
    const tilt = tiltRef.current;
    const parallaxX = (ptr.x * 0.55 * ptr.active + tilt.x * 0.8) * (reducedMotion ? 0.3 : 1);
    const parallaxY = (ptr.y * 0.35 * ptr.active + tilt.y * 0.5) * (reducedMotion ? 0.3 : 1);

    const shakeAmp = reducedMotion ? 0 : beat === 'crossing' ? 0.045 : beat === 'act3_ignite' ? 0.025 : 0.008;
    const shakeX = Math.sin(timeRef.current * 14.3) * shakeAmp;
    const shakeY = Math.cos(timeRef.current * 17.7) * shakeAmp;

    camera.position.x += (posTmp.x + parallaxX + shakeX - camera.position.x) * delta * 2.0;
    camera.position.y += (posTmp.y + parallaxY + shakeY - camera.position.y) * delta * 2.0;
    camera.position.z += (posTmp.z - camera.position.z) * delta * 1.6;

    camera.lookAt(0, 0, 0);
  });

  return null;
}

// ─── Experience Post-Processing ───

function ExperiencePostFX({ beat }: { beat: SceneBeat }) {
  const qualityTier = useAppStore((s) => s.qualityTier);
  if (qualityTier === 'low') return null;

  const bloomIntensity = beat === 'crossing' ? 1.35 : beat === 'peak' ? 1.15 : beat === 'act3_ignite' ? 1.05 : 0.78;
  const chroma = beat === 'crossing' ? 0.0018 : 0.0004;

  return (
    <EffectComposer multisampling={0}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={0.94}
        luminanceSmoothing={0.45}
        mipmapBlur
      />
      <ChromaticAberration
        blendFunction={BlendFunction.NORMAL}
        offset={new THREE.Vector2(chroma, chroma)}
        radialModulation
        modulationOffset={0.22}
      />
      <Vignette offset={0.28} darkness={beat === 'peak' ? 0.34 : 0.44} blendFunction={BlendFunction.NORMAL} />
      <Noise
        premultiply
        blendFunction={BlendFunction.ADD}
        opacity={qualityTier === 'high' ? 0.018 : 0}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}

// ─── 3D Scene Wrapper ───

function ExperienceScene({
  beat,
  formation,
  morphTarget,
  pointerRef,
  tiltRef,
  holdRef,
  scatterRef,
  burstRef,
  energyRef,
}: {
  beat: SceneBeat;
  formation: FormationType;
  morphTarget: number;
  pointerRef: { current: { x: number; y: number; active: number } };
  tiltRef: { current: { x: number; y: number } };
  holdRef: { current: number };
  scatterRef: { current: number };
  burstRef: { current: number };
  energyRef: { current: number };
}) {
  const beatRef = useRef(beat);
  beatRef.current = beat;

  return (
    <>
      <SplineCameraController beat={beat} pointerRef={pointerRef} tiltRef={tiltRef} />
      <fogExp2 attach="fog" args={['#050510', 0.035]} />
      <ambientLight intensity={0.22} color="#c9a84c" />
      <pointLight position={[0, 0, 3]} intensity={2.0} color="#e8a849" distance={22} />

      <Environment resolution={128} frames={1}>
        <Lightformer form="ring" intensity={2.5} color="#c9a84c" scale={9} position={[0, 2, -6]} />
        <Lightformer form="circle" intensity={2.0} color="#fff8f0" scale={4} position={[4, 4, 4]} />
      </Environment>

      <WarmBackdrop burstRef={burstRef} energyRef={energyRef} />
      <GoldSceneParticles
        formation={formation}
        morphTarget={morphTarget}
        pointerRef={pointerRef}
        holdRef={holdRef}
        scatterRef={scatterRef}
        energyRef={energyRef}
      />
      <ShatteredShards beatRef={beatRef} holdRef={holdRef} />
      <ExperiencePostFX beat={beat} />
    </>
  );
}

// ─── GSAP Masked SplitText Typography ───

interface LineSpec {
  text: string;
  variant?: 'body' | 'accent' | 'headline';
}

function SplitTextBlock({
  lines,
  staggerDelay = 1.15,
}: {
  lines: LineSpec[];
  staggerDelay?: number;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    let cancelled = false;
    let ctx: gsap.Context | null = null;
    const splits: SplitText[] = [];

    const run = async () => {
      try {
        await document.fonts?.ready;
      } catch {
        /* proceed cleanly */
      }
      if (cancelled || !root) return;

      ctx = gsap.context(() => {
        const lineEls = root.querySelectorAll<HTMLElement>('.story-line');

        if (reducedMotion) {
          gsap.fromTo(
            lineEls,
            { opacity: 0 },
            { opacity: 1, duration: 0.45, stagger: 0.35, ease: 'power2.out' },
          );
          return;
        }

        const tl = gsap.timeline();
        lineEls.forEach((el, idx) => {
          const split = SplitText.create(el, {
            type: 'lines,words',
            mask: 'lines',
          });
          splits.push(split);

          gsap.set(el, { opacity: 1 });
          tl.fromTo(
            split.words,
            { yPercent: 115, opacity: 0 },
            {
              yPercent: 0,
              opacity: 1,
              duration: 0.95,
              stagger: 0.04,
              ease: 'power4.out',
            },
            idx * staggerDelay,
          );
        });
      }, root);
    };

    void run();

    return () => {
      cancelled = true;
      splits.forEach((s) => {
        try {
          s.revert();
        } catch {
          /* ignore */
        }
      });
      ctx?.revert();
    };
  }, [lines, staggerDelay, reducedMotion]);

  return (
    <div
      ref={containerRef}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 'clamp(10px, 2.2vh, 20px)',
        padding: '0 clamp(24px, 7vw, 80px)',
        maxWidth: 780,
        textAlign: 'center',
      }}
    >
      {lines.map((item, i) => {
        const isHeadline = item.variant === 'headline';
        const isAccent = item.variant === 'accent';

        return (
          <p
            key={`${i}-${item.text}`}
            className="story-line tabular-nums"
            style={{
              opacity: 0,
              fontFamily: isHeadline
                ? "'Space Grotesk', system-ui, sans-serif"
                : isAccent
                ? "'Space Grotesk', system-ui, sans-serif"
                : "'Inter', system-ui, sans-serif",
              fontSize: isHeadline
                ? 'clamp(2rem, 7vw, 4.2rem)'
                : isAccent
                ? 'clamp(1.1rem, 3.2vw, 1.55rem)'
                : 'clamp(0.92rem, 2.5vw, 1.2rem)',
              fontWeight: isHeadline ? 500 : isAccent ? 400 : 300,
              color: isHeadline ? '#c9a84c' : isAccent ? '#fff8f0' : '#f5e6cc',
              lineHeight: isHeadline ? 1.15 : 1.55,
              letterSpacing: isHeadline ? '0.03em' : isAccent ? '0.04em' : '0.015em',
              textShadow: isHeadline
                ? '0 0 36px rgba(201,168,76,0.42), 0 0 72px rgba(232,168,73,0.18)'
                : '0 1px 10px rgba(4,4,12,0.55)',
            }}
          >
            {item.text}
          </p>
        );
      })}
    </div>
  );
}

// ─── Crossing Flash & Shockwave Transition ───

function CrossingFlash({ onFlashDone }: { onFlashDone: () => void }) {
  const [stage, setStage] = useState<'in' | 'out'>('in');
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  useEffect(() => {
    const t1 = setTimeout(() => setStage('out'), reducedMotion ? 450 : 1200);
    const t2 = setTimeout(onFlashDone, reducedMotion ? 1100 : 3000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [onFlashDone, reducedMotion]);

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 40, pointerEvents: 'none' }}>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'radial-gradient(circle at 50% 50%, #fff8f0 0%, #c9a84c 38%, rgba(5,5,16,0.85) 100%)',
          opacity: stage === 'in' ? 0.95 : 0,
          transition: stage === 'in'
            ? 'opacity 0.25s ease-out'
            : 'opacity 1.8s cubic-bezier(0.16, 1, 0.3, 1)',
        }}
      />
      {!reducedMotion && stage === 'in' && (
        <div
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            width: 0,
            height: 0,
            borderRadius: '50%',
            boxShadow: '0 0 80px 36px rgba(255,248,240,0.75), 0 0 140px 60px rgba(201,168,76,0.45)',
            transform: 'translate(-50%, -50%)',
            animation: 'exp-shockwave 1.5s cubic-bezier(0.16, 1, 0.3, 1) forwards',
          }}
        />
      )}
      <style>{`
        @keyframes exp-shockwave {
          0% { width: 0; height: 0; opacity: 1; }
          100% { width: 280vmax; height: 280vmax; opacity: 0; }
        }
      `}</style>
    </div>
  );
}

// ─── Main Experience Component ───

export function Experience() {
  const setPhase = useAppStore((s) => s.setPhase);
  const setHasVisited = useAppStore((s) => s.setHasVisited);
  const soundEnabled = useAppStore((s) => s.soundEnabled);
  const toggleSound = useAppStore((s) => s.toggleSound);
  const webglAvailable = useAppStore((s) => s.webglAvailable);
  const dpr = useAppStore((s) => s.dpr);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const [beat, setBeat] = useState<SceneBeat>('crossing');
  const [flashActive, setFlashActive] = useState(true);
  const [gatherProgress, setGatherProgress] = useState(0);
  const [isHolding, setIsHolding] = useState(false);
  const [ringedNodes, setRingedNodes] = useState<number[]>([]);
  const [igniteProgress, setIgniteProgress] = useState(0);
  const [micActive, setMicActive] = useState(false);
  const [micDeclined, setMicDeclined] = useState(false);
  const [letterboxHeight, setLetterboxHeight] = useState<'0px' | 'clamp(28px, 5.5vh, 52px)'>('clamp(28px, 5.5vh, 52px)');

  const pointerRef = useRef({ x: 0, y: 0, active: 0 });
  const tiltRef = useRef({ x: 0, y: 0 });
  const holdRef = useRef(0);
  const scatterRef = useRef(1.5);
  const burstRef = useRef(1.2);
  const energyRef = useRef(0);
  const beatRef = useRef<SceneBeat>('crossing');
  beatRef.current = beat;

  // Dynamic birth-date telemetry (never hardcoded, always marked "about")
  const telemetry = useMemo(() => {
    const now = getNow();
    return {
      days: getDaysLived(now).toLocaleString('en-US'),
      hours: getHoursLived(now).toLocaleString('en-US'),
      km: getOrbitBillionKm(now),
    };
  }, []);

  // Mark visited safely so future sessions open into Afterglow
  useEffect(() => {
    setHasVisited(true);
  }, [setHasVisited]);

  // Clean up mic/hold sounds on unmount
  useEffect(() => {
    return () => {
      try {
        const audio = AudioEngine.getInstance();
        audio.setGatherHold(false, 0);
        audio.disableMicrophone();
      } catch {
        /* ignore */
      }
    };
  }, []);

  // Map beat -> musical score & particle morph target
  const formation: FormationType = useMemo(() => {
    if (beat === 'act1_gather') return 'halo';
    if (beat === 'act2_text' || beat === 'act2_chimes') return 'twentytwo';
    if (beat === 'act3_text' || beat === 'act3_ignite' || beat === 'peak') return 'horizon';
    return 'cosmos';
  }, [beat]);

  const morphTarget = useMemo(() => {
    if (beat === 'act1_gather') return 0.72;
    if (beat === 'act2_text' || beat === 'act2_chimes') return 1.0;
    if (beat === 'act3_text' || beat === 'act3_ignite') return 0.96;
    if (beat === 'peak') return 0.25;
    return 0.0;
  }, [beat]);

  // Trigger audio score progression smoothly per chapter
  useEffect(() => {
    const audio = AudioEngine.getInstance();
    if (beat === 'crossing') {
      scatterRef.current = 1.4;
      burstRef.current = 1.25;
      audio.startScore('crossing');
      setPhase('crossing');
    } else if (beat === 'act1_text' || beat === 'act1_gather') {
      scatterRef.current = 0;
      burstRef.current = 0.5;
      audio.startScore('act1');
      setPhase('act1');
    } else if (beat === 'act2_text' || beat === 'act2_chimes') {
      scatterRef.current = 0;
      burstRef.current = 0.7;
      audio.startScore('act2');
      setPhase('act2');
    } else if (beat === 'act3_text' || beat === 'act3_ignite' || beat === 'peak') {
      scatterRef.current = beat === 'peak' ? 0.45 : 0;
      burstRef.current = beat === 'peak' ? 1.4 : 0.85;
      audio.startScore('act3');
      setPhase('act3');
      if (beat === 'peak') {
        setLetterboxHeight('0px');
      }
    }
  }, [beat, setPhase]);

  // Pacing orchestrator (~3m 10s total from unlock to peak, with participatory boosts)
  useEffect(() => {
    const m = reducedMotion ? 0.6 : 1.0;

    if (beat === 'crossing') {
      const t = setTimeout(() => setBeat('act1_text'), Math.round(12000 * m));
      return () => clearTimeout(t);
    }
    if (beat === 'act1_text') {
      const t = setTimeout(() => setBeat('act1_gather'), Math.round(22000 * m));
      return () => clearTimeout(t);
    }
    if (beat === 'act2_text') {
      const t = setTimeout(() => setBeat('act2_chimes'), Math.round(24000 * m));
      return () => clearTimeout(t);
    }
    if (beat === 'act2_chimes') {
      const t = setTimeout(() => setBeat('act3_text'), Math.round(32000 * m));
      return () => clearTimeout(t);
    }
    if (beat === 'act3_text') {
      const t = setTimeout(() => setBeat('act3_ignite'), Math.round(20000 * m));
      return () => clearTimeout(t);
    }
    if (beat === 'peak') {
      const t = setTimeout(() => setPhase('afterglow'), Math.round(26000 * m));
      return () => clearTimeout(t);
    }
  }, [beat, reducedMotion, setPhase]);

  // Participatory Beat 1B: Hold-to-Gather loop (with smooth auto-gather fallback)
  useEffect(() => {
    if (beat !== 'act1_gather') {
      holdRef.current = 0;
      try {
        AudioEngine.getInstance().setGatherHold(false, 0);
      } catch {
        /* ignore */
      }
      return;
    }

    const startTs = performance.now();
    let val = 0;
    let done = false;
    let raf = 0;
    let lastTs = startTs;

    function step(now: number) {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;
      const elapsedSec = (now - startTs) / 1000;

      if (isHolding) {
        val = Math.min(1, val + dt * 0.28);
      } else if (elapsedSec > 5.0) {
        // Gentle automatic gather fallback so viewers are never stranded
        val = Math.min(1, val + dt * 0.055);
      }

      holdRef.current = isHolding ? Math.max(0.45, val) : val * 0.6;
      setGatherProgress(val);

      try {
        AudioEngine.getInstance().setGatherHold(isHolding, val);
      } catch {
        /* ignore */
      }

      if (val >= 1 && !done) {
        done = true;
        holdRef.current = 0;
        try {
          const audio = AudioEngine.getInstance();
          audio.setGatherHold(false, 0);
          audio.playChime(5);
        } catch {
          /* ignore */
        }
        vibrate([30, 30, 60]);
        setTimeout(() => setBeat('act2_text'), 2500);
        return;
      }

      raf = requestAnimationFrame(step);
    }

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [beat, isHolding]);

  // Participatory Beat 3B: Mic or Hold-to-Ignite loop (with smooth auto-crescendo fallback)
  useEffect(() => {
    if (beat !== 'act3_ignite') {
      energyRef.current = 0;
      return;
    }

    const startTs = performance.now();
    let val = 0;
    let done = false;
    let raf = 0;
    let lastTs = startTs;

    function step(now: number) {
      const dt = Math.min((now - lastTs) / 1000, 0.1);
      lastTs = now;
      const elapsedSec = (now - startTs) / 1000;
      const audio = AudioEngine.getInstance();
      const micLvl = micActive ? audio.getMicLevel() : 0;

      const userDrive = isHolding ? 0.34 : micLvl > 0.09 ? micLvl * 0.6 : 0;
      if (userDrive > 0) {
        val = Math.min(1, val + dt * userDrive);
      } else if (elapsedSec > 5.5) {
        val = Math.min(1, val + dt * 0.055);
      }

      energyRef.current = Math.max(micLvl, isHolding ? 0.65 : val * 0.4);
      setIgniteProgress(val);

      try {
        audio.setGatherHold(isHolding || micLvl > 0.12, val);
      } catch {
        /* ignore */
      }

      if (val >= 1 && !done) {
        done = true;
        try {
          audio.setGatherHold(false, 0);
          audio.disableMicrophone();
          audio.playChime(7);
          audio.playChime(4);
        } catch {
          /* ignore */
        }
        setMicActive(false);
        vibrate([40, 30, 90]);
        setBeat('peak');
        return;
      }

      raf = requestAnimationFrame(step);
    }

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [beat, isHolding, micActive]);

  // Subtle mobile tilt parallax (no-op on desktop)
  useEffect(() => {
    function onOrient(e: DeviceOrientationEvent) {
      if (e.gamma == null || e.beta == null) return;
      tiltRef.current.x = Math.max(-1, Math.min(1, e.gamma / 35));
      tiltRef.current.y = Math.max(-1, Math.min(1, (e.beta - 35) / 35));
    }
    window.addEventListener('deviceorientation', onOrient, { passive: true });
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, []);

  // Spacebar keyboard fallback for Hold-to-Gather / Hold-to-Ignite
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.code === 'Space' && !e.repeat) {
        if (beatRef.current === 'act1_gather' || beatRef.current === 'act3_ignite') {
          e.preventDefault();
          setIsHolding(true);
        }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === 'Space') {
        setIsHolding(false);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, []);

  const handlePointerMove = useCallback((e: React.PointerEvent) => {
    pointerRef.current = {
      x: (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
      y: -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1),
      active: 1,
    };
  }, []);

  const handlePointerDown = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement)?.closest('button')) return;
    pointerRef.current = {
      x: (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1,
      y: -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1),
      active: 1,
    };
    setIsHolding(true);
    createTapRipple(e.clientX, e.clientY, true);
    try {
      AudioEngine.getInstance().playInteraction('tap');
    } catch {
      /* ignore */
    }
  }, []);

  const handlePointerUp = useCallback(() => {
    setIsHolding(false);
  }, []);

  const handleChimeRing = useCallback(
    (idx: number) => {
      try {
        AudioEngine.getInstance().playChime(idx);
      } catch {
        /* ignore */
      }
      vibrate(15);
      energyRef.current = 0.85;
      setTimeout(() => {
        energyRef.current = 0;
      }, 450);
      setRingedNodes((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
    },
    [],
  );

  // Advance naturally once viewer has rung 5+ chimes in Act 2
  useEffect(() => {
    if (beat === 'act2_chimes' && ringedNodes.length >= 5) {
      const t = setTimeout(() => setBeat('act3_text'), 3200);
      return () => clearTimeout(t);
    }
  }, [beat, ringedNodes]);

  const handleEnableMic = useCallback(async () => {
    const ok = await AudioEngine.getInstance().enableMicrophone();
    if (ok) {
      setMicActive(true);
    } else {
      setMicDeclined(true);
    }
  }, []);

  const handleSoundToggle = useCallback(() => {
    toggleSound();
    try {
      AudioEngine.getInstance().setEnabled(!soundEnabled);
    } catch {
      /* ignore */
    }
  }, [soundEnabled, toggleSound]);

  // Story line definitions per beat
  const crossingLines = useMemo<LineSpec[]>(
    () => [
      { text: 'Midnight.', variant: 'accent' },
      { text: 'The seal gives way.', variant: 'body' },
    ],
    [],
  );

  const act1Lines = useMemo<LineSpec[]>(
    () => [
      { text: '1 October 2004. The sky kept moving.', variant: 'accent' },
      { text: `You have been here about ${telemetry.days} days.`, variant: 'body' },
      { text: `About ${telemetry.hours} hours. About ${telemetry.km} billion kilometers around one star.`, variant: 'body' },
      { text: 'Every mile of it left light behind.', variant: 'body' },
    ],
    [telemetry],
  );

  const act2Lines = useMemo<LineSpec[]>(
    () => [
      { text: 'Twenty-two complete turns.', variant: 'accent' },
      { text: 'No drafts. No rehearsals. All first takes.', variant: 'body' },
      { text: 'Not everything had to be loud to matter.', variant: 'body' },
    ],
    [],
  );

  const act3Lines = useMemo<LineSpec[]>(
    () => [
      { text: 'Behind you: everything you built.', variant: 'body' },
      { text: 'Ahead: 23 — unwritten, wide open, yours.', variant: 'accent' },
    ],
    [],
  );

  const peakLines = useMemo<LineSpec[]>(
    () => [
      { text: 'Happy 22nd Birthday.', variant: 'headline' },
      { text: 'Step into 23 lightly. The road ahead is yours.', variant: 'accent' },
    ],
    [],
  );

  return (
    <div
      style={{ position: 'fixed', inset: 0 }}
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onPointerLeave={handlePointerUp}
    >
      {/* 3D Canvas or Warm 2D Particle Fallback */}
      {webglAvailable ? (
        <ErrorBoundary fallback={<Fallback2DExperience warm interactive />}>
          <div style={{ position: 'fixed', inset: 0, zIndex: 0 }}>
            <Canvas
              dpr={[1, dpr]}
              gl={{
                antialias: false,
                alpha: true,
                powerPreference: 'high-performance',
              }}
              camera={{ fov: 54, near: 0.1, far: 120, position: [0, 0, 11.5] }}
              style={{ background: '#050510' }}
            >
              <ExperienceScene
                beat={beat}
                formation={formation}
                morphTarget={morphTarget}
                pointerRef={pointerRef}
                tiltRef={tiltRef}
                holdRef={holdRef}
                scatterRef={scatterRef}
                burstRef={burstRef}
                energyRef={energyRef}
              />
            </Canvas>
          </div>
        </ErrorBoundary>
      ) : (
        <Fallback2DExperience warm interactive />
      )}

      {/* Letterbox Cinema Bars */}
      <div className="letterbox-bar letterbox-top" style={{ height: letterboxHeight }} />
      <div className="letterbox-bar letterbox-bottom" style={{ height: letterboxHeight }} />

      {/* Crossing Flash & Distortion Ring */}
      {flashActive && <CrossingFlash onFlashDone={() => setFlashActive(false)} />}

      {/* Gentle outer radial frame for text legibility */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'radial-gradient(ellipse at 50% 50%, transparent 45%, rgba(4,4,12,0.45) 100%)',
          zIndex: 10,
          pointerEvents: 'none',
        }}
      />

      {/* Story & Participatory Foreground */}
      <div
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: 20,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: 'none',
        }}
      >
        {beat === 'crossing' && !flashActive && (
          <SplitTextBlock lines={crossingLines} staggerDelay={1.2} />
        )}

        {beat === 'act1_text' && <SplitTextBlock lines={act1Lines} staggerDelay={1.5} />}

        {beat === 'act1_gather' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 22 }}>
            <SplitTextBlock
              lines={[{ text: 'Press and hold anywhere to gather the light.', variant: 'accent' }]}
              staggerDelay={0.8}
            />
            <div
              style={{
                width: 140,
                height: 3,
                borderRadius: 99,
                background: 'rgba(245,230,204,0.14)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.round(gatherProgress * 100)}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #c9a84c, #fff8f0)',
                  transition: 'width 0.1s linear',
                }}
              />
            </div>
            <span
              style={{
                fontFamily: "'Inter', sans-serif",
                fontSize: '0.68rem',
                color: '#f5e6cc',
                opacity: 0.45,
                letterSpacing: '0.08em',
              }}
            >
              {isHolding ? 'Gathering...' : 'Hold screen, click, or hold Space'}
            </span>
          </div>
        )}

        {beat === 'act2_text' && (
          <div style={{ marginTop: 'clamp(140px, 28vh, 230px)' }}>
            <SplitTextBlock lines={act2Lines} staggerDelay={1.5} />
          </div>
        )}

        {beat === 'act2_chimes' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 28,
              marginTop: 'clamp(80px, 16vh, 140px)',
              pointerEvents: 'auto',
            }}
          >
            <SplitTextBlock
              lines={[{ text: 'Sweep or tap the stars to sound twenty-two.', variant: 'accent' }]}
              staggerDelay={0.6}
            />
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'center',
                gap: 'clamp(12px, 3vw, 24px)',
                padding: '0 20px',
              }}
            >
              {Array.from({ length: CHIME_COUNT }, (_, idx) => {
                const rung = ringedNodes.includes(idx);
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Sound star ${idx + 1}`}
                    onPointerEnter={() => handleChimeRing(idx)}
                    onClick={() => handleChimeRing(idx)}
                    style={{
                      width: 'clamp(36px, 9vw, 48px)',
                      height: 'clamp(36px, 9vw, 48px)',
                      borderRadius: '50%',
                      border: `1px solid ${rung ? 'rgba(255,248,240,0.8)' : 'rgba(201,168,76,0.45)'}`,
                      background: rung
                        ? 'radial-gradient(circle, rgba(255,248,240,0.5) 0%, rgba(201,168,76,0.25) 70%)'
                        : 'radial-gradient(circle, rgba(201,168,76,0.22) 0%, transparent 75%)',
                      boxShadow: rung
                        ? '0 0 28px rgba(232,168,73,0.55)'
                        : '0 0 14px rgba(201,168,76,0.18)',
                      cursor: 'pointer',
                      transform: rung ? 'scale(1.12)' : 'scale(1)',
                      transition: 'all 0.4s cubic-bezier(0.16, 1, 0.3, 1)',
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {beat === 'act3_text' && <SplitTextBlock lines={act3Lines} staggerDelay={1.6} />}

        {beat === 'act3_ignite' && (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 20,
              pointerEvents: 'auto',
            }}
          >
            <SplitTextBlock
              lines={[{ text: 'Hold anywhere — or speak — to cross into twenty-two.', variant: 'accent' }]}
              staggerDelay={0.8}
            />
            <div
              style={{
                width: 160,
                height: 3,
                borderRadius: 99,
                background: 'rgba(245,230,204,0.16)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${Math.round(igniteProgress * 100)}%`,
                  height: '100%',
                  background: 'linear-gradient(90deg, #e8a849, #fff8f0)',
                  transition: 'width 0.1s linear',
                }}
              />
            </div>

            {!micActive && !micDeclined && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && (
              <button
                type="button"
                onClick={handleEnableMic}
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '0.72rem',
                  color: '#fff8f0',
                  background: 'rgba(201,168,76,0.14)',
                  border: '1px solid rgba(201,168,76,0.38)',
                  borderRadius: 999,
                  padding: '8px 18px',
                  cursor: 'pointer',
                  letterSpacing: '0.05em',
                }}
              >
                Use microphone
              </button>
            )}
            {micActive && (
              <span
                style={{
                  fontFamily: "'Inter', sans-serif",
                  fontSize: '0.7rem',
                  color: '#fff8f0',
                  opacity: 0.65,
                  letterSpacing: '0.06em',
                }}
              >
                Listening — hum or hold
              </span>
            )}
          </div>
        )}

        {beat === 'peak' && <SplitTextBlock lines={peakLines} staggerDelay={1.7} />}
      </div>

      {/* Sound toggle */}
      <button
        type="button"
        onClick={handleSoundToggle}
        aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
        style={{
          position: 'fixed',
          bottom: 'clamp(20px, 4vh, 38px)',
          right: 'clamp(20px, 4vw, 38px)',
          width: 42,
          height: 42,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'rgba(201,168,76,0.12)',
          border: '1px solid rgba(201,168,76,0.24)',
          borderRadius: '50%',
          cursor: 'pointer',
          color: '#fff8f0',
          opacity: 0.65,
          transition: 'opacity 0.3s ease',
          zIndex: 35,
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
