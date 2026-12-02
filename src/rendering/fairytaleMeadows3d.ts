/**
 * Living Fairytale World Layer (`FairytaleMeadows3DView`).
 *
 * GPU-instanced storybook meadows and ambient fairytale life for the 560x560 kingdom:
 * 1. ~3,600 clustered wildflower & bioluminescent fairy-bloom patches across all 7 climates
 *    with procedural 512x512 alpha-tested botanical Canvas2D textures & GPU wind-sway shader
 * 2. 160 iridescent stained-glass flapping butterflies in 1 `InstancedMesh` with GPU wing-flap shader
 * 3. 108 Tangled-style floating golden HDR sky lanterns in 1 `InstancedMesh` (y = 4..48, smooth wrap)
 * 4. 32 enchanted rose & wisteria fairy-light pergola arches + 28 glowing wishing-crystal shrines
 *    framing Royal Avenue approaches (r = 28..210) while preserving every shelter & wonder +Z sightline
 * 5. 200 swirling golden & aqua fairy pixie-dust ribbons + 16 sculpted white swans gliding on the
 *    Royal Castle reflecting moat (r ≈ 13.3) and Blossom / Mermaid pools
 *
 * 100% deterministic (seeded Mulberry32 + SimplexNoise, ZERO `Math.random()`), zero external assets,
 * Node/Vitest-safe when `document` is absent, zero per-frame heap allocations in `draw()`,
 * and 100% GPU resource disposal in `dispose()`.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  MeshBasicMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
  type Texture,
} from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createInitialLandmarks, getRegionAt } from '../core/adventure';
import { createInitialShelters } from '../core/shelter';
import type {
  AdventureRegionId,
  GameState,
  ShelterHouse,
  VisualTheme,
  WorldLandmark,
} from '../core/types';
import { LagoonWildlife3D } from './lagoonWildlife3d';
import { applyPbrSurface, generateBoxUVs } from './pbrMaterials';

// ---------------------------------------------------------------------------
// Constants & Shared Zero-Allocation Scratch Objects
// ---------------------------------------------------------------------------

const GROUND_Y = -0.5;
const MOAT_WATER_Y = -0.456;
const LAKE_WATER_Y = -0.472;

const TARGET_MEADOW_FLOWERS = 2650;
const TARGET_GLOW_FLOWERS = 950;
const BUTTERFLY_COUNT = 160;
const LANTERN_COUNT = 108;
const TARGET_PERGOLA_ARCHES = 32;
const TARGET_WISHING_SHRINES = 28;
const PIXIE_ORB_COUNT = 200;
const SWAN_COUNT = 16;

const M4_SCRATCH = new Matrix4();
const POS_SCRATCH = new Vector3();
const SCALE_SCRATCH = new Vector3();
const EULER_SCRATCH = new Euler();
const QUAT_SCRATCH = new Quaternion();
const COL_A = new Color();
const COL_B = new Color();
const COL_TMP = new Color();

// ---------------------------------------------------------------------------
// Deterministic Seeded PRNG (Mulberry32 — ZERO Math.random())
// ---------------------------------------------------------------------------

interface SeededRng {
  next(): number;
  random(): number;
}

function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next, random: next };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(1e-6, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// 2D Geometry Helpers for Roads, Rivers, Lagoons & Sightlines
// ---------------------------------------------------------------------------

interface Segment2D {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

interface AvenueSample {
  readonly x: number;
  readonly z: number;
  readonly tx: number;
  readonly tz: number;
  readonly nx: number;
  readonly nz: number;
  readonly tFrac: number;
  readonly hasMidArch: boolean;
}

interface LakeCircle2D {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

interface BasinPatch {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly rot: number;
}

const ICE_POND_PATCHES: readonly BasinPatch[] = [
  { x: 122, z: -16, rx: 24, rz: 16, rot: 0.32 },
  { x: 198, z: 12, rx: 28, rz: 19, rot: -0.24 },
  { x: -126, z: -12, rx: 20, rz: 14, rot: -0.35 },
  { x: -194, z: 8, rx: 22, rz: 15, rot: 0.28 },
  { x: 24, z: 158, rx: 22, rz: 16, rot: 0.18 },
];

const RIVER_CONTROL_PATHS: readonly (readonly [number, number][])[] = [
  // SW Mermaid Lagoon River
  [
    [-13, 14],
    [-38, 34],
    [-72, 42],
    [-112, 74],
    [-134, 96],
    [-195, 146],
    [-280, 178],
  ],
  // NW Blossom Valley River
  [
    [-13, -14],
    [-40, -34],
    [-64, -74],
    [-106, -104],
    [-152, -130],
    [-210, -195],
    [-265, -280],
  ],
  // NE Candy Highlands River
  [
    [13, -14],
    [42, -32],
    [68, -76],
    [114, -92],
    [152, -138],
    [218, -162],
    [280, -190],
  ],
  // SE Starlight Peaks River
  [
    [13, 14],
    [40, 36],
    [66, 78],
    [110, 102],
    [156, 128],
    [208, 196],
    [258, 280],
  ],
];

function distSqPointToSeg2D(px: number, pz: number, seg: Segment2D): number {
  const vx = seg.bx - seg.ax;
  const vz = seg.bz - seg.az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) {
    const dx = px - seg.ax;
    const dz = pz - seg.az;
    return dx * dx + dz * dz;
  }
  const t = clamp01(((px - seg.ax) * vx + (pz - seg.az) * vz) / lenSq);
  const projX = seg.ax + vx * t;
  const projZ = seg.az + vz * t;
  const dx = px - projX;
  const dz = pz - projZ;
  return dx * dx + dz * dz;
}

function buildRiverSegmentsAndLakes(worldRadius: number): {
  readonly riverSegments: Segment2D[];
  readonly riverPoints: { x: number; z: number }[];
  readonly lakes: readonly LakeCircle2D[];
} {
  const scale = worldRadius / 280;
  const riverSegments: Segment2D[] = [];
  const riverPoints: { x: number; z: number }[] = [];

  for (let pIdx = 0; pIdx < RIVER_CONTROL_PATHS.length; pIdx++) {
    const pts = RIVER_CONTROL_PATHS[pIdx]!;
    const sampled: { x: number; z: number }[] = [];
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)]!;
      const p1 = pts[i]!;
      const p2 = pts[i + 1]!;
      const p3 = pts[Math.min(pts.length - 1, i + 2)]!;
      const sub = 6;
      for (let s = 0; s < sub; s++) {
        const t = s / sub;
        const t2 = t * t;
        const t3 = t2 * t;
        const x =
          0.5 *
          (2 * p1[0] +
            (-p0[0] + p2[0]) * t +
            (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
            (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3) *
          scale;
        const z =
          0.5 *
          (2 * p1[1] +
            (-p0[1] + p2[1]) * t +
            (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
            (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3) *
          scale;
        sampled.push({ x, z });
      }
    }
    const last = pts[pts.length - 1]!;
    sampled.push({ x: last[0] * scale, z: last[1] * scale });

    for (let i = 0; i < sampled.length; i++) {
      const curr = sampled[i]!;
      riverPoints.push(curr);
      if (i > 0) {
        const prev = sampled[i - 1]!;
        riverSegments.push({ ax: prev.x, az: prev.z, bx: curr.x, bz: curr.z });
      }
    }
  }

  const lakes: readonly LakeCircle2D[] = [
    { x: -134 * scale, z: 96 * scale, r: 10.5 },
    { x: -106 * scale, z: -104 * scale, r: 9.2 },
  ];

  return { riverSegments, riverPoints, lakes };
}

/** Replicate the exact Royal Avenue spine network from `worldScenery3d.ts`. */
function buildRoyalAvenueNetwork(
  worldRadius: number,
  shelters: readonly ShelterHouse[],
  landmarks: readonly WorldLandmark[],
): {
  readonly roadSegments: Segment2D[];
  readonly avenueSamples: AvenueSample[];
} {
  const scale = worldRadius / 280;
  const plazaOuter = 24.5;
  const roadSegments: Segment2D[] = [];
  const avenueSamples: AvenueSample[] = [];

  const sampleAvenue = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    startTrim: number,
    endTrim: number,
    curveBow: number,
    hasMidArch: boolean,
  ): void => {
    const dx = bx - ax;
    const dz = bz - az;
    const fullLen = Math.hypot(dx, dz);
    if (fullLen <= startTrim + endTrim + 4) return;
    const ux = dx / fullLen;
    const uz = dz / fullLen;
    const px = -uz;
    const pz = ux;

    const sx = ax + ux * startTrim;
    const sz = az + uz * startTrim;
    const ex = bx - ux * endTrim;
    const ez = bz - uz * endTrim;
    const mx = (sx + ex) * 0.5 + px * curveBow;
    const mz = (sz + ez) * 0.5 + pz * curveBow;

    const steps = Math.max(10, Math.round(Math.hypot(ex - sx, ez - sz) / 4.0));
    let prevX = sx;
    let prevZ = sz;

    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const omt = 1 - t;
      const cx = omt * omt * sx + 2 * omt * t * mx + t * t * ex;
      const cz = omt * omt * sz + 2 * omt * t * mz + t * t * ez;

      const tx = 2 * omt * (mx - sx) + 2 * t * (ex - mx);
      const tz = 2 * omt * (mz - sz) + 2 * t * (ez - mz);
      const tLen = Math.hypot(tx, tz) || 1;
      const utx = tx / tLen;
      const utz = tz / tLen;

      if (i > 0 && Math.hypot(cx - prevX, cz - prevZ) > 0.05) {
        roadSegments.push({ ax: prevX, az: prevZ, bx: cx, bz: cz });
      }
      if (i >= 2 && i <= steps - 2) {
        avenueSamples.push({
          x: cx,
          z: cz,
          tx: utx,
          tz: utz,
          nx: -utz,
          nz: utx,
          tFrac: t,
          hasMidArch,
        });
      }
      prevX = cx;
      prevZ = cz;
    }
  };

  const innerLimit = 140 * scale;
  const innerLandmarks: WorldLandmark[] = [];
  const outerLandmarks: WorldLandmark[] = [];
  for (let i = 0; i < landmarks.length; i++) {
    const lm = landmarks[i]!;
    if (Math.hypot(lm.x, lm.z) <= innerLimit) {
      innerLandmarks.push(lm);
      const bow = (i % 2 === 0 ? 1 : -1) * 6.0;
      sampleAvenue(0, 0, lm.x, lm.z, plazaOuter - 0.5, lm.radius + 1.2, bow, true);
    } else {
      outerLandmarks.push(lm);
    }
  }

  for (let i = 0; i < shelters.length; i++) {
    const sh = shelters[i]!;
    if (Math.hypot(sh.x, sh.z) < 5) continue;
    let hubX = 0;
    let hubZ = 0;
    let hubR = plazaOuter - 0.5;
    let bestDist = Math.hypot(sh.x, sh.z) * 0.78;
    for (let j = 0; j < innerLandmarks.length; j++) {
      const lm = innerLandmarks[j]!;
      const d = Math.hypot(sh.x - lm.x, sh.z - lm.z);
      if (d < bestDist && Math.hypot(lm.x, lm.z) < Math.hypot(sh.x, sh.z)) {
        bestDist = d;
        hubX = lm.x;
        hubZ = lm.z;
        hubR = lm.radius + 1.2;
      }
    }
    if (Math.hypot(sh.x, sh.z) <= worldRadius + 2) {
      sampleAvenue(
        hubX,
        hubZ,
        sh.x,
        sh.z,
        hubR,
        sh.radius + 1.2,
        (i % 2 === 0 ? -1 : 1) * 5.0,
        false,
      );
    }
  }

  for (let i = 0; i < outerLandmarks.length; i++) {
    const lm = outerLandmarks[i]!;
    const lmDist = Math.hypot(lm.x, lm.z);
    if (lmDist > worldRadius + 2) continue;
    let hubX = 0;
    let hubZ = 0;
    let hubR = plazaOuter - 0.5;
    let bestDist = lmDist;
    for (let j = 0; j < shelters.length; j++) {
      const sh = shelters[j]!;
      if (Math.hypot(sh.x, sh.z) < 5 || Math.hypot(sh.x, sh.z) >= lmDist) continue;
      const d = Math.hypot(lm.x - sh.x, lm.z - sh.z);
      if (d < bestDist) {
        bestDist = d;
        hubX = sh.x;
        hubZ = sh.z;
        hubR = sh.radius + 1.2;
      }
    }
    for (let j = 0; j < innerLandmarks.length; j++) {
      const inner = innerLandmarks[j]!;
      const d = Math.hypot(lm.x - inner.x, lm.z - inner.z);
      if (d < bestDist) {
        bestDist = d;
        hubX = inner.x;
        hubZ = inner.z;
        hubR = inner.radius + 1.2;
      }
    }
    sampleAvenue(hubX, hubZ, lm.x, lm.z, hubR, lm.radius + 1.2, (i % 2 === 0 ? 1 : -1) * 4.5, true);
  }

  return { roadSegments, avenueSamples };
}

function evaluateLagoonWaterMask(wx: number, wz: number, scale: number): number {
  const sx = wx / Math.max(0.25, scale);
  const sz = wz / Math.max(0.25, scale);
  if (sx > -58 || sz < 8) return 0;
  const dx = (sx + 162) / 86;
  const dz = (sz - 128) / 84;
  const dist = Math.hypot(dx, dz);
  let mask = 1 - smoothstep(0.62, 1.0, dist);
  if (mask <= 0.001) return 0;
  mask *= (1 - smoothstep(-76, -60, sx)) * smoothstep(10, 26, sz);
  const dShelter = Math.hypot(sx + 180, sz - 120);
  const dFalls = Math.hypot(sx + 88, sz - 68);
  mask *= smoothstep(14.5, 21.0, dShelter);
  mask *= smoothstep(13.5, 19.0, dFalls);
  return clamp01(mask);
}

function evaluateIcePondMask(wx: number, wz: number, scale: number): number {
  const sx = wx / Math.max(0.25, scale);
  const sz = wz / Math.max(0.25, scale);
  let best = 0;
  for (let i = 0; i < ICE_POND_PATCHES.length; i++) {
    const p = ICE_POND_PATCHES[i]!;
    const dx = sx - p.x;
    const dz = sz - p.z;
    const c = Math.cos(p.rot);
    const s = Math.sin(p.rot);
    const lx = (dx * c - dz * s) / p.rx;
    const lz = (dx * s + dz * c) / p.rz;
    const m = clamp01(1 - smoothstep(0.62, 1.0, Math.hypot(lx, lz)));
    if (m > best) best = m;
  }
  return best;
}

// ---------------------------------------------------------------------------
// Procedural 512x512 Canvas2D Botanical & Butterfly Textures (Node-safe!)
// ---------------------------------------------------------------------------

function createCanvas2D(
  size: number,
): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function makeSpriteTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.wrapS = ClampToEdgeWrapping;
  tex.wrapT = ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function drawCurvedLeaf(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  width: number,
  bend: number,
  colDark: string,
  colLight: string,
): void {
  const mx = (x0 + x1) * 0.5 + bend;
  const my = (y0 + y1) * 0.5;
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;

  const grad = ctx.createLinearGradient(x0, y0, x1, y1);
  grad.addColorStop(0, colDark);
  grad.addColorStop(1, colLight);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx + nx * width, my + ny * width, x1, y1);
  ctx.quadraticCurveTo(mx - nx * width, my - ny * width, x0, y0);
  ctx.closePath();
  ctx.fill();

  // Subtle sunlit central midrib
  ctx.strokeStyle = 'rgba(182, 248, 128, 0.55)';
  ctx.lineWidth = Math.max(1.2, width * 0.14);
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.quadraticCurveTo(mx, my, x1, y1);
  ctx.stroke();
}

