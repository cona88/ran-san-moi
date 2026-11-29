import {
  AdditiveBlending,
  BufferAttribute,
  CanvasTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  type BufferGeometry,
  type Material,
  type Mesh,
  type MeshBasicMaterial,
  type MeshStandardMaterial,
  type Object3D,
} from 'three';

export type PbrSurfaceKind =
  | 'marble'
  | 'stoneMasonry'
  | 'sandstone'
  | 'roofSlate'
  | 'agedMetal'
  | 'ceramicTile'
  | 'bark'
  | 'rock'
  | 'waterNormal';

export interface PbrTextureTriplet {
  readonly map: CanvasTexture | null;
  readonly bumpMap: CanvasTexture | null;
  readonly roughnessMap: CanvasTexture | null;
  readonly normalMap: CanvasTexture | null;
}

export interface ApplyPbrSurfaceOptions {
  readonly bumpScale?: number;
  readonly normalScale?: number;
  readonly envMapIntensity?: number;
}

const TEX_SIZE = 512;
const NULL_TRIPLET: PbrTextureTriplet = {
  map: null,
  bumpMap: null,
  roughnessMap: null,
  normalMap: null,
};

interface SurfaceDefaults {
  readonly bumpScale: number;
  readonly normalScale: number;
  readonly envMapIntensity: number;
}

const SURFACE_DEFAULTS: Readonly<Record<PbrSurfaceKind, SurfaceDefaults>> = {
  marble: { bumpScale: 0.04, normalScale: 0.22, envMapIntensity: 0.9 },
  stoneMasonry: { bumpScale: 0.14, normalScale: 0.62, envMapIntensity: 0.55 },
  sandstone: { bumpScale: 0.12, normalScale: 0.54, envMapIntensity: 0.5 },
  roofSlate: { bumpScale: 0.14, normalScale: 0.65, envMapIntensity: 0.72 },
  agedMetal: { bumpScale: 0.08, normalScale: 0.44, envMapIntensity: 1.05 },
  ceramicTile: { bumpScale: 0.06, normalScale: 0.42, envMapIntensity: 1.1 },
  bark: { bumpScale: 0.18, normalScale: 0.72, envMapIntensity: 0.42 },
  rock: { bumpScale: 0.18, normalScale: 0.74, envMapIntensity: 0.48 },
  waterNormal: { bumpScale: 0, normalScale: 0.65, envMapIntensity: 1.38 },
};

