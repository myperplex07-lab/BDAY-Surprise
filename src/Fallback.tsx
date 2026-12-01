import React, { useEffect, useRef, useCallback } from 'react';
import { useAppStore } from './store';

interface Particle2D {
  x: number;
  y: number;
  ox: number;
  oy: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  hue: number;
  life: number;
}

// ─── 2D Fallback Experience ───

export function Fallback2DExperience({
  warm: warmProp,
  interactive = false,
}: {
  warm?: boolean;
  interactive?: boolean;
}) {
  const phase = useAppStore((s) => s.phase);
  const reducedMotion = useAppStore((s) => s.reducedMotion);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);
  const particlesRef = useRef<Particle2D[]>([]);

  const isWarm =
    warmProp ??
    (phase === 'crossing' ||
      phase === 'act1' ||
      phase === 'act2' ||
      phase === 'act3' ||
      phase === 'afterglow');

  // Initialize particles
  useEffect(() => {
    const count = 220;
    const particles: Particle2D[] = [];
    const dprScale = Math.min(window.devicePixelRatio || 1, 1.5);
    const w = window.innerWidth * dprScale;
    const h = window.innerHeight * dprScale;

    for (let i = 0; i < count; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      particles.push({
        x,
        y,
        ox: x,
        oy: y,
        vx: (Math.random() - 0.5) * 0.4,
        vy: (Math.random() - 0.5) * 0.4,
        size: (1.2 + Math.random() * 2.8) * dprScale,
        alpha: 0.2 + Math.random() * 0.5,
        hue: isWarm ? 36 + Math.random() * 14 : 250 + Math.random() * 28,
        life: Math.random(),
      });
    }
    particlesRef.current = particles;
  }, [isWarm]);

  // Animation loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    function resize() {
      if (!canvas) return;
      const dprScale = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = window.innerWidth * dprScale;
      canvas.height = window.innerHeight * dprScale;
      canvas.style.width = '100%';
      canvas.style.height = '100%';
    }
    resize();
    window.addEventListener('resize', resize);

    function draw() {
      if (!ctx || !canvas) return;
      if (document.hidden) {
        animRef.current = requestAnimationFrame(draw);
        return;
      }

      const w = canvas.width;
      const h = canvas.height;

      ctx.fillStyle = isWarm ? 'rgba(8, 6, 12, 0.18)' : 'rgba(5, 5, 16, 0.18)';
      ctx.fillRect(0, 0, w, h);

      const particles = particlesRef.current;
      const speed = reducedMotion ? 0.3 : 1;
      const t = Date.now() * 0.001;

      for (const p of particles) {
        p.x += p.vx * speed;
        p.y += p.vy * speed;

        // Gentle spring back toward home region when disturbed
        p.vx += (p.ox - p.x) * 0.00025;
        p.vy += (p.oy - p.y) * 0.00025;
        p.vx *= 0.992;
        p.vy *= 0.992;

        if (p.x < 0) p.x = w;
        if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h;
        if (p.y > h) p.y = 0;

        p.alpha = 0.2 + Math.sin(t + p.life * 10) * 0.18 + 0.18;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = `hsla(${p.hue}, 70%, 66%, ${p.alpha})`;
        ctx.fill();

        const glowR = p.size * 3.2;
        const gradient = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, glowR);
        gradient.addColorStop(0, `hsla(${p.hue}, 72%, 68%, ${p.alpha * 0.34})`);
        gradient.addColorStop(1, 'transparent');
        ctx.beginPath();
        ctx.arc(p.x, p.y, glowR, 0, Math.PI * 2);
        ctx.fillStyle = gradient;
        ctx.fill();
      }

      animRef.current = requestAnimationFrame(draw);
    }

    animRef.current = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(animRef.current);
      window.removeEventListener('resize', resize);
    };
  }, [reducedMotion, isWarm]);

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!interactive && phase !== 'afterglow') return;
      const particles = particlesRef.current;
      const scale = Math.min(window.devicePixelRatio || 1, 1.5);
      const mx = e.clientX * scale;
      const my = e.clientY * scale;

      for (const p of particles) {
        const dx = p.x - mx;
        const dy = p.y - my;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 1 && dist < 130 * scale) {
          const force = ((130 * scale - dist) / (130 * scale)) * 0.75;
          p.vx += (dx / dist) * force;
          p.vy += (dy / dist) * force;
        }
      }
    },
    [interactive, phase],
  );

  return (
    <canvas
      ref={canvasRef}
      onPointerMove={handlePointerMove}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 0,
        background: '#050510',
      }}
    />
  );
}