function drawLayeredRose(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
): void {
  // Outer ring of 7 lush scalloped petals (high-luminance ivory so instanceColor tints cleanly!)
  for (let ring = 0; ring < 3; ring++) {
    const petals = ring === 0 ? 7 : ring === 1 ? 6 : 5;
    const r = radius * (ring === 0 ? 1.0 : ring === 1 ? 0.72 : 0.44);
    const petalR = r * 0.54;
    for (let i = 0; i < petals; i++) {
      const a = rot + ring * 0.55 + (i / petals) * Math.PI * 2;
      const px = cx + Math.cos(a) * r * 0.56;
      const py = cy + Math.sin(a) * r * 0.56;
      const grad = ctx.createRadialGradient(
        cx + Math.cos(a) * r * 0.2,
        cy + Math.sin(a) * r * 0.2,
        petalR * 0.12,
        px,
        py,
        petalR * 1.15,
      );
      if (ring === 0) {
        grad.addColorStop(0, '#dcd8e6');
        grad.addColorStop(0.55, '#f8f6fc');
        grad.addColorStop(1, '#ffffff');
      } else if (ring === 1) {
        grad.addColorStop(0, '#d0cade');
        grad.addColorStop(0.6, '#f4f2fa');
        grad.addColorStop(1, '#ffffff');
      } else {
        grad.addColorStop(0, '#ffe89c');
        grad.addColorStop(0.55, '#fff8e8');
        grad.addColorStop(1, '#ffffff');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, petalR, petalR * 0.82, a, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Golden pollen heart
  const coreGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, radius * 0.24);
  coreGrad.addColorStop(0, '#fff7be');
  coreGrad.addColorStop(0.65, '#ffcf54');
  coreGrad.addColorStop(1, '#f0a630');
  ctx.fillStyle = coreGrad;
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.22, 0, Math.PI * 2);
  ctx.fill();
}

function drawCuppedTulip(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  w: number,
  h: number,
  tilt: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);

  // Back center petal
  const gradBack = ctx.createLinearGradient(0, h * 0.5, 0, -h * 0.65);
  gradBack.addColorStop(0, '#d8d2e2');
  gradBack.addColorStop(0.65, '#f5f3fa');
  gradBack.addColorStop(1, '#ffffff');
  ctx.fillStyle = gradBack;
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.08, w * 0.42, h * 0.58, 0, 0, Math.PI * 2);
  ctx.fill();

  // Left & right cupped petals
  for (const side of [-1, 1]) {
    const gradSide = ctx.createLinearGradient(side * w * 0.2, h * 0.4, side * w * 0.3, -h * 0.55);
    gradSide.addColorStop(0, '#cbc4d8');
    gradSide.addColorStop(0.5, '#f2f0fa');
    gradSide.addColorStop(1, '#ffffff');
    ctx.fillStyle = gradSide;
    ctx.beginPath();
    ctx.ellipse(side * w * 0.28, 0, w * 0.34, h * 0.52, side * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  // Sunlit bright golden rim glint
  ctx.fillStyle = 'rgba(255, 248, 212, 0.72)';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.32, w * 0.24, h * 0.14, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawFairyBell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  tilt: number,
  isGlowing: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(tilt);

  const grad = ctx.createRadialGradient(
    0,
    -radius * 0.25,
    radius * 0.1,
    0,
    radius * 0.1,
    radius * 1.1,
  );
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(0.55, isGlowing ? '#f8f8ff' : '#eeecf8');
  grad.addColorStop(1, isGlowing ? '#dfe8ff' : '#d2cee4');
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(0, -radius * 0.85);
  ctx.bezierCurveTo(
    radius * 0.82,
    -radius * 0.55,
    radius * 0.92,
    radius * 0.42,
    radius * 0.95,
    radius * 0.78,
  );
  ctx.quadraticCurveTo(radius * 0.38, radius * 0.52, 0, radius * 0.92);
  ctx.quadraticCurveTo(-radius * 0.38, radius * 0.52, -radius * 0.95, radius * 0.78);
  ctx.bezierCurveTo(
    -radius * 0.92,
    radius * 0.42,
    -radius * 0.82,
    -radius * 0.55,
    0,
    -radius * 0.85,
  );
  ctx.closePath();
  ctx.fill();

  // Luminous stamen pearl
  ctx.fillStyle = isGlowing ? '#fffde0' : '#ffe26a';
  ctx.beginPath();
  ctx.arc(0, radius * 0.58, radius * 0.2, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawStarLotus(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  // Outer 6 pointed glowing crystal-lily petals
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    const grad = ctx.createLinearGradient(0, 0, 0, -radius);
    grad.addColorStop(0, '#fffce8');
    grad.addColorStop(0.45, '#f2f6ff');
    grad.addColorStop(1, '#ffffff');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(radius * 0.32, -radius * 0.46, 0, -radius);
    ctx.quadraticCurveTo(-radius * 0.32, -radius * 0.46, 0, 0);
    ctx.closePath();
    ctx.fill();

    // Bright center crystal vein
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, -radius * 0.1);
    ctx.lineTo(0, -radius * 0.86);
    ctx.stroke();
    ctx.restore();
  }

  // Inner radiant lotus crown
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) / 6) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(radius * 0.2, -radius * 0.3, 0, -radius * 0.62);
    ctx.quadraticCurveTo(-radius * 0.2, -radius * 0.3, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  const core = ctx.createRadialGradient(0, 0, 1, 0, 0, radius * 0.26);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.5, '#fff5a8');
  core.addColorStop(1, '#ffd052');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.24, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

/** 512x512 alpha-tested botanical meadow bouquet: roses, buttercups, tulips, bluebells, lavender & sunlit leaves. */
function paintMeadowBloomTexture(): CanvasTexture | null {
  const target = createCanvas2D(512);
  if (!target) return null;
  const { canvas, ctx } = target;
  ctx.clearRect(0, 0, 512, 512);

  // 1. Lush emerald-lime meadow foliage & arched grass blades (strong green dominance preserved by shader!)
  const rng = createSeededRng(0x517cc1b7);
  for (let i = 0; i < 24; i++) {
    const bx = 92 + (i / 23) * 328 + (rng.next() - 0.5) * 18;
    const tx = bx + (bx - 256) * 0.52 + (rng.next() - 0.5) * 58;
    const ty = 210 + rng.next() * 145;
    const w = 12 + rng.next() * 13;
    const bend = (tx - bx) * 0.22;
    drawCurvedLeaf(ctx, bx, 510, tx, ty, w, bend, '#1c7c2c', '#5ed648');
  }

  // Graceful green flower stems fanning up into the blossom canopy
  const stemSpecs: readonly { bx: number; tx: number; ty: number; bend: number }[] = [
    { bx: 245, tx: 145, ty: 155, bend: -32 },
    { bx: 256, tx: 258, ty: 108, bend: 12 },
    { bx: 268, tx: 374, ty: 162, bend: 34 },
    { bx: 215, tx: 96, ty: 242, bend: -24 },
    { bx: 298, tx: 422, ty: 235, bend: 28 },
    { bx: 235, tx: 196, ty: 196, bend: -16 },
    { bx: 278, tx: 320, ty: 192, bend: 18 },
    { bx: 192, tx: 132, ty: 298, bend: -14 },
    { bx: 322, tx: 382, ty: 292, bend: 14 },
  ];
  for (const s of stemSpecs) {
    ctx.strokeStyle = '#2da63a';
    ctx.lineWidth = 7.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.bx, 508);
    ctx.quadraticCurveTo((s.bx + s.tx) * 0.5 + s.bend, (508 + s.ty) * 0.5, s.tx, s.ty);
    ctx.stroke();

    // Small paired sunlit leaves along mid-stem
    const mx = (s.bx + s.tx) * 0.5 + s.bend * 0.45;
    const my = (508 + s.ty) * 0.5 + 32;
    drawCurvedLeaf(ctx, mx, my, mx - 34, my - 26, 13, -6, '#238c33', '#66db50');
    drawCurvedLeaf(ctx, mx, my + 8, mx + 34, my - 22, 13, 6, '#238c33', '#66db50');
  }

  // 2. Lavender / Delphinium flower spikes in upper background
  for (const [sx, topY, tilt] of [
    [194, 72, -0.14],
    [322, 78, 0.15],
  ] as const) {
    ctx.save();
    ctx.translate(sx, topY + 120);
    ctx.rotate(tilt);
    for (let f = 0; f < 9; f++) {
      const fy = -f * 13;
      const spread = (1 - f / 10) * 18 + 6;
      const r = (1 - f / 12) * 13 + 7;
      for (const side of [-1, 0, 1]) {
        ctx.fillStyle = side === 0 ? '#ffffff' : '#eceaf8';
        ctx.beginPath();
        ctx.arc(side * spread * 0.55, fy + Math.abs(side) * 4, r * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // 3. Nodding Fairy Bluebells framing left & right
  drawFairyBell(ctx, 88, 224, 29, 0.46, false);
  drawFairyBell(ctx, 118, 268, 24, 0.34, false);
  drawFairyBell(ctx, 426, 218, 29, -0.45, false);
  drawFairyBell(ctx, 396, 264, 24, -0.32, false);

  // 4. Cupped Tulips
  drawCuppedTulip(ctx, 152, 148, 66, 78, -0.22);
  drawCuppedTulip(ctx, 366, 154, 66, 76, 0.24);
  drawCuppedTulip(ctx, 210, 222, 54, 64, -0.1);
  drawCuppedTulip(ctx, 314, 218, 54, 64, 0.12);

  // 5. Lush Storybook Layered Roses & Golden-Heart Buttercups
  drawLayeredRose(ctx, 258, 128, 62, 0.2);
  drawLayeredRose(ctx, 158, 286, 52, 1.1);
  drawLayeredRose(ctx, 356, 284, 52, 2.2);
  drawLayeredRose(ctx, 262, 256, 56, 0.7);
  drawLayeredRose(ctx, 108, 336, 38, 0.4);
  drawLayeredRose(ctx, 408, 332, 38, 1.8);
  drawLayeredRose(ctx, 212, 344, 40, 2.5);
  drawLayeredRose(ctx, 308, 342, 40, 0.9);

  return makeSpriteTexture(canvas);
}

/** 512x512 alpha-tested bioluminescent fairy blooms, glowing crystal lilies & starlight lotuses. */
function paintGlowFlowerTexture(): CanvasTexture | null {
  const target = createCanvas2D(512);
  if (!target) return null;
  const { canvas, ctx } = target;
  ctx.clearRect(0, 0, 512, 512);

  const rng = createSeededRng(0xa2c67f31);
  // 1. Enchanted deep-emerald fern fronds & slender curved stems
  for (let i = 0; i < 18; i++) {
    const bx = 110 + (i / 17) * 292 + (rng.next() - 0.5) * 16;
    const tx = bx + (bx - 256) * 0.56 + (rng.next() - 0.5) * 44;
    const ty = 225 + rng.next() * 145;
    drawCurvedLeaf(
      ctx,
      bx,
      510,
      tx,
      ty,
      11 + rng.next() * 10,
      (tx - bx) * 0.2,
      '#147238',
      '#42c462',
    );
  }

  const stems: readonly { bx: number; tx: number; ty: number; bend: number }[] = [
    { bx: 252, tx: 256, ty: 126, bend: -10 },
    { bx: 232, tx: 140, ty: 184, bend: -34 },
    { bx: 278, tx: 374, ty: 182, bend: 34 },
    { bx: 214, tx: 102, ty: 268, bend: -26 },
    { bx: 298, tx: 410, ty: 264, bend: 26 },
    { bx: 244, tx: 196, ty: 272, bend: -14 },
    { bx: 268, tx: 318, ty: 274, bend: 14 },
  ];
  for (const s of stems) {
    ctx.strokeStyle = '#1e9444';
    ctx.lineWidth = 6.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(s.bx, 508);
    ctx.quadraticCurveTo((s.bx + s.tx) * 0.5 + s.bend, (508 + s.ty) * 0.5, s.tx, s.ty);
    ctx.stroke();
  }

  // 2. Hanging Bioluminescent Fairy-Bells
  drawFairyBell(ctx, 102, 246, 36, 0.36, true);
  drawFairyBell(ctx, 410, 244, 36, -0.36, true);
  drawFairyBell(ctx, 184, 326, 28, 0.24, true);
  drawFairyBell(ctx, 328, 328, 28, -0.24, true);

  // 3. Radiant Starlight Lotuses & Glowing Crystal Lilies
  drawStarLotus(ctx, 256, 134, 86, 0.16);
  drawStarLotus(ctx, 144, 198, 66, 0.62);
  drawStarLotus(ctx, 370, 196, 66, -0.52);
  drawStarLotus(ctx, 256, 272, 62, 0.45);
  drawStarLotus(ctx, 142, 344, 44, 0.2);
  drawStarLotus(ctx, 370, 342, 44, 0.8);

  // 4. Tiny glowing stardust buds
  const buds: readonly [number, number, number][] = [
    [192, 114, 12],
    [322, 112, 12],
    [82, 186, 11],
    [432, 184, 11],
    [256, 54, 14],
    [206, 232, 11],
    [306, 230, 11],
  ];
  for (const [bx, by, br] of buds) {
    const g = ctx.createRadialGradient(bx, by, 1, bx, by, br);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.55, '#f6f8ff');
    g.addColorStop(1, '#dce6ff');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  return makeSpriteTexture(canvas);
}

/** 512x512 stained-glass iridescent fairytale butterfly wing texture (`alphaTest: 0.35`). */
function paintButterflyWingTexture(): CanvasTexture | null {
  const target = createCanvas2D(512);
  if (!target) return null;
  const { canvas, ctx } = target;
  ctx.clearRect(0, 0, 512, 512);

  const drawHalfWing = (mirror: number): void => {
    ctx.save();
    ctx.translate(256, 256);
    ctx.scale(mirror, 1);

    // Upper Forewing silhouette
    const foreGrad = ctx.createRadialGradient(52, -48, 12, 118, -74, 185);
    foreGrad.addColorStop(0, '#ffffff');
    foreGrad.addColorStop(0.55, '#f6f2ff');
    foreGrad.addColorStop(0.84, '#e4e8ff');
    foreGrad.addColorStop(1, '#3a224a');
    ctx.fillStyle = foreGrad;
    ctx.beginPath();
    ctx.moveTo(8, -24);
    ctx.bezierCurveTo(68, -178, 198, -228, 234, -148);
    ctx.bezierCurveTo(250, -96, 224, -18, 174, 14);
    ctx.bezierCurveTo(118, 36, 48, 22, 8, 8);
    ctx.closePath();
    ctx.fill();

    // Lower Swallowtail Hindwing silhouette
    const hindGrad = ctx.createRadialGradient(44, 56, 10, 96, 98, 165);
    hindGrad.addColorStop(0, '#fffdf4');
    hindGrad.addColorStop(0.58, '#f0f4ff');
    hindGrad.addColorStop(0.84, '#d8e4ff');
    hindGrad.addColorStop(1, '#361e46');
    ctx.fillStyle = hindGrad;
    ctx.beginPath();
    ctx.moveTo(8, 10);
    ctx.bezierCurveTo(96, 14, 178, 52, 162, 122);
    ctx.bezierCurveTo(150, 162, 118, 178, 114, 224);
    ctx.bezierCurveTo(106, 238, 92, 234, 88, 194);
    ctx.bezierCurveTo(72, 176, 36, 152, 14, 104);
    ctx.bezierCurveTo(4, 66, 6, 34, 8, 10);
    ctx.closePath();
    ctx.fill();

    // Dark stained-glass border & radiating wing veins
    ctx.strokeStyle = '#2c173d';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(8, -24);
    ctx.bezierCurveTo(68, -178, 198, -228, 234, -148);
    ctx.bezierCurveTo(250, -96, 224, -18, 174, 14);
    ctx.stroke();

    ctx.lineWidth = 4.2;
    const foreVeins: readonly [number, number, number, number][] = [
      [14, -14, 128, -144],
      [14, -10, 196, -124],
      [14, -4, 212, -62],
      [14, 2, 174, -4],
      [14, 18, 142, 86],
      [14, 26, 118, 150],
      [14, 34, 62, 142],
    ];
    for (const [x0, y0, x1, y1] of foreVeins) {
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.quadraticCurveTo((x0 + x1) * 0.5, (y0 + y1) * 0.5 - 12, x1, y1);
      ctx.stroke();
    }

    // Iridescent golden-white stained-glass shimmer pearls & eyespots
    ctx.fillStyle = '#fff9d6';
    const spots: readonly [number, number, number][] = [
      [198, -140, 15],
      [212, -96, 12],
      [194, -46, 11],
      [164, -8, 10],
      [126, 98, 16],
      [96, 136, 12],
      [124, -84, 19],
    ];
    for (const [sx, sy, sr] of spots) {
      ctx.beginPath();
      ctx.arc(sx, sy, sr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Subtle warm gold filigree rim accent
    ctx.strokeStyle = '#ffdf78';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(124, -84, 22, 0, Math.PI * 2);
    ctx.stroke();

    ctx.restore();
  };

  drawHalfWing(1);
  drawHalfWing(-1);

  // Velvety gold-dusted butterfly body & curled antennae
  const bodyGrad = ctx.createLinearGradient(256, 168, 256, 356);
  bodyGrad.addColorStop(0, '#4a2b5e');
  bodyGrad.addColorStop(0.45, '#2b1638');
  bodyGrad.addColorStop(1, '#5c3c6e');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(256, 240, 12, 34, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(256, 308, 9, 48, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(256, 196, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3a224a';
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(256 + s * 4, 186);
    ctx.quadraticCurveTo(256 + s * 22, 132, 256 + s * 42, 116);
    ctx.stroke();
    ctx.fillStyle = '#ffe588';
    ctx.beginPath();
    ctx.arc(256 + s * 42, 116, 5.5, 0, Math.PI * 2);
    ctx.fill();
  }

  return makeSpriteTexture(canvas);
}

// ---------------------------------------------------------------------------
// Procedural Geometry Builders (Crisp, Merged, Zero Runtime Allocation)
// ---------------------------------------------------------------------------

/** Bake any primitive geometry into non-indexed `{ position, normal, color }` and dispose rawGeo. */
function bakeColoredPart(
  rawGeo: BufferGeometry,
  bottomHex: number,
  topHex: number = bottomHex,
  tx = 0,
  ty = 0,
  tz = 0,
  rx = 0,
  ry = 0,
  rz = 0,
  sx = 1,
  sy = 1,
  sz = 1,
): BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal') {
      geo.deleteAttribute(name);
    }
  }

  const pos = geo.attributes['position']!;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  const spanY = Math.max(1e-4, maxY - minY);

  COL_A.setHex(bottomHex);
  COL_B.setHex(topHex);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / spanY;
    COL_TMP.copy(COL_A).lerp(COL_B, t);
    colors[i * 3] = COL_TMP.r;
    colors[i * 3 + 1] = COL_TMP.g;
    colors[i * 3 + 2] = COL_TMP.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));

  EULER_SCRATCH.set(rx, ry, rz);
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(tx, ty, tz);
  SCALE_SCRATCH.set(sx, sy, sz);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
  geo.applyMatrix4(M4_SCRATCH);

  if (!geo.attributes['normal']) {
    geo.computeVertexNormals();
  }
  return geo;
}

function mergeBakedParts(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) {
    parts[i]!.dispose();
  }
  return merged ?? new BoxGeometry(0.1, 0.1, 0.1);
}

/**
 * Lush 3D Wildflower Cluster Geometry (local height `0.0..1.0`, width `~1.3u`):
 * - 3 curved, slightly flared vertical botanical cards at 0°, 60°, 120°
 * - 1 slightly domed crowning rosette card so overhead views see a full carpet of blooms!
 * - Smooth upward-biased canopy normals and subtle base-to-crown AO vertex colors.
 */
function buildFlowerClusterGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];

  for (let c = 0; c < 3; c++) {
    const raw = new PlaneGeometry(1.24, 1.0, 2, 2);
    const geo = raw.index ? raw.toNonIndexed() : raw.clone();
    raw.dispose();

    const yaw = (c * Math.PI) / 3;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const pos = geo.attributes['position']!;
    const uv = geo.attributes['uv']!;
    const norms = new Float32Array(pos.count * 3);
    const cols = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i) + 0.5; // shift to 0..1
      const flare = ly * ly * 0.14;
      const cup = (1 - Math.abs(lx) / 0.62) * 0.08 * ly;
      const zOff = flare + cup - 0.05;
      const wx = lx * cosY - zOff * sinY;
      const wz = lx * sinY + zOff * cosY;
      pos.setXYZ(i, wx, ly, wz);

      // Gentle upward-biased spherical lighting normal
      const nx = wx * 0.36;
      const ny = 0.88 + ly * 0.12;
      const nz = wz * 0.36;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      norms[i * 3] = nx / nLen;
      norms[i * 3 + 1] = ny / nLen;
      norms[i * 3 + 2] = nz / nLen;

      // Subtle warm vertical AO (darker near soil, radiant sunlit tips)
      const ao = 0.78 + 0.22 * smoothstep(0.0, 0.75, ly);
      cols[i * 3] = ao;
      cols[i * 3 + 1] = ao;
      cols[i * 3 + 2] = ao;

      // Keep crisp UV intact
      uv.setXY(i, uv.getX(i), uv.getY(i));
    }
    pos.needsUpdate = true;
    geo.setAttribute('normal', new Float32BufferAttribute(norms, 3));
    geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
    parts.push(geo);
  }

  // Crowning blossom rosette card (samples upper flower-head portion of texture: v = 0.36..0.98)
  {
    const raw = new PlaneGeometry(1.18, 1.18, 2, 2);
    const geo = raw.index ? raw.toNonIndexed() : raw.clone();
    raw.dispose();
    const pos = geo.attributes['position']!;
    const uv = geo.attributes['uv']!;
    const norms = new Float32Array(pos.count * 3);
    const cols = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getY(i);
      const r = Math.hypot(lx, lz);
      const domeY = 0.64 + (1 - clamp01(r / 0.84)) * 0.22;
      pos.setXYZ(i, lx, domeY, lz);

      // Remap V to the blooming upper crown region of the texture
      const origV = uv.getY(i);
      uv.setXY(i, uv.getX(i), 0.34 + origV * 0.64);

      norms[i * 3] = lx * 0.25;
      norms[i * 3 + 1] = 0.96;
      norms[i * 3 + 2] = lz * 0.25;

      cols[i * 3] = 1.0;
      cols[i * 3 + 1] = 1.0;
      cols[i * 3 + 2] = 1.0;
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    geo.setAttribute('normal', new Float32BufferAttribute(norms, 3));
    geo.setAttribute('color', new Float32BufferAttribute(cols, 3));
    parts.push(geo);
  }

  return mergeBakedParts(parts);
}