const textureCache = new Map<PbrSurfaceKind, PbrTextureTriplet>();

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clampByte(v: number): number {
  const n = Math.round(v);
  return n < 0 ? 0 : n > 255 ? 255 : n;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Deterministic Mulberry32 PRNG (zero Math.random). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fast deterministic toroidal periodic 2D integer hash returning [0, 1). */
function hashPeriodic(
  ix: number,
  iy: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const wx = ((ix % periodX) + periodX) % periodX;
  const wy = ((iy % periodY) + periodY) % periodY;
  let h = (Math.imul(wx, 374761393) + Math.imul(wy, 668265263) + Math.imul(seed, 1442695041)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth 100% seamless toroidal 2D value noise on u,v in [0, 1). */
function periodicNoise(
  u: number,
  v: number,
  periodX: number,
  periodY: number,
  seed: number,
): number {
  const fx = u * periodX;
  const fy = v * periodY;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  const tx = fade(fx - ix);
  const ty = fade(fy - iy);

  const n00 = hashPeriodic(ix, iy, periodX, periodY, seed);
  const n10 = hashPeriodic(ix + 1, iy, periodX, periodY, seed);
  const n01 = hashPeriodic(ix, iy + 1, periodX, periodY, seed);
  const n11 = hashPeriodic(ix + 1, iy + 1, periodX, periodY, seed);

  const nx0 = n00 + (n10 - n00) * tx;
  const nx1 = n01 + (n11 - n01) * tx;
  return nx0 + (nx1 - nx0) * ty;
}

/** Seamless toroidal multi-octave 2D FBM in [0, 1]. */
function periodicFbm(
  u: number,
  v: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
  gain = 0.5,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePeriodX;
  let py = basePeriodY;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise(u, v, px, py, seed + o * 1013) * amp;
    norm += amp;
    amp *= gain;
    px *= 2;
    py *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

/** Seamless toroidal ridged FBM (sharp fissures & veins) in [0, 1]. */
function periodicRidgedFbm(
  u: number,
  v: number,
  basePeriodX: number,
  basePeriodY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let px = basePeriodX;
  let py = basePeriodY;
  for (let o = 0; o < octaves; o++) {
    const n = periodicNoise(u, v, px, py, seed + o * 1619);
    const r = 1 - Math.abs(n * 2 - 1);
    sum += r * r * amp;
    norm += amp;
    amp *= 0.5;
    px *= 2;
    py *= 2;
  }
  return norm > 0 ? sum / norm : 0.5;
}

function createCanvasAndContext(): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
} | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = TEX_SIZE;
  canvas.height = TEX_SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  return { canvas, ctx };
}

function makeCanvasTexture(canvas: HTMLCanvasElement, isColor: boolean): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.wrapS = RepeatWrapping;
  tex.wrapT = RepeatWrapping;
  tex.colorSpace = isColor ? SRGBColorSpace : NoColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function createGrayTexture(values: Float32Array): CanvasTexture | null {
  const target = createCanvasAndContext();
  if (!target) return null;
  const img = target.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const len = TEX_SIZE * TEX_SIZE;
  for (let i = 0; i < len; i++) {
    const b = clampByte((values[i] ?? 0.5) * 255);
    const o = i * 4;
    data[o] = b;
    data[o + 1] = b;
    data[o + 2] = b;
    data[o + 3] = 255;
  }
  target.ctx.putImageData(img, 0, 0);
  return makeCanvasTexture(target.canvas, false);
}

/** Toroidal Sobel heightfield -> tangent-space normal map matching flipY=true CanvasTexture. */
function createNormalTextureFromHeight(
  height: Float32Array,
  strength: number,
): CanvasTexture | null {
  const target = createCanvasAndContext();
  if (!target) return null;
  const img = target.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const mask = TEX_SIZE - 1;

  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * TEX_SIZE;
    const row0 = y * TEX_SIZE;
    const rowP = yp * TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = height[rowM + xm] ?? 0.5;
      const t = height[rowM + x] ?? 0.5;
      const tr = height[rowM + xp] ?? 0.5;
      const l = height[row0 + xm] ?? 0.5;
      const r = height[row0 + xp] ?? 0.5;
      const bl = height[rowP + xm] ?? 0.5;
      const b = height[rowP + x] ?? 0.5;
      const br = height[rowP + xp] ?? 0.5;

      const gx = tr + 2 * r + br - (tl + 2 * l + bl);
      const gy = bl + 2 * b + br - (tl + 2 * t + tr);

      // Canvas Y runs top->bottom while UV V runs bottom->top (flipY=true):
      // dh/du = +gx -> nx = -gx * strength; dh/dv = -gy -> ny = +gy * strength.
      let nx = -gx * strength;
      let ny = gy * strength;
      let nz = 1;
      const invLen = 1 / Math.hypot(nx, ny, nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const o = (row0 + x) * 4;
      data[o] = clampByte((nx * 0.5 + 0.5) * 255);
      data[o + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      data[o + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  target.ctx.putImageData(img, 0, 0);
  return makeCanvasTexture(target.canvas, false);
}

function buildMarbleTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);
  const TAU = Math.PI * 2;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const warpX = periodicFbm(u, v, 4, 4, 4, 1101) - 0.5;
      const warpY = periodicFbm(u, v, 4, 4, 4, 2207) - 0.5;
      const wu = u + warpX * 0.22;
      const wv = v + warpY * 0.22;

      const cloud = periodicFbm(wu, wv, 4, 4, 4, 3313);
      const fine = periodicFbm(u, v, 16, 16, 3, 4421);

      // Primary grey-slate Carrara vein & wispy secondary warm-gold mineral vein
      const phase1 = (wu * 2 + wv * 1) * TAU + (cloud - 0.5) * 5.2;
      const vein1 = Math.pow(1 - Math.abs(Math.sin(phase1)), 7);
      const phase2 = (wu * 3 - wv * 2) * TAU + (fine - 0.5) * 4.4;
      const vein2 = Math.pow(1 - Math.abs(Math.sin(phase2)), 10);
      const microVein = Math.pow(periodicRidgedFbm(wu, wv, 8, 8, 3, 5503), 3) * 0.42;

      const baseLum = 240 + (cloud - 0.5) * 16 + (fine - 0.5) * 8;
      let r = baseLum;
      let g = baseLum - 1;
      let b = baseLum - 3;

      // Blend cool mineral slate vein
      const v1 = clamp(vein1 * 0.72 + microVein * 0.35, 0, 1);
      r = r * (1 - v1) + 178 * v1;
      g = g * (1 - v1) + 182 * v1;
      b = b * (1 - v1) + 188 * v1;

      // Blend delicate warm Makrana gold-taupe vein
      const v2 = clamp(vein2 * 0.55, 0, 1);
      r = r * (1 - v2) + 214 * v2;
      g = g * (1 - v2) + 196 * v2;
      b = b * (1 - v2) + 168 * v2;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(r);
      data[o + 1] = clampByte(g);
      data[o + 2] = clampByte(b);
      data[o + 3] = 255;

      height[idx] = clamp(0.68 - v1 * 0.22 - v2 * 0.14 + (fine - 0.5) * 0.12, 0, 1);
      rough[idx] = clamp(0.62 + v1 * 0.3 + v2 * 0.22 + (fine - 0.5) * 0.14, 0.52, 0.98);
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 1.0),
  };
}

function buildStoneMasonryTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);

  const ROWS = 8;
  const COLS = 4;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const wobbleU = (periodicFbm(u, v, 16, 16, 2, 6101) - 0.5) * 0.012;
      const wobbleV = (periodicFbm(u, v, 16, 16, 2, 6203) - 0.5) * 0.012;

      const rPos = ((((v + wobbleV) * ROWS) % ROWS) + ROWS) % ROWS;
      const rowIdx = Math.floor(rPos);
      const localY = rPos - rowIdx;

      const stagger = (rowIdx & 1) === 1 ? 0.5 : 0;
      const cPos = ((((u + wobbleU) * COLS + stagger) % COLS) + COLS) % COLS;
      const colIdx = Math.floor(cPos);
      const localX = cPos - colIdx;

      const edgeX = Math.min(localX, 1 - localX) * (ROWS / COLS);
      const edgeY = Math.min(localY, 1 - localY);
      const edgeDist = Math.min(edgeX, edgeY);

      const mortarMask = smoothstep(0.032, 0.095, edgeDist);
      const bevel = smoothstep(0.035, 0.16, edgeDist);

      const blockRand = hashPeriodic(colIdx, rowIdx, COLS, ROWS, 6311);
      const blockWarmth = hashPeriodic(colIdx, rowIdx, COLS, ROWS, 6427) - 0.5;
      const stoneGrain = periodicFbm(u, v, 16, 16, 4, 6547);
      const microPit = periodicNoise(u, v, 64, 64, 6659);
      const pitDip = microPit < 0.14 ? (0.14 - microPit) * 2.2 : 0;
      const mossNoise = periodicFbm(u, v, 8, 8, 3, 6779);
      const creviceMoss =
        clamp((1 - bevel) * 1.15 * smoothstep(0.56, 0.82, mossNoise), 0, 0.55) *
        (localY < 0.45 ? 1 : 0.45);

      const faceBase = 212 + (blockRand - 0.5) * 34 + (stoneGrain - 0.5) * 28 - pitDip * 34;
      let r = faceBase + blockWarmth * 12;
      let g = faceBase + blockWarmth * 5;
      let b = faceBase - blockWarmth * 9;

      // Darken mortar joints and subtle crevice moss
      const mortarLum = 122 + (stoneGrain - 0.5) * 22;
      r = mortarLum + (r - mortarLum) * mortarMask;
      g = mortarLum - 2 + (g - (mortarLum - 2)) * mortarMask;
      b = mortarLum - 6 + (b - (mortarLum - 6)) * mortarMask;

      r = r * (1 - creviceMoss) + 128 * creviceMoss;
      g = g * (1 - creviceMoss) + 148 * creviceMoss;
      b = b * (1 - creviceMoss) + 114 * creviceMoss;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(r);
      data[o + 1] = clampByte(g);
      data[o + 2] = clampByte(b);
      data[o + 3] = 255;

      const blockRelief =
        0.12 +
        bevel * (0.64 + (blockRand - 0.5) * 0.12 + (stoneGrain - 0.5) * 0.16) -
        pitDip * 0.18;
      height[idx] = clamp(blockRelief, 0, 1);
      rough[idx] = clamp(0.98 - bevel * 0.18 + (stoneGrain - 0.5) * 0.14, 0.7, 0.99);
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 3.4),
  };
}

function buildSandstoneTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);

  const ROWS = 10;
  const COLS = 5;
  const TAU = Math.PI * 2;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const windWarp = (periodicFbm(u, v, 8, 16, 3, 7103) - 0.5) * 0.016;

      const rPos = ((((v + windWarp * 0.6) * ROWS) % ROWS) + ROWS) % ROWS;
      const rowIdx = Math.floor(rPos);
      const localY = rPos - rowIdx;

      const stagger = (rowIdx & 1) === 1 ? 0.5 : 0;
      const cPos = ((((u + windWarp * 0.4) * COLS + stagger) % COLS) + COLS) % COLS;
      const colIdx = Math.floor(cPos);
      const localX = cPos - colIdx;

      const edgeX = Math.min(localX, 1 - localX) * (ROWS / COLS);
      const edgeY = Math.min(localY, 1 - localY);
      const edgeDist = Math.min(edgeX, edgeY);

      const jointMask = smoothstep(0.025, 0.088, edgeDist);
      const bevel = smoothstep(0.03, 0.145, edgeDist);

      const blockVar = hashPeriodic(colIdx, rowIdx, COLS, ROWS, 7219);
      const strata =
        Math.sin((v * 24 + windWarp * 4) * TAU) * 0.5 +
        Math.sin((v * 52 - windWarp * 6) * TAU) * 0.3;
      const sandGrain = periodicFbm(u, v, 32, 32, 3, 7331);
      const erosion = periodicNoise(u, v, 64, 32, 7451);
      const windPit = erosion < 0.16 ? (0.16 - erosion) * 2.1 : 0;

      const faceLum =
        228 + (blockVar - 0.5) * 24 + strata * 10 + (sandGrain - 0.5) * 18 - windPit * 26;
      const mortarLum = 166 + (sandGrain - 0.5) * 14;
      const lum = mortarLum + (faceLum - mortarLum) * jointMask;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(lum + 6);
      data[o + 1] = clampByte(lum - 1);
      data[o + 2] = clampByte(lum - 14);
      data[o + 3] = 255;

      height[idx] = clamp(
        0.18 + bevel * (0.62 + strata * 0.06 + (sandGrain - 0.5) * 0.14) - windPit * 0.16,
        0,
        1,
      );
      rough[idx] = clamp(0.84 + (1 - bevel) * 0.12 + (sandGrain - 0.5) * 0.12, 0.74, 0.99);
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 2.8),
  };
}

function buildRoofSlateTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);

  const ROWS = 10;
  const COLS = 8;

  for (let y = 0; y < TEX_SIZE; y++) {
    // Flip v so row overlap shadow is below the upper overlapping shingle in world UV
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;

      const rPos = v * ROWS;
      const rowIdx = Math.floor(rPos);
      const localY = rPos - rowIdx; // 0 = top tucked under previous row, 1 = bottom drip lip

      const stagger = (rowIdx & 1) === 1 ? 0.5 : 0;
      const cPos = (((u * COLS + stagger) % COLS) + COLS) % COLS;
      const colIdx = Math.floor(cPos);
      const localX = cPos - colIdx;

      // Subtle architectural chamfer at bottom corners of each shingle
      const dxEdge = Math.min(localX, 1 - localX);
      const cornerCut = localY > 0.78 ? Math.max(0, (localY - 0.78) * 0.42 - dxEdge) : 0;
      const sideGap = smoothstep(0.025, 0.085, dxEdge) * (cornerCut > 0 ? 0.45 : 1);

      // Deep contact shadow under the overlapping shingle lip above (localY near 0)
      const lipShadow = smoothstep(0.0, 0.22, localY);
      const bottomHighlight = smoothstep(0.84, 0.97, localY) * (1 - smoothstep(0.97, 1.0, localY));

      const tileTone = hashPeriodic(colIdx, rowIdx, COLS, ROWS, 8111);
      const cleavage = periodicFbm(u, v, 32, 8, 3, 8221);
      const grain = periodicFbm(u, v, 16, 16, 3, 8353);

      // Neutral high-value albedo so any slate blue / pagoda red / rose roof tints cleanly
      const base =
        216 +
        (tileTone - 0.5) * 38 +
        (cleavage - 0.5) * 18 +
        (grain - 0.5) * 14 +
        bottomHighlight * 16;
      const shaded = base * (0.58 + 0.42 * lipShadow) * (0.72 + 0.28 * sideGap);

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(shaded);
      data[o + 1] = clampByte(shaded + 1);
      data[o + 2] = clampByte(shaded + 3);
      data[o + 3] = 255;

      // Ramped shingle thickness: tucked at top (0.28), raised drip edge at bottom (0.94)
      const ramp = 0.28 + localY * 0.64;
      const h = ramp * (0.55 + 0.45 * sideGap) + (cleavage - 0.5) * 0.06;
      height[idx] = clamp(h, 0, 1);
      rough[idx] = clamp(
        0.74 + (1 - lipShadow) * 0.22 + (tileTone - 0.5) * 0.14 + (grain - 0.5) * 0.1,
        0.62,
        0.98,
      );
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 3.6),
  };
}

function buildAgedMetalTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);

  const PANELS = 2;
  const RIVETS_PER_EDGE = 6;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;

      const brushed = periodicFbm(u, v, 8, 64, 3, 9103);
      const crossBrush = periodicFbm(u, v, 64, 8, 2, 9209);
      const patina = periodicFbm(u, v, 8, 8, 4, 9311);
      const hammered = periodicNoise(u, v, 32, 32, 9413);

      const pu = (u * PANELS) % 1;
      const pv = (v * PANELS) % 1;
      const seamDist = Math.min(Math.min(pu, 1 - pu), Math.min(pv, 1 - pv));
      const seamMask = smoothstep(0.008, 0.026, seamDist);

      // Architectural dome rivets along horizontal & vertical plate margins
      const marginOffset = 0.068;
      let rivet = 0;
      const checkRivet = (dx: number, dy: number): number => {
        const d2 = dx * dx + dy * dy;
        const r2 = 0.022 * 0.022;
        return d2 < r2 ? Math.sqrt(1 - d2 / r2) : 0;
      };
      const slotU = ((pu * RIVETS_PER_EDGE) % 1) - 0.5;
      const slotV = ((pv * RIVETS_PER_EDGE) % 1) - 0.5;
      rivet = Math.max(
        rivet,
        checkRivet(slotU / RIVETS_PER_EDGE, pv - marginOffset),
        checkRivet(slotU / RIVETS_PER_EDGE, pv - (1 - marginOffset)),
        checkRivet(pu - marginOffset, slotV / RIVETS_PER_EDGE),
        checkRivet(pu - (1 - marginOffset), slotV / RIVETS_PER_EDGE),
      );

      const patinaMask = smoothstep(0.54, 0.84, patina);
      const lum =
        (218 + (brushed - 0.5) * 26 + (crossBrush - 0.5) * 10 + (hammered - 0.5) * 12) *
          (0.68 + 0.32 * seamMask) +
        rivet * 20;

      // Subtle cool-mineral oxidation variation while remaining tint-friendly
      const r = lum - patinaMask * 14;
      const g = lum - patinaMask * 4;
      const b = lum - patinaMask * 8;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(r);
      data[o + 1] = clampByte(g);
      data[o + 2] = clampByte(b);
      data[o + 3] = 255;

      height[idx] = clamp(
        0.54 * seamMask + 0.08 + (brushed - 0.5) * 0.07 + (hammered - 0.5) * 0.05 + rivet * 0.34,
        0,
        1,
      );
      rough[idx] = clamp(
        0.58 + patinaMask * 0.34 + (1 - seamMask) * 0.22 + (brushed - 0.5) * 0.14 - rivet * 0.08,
        0.48,
        0.98,
      );
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 2.2),
  };
}

function buildCeramicTileTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);

  // Seamless chevron architectural tiles (Sydney Opera House inspired)
  const CHEV_COLS = 12;
  const CHEV_ROWS = 12;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;

      const cu = u * CHEV_COLS;
      const colIdx = Math.floor(cu);
      const localU = cu - colIdx;
      const slope = (colIdx & 1) === 0 ? localU : 1 - localU;

      const cv = (((v * CHEV_ROWS + slope * 0.5) % CHEV_ROWS) + CHEV_ROWS) % CHEV_ROWS;
      const rowIdx = Math.floor(cv);
      const localV = cv - rowIdx;

      const edgeDist = Math.min(Math.min(localU, 1 - localU), Math.min(localV, 1 - localV));
      const groutMask = smoothstep(0.028, 0.075, edgeDist);
      const pillow = smoothstep(0.03, 0.24, edgeDist);

      // Subtle glossy white vs matte cream alternating architectural rhythm
      const tileId = hashPeriodic(colIdx, rowIdx, CHEV_COLS, CHEV_ROWS, 10111);
      const isMatteBuff = (rowIdx + colIdx) % 4 === 0;
      const glazeVar = periodicFbm(u, v, 16, 16, 2, 10223);

      const tileBase = isMatteBuff ? 236 : 249;
      const lum = tileBase + (tileId - 0.5) * 8 + (glazeVar - 0.5) * 6;
      const groutLum = 182;
      const finalLum = groutLum + (lum - groutLum) * groutMask;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(finalLum);
      data[o + 1] = clampByte(finalLum - (isMatteBuff ? 3 : 1));
      data[o + 2] = clampByte(finalLum - (isMatteBuff ? 9 : 2));
      data[o + 3] = 255;

      height[idx] = clamp(0.16 + pillow * 0.72 + (glazeVar - 0.5) * 0.04, 0, 1);
      const baseRough = isMatteBuff ? 0.86 : 0.6;
      rough[idx] = clamp(0.98 + (baseRough - 0.98) * groutMask + (tileId - 0.5) * 0.08, 0.52, 0.99);
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 2.0),
  };
}

function buildBarkTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const warpU = (periodicFbm(u, v, 8, 4, 3, 11113) - 0.5) * 0.085;
      const wu = (((u + warpU) % 1) + 1) % 1;

      const ridges = periodicRidgedFbm(wu, v, 16, 4, 4, 11239);
      const fibers = periodicFbm(wu, v, 32, 8, 3, 11351);
      const plates = periodicFbm(wu, v, 8, 4, 3, 11471);
      const lenticel = periodicNoise(u, v, 16, 48, 11587);

      const h = clamp(
        ridges * 0.62 + plates * 0.24 + fibers * 0.18 - (lenticel < 0.09 ? 0.14 : 0),
        0,
        1,
      );
      const lum = 112 + h * 126 + (fibers - 0.5) * 20;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(lum + 5);
      data[o + 1] = clampByte(lum);
      data[o + 2] = clampByte(lum - 8);
      data[o + 3] = 255;

      height[idx] = h;
      rough[idx] = clamp(0.98 - h * 0.14 + (fibers - 0.5) * 0.08, 0.78, 0.99);
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 4.2),
  };
}

function buildRockTriplet(): PbrTextureTriplet {
  const albedoTarget = createCanvasAndContext();
  if (!albedoTarget) return NULL_TRIPLET;
  const img = albedoTarget.ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rough = new Float32Array(TEX_SIZE * TEX_SIZE);
  const TAU = Math.PI * 2;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const warp = (periodicFbm(u, v, 4, 4, 3, 12101) - 0.5) * 0.16;

      // Stratified cliff layers + jagged angular fracture fissures
      const strata =
        0.5 +
        0.32 * Math.sin(((v * 6 + u * 1 + warp * 2) % 1) * TAU) +
        0.18 * Math.sin(((v * 14 - u * 2 + warp * 3) % 1) * TAU);
      const crags = periodicRidgedFbm(u + warp * 0.5, v + warp * 0.35, 8, 8, 4, 12211);
      const fracture = periodicRidgedFbm(u, v, 16, 16, 3, 12329);
      const mineral = periodicNoise(u, v, 64, 64, 12451);

      const crevice = fracture < 0.22 ? (0.22 - fracture) * 2.2 : 0;
      const h = clamp(crags * 0.52 + strata * 0.34 + mineral * 0.14 - crevice * 0.38, 0, 1);
      const lum = 134 + h * 108 + (mineral - 0.5) * 22;
      const warmShift = (strata - 0.5) * 10;

      const idx = row + x;
      const o = idx * 4;
      data[o] = clampByte(lum + warmShift);
      data[o + 1] = clampByte(lum + warmShift * 0.4);
      data[o + 2] = clampByte(lum - warmShift * 0.7);
      data[o + 3] = 255;

      height[idx] = h;
      rough[idx] = clamp(0.95 - mineral * 0.16 + crevice * 0.12, 0.72, 0.99);
    }
  }

  albedoTarget.ctx.putImageData(img, 0, 0);
  return {
    map: makeCanvasTexture(albedoTarget.canvas, true),
    bumpMap: createGrayTexture(height),
    roughnessMap: createGrayTexture(rough),
    normalMap: createNormalTextureFromHeight(height, 4.0),
  };
}

function buildWaterNormalTriplet(): PbrTextureTriplet {
  if (typeof document === 'undefined') return NULL_TRIPLET;
  const height = new Float32Array(TEX_SIZE * TEX_SIZE);
  const rand = mulberry32(90210);

  // Seamless dual-frequency periodic wave spectrum (integer wave numbers wrap cleanly on [0,1)^2)
  interface Wave {
    readonly kx: number;
    readonly ky: number;
    readonly phase: number;
    readonly amp: number;
  }
  const waves: Wave[] = [
    { kx: 2, ky: 1, phase: rand() * Math.PI * 2, amp: 0.2 },
    { kx: -1, ky: 3, phase: rand() * Math.PI * 2, amp: 0.17 },
    { kx: 3, ky: -2, phase: rand() * Math.PI * 2, amp: 0.14 },
    { kx: -4, ky: -3, phase: rand() * Math.PI * 2, amp: 0.11 },
    { kx: 5, ky: 4, phase: rand() * Math.PI * 2, amp: 0.085 },
    { kx: -7, ky: 5, phase: rand() * Math.PI * 2, amp: 0.065 },
    { kx: 9, ky: -6, phase: rand() * Math.PI * 2, amp: 0.05 },
    { kx: -11, ky: -8, phase: rand() * Math.PI * 2, amp: 0.04 },
    { kx: 14, ky: 11, phase: rand() * Math.PI * 2, amp: 0.03 },
    { kx: -16, ky: 13, phase: rand() * Math.PI * 2, amp: 0.025 },
  ];
  const TAU = Math.PI * 2;

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const row = y * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      let h = 0.5;
      for (let w = 0; w < waves.length; w++) {
        const wave = waves[w]!;
        h += Math.sin((wave.kx * u + wave.ky * v) * TAU + wave.phase) * wave.amp * 0.5;
      }
      // Subtle high-frequency capillary shimmer
      h += (periodicFbm(u, v, 16, 16, 3, 14407) - 0.5) * 0.16;
      height[row + x] = clamp(h, 0, 1);
    }
  }

  return {
    map: null,
    bumpMap: null,
    roughnessMap: null,
    normalMap: createNormalTextureFromHeight(height, 3.0),
  };
}

