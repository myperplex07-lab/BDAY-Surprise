// ─── Vertex Shader: Curl-Noise Cosmic Field (Locked / Gate) ───

export const particleVertex = /* glsl */ `
  uniform float uTime;
  uniform float uIntensity;
  uniform float uAttraction;
  uniform float uAudio;
  uniform vec3 uAttractorPos;
  uniform vec2 uPointer;
  uniform float uPointerActive;
  uniform float uDpr;

  attribute float aSize;
  attribute float aPhase;
  attribute vec3 aVelocity;
  attribute float aLife;

  varying float vAlpha;
  varying float vLife;
  varying float vCore;
  varying vec3 vColor;

  vec3 curlNoise(vec3 p) {
    float e = 0.14;
    float t1 = uTime * 0.22;
    float n = sin(p.x * 1.3 + t1) * cos(p.y * 1.1 + uTime * 0.16) * sin(p.z * 1.5 + uTime * 0.2);
    float nx = sin((p.x + e) * 1.3 + t1) * cos(p.y * 1.1 + uTime * 0.16) * sin(p.z * 1.5 + uTime * 0.2);
    float ny = sin(p.x * 1.3 + t1) * cos((p.y + e) * 1.1 + uTime * 0.16) * sin(p.z * 1.5 + uTime * 0.2);
    float nz = sin(p.x * 1.3 + t1) * cos(p.y * 1.1 + uTime * 0.16) * sin((p.z + e) * 1.5 + uTime * 0.2);

    return vec3((ny - n) - (nz - n), (nz - n) - (nx - n), (nx - n) - (ny - n)) / e;
  }

  void main() {
    vec3 pos = position;
    float t = uTime * 0.14 + aPhase * 6.283;

    vec3 curl = curlNoise(pos * 0.26 + t * 0.04) * uIntensity;
    pos += curl * (0.45 + uAudio * 0.35);

    float angle = uTime * 0.07 + aPhase * 6.283;
    pos.x += sin(angle) * 0.25 * uIntensity;
    pos.z += cos(angle) * 0.25 * uIntensity;

    // Pull gently inward during final minute/seconds
    if (uAttraction > 0.0) {
      vec3 toAttractor = uAttractorPos - pos;
      float dist = length(toAttractor);
      if (dist > 0.001) {
        float falloff = 1.0 - smoothstep(0.2, 9.0, dist);
        pos += (toAttractor / dist) * min(dist * 0.85, uAttraction * falloff);
      }
    }

    // Subtle pointer swirl
    if (uPointerActive > 0.01) {
      vec2 toPtr = pos.xy - uPointer * vec2(6.5, 4.0);
      float ptrDist = length(toPtr);
      if (ptrDist > 0.001 && ptrDist < 2.6) {
        float push = (1.0 - ptrDist / 2.6) * uPointerActive * 0.65;
        pos.xy += (toPtr / ptrDist) * push;
      }
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float distZ = max(1.5, -mvPosition.z);
    // Crisp pinpoint starlight sizes (1.4px - 8px) so additive particles never blow out into fog
    float sizeScale = aSize * (1.0 + uAudio * 0.35) * (20.0 / distZ) * uDpr;
    gl_PointSize = clamp(sizeScale, 1.3, 8.5 * uDpr);

    float depth = smoothstep(-14.0, 4.0, mvPosition.z);
    vec3 sapphire = vec3(0.22, 0.48, 0.96);
    vec3 violet = vec3(0.54, 0.32, 0.98);
    vColor = mix(sapphire, violet, depth);
    vColor = mix(vColor, vec3(0.92, 0.89, 1.0), clamp(aLife * 0.35 + uAudio * 0.25, 0.0, 0.7));

    float centerDist = length(position.xy);
    float twinkle = 0.65 + 0.35 * sin(uTime * 1.8 + aPhase * 15.0);
    float radialFade = 1.0 - smoothstep(1.0, 12.5, centerDist);
    vAlpha = radialFade * (0.14 + 0.26 * aLife) * twinkle;
    vCore = smoothstep(1.55, 2.1, aSize) * 0.8 + aLife * 0.25;
    vLife = aLife;
  }
`;