/**
 * Articulated 2-wing butterfly `BufferGeometry` (wingspan 1.08u, length 0.94u) with
 * hinged wing segments along `x = 0` so the GPU shader flaps both wings smoothly.
 */
function buildButterflyGeometry(instanceCount: number, rng: SeededRng): BufferGeometry {
  const raw = new PlaneGeometry(1.08, 0.94, 4, 2);
  raw.rotateX(-Math.PI / 2);
  raw.rotateY(Math.PI); // Align top of wing texture (head & antennae) with +Z forward flight!
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();

  const pos = geo.attributes['position']!;
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    // Slight natural wing camber
    const wingDist = Math.abs(x);
    const camberY = Math.sin(clamp01(wingDist / 0.54) * Math.PI) * 0.045 - z * 0.025;
    pos.setY(i, camberY);
    cols[i * 3] = 1.0;
    cols[i * 3 + 1] = 1.0;
    cols[i * 3 + 2] = 1.0;
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.setAttribute('color', new Float32BufferAttribute(cols, 3));

  const phases = new Float32Array(instanceCount);
  for (let i = 0; i < instanceCount; i++) {
    phases[i] = rng.next() * Math.PI * 2 * 7.0;
  }
  geo.setAttribute('aPhase', new InstancedBufferAttribute(phases, 1));
  return geo;
}

/** Tangled-style floating golden parchment sky lantern with warm inner flame core & delicate rims. */
function buildSkyLanternGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [
    // Tapered glowing parchment lantern body (bright cream-gold belly -> warm amber-honey top)
    bakeColoredPart(
      new CylinderGeometry(0.42, 0.3, 0.82, 8, 1, false),
      0xfff8d4,
      0xffad36,
      0,
      0.04,
      0,
    ),
    // Softly domed lantern crown
    bakeColoredPart(
      new SphereGeometry(0.42, 8, 5, 0, Math.PI * 2, 0, Math.PI * 0.48),
      0xffb43c,
      0xff8f24,
      0,
      0.43,
      0,
      0,
      0,
      0,
      1.0,
      0.42,
      1.0,
    ),
    // Radiant inner flame pearl peeking warmly at lower rim
    bakeColoredPart(
      new OctahedronGeometry(0.16, 0),
      0xffffff,
      0xfff5a8,
      0,
      -0.34,
      0,
      0,
      0,
      0,
      1.0,
      1.35,
      1.0,
    ),
    // Delicate bronze wire base ring
    bakeColoredPart(
      new TorusGeometry(0.3, 0.024, 5, 10),
      0x7c4a1e,
      0xa86c2e,
      0,
      -0.37,
      0,
      Math.PI / 2,
    ),
  ];
  return mergeBakedParts(parts);
}

/**
 * Enchanted Rose & Wisteria Fairy-Light Pergola Arch (3 cleanly split GPU-instanced layers):
 * - `frameGeo`: PBR fluted cream-marble columns, carved pedestals, graceful arch trellis & gold finial
 * - `blossomGeo`: lush climbing rose-pink, blush & cascading lavender wisteria garlands + leaves
 * - `lightsGeo`: 18 warm golden HDR fairy-light bulb clusters hanging in catenary festoons
 *
 * Clear road span: pillars at `x = ±3.85` (straddling the 5.2u Royal Avenue with 7.7u wide clearance),
 * arch headroom `y = 5.4..7.6u`. Local base is `y = 0`.
 */
function buildPergolaArchGeometries(): {
  readonly frameGeo: BufferGeometry;
  readonly blossomGeo: BufferGeometry;
  readonly lightsGeo: BufferGeometry;
} {
  const frameParts: BufferGeometry[] = [];
  const blossomParts: BufferGeometry[] = [];
  const lightParts: BufferGeometry[] = [];

  const span = 3.85;
  const colH = 5.25;

  // Twin sculpted cream-marble columns, pedestals, capitals & decorative lattice rails
  for (const side of [-1, 1]) {
    const cx = side * span;
    frameParts.push(
      bakeColoredPart(new BoxGeometry(0.96, 0.42, 0.96), 0xe8e0dc, 0xfffaf4, cx, 0.21, 0),
      bakeColoredPart(new CylinderGeometry(0.34, 0.42, 0.45, 8), 0xefe8e4, 0xffffff, cx, 0.62, 0),
      bakeColoredPart(
        new CylinderGeometry(0.24, 0.3, colH - 0.85, 8),
        0xf6f1ee,
        0xffffff,
        cx,
        0.82 + (colH - 0.85) * 0.5,
        0,
      ),
      bakeColoredPart(new BoxGeometry(0.76, 0.28, 0.76), 0xf0c96e, 0xfff4c4, cx, colH + 0.08, 0),
      // Delicate secondary lattice posts framing depth (z = ±0.56)
      bakeColoredPart(
        new CylinderGeometry(0.08, 0.1, colH - 0.4, 6),
        0xf5efe8,
        0xffffff,
        cx,
        colH * 0.5,
        0.52,
      ),
      bakeColoredPart(
        new CylinderGeometry(0.08, 0.1, colH - 0.4, 6),
        0xf5efe8,
        0xffffff,
        cx,
        colH * 0.5,
        -0.52,
      ),
    );

    // Climbing lush green foliage & rose clusters spiralling up both columns
    for (let step = 0; step < 7; step++) {
      const t = step / 6;
      const y = 0.85 + t * (colH - 0.65);
      const ang = step * 1.15 * side;
      const vx = cx + Math.cos(ang) * 0.34;
      const vz = Math.sin(ang) * 0.46;
      blossomParts.push(
        bakeColoredPart(
          new OctahedronGeometry(0.28, 1),
          0x2ea648,
          0x7ae262,
          vx,
          y,
          vz,
          0,
          0,
          0,
          1.15,
          0.85,
          1.15,
        ),
        bakeColoredPart(
          new OctahedronGeometry(0.2, 1),
          step % 2 === 0 ? 0xff5ca8 : 0xd48cff,
          step % 2 === 0 ? 0xffcce6 : 0xf4dcff,
          vx + Math.cos(ang) * 0.16,
          y + 0.1,
          vz + Math.sin(ang) * 0.16,
        ),
      );
    }
  }

  // Graceful twin curved trellis arch ribs + delicate gold crest finial
  for (const zOff of [-0.48, 0.48]) {
    frameParts.push(
      bakeColoredPart(
        new TorusGeometry(span, 0.14, 6, 22, Math.PI),
        0xf3ece8,
        0xffffff,
        0,
        colH,
        zOff,
        0,
        0,
        0,
        1.0,
        0.72,
        1.0,
      ),
    );
  }
  frameParts.push(
    bakeColoredPart(
      new TorusGeometry(span, 0.2, 7, 24, Math.PI),
      0xe8b648,
      0xfff4bd,
      0,
      colH + 0.08,
      0,
      0,
      0,
      0,
      1.0,
      0.74,
      1.0,
    ),
    // Apex golden crown spire
    bakeColoredPart(
      new OctahedronGeometry(0.36, 0),
      0xffc838,
      0xfff8c8,
      0,
      colH + span * 0.74 + 0.46,
      0,
      0,
      0,
      0,
      0.75,
      1.35,
      0.75,
    ),
  );

  // Lattice crossbars, lush overhead rose/wisteria garlands, hanging wisteria tassels & fairy lights!
  const archSteps = 11;
  for (let i = 0; i < archSteps; i++) {
    const u = (i + 0.5) / archSteps;
    const a = u * Math.PI;
    const ax = Math.cos(a) * span;
    const ay = colH + Math.sin(a) * (span * 0.73);

    if (i % 2 === 0) {
      frameParts.push(
        bakeColoredPart(
          new BoxGeometry(0.12, 0.1, 1.05),
          0xf4eee8,
          0xffffff,
          ax,
          ay,
          0,
          0,
          0,
          a - Math.PI * 0.5,
        ),
      );
    }

    // Lush floral canopy cushions draped over the arch
    const isRose = i % 2 === 0;
    blossomParts.push(
      bakeColoredPart(
        new OctahedronGeometry(0.42, 1),
        0x2aa046,
        0x6ee05e,
        ax,
        ay + 0.14,
        (i % 2 === 0 ? 1 : -1) * 0.18,
        0,
        0,
        0,
        1.3,
        0.75,
        1.15,
      ),
      bakeColoredPart(
        new OctahedronGeometry(0.32, 1),
        isRose ? 0xff5fa8 : 0xc682ff,
        isRose ? 0xffd2e8 : 0xf2dcff,
        ax,
        ay + 0.24,
        (i % 2 === 0 ? -1 : 1) * 0.24,
        0,
        0,
        0,
        1.25,
        0.85,
        1.15,
      ),
    );

    // Delicate cascading lavender/rose wisteria blossom tassels hanging beneath the arch soffit
    if (i >= 1 && i <= archSteps - 2) {
      const tasselLen = 0.65 + Math.sin(a) * 0.55;
      const tz = (i % 2 === 0 ? 1 : -1) * 0.36;
      blossomParts.push(
        bakeColoredPart(
          new ConeGeometry(0.14, tasselLen, 5),
          i % 3 === 0 ? 0xff78bc : 0xb876ff,
          0xf8e8ff,
          ax,
          ay - tasselLen * 0.52,
          tz,
          Math.PI,
        ),
      );
    }

    // Warm golden HDR fairy-light bulb festoons twinkling along both arch faces
    const drop = 0.26 + Math.sin(u * Math.PI * 3) * 0.08;
    lightParts.push(
      bakeColoredPart(new OctahedronGeometry(0.13, 0), 0xffcf40, 0xfffbe0, ax, ay - drop, 0.48),
      bakeColoredPart(
        new OctahedronGeometry(0.12, 0),
        0xffd858,
        0xffffff,
        ax,
        ay - drop - 0.06,
        -0.48,
      ),
    );
  }

  return {
    frameGeo: generateBoxUVs(mergeBakedParts(frameParts), 2.4),
    blossomGeo: mergeBakedParts(blossomParts),
    lightsGeo: mergeBakedParts(lightParts),
  };
}