function generateTriplet(kind: PbrSurfaceKind): PbrTextureTriplet {
  switch (kind) {
    case 'marble':
      return buildMarbleTriplet();
    case 'stoneMasonry':
      return buildStoneMasonryTriplet();
    case 'sandstone':
      return buildSandstoneTriplet();
    case 'roofSlate':
      return buildRoofSlateTriplet();
    case 'agedMetal':
      return buildAgedMetalTriplet();
    case 'ceramicTile':
      return buildCeramicTileTriplet();
    case 'bark':
      return buildBarkTriplet();
    case 'rock':
      return buildRockTriplet();
    case 'waterNormal':
      return buildWaterNormalTriplet();
  }
}

/** Retrieve (lazily generating and caching) the shared deterministic 512x512 PBR texture set. */
export function getSharedPbrTextures(kind: PbrSurfaceKind): PbrTextureTriplet {
  const cached = textureCache.get(kind);
  if (cached) return cached;
  const built = generateTriplet(kind);
  textureCache.set(kind, built);
  return built;
}

/** Apply shared procedural PBR textures and physical calibration to a MeshStandardMaterial. */
export function applyPbrSurface(
  mat: MeshStandardMaterial,
  kind: PbrSurfaceKind,
  options?: ApplyPbrSurfaceOptions,
): MeshStandardMaterial {
  const triplet = getSharedPbrTextures(kind);
  const defaults = SURFACE_DEFAULTS[kind];

  if (triplet.map) {
    mat.map = triplet.map;
  }
  if (triplet.roughnessMap) {
    mat.roughnessMap = triplet.roughnessMap;
  }
  if (triplet.bumpMap) {
    mat.bumpMap = triplet.bumpMap;
    mat.bumpScale = options?.bumpScale ?? defaults.bumpScale;
  }
  if (triplet.normalMap) {
    mat.normalMap = triplet.normalMap;
    const ns = options?.normalScale ?? defaults.normalScale;
    mat.normalScale.set(ns, ns);
  }
  mat.envMapIntensity = options?.envMapIntensity ?? defaults.envMapIntensity;
  mat.needsUpdate = true;
  return mat;
}

/**
 * Compute uniform world-scale triplanar-style box UVs from vertex positions & normals
 * so masonry, marble, slate, and tile patterns never stretch on arbitrary primitives.
 */
