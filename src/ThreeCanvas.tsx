import React, { useRef, useMemo, useEffect, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, MeshTransmissionMaterial } from '@react-three/drei';
import { EffectComposer, Bloom, ChromaticAberration, Vignette, Noise, ToneMapping } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { useAppStore } from './store';
import { ErrorBoundary } from './ErrorBoundary';
import { AudioEngine } from './audio';
import {
  particleVertex,
  particleFragment,
  structureVertex,
  structureFragment,
  backdropVertex,
  backdropFragment,
} from './shaders';

const MAX_WAIT_PARTICLES = 65000;
const MOTES_COUNT = 240;

// ─── Procedural Backdrop Aurora / Volumetric Glow ───

function CosmicBackdrop() {
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const phase = useAppStore((s) => s.phase);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uWarmth: { value: 0.0 },
      uAudio: { value: 0.0 },
      uBurst: { value: 0.0 },
      uCenter: { value: new THREE.Vector2(0.5, 0.5) },
    }),
    [],
  );

  useFrame((_, rawDelta) => {
    if (!matRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.25 : 1.0;
    const audio = AudioEngine.getInstance().getAudioEnergy();
    const p = phaseRef.current;

    matRef.current.uniforms.uTime.value += delta * speed;
    matRef.current.uniforms.uAudio.value = audio.overall;
    const targetBurst = p === 'final10' ? 0.55 : p === 'final60' ? 0.25 : 0.05;
    matRef.current.uniforms.uBurst.value += (targetBurst - matRef.current.uniforms.uBurst.value) * delta * 2.0;
  });

  return (
    <mesh position={[0, 0, -18]} scale={[42, 26, 1]}>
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

// ─── Particle Field (Pre-allocated GPU Buffer, Zero Stutter at T-60s) ───

function ParticleField({ pointerRef }: { pointerRef: { current: { x: number; y: number; active: number } } }) {
  const geoRef = useRef<THREE.BufferGeometry>(null);
  const matRef = useRef<THREE.ShaderMaterial>(null);
  const phase = useAppStore((s) => s.phase);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const dpr = useAppStore((s) => s.dpr);

  const { positions, sizes, phases, velocities, lives } = useMemo(() => {
    const positions = new Float32Array(MAX_WAIT_PARTICLES * 3);
    const sizes = new Float32Array(MAX_WAIT_PARTICLES);
    const phases = new Float32Array(MAX_WAIT_PARTICLES);
    const velocities = new Float32Array(MAX_WAIT_PARTICLES * 3);
    const lives = new Float32Array(MAX_WAIT_PARTICLES);

    for (let i = 0; i < MAX_WAIT_PARTICLES; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const r = Math.pow(Math.random(), 0.5) * 10.5;

      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
      positions[i * 3 + 2] = r * Math.cos(phi);

      sizes[i] = 0.5 + Math.random() * 1.6;
      phases[i] = Math.random();
      velocities[i * 3] = (Math.random() - 0.5) * 0.01;
      velocities[i * 3 + 1] = (Math.random() - 0.5) * 0.01;
      velocities[i * 3 + 2] = (Math.random() - 0.5) * 0.01;
      lives[i] = 0.3 + Math.random() * 0.7;
    }

    return { positions, sizes, phases, velocities, lives };
  }, []);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uIntensity: { value: 1.0 },
      uAttraction: { value: 0.0 },
      uAudio: { value: 0.0 },
      uAttractorPos: { value: new THREE.Vector3(0, 0, 0) },
      uPointer: { value: new THREE.Vector2(0, 0) },
      uPointerActive: { value: 0.0 },
      uDpr: { value: dpr },
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  useEffect(() => {
    if (matRef.current) {
      matRef.current.uniforms.uDpr.value = dpr;
    }
  }, [dpr]);

  // Adjust drawRange dynamically for battery-friendly waiting vs full final-minute ramp
  useEffect(() => {
    if (!geoRef.current) return;
    const isLightWait = phase === 'gate' || phase === 'locked';
    const fullCount = qualityTier === 'low' ? 18000 : qualityTier === 'medium' ? 35000 : MAX_WAIT_PARTICLES;
    const activeCount = isLightWait ? Math.min(14000, fullCount) : fullCount;
    geoRef.current.setDrawRange(0, activeCount);
  }, [phase, qualityTier]);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useFrame((_, rawDelta) => {
    if (!matRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.25 : 1.0;
    const audio = AudioEngine.getInstance().getAudioEnergy();

    matRef.current.uniforms.uTime.value += delta * speed;
    matRef.current.uniforms.uAudio.value = audio.overall;

    const p = phaseRef.current;
    const targetIntensity = p === 'final60' ? 1.85 : p === 'final10' ? 2.6 : 0.95;
    const targetAttraction = p === 'final10' ? 0.95 : p === 'final60' ? 0.25 : 0.0;

    matRef.current.uniforms.uIntensity.value += (targetIntensity - matRef.current.uniforms.uIntensity.value) * delta * 2.0;
    matRef.current.uniforms.uAttraction.value += (targetAttraction - matRef.current.uniforms.uAttraction.value) * delta * 2.0;

    // Smooth pointer parallax interaction
    const ptr = pointerRef.current;
    matRef.current.uniforms.uPointer.value.lerp(new THREE.Vector2(ptr.x, ptr.y), delta * 6);
    matRef.current.uniforms.uPointerActive.value += (ptr.active - matRef.current.uniforms.uPointerActive.value) * delta * 4;
  });

  const posArgs = useMemo(() => [positions, 3] as [Float32Array, number], [positions]);
  const sizeArgs = useMemo(() => [sizes, 1] as [Float32Array, number], [sizes]);
  const phaseArgs = useMemo(() => [phases, 1] as [Float32Array, number], [phases]);
  const velArgs = useMemo(() => [velocities, 3] as [Float32Array, number], [velocities]);
  const lifeArgs = useMemo(() => [lives, 1] as [Float32Array, number], [lives]);

  return (
    <points frustumCulled={false}>
      <bufferGeometry ref={geoRef}>
        <bufferAttribute attach="attributes-position" args={posArgs} />
        <bufferAttribute attach="attributes-aSize" args={sizeArgs} />
        <bufferAttribute attach="attributes-aPhase" args={phaseArgs} />
        <bufferAttribute attach="attributes-aVelocity" args={velArgs} />
        <bufferAttribute attach="attributes-aLife" args={lifeArgs} />
      </bufferGeometry>
      <shaderMaterial
        ref={matRef}
        vertexShader={particleVertex}
        fragmentShader={particleFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        blending={THREE.AdditiveBlending}
      />
    </points>
  );
}

// ─── Instanced Orbiting Shards ───

function OrbitingShards() {
  const instRef = useRef<THREE.InstancedMesh>(null);
  const phase = useAppStore((s) => s.phase);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const count = qualityTier === 'low' ? 100 : MOTES_COUNT;
  const dummy = useMemo(() => new THREE.Object3D(), []);

  const orbitData = useMemo(() => {
    return Array.from({ length: MOTES_COUNT }, () => ({
      radius: 2.3 + Math.random() * 4.8,
      speed: (0.14 + Math.random() * 0.3) * (Math.random() > 0.5 ? 1 : -1),
      angle: Math.random() * Math.PI * 2,
      yAmp: (Math.random() - 0.5) * 2.4,
      scale: 0.011 + Math.random() * 0.016,
      phase: Math.random() * Math.PI * 2,
    }));
  }, []);

  useEffect(() => {
    if (instRef.current) {
      instRef.current.count = count;
    }
  }, [count]);

  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const timeRef = useRef(0);

  useFrame((_, rawDelta) => {
    if (!instRef.current) return;
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.25 : 1.0;
    timeRef.current += delta * speed;

    const p = phaseRef.current;
    const tighten = p === 'final10' ? 0.68 : p === 'final60' ? 0.84 : 1.0;

    for (let i = 0; i < count; i++) {
      const o = orbitData[i];
      const a = o.angle + timeRef.current * o.speed;
      const r = o.radius * tighten;
      dummy.position.set(
        Math.cos(a) * r,
        Math.sin(timeRef.current * 0.6 + o.phase) * o.yAmp * tighten,
        Math.sin(a) * r,
      );
      dummy.rotation.set(a, a * 0.7, o.phase);
      const s = o.scale * (p === 'final10' ? 1.2 : 1.0);
      dummy.scale.set(s * 0.55, s * 1.65, s * 0.55);
      dummy.updateMatrix();
      instRef.current.setMatrixAt(i, dummy.matrix);
    }
    instRef.current.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh ref={instRef} args={[undefined, undefined, MOTES_COUNT]}>
      <octahedronGeometry args={[1, 0]} />
      <meshStandardMaterial
        color="#6a3de8"
        emissive="#8d6aff"
        emissiveIntensity={1.6}
        roughness={0.2}
        metalness={0.8}
        toneMapped={false}
      />
    </instancedMesh>
  );
}

// ─── Central Sealed Prism & Wireframe Lattice ───

function CentralStructure() {
  const groupRef = useRef<THREE.Group>(null);
  const outerMatRef = useRef<THREE.ShaderMaterial>(null);
  const phase = useAppStore((s) => s.phase);
  const qualityTier = useAppStore((s) => s.qualityTier);
  const reducedMotion = useAppStore((s) => s.reducedMotion);

  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uGlow: { value: 0.35 },
      uExplode: { value: 0.0 },
      uAudio: { value: 0.0 },
      uColor: { value: new THREE.Vector3(0.45, 0.28, 0.95) },
    }),
    [],
  );

  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.25 : 1.0;
    const audio = AudioEngine.getInstance().getAudioEnergy();
    const p = phaseRef.current;

    if (groupRef.current) {
      const spinMul = p === 'final10' ? 2.4 : p === 'final60' ? 1.5 : 1.0;
      groupRef.current.rotation.y += delta * 0.16 * speed * spinMul;
      groupRef.current.rotation.x += delta * 0.06 * speed * spinMul;
    }

    if (outerMatRef.current) {
      outerMatRef.current.uniforms.uTime.value += delta * speed;
      outerMatRef.current.uniforms.uAudio.value = audio.bass;
      const targetGlow = p === 'final10' ? 2.2 : p === 'final60' ? 1.3 : 0.4;
      outerMatRef.current.uniforms.uGlow.value += (targetGlow - outerMatRef.current.uniforms.uGlow.value) * delta * 3;
    }
  });

  return (
    <group ref={groupRef}>
      {/* Refractive crystal core */}
      <mesh scale={1.15}>
        <icosahedronGeometry args={[1, 0]} />
        {qualityTier !== 'low' ? (
          <MeshTransmissionMaterial
            backside
            samples={4}
            resolution={256}
            transmission={0.92}
            thickness={1.4}
            roughness={0.08}
            ior={1.52}
            chromaticAberration={0.08}
            iridescence={0.85}
            iridescenceIOR={1.3}
            color="#9f86ff"
            attenuationColor="#6a3de8"
            attenuationDistance={2.2}
          />
        ) : (
          <meshPhysicalMaterial
            color="#6a3de8"
            emissive="#3d7de8"
            emissiveIntensity={0.6}
            roughness={0.15}
            metalness={0.2}
            transparent
            opacity={0.7}
          />
        )}
      </mesh>

      {/* Luminous wireframe energy lattice */}
      <mesh>
        <icosahedronGeometry args={[1.55, 1]} />
        <shaderMaterial
          ref={outerMatRef}
          vertexShader={structureVertex}
          fragmentShader={structureFragment}
          uniforms={uniforms}
          transparent
          depthWrite={false}
          side={THREE.DoubleSide}
          wireframe
          blending={THREE.AdditiveBlending}
        />
      </mesh>
    </group>
  );
}

