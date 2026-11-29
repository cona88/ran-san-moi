/**
 * Photorealistic Atmospheric Sky Dome (Rayleigh + Mie scattering, crisp sun/moon disc,
 * twinkling stars & dark-theme aurora ribbons), Soft Procedural Volumetric Cumulus &
 * Wispy Cirrus Clouds, and Animated Schlick-Fresnel Reflective Water Shader.
 *
 * 100% deterministic (seeded Mulberry32 PRNG — zero `Math.random()`),
 * zero external assets, safe in headless Node/Vitest when `document` is undefined,
 * zero per-frame heap allocations in `update()`, and leak-free in `dispose()`.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Quaternion,
  ShaderMaterial,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { VisualTheme } from '../core/types';

export const SKY_DOME_RADIUS = 1080;

const CUMULUS_COUNT = 36;
const CIRRUS_COUNT = 16;

const M4_SCRATCH = new Matrix4();
const POS_SCRATCH = new Vector3();
const SCALE_SCRATCH = new Vector3();
const EULER_SCRATCH = new Euler();
const QUAT_SCRATCH = new Quaternion();

interface SeededRng {
  next(): number;
}

function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  return {
    next(): number {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

/** Deterministic 2D hash -> [0, 1] for procedural cloud painting. */
function hash2D(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function smooth2DNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function fbm2D(x: number, y: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += smooth2DNoise(x * freq, y * freq, seed + i * 31) * amp;
    norm += amp;
    freq *= 2.03;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// Theme Atmosphere & Water Palettes
// ---------------------------------------------------------------------------

interface SkyAtmosphereThemeSpec {
  readonly zenithHex: number;
  readonly midHex: number;
  readonly horizonHex: number;
  readonly horizonRoseHex: number;
  readonly groundHazeHex: number;
  readonly sunHex: number;
  readonly mieTintHex: number;
  readonly sunDir: readonly [number, number, number];
  readonly sunDiscBoost: number;
  readonly mieStrength: number;
  readonly mieG: number;
  readonly starIntensity: number;
  readonly auroraIntensity: number;
  readonly auroraColorA: number;
  readonly auroraColorB: number;
  readonly cirrusVeilOpacity: number;
  readonly cumulusTintHex: number;
  readonly cumulusOpacity: number;
  readonly cirrusTintHex: number;
  readonly cirrusOpacity: number;
  // Translucent double rainbow / moonbow arc
  readonly rainbowOpacity: number;
  readonly rainbowMoonbowMix: number;
  // Water matching palette
  readonly waterShallowHex: number;
  readonly waterDeepHex: number;
  readonly oceanShallowHex: number;
  readonly oceanDeepHex: number;
  readonly foamHex: number;
  readonly fogHex: number;
  readonly specularIntensity: number;
}

const ATMOSPHERE_THEMES: Readonly<Record<VisualTheme, SkyAtmosphereThemeSpec>> = {
  honeycomb_arena: {
    // Breathtaking Ghibli/Disney golden-hour sky: radiant cerulean-azure zenith -> luminous crystal sky-blue -> golden-champagne & warm rose-peach horizon
    zenithHex: 0x1b6fe8,
    midHex: 0x6ecbff,
    horizonHex: 0xffd9a0,
    horizonRoseHex: 0xffc8b0,
    groundHazeHex: 0xbce6ff,
    sunHex: 0xfff8d6,
    mieTintHex: 0xffcf88,
    sunDir: [-0.46, 0.36, -0.81],
    sunDiscBoost: 1.58,
    mieStrength: 0.56,
    mieG: 0.76,
    starIntensity: 0.0,
    auroraIntensity: 0.0,
    auroraColorA: 0xffd166,
    auroraColorB: 0xff9770,
    cirrusVeilOpacity: 0.22,
    cumulusTintHex: 0xfffaf2,
    cumulusOpacity: 0.94,
    cirrusTintHex: 0xfff3e2,
    cirrusOpacity: 0.62,
    rainbowOpacity: 0.58,
    rainbowMoonbowMix: 0.0,
    waterShallowHex: 0x3ef0dd,
    waterDeepHex: 0x0c78b8,
    oceanShallowHex: 0x26d4e0,
    oceanDeepHex: 0x0a54a8,
    foamHex: 0xfffcf2,
    fogHex: 0xbce3fc,
    specularIntensity: 1.38,
  },
  candy_island: {
    // Dreamy pastel rose-violet fairytale sunset with peach-gold horizon & luminous glow
    zenithHex: 0x46308f,
    midHex: 0xe07cb5,
    horizonHex: 0xffcfa8,
    horizonRoseHex: 0xff9ec8,
    groundHazeHex: 0xf0b6d0,
    sunHex: 0xfff0be,
    mieTintHex: 0xffa890,
    sunDir: [-0.52, 0.25, -0.82],
    sunDiscBoost: 1.54,
    mieStrength: 0.64,
    mieG: 0.74,
    starIntensity: 0.28,
    auroraIntensity: 0.24,
    auroraColorA: 0xffa8e2,
    auroraColorB: 0x98ffe6,
    cirrusVeilOpacity: 0.24,
    cumulusTintHex: 0xffe4e0,
    cumulusOpacity: 0.92,
    cirrusTintHex: 0xffd4e4,
    cirrusOpacity: 0.64,
    rainbowOpacity: 0.6,
    rainbowMoonbowMix: 0.08,
    waterShallowHex: 0x58f2e4,
    waterDeepHex: 0x266cc2,
    oceanShallowHex: 0x42cce0,
    oceanDeepHex: 0x2252a4,
    foamHex: 0xfff5fb,
    fogHex: 0xe6a8c4,
    specularIntensity: 1.42,
  },
  crystal_garden: {
    // Luminous amethyst-sapphire starlight twilight with vibrant emerald-magenta aurora & moonbow
    zenithHex: 0x0b082b,
    midHex: 0x28186b,
    horizonHex: 0x4e2d94,
    horizonRoseHex: 0x8a46bd,
    groundHazeHex: 0x2a1a5e,
    sunHex: 0xf5eeff,
    mieTintHex: 0xbc9aff,
    sunDir: [-0.42, 0.44, -0.79],
    sunDiscBoost: 1.4,
    mieStrength: 0.4,
    mieG: 0.81,
    starIntensity: 1.15,
    auroraIntensity: 0.98,
    auroraColorA: 0x4cffdc,
    auroraColorB: 0xf47eff,
    cirrusVeilOpacity: 0.1,
    cumulusTintHex: 0xaa8ce6,
    cumulusOpacity: 0.58,
    cirrusTintHex: 0xc6acf6,
    cirrusOpacity: 0.42,
    rainbowOpacity: 0.38,
    rainbowMoonbowMix: 0.58,
    waterShallowHex: 0x44e6ee,
    waterDeepHex: 0x1c3898,
    oceanShallowHex: 0x2884c8,
    oceanDeepHex: 0x12267a,
    foamHex: 0xd4fff8,
    fogHex: 0x35206e,
    specularIntensity: 1.18,
  },
  starlight_galaxy: {
    // Deep radiant sapphire arctic cosmos with crystalline starlight, vivid cyan-violet aurora & moonbow
    zenithHex: 0x050c28,
    midHex: 0x122c6b,
    horizonHex: 0x224c94,
    horizonRoseHex: 0x387ac8,
    groundHazeHex: 0x12285c,
    sunHex: 0xe8f6ff,
    mieTintHex: 0x8acbff,
    sunDir: [-0.44, 0.46, -0.77],
    sunDiscBoost: 1.38,
    mieStrength: 0.38,
    mieG: 0.83,
    starIntensity: 1.24,
    auroraIntensity: 1.06,
    auroraColorA: 0x44faff,
    auroraColorB: 0xa078ff,
    cirrusVeilOpacity: 0.08,
    cumulusTintHex: 0x7094d0,
    cumulusOpacity: 0.5,
    cirrusTintHex: 0x98baff,
    cirrusOpacity: 0.36,
    rainbowOpacity: 0.36,
    rainbowMoonbowMix: 0.65,
    waterShallowHex: 0x36d4f5,
    waterDeepHex: 0x0d2d7c,
    oceanShallowHex: 0x1b6cb8,
    oceanDeepHex: 0x092062,
    foamHex: 0xc2f6ff,
    fogHex: 0x18346e,
    specularIntensity: 1.22,
  },
};

/** Returns the atmospheric horizon hex for mountain aerial-perspective alignment. */
export function getAtmosphereHorizonHex(theme: VisualTheme): number {
  return ATMOSPHERE_THEMES[theme].horizonHex;
}

/** Returns the atmospheric mid-sky hex so distant alpine haze blends luminous sky-blue with golden horizon. */
export function getAtmosphereMidHex(theme: VisualTheme): number {
  return ATMOSPHERE_THEMES[theme].midHex;
}

// ---------------------------------------------------------------------------
// 1. Procedural 512x512 Luminous Painterly Ghibli Cumulus & Cirrus Textures
// ---------------------------------------------------------------------------

function paintCumulusCloudTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Multi-lobe billowing Studio Ghibli cumulus silhouette (plush towering puffs, soft glowing base)
  const lobes: readonly { cx: number; cy: number; rx: number; ry: number; w: number }[] = [
    { cx: 0.5, cy: 0.52, rx: 0.35, ry: 0.25, w: 1.0 },
    { cx: 0.34, cy: 0.56, rx: 0.27, ry: 0.21, w: 0.94 },
    { cx: 0.66, cy: 0.57, rx: 0.26, ry: 0.2, w: 0.9 },
    { cx: 0.44, cy: 0.39, rx: 0.23, ry: 0.21, w: 0.96 },
    { cx: 0.59, cy: 0.42, rx: 0.21, ry: 0.19, w: 0.89 },
    { cx: 0.23, cy: 0.62, rx: 0.2, ry: 0.14, w: 0.74 },
    { cx: 0.77, cy: 0.62, rx: 0.19, ry: 0.14, w: 0.7 },
  ];

  for (let py = 0; py < size; py++) {
    const v = py / (size - 1); // 0 = top of cloud, 1 = bottom of cloud
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);

      // Compute smooth billowing lobe envelope
      let env = 0;
      for (let k = 0; k < lobes.length; k++) {
        const lb = lobes[k]!;
        const dx = (u - lb.cx) / lb.rx;
        const dy = (v - lb.cy) / lb.ry;
        const d2 = dx * dx + dy * dy;
        if (d2 < 1.38) {
          const val = (1 - smoothstep(0.08, 1.14, Math.sqrt(d2))) * lb.w;
          if (val > env) env = val;
        }
      }

      // Softly sculpted flat-ish cumulus base with feathery perimeter fade
      const baseCut = smoothstep(0.77, 0.6, v);
      const borderFade =
        smoothstep(0.02, 0.13, u) *
        smoothstep(0.98, 0.87, u) *
        smoothstep(0.03, 0.14, v) *
        smoothstep(0.96, 0.79, v);

      // Multi-octave painterly billowing detail (domain-warped FBM)
      const warpX = fbm2D(u * 4.5 + 1.7, v * 4.5 + 3.1, 3, 101) - 0.5;
      const warpY = fbm2D(u * 4.5 + 8.3, v * 4.5 - 2.4, 3, 211) - 0.5;
      const detail = fbm2D((u + warpX * 0.12) * 7.2 + 2.1, (v + warpY * 0.12) * 7.2 + 0.9, 5, 307);
      const fine = fbm2D(u * 16.5 + 5.2, v * 16.5 - 1.3, 3, 419);

      const rawDensity = env * (0.44 + 0.56 * baseCut) - (1 - detail) * 0.42 - (1 - fine) * 0.09;
      const alpha = clamp01(smoothstep(0.035, 0.52, rawDensity) * borderFade);

      // Painterly Ghibli three-stop shading (ZERO muddy grey!):
      // 1) Dreamy pastel lavender-blue underside -> 2) Warm sunlit ivory-gold cream body -> 3) Soft rose-gold/apricot rim-light
      const topSun = clamp01(1 - (v - 0.22) * 1.85);
      const leftSun = clamp01(0.76 - (u - 0.34) * 0.52);
      const thickness = clamp01(rawDensity * 1.48);
      const sunlitMask = clamp01(
        0.24 + topSun * 0.54 + leftSun * 0.16 + (detail - 0.48) * 0.28,
      );
      const roseApricotRim = smoothstep(0.62, 0.1, thickness) * clamp01(topSun * 0.75 + 0.28);

      // Base lavender-blue underside [0.77, 0.80, 0.97] -> sunlit ivory-gold cream top [1.0, 0.985, 0.91]
      let r = 0.77 + sunlitMask * 0.23;
      let g = 0.8 + sunlitMask * 0.185;
      let b = 0.97 - sunlitMask * 0.055;

      // Blend warm rose-gold / apricot luminous rim-lighting along thin backlit cloud edges
      const rimAmt = clamp01(roseApricotRim * 0.55);
      r = r + (1.0 - r) * rimAmt;
      g = g + (0.9 - g) * rimAmt * 0.55;
      b = b + (0.8 - b) * rimAmt * 0.65;

      // Crisp sunlit cream peak highlight on upper-left billowing crowns
      const crownGlow = smoothstep(0.68, 0.96, sunlitMask) * topSun * 0.16;
      r = clamp01(r + crownGlow);
      g = clamp01(g + crownGlow * 0.94);
      b = clamp01(b + crownGlow * 0.72);

      const idx = (py * size + px) * 4;
      data[idx] = Math.round(r * 255);
      data[idx + 1] = Math.round(g * 255);
      data[idx + 2] = Math.round(b * 255);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function paintCirrusCloudTexture(): CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  const data = img.data;

  for (let py = 0; py < size; py++) {
    const v = py / (size - 1);
    for (let px = 0; px < size; px++) {
      const u = px / (size - 1);

      // Elliptical horizontal streak mask
      const dx = (u - 0.5) / 0.46;
      const dy = (v - 0.5) / 0.34;
      const mask = 1 - smoothstep(0.15, 1.0, Math.sqrt(dx * dx + dy * dy));

      // Wind-sheared anisotropic domain-warped silky streaks
      const shear = fbm2D(u * 3.2 + 4.0, v * 8.5 + 1.2, 3, 503) - 0.5;
      const streakA = fbm2D((u + shear * 0.22) * 3.6, (v + shear * 0.08) * 16.5, 4, 617);
      const streakB = fbm2D(u * 6.8 + 11.4, (v + u * 0.28) * 24.0, 3, 733);
      const wisp = streakA * 0.68 + streakB * 0.32;

      const alpha = clamp01(smoothstep(0.36, 0.76, wisp) * mask * 0.9);
      const glow = clamp01(0.88 + (1 - v) * 0.12 + (wisp - 0.5) * 0.16);
      // Warm sunlit ivory-gold & rose-peach feathering
      const idx = (py * size + px) * 4;
      data[idx] = Math.round(clamp01(glow * 1.02) * 255);
      data[idx + 1] = Math.round(clamp01(glow * 0.97) * 255);
      data[idx + 2] = Math.round(clamp01(glow * 0.91) * 255);
      data[idx + 3] = Math.round(alpha * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// 2. Radiant Golden-Hour Fairytale Atmospheric Sky Dome Shader
// ---------------------------------------------------------------------------

const SKY_VERTEX_SHADER = /* glsl */ `
varying vec3 vSkyDir;

void main() {
  vSkyDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = /* glsl */ `
uniform vec3 uZenithColor;
uniform vec3 uMidColor;
uniform vec3 uHorizonColor;
uniform vec3 uHorizonRoseColor;
uniform vec3 uGroundHazeColor;
uniform vec3 uSunColor;
uniform vec3 uMieTint;
uniform vec3 uSunDir;
uniform float uSunDiscBoost;
uniform float uMieStrength;
uniform float uMieG;
uniform float uStarIntensity;
uniform float uAuroraIntensity;
uniform vec3 uAuroraColorA;
uniform vec3 uAuroraColorB;
uniform float uCirrusVeilOpacity;
uniform float uTime;

varying vec3 vSkyDir;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

float vNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

float skyFbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    s += vNoise(p) * a;
    p = rot * p * 2.04 + vec2(13.7, -9.2);
    a *= 0.5;
  }
  return s;
}

void main() {
  vec3 dir = normalize(vSkyDir);
  vec3 sunDir = normalize(uSunDir);

  float y = dir.y;
  float elev = max(y, 0.0);
  float cosTheta = dot(dir, sunDir);
  float sunForward = max(cosTheta, 0.0);

  // Radiant Ghibli/Disney Rayleigh atmospheric gradient: deep cerulean zenith -> crystal sky-blue mid -> golden-champagne & warm rose-peach horizon
  // Tuned so rich cerulean & sky-blue fill the upper panoramic frame while golden-peach warms the lower 0..9 deg horizon
  float midBlend = pow(1.0 - elev, 1.85);
  float horizonBand = pow(1.0 - elev, 7.2);
  float roseSheen = pow(1.0 - elev, 4.4) * (0.28 + 0.34 * (1.0 - sunForward * 0.65));
  vec3 horizonMix = mix(uHorizonRoseColor, uHorizonColor, 0.45 + 0.55 * sunForward);

  vec3 sky = mix(uZenithColor, uMidColor, midBlend);
  sky = mix(sky, uHorizonRoseColor, roseSheen * 0.34);
  sky = mix(sky, horizonMix, horizonBand);

  // Below horizon smooth blend into luminous sky-aqua / twilight ocean mist
  if (y < 0.0) {
    float downT = smoothstep(0.0, -0.22, y);
    sky = mix(horizonMix, uGroundHazeColor, downT);
  }

  // Forward Mie atmospheric scattering + sunlit golden-hour horizon bloom
  float g = uMieG;
  float denom = max(0.055, 1.0 + g * g - 2.0 * g * cosTheta);
  float miePhase = (1.0 - g * g) / (denom * sqrt(denom));
  float horizonSunWash = pow(sunForward, 2.8) * pow(1.0 - elev, 3.2) * 0.46;
  float mieGlow = min(miePhase * 0.088, 1.35) * uMieStrength * smoothstep(-0.08, 0.08, y);
  sky += uMieTint * (mieGlow + horizonSunWash * uMieStrength);

  // Radiant golden sun / moon disc + multi-layered luminous solar corona aureole
  float disc = smoothstep(0.99938, 0.99982, cosTheta) * smoothstep(-0.02, 0.04, y);
  float innerCorona = pow(sunForward, 140.0) * 0.68;
  float midCorona = pow(sunForward, 24.0) * 0.24;
  float wideCorona = pow(sunForward, 6.0) * 0.08;
  float aureole = (innerCorona + midCorona + wideCorona) * uMieStrength;
  sky += uSunColor * (disc * uSunDiscBoost + aureole * smoothstep(-0.05, 0.06, y));

  // Silky high-altitude sunlit cirrus veil catching warm gold & rose sky light
  if (uCirrusVeilOpacity > 0.005 && y > 0.04) {
    vec2 skyPlane = dir.xz / (y + 0.24);
    float veil = skyFbm(skyPlane * vec2(0.75, 1.95) + vec2(uTime * 0.0045, uTime * 0.0015));
    float veilMask = smoothstep(0.5, 0.82, veil) * smoothstep(0.05, 0.24, y) * smoothstep(0.96, 0.36, y);
    vec3 veilCol = mix(uHorizonRoseColor, uSunColor, 0.45 + 0.42 * sunForward);
    sky = mix(sky, veilCol, veilMask * uCirrusVeilOpacity);
  }

  // Dual-layer procedural twinkling diamond starfield for dark & twilight themes (visible right above mountain silhouettes!)
  if (uStarIntensity > 0.01 && y > 0.02) {
    float elevFade = smoothstep(0.02, 0.11, y);
    // Primary bright hero stars
    vec2 starUv = vec2(atan(dir.z, dir.x) * 44.0, asin(clamp(dir.y, -1.0, 1.0)) * 44.0);
    vec2 cell = floor(starUv);
    vec2 f = fract(starUv) - 0.5;
    float rnd = hash21(cell);
    if (rnd > 0.952) {
      vec2 jitter = (vec2(hash21(cell + 17.3), hash21(cell + 41.9)) - 0.5) * 0.56;
      float d = length(f - jitter);
      float brightness = smoothstep(0.19, 0.014, d);
      float twinkle = 0.65 + 0.35 * sin(uTime * (2.2 + fract(rnd * 97.1) * 4.5) + rnd * 62.0);
      vec3 starTint = mix(vec3(0.76, 0.9, 1.0), vec3(1.0, 0.94, 0.8), fract(rnd * 31.7));
      sky += starTint * brightness * twinkle * elevFade * uStarIntensity * 1.32;
    }
    // Secondary fine stardust shimmer
    vec2 fineUv = vec2(atan(dir.z, dir.x) * 86.0, asin(clamp(dir.y, -1.0, 1.0)) * 86.0);
    vec2 fCell = floor(fineUv);
    vec2 ff = fract(fineUv) - 0.5;
    float fRnd = hash21(fCell + 91.7);
    if (fRnd > 0.956) {
      vec2 fJit = (vec2(hash21(fCell + 11.1), hash21(fCell + 53.7)) - 0.5) * 0.52;
      float fd = length(ff - fJit);
      float fBright = smoothstep(0.17, 0.02, fd);
      float fTwinkle = 0.62 + 0.38 * sin(uTime * (3.1 + fract(fRnd * 63.3) * 5.0) + fRnd * 48.0);
      vec3 fTint = mix(vec3(0.84, 0.92, 1.0), vec3(1.0, 0.86, 0.98), fract(fRnd * 19.3));
      sky += fTint * fBright * fTwinkle * elevFade * uStarIntensity * 0.78;
    }
  }

  // Luminous twin-curtain procedural Aurora Borealis ribbons sweeping visibly across the open night sky
  if (uAuroraIntensity > 0.01 && y > 0.035 && y < 0.72) {
    float az = atan(dir.z, dir.x);
    float bandA = sin(az * 3.0 + uTime * 0.14 + sin(az * 7.0 - uTime * 0.11) * 0.45);
    float curtainPosA = 0.085 + bandA * 0.04 + skyFbm(vec2(az * 2.4 + uTime * 0.05, 1.7)) * 0.07;
    float verticalMaskA = smoothstep(curtainPosA - 0.03, curtainPosA + 0.015, y) *
      smoothstep(curtainPosA + 0.22, curtainPosA + 0.04, y);
    float rayDetailA = 0.55 + 0.45 * skyFbm(vec2(az * 14.0 + uTime * 0.16, y * 5.5 - uTime * 0.08));
    float northBias = smoothstep(-0.35, 0.75, -dir.z * 0.65 + 0.35);
    float auroraA = verticalMaskA * rayDetailA * northBias;
    vec3 colA = mix(uAuroraColorA, uAuroraColorB, clamp((y - curtainPosA) * 4.5, 0.0, 1.0));

    // Secondary higher shimmering silk ribbon
    float bandB = cos(az * 2.5 - uTime * 0.12 + sin(az * 5.0 + uTime * 0.09) * 0.4);
    float curtainPosB = 0.165 + bandB * 0.045 + skyFbm(vec2(az * 3.1 - uTime * 0.04, 6.2)) * 0.065;
    float verticalMaskB = smoothstep(curtainPosB - 0.03, curtainPosB + 0.02, y) *
      smoothstep(curtainPosB + 0.19, curtainPosB + 0.04, y);
    float rayDetailB = 0.5 + 0.5 * skyFbm(vec2(az * 11.0 - uTime * 0.13, y * 6.0 + uTime * 0.06));
    float auroraB = verticalMaskB * rayDetailB * (0.45 + 0.55 * northBias) * 0.62;
    vec3 colB = mix(uAuroraColorB, uAuroraColorA, clamp((y - curtainPosB) * 4.8, 0.0, 1.0));

    sky += (colA * auroraA + colB * auroraB) * uAuroraIntensity * 0.88;
  }

  gl_FragColor = vec4(sky, 1.0);
}
`;

// ---------------------------------------------------------------------------
// 2b. Majestic Translucent Double Rainbow / Moonbow Arc Shader
// ---------------------------------------------------------------------------

const RAINBOW_VERTEX_SHADER = /* glsl */ `
varying vec2 vUv;
varying float vWorldY;

void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldY = wp.y;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const RAINBOW_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uOpacity;
uniform float uMoonbowMix;

varying vec2 vUv;
varying float vWorldY;

// Smooth dreamy pastel-jewel fairytale spectrum (t = 0 violet -> t = 1 rose-coral)
vec3 fairytaleSpectrum(float t) {
  vec3 cViolet = vec3(0.68, 0.44, 1.0);
  vec3 cBlue   = vec3(0.32, 0.72, 1.0);
  vec3 cAqua   = vec3(0.32, 0.96, 0.88);
  vec3 cMint   = vec3(0.46, 0.98, 0.56);
  vec3 cGold   = vec3(1.0, 0.92, 0.42);
  vec3 cPeach  = vec3(1.0, 0.66, 0.38);
  vec3 cRose   = vec3(1.0, 0.42, 0.6);

  float s = clamp(t, 0.0, 1.0) * 6.0;
  vec3 col = mix(cViolet, cBlue, smoothstep(0.0, 1.0, s));
  col = mix(col, cAqua, smoothstep(1.0, 2.0, s));
  col = mix(col, cMint, smoothstep(2.0, 3.0, s));
  col = mix(col, cGold, smoothstep(3.0, 4.0, s));
  col = mix(col, cPeach, smoothstep(4.0, 5.0, s));
  col = mix(col, cRose, smoothstep(5.0, 6.0, s));
  return col;
}

void main() {
  // Primary luminous bow across v in [0.16..0.52] (violet inner -> rose-coral outer)
  float pT = (vUv.y - 0.16) / 0.36;
  float pEnv = sin(clamp(pT, 0.0, 1.0) * 3.14159265);
  pEnv = pow(max(pEnv, 0.0), 1.45) * step(0.0, pT) * step(pT, 1.0);
  vec3 primaryCol = fairytaleSpectrum(pT);

  // Delicate secondary outer bow across v in [0.64..0.92] with authentic reversed spectrum!
  float sT = (vUv.y - 0.64) / 0.28;
  float sEnv = sin(clamp(sT, 0.0, 1.0) * 3.14159265);
  sEnv = pow(max(sEnv, 0.0), 1.65) * step(0.0, sT) * step(sT, 1.0) * 0.42;
  vec3 secondaryCol = fairytaleSpectrum(1.0 - sT);

  // Subtle pearlescent moonbow desaturation & shimmer for night/twilight themes
  vec3 moonTint = vec3(0.76, 0.88, 1.0);
  primaryCol = mix(primaryCol, mix(vec3(dot(primaryCol, vec3(0.3, 0.55, 0.15))), primaryCol, 0.45) * moonTint * 1.25, uMoonbowMix);
  secondaryCol = mix(secondaryCol, mix(vec3(dot(secondaryCol, vec3(0.3, 0.55, 0.15))), secondaryCol, 0.45) * moonTint * 1.25, uMoonbowMix);

  // Gentle iridescence breathing wave along the sweeping arc
  float shimmer = 0.88 + 0.12 * sin(vUv.x * 14.0 - uTime * 0.75 + vUv.y * 5.0);

  // Graceful atmospheric fade near both arc ends and near the misty alpine valley horizon
  float arcEndFade = smoothstep(0.0, 0.14, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
  float horizonFade = smoothstep(14.0, 44.0, vWorldY);
  float mask = arcEndFade * horizonFade * shimmer;

  vec3 col = primaryCol * pEnv + secondaryCol * sEnv;
  float alpha = clamp((pEnv + sEnv) * mask * uOpacity, 0.0, 1.0);
  if (alpha < 0.002) discard;

  gl_FragColor = vec4(col * alpha, alpha);
}
`;

function buildDoubleRainbowArcGeometry(): BufferGeometry {
  const segsU = 72;
  const segsV = 12;
  const vertCount = (segsU + 1) * (segsV + 1);
  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const indices: number[] = [];

  // Sweeping northern-northeastern valley vista arch framed visibly across the open sky above the Royal Castle!
  const centerAngle = -Math.PI * 0.48;
  const baseRadius = 455;
  const innerBandR = 72;
  const outerBandR = 148;

  for (let iu = 0; iu <= segsU; iu++) {
    const u = iu / segsU;
    // Sweep gracefully from left valley (0.06 PI) over open sky apex to right valley (0.94 PI)
    const alpha = (0.06 + u * 0.88) * Math.PI;
    const cosA = Math.cos(alpha);
    const sinA = Math.sin(alpha);

    for (let iv = 0; iv <= segsV; iv++) {
      const v = iv / segsV;
      const bandR = innerBandR + v * (outerBandR - innerBandR);
      const localX = -cosA * bandR * 1.45;
      const localY = sinA * bandR * 0.72 + 12;

      // Wrap gracefully along the square-aligned valley corridor between mountain ranges
      const arcAz = centerAngle + localX / baseRadius;
      const dx = Math.cos(arcAz);
      const dz = Math.sin(arcAz);
      const maxAxis = Math.max(Math.abs(dx), Math.abs(dz), 1e-4);
      const dist = (1 / maxAxis) * 448;

      const idx = iu * (segsV + 1) + iv;
      positions[idx * 3] = dx * dist;
      positions[idx * 3 + 1] = localY;
      positions[idx * 3 + 2] = dz * dist;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  for (let iu = 0; iu < segsU; iu++) {
    for (let iv = 0; iv < segsV; iv++) {
      const a = iu * (segsV + 1) + iv;
      const b = a + 1;
      const c = a + (segsV + 1);
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

// ---------------------------------------------------------------------------
// 3. Soft Volumetric Cloud Cluster Geometry (Layered 3D Billowing Cards)
// ---------------------------------------------------------------------------

function buildSoftCloudClusterGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  // 3 gently staggered planes give real depth and parallax during camera orbits
  // while keeping pure smooth alpha-blended edges (zero blocky polygons!)
  const cards: readonly { w: number; h: number; ox: number; oy: number; oz: number; ry: number }[] =
    [
      { w: 58, h: 27, ox: 0, oy: 0, oz: 0, ry: 0 },
      { w: 42, h: 22, ox: -13, oy: -2.2, oz: 4.5, ry: 0.18 },
      { w: 40, h: 21, ox: 14, oy: -1.8, oz: -4.2, ry: -0.16 },
    ];

  for (let i = 0; i < cards.length; i++) {
    const c = cards[i]!;
    const raw = new PlaneGeometry(c.w, c.h, 1, 1);
    const geo = raw.index ? raw.toNonIndexed() : raw.clone();
    raw.dispose();
    EULER_SCRATCH.set(0, c.ry, 0);
    QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
    POS_SCRATCH.set(c.ox, c.oy, c.oz);
    SCALE_SCRATCH.set(1, 1, 1);
    M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
    geo.applyMatrix4(M4_SCRATCH);
    parts.push(geo);
  }

  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i]!.dispose();
  return merged ?? new PlaneGeometry(50, 24);
}

interface CloudSlot {
  readonly baseAngle: number;
  readonly radius: number;
  readonly baseY: number;
  readonly speed: number;
  readonly bobPhase: number;
  readonly scaleX: number;
  readonly scaleY: number;
  readonly pitchTilt: number;
}

/**
 * Self-contained Sky Dome + Volumetric Cumulus & Cirrus Cloud Bank view.
 */
export class SkyAtmosphere3D {
  readonly group = new Group();

  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly textures: CanvasTexture[] = [];

  private readonly skyMat: ShaderMaterial;
  private readonly rainbowMat: ShaderMaterial;
  private readonly cumulusMat: MeshBasicMaterial;
  private readonly cirrusMat: MeshBasicMaterial;
  private readonly cumulusTex: CanvasTexture | null;
  private readonly cumulusInst: InstancedMesh;
  private readonly cirrusInst: InstancedMesh;
  private readonly cumulusSlots: CloudSlot[] = [];
  private readonly cirrusSlots: CloudSlot[] = [];

  constructor(initialTheme: VisualTheme = 'honeycomb_arena') {
    this.group.name = 'skyAtmosphere3D';
    const spec = ATMOSPHERE_THEMES[initialTheme];

    // 1. Radiant Golden-Hour Fairytale Atmospheric Sky Dome
    const domeGeo = new SphereGeometry(SKY_DOME_RADIUS, 48, 32);
    this.geometries.push(domeGeo);

    this.skyMat = new ShaderMaterial({
      vertexShader: SKY_VERTEX_SHADER,
      fragmentShader: SKY_FRAGMENT_SHADER,
      side: BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uZenithColor: { value: new Color(spec.zenithHex) },
        uMidColor: { value: new Color(spec.midHex) },
        uHorizonColor: { value: new Color(spec.horizonHex) },
        uHorizonRoseColor: { value: new Color(spec.horizonRoseHex) },
        uGroundHazeColor: { value: new Color(spec.groundHazeHex) },
        uSunColor: { value: new Color(spec.sunHex) },
        uMieTint: { value: new Color(spec.mieTintHex) },
        uSunDir: { value: new Vector3(...spec.sunDir).normalize() },
        uSunDiscBoost: { value: spec.sunDiscBoost },
        uMieStrength: { value: spec.mieStrength },
        uMieG: { value: spec.mieG },
        uStarIntensity: { value: spec.starIntensity },
        uAuroraIntensity: { value: spec.auroraIntensity },
        uAuroraColorA: { value: new Color(spec.auroraColorA) },
        uAuroraColorB: { value: new Color(spec.auroraColorB) },
        uCirrusVeilOpacity: { value: spec.cirrusVeilOpacity },
        uTime: { value: 0 },
      },
    });
    this.materials.push(this.skyMat);

    const skyDome = new Mesh(domeGeo, this.skyMat);
    skyDome.frustumCulled = false;
    skyDome.renderOrder = -30;
    this.group.add(skyDome);

    // 1b. Majestic Translucent Double Rainbow / Moonbow Arc arching across the sunlit fairytale sky
    const rainbowGeo = buildDoubleRainbowArcGeometry();
    this.geometries.push(rainbowGeo);

    this.rainbowMat = new ShaderMaterial({
      vertexShader: RAINBOW_VERTEX_SHADER,
      fragmentShader: RAINBOW_FRAGMENT_SHADER,
      transparent: true,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uOpacity: { value: spec.rainbowOpacity },
        uMoonbowMix: { value: spec.rainbowMoonbowMix },
      },
    });
    this.materials.push(this.rainbowMat);

    const rainbowMesh = new Mesh(rainbowGeo, this.rainbowMat);
    rainbowMesh.frustumCulled = false;
    rainbowMesh.renderOrder = -16;
    this.group.add(rainbowMesh);

    // 2. Luminous Painterly Ghibli Cumulus Clouds (36 layered sunlit banks)
    const cumulusTex = paintCumulusCloudTexture();
    this.cumulusTex = cumulusTex;
    if (cumulusTex) this.textures.push(cumulusTex);
    const cumulusGeo = buildSoftCloudClusterGeometry();
    this.geometries.push(cumulusGeo);

    this.cumulusMat = new MeshBasicMaterial({
      color: spec.cumulusTintHex,
      map: cumulusTex,
      transparent: true,
      opacity: spec.cumulusOpacity,
      depthWrite: false,
      fog: false,
      side: DoubleSide,
    });
    this.materials.push(this.cumulusMat);

    this.cumulusInst = new InstancedMesh(cumulusGeo, this.cumulusMat, CUMULUS_COUNT);
    this.cumulusInst.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cumulusInst.frustumCulled = false;
    this.cumulusInst.renderOrder = -10;
    this.group.add(this.cumulusInst);

    const rng = createSeededRng(0x6c10ad42);
    const rawCumulus: CloudSlot[] = [];
    for (let i = 0; i < CUMULUS_COUNT; i++) {
      const baseAngle = (i / CUMULUS_COUNT) * Math.PI * 2 + (rng.next() - 0.5) * 0.16;
      const band = i % 3;
      const radius =
        band === 0
          ? 320 + rng.next() * 90
          : band === 1
            ? 500 + rng.next() * 120
            : 680 + rng.next() * 145;
      // Float visibly across the open upper sky above the lowered alpine ridges (10-18 deg elevation!)
      const baseY =
        band === 0
          ? 70 + rng.next() * 38
          : band === 1
            ? 108 + rng.next() * 54
            : 146 + rng.next() * 68;
      const baseScale =
        band === 0
          ? 1.35 + rng.next() * 0.45
          : band === 1
            ? 2.25 + rng.next() * 0.85
            : 3.1 + rng.next() * 1.1;
      rawCumulus.push({
        baseAngle,
        radius,
        baseY,
        speed: 0.0024 + rng.next() * 0.0022,
        bobPhase: rng.next() * Math.PI * 2,
        scaleX: baseScale * (1.1 + rng.next() * 0.45),
        scaleY: baseScale * (0.86 + rng.next() * 0.34),
        pitchTilt: 0.14 + band * 0.06,
      });
    }
    // Sort back-to-front by radius so alpha-blended cumulus layers compose seamlessly
    rawCumulus.sort((a, b) => b.radius - a.radius);
    this.cumulusSlots.push(...rawCumulus);

    // 3. Wispy High-Altitude Cirrus Cloud Streaks (16 drifting sky ribbons)
    const cirrusTex = paintCirrusCloudTexture();
    if (cirrusTex) this.textures.push(cirrusTex);
    const cirrusGeo = new PlaneGeometry(195, 68, 1, 1);
    this.geometries.push(cirrusGeo);

    this.cirrusMat = new MeshBasicMaterial({
      color: spec.cirrusTintHex,
      map: cirrusTex,
      transparent: true,
      opacity: spec.cirrusOpacity,
      depthWrite: false,
      fog: false,
      side: DoubleSide,
    });
    this.materials.push(this.cirrusMat);

    this.cirrusInst = new InstancedMesh(cirrusGeo, this.cirrusMat, CIRRUS_COUNT);
    this.cirrusInst.instanceMatrix.setUsage(DynamicDrawUsage);
    this.cirrusInst.frustumCulled = false;
    this.cirrusInst.renderOrder = -14;
    this.group.add(this.cirrusInst);

    for (let i = 0; i < CIRRUS_COUNT; i++) {
      const baseAngle = (i / CIRRUS_COUNT) * Math.PI * 2 + rng.next() * 0.35;
      const radius = 580 + (i % 3) * 115 + rng.next() * 80;
      const baseY = 152 + (i % 4) * 26 + rng.next() * 24;
      const scale = 1.35 + rng.next() * 0.9;
      this.cirrusSlots.push({
        baseAngle,
        radius,
        baseY,
        speed: 0.0014 + rng.next() * 0.0012,
        bobPhase: rng.next() * Math.PI * 2,
        scaleX: scale * (1.25 + rng.next() * 0.45),
        scaleY: scale * (0.78 + rng.next() * 0.3),
        pitchTilt: 0.36 + (i % 3) * 0.12,
      });
    }

    this.setTheme(initialTheme);
    this.update(0);
  }

  /** Returns the procedural painterly cloud texture owned by this SkyAtmosphere3D (for soft cloud wisps). */
  getCumulusTexture(): CanvasTexture | null {
    return this.cumulusTex;
  }

  setTheme(theme: VisualTheme): void {
    const spec = ATMOSPHERE_THEMES[theme];
    const u = this.skyMat.uniforms;
    (u['uZenithColor']!.value as Color).setHex(spec.zenithHex);
    (u['uMidColor']!.value as Color).setHex(spec.midHex);
    (u['uHorizonColor']!.value as Color).setHex(spec.horizonHex);
    (u['uHorizonRoseColor']!.value as Color).setHex(spec.horizonRoseHex);
    (u['uGroundHazeColor']!.value as Color).setHex(spec.groundHazeHex);
    (u['uSunColor']!.value as Color).setHex(spec.sunHex);
    (u['uMieTint']!.value as Color).setHex(spec.mieTintHex);
    (u['uSunDir']!.value as Vector3)
      .set(spec.sunDir[0], spec.sunDir[1], spec.sunDir[2])
      .normalize();
    u['uSunDiscBoost']!.value = spec.sunDiscBoost;
    u['uMieStrength']!.value = spec.mieStrength;
    u['uMieG']!.value = spec.mieG;
    u['uStarIntensity']!.value = spec.starIntensity;
    u['uAuroraIntensity']!.value = spec.auroraIntensity;
    (u['uAuroraColorA']!.value as Color).setHex(spec.auroraColorA);
    (u['uAuroraColorB']!.value as Color).setHex(spec.auroraColorB);
    u['uCirrusVeilOpacity']!.value = spec.cirrusVeilOpacity;

    this.rainbowMat.uniforms['uOpacity']!.value = spec.rainbowOpacity;
    this.rainbowMat.uniforms['uMoonbowMix']!.value = spec.rainbowMoonbowMix;

    this.cumulusMat.color.setHex(spec.cumulusTintHex);
    this.cumulusMat.opacity = spec.cumulusOpacity;
    this.cirrusMat.color.setHex(spec.cirrusTintHex);
    this.cirrusMat.opacity = spec.cirrusOpacity;
  }

  /** Animate sky dome stars/aurora, double rainbow shimmer & drifting sunlit clouds with ZERO per-frame heap allocations. */
  update(elapsed: number): void {
    this.skyMat.uniforms['uTime']!.value = elapsed;
    this.rainbowMat.uniforms['uTime']!.value = elapsed;

    for (let i = 0; i < this.cumulusSlots.length; i++) {
      const c = this.cumulusSlots[i]!;
      const a = c.baseAngle + elapsed * c.speed;
      const cx = Math.cos(a) * c.radius;
      const cy = c.baseY + Math.sin(elapsed * 0.25 + c.bobPhase) * 1.4;
      const cz = Math.sin(a) * c.radius;
      POS_SCRATCH.set(cx, cy, cz);
      // Face cleanly inward toward world center with gentle downward horizon tilt
      EULER_SCRATCH.set(c.pitchTilt, -a - Math.PI * 0.5, 0, 'YXZ');
      QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
      SCALE_SCRATCH.set(c.scaleX, c.scaleY, c.scaleX);
      M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
      this.cumulusInst.setMatrixAt(i, M4_SCRATCH);
    }
    this.cumulusInst.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < this.cirrusSlots.length; i++) {
      const c = this.cirrusSlots[i]!;
      const a = c.baseAngle + elapsed * c.speed;
      const cx = Math.cos(a) * c.radius;
      const cy = c.baseY + Math.sin(elapsed * 0.18 + c.bobPhase) * 1.8;
      const cz = Math.sin(a) * c.radius;
      POS_SCRATCH.set(cx, cy, cz);
      EULER_SCRATCH.set(c.pitchTilt, -a - Math.PI * 0.5, 0, 'YXZ');
      QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
      SCALE_SCRATCH.set(c.scaleX, c.scaleY, 1);
      M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
      this.cirrusInst.setMatrixAt(i, M4_SCRATCH);
    }
    this.cirrusInst.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.cumulusInst.dispose();
    this.cirrusInst.dispose();
    for (let i = 0; i < this.geometries.length; i++) this.geometries[i]!.dispose();
    for (let i = 0; i < this.materials.length; i++) this.materials[i]!.dispose();
    for (let i = 0; i < this.textures.length; i++) this.textures[i]!.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.cumulusSlots.length = 0;
    this.cirrusSlots.length = 0;
  }
}

// ---------------------------------------------------------------------------
// 4. Sparkling Crystal-Diamond Liquid Sapphire & Turquoise Fresnel Water Shader
// ---------------------------------------------------------------------------

export interface RealisticWaterOptions {
  readonly isOcean?: boolean;
  readonly worldRadius?: number;
  readonly theme?: VisualTheme;
  readonly waveScale?: number;
  readonly flowSpeed?: number;
  readonly normalStrength?: number;
  readonly opacity?: number;
}

const WATER_VERTEX_SHADER = /* glsl */ `
attribute vec3 color;

varying vec3 vWorldPos;
varying float vDepthHint;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldPos = worldPos.xyz;
  // River/lake/moat meshes encode shallow(0) -> deep(1) in vertex color.r;
  // meshes without vertex color default to 0.0 -> handled cleanly via uIsOcean.
  vDepthHint = color.r;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const WATER_FRAGMENT_SHADER = /* glsl */ `
uniform float uTime;
uniform float uIsOcean;
uniform float uWorldRadius;
uniform float uWaveScale;
uniform float uFlowSpeed;
uniform float uNormalStrength;
uniform float uOpacity;
uniform float uSpecularIntensity;
uniform vec3 uShallowColor;
uniform vec3 uDeepColor;
uniform vec3 uSkyHorizonColor;
uniform vec3 uSkyZenithColor;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform vec3 uFoamColor;
uniform vec3 uFogColor;
uniform float uFogStart;
uniform float uFogEnd;

varying vec3 vWorldPos;
varying float vDepthHint;

float wHash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7));
  p += dot(p, p + 34.12);
  return fract(p.x * p.y);
}

float wNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
    mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// Dual-scrolling procedural FBM wave heightfield for shimmering liquid crystal normals
float waterHeight(vec2 p, float t) {
  vec2 p1 = p * 1.0 + vec2(t * 0.44, t * 0.28);
  vec2 p2 = p * 1.73 + vec2(-t * 0.34, t * 0.51);
  vec2 p3 = p * 3.42 + vec2(t * 0.68, -t * 0.49);
  float h1 = wNoise(p1) * 0.52;
  float h2 = wNoise(p2) * 0.31;
  float h3 = wNoise(p3) * 0.17;
  // Add gentle directional swell ripple
  float swell = sin(p.x * 2.1 + p.y * 1.4 + t * 1.35) * 0.06 +
                cos(p.x * 1.6 - p.y * 2.3 - t * 1.05) * 0.05;
  return h1 + h2 + h3 + swell;
}

void main() {
  vec2 wp = vWorldPos.xz;
  float t = uTime * uFlowSpeed;
  vec2 sp = wp * uWaveScale;

  // Analytical finite-difference perturbed wave normal
  float eps = 0.085;
  float hC = waterHeight(sp, t);
  float hX = waterHeight(sp + vec2(eps, 0.0), t);
  float hZ = waterHeight(sp + vec2(0.0, eps), t);
  vec3 N = normalize(vec3((hC - hX) * uNormalStrength, 1.0, (hC - hZ) * uNormalStrength));

  vec3 V = normalize(cameraPosition - vWorldPos);
  float NdotV = max(dot(N, V), 0.002);

  // Depth factor: for ocean derived from shoreline distance outside worldRadius;
  // for rivers/lakes/moat derived from vertex depth hint (0 = bank, 1 = deep channel).
  float shoreDist = max(abs(wp.x), abs(wp.y)) - uWorldRadius;
  float oceanDepth = smoothstep(0.0, 62.0, shoreDist);
  float depthFactor = mix(clamp(vDepthHint, 0.0, 1.0), oceanDepth, uIsOcean);

  // Rich liquid sapphire & turquoise-emerald crystal color absorption + subsurface sunlit turquoise glow
  vec3 baseWater = mix(uShallowColor, uDeepColor, smoothstep(0.04, 0.9, depthFactor));
  float sssWave = smoothstep(0.54, 0.95, hC) * (0.45 + 0.55 * (1.0 - depthFactor * 0.7));
  vec3 emeraldCrystal = mix(uShallowColor, vec3(0.24, 1.0, 0.88), 0.45);
  baseWater += emeraldCrystal * sssWave * 0.24;

  // Dancing dual-layer sunlit crystal caustics across shallow & mid-depth waters
  float cA = sin(sp.x * 4.8 + hC * 5.2 + t * 1.85) * cos(sp.y * 4.6 - hC * 4.7 - t * 1.45);
  float cB = cos(sp.x * 7.6 - sp.y * 5.9 + hC * 4.0 - t * 2.15) * sin(sp.x * 3.9 + sp.y * 6.8 + t * 1.65);
  float causticNet = smoothstep(0.28, 0.94, cA * 0.5 + 0.5) * 0.65 +
                     smoothstep(0.45, 0.96, cB * 0.5 + 0.5) * 0.55;
  float causticFade = 1.0 - depthFactor * 0.72;
  baseWater += mix(uShallowColor, vec3(0.75, 1.0, 0.98), 0.45) * causticNet * causticFade * 0.3;

  // Schlick Fresnel sky reflection (physical F0 = 0.042 for gleaming crystal surface)
  float fresnel = 0.042 + 0.958 * pow(1.0 - NdotV, 3.8);
  vec3 R = reflect(-V, N);
  float reflElev = clamp(R.y, 0.0, 1.0);
  vec3 skyRefl = mix(uSkyHorizonColor, uSkyZenithColor, pow(reflElev, 0.52));

  // Warm sunlit golden reflection shimmer across the crystal sky mirror
  vec3 sunDir = normalize(uSunDir);
  float reflSun = max(dot(R, sunDir), 0.0);
  skyRefl += uSunColor * pow(reflSun, 8.0) * 0.36 * uSpecularIntensity;

  vec3 col = mix(baseWater, skyRefl, clamp(fresnel * 0.76 + 0.08, 0.0, 0.88));

  // Crisp solar specular glints + dancing diamond sun-sparkles on wave crests (catches dreamy bloom!)
  vec3 H1 = normalize(sunDir + V);
  float specTight = pow(max(dot(N, H1), 0.0), 220.0) * 1.95;
  float specBroad = pow(max(dot(N, H1), 0.0), 24.0) * 0.28;
  vec3 keyLightDir = normalize(vec3(-0.54, 0.71, 0.45));
  vec3 H2 = normalize(keyLightDir + V);
  float specKey = pow(max(dot(N, H2), 0.0), 120.0) * 0.68;

  // Fine high-frequency sparkling diamond glints dancing across liquid crystal wavelets
  float spk1 = wNoise(sp * 9.5 + vec2(t * 1.15, -t * 0.85));
  float spk2 = wNoise(sp * 15.0 + vec2(-t * 1.4, t * 1.1) + hC * 2.2);
  float glintMask = pow(max(dot(N, H1), 0.0), 14.0) * 0.7 + pow(max(dot(N, H2), 0.0), 10.0) * 0.55 + 0.16;
  float diamondSparkle = smoothstep(0.76, 0.96, spk1 * spk2 * 1.38) * glintMask * 1.55;
  vec3 diamondCol = mix(uSunColor, vec3(0.88, 1.0, 1.0), 0.38);
  col += uSunColor * (specTight + specBroad + specKey) * uSpecularIntensity;
  col += diamondCol * diamondSparkle * uSpecularIntensity;

  // Soft luminous sea-foam (lapping coastline lace + sparkling wave-crest froth + river/lake bank mist)
  float foamNoise = wNoise(sp * 3.1 + vec2(t * 0.6, -t * 0.45)) * 0.62 +
                    wNoise(sp * 6.8 - vec2(t * 0.55, t * 0.72)) * 0.38;
  float foamAmount = 0.0;
  if (uIsOcean > 0.5) {
    float waveLap = sin(shoreDist * 0.72 - uTime * 2.25 + foamNoise * 3.5) * 0.5 + 0.5;
    float nearShore = 1.0 - smoothstep(0.0, 13.0, max(shoreDist, 0.0));
    float surfLine = smoothstep(0.38, 0.76, waveLap * nearShore + nearShore * foamNoise * 0.68);
    float innerFoam = (1.0 - smoothstep(0.0, 3.8, max(shoreDist, 0.0))) * smoothstep(0.24, 0.62, foamNoise);
    float crestFroth = smoothstep(0.74, 0.95, hC * 0.72 + foamNoise * 0.42) * 0.24;
    foamAmount = clamp(max(max(surfLine * 0.82, innerFoam * 0.92), crestFroth), 0.0, 0.94);
  } else {
    float bankEdge = 1.0 - smoothstep(0.0, 0.36, depthFactor);
    float bankFoam = bankEdge * smoothstep(0.32, 0.7, foamNoise + 0.16 * sin(uTime * 2.5 + wp.x * 0.42)) * 0.66;
    float rippleFoam = smoothstep(0.78, 0.96, hC * 0.75 + foamNoise * 0.35) * 0.18;
    foamAmount = clamp(max(bankFoam, rippleFoam), 0.0, 0.82);
  }
  col = mix(col, uFoamColor * 1.08, foamAmount);

  // Smooth atmospheric distance fog so distant ocean melts into luminous fairytale horizon sky seamlessly
  float camDist = length(cameraPosition - vWorldPos);
  float fogT = smoothstep(uFogStart, uFogEnd, camDist);
  col = mix(col, uFogColor, fogT);

  gl_FragColor = vec4(col, uOpacity);
}
`;

/**
 * Create a photorealistic animated Fresnel reflective water `ShaderMaterial`
 * suitable for the Outer Ocean, 4 Rivers, Central Moat, and Crystal Lakes.
 */
export function createRealisticWaterMaterial(options: RealisticWaterOptions = {}): ShaderMaterial {
  const isOcean = options.isOcean ?? false;
  const theme = options.theme ?? 'honeycomb_arena';
  const spec = ATMOSPHERE_THEMES[theme];
  const worldRadius = options.worldRadius ?? 280;

  const mat = new ShaderMaterial({
    vertexShader: WATER_VERTEX_SHADER,
    fragmentShader: WATER_FRAGMENT_SHADER,
    transparent: (options.opacity ?? 1.0) < 0.999,
    depthWrite: true,
    fog: false,
    uniforms: {
      uTime: { value: 0 },
      uIsOcean: { value: isOcean ? 1.0 : 0.0 },
      uWorldRadius: { value: worldRadius },
      uWaveScale: { value: options.waveScale ?? (isOcean ? 0.075 : 0.24) },
      uFlowSpeed: { value: options.flowSpeed ?? (isOcean ? 0.85 : 1.15) },
      uNormalStrength: { value: options.normalStrength ?? (isOcean ? 1.65 : 1.35) },
      uOpacity: { value: options.opacity ?? 1.0 },
      uSpecularIntensity: { value: spec.specularIntensity },
      uShallowColor: { value: new Color(isOcean ? spec.oceanShallowHex : spec.waterShallowHex) },
      uDeepColor: { value: new Color(isOcean ? spec.oceanDeepHex : spec.waterDeepHex) },
      uSkyHorizonColor: { value: new Color(spec.horizonHex) },
      uSkyZenithColor: { value: new Color(spec.zenithHex) },
      uSunColor: { value: new Color(spec.sunHex) },
      uSunDir: { value: new Vector3(...spec.sunDir).normalize() },
      uFoamColor: { value: new Color(spec.foamHex) },
      uFogColor: { value: new Color(spec.fogHex) },
      uFogStart: { value: isOcean ? 190.0 : 160.0 },
      uFogEnd: { value: isOcean ? 920.0 : 880.0 },
    },
  });

  return mat;
}

/** Update a realistic water material's palette & sky reflection colors for the active theme (zero allocations). */
export function setRealisticWaterTheme(mat: ShaderMaterial, theme: VisualTheme): void {
  const spec = ATMOSPHERE_THEMES[theme];
  const u = mat.uniforms;
  const isOcean = (u['uIsOcean']?.value as number) > 0.5;
  (u['uShallowColor']!.value as Color).setHex(
    isOcean ? spec.oceanShallowHex : spec.waterShallowHex,
  );
  (u['uDeepColor']!.value as Color).setHex(isOcean ? spec.oceanDeepHex : spec.waterDeepHex);
  (u['uSkyHorizonColor']!.value as Color).setHex(spec.horizonHex);
  (u['uSkyZenithColor']!.value as Color).setHex(spec.zenithHex);
  (u['uSunColor']!.value as Color).setHex(spec.sunHex);
  (u['uSunDir']!.value as Vector3).set(spec.sunDir[0], spec.sunDir[1], spec.sunDir[2]).normalize();
  (u['uFoamColor']!.value as Color).setHex(spec.foamHex);
  (u['uFogColor']!.value as Color).setHex(spec.fogHex);
  u['uSpecularIntensity']!.value = spec.specularIntensity;
}

/** Advance a realistic water material's animation clock with zero allocations. */
export function updateRealisticWaterTime(mat: ShaderMaterial, elapsed: number): void {
  mat.uniforms['uTime']!.value = elapsed;
}

/** Ensure any mesh using `createRealisticWaterMaterial` has a valid `color` attribute (for ocean rings without vertex colors). */
export function ensureWaterColorAttribute(geo: BufferGeometry, defaultDepth = 1.0): BufferGeometry {
  if (!geo.attributes['color']) {
    const count = geo.attributes['position']?.count ?? 0;
    const cols = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      cols[i * 3] = defaultDepth;
      cols[i * 3 + 1] = defaultDepth;
      cols[i * 3 + 2] = defaultDepth;
    }
    geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
  }
  return geo;
}