export function generateBoxUVs(geo: BufferGeometry, tileWorldSize = 4): BufferGeometry {
  const posAttr = geo.getAttribute('position');
  if (!posAttr || posAttr.count === 0) return geo;

  const invScale = 1 / Math.max(0.001, tileWorldSize);
  const count = posAttr.count;
  const uvs = new Float32Array(count * 2);

  if (!geo.index && count % 3 === 0) {
    // Non-indexed geometry: project each triangle using its face normal for tear-free UVs
    for (let i = 0; i < count; i += 3) {
      const x0 = posAttr.getX(i);
      const y0 = posAttr.getY(i);
      const z0 = posAttr.getZ(i);
      const x1 = posAttr.getX(i + 1);
      const y1 = posAttr.getY(i + 1);
      const z1 = posAttr.getZ(i + 1);
      const x2 = posAttr.getX(i + 2);
      const y2 = posAttr.getY(i + 2);
      const z2 = posAttr.getZ(i + 2);

      const ax1 = x1 - x0;
      const ay1 = y1 - y0;
      const az1 = z1 - z0;
      const ax2 = x2 - x0;
      const ay2 = y2 - y0;
      const az2 = z2 - z0;

      const nx = ay1 * az2 - az1 * ay2;
      const ny = az1 * ax2 - ax1 * az2;
      const nz = ax1 * ay2 - ay1 * ax2;
      const absX = Math.abs(nx);
      const absY = Math.abs(ny);
      const absZ = Math.abs(nz);

      for (let k = 0; k < 3; k++) {
        const vi = i + k;
        const px = posAttr.getX(vi);
        const py = posAttr.getY(vi);
        const pz = posAttr.getZ(vi);
        let u: number;
        let v: number;
        if (absX >= absY && absX >= absZ) {
          u = (nx < 0 ? pz : -pz) * invScale;
          v = py * invScale;
        } else if (absY >= absX && absY >= absZ) {
          u = px * invScale;
          v = (ny < 0 ? pz : -pz) * invScale;
        } else {
          u = (nz < 0 ? -px : px) * invScale;
          v = py * invScale;
        }
        uvs[vi * 2] = u;
        uvs[vi * 2 + 1] = v;
      }
    }
  } else {
    if (!geo.getAttribute('normal')) {
      geo.computeVertexNormals();
    }
    const normAttr = geo.getAttribute('normal');
    for (let i = 0; i < count; i++) {
      const px = posAttr.getX(i);
      const py = posAttr.getY(i);
      const pz = posAttr.getZ(i);
      const nx = normAttr ? normAttr.getX(i) : 0;
      const ny = normAttr ? normAttr.getY(i) : 1;
      const nz = normAttr ? normAttr.getZ(i) : 0;
      const absX = Math.abs(nx);
      const absY = Math.abs(ny);
      const absZ = Math.abs(nz);

      let u: number;
      let v: number;
      if (absX >= absY && absX >= absZ) {
        u = (nx < 0 ? pz : -pz) * invScale;
        v = py * invScale;
      } else if (absY >= absX && absY >= absZ) {
        u = px * invScale;
        v = (ny < 0 ? pz : -pz) * invScale;
      } else {
        u = (nz < 0 ? -px : px) * invScale;
        v = py * invScale;
      }
      uvs[i * 2] = u;
      uvs[i * 2 + 1] = v;
    }
  }

  geo.setAttribute('uv', new BufferAttribute(uvs, 2));
  return geo;
}

function classifyShadowEligibility(material: Material | readonly Material[]): {
  readonly canCast: boolean;
  readonly canReceive: boolean;
} {
  const list = Array.isArray(material) ? material : [material];
  if (list.length === 0) return { canCast: false, canReceive: false };

  let canCast = true;
  let canReceive = true;
  for (let i = 0; i < list.length; i++) {
    const m = list[i] as Material | undefined;
    if (!m) continue;
    const isBasic = (m as MeshBasicMaterial).isMeshBasicMaterial === true;
    const isWireframe = 'wireframe' in m && Boolean((m as { wireframe?: boolean }).wireframe);
    const isAdditive = m.blending === AdditiveBlending;
    const isTranslucent = m.transparent && m.opacity < 0.85;
    const isDepthless = m.depthWrite === false;
    const emissiveIntensity =
      'emissiveIntensity' in m
        ? Number((m as { emissiveIntensity?: number }).emissiveIntensity ?? 0)
        : 0;
    const isPureGlow = emissiveIntensity >= 1.45;

    if (isBasic || isWireframe || isAdditive || isTranslucent || isDepthless || isPureGlow) {
      canCast = false;
    }
    if (isBasic || isWireframe || isAdditive || isDepthless || (m.transparent && m.opacity < 0.5)) {
      canReceive = false;
    }
  }
  return { canCast, canReceive };
}

/**
 * Enable real-time shadow casting & receiving across a subtree while safely skipping
 * translucent FX, additive glows, wireframes, MeshBasicMaterial sprites/halos, and water.
 */
export function enableShadowsOnObject(
  root: Object3D,
  castShadow = true,
  receiveShadow = true,
): void {
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh || !mesh.material) return;
    if (mesh.userData && mesh.userData['noShadow'] === true) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }
    const { canCast, canReceive } = classifyShadowEligibility(mesh.material);
    mesh.castShadow = castShadow && canCast;
    mesh.receiveShadow = receiveShadow && canReceive;
  });
}

/** Dispose all cached singleton procedural PBR textures and clear the cache. */
export function disposeSharedPbrTextures(): void {
  for (const triplet of textureCache.values()) {
    triplet.map?.dispose();
    triplet.bumpMap?.dispose();
    triplet.roughnessMap?.dispose();
    triplet.normalMap?.dispose();
  }
  textureCache.clear();
}