// ─── Camera Controller (Drift + Dolly + Handheld Micro-Shake) ───

function CameraController({ pointerRef }: { pointerRef: { current: { x: number; y: number; active: number } } }) {
  const { camera } = useThree();
  const phase = useAppStore((s) => s.phase);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const timeRef = useRef(0);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  useEffect(() => {
    camera.position.set(0, 0, 8.2);
  }, [camera]);

  useFrame((_, rawDelta) => {
    const delta = Math.min(rawDelta, 0.1);
    const speed = reducedMotion ? 0.25 : 1.0;
    timeRef.current += delta * speed;
    const t = timeRef.current;

    const p = phaseRef.current;
    const ptr = pointerRef.current;

    const driftX = Math.sin(t * 0.22) * 0.35 + ptr.x * 0.45 * ptr.active;
    const driftY = Math.cos(t * 0.17) * 0.22 + ptr.y * 0.3 * ptr.active;

    // Micro handheld tremor increasing gently in the final 10 seconds
    const shakeAmp = reducedMotion ? 0 : p === 'final10' ? 0.032 : p === 'final60' ? 0.01 : 0;
    const shakeX = (Math.sin(t * 17.3) + Math.cos(t * 29.1) * 0.5) * shakeAmp;
    const shakeY = (Math.cos(t * 19.7) + Math.sin(t * 23.4) * 0.5) * shakeAmp;

    let targetZ = 8.2;
    if (p === 'final60') targetZ = 6.0;
    if (p === 'final10') targetZ = 4.3;

    camera.position.x += (driftX + shakeX - camera.position.x) * delta * 1.4;
    camera.position.y += (driftY + shakeY - camera.position.y) * delta * 1.4;
    camera.position.z += (targetZ - camera.position.z) * delta * (p === 'final10' ? 1.2 : 0.6);

    camera.lookAt(0, 0, 0);
  });

  return null;
}