/** Glowing Wishing-Crystal Garden Shrine: carved marble floral pedestal + levitating crystal spire. */
function buildWishingShrineGeometries(): {
  readonly baseGeo: BufferGeometry;
  readonly crystalGeo: BufferGeometry;
} {
  const baseParts: BufferGeometry[] = [
    // Stepped octagonal cream-marble floral plinth
    bakeColoredPart(new CylinderGeometry(1.18, 1.34, 0.26, 8), 0xe6e0ea, 0xffffff, 0, 0.13, 0),
    bakeColoredPart(new CylinderGeometry(0.86, 1.0, 0.24, 8), 0xefe9f2, 0xffffff, 0, 0.38, 0),
    // Fluted shrine pedestal + golden lotus bowl
    bakeColoredPart(new CylinderGeometry(0.36, 0.5, 1.08, 8), 0xf4eff8, 0xffffff, 0, 1.02, 0),
    bakeColoredPart(new CylinderGeometry(0.76, 0.38, 0.34, 8), 0xe8b848, 0xfff4bc, 0, 1.68, 0),
    bakeColoredPart(
      new TorusGeometry(0.76, 0.07, 6, 16),
      0xffd152,
      0xfff8cc,
      0,
      1.84,
      0,
      Math.PI / 2,
    ),
  ];

  // Miniature blooming rose ring tucking around the marble base
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const rx = Math.cos(a) * 1.05;
    const rz = Math.sin(a) * 1.05;
    baseParts.push(
      bakeColoredPart(
        new OctahedronGeometry(0.22, 1),
        0x2ca648,
        0x72e05e,
        rx,
        0.24,
        rz,
        0,
        0,
        0,
        1.2,
        0.65,
        1.2,
      ),
      bakeColoredPart(
        new OctahedronGeometry(0.14, 1),
        i % 2 === 0 ? 0xff62ac : 0xffd24a,
        0xfff0f8,
        rx,
        0.38,
        rz,
      ),
    );
  }

  // 4 slender golden filigree cradle prongs reaching upward around the floating crystal
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    baseParts.push(
      bakeColoredPart(
        new ConeGeometry(0.07, 0.74, 5),
        0xe0a630,
        0xfff2a8,
        Math.cos(a) * 0.62,
        2.12,
        Math.sin(a) * 0.62,
        -Math.sin(a) * 0.28,
        0,
        Math.cos(a) * 0.28,
      ),
    );
  }

  // Levitating faceted wishing crystal + delicate golden halo ring (centered at local y = 0!)
  const crystalParts: BufferGeometry[] = [
    bakeColoredPart(
      new OctahedronGeometry(0.46, 0),
      0xd8f4ff,
      0xffffff,
      0,
      0,
      0,
      0,
      0,
      0,
      0.72,
      1.65,
      0.72,
    ),
    bakeColoredPart(
      new TorusGeometry(0.56, 0.036, 5, 16),
      0xffe066,
      0xffffff,
      0,
      0,
      0,
      Math.PI * 0.42,
      0.35,
      0,
    ),
  ];

  return {
    baseGeo: generateBoxUVs(mergeBakedParts(baseParts), 2.2),
    crystalGeo: mergeBakedParts(crystalParts),
  };
}

/**
 * Graceful Sculpted White Fairytale Swan (`+Z` forward, waterline at `y = 0`):
 * - Alabaster teardrop feathered body, twin softly arched folded angel wings, upturned tail
 * - Iconic graceful S-curved neck (5 smooth connected segments) & dainty head
 * - Warm golden-orange beak, tiny dark eyes, miniature royal golden crown glint & soft water ripple ring
 */
function buildWhiteSwanGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [
    // Buoyant sculpted teardrop body
    bakeColoredPart(
      new SphereGeometry(0.46, 12, 9),
      0xe2eefc,
      0xffffff,
      0,
      0.22,
      -0.05,
      0,
      0,
      0,
      0.92,
      0.68,
      1.48,
    ),
    // Softly puffed chest breast
    bakeColoredPart(
      new SphereGeometry(0.32, 10, 8),
      0xecf4ff,
      0xffffff,
      0,
      0.28,
      0.44,
      0,
      0,
      0,
      0.88,
      0.85,
      0.95,
    ),
    // Twin gracefully arched folded feathered wings (left & right)
    bakeColoredPart(
      new SphereGeometry(0.38, 10, 8),
      0xebf2fc,
      0xffffff,
      -0.28,
      0.42,
      -0.14,
      0.26,
      -0.18,
      0.34,
      0.52,
      0.68,
      1.42,
    ),
    bakeColoredPart(
      new SphereGeometry(0.38, 10, 8),
      0xebf2fc,
      0xffffff,
      0.28,
      0.42,
      -0.14,
      0.26,
      0.18,
      -0.34,
      0.52,
      0.68,
      1.42,
    ),
    // Secondary upper angel-wing plumage plumes
    bakeColoredPart(
      new ConeGeometry(0.18, 0.58, 6),
      0xf2f7ff,
      0xffffff,
      -0.22,
      0.58,
      -0.42,
      -1.05,
      -0.16,
      0.24,
    ),
    bakeColoredPart(
      new ConeGeometry(0.18, 0.58, 6),
      0xf2f7ff,
      0xffffff,
      0.22,
      0.58,
      -0.42,
      -1.05,
      0.16,
      -0.24,
    ),
    // Upturned delicate tail feathers
    bakeColoredPart(
      new ConeGeometry(0.24, 0.52, 6),
      0xe8f0fa,
      0xffffff,
      0,
      0.34,
      -0.78,
      -1.08,
      0,
      0,
      1.0,
      1.0,
      0.65,
    ),
    // Graceful S-curved swan neck (5 smoothly stepped segments curving up & forward)
    bakeColoredPart(
      new CylinderGeometry(0.11, 0.16, 0.28, 8),
      0xf4f8ff,
      0xffffff,
      0,
      0.48,
      0.56,
      0.34,
      0,
      0,
    ),
    bakeColoredPart(
      new CylinderGeometry(0.095, 0.115, 0.3, 8),
      0xf8fbff,
      0xffffff,
      0,
      0.72,
      0.6,
      -0.06,
      0,
      0,
    ),
    bakeColoredPart(
      new CylinderGeometry(0.085, 0.098, 0.28, 8),
      0xffffff,
      0xffffff,
      0,
      0.96,
      0.56,
      -0.22,
      0,
      0,
    ),
    bakeColoredPart(
      new CylinderGeometry(0.08, 0.088, 0.22, 8),
      0xffffff,
      0xffffff,
      0,
      1.15,
      0.59,
      0.28,
      0,
      0,
    ),
    // Dainty rounded swan head
    bakeColoredPart(
      new SphereGeometry(0.13, 9, 8),
      0xf8fbff,
      0xffffff,
      0,
      1.24,
      0.68,
      0,
      0,
      0,
      0.92,
      0.92,
      1.16,
    ),
    // Warm golden-orange fairytale beak
    bakeColoredPart(
      new ConeGeometry(0.068, 0.24, 6),
      0xff8224,
      0xffb838,
      0,
      1.2,
      0.87,
      Math.PI * 0.56,
      0,
      0,
      1.0,
      1.0,
      0.72,
    ),
    // Tiny dark obsidian eye accents
    bakeColoredPart(new SphereGeometry(0.024, 5, 5), 0x161824, 0x262836, -0.1, 1.26, 0.74),
    bakeColoredPart(new SphereGeometry(0.024, 5, 5), 0x161824, 0x262836, 0.1, 1.26, 0.74),
    // Tiny royal golden swan crown glint
    bakeColoredPart(new ConeGeometry(0.055, 0.1, 5), 0xffc838, 0xfff4a8, 0, 1.38, 0.67),
    // Subtle shimmering waterline ripple ring beneath the swan
    bakeColoredPart(
      new RingGeometry(0.62, 0.76, 18),
      0xc8f4ff,
      0xffffff,
      0,
      0.015,
      -0.04,
      -Math.PI / 2,
      0,
      0,
      0.92,
      1.32,
      1.0,
    ),
  ];
  return mergeBakedParts(parts);
}

// ---------------------------------------------------------------------------
// Climate color palettes
// ---------------------------------------------------------------------------

const CLIMATE_MEADOW_PALETTES: Readonly<Record<AdventureRegionId, readonly number[]>> = {
  royal_citadel: [0xffd83a, 0xff62a6, 0xff3f6e, 0x56c6ff, 0xfff094, 0xff9ad0],
  mushroom_woods: [0x38ffca, 0x4af0ff, 0xffb838, 0xc87eff, 0xff62c8, 0x6ef69a],
  blossom_valley: [0xff7cc0, 0xffaad8, 0xfff6fa, 0xf684c4, 0xe0a4ff, 0xffcbe6],
  crystal_sanctum: [0x74e8ff, 0xf0fbff, 0x62b4ff, 0xb8c8ff, 0x9ef6ff, 0xdceeff],
  mermaid_lagoon: [0xff5876, 0xffe468, 0xfff2ea, 0x4af4e6, 0xff8c48, 0xff9ec4],
  candy_highlands: [0xffaa64, 0xff7ec4, 0xc992ff, 0xffe246, 0x8af5d2, 0xffc49c],
  starlight_peaks: [0xbe7eff, 0xffda56, 0xe4f0ff, 0x64b8ff, 0xd8a4ff, 0x8ef2ff],
  fairy_realm: [0xff88e8, 0xd696ff, 0x72f6ff, 0xffe478, 0x7ef8c8, 0xffb8f2],
  noel_village: [0xbddcdb, 0xe8f6ff, 0xf3c3c4, 0xf6deb3, 0x84c0b4, 0xffffff],
};

const CLIMATE_GLOW_PALETTES: Readonly<Record<AdventureRegionId, readonly number[]>> = {
  royal_citadel: [0xffe464, 0x76e8ff, 0xff8ed4, 0xfff2a8],
  mushroom_woods: [0x32ffc8, 0x48f2ff, 0xffc244, 0xc67eff],
  blossom_valley: [0xff96d6, 0xfff2fa, 0xe6a6ff, 0xffd278],
  crystal_sanctum: [0x6cf0ff, 0x98d4ff, 0xecfbff, 0xb4b8ff],
  mermaid_lagoon: [0x44f8eb, 0xff829c, 0xffe872, 0x8efcff],
  candy_highlands: [0xff96d8, 0xffe268, 0x96fce2, 0xd6a0ff],
  starlight_peaks: [0xc682ff, 0xffe062, 0x74d4ff, 0xf0f4ff],
  fairy_realm: [0xff9cf5, 0xffe87a, 0x7ef8ff, 0xdeb0ff],
  noel_village: [0xffe4ab, 0xf5faff, 0xd9efff, 0x9be0c4],
};

const CLIMATE_SHRINE_CRYSTAL_HEX: Readonly<Record<AdventureRegionId, number>> = {
  royal_citadel: 0xffd84a,
  mushroom_woods: 0x3ef8c4,
  blossom_valley: 0xff84c8,
  crystal_sanctum: 0x68eeff,
  mermaid_lagoon: 0x3cf2e6,
  candy_highlands: 0xff9cd4,
  starlight_peaks: 0xc286ff,
  fairy_realm: 0xff9cf5,
  noel_village: 0xffdb8c,
};

const BUTTERFLY_PALETTE: readonly number[] = [
  0x3edcff, // shimmering sapphire
  0xff62c8, // rose-pink
  0xffcc38, // golden-amber
  0x3ef6b4, // emerald-mint
  0xc67eff, // iridescent lavender
  0xff8462, // sunset coral-peach
];

// ---------------------------------------------------------------------------
// FairytaleMeadows3DView
// ---------------------------------------------------------------------------

export class FairytaleMeadows3DView {
  private readonly scene: Scene;
  private readonly root = new Group();
  private readonly lagoonWildlife = new LagoonWildlife3D(this.root);
  private currentTheme: VisualTheme = 'honeycomb_arena';
  private builtWorldRadius = -1;
  private disposed = false;

  // Shared GPU time & glow uniforms (mutated in-place, zero allocations)
  private readonly timeUniform = { value: 0 };
  private readonly glowIntensityUniform = { value: 0.44 };
  private readonly shrineGlowUniform = { value: 1.05 };

  // Procedural 512x512 Canvas2D textures (reused across rebuilds, disposed in dispose())
  private readonly meadowBloomMap: CanvasTexture | null;
  private readonly glowFlowerMap: CanvasTexture | null;
  private readonly butterflyWingMap: CanvasTexture | null;
  private readonly ownedTextures: Texture[] = [];

  // Per-build disposable GPU assets
  private readonly buildGeos: BufferGeometry[] = [];
  private readonly buildMats: Material[] = [];
  private readonly buildInstanced: InstancedMesh[] = [];

  // Animated InstancedMeshes & materials
  private butterflyMesh: InstancedMesh | null = null;
  private butterflyMat: MeshStandardMaterial | null = null;
  private lanternMesh: InstancedMesh | null = null;
  private lanternMat: MeshStandardMaterial | null = null;
  private archLightsMat: MeshStandardMaterial | null = null;
  private shrineCrystalMesh: InstancedMesh | null = null;
  private shrineCrystalMat: MeshStandardMaterial | null = null;
  private pixieMesh: InstancedMesh | null = null;
  private pixieMat: MeshBasicMaterial | null = null;
  private swanMesh: InstancedMesh | null = null;
  private swanMat: MeshStandardMaterial | null = null;

  // Flat typed animation state buffers (ZERO per-frame heap allocations!)
  // Butterflies: stride 10 -> [anchorX, anchorZ, baseY, rx, rz, freqX, freqZ, phase, scale, mode]
  // mode: 0 = fixed world meadow/castle anchor, 1 = orbiting focusPos
  private readonly butterflyData = new Float32Array(BUTTERFLY_COUNT * 10);

  // Sky Lanterns: stride 9 -> [anchorX, anchorZ, baseY, riseSpeed, swayAmp, swayFreq, phase, scale, mode]
  // mode: 0 = world anchor, 1 = scenic halo around focusPos
  private readonly lanternData = new Float32Array(LANTERN_COUNT * 9);

  // Wishing-Crystal Shrines: stride 5 -> [x, y, z, phase, scale]
  private shrineCount = 0;
  private readonly shrineData = new Float32Array(TARGET_WISHING_SHRINES * 5);

  // Pixie-Dust Orbs: stride 10 -> [cx, cz, baseY, rx, rz, heightAmp, speed, phase, scale, mode]
  // mode: 0 = figure-8 around moat/anchor, 1 = helical spiral around anchor, 2 = spiral near focusPos
  private readonly pixieData = new Float32Array(PIXIE_ORB_COUNT * 10);

  // White Swans: stride 10 -> [cx, cz, waterY, baseR, radAmp, centerAngle, arcSpan, speed, phase, mode]
  // mode: 0 = oscillatory arc (avoids moat bridges!), 1 = continuous serene ellipse glide
  private readonly swanData = new Float32Array(SWAN_COUNT * 10);

  private smoothedFocusX = 0;
  private smoothedFocusZ = 0;
  private hasSmoothedFocus = false;

  constructor(scene: Scene, initialWorldRadius = 280) {
    this.scene = scene;
    this.root.name = 'FairytaleMeadows3DView';
    this.scene.add(this.root);

    this.meadowBloomMap = paintMeadowBloomTexture();
    this.glowFlowerMap = paintGlowFlowerTexture();
    this.butterflyWingMap = paintButterflyWingTexture();
    if (this.meadowBloomMap) this.ownedTextures.push(this.meadowBloomMap);
    if (this.glowFlowerMap) this.ownedTextures.push(this.glowFlowerMap);
    if (this.butterflyWingMap) this.ownedTextures.push(this.butterflyWingMap);

    const initialShelters = createInitialShelters(initialWorldRadius);
    const initialLandmarks = createInitialLandmarks(initialWorldRadius);
    this.rebuildWorld(initialWorldRadius, initialShelters, initialLandmarks);
    this.setTheme(this.currentTheme);
  }

