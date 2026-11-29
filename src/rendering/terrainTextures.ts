import {
  CanvasTexture,
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
} from 'three';
import type { VisualTheme } from '../core/types';

/** Complete bundle of deterministic procedural terrain textures and their cleanup hook. */
export interface TerrainTextureSet {
  readonly grassMap: CanvasTexture;
  readonly sandLoamMap: CanvasTexture;
  readonly snowIceMap: CanvasTexture;
  readonly stoneSlateMap: CanvasTexture;
  readonly microNormalMap: CanvasTexture;
  readonly bumpMap: CanvasTexture;
  readonly waterNormalMap: CanvasTexture;
  readonly lagoonWaterMap: CanvasTexture;
  readonly lagoonFoamMap: CanvasTexture;
  readonly iceSheetMap: CanvasTexture;
  readonly sakuraPetalMap: CanvasTexture;
  readonly woodlandMossMap: CanvasTexture;
  readonly courtyardStoneMap: CanvasTexture;
  dispose(): void;
}

interface SeededRng {
  next(): number;
}

/** Deterministic Mulberry32 PRNG — zero `Math.random()`. */
function createSeededRng(seed: number): SeededRng {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { next };
}

function hashInt2D(ix: number, iy: number, seed: number): number {
  let h = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  h = (h ^ (h >>> 13)) >>> 0;
  h = Math.imul(h, 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Seamless toroidal 2D value noise over `[0, 1) x [0, 1)` with integer period `freq`. */
function periodicNoise2D(u: number, v: number, freq: number, seed: number): number {
  const x = u * freq;
  const y = v * freq;
  const ix0 = Math.floor(x);
  const iy0 = Math.floor(y);
  const fx = x - ix0;
  const fy = y - iy0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);

  const wx0 = ((ix0 % freq) + freq) % freq;
  const wy0 = ((iy0 % freq) + freq) % freq;
  const wx1 = (wx0 + 1) % freq;
  const wy1 = (wy0 + 1) % freq;

  const n00 = hashInt2D(wx0, wy0, seed);
  const n10 = hashInt2D(wx1, wy0, seed);
  const n01 = hashInt2D(wx0, wy1, seed);
  const n11 = hashInt2D(wx1, wy1, seed);

  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

/** Seamless multi-octave toroidal FBM over `[0, 1) x [0, 1)`, normalized to `[0, 1]`. */
function periodicFbm2D(
  u: number,
  v: number,
  baseFreq: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let amp = 0.5;
  let ampSum = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += periodicNoise2D(u, v, freq, seed + o * 97) * amp;
    ampSum += amp;
    freq *= 2;
    amp *= 0.5;
  }
  return sum / ampSum;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function makeCanvas(dim: number): {
  canvas: HTMLCanvasElement | undefined;
  ctx: CanvasRenderingContext2D | null;
} {
  if (typeof document === 'undefined') {
    return { canvas: undefined, ctx: null };
  }
  const canvas = document.createElement('canvas');
  canvas.width = dim;
  canvas.height = dim;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finalizeTexture(
  canvas: HTMLCanvasElement | undefined,
  isColor: boolean,
  repeat: boolean,
  anisotropy = 4,
): CanvasTexture {
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = isColor ? SRGBColorSpace : NoColorSpace;
  texture.wrapS = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  texture.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Draw an organic feature across toroidal 3x3 edge copies when near canvas boundaries
 * so tiled textures stay 100% seamless without visible borders.
 */
function drawSeamless(
  dim: number,
  x: number,
  y: number,
  margin: number,
  drawAt: (ox: number, oy: number) => void,
): void {
  const minX = x < margin ? -1 : 0;
  const maxX = x > dim - margin ? 1 : 0;
  const minY = y < margin ? -1 : 0;
  const maxY = y > dim - margin ? 1 : 0;
  for (let dy = minY; dy <= maxY; dy++) {
    for (let dx = minX; dx <= maxX; dx++) {
      drawAt(x + dx * dim, y + dy * dim);
    }
  }
}

/**
 * Convert a seamless toroidal scalar heightfield `[0..1]` into an OpenGL tangent-space
 * RGB normal map via a 3x3 toroidal Sobel filter.
 */
function createSobelNormalTexture(
  heightField: Float32Array,
  dim: number,
  strength: number,
  anisotropy = 8,
): CanvasTexture {
  const { canvas, ctx } = makeCanvas(dim);
  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const mask = dim - 1;
    const isPow2 = (dim & mask) === 0;

    for (let y = 0; y < dim; y++) {
      const ym = isPow2 ? (y - 1) & mask : (y - 1 + dim) % dim;
      const yp = isPow2 ? (y + 1) & mask : (y + 1) % dim;
      const rowM = ym * dim;
      const row0 = y * dim;
      const rowP = yp * dim;

      for (let x = 0; x < dim; x++) {
        const xm = isPow2 ? (x - 1) & mask : (x - 1 + dim) % dim;
        const xp = isPow2 ? (x + 1) & mask : (x + 1) % dim;

        const tl = heightField[rowM + xm]!;
        const t = heightField[rowM + x]!;
        const tr = heightField[rowM + xp]!;
        const l = heightField[row0 + xm]!;
        const r = heightField[row0 + xp]!;
        const bl = heightField[rowP + xm]!;
        const b = heightField[rowP + x]!;
        const br = heightField[rowP + xp]!;

        // OpenGL tangent-space: +U is right (+x), +V is up (-y after CanvasTexture flipY)
        const dHdu = tr + 2 * r + br - (tl + 2 * l + bl);
        const dHdv = tl + 2 * t + tr - (bl + 2 * b + br);

        let nx = -dHdu * strength;
        let ny = -dHdv * strength;
        let nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;
        nz *= invLen;

        const idx = (row0 + x) * 4;
        data[idx] = clampByte(127.5 + nx * 127.5);
        data[idx + 1] = clampByte(127.5 + ny * 127.5);
        data[idx + 2] = clampByte(127.5 + nz * 127.5);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  return finalizeTexture(canvas, false, true, anisotropy);
}

/**
 * 1. `grassMap`: 512x512 seamless lush velvety sunlit emerald-meadow grass
 * with painterly layered blades, clover rosettes, and tiny golden-white wildflowers.
 */
function createGrassTexture(): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);

  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const invDim = 1 / dim;

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;
        const nMacro = periodicFbm2D(u, v, 6, 3, 101);
        const nMed = periodicFbm2D(u, v, 16, 3, 211);
        const nFine = periodicNoise2D(u, v, 56, 307);
        const grain = hashInt2D(x, y, 419);

        // Velvety Ghibli emerald-meadow base: deep jade shade pockets -> luminous sunlit emerald
        const sunPatch = smoothstep(0.26, 0.78, nMacro * 0.65 + nMed * 0.35);
        const velvetShade = 1 - smoothstep(0.16, 0.44, nMed * 0.68 + nFine * 0.32);

        let r = 68 + sunPatch * 54 - velvetShade * 18 + (nFine - 0.5) * 16 + (grain - 0.5) * 9;
        let g = 156 + sunPatch * 58 - velvetShade * 28 + (nFine - 0.5) * 20 + (grain - 0.5) * 10;
        let b = 66 + sunPatch * 26 - velvetShade * 6 + (nFine - 0.5) * 12 + (grain - 0.5) * 8;

        // Warm sunlit golden-meadow dapple without muddy olive drabness
        const sunDapple = smoothstep(0.56, 0.88, nMacro) * 18;
        r += sunDapple * 0.92;
        g += sunDapple * 0.78;
        b += sunDapple * 0.12;

        const idx = (y * dim + x) * 4;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    const rng = createSeededRng(7391);
    ctx.lineCap = 'round';

    // Layer 1: Velvety emerald-jade shadow blades for rich carpet depth
    for (let i = 0; i < 1500; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const len = 5 + rng.next() * 9;
      const ang = rng.next() * Math.PI * 2;
      const bend = (rng.next() - 0.5) * 0.65;
      const cx = Math.cos(ang + bend) * (len * 0.55);
      const cy = Math.sin(ang + bend) * (len * 0.55);
      const ex = Math.cos(ang) * len;
      const ey = Math.sin(ang) * len;
      const shade = Math.round(rng.next() * 20);

      drawSeamless(dim, px, py, 16, (ox, oy) => {
        ctx.strokeStyle = `rgba(${40 + shade}, ${122 + shade}, ${58 + Math.round(shade * 0.6)}, 0.44)`;
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(ox + cx, oy + cy, ox + ex, oy + ey);
        ctx.stroke();
      });
    }

    // Layer 2: Lush sunlit emerald mid-canopy meadow blades
    for (let i = 0; i < 2300; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const len = 6 + rng.next() * 10;
      const ang = -Math.PI * 0.5 + (rng.next() - 0.5) * 2.2;
      const bend = (rng.next() - 0.5) * 0.75;
      const cx = Math.cos(ang + bend) * (len * 0.55);
      const cy = Math.sin(ang + bend) * (len * 0.55);
      const ex = Math.cos(ang) * len;
      const ey = Math.sin(ang) * len;
      const tone = rng.next();
      const cr = Math.round(78 + tone * 54);
      const cg = Math.round(182 + tone * 46);
      const cb = Math.round(74 + tone * 34);

      drawSeamless(dim, px, py, 18, (ox, oy) => {
        ctx.strokeStyle = `rgba(${cr}, ${cg}, ${cb}, 0.52)`;
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.quadraticCurveTo(ox + cx, oy + cy, ox + ex, oy + ey);
        ctx.stroke();
      });
    }

    // Layer 3: Radiant sunlit grass tips & luminous chartreuse-emerald highlights
    for (let i = 0; i < 1300; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const len = 4.5 + rng.next() * 7.5;
      const ang = -Math.PI * 0.42 + (rng.next() - 0.5) * 1.9;
      const ex = Math.cos(ang) * len;
      const ey = Math.sin(ang) * len;
      const warm = rng.next() > 0.56;

      drawSeamless(dim, px, py, 14, (ox, oy) => {
        ctx.strokeStyle = warm ? 'rgba(208, 246, 126, 0.48)' : 'rgba(148, 234, 114, 0.48)';
        ctx.lineWidth = 1.0;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + ex, oy + ey);
        ctx.stroke();
      });
    }

    // Layer 4: Lush clover rosettes & tiny sunlit golden-white wildflower flecks
    for (let i = 0; i < 380; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const leafR = 1.8 + rng.next() * 1.6;
      const baseRot = rng.next() * Math.PI * 2;
      const kind = i % 7;

      drawSeamless(dim, px, py, 9, (ox, oy) => {
        if (kind < 4) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(66, 174, 82, 0.54)' : 'rgba(116, 214, 96, 0.50)';
          for (let l = 0; l < 3; l++) {
            const a = baseRot + (l * Math.PI * 2) / 3;
            ctx.beginPath();
            ctx.arc(
              ox + Math.cos(a) * leafR,
              oy + Math.sin(a) * leafR,
              leafR * 0.78,
              0,
              Math.PI * 2,
            );
            ctx.fill();
          }
        } else if (kind === 4) {
          // Tiny sunny golden-buttercup meadow fleck
          ctx.fillStyle = 'rgba(255, 232, 118, 0.84)';
          ctx.beginPath();
          ctx.arc(ox, oy, 1.35 + (i % 3) * 0.35, 0, Math.PI * 2);
          ctx.fill();
        } else if (kind === 5) {
          // Delicate white clover daisy blossom with golden center
          ctx.fillStyle = 'rgba(255, 253, 242, 0.86)';
          for (let p = 0; p < 4; p++) {
            const a = baseRot + (p * Math.PI) / 2;
            ctx.beginPath();
            ctx.arc(ox + Math.cos(a) * 1.25, oy + Math.sin(a) * 1.25, 0.95, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.fillStyle = 'rgba(255, 212, 74, 0.92)';
          ctx.beginPath();
          ctx.arc(ox, oy, 0.75, 0, Math.PI * 2);
          ctx.fill();
        } else {
          // Soft pastel sunlit dewdrop / pink wildflower fleck
          ctx.fillStyle = i % 2 === 0 ? 'rgba(255, 214, 232, 0.72)' : 'rgba(232, 255, 236, 0.64)';
          ctx.beginPath();
          ctx.arc(ox, oy, 1.15 + (i % 2) * 0.4, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    }
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * 2. `sandLoamMap`: 512x512 seamless warm sunlit golden-champagne coastal beach sand
 * & golden desert wind ripples with fine sparkling quartz grains.
 */
function createSandLoamTexture(): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);

  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const invDim = 1 / dim;

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;

        // Seamless domain-warped organic wind ripples (sunlit branching beach & desert dunes)
        const warp = periodicFbm2D(u, v, 3, 3, 1103) * 0.62 + periodicNoise2D(u, v, 8, 1213) * 0.22;
        const phaseA = (u * 5 + v * 3 + warp * 2.1) * Math.PI * 2;
        const phaseB = (u * 3 - v * 4 + warp * 1.65) * Math.PI * 2;

        // Asymmetric windward/leeward sunlit sand dune profile
        const rippleA = 0.5 + 0.5 * Math.sin(phaseA + 0.32 * Math.sin(phaseA));
        const rippleB = 0.5 + 0.5 * Math.sin(phaseB);
        const ripple = rippleA * 0.66 + rippleB * 0.34;

        const macroTone = periodicFbm2D(u, v, 4, 3, 1543);
        const fineGrain = periodicNoise2D(u, v, 96, 1433);
        const microSpec = hashInt2D(x, y, 1327);

        let r = 216 + ripple * 36 + (macroTone - 0.5) * 16 + (fineGrain - 0.5) * 12;
        let g = 184 + ripple * 40 + (macroTone - 0.5) * 16 + (fineGrain - 0.5) * 11;
        let b = 122 + ripple * 44 + (macroTone - 0.5) * 14 + (fineGrain - 0.5) * 9;

        // Sparkling white-gold quartz crystals & warm amber-coral sand grains
        if (microSpec > 0.905) {
          r += 28;
          g += 28;
          b += 26;
        } else if (microSpec < 0.06) {
          r -= 16;
          g -= 15;
          b -= 12;
        } else {
          const gDelta = (microSpec - 0.5) * 10;
          r += gDelta;
          g += gDelta * 0.92;
          b += gDelta * 0.82;
        }

        const idx = (y * dim + x) * 4;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Pearlescent shell chips, golden beach pebbles & glittering quartz flecks
    const rng = createSeededRng(1877);
    for (let i = 0; i < 380; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const rx = 0.85 + rng.next() * 1.85;
      const ry = rx * (0.55 + rng.next() * 0.45);
      const rot = rng.next() * Math.PI;
      const roll = rng.next();

      drawSeamless(dim, px, py, 6, (ox, oy) => {
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(rot);
        if (roll > 0.72) {
          ctx.fillStyle = 'rgba(255, 253, 242, 0.72)';
        } else if (roll > 0.34) {
          ctx.fillStyle = 'rgba(255, 242, 224, 0.48)';
        } else {
          ctx.fillStyle = 'rgba(218, 172, 108, 0.34)';
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * 3. `snowIceMap`: 512x512 seamless radiant alpine diamond-snow with delicate
 * pastel ice-blue shadow drifts and sparkling crystalline frost flecks.
 */
function createSnowIceTexture(): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);

  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const invDim = 1 / dim;

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;

        // Sweeping wind-carved sastrugi drifts (toroidal integer periods)
        const warp = periodicFbm2D(u, v, 4, 3, 2111) * 0.55;
        const driftA = 0.5 + 0.5 * Math.sin((u * 3 + v * 2 + warp * 1.2) * Math.PI * 2);
        const driftB = 0.5 + 0.5 * Math.sin((u * 6 - v * 2 + warp * 0.85) * Math.PI * 2);
        const crust = periodicFbm2D(u, v, 14, 3, 2221);
        const frostSheen = periodicFbm2D(u + 0.27, v + 0.13, 8, 2, 2267);
        const fine = periodicNoise2D(u, v, 64, 2297);
        const sparkle = hashInt2D(x, y, 2333);

        const relief = driftA * 0.44 + driftB * 0.22 + crust * 0.24 + fine * 0.1;

        // Delicate pastel glacier-blue shadow troughs -> radiant sunlit diamond-snow crests
        let r = 176 + relief * 72 + (frostSheen - 0.5) * 10 + (fine - 0.5) * 8;
        let g = 212 + relief * 40 + (frostSheen - 0.5) * 6 + (fine - 0.5) * 6;
        let b = 242 + relief * 13 + (fine - 0.5) * 4;

        // Crisp crystalline diamond-frost sparkle flecks
        if (sparkle > 0.945) {
          r = 255;
          g = 255;
          b = 255;
        } else if (sparkle > 0.91) {
          r = 228;
          g = 248;
          b = 255;
        } else if (sparkle < 0.05) {
          r -= 12;
          g -= 8;
          b -= 2;
        }

        const idx = (y * dim + x) * 4;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Subtle seamless sparkling frost starbursts across snow crests
    const rng = createSeededRng(2477);
    ctx.lineCap = 'round';
    for (let i = 0; i < 220; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const rad = 1.4 + rng.next() * 2.2;
      const isCyan = i % 3 === 0;

      drawSeamless(dim, px, py, 6, (ox, oy) => {
        ctx.strokeStyle = isCyan ? 'rgba(206, 244, 255, 0.58)' : 'rgba(255, 255, 255, 0.68)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(ox - rad, oy);
        ctx.lineTo(ox + rad, oy);
        ctx.moveTo(ox, oy - rad);
        ctx.lineTo(ox, oy + rad);
        ctx.stroke();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * 4. `stoneSlateMap`: 512x512 seamless warm sunlit cream-limestone storybook flagstones
 * with soft velvety mossy seams & sparkling mineral dust.
 */
function createStoneSlateTexture(): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);

  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const invDim = 1 / dim;

    // Precompute deterministic 8x8 jittered toroidal Voronoi slab centers
    const cells = 8;
    const siteX = new Float32Array(cells * cells);
    const siteY = new Float32Array(cells * cells);
    const siteShade = new Float32Array(cells * cells);
    const siteWarm = new Float32Array(cells * cells);

    for (let cy = 0; cy < cells; cy++) {
      for (let cx = 0; cx < cells; cx++) {
        const idx = cy * cells + cx;
        siteX[idx] = cx + 0.16 + hashInt2D(cx, cy, 3109) * 0.68;
        siteY[idx] = cy + 0.16 + hashInt2D(cx, cy, 3163) * 0.68;
        siteShade[idx] = (hashInt2D(cx, cy, 3203) - 0.5) * 26;
        siteWarm[idx] = (hashInt2D(cx, cy, 3257) - 0.5) * 14;
      }
    }

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;

        // Subtle organic stone edge wobble so joints look hand-carved storybook stonework
        const edgeWarpX = (periodicFbm2D(u, v, 8, 2, 3313) - 0.5) * 0.24;
        const edgeWarpY = (periodicFbm2D(u + 0.31, v + 0.19, 8, 2, 3371) - 0.5) * 0.24;

        const gx = u * cells + edgeWarpX;
        const gy = v * cells + edgeWarpY;
        const ix = Math.floor(gx);
        const iy = Math.floor(gy);

        let d1 = 99;
        let d2 = 99;
        let bestCell = 0;

        for (let oy = -1; oy <= 1; oy++) {
          const ny = iy + oy;
          const wy = ((ny % cells) + cells) % cells;
          const wrapOffsetY = ny - wy;
          for (let ox = -1; ox <= 1; ox++) {
            const nx = ix + ox;
            const wx = ((nx % cells) + cells) % cells;
            const wrapOffsetX = nx - wx;
            const cIdx = wy * cells + wx;
            const sx = siteX[cIdx]! + wrapOffsetX;
            const sy = siteY[cIdx]! + wrapOffsetY;
            const dist = Math.hypot(gx - sx, gy - sy);
            if (dist < d1) {
              d2 = d1;
              d1 = dist;
              bestCell = cIdx;
            } else if (dist < d2) {
              d2 = dist;
            }
          }
        }

        const edgeGap = d2 - d1;
        const mortar = 1 - smoothstep(0.032, 0.118, edgeGap);
        const bevel = smoothstep(0.075, 0.165, edgeGap) * (1 - smoothstep(0.165, 0.28, edgeGap));

        // Warm sunlit cream-limestone striations & velvety mossy seam patches
        const strata = periodicFbm2D(u * 1.0 + v * 0.35, v * 2.0, 12, 3, 3449);
        const mossPatch = smoothstep(0.36, 0.74, periodicFbm2D(u + 0.19, v + 0.47, 5, 3, 3613));
        const pores = periodicNoise2D(u, v, 72, 3517);
        const grit = hashInt2D(x, y, 3581);

        const slabBase =
          212 +
          siteShade[bestCell]! +
          (strata - 0.5) * 22 +
          (pores - 0.5) * 14 +
          (grit - 0.5) * 10 +
          bevel * 16;
        const warmShift = siteWarm[bestCell]! + (strata - 0.5) * 6;

        let r = slabBase + warmShift * 0.75 + 9;
        let g = slabBase + warmShift * 0.32 + 2;
        let b = slabBase - warmShift * 0.52 - 14;

        // Sparkling mineral mica/quartz dust across sunlit limestone slabs
        if (grit > 0.948) {
          r += 24;
          g += 24;
          b += 22;
        }

        // Soft mossy seams blending warm travertine mortar with velvety emerald-sage moss
        const mortarR = 160 * (1 - mossPatch * 0.74) + 88 * (mossPatch * 0.74) + (grit - 0.5) * 14;
        const mortarG =
          148 * (1 - mossPatch * 0.74) + 166 * (mossPatch * 0.74) + (pores - 0.5) * 14;
        const mortarB = 122 * (1 - mossPatch * 0.74) + 86 * (mossPatch * 0.74) + (grit - 0.5) * 10;

        const mossCreep = (1 - smoothstep(0.07, 0.175, edgeGap)) * mossPatch * 0.28;
        const seamBlend = Math.min(1, mortar + mossCreep);

        r = r * (1 - seamBlend) + mortarR * seamBlend;
        g = g * (1 - seamBlend) + mortarG * seamBlend;
        b = b * (1 - seamBlend) + mortarB * seamBlend;

        const idx = (y * dim + x) * 4;
        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Sparkling mineral dust flecks, cream aggregate & subtle mossy crevice specks
    const rng = createSeededRng(3697);
    for (let i = 0; i < 520; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const rx = 0.8 + rng.next() * 2.0;
      const ry = rx * (0.55 + rng.next() * 0.45);
      const rot = rng.next() * Math.PI;
      const roll = rng.next();

      drawSeamless(dim, px, py, 6, (ox, oy) => {
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(rot);
        if (roll > 0.64) {
          ctx.fillStyle = 'rgba(255, 252, 240, 0.42)';
        } else if (roll > 0.24) {
          ctx.fillStyle = 'rgba(196, 178, 146, 0.24)';
        } else {
          ctx.fillStyle = 'rgba(98, 176, 98, 0.26)';
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * Shared 512x512 seamless terrain micro-normal map (Sobel) + matching detail bump map.
 */
function createSharedMicroReliefMaps(): {
  microNormalMap: CanvasTexture;
  bumpMap: CanvasTexture;
} {
  const dim = 512;
  const heightField = new Float32Array(dim * dim);
  const bump = makeCanvas(dim);

  if (bump.ctx) {
    const bImg = bump.ctx.createImageData(dim, dim);
    const bData = bImg.data;
    const invDim = 1 / dim;

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;
        const nMacro = periodicFbm2D(u, v, 8, 3, 4111);
        const nMed = periodicFbm2D(u, v, 24, 3, 4217);
        const nFine = periodicNoise2D(u, v, 64, 4327);
        const grain = hashInt2D(x, y, 4441);

        const h = nMacro * 0.34 + nMed * 0.34 + nFine * 0.2 + grain * 0.12;
        heightField[y * dim + x] = h;

        const val = clampByte(h * 255);
        const idx = (y * dim + x) * 4;
        bData[idx] = val;
        bData[idx + 1] = val;
        bData[idx + 2] = val;
        bData[idx + 3] = 255;
      }
    }
    bump.ctx.putImageData(bImg, 0, 0);
  }

  return {
    microNormalMap: createSobelNormalTexture(heightField, dim, 2.2, 8),
    bumpMap: finalizeTexture(bump.canvas, false, true, 8),
  };
}

/**
 * 512x512 seamless dual-frequency tangent-space rippling water Sobel normal map
 * for photorealistic sunlit reflections on lagoon water & glacial ice.
 */
function createWaterNormalTexture(): CanvasTexture {
  const dim = 512;
  const heightField = new Float32Array(dim * dim);

  if (typeof document !== 'undefined') {
    const invDim = 1 / dim;
    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;

        // Organic domain-warped water swells + multi-octave capillary turbulence (zero regular grid hatch)
        const warpA = periodicFbm2D(u, v, 4, 3, 5107) * 0.95;
        const warpB = periodicFbm2D(u + 0.43, v + 0.29, 6, 2, 5171) * 0.55;
        const swell1 = Math.sin((u * 3 + v * 2 + warpA) * Math.PI * 2);
        const swell2 = Math.sin((u * -2 + v * 4 - warpB) * Math.PI * 2);
        const swell3 = Math.cos((u * 4 - v * 3 + warpA * 0.7) * Math.PI * 2);

        const capFbmA = periodicFbm2D(u + warpB * 0.12, v - warpA * 0.08, 10, 3, 5227) * 2 - 1;
        const capFbmB = periodicFbm2D(u - warpA * 0.1, v + warpB * 0.14, 20, 2, 5309) * 2 - 1;

        const h =
          0.5 +
          (swell1 * 0.24 + swell2 * 0.2 + swell3 * 0.16 + capFbmA * 0.26 + capFbmB * 0.14) * 0.48;
        heightField[y * dim + x] = h;
      }
    }
  }

  return createSobelNormalTexture(heightField, dim, 2.5, 8);
}

/**
 * 512x512 seamless radiant Caribbean turquoise-sapphire lagoon water texture
 * with dual-layer luminous caustic filigree.
 */
function createLagoonWaterTexture(theme: VisualTheme): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);
  const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';

  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const invDim = 1 / dim;

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;
        const n1 = periodicFbm2D(u, v, 6, 3, 811);
        const n2 = periodicFbm2D(u + 0.17, v + 0.31, 10, 2, 919);
        const n3 = periodicFbm2D(u + 0.43, v - 0.22, 16, 2, 997);

        // Dual-frequency organic caustic light web
        const waveA = Math.sin((u * 6 + n1 * 1.45) * Math.PI * 2);
        const waveB = Math.cos((v * 6 - n2 * 1.45) * Math.PI * 2);
        const causticPrimary = Math.pow(Math.max(0, 1 - Math.abs(waveA + waveB) * 0.72), 3.0);

        const waveC = Math.sin(((u + v) * 5 + n2 * 1.2) * Math.PI * 2);
        const waveD = Math.cos(((u - v) * 5 - n3 * 1.15) * Math.PI * 2);
        const causticFiligree = Math.pow(Math.max(0, 1 - Math.abs(waveC + waveD) * 0.78), 3.4);

        const caustic = Math.min(1.25, causticPrimary * 0.78 + causticFiligree * 0.56);
        const knotSparkle = Math.pow(causticPrimary * causticFiligree, 1.3) * 1.25;

        const baseR = isDark ? 16 : 16;
        const baseG = isDark ? 132 : 166;
        const baseB = isDark ? 196 : 206;
        const depthSwirl = (n1 - 0.5) * 24;
        const shimmer = caustic * (isDark ? 88 : 96) + knotSparkle * 78 + (n2 - 0.5) * 14;

        const idx = (y * dim + x) * 4;
        data[idx] = clampByte(baseR + depthSwirl * 0.3 + shimmer * 0.78);
        data[idx + 1] = clampByte(baseG + depthSwirl * 0.5 + shimmer * 0.94);
        data[idx + 2] = clampByte(baseB + depthSwirl * 0.4 + shimmer * 0.9);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * 512x512 seamless frothy lacy pearlescent sea-foam overlay for lagoon shoreline waves.
 */
function createLagoonFoamTexture(): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);

  if (ctx) {
    ctx.clearRect(0, 0, dim, dim);
    const rng = createSeededRng(4281);

    for (let i = 0; i < 540; i++) {
      const x = rng.next() * dim;
      const y = rng.next() * dim;
      const r = 3.2 + rng.next() * 13.5;
      const alpha = 0.16 + rng.next() * 0.28;

      drawSeamless(dim, x, y, r + 4, (ox, oy) => {
        const g = ctx.createRadialGradient(ox, oy, 0, ox, oy, r);
        g.addColorStop(0, `rgba(255, 255, 255, ${alpha})`);
        g.addColorStop(0.55, `rgba(216, 252, 255, ${alpha * 0.58})`);
        g.addColorStop(1, 'rgba(196, 248, 255, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ox, oy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // Crisp lacy sea-foam bubble rings along shoreline surf
    for (let i = 0; i < 190; i++) {
      const x = rng.next() * dim;
      const y = rng.next() * dim;
      const r = 2.4 + rng.next() * 7.5;
      const alpha = 0.2 + rng.next() * 0.26;
      drawSeamless(dim, x, y, r + 3, (ox, oy) => {
        ctx.strokeStyle = `rgba(255, 255, 255, ${alpha})`;
        ctx.lineWidth = 1.05;
        ctx.beginPath();
        ctx.arc(ox, oy, r, 0, Math.PI * 2);
        ctx.stroke();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 4);
}

/**
 * 512x512 seamless radiant crystalline sapphire-aqua glacier mirror ice texture
 * with luminous frost filigree, hairline prism veins & diamond crystal flecks.
 */
function createIceSheetTexture(theme: VisualTheme): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);
  const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';

  if (ctx) {
    const img = ctx.createImageData(dim, dim);
    const data = img.data;
    const invDim = 1 / dim;

    for (let y = 0; y < dim; y++) {
      const v = y * invDim;
      for (let x = 0; x < dim; x++) {
        const u = x * invDim;
        const n1 = periodicFbm2D(u, v, 6, 3, 1201);
        const n2 = periodicNoise2D(u, v, 20, 1303);
        const n3 = periodicNoise2D(u, v, 52, 1409);
        const glint = hashInt2D(x, y, 1487);

        // Luminous underwater glacial caustic ribbons trapped inside clear blue ice
        const wA = Math.sin((u * 5 + n1 * 1.15) * Math.PI * 2);
        const wB = Math.cos((v * 5 - n2 * 0.9) * Math.PI * 2);
        const prismWeb = Math.pow(Math.max(0, 1 - Math.abs(wA + wB) * 0.8), 3.2);

        const frost = n1 * 0.48 + n2 * 0.3 + n3 * 0.22;
        const idx = (y * dim + x) * 4;

        let r: number;
        let g: number;
        let b: number;
        if (isDark) {
          r = 68 + frost * 82 + prismWeb * 56;
          g = 136 + frost * 68 + prismWeb * 50;
          b = 198 + frost * 36 + prismWeb * 28;
        } else {
          r = 96 + frost * 78 + prismWeb * 52;
          g = 166 + frost * 54 + prismWeb * 40;
          b = 214 + frost * 30 + prismWeb * 20;
        }

        if (glint > 0.962) {
          r = 250;
          g = 253;
          b = 255;
        }

        data[idx] = clampByte(r);
        data[idx + 1] = clampByte(g);
        data[idx + 2] = clampByte(b);
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Delicate luminous frost filigree fracture veins & feathery ice-crystal branches
    const rng = createSeededRng(9817);
    ctx.lineCap = 'round';
    for (let i = 0; i < 84; i++) {
      const x0 = rng.next() * dim;
      const y0 = rng.next() * dim;
      const ang = rng.next() * Math.PI * 2;
      const len = 24 + rng.next() * 76;
      const midAng = ang + (rng.next() - 0.5) * 0.5;
      const xm = x0 + Math.cos(midAng) * (len * 0.5);
      const ym = y0 + Math.sin(midAng) * (len * 0.5);
      const x1 = x0 + Math.cos(ang) * len;
      const y1 = y0 + Math.sin(ang) * len;
      const branchAng = midAng + (i % 2 === 0 ? 0.62 : -0.62);
      const branchLen = len * 0.32;
      const xb = xm + Math.cos(branchAng) * branchLen;
      const yb = ym + Math.sin(branchAng) * branchLen;

      drawSeamless(dim, x0, y0, len + 6, (ox, oy) => {
        const dx = ox - x0;
        const dy = oy - y0;
        ctx.strokeStyle = isDark ? 'rgba(218, 248, 255, 0.48)' : 'rgba(255, 255, 255, 0.72)';
        ctx.lineWidth = 0.95 + (i % 3) * 0.4;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(xm + dx, ym + dy);
        ctx.lineTo(x1 + dx, y1 + dy);
        ctx.moveTo(xm + dx, ym + dy);
        ctx.lineTo(xb + dx, yb + dy);
        ctx.stroke();
      });
    }

    // Fine crystalline frost star-sparkles
    for (let i = 0; i < 120; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const rad = 1.6 + rng.next() * 2.4;
      drawSeamless(dim, px, py, 6, (ox, oy) => {
        ctx.strokeStyle = isDark ? 'rgba(220, 250, 255, 0.56)' : 'rgba(255, 255, 255, 0.76)';
        ctx.lineWidth = 0.9;
        ctx.beginPath();
        ctx.moveTo(ox - rad, oy);
        ctx.lineTo(ox + rad, oy);
        ctx.moveTo(ox, oy - rad);
        ctx.lineTo(ox, oy + rad);
        ctx.stroke();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * 512x512 seamless luminous fallen sakura cherry-blossom petal carpet overlay.
 */
function createSakuraPetalTexture(theme: VisualTheme): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);
  const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';

  if (ctx) {
    ctx.clearRect(0, 0, dim, dim);
    const rng = createSeededRng(5521);
    const petalColors = isDark
      ? [
          'rgba(248, 170, 214, 0.86)',
          'rgba(255, 206, 232, 0.82)',
          'rgba(228, 138, 192, 0.78)',
          'rgba(255, 234, 246, 0.76)',
        ]
      : [
          'rgba(255, 178, 214, 0.92)',
          'rgba(255, 212, 234, 0.90)',
          'rgba(248, 146, 192, 0.84)',
          'rgba(255, 246, 252, 0.88)',
        ];

    for (let i = 0; i < 38; i++) {
      const cx = rng.next() * dim;
      const cy = rng.next() * dim;
      const rad = 22 + rng.next() * 34;
      drawSeamless(dim, cx, cy, rad + 4, (ox, oy) => {
        const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, rad);
        g.addColorStop(0, isDark ? 'rgba(232, 148, 196, 0.24)' : 'rgba(255, 198, 224, 0.30)');
        g.addColorStop(1, 'rgba(255, 198, 224, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ox, oy, rad, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    for (let i = 0; i < 720; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const size = 2.4 + rng.next() * 3.8;
      const rot = rng.next() * Math.PI * 2;
      const color = petalColors[i % petalColors.length]!;

      drawSeamless(dim, px, py, size * 2 + 2, (ox, oy) => {
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(rot);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(0, -size);
        ctx.quadraticCurveTo(size * 0.78, -size * 0.2, 0, size);
        ctx.quadraticCurveTo(-size * 0.78, -size * 0.2, 0, -size);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 4);
}

/**
 * 512x512 seamless enchanted emerald-teal woodland moss & glowing forest-dew texture.
 */
function createWoodlandMossTexture(theme: VisualTheme): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);
  const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';

  if (ctx) {
    ctx.clearRect(0, 0, dim, dim);
    const rng = createSeededRng(3347);

    for (let i = 0; i < 105; i++) {
      const cx = rng.next() * dim;
      const cy = rng.next() * dim;
      const r = 14 + rng.next() * 28;
      const c = isDark ? 'rgba(32, 152, 118, 0.38)' : 'rgba(42, 168, 122, 0.42)';
      drawSeamless(dim, cx, cy, r + 4, (ox, oy) => {
        const g = ctx.createRadialGradient(ox, oy, 2, ox, oy, r);
        g.addColorStop(0, c);
        g.addColorStop(1, 'rgba(42, 168, 122, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(ox, oy, r, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    for (let i = 0; i < 480; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const rx = 2.0 + rng.next() * 3.4;
      const ry = rx * 0.58;
      const rot = rng.next() * Math.PI * 2;
      const kind = i % 5;

      drawSeamless(dim, px, py, 10, (ox, oy) => {
        ctx.save();
        ctx.translate(ox, oy);
        ctx.rotate(rot);
        if (kind === 0) {
          // Luminous bioluminescent mint-gold fairy dew spore fleck
          ctx.fillStyle = isDark ? 'rgba(136, 255, 214, 0.52)' : 'rgba(176, 255, 212, 0.56)';
        } else if (kind < 3) {
          ctx.fillStyle = isDark ? 'rgba(46, 186, 144, 0.46)' : 'rgba(66, 206, 148, 0.48)';
        } else {
          ctx.fillStyle = isDark ? 'rgba(28, 134, 104, 0.42)' : 'rgba(44, 156, 108, 0.44)';
        }
        ctx.beginPath();
        ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      });
    }
  }

  return finalizeTexture(canvas, true, true, 4);
}

/**
 * 512x512 seamless sunlit white-gold marble & storybook limestone courtyard masonry texture.
 */
function createCourtyardStoneTexture(theme: VisualTheme): CanvasTexture {
  const dim = 512;
  const { canvas, ctx } = makeCanvas(dim);
  const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';

  if (ctx) {
    ctx.fillStyle = isDark ? '#54648c' : '#dfd2b6';
    ctx.fillRect(0, 0, dim, dim);

    const rng = createSeededRng(2089);
    const rows = 8;
    const cols = 4;
    const rowH = dim / rows;
    const colW = dim / cols;

    for (let r = 0; r < rows; r++) {
      const xOffset = (r % 2) * (colW * 0.5);
      for (let c = -1; c <= cols; c++) {
        const sx = c * colW + xOffset;
        const sy = r * rowH;
        const tone = rng.next();
        const shade = Math.round((tone - 0.5) * 14);

        if (isDark) {
          ctx.fillStyle = `rgb(${94 + shade}, ${108 + shade}, ${146 + shade})`;
        } else if (theme === 'candy_island') {
          ctx.fillStyle = `rgb(${214 + shade * 0.6}, ${196 + shade * 0.6}, ${192 + shade * 0.6})`;
        } else {
          ctx.fillStyle = `rgb(${206 + shade * 0.6}, ${194 + shade * 0.6}, ${168 + shade * 0.7})`;
        }
        ctx.fillRect(sx + 2, sy + 2, colW - 4, rowH - 4);

        // Gleaming white-gold chiseled bevel highlight
        ctx.strokeStyle = isDark ? 'rgba(186, 208, 248, 0.24)' : 'rgba(248, 240, 214, 0.44)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(sx + 3, sy + 3, colW - 6, rowH - 6);
      }
    }

    // Subtle sunlit golden mineral dust & marble veining speckles
    for (let i = 0; i < 720; i++) {
      const px = rng.next() * dim;
      const py = rng.next() * dim;
      const rad = 0.7 + rng.next() * 1.6;
      ctx.fillStyle =
        i % 3 === 0
          ? isDark
            ? 'rgba(218, 234, 255, 0.16)'
            : 'rgba(255, 240, 194, 0.30)'
          : i % 3 === 1
            ? isDark
              ? 'rgba(156, 174, 218, 0.14)'
              : 'rgba(194, 178, 146, 0.18)'
            : 'rgba(255, 254, 248, 0.28)';
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  return finalizeTexture(canvas, true, true, 8);
}

/**
 * Create the complete deterministic procedural terrain texture set for `theme`.
 * Safe in headless Node/Vitest when `document` is absent; call `.dispose()` on cleanup.
 */
export function createTerrainTextureSet(theme: VisualTheme): TerrainTextureSet {
  const grassMap = createGrassTexture();
  const sandLoamMap = createSandLoamTexture();
  const snowIceMap = createSnowIceTexture();
  const stoneSlateMap = createStoneSlateTexture();
  const { microNormalMap, bumpMap } = createSharedMicroReliefMaps();
  const waterNormalMap = createWaterNormalTexture();
  const lagoonWaterMap = createLagoonWaterTexture(theme);
  const lagoonFoamMap = createLagoonFoamTexture();
  const iceSheetMap = createIceSheetTexture(theme);
  const sakuraPetalMap = createSakuraPetalTexture(theme);
  const woodlandMossMap = createWoodlandMossTexture(theme);
  const courtyardStoneMap = createCourtyardStoneTexture(theme);

  return {
    grassMap,
    sandLoamMap,
    snowIceMap,
    stoneSlateMap,
    microNormalMap,
    bumpMap,
    waterNormalMap,
    lagoonWaterMap,
    lagoonFoamMap,
    iceSheetMap,
    sakuraPetalMap,
    woodlandMossMap,
    courtyardStoneMap,
    dispose(): void {
      grassMap.dispose();
      sandLoamMap.dispose();
      snowIceMap.dispose();
      stoneSlateMap.dispose();
      microNormalMap.dispose();
      bumpMap.dispose();
      waterNormalMap.dispose();
      lagoonWaterMap.dispose();
      lagoonFoamMap.dispose();
      iceSheetMap.dispose();
      sakuraPetalMap.dispose();
      woodlandMossMap.dispose();
      courtyardStoneMap.dispose();
    },
  };
}