// ─── 30fps Demand Scheduler (Saves Battery & Heat During Long Wait) ───

function BatteryWaitScheduler({ active }: { active: boolean }) {
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (!active) return;
    invalidate();
    const id = setInterval(() => {
      invalidate();
    }, 33); // ~30fps while waiting more than 60s out
    return () => clearInterval(id);
  }, [active, invalidate]);

  return null;
}

// ─── Post-Processing ───

function PostFX() {
  const phase = useAppStore((s) => s.phase);
  const qualityTier = useAppStore((s) => s.qualityTier);

  if (qualityTier === 'low') return null;

  const bloomIntensity = phase === 'final10' ? 1.25 : phase === 'final60' ? 0.95 : 0.65;
  const vignetteDarkness = phase === 'final10' ? 0.62 : phase === 'final60' ? 0.48 : 0.38;
  const chromaOffset = phase === 'final10' ? 0.0012 : 0.0004;

  return (
    <EffectComposer multisampling={0}>
      <Bloom
        intensity={bloomIntensity}
        luminanceThreshold={0.95}
        luminanceSmoothing={0.45}
        mipmapBlur
      />
      <ChromaticAberration
        blendFunction={BlendFunction.NORMAL}
        offset={new THREE.Vector2(chromaOffset, chromaOffset)}
        radialModulation
        modulationOffset={0.25}
      />
      <Vignette offset={0.28} darkness={vignetteDarkness} blendFunction={BlendFunction.NORMAL} />
      <Noise
        premultiply
        blendFunction={BlendFunction.ADD}
        opacity={qualityTier === 'high' ? 0.018 : 0}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}

// ─── Adaptive Performance Monitor ───

function PerformanceMonitor() {
  const setQualityTier = useAppStore((s) => s.setQualityTier);
  const setDpr = useAppStore((s) => s.setDpr);
  const phase = useAppStore((s) => s.phase);
  const frameCountRef = useRef(0);
  const fpsAccumRef = useRef(0);

  useFrame((_, rawDelta) => {
    // Only sample FPS benchmark during full-framerate final60 or initial warmup
    if (phase === 'gate' || phase === 'locked') return;
    if (frameCountRef.current < 45) {
      frameCountRef.current++;
      fpsAccumRef.current += 1 / Math.max(rawDelta, 0.001);

      if (frameCountRef.current === 45) {
        const avgFps = fpsAccumRef.current / 45;
        if (avgFps < 26) {
          setQualityTier('low');
          setDpr(1);
        } else if (avgFps < 46) {
          setQualityTier('medium');
          setDpr(Math.min(window.devicePixelRatio || 1, 1.5));
        }
      }
    }
  });

  return null;
}

// ─── Scene Content ───

function SceneContent({
  pointerRef,
  isLightWait,
}: {
  pointerRef: { current: { x: number; y: number; active: number } };
  isLightWait: boolean;
}) {
  return (
    <>
      <BatteryWaitScheduler active={isLightWait} />
      <CameraController pointerRef={pointerRef} />
      <PerformanceMonitor />
      <fogExp2 attach="fog" args={['#050510', 0.045]} />
      <ambientLight intensity={0.2} color="#8c7dff" />
      <pointLight position={[0, 0, 2]} intensity={2.2} color="#6a3de8" distance={18} />
      <pointLight position={[-4, 3, 4]} intensity={1.2} color="#3d7de8" distance={20} />

      {/* Procedural environment map with zero external files */}
      <Environment resolution={128} frames={1}>
        <Lightformer form="ring" intensity={2.4} color="#6a3de8" scale={8} position={[0, 3, -5]} />
        <Lightformer form="circle" intensity={1.8} color="#3d7de8" scale={5} position={[5, -2, 3]} />
        <Lightformer form="rect" intensity={1.2} color="#e8e0ff" scale={[6, 2, 1]} position={[-4, 4, 4]} />
      </Environment>

      <CosmicBackdrop />
      <ParticleField pointerRef={pointerRef} />
      <OrbitingShards />
      <CentralStructure />
      <PostFX />
    </>
  );
}

// ─── Canvas Wrapper ───

function FallbackGradient() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'radial-gradient(ellipse at 50% 50%, #0a0a2e 0%, #050510 70%)',
        zIndex: 0,
      }}
    />
  );
}