  /** Sync world radius & visibility with current `GameState`. */
  sync(state: GameState): void {
    if (this.disposed) return;
    this.root.visible = state.castleInterior === null;

    const targetRadius = state.config.worldRadius;
    if (Math.abs(targetRadius - this.builtWorldRadius) > 0.5) {
      const shelters =
        state.shelters && state.shelters.length > 0
          ? state.shelters
          : createInitialShelters(targetRadius);
      const landmarks =
        state.landmarks && state.landmarks.length > 0
          ? state.landmarks
          : createInitialLandmarks(targetRadius);
      this.rebuildWorld(targetRadius, shelters, landmarks);
      this.setTheme(this.currentTheme);
    }
  }

  /** Adapt fairytale bloom, emissive lanterns, fairy lights & bioluminescence to the visual theme. */
  setTheme(theme: VisualTheme): void {
    this.currentTheme = theme;
    const isNight = theme === 'crystal_garden' || theme === 'starlight_galaxy';
    const isPastel = theme === 'candy_island';

    this.glowIntensityUniform.value = isNight ? 1.18 : isPastel ? 0.56 : 0.44;
    this.shrineGlowUniform.value = isNight ? 1.72 : isPastel ? 1.15 : 1.05;

    if (this.lanternMat) {
      this.lanternMat.emissive.setHex(theme === 'starlight_galaxy' ? 0xffc048 : 0xffb438);
      this.lanternMat.emissiveIntensity = isNight ? 2.15 : isPastel ? 1.55 : 1.48;
    }
    if (this.archLightsMat) {
      this.archLightsMat.emissive.setHex(isNight ? 0xffd25a : 0xffcb4c);
      this.archLightsMat.emissiveIntensity = isNight ? 2.25 : 1.52;
    }
    if (this.shrineCrystalMat) {
      this.shrineCrystalMat.emissiveIntensity = isNight ? 0.35 : 0.18;
    }
    if (this.butterflyMat) {
      this.butterflyMat.emissiveIntensity = isNight ? 0.62 : isPastel ? 0.28 : 0.22;
    }
    if (this.pixieMat) {
      this.pixieMat.opacity = isNight ? 0.96 : isPastel ? 0.86 : 0.82;
    }
    if (this.swanMat) {
      this.swanMat.emissive.setHex(isNight ? 0xaad4ff : 0xfff8ea);
      this.swanMat.emissiveIntensity = isNight ? 0.24 : 0.08;
    }
  }

  /** Animate wind sway, flapping butterflies, floating lanterns, pixie ribbons, wishing crystals & swans with ZERO allocations. */
  draw(elapsed: number, delta: number, state: GameState, focusPos: Vector3): void {
    if (this.disposed) return;
    const visible = state.castleInterior === null;
    this.root.visible = visible;
    if (!visible) return;

    const dt = Math.min(Math.max(delta, 0), 0.1);
    this.timeUniform.value = elapsed;

    // Smoothly track focusPos (snap on large teleports so focus-halo butterflies & lanterns move smoothly!)
    if (!this.hasSmoothedFocus) {
      this.smoothedFocusX = focusPos.x;
      this.smoothedFocusZ = focusPos.z;
      this.hasSmoothedFocus = true;
    } else {
      const fdx = focusPos.x - this.smoothedFocusX;
      const fdz = focusPos.z - this.smoothedFocusZ;
      if (fdx * fdx + fdz * fdz > 45 * 45) {
        this.smoothedFocusX = focusPos.x;
        this.smoothedFocusZ = focusPos.z;
      } else {
        const alpha = 1 - Math.exp(-3.2 * dt);
        this.smoothedFocusX += fdx * alpha;
        this.smoothedFocusZ += fdz * alpha;
      }
    }

    this.updateDynamicInstances(elapsed);
    this.lagoonWildlife.draw(elapsed, focusPos);
  }