export const particleFragment = /* glsl */ `
  varying float vAlpha;
  varying float vLife;
  varying float vCore;
  varying vec3 vColor;

  void main() {
    vec2 center = gl_PointCoord - 0.5;
    float dist = length(center);
    if (dist > 0.5) discard;

    // Optical pinpoint kernel: bright center + soft delicate exponential aura
    float r = dist * 2.0;
    float pinpoint = exp(-r * r * 7.5);
    float halo = exp(-r * 3.6) * 0.22;
    float shape = pinpoint + halo;

    float alpha = clamp(shape * vAlpha, 0.0, 1.0);
    vec3 color = vColor * (0.45 + vCore * 0.75 + pinpoint * 0.85);

    gl_FragColor = vec4(color, alpha);
  }
`;

// ─── Central Structure Vertex ───

export const structureVertex = /* glsl */ `
  uniform float uTime;
  uniform float uGlow;
  uniform float uExplode;
  uniform float uAudio;

  varying vec3 vNormal;
  varying vec3 vPosition;
  varying float vGlow;

  void main() {
    vec3 pos = position;

    float breathe = 1.0 + sin(uTime * 0.8) * 0.025 + uAudio * 0.06;
    pos *= breathe;

    if (uExplode > 0.0) {
      float len = length(pos);
      vec3 dir = len > 0.001 ? pos / len : vec3(0.0, 1.0, 0.0);
      pos += dir * uExplode * 14.0 * (1.0 + sin(pos.x * 9.0 + pos.y * 7.0) * 0.35);
    }

    vNormal = normalize(normalMatrix * normal);
    vPosition = pos;
    vGlow = uGlow;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

export const structureFragment = /* glsl */ `
  uniform float uTime;
  uniform float uGlow;
  uniform float uExplode;
  uniform vec3 uColor;

  varying vec3 vNormal;
  varying vec3 vPosition;
  varying float vGlow;

  void main() {
    float edge = 1.0 - abs(dot(vNormal, vec3(0.0, 0.0, 1.0)));
    edge = pow(edge, 1.6);

    float pulse = sin(uTime * 2.0) * 0.22 + 0.78;
    vec3 glowColor = mix(uColor, vec3(0.95, 0.92, 1.0), min(1.0, uGlow * 0.28));

    float alpha = clamp(edge * (0.32 + uGlow * 0.45) * pulse, 0.0, 0.95);
    vec3 finalColor = glowColor * (0.85 + uGlow * 1.15);

    alpha *= clamp(1.0 - uExplode * 0.85, 0.0, 1.0);
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

// ─── Procedural Velvet Aurora / Volumetric Light Backdrop ───

export const backdropVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const backdropFragment = /* glsl */ `
  uniform float uTime;
  uniform float uWarmth;
  uniform float uAudio;
  uniform float uBurst;
  uniform vec2 uCenter;

  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p *= 2.02;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 centered = vUv - uCenter;
    float dist = length(centered);
    float angle = atan(centered.y, centered.x);

    // Delicate volumetric radial shafts & deep cosmic aurora
    float rays = sin(angle * 6.0 + uTime * 0.14) * 0.5 + 0.5;
    rays *= sin(angle * 11.0 - uTime * 0.09) * 0.5 + 0.5;
    float neb = fbm(centered * 3.4 + vec2(uTime * 0.025, -uTime * 0.018));

    float radialMask = exp(-dist * (3.2 - clamp(uBurst, 0.0, 1.0) * 0.9));
    float energy = 0.14 + uAudio * 0.16 + clamp(uBurst, 0.0, 1.5) * 0.12;

    vec3 deepVoid = vec3(0.012, 0.012, 0.032);
    vec3 coldNeb = mix(deepVoid, vec3(0.24, 0.14, 0.62), neb * 0.72 + rays * 0.28);
    vec3 warmNeb = mix(vec3(0.022, 0.015, 0.022), vec3(0.55, 0.36, 0.12), neb * 0.65 + rays * 0.35);

    vec3 col = deepVoid + mix(coldNeb, warmNeb, uWarmth) * radialMask * energy;
    gl_FragColor = vec4(col, 1.0);
  }
`;

// ─── Gold Morphing Starlight Particles (Reveal & Afterglow) ───

export const goldParticleVertex = /* glsl */ `
  uniform float uTime;
  uniform float uDpr;
  uniform float uMorph;
  uniform float uAudio;
  uniform float uScatter;
  uniform vec2 uPointer;
  uniform float uHoldPower;
  uniform float uPointerActive;

  attribute float aSize;
  attribute float aPhase;
  attribute float aLife;
  attribute vec3 aTarget;

  varying float vAlpha;
  varying float vShimmer;
  varying float vCore;
  varying vec3 vColor;

  void main() {
    vec3 cosmos = position;
    float t = uTime * 0.2 + aPhase * 6.283;
    cosmos.x += sin(t + cosmos.y * 1.3) * 0.26;
    cosmos.y += cos(t * 0.72 + cosmos.x * 1.1) * 0.22;
    cosmos.z += sin(t * 0.52 + cosmos.z) * 0.22;

    vec3 target = aTarget;
    target.x += sin(uTime * 0.85 + aPhase * 6.283) * 0.015;
    target.y += cos(uTime * 0.75 + aPhase * 6.283) * 0.015;

    float morphAmt = clamp(uMorph, 0.0, 1.0);
    vec3 pos = mix(cosmos, target, morphAmt);

    float lenPos = length(pos);
    vec3 radialDir = lenPos > 0.001 ? pos / lenPos : vec3(0.0, 1.0, 0.0);
    pos += radialDir * (uScatter * 2.4 + uAudio * 0.22);

    // Interactive pointer vortex / gathering
    if (uPointerActive > 0.01 || uHoldPower > 0.01) {
      vec3 ptrPos = vec3(uPointer.x * 6.0, uPointer.y * 3.5, 0.4);
      vec3 deltaPtr = ptrPos - pos;
      float d = length(deltaPtr);
      if (d > 0.001) {
        if (uHoldPower > 0.01) {
          float pull = (1.0 - smoothstep(0.4, 10.0, d)) * uHoldPower * 2.0;
          vec3 tangent = vec3(-deltaPtr.y, deltaPtr.x, 0.0);
          pos += (deltaPtr / d) * pull + normalize(tangent + vec3(0.0001)) * uHoldPower * 0.42;
        } else if (d < 3.0) {
          float brush = (1.0 - d / 3.0) * uPointerActive * 0.95;
          vec3 tangent = vec3(-deltaPtr.y, deltaPtr.x, 0.22);
          pos += normalize(tangent) * brush;
        }
      }
    }

    vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPosition;

    float distZ = max(1.5, -mvPosition.z);
    // Keep sculpted glyph points ultra crisp (2-4px), cosmos stars 1.5-8px
    float sizeMul = mix(21.0, 13.0, morphAmt);
    float sizeScale = aSize * (1.0 + uAudio * 0.35 + uHoldPower * 0.25) * (sizeMul / distZ) * uDpr;
    gl_PointSize = clamp(sizeScale, 1.3, mix(8.5, 5.2, morphAmt) * uDpr);

    float colorMix = sin(aPhase * 6.283 + uTime * 0.35) * 0.5 + 0.5;
    vec3 gold = vec3(0.84, 0.66, 0.27);
    vec3 amber = vec3(0.94, 0.62, 0.24);
    vec3 champagne = vec3(1.0, 0.93, 0.78);
    vColor = mix(gold, amber, colorMix);
    vColor = mix(vColor, champagne, clamp(morphAmt * 0.25 + uHoldPower * 0.3 + aLife * 0.15, 0.0, 0.75));

    float centerDist = length(pos.xy);
    float baseAlpha = mix(0.24, 0.32, morphAmt);
    float radialFade = 1.0 - smoothstep(3.0, 17.0, centerDist);
    vAlpha = radialFade * (baseAlpha * 0.45 + baseAlpha * 0.85 * aLife);
    vCore = smoothstep(1.5, 1.95, aSize) * 0.75 + aLife * 0.2;
    vShimmer = 0.68 + 0.32 * sin(uTime * 2.2 + aPhase * 12.0);
  }
`;

export const goldParticleFragment = /* glsl */ `
  varying float vAlpha;
  varying float vShimmer;
  varying float vCore;
  varying vec3 vColor;

  void main() {
    vec2 center = gl_PointCoord - 0.5;
    float dist = length(center);
    if (dist > 0.5) discard;

    float r = dist * 2.0;
    float pinpoint = exp(-r * r * 7.5);
    float halo = exp(-r * 3.8) * 0.2;
    float shape = pinpoint + halo;

    float alpha = clamp(shape * vAlpha * vShimmer, 0.0, 1.0);
    vec3 color = vColor * (0.5 + vCore * 0.75 + pinpoint * 0.85);

    gl_FragColor = vec4(color, alpha);
  }
`;