export function ThreeCanvas() {
  const dpr = useAppStore((s) => s.dpr);
  const phase = useAppStore((s) => s.phase);
  const webglAvailable = useAppStore((s) => s.webglAvailable);
  const [visible, setVisible] = useState(true);
  const pointerRef = useRef({ x: 0, y: 0, active: 0 });

  useEffect(() => {
    function handleVisibility() {
      setVisible(!document.hidden);
    }
    function handlePointerMove(e: PointerEvent) {
      pointerRef.current.x = (e.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointerRef.current.y = -((e.clientY / Math.max(1, window.innerHeight)) * 2 - 1);
      pointerRef.current.active = 1;
    }
    function handlePointerLeave() {
      pointerRef.current.active = 0;
    }

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    window.addEventListener('pointerleave', handlePointerLeave);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerleave', handlePointerLeave);
    };
  }, []);

  if (!webglAvailable) {
    return <FallbackGradient />;
  }

  const isLightWait = visible && (phase === 'gate' || phase === 'locked');
  const frameloop = !visible ? 'never' : isLightWait ? 'demand' : 'always';

  return (
    <ErrorBoundary fallback={<FallbackGradient />}>
      <div style={{ position: 'fixed', inset: 0, zIndex: 0 }}>
        <Canvas
          dpr={[1, dpr]}
          gl={{
            antialias: false,
            alpha: true,
            powerPreference: 'high-performance',
          }}
          camera={{ fov: 56, near: 0.1, far: 100, position: [0, 0, 8.2] }}
          frameloop={frameloop}
          style={{ background: '#050510' }}
        >
          <SceneContent pointerRef={pointerRef} isLightWait={isLightWait} />
        </Canvas>
      </div>
      <div
        style={{
          position: 'fixed',
          inset: 0,
          background: 'radial-gradient(ellipse at 50% 50%, transparent 52%, rgba(4,4,14,0.42) 100%)',
          pointerEvents: 'none',
          zIndex: 1,
        }}
      />
    </ErrorBoundary>
  );
}