  /** Zero-allocation per-frame transform & twinkle update for all dynamic fairytale instanced layers. */
  private updateDynamicInstances(elapsed: number): void {
    // 1. Update 160 Iridescent Flapping Butterflies
    if (this.butterflyMesh) {
      const data = this.butterflyData;
      const mesh = this.butterflyMesh;
      const fX = this.smoothedFocusX;
      const fZ = this.smoothedFocusZ;

      for (let i = 0; i < BUTTERFLY_COUNT; i++) {
        const o = i * 10;
        const mode = data[o + 9]!;
        const anchorX = mode > 0.5 ? fX + data[o]! : data[o]!;
        const anchorZ = mode > 0.5 ? fZ + data[o + 1]! : data[o + 1]!;
        const baseY = data[o + 2]!;
        const rx = data[o + 3]!;
        const rz = data[o + 4]!;
        const fx = data[o + 5]!;
        const fz = data[o + 6]!;
        const phase = data[o + 7]!;
        const sc = data[o + 8]!;

        const tx = elapsed * fx + phase;
        const tz = elapsed * fz + phase * 1.37;
        const px = anchorX + Math.sin(tx) * rx + Math.cos(tx * 0.53 + phase) * (rx * 0.34);
        const pz = anchorZ + Math.cos(tz) * rz + Math.sin(tz * 0.61 - phase) * (rz * 0.34);
        const py =
          baseY +
          Math.sin(elapsed * 2.35 + phase * 1.9) * 0.42 +
          Math.cos(elapsed * 1.15 + phase) * 0.2;

        // Analytical horizontal velocity for natural facing yaw + gentle banking
        const vx = Math.cos(tx) * rx * fx - Math.sin(tx * 0.53 + phase) * (rx * 0.34 * fx * 0.53);
        const vz = -Math.sin(tz) * rz * fz + Math.cos(tz * 0.61 - phase) * (rz * 0.34 * fz * 0.61);
        const yaw = Math.atan2(vx, vz);
        const pitch = Math.sin(elapsed * 2.35 + phase * 1.9) * 0.16;
        const roll = Math.sin(tx * 1.1) * 0.22;

        POS_SCRATCH.set(px, py, pz);
        EULER_SCRATCH.set(pitch, yaw, roll);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(sc, sc, sc);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        mesh.setMatrixAt(i, M4_SCRATCH);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 2. Update 108 Tangled-Style Floating Golden Sky Lanterns (y = 4..48 with smooth fade wrap)
    if (this.lanternMesh) {
      const data = this.lanternData;
      const mesh = this.lanternMesh;
      const fX = this.smoothedFocusX;
      const fZ = this.smoothedFocusZ;

      for (let i = 0; i < LANTERN_COUNT; i++) {
        const o = i * 9;
        const mode = data[o + 8]!;
        const ax = mode > 0.5 ? fX + data[o]! : data[o]!;
        const az = mode > 0.5 ? fZ + data[o + 1]! : data[o + 1]!;
        const baseY = data[o + 2]!;
        const riseSpeed = data[o + 3]!;
        const swayAmp = data[o + 4]!;
        const swayFreq = data[o + 5]!;
        const phase = data[o + 6]!;
        const baseScale = data[o + 7]!;

        const spanY = 44.0; // y = 4..48
        const relY = (((baseY - 4.0 + elapsed * riseSpeed) % spanY) + spanY) % spanY;
        const py = 4.0 + relY;

        // Smooth scale fade at bottom birth (4..7.2) & top zenith fade-out (43.5..48)
        const fadeIn = smoothstep(0.0, 3.2, relY);
        const fadeOut = 1.0 - smoothstep(39.5, 44.0, relY);
        const flicker = 0.94 + 0.06 * Math.sin(elapsed * 5.2 + phase * 3.1);
        const sc = baseScale * fadeIn * fadeOut * flicker;

        const swayT = elapsed * swayFreq + phase;
        const px = ax + Math.sin(swayT) * swayAmp + Math.cos(swayT * 0.42) * (swayAmp * 0.45);
        const pz = az + Math.cos(swayT * 0.86 + 0.8) * swayAmp;

        POS_SCRATCH.set(px, py, pz);
        EULER_SCRATCH.set(
          Math.sin(swayT * 1.1) * 0.075,
          elapsed * 0.18 + phase,
          Math.cos(swayT * 0.95) * 0.075,
        );
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(sc, sc, sc);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        mesh.setMatrixAt(i, M4_SCRATCH);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 3. Softly Twinkle Pergola Arch Fairy-Light Clusters
    if (this.archLightsMat) {
      const isNight =
        this.currentTheme === 'crystal_garden' || this.currentTheme === 'starlight_galaxy';
      const baseEm = isNight ? 2.15 : 1.48;
      this.archLightsMat.emissiveIntensity =
        baseEm + Math.sin(elapsed * 3.1) * 0.24 + Math.cos(elapsed * 5.4) * 0.1;
    }

    // 4. Levitate & Spin 28 Wishing-Crystal Garden Shrines
    if (this.shrineCrystalMesh && this.shrineCount > 0) {
      const data = this.shrineData;
      const mesh = this.shrineCrystalMesh;
      for (let i = 0; i < this.shrineCount; i++) {
        const o = i * 5;
        const sx = data[o]!;
        const baseY = data[o + 1]!;
        const sz = data[o + 2]!;
        const phase = data[o + 3]!;
        const sc = data[o + 4]!;

        const bobY = baseY + Math.sin(elapsed * 2.1 + phase) * 0.16;
        const pulseSc = sc * (0.95 + 0.07 * Math.sin(elapsed * 3.4 + phase * 1.7));

        POS_SCRATCH.set(sx, bobY, sz);
        EULER_SCRATCH.set(
          0.08 * Math.sin(elapsed + phase),
          elapsed * 0.95 + phase,
          0.08 * Math.cos(elapsed * 0.8 + phase),
        );
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(pulseSc, pulseSc, pulseSc);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        mesh.setMatrixAt(i, M4_SCRATCH);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 5. Update 200 Swirling Golden & Aqua Fairy Pixie-Dust Ribbons
    if (this.pixieMesh) {
      const data = this.pixieData;
      const mesh = this.pixieMesh;
      const fX = this.smoothedFocusX;
      const fZ = this.smoothedFocusZ;

      for (let i = 0; i < PIXIE_ORB_COUNT; i++) {
        const o = i * 10;
        const mode = data[o + 9]!;
        const cx = mode > 1.5 ? fX + data[o]! : data[o]!;
        const cz = mode > 1.5 ? fZ + data[o + 1]! : data[o + 1]!;
        const baseY = data[o + 2]!;
        const rx = data[o + 3]!;
        const rz = data[o + 4]!;
        const hAmp = data[o + 5]!;
        const speed = data[o + 6]!;
        const phase = data[o + 7]!;
        const baseSc = data[o + 8]!;

        const t = elapsed * speed + phase;
        let px: number;
        let py: number;
        let pz: number;
        if (mode < 0.5) {
          // Graceful intertwining figure-8 ribbon around the Royal Castle moat!
          const rMod = rx + Math.sin(t * 2.0) * rz;
          px = cx + Math.cos(t) * rMod;
          pz = cz + Math.sin(t) * rMod;
          py = baseY + Math.sin(t * 3.0 + phase) * hAmp;
        } else {
          // Helical fairy-dust ribbon gliding over rivers, avenues & around focusPos!
          px = cx + Math.sin(t) * rx;
          pz = cz + Math.sin(t * 2.0) * rz;
          py = baseY + Math.cos(t * 1.7 + phase) * hAmp;
        }

        const twinkle = 0.42 + 0.92 * (0.5 + 0.5 * Math.sin(elapsed * 4.6 + phase * 3.7));
        const sc = baseSc * twinkle;

        POS_SCRATCH.set(px, py, pz);
        EULER_SCRATCH.set(elapsed * 1.4 + phase, elapsed * 2.1 - phase, 0);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(sc, sc * 1.38, sc);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        mesh.setMatrixAt(i, M4_SCRATCH);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    // 6. Update 16 Graceful White Swans gliding serenely on Royal Moat & Blossom/Mermaid Pools
    if (this.swanMesh) {
      const data = this.swanData;
      const mesh = this.swanMesh;
      for (let i = 0; i < SWAN_COUNT; i++) {
        const o = i * 10;
        const cx = data[o]!;
        const cz = data[o + 1]!;
        const waterY = data[o + 2]!;
        const baseR = data[o + 3]!;
        const radAmp = data[o + 4]!;
        const centerAng = data[o + 5]!;
        const arcSpan = data[o + 6]!;
        const speed = data[o + 7]!;
        const phase = data[o + 8]!;
        const mode = data[o + 9]!;

        let ang: number;
        let dAngDt: number;
        let r: number;
        let dRDt: number;

        if (mode < 0.5) {
          // Serene oscillatory figure-8 glide inside open moat quadrant (ZERO bridge clipping!)
          const u = elapsed * speed + phase;
          ang = centerAng + Math.sin(u) * arcSpan;
          dAngDt = Math.cos(u) * arcSpan * speed;
          r = baseR + Math.sin(u * 2.0) * radAmp;
          dRDt = Math.cos(u * 2.0) * radAmp * speed * 2.0;
        } else {
          // Continuous serene circular/elliptical glide on open lake or lagoon
          const u = elapsed * speed + phase;
          ang = centerAng + u;
          dAngDt = speed;
          r = baseR + Math.sin(u * 2.0 + phase) * radAmp;
          dRDt = Math.cos(u * 2.0 + phase) * radAmp * speed * 2.0;
        }

        const cosA = Math.cos(ang);
        const sinA = Math.sin(ang);
        const px = cx + cosA * r;
        const pz = cz + sinA * r;
        const vx = dRDt * cosA - r * sinA * dAngDt;
        const vz = dRDt * sinA + r * cosA * dAngDt;
        const yaw = Math.atan2(vx, vz);

        const bobY = waterY + Math.sin(elapsed * 2.2 + phase * 1.5) * 0.022;
        const roll = Math.sin(elapsed * 1.7 + phase) * 0.045;
        const pitch = Math.cos(elapsed * 2.0 + phase) * 0.03;

        POS_SCRATCH.set(px, bobY, pz);
        EULER_SCRATCH.set(pitch, yaw, roll);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(1.05, 1.05, 1.05);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        mesh.setMatrixAt(i, M4_SCRATCH);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Cleanly dispose 100% of GPU geometries, materials, instanced meshes, and procedural textures. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.lagoonWildlife.dispose();
    this.disposeBuildAssets();
    for (let i = 0; i < this.ownedTextures.length; i++) {
      this.ownedTextures[i]!.dispose();
    }
    this.ownedTextures.length = 0;
    this.scene.remove(this.root);
  }

  // -------------------------------------------------------------------------
  // Internal World Build & Material Construction
  // -------------------------------------------------------------------------

  private disposeBuildAssets(): void {
    for (let i = 0; i < this.buildInstanced.length; i++) {
      const inst = this.buildInstanced[i]!;
      this.root.remove(inst);
      inst.dispose();
    }
    this.buildInstanced.length = 0;

    for (let i = 0; i < this.buildGeos.length; i++) {
      this.buildGeos[i]!.dispose();
    }
    this.buildGeos.length = 0;

    for (let i = 0; i < this.buildMats.length; i++) {
      this.buildMats[i]!.dispose();
    }
    this.buildMats.length = 0;

    this.butterflyMesh = null;
    this.butterflyMat = null;
    this.lanternMesh = null;
    this.lanternMat = null;
    this.archLightsMat = null;
    this.shrineCrystalMesh = null;
    this.shrineCrystalMat = null;
    this.pixieMesh = null;
    this.pixieMat = null;
    this.swanMesh = null;
    this.swanMat = null;
    this.shrineCount = 0;
  }

  private createFlowerWindMaterial(
    map: CanvasTexture | null,
    isGlowFlower: boolean,
  ): MeshStandardMaterial {
    const mat = new MeshStandardMaterial({
      vertexColors: true,
      map,
      alphaTest: map ? 0.42 : 0.0,
      transparent: false,
      side: DoubleSide,
      roughness: isGlowFlower ? 0.48 : 0.68,
      metalness: 0.0,
      envMapIntensity: 0.72,
    });

    const uTime = this.timeUniform;
    const uGlow = this.glowIntensityUniform;

    mat.customProgramCacheKey = () =>
      isGlowFlower ? 'fairytale-glow-flower-v1' : 'fairytale-meadow-flower-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uTime'] = uTime;
      shader.uniforms['uGlowIntensity'] = uGlow;

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
varying float vFlowerPhase;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  vec3 swaySeed = vec3(0.0);
  #ifdef USE_INSTANCING
    swaySeed = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #endif
  float hFactor = clamp(transformed.y, 0.0, 1.0);
  hFactor = hFactor * hFactor;
  float phase = swaySeed.x * 0.11 + swaySeed.z * 0.095;
  vFlowerPhase = phase;
  float gust = sin(uTime * 1.95 + phase + transformed.y * 0.45)
             + 0.35 * cos(uTime * 3.1 - phase * 1.4 + transformed.x * 0.7);
  transformed.x += gust * 0.14 * hFactor;
  transformed.z += cos(uTime * 1.45 + phase * 0.85) * 0.095 * hFactor;
}`,
        );

      let frag = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
uniform float uGlowIntensity;
varying float vFlowerPhase;`,
        )
        .replace(
          '#include <color_fragment>',
          `float meadowLeafMask = smoothstep(0.05, 0.20, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
  vec3 meadowBlossomTint = mix(vColor.rgb, vec3(0.95, 1.06, 0.90), meadowLeafMask * 0.88);
  diffuseColor.rgb *= meadowBlossomTint;
#endif`,
        );

      if (isGlowFlower) {
        frag = frag.replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
{
  float bloomPulse = 0.76 + 0.24 * sin(uTime * 2.6 + vFlowerPhase);
  totalEmissiveRadiance += diffuseColor.rgb * (1.0 - meadowLeafMask) * uGlowIntensity * bloomPulse;
}`,
        );
      }

      shader.fragmentShader = frag;
    };

    return mat;
  }

  private createButterflyMaterial(map: CanvasTexture | null): MeshStandardMaterial {
    const mat = new MeshStandardMaterial({
      vertexColors: true,
      map,
      alphaTest: map ? 0.35 : 0.0,
      transparent: false,
      side: DoubleSide,
      roughness: 0.34,
      metalness: 0.14,
      emissive: new Color(0xffe8ff),
      emissiveIntensity: 0.22,
      envMapIntensity: 1.05,
    });

    const uTime = this.timeUniform;
    mat.customProgramCacheKey = () => 'fairytale-butterfly-flap-v1';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uTime'] = uTime;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uTime;
attribute float aPhase;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  float wingDist = abs(transformed.x);
  if (wingDist > 0.025) {
    float wingSign = transformed.x >= 0.0 ? 1.0 : -1.0;
    float flapFreq = 11.0 + fract(aPhase * 0.37) * 3.0;
    float flapAngle = sin(uTime * flapFreq + aPhase) * 0.92 + 0.14;
    float tipFlex = sin(uTime * flapFreq + aPhase - wingDist * 1.45) * 0.16 * wingDist;
    float theta = flapAngle + tipFlex;
    float c = cos(theta);
    float s = sin(theta);
    transformed.x = wingDist * c * wingSign;
    transformed.y = transformed.y + wingDist * s;
  }
}`,
        );
    };

    return mat;
  }

  private rebuildWorld(
    worldRadius: number,
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
  ): void {
    this.disposeBuildAssets();
    this.builtWorldRadius = worldRadius;

    const mermaid = shelters.find((shelter) => shelter.kind === 'mermaid');
    // The board's lagoon footprint is in world coordinates.
    this.lagoonWildlife.place(
      mermaid,
      (x, z) =>
        Math.max(Math.abs(x), Math.abs(z)) < worldRadius - 3 &&
        evaluateLagoonWaterMask(x, z, 1) > 0.68,
    );

    const scale = worldRadius / 280;
    const areaRatio = Math.min(1.25, Math.max(0.12, scale * scale));
    const { riverSegments, riverPoints, lakes } = buildRiverSegmentsAndLakes(worldRadius);
    const { roadSegments, avenueSamples } = buildRoyalAvenueNetwork(
      worldRadius,
      shelters,
      landmarks,
    );

    const isInsideAnyVista = (
      x: number,
      z: number,
      extraShelterVista: number,
      extraWonderVista: number,
    ): boolean => {
      for (let i = 0; i < shelters.length; i++) {
        const s = shelters[i]!;
        const dx = x - s.x;
        const dz = z - s.z;
        if (
          Math.abs(dx) < s.radius + 9 + extraShelterVista &&
          dz > -2 &&
          dz < s.radius + 32 + extraShelterVista
        ) {
          return true;
        }
      }
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i]!;
        const dx = x - lm.x;
        const dz = z - lm.z;
        const halfW = lm.isRealWonder
          ? lm.radius + 14 + extraWonderVista
          : lm.radius + 9 + extraShelterVista;
        const depth = lm.isRealWonder
          ? lm.radius + 48 + extraWonderVista
          : lm.radius + 30 + extraShelterVista;
        if (Math.abs(dx) < halfW && dz > -2 && dz < depth) {
          return true;
        }
      }
      return false;
    };

    const isFlowerClear = (x: number, z: number): boolean => {
      const bound = Math.max(18, worldRadius - 6.5);
      if (Math.abs(x) > bound || Math.abs(z) > bound) return false;
      // Outside Central Royal Castle moat & Royal Plaza ring (r < 25.2)
      if (x * x + z * z < 25.2 * 25.2) return false;
      // Keep Fairy Queen Palace core & Moonstone Fairy Ring clear of generic wildflowers
      const fx = x - 205 * scale;
      const fz = z - 205 * scale;
      if (fx * fx + fz * fz < 24.5 * scale * (24.5 * scale)) return false;
      const mrx = x - 179 * scale;
      const mrz = z - 229 * scale;
      if (mrx * mrx + mrz * mrz < 12.5 * scale * (12.5 * scale)) return false;

      // Keep outside lagoon deep water & glacial ice pond interiors
      if (evaluateLagoonWaterMask(x, z, scale) > 0.16) return false;
      if (evaluateIcePondMask(x, z, scale) > 0.3) return false;

      for (let i = 0; i < shelters.length; i++) {
        const s = shelters[i]!;
        const pad = s.radius + 3.2;
        const dx = x - s.x;
        const dz = z - s.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }

      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i]!;
        const extraWater = lm.kind === 'ha_long_bay' || lm.kind === 'sydney_opera' ? 8.5 : 3.5;
        const pad = lm.radius + extraWater;
        const dx = x - lm.x;
        const dz = z - lm.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }

      for (let i = 0; i < lakes.length; i++) {
        const lk = lakes[i]!;
        const pad = lk.r + 1.8;
        const dx = x - lk.x;
        const dz = z - lk.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }

      const roadPadSq = 4.05 * 4.05;
      for (let i = 0; i < roadSegments.length; i++) {
        if (distSqPointToSeg2D(x, z, roadSegments[i]!) < roadPadSq) return false;
      }

      const riverPadSq = 4.05 * 4.05;
      for (let i = 0; i < riverSegments.length; i++) {
        if (distSqPointToSeg2D(x, z, riverSegments[i]!) < riverPadSq) return false;
      }

      return true;
    };

    // -----------------------------------------------------------------------
    // 1. Oceans of Vibrant Fairytale Wildflowers (~3,600 GPU-instanced clusters!)
    // -----------------------------------------------------------------------
    this.buildWildflowerOceans(
      worldRadius,
      areaRatio,
      roadSegments,
      shelters,
      landmarks,
      isFlowerClear,
    );

    // -----------------------------------------------------------------------
    // 2. 160 Iridescent Flapping Fairytale Butterflies (1 InstancedMesh!)
    // -----------------------------------------------------------------------
    this.buildButterflies(worldRadius, shelters, landmarks);

    // -----------------------------------------------------------------------
    // 3. 108 Tangled-Style Floating Golden Sky Lanterns (1 InstancedMesh!)
    // -----------------------------------------------------------------------
    this.buildFloatingSkyLanterns(worldRadius, shelters, landmarks, lakes);

    // -----------------------------------------------------------------------
    // 4. 32 Rose & Wisteria Pergola Arches + 28 Wishing-Crystal Garden Shrines
    // -----------------------------------------------------------------------
    this.buildPergolasAndWishingShrines(
      worldRadius,
      scale,
      avenueSamples,
      roadSegments,
      riverSegments,
      lakes,
      shelters,
      landmarks,
      isInsideAnyVista,
    );

    // -----------------------------------------------------------------------
    // 5. 200 Swirling Pixie-Dust Ribbons + 16 Graceful Sculpted White Swans
    // -----------------------------------------------------------------------
    this.buildPixieDustRibbons(worldRadius, riverPoints, avenueSamples);
    this.buildWhiteSwans(scale, lakes);

    // Populate initial frame-0 transforms cleanly so every animated instanced mesh is grounded before first draw()
    this.updateDynamicInstances(0);
  }

  private buildWildflowerOceans(
    worldRadius: number,
    areaRatio: number,
    roadSegments: readonly Segment2D[],
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
    isFlowerClear: (x: number, z: number) => boolean,
  ): void {
    const rng = createSeededRng(0x2f6e2b11);
    const waveNoise = new SimplexNoise({ random: () => rng.next() });
    const densityNoise = new SimplexNoise({ random: () => rng.next() });

    const targetMeadow = Math.max(220, Math.round(TARGET_MEADOW_FLOWERS * areaRatio));
    const targetGlow = Math.max(90, Math.round(TARGET_GLOW_FLOWERS * areaRatio));
    const totalTarget = targetMeadow + targetGlow;

    const meadowItems: {
      x: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }[] = [];
    const glowItems: {
      x: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      hex: number;
    }[] = [];

    // Spatial hash cell grid to avoid clumping flowers identically on top of each other
    const cellSize = 3.2;
    const gridDim = Math.max(12, Math.ceil((worldRadius * 2) / cellSize) + 2);
    const gridOrigin = -worldRadius - cellSize;
    const cellBuckets: number[][] = Array.from({ length: gridDim * gridDim }, () => []);
    const placedX: number[] = [];
    const placedZ: number[] = [];

    const toCell = (v: number): number =>
      Math.max(0, Math.min(gridDim - 1, Math.floor((v - gridOrigin) / cellSize)));

    const hasNearbyFlower = (x: number, z: number, minDistSq: number): boolean => {
      const cx = toCell(x);
      const cz = toCell(z);
      for (let gz = Math.max(0, cz - 1); gz <= Math.min(gridDim - 1, cz + 1); gz++) {
        const row = gz * gridDim;
        for (let gx = Math.max(0, cx - 1); gx <= Math.min(gridDim - 1, cx + 1); gx++) {
          const list = cellBuckets[row + gx]!;
          for (let k = 0; k < list.length; k++) {
            const idx = list[k]!;
            const dx = x - placedX[idx]!;
            const dz = z - placedZ[idx]!;
            if (dx * dx + dz * dz < minDistSq) return true;
          }
        }
      }
      return false;
    };

    const pickPainterlyColor = (
      regionId: AdventureRegionId,
      x: number,
      z: number,
      isGlow: boolean,
    ): number => {
      const palette = isGlow ? CLIMATE_GLOW_PALETTES[regionId] : CLIMATE_MEADOW_PALETTES[regionId];
      // Sweeping organic color waves across the meadow!
      const waveA = waveNoise.noise(x * 0.022, z * 0.022);
      const waveB = waveNoise.noise(x * 0.055 + 41.3, z * 0.055 - 27.1) * 0.28;
      const u = clamp01(0.5 + (waveA + waveB) * 0.56);
      const idx = Math.min(palette.length - 1, Math.floor(u * palette.length));
      // Subtle neighboring color accent for natural wildflower variety
      const accent = rng.next() < 0.16 ? Math.floor(rng.next() * palette.length) : idx;
      return palette[accent]!;
    };

    const tryAddFlower = (
      x: number,
      z: number,
      minGap: number,
      forceGlowBias?: number,
    ): boolean => {
      if (meadowItems.length >= targetMeadow && glowItems.length >= targetGlow) return false;
      if (!isFlowerClear(x, z)) return false;
      if (hasNearbyFlower(x, z, minGap * minGap)) return false;

      const regionId = getRegionAt({ x, z }, worldRadius).id;
      const naturalGlowChance =
        regionId === 'mushroom_woods'
          ? 0.54
          : regionId === 'starlight_peaks'
            ? 0.58
            : regionId === 'crystal_sanctum'
              ? 0.46
              : regionId === 'blossom_valley'
                ? 0.24
                : regionId === 'royal_citadel'
                  ? 0.22
                  : 0.18;
      const chance = forceGlowBias ?? naturalGlowChance;

      let useGlow = rng.next() < chance;
      if (useGlow && glowItems.length >= targetGlow) useGlow = false;
      if (!useGlow && meadowItems.length >= targetMeadow) useGlow = true;
      if (useGlow && glowItems.length >= targetGlow) return false;

      const idx = placedX.length;
      placedX.push(x);
      placedZ.push(z);
      cellBuckets[toCell(z) * gridDim + toCell(x)]!.push(idx);

      // Low profile 0.55..1.42u height so gameplay & sightlines stay 100% clear, wide lush carpet footprint!
      const sy = 0.56 + rng.next() * 0.84;
      const sx = 0.95 + rng.next() * 0.88;
      const sz = sx * (0.9 + rng.next() * 0.22);
      const rotY = rng.next() * Math.PI * 2;
      const hex = pickPainterlyColor(regionId, x, z, useGlow);

      if (useGlow) {
        glowItems.push({ x, z, rotY, sx, sy, sz, hex });
      } else {
        meadowItems.push({ x, z, rotY, sx, sy, sz, hex });
      }
      return true;
    };

    // Pass A: Royal Citadel Radiant Meadow Carpet (r = 25.5..62) — guaranteed lush framing around Central Castle!
    const citadelTarget = Math.round(totalTarget * 0.14);
    let attempts = 0;
    while (meadowItems.length + glowItems.length < citadelTarget && attempts < citadelTarget * 8) {
      attempts++;
      const a = rng.next() * Math.PI * 2;
      const r = 25.5 + Math.sqrt(rng.next()) * 36.5;
      tryAddFlower(Math.cos(a) * r, Math.sin(a) * r, 1.55);
    }

    // Pass B: Lush Floral Borders Framing Royal Avenues (offset 4.2..11.5u from golden cobbles)
    const roadsideTarget = Math.round(totalTarget * 0.34);
    attempts = 0;
    while (
      meadowItems.length + glowItems.length < roadsideTarget &&
      attempts < roadsideTarget * 7 &&
      roadSegments.length > 0
    ) {
      attempts++;
      const seg = roadSegments[Math.floor(rng.next() * roadSegments.length)]!;
      const t = rng.next();
      const bx = seg.ax + (seg.bx - seg.ax) * t;
      const bz = seg.az + (seg.bz - seg.az) * t;
      const dx = seg.bx - seg.ax;
      const dz = seg.bz - seg.az;
      const len = Math.hypot(dx, dz) || 1;
      const side = rng.next() < 0.5 ? 1 : -1;
      const off = 4.3 + rng.next() * 7.2;
      tryAddFlower(bx + (-dz / len) * side * off, bz + (dx / len) * side * off, 1.45);
    }

    // Pass C: Scenic Flower Meadow Rings Framing Every Sanctuary Palace & Real-World Wonder!
    const anchorBudget = Math.round(totalTarget * 0.52);
    for (let i = 0; i < shelters.length; i++) {
      const s = shelters[i]!;
      const count = s.kind === 'castle' ? 0 : Math.round(32 * areaRatio);
      for (let k = 0; k < count * 4 && meadowItems.length + glowItems.length < anchorBudget; k++) {
        const a = rng.next() * Math.PI * 2;
        const r = s.radius + 4.2 + rng.next() * 19.0;
        tryAddFlower(s.x + Math.cos(a) * r, s.z + Math.sin(a) * r, 1.65);
      }
    }
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i]!;
      const count = Math.round(28 * areaRatio);
      for (let k = 0; k < count * 4 && meadowItems.length + glowItems.length < anchorBudget; k++) {
        const a = rng.next() * Math.PI * 2;
        const extra = lm.kind === 'ha_long_bay' || lm.kind === 'sydney_opera' ? 9.5 : 4.2;
        const r = lm.radius + extra + rng.next() * 18.0;
        tryAddFlower(lm.x + Math.cos(a) * r, lm.z + Math.sin(a) * r, 1.65);
      }
    }

    // Pass D: Sweeping Painterly Wildflower Drifts Across All 7 Climates!
    const driftCenters = Math.max(24, Math.round(110 * areaRatio));
    const bound = Math.max(22, worldRadius - 12);
    for (let d = 0; d < driftCenters && meadowItems.length + glowItems.length < totalTarget; d++) {
      const dcx = (rng.next() * 2 - 1) * bound;
      const dcz = (rng.next() * 2 - 1) * bound;
      // Favor rolling meadow swaths using coherent density noise
      if (densityNoise.noise(dcx * 0.015, dcz * 0.015) < -0.35) continue;
      const driftRadius = 11 + rng.next() * 16;
      const driftCount = 14 + Math.floor(rng.next() * 14);
      let placedInDrift = 0;
      for (let aIdx = 0; aIdx < driftCount * 4 && placedInDrift < driftCount; aIdx++) {
        const ang = rng.next() * Math.PI * 2;
        const rad = Math.sqrt(rng.next()) * driftRadius;
        if (tryAddFlower(dcx + Math.cos(ang) * rad, dcz + Math.sin(ang) * rad, 1.55)) {
          placedInDrift++;
        }
      }
    }

    // Pass E: Final fill scatter ensuring exact target density across the entire 560x560 kingdom
    let fillAttempts = 0;
    while (meadowItems.length + glowItems.length < totalTarget && fillAttempts < totalTarget * 6) {
      fillAttempts++;
      const x = (rng.next() * 2 - 1) * bound;
      const z = (rng.next() * 2 - 1) * bound;
      tryAddFlower(x, z, 1.5);
    }

    const clusterGeo = buildFlowerClusterGeometry();
    this.buildGeos.push(clusterGeo);

    const meadowMat = this.createFlowerWindMaterial(this.meadowBloomMap, false);
    const glowMat = this.createFlowerWindMaterial(this.glowFlowerMap, true);
    this.buildMats.push(meadowMat, glowMat);

    const uploadFlowerBatch = (
      items: readonly {
        x: number;
        z: number;
        rotY: number;
        sx: number;
        sy: number;
        sz: number;
        hex: number;
      }[],
      mat: MeshStandardMaterial,
    ): void => {
      if (items.length === 0) return;
      const inst = new InstancedMesh(clusterGeo, mat, items.length);
      inst.castShadow = false;
      inst.receiveShadow = true;
      inst.frustumCulled = false;

      for (let i = 0; i < items.length; i++) {
        const it = items[i]!;
        POS_SCRATCH.set(it.x, GROUND_Y, it.z);
        EULER_SCRATCH.set(0, it.rotY, 0);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(it.sx, it.sy, it.sz);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        COL_TMP.setHex(it.hex);
        inst.setMatrixAt(i, M4_SCRATCH);
        inst.setColorAt(i, COL_TMP);
      }
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      this.buildInstanced.push(inst);
      this.root.add(inst);
    };

    uploadFlowerBatch(meadowItems, meadowMat);
    uploadFlowerBatch(glowItems, glowMat);
  }

  private buildButterflies(
    worldRadius: number,
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
  ): void {
    const rng = createSeededRng(0x6c8e9cf5);
    const butterflyGeo = buildButterflyGeometry(BUTTERFLY_COUNT, rng);
    const butterflyMat = this.createButterflyMaterial(this.butterflyWingMap);
    this.buildGeos.push(butterflyGeo);
    this.buildMats.push(butterflyMat);
    this.butterflyMat = butterflyMat;

    const inst = new InstancedMesh(butterflyGeo, butterflyMat, BUTTERFLY_COUNT);
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;

    const data = this.butterflyData;
    const bound = Math.max(24, worldRadius - 18);

    for (let i = 0; i < BUTTERFLY_COUNT; i++) {
      const o = i * 10;
      let anchorX: number;
      let anchorZ: number;
      let baseY: number;
      let rx: number;
      let rz: number;
      let mode = 0;

      if (i < 48) {
        // 48 butterflies fluttering gracefully around `focusPos` in any climate/wonder!
        const a = (i / 48) * Math.PI * 2 + rng.next() * 0.4;
        const r = 6.5 + rng.next() * 26.0;
        anchorX = Math.cos(a) * r;
        anchorZ = Math.sin(a) * r;
        baseY = 1.0 + rng.next() * 3.8;
        rx = 3.2 + rng.next() * 5.2;
        rz = 3.2 + rng.next() * 5.2;
        mode = 1;
      } else if (i < 84) {
        // 36 Royal Citadel butterflies dancing over castle rose gardens & moat
        const a = rng.next() * Math.PI * 2;
        const r = 13.5 + rng.next() * 34.0;
        anchorX = Math.cos(a) * r;
        anchorZ = Math.sin(a) * r;
        baseY = 1.1 + rng.next() * 4.2;
        rx = 4.0 + rng.next() * 6.5;
        rz = 4.0 + rng.next() * 6.5;
      } else if (i < 124 && shelters.length + landmarks.length > 0) {
        // 40 butterflies fluttering around regional palaces & World Wonders
        const combinedIdx = (i - 84) % (shelters.length + landmarks.length);
        const anchor =
          combinedIdx < shelters.length
            ? shelters[combinedIdx]!
            : landmarks[combinedIdx - shelters.length]!;
        const a = rng.next() * Math.PI * 2;
        const r = anchor.radius + 3.5 + rng.next() * 14.0;
        anchorX = anchor.x + Math.cos(a) * r;
        anchorZ = anchor.z + Math.sin(a) * r;
        baseY = 1.0 + rng.next() * 3.6;
        rx = 4.2 + rng.next() * 6.0;
        rz = 4.2 + rng.next() * 6.0;
      } else {
        // 36 butterflies meandering across open flower meadows kingdom-wide
        anchorX = (rng.next() * 2 - 1) * bound;
        anchorZ = (rng.next() * 2 - 1) * bound;
        baseY = 0.9 + rng.next() * 3.4;
        rx = 5.5 + rng.next() * 8.0;
        rz = 5.5 + rng.next() * 8.0;
      }

      data[o] = anchorX;
      data[o + 1] = anchorZ;
      data[o + 2] = baseY;
      data[o + 3] = rx;
      data[o + 4] = rz;
      data[o + 5] = 0.24 + rng.next() * 0.34; // freqX
      data[o + 6] = 0.22 + rng.next() * 0.32; // freqZ
      data[o + 7] = rng.next() * Math.PI * 2; // phase
      data[o + 8] = 0.62 + rng.next() * 0.44; // scale
      data[o + 9] = mode;

      COL_TMP.setHex(BUTTERFLY_PALETTE[i % BUTTERFLY_PALETTE.length]!);
      inst.setColorAt(i, COL_TMP);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

    this.butterflyMesh = inst;
    this.buildInstanced.push(inst);
    this.root.add(inst);
  }

  private buildFloatingSkyLanterns(
    worldRadius: number,
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
    lakes: readonly LakeCircle2D[],
  ): void {
    const rng = createSeededRng(0x88543d29);
    const lanternGeo = buildSkyLanternGeometry();
    const lanternMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.38,
      metalness: 0.0,
      emissive: new Color(0xffb438),
      emissiveIntensity: 1.48,
    });
    this.buildGeos.push(lanternGeo);
    this.buildMats.push(lanternMat);
    this.lanternMat = lanternMat;

    const inst = new InstancedMesh(lanternGeo, lanternMat, LANTERN_COUNT);
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;

    const data = this.lanternData;
    const bound = Math.max(30, worldRadius - 12);
    const lanternTints: readonly number[] = [0xfff2c2, 0xffe096, 0xffcc6e, 0xffe8b4, 0xffd288];

    for (let i = 0; i < LANTERN_COUNT; i++) {
      const o = i * 9;
      let ax: number;
      let az: number;
      let mode = 0;

      if (i < 24) {
        // 24 Tangled lanterns drifting majestically around Central Royal Castle & moat
        const a = (i / 24) * Math.PI * 2 + rng.next() * 0.35;
        const r = 17.5 + rng.next() * 48.0;
        ax = Math.cos(a) * r;
        az = Math.sin(a) * r;
      } else if (i < 48) {
        // 24 lanterns drifting in a scenic sky halo around `focusPos` (background vista, r = 22..72)
        const a = ((i - 24) / 24) * Math.PI * 2 + rng.next() * 0.3;
        const r = 22.0 + rng.next() * 48.0;
        ax = Math.cos(a) * r;
        az = Math.sin(a) * r;
        mode = 1;
      } else if (i < 74 && shelters.length + landmarks.length > 0) {
        // 26 lanterns rising gracefully over regional castles, World Wonders & Crystal Lakes
        if (i < 54 && lakes.length > 0) {
          const lk = lakes[i % lakes.length]!;
          const a = rng.next() * Math.PI * 2;
          const r = rng.next() * (lk.r + 8.0);
          ax = lk.x + Math.cos(a) * r;
          az = lk.z + Math.sin(a) * r;
        } else {
          const totalAnchors = shelters.length + landmarks.length;
          const anchorIdx = (i - 54) % totalAnchors;
          const anchor =
            anchorIdx < shelters.length
              ? shelters[anchorIdx]!
              : landmarks[anchorIdx - shelters.length]!;
          const a = rng.next() * Math.PI * 2;
          const r = anchor.radius + 5.0 + rng.next() * 24.0;
          ax = anchor.x + Math.cos(a) * r;
          az = anchor.z + Math.sin(a) * r;
        }
      } else {
        // 34 distant fairytale lanterns glowing across the kingdom horizon
        ax = (rng.next() * 2 - 1) * bound;
        az = (rng.next() * 2 - 1) * bound;
      }

      data[o] = ax;
      data[o + 1] = az;
      data[o + 2] = 4.0 + rng.next() * 44.0; // baseY in 4..48
      data[o + 3] = 0.42 + rng.next() * 0.48; // riseSpeed
      data[o + 4] = 1.4 + rng.next() * 2.4; // swayAmp
      data[o + 5] = 0.28 + rng.next() * 0.26; // swayFreq
      data[o + 6] = rng.next() * Math.PI * 2; // phase
      data[o + 7] = 0.92 + rng.next() * 0.56; // scale
      data[o + 8] = mode;

      COL_TMP.setHex(lanternTints[i % lanternTints.length]!);
      inst.setColorAt(i, COL_TMP);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

    this.lanternMesh = inst;
    this.buildInstanced.push(inst);
    this.root.add(inst);
  }

  private buildPergolasAndWishingShrines(
    worldRadius: number,
    scale: number,
    avenueSamples: readonly AvenueSample[],
    roadSegments: readonly Segment2D[],
    riverSegments: readonly Segment2D[],
    lakes: readonly LakeCircle2D[],
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
    isInsideAnyVista: (
      x: number,
      z: number,
      extraShelterVista: number,
      extraWonderVista: number,
    ) => boolean,
  ): void {
    const rng = createSeededRng(0x41a7b9d3);
    const minR = 28 * scale;
    const maxR = 212 * scale;
    const bound = Math.max(24, worldRadius - 10);

    const isStructureClear = (x: number, z: number, checkRoad: boolean): boolean => {
      if (Math.abs(x) > bound || Math.abs(z) > bound) return false;
      const dist0 = Math.hypot(x, z);
      if (dist0 < minR || dist0 > maxR) return false;
      // Exclude generic meadow gazebos/pergolas/wells from the custom Fairy Realm (r < 70)
      if (Math.hypot(x - 205 * scale, z - 205 * scale) < 70 * scale) return false;
      if (isInsideAnyVista(x, z, 2, 4)) return false;
      if (evaluateLagoonWaterMask(x, z, scale) > 0.1) return false;

      for (let i = 0; i < shelters.length; i++) {
        const s = shelters[i]!;
        const pad = s.radius + 9.0;
        const dx = x - s.x;
        const dz = z - s.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i]!;
        const pad = lm.radius + 11.5;
        const dx = x - lm.x;
        const dz = z - lm.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }
      for (let i = 0; i < lakes.length; i++) {
        const lk = lakes[i]!;
        const pad = lk.r + 4.5;
        const dx = x - lk.x;
        const dz = z - lk.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }
      const riverPadSq = 6.2 * 6.2;
      for (let i = 0; i < riverSegments.length; i++) {
        if (distSqPointToSeg2D(x, z, riverSegments[i]!) < riverPadSq) return false;
      }
      if (checkRoad) {
        const roadPadSq = 4.6 * 4.6;
        for (let i = 0; i < roadSegments.length; i++) {
          if (distSqPointToSeg2D(x, z, roadSegments[i]!) < roadPadSq) return false;
        }
      }
      return true;
    };

    // -----------------------------------------------------------------------
    // A. Place 32 Enchanted Rose & Wisteria Fairy-Light Pergola Arches
    // -----------------------------------------------------------------------
    const arches: { x: number; z: number; yaw: number; scale: number }[] = [];
    const shuffledIndices = Array.from({ length: avenueSamples.length }, (_, idx) => idx);
    for (let i = shuffledIndices.length - 1; i > 0; i--) {
      const j = Math.floor(rng.next() * (i + 1));
      const tmp = shuffledIndices[i]!;
      shuffledIndices[i] = shuffledIndices[j]!;
      shuffledIndices[j] = tmp;
    }

    const canPlaceArch = (x: number, z: number, minGap: number): boolean => {
      for (let i = 0; i < arches.length; i++) {
        const a = arches[i]!;
        const dx = x - a.x;
        const dz = z - a.z;
        if (dx * dx + dz * dz < minGap * minGap) return false;
      }
      return true;
    };

    // Priority pass: straddle Royal Avenues cleanly (avoiding worldScenery3d's midpoint triumphal arches at t≈0.44..0.60!)
    for (let pass = 0; pass < 2 && arches.length < TARGET_PERGOLA_ARCHES; pass++) {
      const minGap = pass === 0 ? 22.0 : 14.5;
      for (let k = 0; k < shuffledIndices.length && arches.length < TARGET_PERGOLA_ARCHES; k++) {
        const sample = avenueSamples[shuffledIndices[k]!]!;
        if (sample.hasMidArch && sample.tFrac > 0.42 && sample.tFrac < 0.62) continue;
        if (!isStructureClear(sample.x, sample.z, false)) continue;
        if (!canPlaceArch(sample.x, sample.z, minGap)) continue;
        // Also ensure both arch pillars (±3.85u) stay outside rivers & vistas
        const lx = sample.x + sample.nx * 3.85;
        const lz = sample.z + sample.nz * 3.85;
        const rx = sample.x - sample.nx * 3.85;
        const rz = sample.z - sample.nz * 3.85;
        if (!isStructureClear(lx, lz, false) || !isStructureClear(rx, rz, false)) continue;

        const yaw = Math.atan2(sample.tx, sample.tz);
        arches.push({ x: sample.x, z: sample.z, yaw, scale: 0.96 + rng.next() * 0.1 });
      }
    }

    // Fallback scenic garden pergola arches framing outer avenues if world is small
    let fallbackAttempts = 0;
    while (arches.length < TARGET_PERGOLA_ARCHES && fallbackAttempts < 1200) {
      fallbackAttempts++;
      const a = rng.next() * Math.PI * 2;
      const r = minR + rng.next() * (maxR - minR);
      const px = Math.cos(a) * r;
      const pz = Math.sin(a) * r;
      if (!isStructureClear(px, pz, true)) continue;
      if (!canPlaceArch(px, pz, 16.0)) continue;
      arches.push({ x: px, z: pz, yaw: a + Math.PI * 0.5, scale: 0.95 + rng.next() * 0.1 });
    }

    if (arches.length > 0) {
      const { frameGeo, blossomGeo, lightsGeo } = buildPergolaArchGeometries();
      this.buildGeos.push(frameGeo, blossomGeo, lightsGeo);

      const frameMat = applyPbrSurface(
        new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.38,
          metalness: 0.1,
        }),
        'marble',
        { bumpScale: 0.12, envMapIntensity: 0.88 },
      );
      const blossomMat = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.62,
        metalness: 0.02,
        envMapIntensity: 0.7,
      });
      const lightsMat = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.2,
        metalness: 0.0,
        emissive: new Color(0xffcb4c),
        emissiveIntensity: 1.52,
      });
      this.buildMats.push(frameMat, blossomMat, lightsMat);
      this.archLightsMat = lightsMat;

      const frameInst = new InstancedMesh(frameGeo, frameMat, arches.length);
      const blossomInst = new InstancedMesh(blossomGeo, blossomMat, arches.length);
      const lightsInst = new InstancedMesh(lightsGeo, lightsMat, arches.length);

      frameInst.castShadow = true;
      frameInst.receiveShadow = true;
      blossomInst.castShadow = true;
      blossomInst.receiveShadow = true;
      lightsInst.castShadow = false;
      lightsInst.receiveShadow = false;

      for (let i = 0; i < arches.length; i++) {
        const ar = arches[i]!;
        POS_SCRATCH.set(ar.x, GROUND_Y, ar.z);
        EULER_SCRATCH.set(0, ar.yaw, 0);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(ar.scale, ar.scale, ar.scale);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        frameInst.setMatrixAt(i, M4_SCRATCH);
        blossomInst.setMatrixAt(i, M4_SCRATCH);
        lightsInst.setMatrixAt(i, M4_SCRATCH);
      }
      frameInst.instanceMatrix.needsUpdate = true;
      blossomInst.instanceMatrix.needsUpdate = true;
      lightsInst.instanceMatrix.needsUpdate = true;

      this.buildInstanced.push(frameInst, blossomInst, lightsInst);
      this.root.add(frameInst, blossomInst, lightsInst);
    }

    // -----------------------------------------------------------------------
    // B. Place 28 Glowing Wishing-Crystal Garden Shrines Flanking Approaches
    // -----------------------------------------------------------------------
    const shrines: { x: number; z: number; yaw: number; scale: number; hex: number }[] = [];
    const canPlaceShrine = (x: number, z: number, minGap: number): boolean => {
      for (let i = 0; i < arches.length; i++) {
        const a = arches[i]!;
        const dx = x - a.x;
        const dz = z - a.z;
        if (dx * dx + dz * dz < 8.5 * 8.5) return false;
      }
      for (let i = 0; i < shrines.length; i++) {
        const sh = shrines[i]!;
        const dx = x - sh.x;
        const dz = z - sh.z;
        if (dx * dx + dz * dz < minGap * minGap) return false;
      }
      return true;
    };

    for (let pass = 0; pass < 2 && shrines.length < TARGET_WISHING_SHRINES; pass++) {
      const minGap = pass === 0 ? 20.0 : 12.5;
      for (let k = 0; k < shuffledIndices.length && shrines.length < TARGET_WISHING_SHRINES; k++) {
        const sample = avenueSamples[shuffledIndices[k]!]!;
        const side = (k % 2 === 0 ? 1 : -1) * (5.6 + rng.next() * 1.4);
        const sx = sample.x + sample.nx * side;
        const sz = sample.z + sample.nz * side;
        if (!isStructureClear(sx, sz, true)) continue;
        if (!canPlaceShrine(sx, sz, minGap)) continue;

        const regionId = getRegionAt({ x: sx, z: sz }, worldRadius).id;
        shrines.push({
          x: sx,
          z: sz,
          yaw: Math.atan2(sample.tx, sample.tz),
          scale: 0.92 + rng.next() * 0.22,
          hex: CLIMATE_SHRINE_CRYSTAL_HEX[regionId],
        });
      }
    }

    let shrineFallback = 0;
    while (shrines.length < TARGET_WISHING_SHRINES && shrineFallback < 1000) {
      shrineFallback++;
      const a = rng.next() * Math.PI * 2;
      const r = minR + rng.next() * (maxR - minR);
      const sx = Math.cos(a) * r;
      const sz = Math.sin(a) * r;
      if (!isStructureClear(sx, sz, true)) continue;
      if (!canPlaceShrine(sx, sz, 14.0)) continue;
      const regionId = getRegionAt({ x: sx, z: sz }, worldRadius).id;
      shrines.push({
        x: sx,
        z: sz,
        yaw: rng.next() * Math.PI * 2,
        scale: 0.92 + rng.next() * 0.22,
        hex: CLIMATE_SHRINE_CRYSTAL_HEX[regionId],
      });
    }

    if (shrines.length > 0) {
      const { baseGeo, crystalGeo } = buildWishingShrineGeometries();
      this.buildGeos.push(baseGeo, crystalGeo);

      const baseMat = applyPbrSurface(
        new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.4,
          metalness: 0.12,
        }),
        'marble',
        { bumpScale: 0.14, envMapIntensity: 0.85 },
      );
      const crystalMat = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.16,
        metalness: 0.14,
        emissive: new Color(0xffe6a8),
        emissiveIntensity: 0.18,
        envMapIntensity: 1.35,
      });
      const uShrineGlow = this.shrineGlowUniform;
      crystalMat.customProgramCacheKey = () => 'fairytale-wishing-crystal-v1';
      crystalMat.onBeforeCompile = (shader) => {
        shader.uniforms['uShrineGlow'] = uShrineGlow;
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', '#include <common>\nuniform float uShrineGlow;')
          .replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uShrineGlow;',
          );
      };
      this.buildMats.push(baseMat, crystalMat);
      this.shrineCrystalMat = crystalMat;

      const baseInst = new InstancedMesh(baseGeo, baseMat, shrines.length);
      const crystalInst = new InstancedMesh(crystalGeo, crystalMat, shrines.length);
      baseInst.castShadow = true;
      baseInst.receiveShadow = true;
      crystalInst.castShadow = false;
      crystalInst.receiveShadow = false;

      this.shrineCount = Math.min(shrines.length, TARGET_WISHING_SHRINES);
      for (let i = 0; i < this.shrineCount; i++) {
        const sh = shrines[i]!;
        POS_SCRATCH.set(sh.x, GROUND_Y, sh.z);
        EULER_SCRATCH.set(0, sh.yaw, 0);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(sh.scale, sh.scale, sh.scale);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        baseInst.setMatrixAt(i, M4_SCRATCH);

        const o = i * 5;
        this.shrineData[o] = sh.x;
        this.shrineData[o + 1] = GROUND_Y + 2.52 * sh.scale;
        this.shrineData[o + 2] = sh.z;
        this.shrineData[o + 3] = rng.next() * Math.PI * 2;
        this.shrineData[o + 4] = sh.scale;

        COL_TMP.setHex(sh.hex);
        crystalInst.setColorAt(i, COL_TMP);
      }
      baseInst.instanceMatrix.needsUpdate = true;
      if (crystalInst.instanceColor) crystalInst.instanceColor.needsUpdate = true;

      this.shrineCrystalMesh = crystalInst;
      this.buildInstanced.push(baseInst, crystalInst);
      this.root.add(baseInst, crystalInst);
    }
  }

  private buildPixieDustRibbons(
    worldRadius: number,
    riverPoints: readonly { x: number; z: number }[],
    avenueSamples: readonly AvenueSample[],
  ): void {
    const rng = createSeededRng(0x94d049bb);
    const pixieGeo = new OctahedronGeometry(0.18, 0);
    const pixieMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.82,
      blending: AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
    this.buildGeos.push(pixieGeo);
    this.buildMats.push(pixieMat);
    this.pixieMat = pixieMat;

    const inst = new InstancedMesh(pixieGeo, pixieMat, PIXIE_ORB_COUNT);
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.frustumCulled = false;

    const data = this.pixieData;
    const pixieColors: readonly number[] = [
      0xffe670, // radiant pixie gold
      0x4ef6ff, // fairy aqua-cyan
      0xfff6b0, // warm starlight cream
      0x68ffd8, // luminous sea-mint
      0xff98dc, // soft fairy rose-glint
    ];
    const bound = Math.max(24, worldRadius - 18);

    for (let i = 0; i < PIXIE_ORB_COUNT; i++) {
      const o = i * 10;
      if (i < 48) {
        // 48 golden & aqua orbs tracing intertwining figure-8 ribbons around Royal Castle moat!
        const strand = i % 3;
        data[o] = 0;
        data[o + 1] = 0;
        data[o + 2] = 1.6 + strand * 1.15;
        data[o + 3] = 13.8 + strand * 2.8;
        data[o + 4] = 2.4 + strand * 0.7;
        data[o + 5] = 0.85 + strand * 0.35;
        data[o + 6] = (strand === 1 ? -1 : 1) * (0.28 + strand * 0.06);
        data[o + 7] = (i / 48) * Math.PI * 2 * 3.0;
        data[o + 8] = 0.62 + rng.next() * 0.55;
        data[o + 9] = 0;
      } else if (i < 112 && riverPoints.length > 0) {
        // 64 shimmering aqua & golden pixie ribbons winding over the 4 Starlight Rivers!
        const pt = riverPoints[Math.floor(((i - 48) / 64) * riverPoints.length)]!;
        data[o] = pt.x;
        data[o + 1] = pt.z;
        data[o + 2] = 1.2 + rng.next() * 1.8;
        data[o + 3] = 2.6 + rng.next() * 2.6;
        data[o + 4] = 2.6 + rng.next() * 2.6;
        data[o + 5] = 0.65 + rng.next() * 0.75;
        data[o + 6] = 0.42 + rng.next() * 0.36;
        data[o + 7] = rng.next() * Math.PI * 2;
        data[o + 8] = 0.56 + rng.next() * 0.54;
        data[o + 9] = 1;
      } else if (i < 160) {
        // 48 sparkling pixie-dust ribbons spiraling gracefully around `focusPos`!
        const a = ((i - 112) / 48) * Math.PI * 2;
        const r = 6.0 + rng.next() * 22.0;
        data[o] = Math.cos(a) * r;
        data[o + 1] = Math.sin(a) * r;
        data[o + 2] = 1.5 + rng.next() * 2.8;
        data[o + 3] = 3.2 + rng.next() * 3.8;
        data[o + 4] = 2.8 + rng.next() * 3.4;
        data[o + 5] = 0.75 + rng.next() * 0.85;
        data[o + 6] = 0.48 + rng.next() * 0.38;
        data[o + 7] = rng.next() * Math.PI * 2;
        data[o + 8] = 0.58 + rng.next() * 0.52;
        data[o + 9] = 2;
      } else if (avenueSamples.length > 0) {
        // 40 luminous golden pixie ribbons drifting along Royal Avenues!
        const av = avenueSamples[Math.floor(rng.next() * avenueSamples.length)]!;
        data[o] = av.x;
        data[o + 1] = av.z;
        data[o + 2] = 1.6 + rng.next() * 2.4;
        data[o + 3] = 3.2 + rng.next() * 2.8;
        data[o + 4] = 3.2 + rng.next() * 2.8;
        data[o + 5] = 0.7 + rng.next() * 0.8;
        data[o + 6] = 0.38 + rng.next() * 0.34;
        data[o + 7] = rng.next() * Math.PI * 2;
        data[o + 8] = 0.55 + rng.next() * 0.5;
        data[o + 9] = 1;
      } else {
        data[o] = (rng.next() * 2 - 1) * bound;
        data[o + 1] = (rng.next() * 2 - 1) * bound;
        data[o + 2] = 1.8 + rng.next() * 2.4;
        data[o + 3] = 4.0;
        data[o + 4] = 4.0;
        data[o + 5] = 0.8;
        data[o + 6] = 0.45;
        data[o + 7] = rng.next() * Math.PI * 2;
        data[o + 8] = 0.65;
        data[o + 9] = 1;
      }

      COL_TMP.setHex(pixieColors[i % pixieColors.length]!);
      inst.setColorAt(i, COL_TMP);
    }
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;

    this.pixieMesh = inst;
    this.buildInstanced.push(inst);
    this.root.add(inst);
  }

  private buildWhiteSwans(scale: number, lakes: readonly LakeCircle2D[]): void {
    const swanGeo = buildWhiteSwanGeometry();
    const swanMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.04,
      emissive: new Color(0xfff8ea),
      emissiveIntensity: 0.08,
      envMapIntensity: 0.92,
    });
    this.buildGeos.push(swanGeo);
    this.buildMats.push(swanMat);
    this.swanMat = swanMat;

    const inst = new InstancedMesh(swanGeo, swanMat, SWAN_COUNT);
    inst.castShadow = true;
    inst.receiveShadow = true;
    inst.frustumCulled = false;

    const data = this.swanData;
    const setSwan = (
      idx: number,
      cx: number,
      cz: number,
      waterY: number,
      baseR: number,
      radAmp: number,
      centerAngle: number,
      arcSpan: number,
      speed: number,
      phase: number,
      mode: number,
    ): void => {
      const o = idx * 10;
      data[o] = cx;
      data[o + 1] = cz;
      data[o + 2] = waterY;
      data[o + 3] = baseR;
      data[o + 4] = radAmp;
      data[o + 5] = centerAngle;
      data[o + 6] = arcSpan;
      data[o + 7] = speed;
      data[o + 8] = phase;
      data[o + 9] = mode;
    };

    // 8 Graceful White Swans gliding in pairs across all 4 open reflecting moat arcs of Central Royal Castle (r ≈ 13.3)!
    // Oscillating smoothly inside each quadrant between the 4 cardinal marble bridges -> ZERO clipping!
    for (let q = 0; q < 4; q++) {
      const qCenter = q * (Math.PI / 2) + Math.PI / 4;
      setSwan(q * 2, 0, 0, MOAT_WATER_Y, 13.15, 0.32, qCenter, 0.44, 0.16, q * 1.4, 0);
      setSwan(
        q * 2 + 1,
        0,
        0,
        MOAT_WATER_Y,
        13.52,
        0.28,
        qCenter,
        0.42,
        0.15,
        q * 1.4 + Math.PI * 0.82,
        0,
      );
    }

    // 2 Swans gliding gracefully on the Blossom Sanctuary Lotus Pond ((-120, -180), r ≈ 11.6)
    const blossomX = -120 * scale;
    const blossomZ = -180 * scale;
    setSwan(8, blossomX, blossomZ, MOAT_WATER_Y, 11.55, 0.42, -Math.PI * 0.5, 1.35, 0.14, 0.5, 0);
    setSwan(9, blossomX, blossomZ, MOAT_WATER_Y, 11.85, 0.38, -Math.PI * 0.5, 1.25, 0.13, 3.6, 0);

    // 2 Swans gliding on the NW Blossom Scenic Crystal Lake ((-106, -104))
    const nwLake = lakes[1] ?? { x: -106 * scale, z: -104 * scale, r: 9.2 };
    setSwan(10, nwLake.x, nwLake.z, LAKE_WATER_Y, nwLake.r * 0.52, 0.85, 0.2, 0, 0.18, 0.4, 1);
    setSwan(11, nwLake.x, nwLake.z, LAKE_WATER_Y, nwLake.r * 0.64, 0.72, 3.3, 0, -0.15, 1.9, 1);

    // 2 Swans gliding on the Mermaid Palace Crystal Lagoon ((-180, 120), r ≈ 15.6)
    const mermaidX = -180 * scale;
    const mermaidZ = 120 * scale;
    setSwan(12, mermaidX, mermaidZ, MOAT_WATER_Y, 15.5, 0.65, -Math.PI * 0.55, 1.55, 0.13, 0.9, 0);
    setSwan(13, mermaidX, mermaidZ, MOAT_WATER_Y, 15.9, 0.58, -Math.PI * 0.45, 1.45, 0.12, 4.0, 0);

    // 2 Swans gliding on the SW Mermaid Scenic Crystal Lake ((-134, 96))
    const swLake = lakes[0] ?? { x: -134 * scale, z: 96 * scale, r: 10.5 };
    setSwan(14, swLake.x, swLake.z, LAKE_WATER_Y, swLake.r * 0.54, 0.92, 0.8, 0, 0.17, 1.1, 1);
    setSwan(15, swLake.x, swLake.z, LAKE_WATER_Y, swLake.r * 0.68, 0.76, 3.9, 0, -0.14, 2.7, 1);

    this.swanMesh = inst;
    this.buildInstanced.push(inst);
    this.root.add(inst);
  }
}
