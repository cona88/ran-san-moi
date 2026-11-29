/**
 * Photorealistic Botanical Biome Prop Archetypes (`20` species & geological props).
 *
 * Every prop splits cleanly into:
 * - `solidGeo`: opaque UV-mapped bark / weathered rock / crystal / timber geometry
 *   (casts & receives real-time soft sun shadows, zero fake flat ground discs)
 * - `foliageGeo`: alpha-tested curved botanical leaf-sprig, evergreen needle bough,
 *   5-petal sakura blossom, arched pinnate palm frond, fern, and meadow grass cards
 *   with spherical outward+upward canopy normals & interior AO shading.
 *
 * 100% deterministic (zero `Math.random()`), zero external assets,
 * safe in headless Node/Vitest when `document` is undefined, and full texture disposal.
 */
import {
  BoxGeometry,
  CanvasTexture,
  ClampToEdgeWrapping,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Matrix4,
  NoColorSpace,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  RepeatWrapping,
  SphereGeometry,
  SRGBColorSpace,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type BiomePropKind =
  | 'broadleaf_oak'
  | 'royal_cypress'
  | 'rainforest_buttress_tree'
  | 'mossy_log_mushrooms'
  | 'rainforest_fern'
  | 'weeping_sakura'
  | 'bamboo_grove'
  | 'stone_lantern'
  | 'snow_spruce'
  | 'glacial_crag'
  | 'coconut_palm'
  | 'coastal_coral_rock'
  | 'orchard_tree'
  | 'candy_orchard_spire'
  | 'windswept_pine'
  | 'celestial_monolith'
  | 'rock_outcrop'
  | 'grass_wildflower_tuft'
  | 'river_reed_tuft'
  | 'rolling_hillock';

export type SolidSurfaceKind = 'bark' | 'rock' | 'crystal';

export type FoliageTextureKind =
  'broadleaf' | 'pine' | 'snowPine' | 'sakura' | 'palm' | 'grassFern';

export interface BiomePropArchetype {
  readonly kind: BiomePropKind;
  readonly solidGeo: BufferGeometry | null;
  readonly solidKind: SolidSurfaceKind;
  readonly foliageGeo: BufferGeometry | null;
  readonly foliageKind: FoliageTextureKind | null;
  readonly isCrystalline: boolean;
  readonly isGroundCover: boolean;
  readonly baseHeight: number;
}

export interface BiomePropTextures {
  readonly barkMap: CanvasTexture | null;
  readonly barkBumpMap: CanvasTexture | null;
  readonly rockMap: CanvasTexture | null;
  readonly rockBumpMap: CanvasTexture | null;
  readonly broadleafLeafMap: CanvasTexture | null;
  readonly pineNeedleMap: CanvasTexture | null;
  readonly snowPineNeedleMap: CanvasTexture | null;
  readonly sakuraBlossomMap: CanvasTexture | null;
  readonly palmFrondMap: CanvasTexture | null;
  readonly grassFernMap: CanvasTexture | null;
}

// ---------------------------------------------------------------------------
// Deterministic Noise & Seeded PRNG (zero Math.random())
// ---------------------------------------------------------------------------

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

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Seamless tileable 2D value noise with integer period `period`. */
function tileNoise2D(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const fx = x - xi;
  const fy = y - yi;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2D(x0, y0, seed);
  const b = hash2D(x1, y0, seed);
  const c = hash2D(x0, y1, seed);
  const d = hash2D(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tileFbm2D(
  u: number,
  v: number,
  baseFreqX: number,
  baseFreqY: number,
  octaves: number,
  seed: number,
): number {
  let sum = 0;
  let norm = 0;
  let amp = 0.5;
  let mul = 1;
  for (let i = 0; i < octaves; i++) {
    const px = Math.max(2, Math.round(baseFreqX * mul));
    const py = Math.max(2, Math.round(baseFreqY * mul));
    sum += tileNoise2D(u * px, v * py, Math.max(px, py), seed + i * 53) * amp;
    norm += amp;
    mul *= 2;
    amp *= 0.5;
  }
  return norm > 0 ? sum / norm : 0.5;
}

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

function makeTexture(canvas: HTMLCanvasElement, repeat: boolean, isDataMap = false): CanvasTexture {
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = isDataMap ? NoColorSpace : SRGBColorSpace;
  tex.wrapS = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.wrapT = repeat ? RepeatWrapping : ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

// ---------------------------------------------------------------------------
// Cached 512x512 Procedural Canvas2D Botanical & Geological Textures
// ---------------------------------------------------------------------------

let cachedTextures: BiomePropTextures | null = null;

function paintBarkMaps(): { map: CanvasTexture | null; bumpMap: CanvasTexture | null } {
  const size = 512;
  const colorTarget = createCanvas2D(size);
  const bumpTarget = createCanvas2D(size);
  if (!colorTarget || !bumpTarget) return { map: null, bumpMap: null };

  const colImg = colorTarget.ctx.createImageData(size, size);
  const bmpImg = bumpTarget.ctx.createImageData(size, size);
  const cd = colImg.data;
  const bd = bmpImg.data;

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;

      // Vertical bark ridge distortion + horizontal palm/cherry lenticel rings
      const warp = tileFbm2D(u, v, 4, 4, 3, 17) - 0.5;
      const ridgeA = tileFbm2D(u + warp * 0.08, v * 0.5, 16, 4, 4, 71);
      const ridgeB = Math.abs(
        Math.sin((u * 14 + warp * 2.2) * Math.PI * 2 + Math.sin(v * Math.PI * 4) * 0.6),
      );
      const fissure = Math.pow(clamp01(ridgeA * 0.62 + ridgeB * 0.38), 1.45);
      const horizontalRing = 0.5 + 0.5 * Math.sin(v * Math.PI * 2 * 12 + warp * 1.4);
      const microGrain = tileFbm2D(u, v, 32, 16, 3, 193);

      const height = clamp01(fissure * 0.72 + microGrain * 0.18 + horizontalRing * 0.1);

      // Neutral-warm high-luminance bark albedo so vertex colors cleanly tint oak/sakura/palm/pine
      const lum = 0.48 + height * 0.5;
      const idx = (py * size + px) * 4;
      cd[idx] = Math.round(clamp01(lum * 1.03) * 255);
      cd[idx + 1] = Math.round(clamp01(lum * 0.96) * 255);
      cd[idx + 2] = Math.round(clamp01(lum * 0.88) * 255);
      cd[idx + 3] = 255;

      const bv = Math.round(height * 255);
      bd[idx] = bv;
      bd[idx + 1] = bv;
      bd[idx + 2] = bv;
      bd[idx + 3] = 255;
    }
  }

  colorTarget.ctx.putImageData(colImg, 0, 0);
  bumpTarget.ctx.putImageData(bmpImg, 0, 0);
  return {
    map: makeTexture(colorTarget.canvas, true, false),
    bumpMap: makeTexture(bumpTarget.canvas, true, true),
  };
}

function paintRockMaps(): { map: CanvasTexture | null; bumpMap: CanvasTexture | null } {
  const size = 512;
  const colorTarget = createCanvas2D(size);
  const bumpTarget = createCanvas2D(size);
  if (!colorTarget || !bumpTarget) return { map: null, bumpMap: null };

  const colImg = colorTarget.ctx.createImageData(size, size);
  const bmpImg = bumpTarget.ctx.createImageData(size, size);
  const cd = colImg.data;
  const bd = bmpImg.data;

  for (let py = 0; py < size; py++) {
    const v = py / size;
    for (let px = 0; px < size; px++) {
      const u = px / size;

      // Stratified cliff bedding + sharp diagonal fractures + crystalline mineral speckles
      const warpX = tileFbm2D(u, v, 4, 4, 3, 307) - 0.5;
      const warpY = tileFbm2D(u, v, 4, 4, 3, 409) - 0.5;
      const strata = 0.5 + 0.5 * Math.sin((v * 8 + warpY * 1.3 + u * 1.0) * Math.PI * 2);
      const ridge =
        1 - Math.abs(tileFbm2D(u + warpX * 0.08, v + warpY * 0.08, 8, 8, 4, 521) * 2 - 1);
      const crack = Math.pow(clamp01(ridge), 2.4);
      const mineral = tileFbm2D(u, v, 32, 32, 3, 643);
      const speckle = mineral > 0.72 ? 0.12 : mineral < 0.28 ? -0.1 : 0;

      const height = clamp01(strata * 0.34 + crack * 0.44 + mineral * 0.22);
      const creviceDark = 0.52 + height * 0.46 + speckle;

      const idx = (py * size + px) * 4;
      cd[idx] = Math.round(clamp01(creviceDark * 0.99) * 255);
      cd[idx + 1] = Math.round(clamp01(creviceDark * 1.0) * 255);
      cd[idx + 2] = Math.round(clamp01(creviceDark * 1.01) * 255);
      cd[idx + 3] = 255;

      const bv = Math.round(height * 255);
      bd[idx] = bv;
      bd[idx + 1] = bv;
      bd[idx + 2] = bv;
      bd[idx + 3] = 255;
    }
  }

  colorTarget.ctx.putImageData(colImg, 0, 0);
  bumpTarget.ctx.putImageData(bmpImg, 0, 0);
  return {
    map: makeTexture(colorTarget.canvas, true, false),
    bumpMap: makeTexture(bumpTarget.canvas, true, true),
  };
}

/** Paint a single detailed serrated broadleaf leaf with midrib & lateral veins. */
function drawBroadleaf(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  len: number,
  wid: number,
  angle: number,
  fillBase: string,
  fillTip: string,
  veinStroke: string,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angle);

  const grad = ctx.createLinearGradient(0, 0, len, 0);
  grad.addColorStop(0, fillBase);
  grad.addColorStop(1, fillTip);
  ctx.fillStyle = grad;

  // Lobed/serrated organic oak-maple leaf silhouette
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(len * 0.18, -wid * 0.48, len * 0.34, -wid * 0.82, len * 0.48, -wid * 0.52);
  ctx.bezierCurveTo(len * 0.62, -wid * 0.92, len * 0.82, -wid * 0.62, len, 0);
  ctx.bezierCurveTo(len * 0.82, wid * 0.62, len * 0.62, wid * 0.92, len * 0.48, wid * 0.52);
  ctx.bezierCurveTo(len * 0.34, wid * 0.82, len * 0.18, wid * 0.48, 0, 0);
  ctx.closePath();
  ctx.fill();

  // Crisp midrib + 3 pairs of delicate veins
  ctx.strokeStyle = veinStroke;
  ctx.lineWidth = Math.max(1.0, wid * 0.075);
  ctx.beginPath();
  ctx.moveTo(len * 0.04, 0);
  ctx.lineTo(len * 0.9, 0);
  for (let v = 1; v <= 3; v++) {
    const vx = len * (0.2 + v * 0.2);
    const span = wid * (0.48 - v * 0.08);
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + len * 0.12, -span);
    ctx.moveTo(vx, 0);
    ctx.lineTo(vx + len * 0.12, span);
  }
  ctx.stroke();

  ctx.restore();
}

/**
 * 1. `broadleafLeafMap`: Overlapping serrated oak/rainforest/orchard leaf cluster on woody twigs.
 * Uses delicately luminous botanical shading so per-species vertex colors tint cleanly to
 * oak green, deep emerald rainforest, Mediterranean cypress, OR golden-apricot autumn orchard!
 */
function paintBroadleafLeafTexture(): CanvasTexture | null {
  const size = 512;
  const target = createCanvas2D(size);
  if (!target) return null;
  const { canvas, ctx } = target;
  const rng = createSeededRng(0x1eaf001);

  ctx.clearRect(0, 0, size, size);

  // Branching woody core twigs radiating inside a safe organic margin
  const twigs: readonly { x0: number; y0: number; x1: number; y1: number; w: number }[] = [
    { x0: 256, y0: 458, x1: 256, y1: 118, w: 7 },
    { x0: 256, y0: 365, x1: 126, y1: 268, w: 5 },
    { x0: 256, y0: 345, x1: 386, y1: 254, w: 5 },
    { x0: 256, y0: 262, x1: 132, y1: 158, w: 4.5 },
    { x0: 256, y0: 252, x1: 382, y1: 152, w: 4.5 },
    { x0: 256, y0: 185, x1: 192, y1: 96, w: 3.5 },
    { x0: 256, y0: 182, x1: 324, y1: 98, w: 3.5 },
  ];

  // Back layer: rich shadowed interior fine oak/maple leaves
  for (let i = 0; i < 110; i++) {
    const twig = twigs[i % twigs.length]!;
    const t = 0.12 + rng.next() * 0.88;
    const bx = twig.x0 + (twig.x1 - twig.x0) * t + (rng.next() - 0.5) * 64;
    const by = twig.y0 + (twig.y1 - twig.y0) * t + (rng.next() - 0.5) * 58;
    const distFromCenter = Math.hypot(bx - 256, by - 256);
    if (distFromCenter > 206) continue;
    const outAngle = Math.atan2(by - 275, bx - 256) + (rng.next() - 0.5) * 1.35;
    const len = 26 + rng.next() * 22;
    const wid = len * (0.42 + rng.next() * 0.15);
    drawBroadleaf(
      ctx,
      bx,
      by,
      len,
      wid,
      outAngle,
      'rgba(98, 112, 88, 0.98)',
      'rgba(142, 158, 128, 0.98)',
      'rgba(72, 86, 66, 0.55)',
    );
  }

  // Draw twigs peeking naturally between back and front leaves
  ctx.strokeStyle = '#5c4b3a';
  ctx.lineCap = 'round';
  for (const tw of twigs) {
    ctx.lineWidth = tw.w;
    ctx.beginPath();
    ctx.moveTo(tw.x0, tw.y0);
    ctx.quadraticCurveTo((tw.x0 + tw.x1) * 0.5 + 8, (tw.y0 + tw.y1) * 0.5 - 6, tw.x1, tw.y1);
    ctx.stroke();
  }

  // Mid & sunlit outer layer: ~150 fine crisp overlapping botanical leaves with sunlit highlights
  for (let i = 0; i < 152; i++) {
    const twig = twigs[i % twigs.length]!;
    const t = 0.15 + rng.next() * 0.85;
    const bx = twig.x0 + (twig.x1 - twig.x0) * t + (rng.next() - 0.5) * 76;
    const by = twig.y0 + (twig.y1 - twig.y0) * t + (rng.next() - 0.5) * 68;
    const distFromCenter = Math.hypot(bx - 256, by - 256);
    if (distFromCenter > 212) continue;
    const outAngle = Math.atan2(by - 280, bx - 256) + (rng.next() - 0.5) * 1.15;
    const len = 24 + rng.next() * 24;
    const wid = len * (0.4 + rng.next() * 0.15);
    const sunlit = clamp01(1 - by / 430 + (rng.next() - 0.5) * 0.35);
    const bVal = Math.round(154 + sunlit * 50);
    const tVal = Math.round(200 + sunlit * 52);
    drawBroadleaf(
      ctx,
      bx,
      by,
      len,
      wid,
      outAngle,
      `rgba(${bVal - 6}, ${bVal + 10}, ${bVal - 14}, 1.0)`,
      `rgba(${tVal - 2}, ${Math.min(255, tVal + 6)}, ${tVal - 14}, 1.0)`,
      `rgba(${Math.min(255, tVal + 18)}, ${Math.min(255, tVal + 20)}, ${tVal}, 0.5)`,
    );
  }

  return makeTexture(canvas, false, false);
}

/**
 * 2 & 3. `pineNeedleMap` & `snowPineNeedleMap`: Feathery conifer bough spray with
 * hundreds of sharp individual needles (plus optional drifted alpine snow clumps).
 */
function paintPineNeedleTexture(snowy: boolean): CanvasTexture | null {
  const size = 512;
  const target = createCanvas2D(size);
  if (!target) return null;
  const { canvas, ctx } = target;
  const rng = createSeededRng(snowy ? 0x540791e : 0x91ae002);

  ctx.clearRect(0, 0, size, size);

  // Fanning conifer bough shoots emanating from base (256, 468) toward feathery tip (256, 48)
  const shoots: readonly { x0: number; y0: number; x1: number; y1: number; spread: number }[] = [
    { x0: 256, y0: 468, x1: 256, y1: 68, spread: 42 },
    { x0: 256, y0: 405, x1: 108, y1: 292, spread: 36 },
    { x0: 256, y0: 405, x1: 404, y1: 292, spread: 36 },
    { x0: 256, y0: 325, x1: 96, y1: 202, spread: 34 },
    { x0: 256, y0: 325, x1: 416, y1: 202, spread: 34 },
    { x0: 256, y0: 245, x1: 124, y1: 132, spread: 30 },
    { x0: 256, y0: 245, x1: 388, y1: 132, spread: 30 },
    { x0: 256, y0: 175, x1: 178, y1: 86, spread: 24 },
    { x0: 256, y0: 175, x1: 334, y1: 86, spread: 24 },
    // Lower fan sub-twigs
    { x0: 190, y0: 356, x1: 94, y1: 352, spread: 26 },
    { x0: 322, y0: 356, x1: 418, y1: 352, spread: 26 },
  ];

  // Draw woody conifer branch spines
  ctx.strokeStyle = '#3f2a1d';
  ctx.lineCap = 'round';
  for (let s = 0; s < shoots.length; s++) {
    const sh = shoots[s]!;
    ctx.lineWidth = s === 0 ? 9 : 5;
    ctx.beginPath();
    ctx.moveTo(sh.x0, sh.y0);
    ctx.lineTo(sh.x1, sh.y1);
    ctx.stroke();
  }

  // Paint ~1,200 crisp individual pine needles radiating outward along every shoot!
  for (let pass = 0; pass < 2; pass++) {
    for (let s = 0; s < shoots.length; s++) {
      const sh = shoots[s]!;
      const dx = sh.x1 - sh.x0;
      const dy = sh.y1 - sh.y0;
      const dirA = Math.atan2(dy, dx);
      const count = s === 0 ? 120 : 62;
      for (let i = 0; i < count; i++) {
        const t = i / count;
        const bx = sh.x0 + dx * t + (rng.next() - 0.5) * 6;
        const by = sh.y0 + dy * t + (rng.next() - 0.5) * 6;
        const side = i % 2 === 0 ? 1 : -1;
        const needleAngle = dirA + side * (0.48 + rng.next() * 0.65);
        const taper = 1 - t * 0.42;
        const nLen = sh.spread * taper * (0.65 + rng.next() * 0.55);

        const ex = bx + Math.cos(needleAngle) * nLen;
        const ey = by + Math.sin(needleAngle) * nLen;

        if (pass === 0) {
          ctx.strokeStyle = snowy
            ? `rgb(${22 + Math.round(rng.next() * 14)}, ${56 + Math.round(rng.next() * 20)}, ${48 + Math.round(rng.next() * 18)})`
            : `rgb(${24 + Math.round(rng.next() * 18)}, ${62 + Math.round(rng.next() * 24)}, ${46 + Math.round(rng.next() * 18)})`;
          ctx.lineWidth = 3.2;
        } else {
          ctx.strokeStyle = snowy
            ? `rgb(${44 + Math.round(rng.next() * 24)}, ${98 + Math.round(rng.next() * 32)}, ${84 + Math.round(rng.next() * 28)})`
            : `rgb(${56 + Math.round(rng.next() * 30)}, ${118 + Math.round(rng.next() * 38)}, ${82 + Math.round(rng.next() * 26)})`;
          ctx.lineWidth = 2.1;
        }
        ctx.beginPath();
        ctx.moveTo(bx, by);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }
  }

  // For snow_spruce: natural drifted alpine snow pillows resting on the upper needle boughs
  if (snowy) {
    for (let s = 0; s < shoots.length; s++) {
      const sh = shoots[s]!;
      const clumps = s === 0 ? 10 : 6;
      for (let c = 0; c < clumps; c++) {
        const t = 0.14 + (c / clumps) * 0.78;
        const cx = sh.x0 + (sh.x1 - sh.x0) * t + (rng.next() - 0.5) * 20;
        const cy = sh.y0 + (sh.y1 - sh.y0) * t - 4 + (rng.next() - 0.5) * 14;
        const rx = (22 + rng.next() * 18) * (1 - t * 0.35);
        const ry = rx * (0.58 + rng.next() * 0.22);

        // Cool glacier-shadowed lower snow rim
        ctx.fillStyle = 'rgba(196, 224, 246, 0.94)';
        ctx.beginPath();
        ctx.ellipse(cx, cy + 3, rx, ry, (rng.next() - 0.5) * 0.5, 0, Math.PI * 2);
        ctx.fill();

        // Crisp sunlit pure alpine snow cap
        const grad = ctx.createRadialGradient(cx - rx * 0.2, cy - ry * 0.25, 2, cx, cy, rx);
        grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
        grad.addColorStop(0.7, 'rgba(238, 248, 255, 0.96)');
        grad.addColorStop(1, 'rgba(208, 232, 248, 0.0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 1, rx * 0.92, ry * 0.85, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  return makeTexture(canvas, false, false);
}

/** Paint a single delicate 5-petal sakura cherry blossom with notched petals & golden stamens. */
function drawSakuraFlower(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  rot: number,
  deepTint: boolean,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);

  for (let p = 0; p < 5; p++) {
    ctx.save();
    ctx.rotate((p / 5) * Math.PI * 2);
    const grad = ctx.createRadialGradient(0, 0, 1, 0, -radius * 0.65, radius);
    if (deepTint) {
      grad.addColorStop(0, '#e8689f');
      grad.addColorStop(0.45, '#ffb5d6');
      grad.addColorStop(1, '#fff0f7');
    } else {
      grad.addColorStop(0, '#f280b3');
      grad.addColorStop(0.5, '#ffd0e6');
      grad.addColorStop(1, '#ffffff');
    }
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      -radius * 0.5,
      -radius * 0.3,
      -radius * 0.48,
      -radius * 0.92,
      -radius * 0.1,
      -radius,
    );
    ctx.lineTo(0, -radius * 0.84); // authentic notched cherry petal tip!
    ctx.lineTo(radius * 0.1, -radius);
    ctx.bezierCurveTo(radius * 0.48, -radius * 0.92, radius * 0.5, -radius * 0.3, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Warm rose-gold center stamens
  ctx.fillStyle = '#e0487c';
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.18, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffe699';
  for (let s = 0; s < 5; s++) {
    const a = (s / 5) * Math.PI * 2 + 0.3;
    ctx.beginPath();
    ctx.arc(
      Math.cos(a) * radius * 0.24,
      Math.sin(a) * radius * 0.24,
      Math.max(1.2, radius * 0.07),
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  ctx.restore();
}

/** 4. `sakuraBlossomMap`: Airy dark-plum cherry branches bursting with 5-petal blossoms. */
function paintSakuraBlossomTexture(): CanvasTexture | null {
  const size = 512;
  const target = createCanvas2D(size);
  if (!target) return null;
  const { canvas, ctx } = target;
  const rng = createSeededRng(0x5a4a003);

  ctx.clearRect(0, 0, size, size);

  const branches: readonly { x0: number; y0: number; x1: number; y1: number; w: number }[] = [
    { x0: 256, y0: 465, x1: 248, y1: 96, w: 6.5 },
    { x0: 254, y0: 360, x1: 112, y1: 246, w: 4.5 },
    { x0: 254, y0: 332, x1: 396, y1: 224, w: 4.5 },
    { x0: 252, y0: 236, x1: 132, y1: 128, w: 3.5 },
    { x0: 250, y0: 224, x1: 382, y1: 124, w: 3.5 },
  ];

  // Shadowed back blossoms
  for (let i = 0; i < 42; i++) {
    const br = branches[i % branches.length]!;
    const t = 0.15 + rng.next() * 0.85;
    const bx = br.x0 + (br.x1 - br.x0) * t + (rng.next() - 0.5) * 68;
    const by = br.y0 + (br.y1 - br.y0) * t + (rng.next() - 0.5) * 62;
    if (Math.hypot(bx - 256, by - 256) > 205) continue;
    drawSakuraFlower(ctx, bx, by, 17 + rng.next() * 14, rng.next() * Math.PI * 2, true);
  }

  // Dark plum-brown delicate sakura twigs
  ctx.strokeStyle = '#3f2230';
  ctx.lineCap = 'round';
  for (const br of branches) {
    ctx.lineWidth = br.w;
    ctx.beginPath();
    ctx.moveTo(br.x0, br.y0);
    ctx.quadraticCurveTo((br.x0 + br.x1) * 0.5 - 10, (br.y0 + br.y1) * 0.5 + 8, br.x1, br.y1);
    ctx.stroke();
  }

  // Tiny fresh spring leaf tips & pink flower buds
  for (let i = 0; i < 22; i++) {
    const br = branches[i % branches.length]!;
    const t = 0.25 + rng.next() * 0.75;
    const bx = br.x0 + (br.x1 - br.x0) * t + (rng.next() - 0.5) * 56;
    const by = br.y0 + (br.y1 - br.y0) * t + (rng.next() - 0.5) * 52;
    if (Math.hypot(bx - 256, by - 256) > 200) continue;
    if (i % 3 === 0) {
      drawBroadleaf(ctx, bx, by, 26, 10, rng.next() * Math.PI * 2, '#629c4b', '#a8db72', '#c8f09c');
    } else {
      ctx.fillStyle = '#ea5c98';
      ctx.beginPath();
      ctx.ellipse(bx, by, 8, 5, rng.next() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Foreground airy bright 5-petal blossoms
  for (let i = 0; i < 66; i++) {
    const br = branches[i % branches.length]!;
    const t = 0.14 + rng.next() * 0.86;
    const bx = br.x0 + (br.x1 - br.x0) * t + (rng.next() - 0.5) * 76;
    const by = br.y0 + (br.y1 - br.y0) * t + (rng.next() - 0.5) * 68;
    if (Math.hypot(bx - 256, by - 256) > 210) continue;
    drawSakuraFlower(
      ctx,
      bx,
      by,
      16 + rng.next() * 16,
      rng.next() * Math.PI * 2,
      rng.next() < 0.35,
    );
  }

  return makeTexture(canvas, false, false);
}

/** 5. `palmFrondMap`: Feathered pinnate tropical coconut palm frond (stem at bottom -> tip at top). */
function paintPalmFrondTexture(): CanvasTexture | null {
  const size = 512;
  const target = createCanvas2D(size);
  if (!target) return null;
  const { canvas, ctx } = target;
  const rng = createSeededRng(0x9a10004);

  ctx.clearRect(0, 0, size, size);

  // Central tapered sunlit palm rachis (spine) from bottom (256, 496) to top (256, 20)
  const spineGrad = ctx.createLinearGradient(256, 496, 256, 20);
  spineGrad.addColorStop(0, '#6a7d34');
  spineGrad.addColorStop(0.5, '#9ec44a');
  spineGrad.addColorStop(1, '#c4e66a');
  ctx.fillStyle = spineGrad;
  ctx.beginPath();
  ctx.moveTo(249, 496);
  ctx.lineTo(263, 496);
  ctx.lineTo(258, 22);
  ctx.lineTo(254, 22);
  ctx.closePath();
  ctx.fill();

  // 34 pairs of slender feathered pinnate leaflets sweeping outward along both sides!
  const pairCount = 34;
  for (let i = 0; i < pairCount; i++) {
    const t = i / (pairCount - 1); // 0 = base, 1 = tip
    const y = 472 - t * 444;
    // Authentic lanceolate palm envelope: narrow base, broad middle, feathery tapering tip
    const env = Math.sin(Math.pow(t, 0.78) * Math.PI);
    const leafletLen = 36 + env * 195 + (rng.next() - 0.5) * 14;
    const baseW = 7.5 + env * 5.0;

    for (const side of [-1, 1]) {
      const tipX = 256 + side * leafletLen;
      const sweepY = y - (24 + (1 - env) * 18) - t * 22 + (rng.next() - 0.5) * 8;
      const ctrlX = 256 + side * leafletLen * 0.55;
      const ctrlY = y - 28 - t * 14;

      const grad = ctx.createLinearGradient(256, y, tipX, sweepY);
      const shade = 0.86 + rng.next() * 0.24;
      grad.addColorStop(
        0,
        `rgb(${Math.round(52 * shade)}, ${Math.round(134 * shade)}, ${Math.round(48 * shade)})`,
      );
      grad.addColorStop(
        0.55,
        `rgb(${Math.round(74 * shade)}, ${Math.round(166 * shade)}, ${Math.round(56 * shade)})`,
      );
      grad.addColorStop(
        1,
        `rgb(${Math.round(126 * shade)}, ${Math.round(202 * shade)}, ${Math.round(74 * shade)})`,
      );
      ctx.fillStyle = grad;

      ctx.beginPath();
      ctx.moveTo(256, y + baseW * 0.45);
      ctx.quadraticCurveTo(ctrlX, ctrlY + baseW * 0.55, tipX, sweepY);
      ctx.quadraticCurveTo(ctrlX, ctrlY - baseW * 0.35, 256, y - baseW * 0.45);
      ctx.closePath();
      ctx.fill();

      // Subtle central leaflet rib highlight
      ctx.strokeStyle = 'rgba(182, 232, 114, 0.38)';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(256, y);
      ctx.quadraticCurveTo(ctrlX, ctrlY, tipX, sweepY);
      ctx.stroke();
    }
  }

  return makeTexture(canvas, false, false);
}

/**
 * 6. `grassFernMap`: Dual-panel botanical foliage card (with generous transparent center gutter):
 * - Left panel (`u: 0.02..0.46`): Lush meadow grass blades + delicate meadow wildflowers
 * - Right panel (`u: 0.54..0.98`): Feathered pinnate woodland fern frond
 */
function paintGrassFernTexture(): CanvasTexture | null {
  const size = 512;
  const target = createCanvas2D(size);
  if (!target) return null;
  const { canvas, ctx } = target;
  const rng = createSeededRng(0x9a55005);

  ctx.clearRect(0, 0, size, size);

  // ---- LEFT PANEL (x: 12..236): Swaying Meadow Grass Blades & Wildflowers ----
  const bladeCount = 34;
  for (let i = 0; i < bladeCount; i++) {
    const baseX = 32 + (i / (bladeCount - 1)) * 184 + (rng.next() - 0.5) * 14;
    const h = 195 + rng.next() * 255;
    const lean = ((baseX - 124) / 96) * 58 + (rng.next() - 0.5) * 52;
    const w = 6 + rng.next() * 6.5;

    // Neutral-fresh bright sage grass so per-biome tinting works cleanly on all 7 climates!
    const shade = 0.72 + rng.next() * 0.32;
    const grad = ctx.createLinearGradient(baseX, 502, baseX + lean, 502 - h);
    grad.addColorStop(
      0,
      `rgb(${Math.round(92 * shade)}, ${Math.round(126 * shade)}, ${Math.round(78 * shade)})`,
    );
    grad.addColorStop(
      0.55,
      `rgb(${Math.round(146 * shade)}, ${Math.round(188 * shade)}, ${Math.round(118 * shade)})`,
    );
    grad.addColorStop(
      1,
      `rgb(${Math.round(212 * shade)}, ${Math.round(240 * shade)}, ${Math.round(168 * shade)})`,
    );
    ctx.fillStyle = grad;

    const tipX = Math.max(14, Math.min(234, baseX + lean));
    const tipY = Math.max(20, 502 - h);
    ctx.beginPath();
    ctx.moveTo(baseX - w * 0.5, 504);
    ctx.quadraticCurveTo(baseX + lean * 0.32 - w * 0.3, 504 - h * 0.55, tipX, tipY);
    ctx.quadraticCurveTo(baseX + lean * 0.32 + w * 0.3, 504 - h * 0.55, baseX + w * 0.5, 504);
    ctx.closePath();
    ctx.fill();
  }

  // Delicate meadow wildflowers tucked among upper grass blades
  const flowers: readonly { x: number; y: number; r: number; petal: string; core: string }[] = [
    { x: 64, y: 175, r: 12, petal: '#fff8d6', core: '#f2b632' },
    { x: 128, y: 126, r: 14, petal: '#ffffff', core: '#ffd147' },
    { x: 186, y: 184, r: 12, petal: '#ffe0ef', core: '#f59838' },
    { x: 96, y: 248, r: 10, petal: '#fff0b8', core: '#e88b2a' },
    { x: 162, y: 236, r: 11, petal: '#fff6fa', core: '#f0b83a' },
  ];
  for (const fl of flowers) {
    ctx.fillStyle = fl.petal;
    for (let p = 0; p < 5; p++) {
      const a = (p / 5) * Math.PI * 2;
      ctx.beginPath();
      ctx.ellipse(
        fl.x + Math.cos(a) * fl.r * 0.55,
        fl.y + Math.sin(a) * fl.r * 0.55,
        fl.r * 0.45,
        fl.r * 0.28,
        a,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.fillStyle = fl.core;
    ctx.beginPath();
    ctx.arc(fl.x, fl.y, fl.r * 0.28, 0, Math.PI * 2);
    ctx.fill();
  }

  // ---- RIGHT PANEL (x: 276..498): Feathered Pinnate Woodland Fern Frond ----
  const fCx = 387;
  ctx.strokeStyle = '#3a6e34';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(fCx, 496);
  ctx.lineTo(fCx, 26);
  ctx.stroke();

  const pinnae = 22;
  for (let i = 0; i < pinnae; i++) {
    const t = i / (pinnae - 1);
    const y = 468 - t * 424;
    const env = Math.sin(Math.pow(t, 0.72) * Math.PI);
    const pLen = 20 + env * 86;
    const pWid = 8 + env * 7;

    for (const side of [-1, 1]) {
      const endX = fCx + side * pLen;
      const endY = y - 18 - t * 10;
      const shade = 0.8 + (1 - t) * 0.1 + rng.next() * 0.16;
      const grad = ctx.createLinearGradient(fCx, y, endX, endY);
      grad.addColorStop(
        0,
        `rgb(${Math.round(52 * shade)}, ${Math.round(126 * shade)}, ${Math.round(54 * shade)})`,
      );
      grad.addColorStop(
        1,
        `rgb(${Math.round(118 * shade)}, ${Math.round(196 * shade)}, ${Math.round(88 * shade)})`,
      );
      ctx.fillStyle = grad;

      // Pinnate sub-lobes along each fern pinna
      ctx.beginPath();
      ctx.moveTo(fCx, y + pWid * 0.45);
      ctx.quadraticCurveTo(fCx + side * pLen * 0.55, y - 6 + pWid * 0.55, endX, endY);
      ctx.quadraticCurveTo(fCx + side * pLen * 0.55, y - 14 - pWid * 0.45, fCx, y - pWid * 0.45);
      ctx.closePath();
      ctx.fill();
    }
  }

  return makeTexture(canvas, false, false);
}

/** Lazily generate & cache all procedural botanical & rock PBR CanvasTextures (Node-safe). */
export function getBiomePropTextures(): BiomePropTextures {
  if (cachedTextures) return cachedTextures;
  const bark = paintBarkMaps();
  const rock = paintRockMaps();
  cachedTextures = {
    barkMap: bark.map,
    barkBumpMap: bark.bumpMap,
    rockMap: rock.map,
    rockBumpMap: rock.bumpMap,
    broadleafLeafMap: paintBroadleafLeafTexture(),
    pineNeedleMap: paintPineNeedleTexture(false),
    snowPineNeedleMap: paintPineNeedleTexture(true),
    sakuraBlossomMap: paintSakuraBlossomTexture(),
    palmFrondMap: paintPalmFrondTexture(),
    grassFernMap: paintGrassFernTexture(),
  };
  return cachedTextures;
}

/** Dispose all cached botanical & geological textures created by `biomeProps3d.ts`. */
export function disposeBiomePropTextures(): void {
  if (!cachedTextures) return;
  cachedTextures.barkMap?.dispose();
  cachedTextures.barkBumpMap?.dispose();
  cachedTextures.rockMap?.dispose();
  cachedTextures.rockBumpMap?.dispose();
  cachedTextures.broadleafLeafMap?.dispose();
  cachedTextures.pineNeedleMap?.dispose();
  cachedTextures.snowPineNeedleMap?.dispose();
  cachedTextures.sakuraBlossomMap?.dispose();
  cachedTextures.palmFrondMap?.dispose();
  cachedTextures.grassFernMap?.dispose();
  cachedTextures = null;
}

// ---------------------------------------------------------------------------
// UV-Preserving Geometry Builders (Solid & Curved Alpha-Tested Foliage Cards)
// ---------------------------------------------------------------------------

const M4_SCRATCH = new Matrix4();
const POS_SCRATCH = new Vector3();
const SCALE_SCRATCH = new Vector3();
const EULER_SCRATCH = new Euler();
const QUAT_SCRATCH = new Quaternion();
const VEC_SCRATCH = new Vector3();
const UP_VEC = new Vector3(0, 1, 0);
const COL_BOT = new Color();
const COL_TOP = new Color();
const COL_TMP = new Color();

type UvMode = 'preserve' | 'bark' | 'box';

interface UvRect {
  readonly u0: number;
  readonly v0: number;
  readonly u1: number;
  readonly v1: number;
}

const FULL_UV: UvRect = { u0: 0, v0: 0, u1: 1, v1: 1 };
const GRASS_PANEL_UV: UvRect = { u0: 0.02, v0: 0.0, u1: 0.46, v1: 1.0 };
const FERN_PANEL_UV: UvRect = { u0: 0.54, v0: 0.0, u1: 0.98, v1: 1.0 };

/**
 * Convert any primitive into a non-indexed geometry preserving `{ position, normal, uv, color }`,
 * applying clean box/bark UVs and natural ground-contact AO darkening near `y = -0.5`.
 */
function bakeSolidPart(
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
  uvMode: UvMode = 'box',
  uvTile = 2.6,
): BufferGeometry {
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') {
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

  // Scale existing cylindrical UVs nicely for tree trunks & limbs
  if (uvMode === 'bark' && geo.attributes['uv']) {
    const uvAttr = geo.attributes['uv']!;
    const vTile = Math.max(0.6, (spanY * Math.abs(sy)) / Math.max(0.5, uvTile));
    for (let i = 0; i < uvAttr.count; i++) {
      uvAttr.setXY(i, uvAttr.getX(i) * 1.5, uvAttr.getY(i) * vTile);
    }
    uvAttr.needsUpdate = true;
  } else if (!geo.attributes['uv']) {
    geo.setAttribute('uv', new Float32BufferAttribute(new Float32Array(pos.count * 2), 2));
  }

  EULER_SCRATCH.set(rx, ry, rz);
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(tx, ty, tz);
  SCALE_SCRATCH.set(sx, sy, sz);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);

  // Compute local vertical gradient BEFORE transform, then apply natural ground AO after transform
  COL_BOT.setHex(bottomHex);
  COL_TOP.setHex(topHex);
  const localT = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    localT[i] = (pos.getY(i) - minY) / spanY;
  }

  geo.applyMatrix4(M4_SCRATCH);
  geo.computeVertexNormals();

  // Compute unstretched triplanar box UVs for rocks/boulders/hillocks/stone
  if (uvMode === 'box') {
    const norm = geo.attributes['normal']!;
    const uvs = new Float32Array(pos.count * 2);
    const invTile = 1 / Math.max(0.25, uvTile);
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      const ax = Math.abs(norm.getX(i));
      const ay = Math.abs(norm.getY(i));
      const az = Math.abs(norm.getZ(i));
      if (ay >= ax && ay >= az) {
        uvs[i * 2] = px * invTile;
        uvs[i * 2 + 1] = pz * invTile;
      } else if (ax >= az) {
        uvs[i * 2] = pz * invTile;
        uvs[i * 2 + 1] = py * invTile;
      } else {
        uvs[i * 2] = px * invTile;
        uvs[i * 2 + 1] = py * invTile;
      }
    }
    geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  }

  // Vertex colors with subtle ground-contact AO near y = -0.5 (replaces flat grey ground skirts!)
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const wy = pos.getY(i);
    const groundAo = wy < 0.55 ? 0.68 + 0.32 * clamp01((wy + 0.55) / 1.1) : 1.0;
    COL_TMP.copy(COL_BOT).lerp(COL_TOP, localT[i]!);
    colors[i * 3] = COL_TMP.r * groundAo;
    colors[i * 3 + 1] = COL_TMP.g * groundAo;
    colors[i * 3 + 2] = COL_TMP.b * groundAo;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));

  return geo;
}

/** Deterministically sculpt primitive vertices using smooth organic waves. */
function sculptOrganic(
  rawGeo: BufferGeometry,
  amp: number,
  freqX: number,
  freqY: number,
  freqZ: number,
  phase = 0,
  flattenBottomY?: number,
): BufferGeometry {
  const pos = rawGeo.attributes['position']!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const wave =
      Math.sin(x * freqX + phase) * Math.cos(z * freqZ - phase * 0.7) * 0.6 +
      Math.sin((x + z) * freqY + y * freqY + phase * 1.3) * 0.4;
    const scale = 1 + amp * wave;
    let ny = y * scale;
    if (flattenBottomY !== undefined && ny < flattenBottomY) {
      ny = flattenBottomY;
    }
    pos.setXYZ(i, x * scale, ny, z * scale);
  }
  pos.needsUpdate = true;
  rawGeo.computeVertexNormals();
  return rawGeo;
}

/**
 * Build a gently domed, curved botanical leaf-cluster sprig card with:
 * - Preserved clean UVs
 * - Outward-and-upward spherical canopy normals relative to `(aoCenterX, aoCenterY, aoCenterZ)`
 * - Radial canopy interior AO shading so intersecting cards light smoothly like real 3D foliage!
 */
function buildCurvedLeafCard(
  w: number,
  h: number,
  cupDepth: number,
  tx: number,
  ty: number,
  tz: number,
  rx: number,
  ry: number,
  rz: number,
  bottomHex: number,
  topHex: number,
  aoCenterX = 0,
  aoCenterY = ty,
  aoCenterZ = 0,
  aoRadius = 4.0,
  uvRect: UvRect = FULL_UV,
  pivotAtBottom = false,
): BufferGeometry {
  const raw = new PlaneGeometry(w, h, 2, 2);
  const pos = raw.attributes['position']!;
  const uv = raw.attributes['uv']!;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const nx = lx / Math.max(1e-4, w * 0.5);
    const ny = ly / Math.max(1e-4, h * 0.5);
    // Gentle organic cup curve (center arches slightly forward, edges curl organically)
    const arch = (1 - 0.55 * nx * nx - 0.45 * ny * ny) * cupDepth;
    pos.setXYZ(i, lx, pivotAtBottom ? ly + h * 0.5 : ly, arch);

    const u = uvRect.u0 + uv.getX(i) * (uvRect.u1 - uvRect.u0);
    const v = uvRect.v0 + uv.getY(i) * (uvRect.v1 - uvRect.v0);
    uv.setXY(i, u, v);
  }

  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();

  EULER_SCRATCH.set(rx, ry, rz, 'YXZ');
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(tx, ty, tz);
  SCALE_SCRATCH.set(1, 1, 1);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
  geo.applyMatrix4(M4_SCRATCH);

  const gPos = geo.attributes['position']!;
  const normals = new Float32Array(gPos.count * 3);
  const colors = new Float32Array(gPos.count * 3);
  COL_BOT.setHex(bottomHex);
  COL_TOP.setHex(topHex);

  const invAoR = 1 / Math.max(0.5, aoRadius);
  for (let i = 0; i < gPos.count; i++) {
    const px = gPos.getX(i);
    const py = gPos.getY(i);
    const pz = gPos.getZ(i);

    // Spherical canopy outward + upward sky normal eliminates flat-card lighting seams!
    const dx = px - aoCenterX;
    const dy = py - aoCenterY;
    const dz = pz - aoCenterZ;
    VEC_SCRATCH.set(dx, dy * 1.15 + aoRadius * 0.48, dz);
    if (VEC_SCRATCH.lengthSq() < 1e-5) {
      VEC_SCRATCH.set(0, 1, 0);
    } else {
      VEC_SCRATCH.normalize();
    }
    normals[i * 3] = VEC_SCRATCH.x;
    normals[i * 3 + 1] = VEC_SCRATCH.y;
    normals[i * 3 + 2] = VEC_SCRATCH.z;

    // Height gradient + radial interior ambient occlusion
    const dist = Math.hypot(dx, dy, dz) * invAoR;
    const hT = clamp01(0.5 + dy * invAoR * 0.55);
    const ao = 0.6 + 0.4 * clamp01(dist * 0.85 + 0.12);
    COL_TMP.copy(COL_BOT).lerp(COL_TOP, hT);
    colors[i * 3] = COL_TMP.r * ao;
    colors[i * 3 + 1] = COL_TMP.g * ao;
    colors[i * 3 + 2] = COL_TMP.b * ao;
  }

  geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geo;
}

/**
 * Build a gracefully curved, arching pinnate frond card (for coconut palms & woodland ferns).
 * Extends outward along local `+Z` from `(0, 0, 0)` to length `len` with parabolic arch & V-fold!
 */
function buildArchedFrondCard(
  width: number,
  length: number,
  riseH: number,
  droopH: number,
  originX: number,
  originY: number,
  originZ: number,
  azimuth: number,
  pitchOffset: number,
  roll: number,
  baseHex: number,
  tipHex: number,
  uvRect: UvRect = FULL_UV,
): BufferGeometry {
  const segW = 2;
  const segL = 5;
  const raw = new PlaneGeometry(width, length, segW, segL);
  const pos = raw.attributes['position']!;
  const uv = raw.attributes['uv']!;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i); // -width/2 .. +width/2
    const ly = pos.getY(i); // -length/2 .. +length/2
    const t = clamp01((ly + length * 0.5) / Math.max(1e-4, length)); // 0 = stem base, 1 = tip
    const sideFrac = Math.abs(lx) / Math.max(1e-4, width * 0.5);

    // Graceful gravity arch: rises quickly from crown then sweeps downward toward tip
    const archY = Math.sin(t * Math.PI * 0.72) * riseH - t * t * droopH;
    // Slight natural V-droop along leaflet sides so frond catches sunlight across both halves
    const leafletDroop = -sideFrac * width * 0.14 * (0.35 + 0.65 * Math.sin(t * Math.PI));
    pos.setXYZ(i, lx, archY + leafletDroop, t * length);

    const u = uvRect.u0 + uv.getX(i) * (uvRect.u1 - uvRect.u0);
    const v = uvRect.v0 + t * (uvRect.v1 - uvRect.v0);
    uv.setXY(i, u, v);
  }

  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();

  EULER_SCRATCH.set(pitchOffset, azimuth, roll, 'YXZ');
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(originX, originY, originZ);
  SCALE_SCRATCH.set(1, 1, 1);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
  geo.applyMatrix4(M4_SCRATCH);
  geo.computeVertexNormals();

  // Gently lift normals skyward + color gradient from stem base to sunlit tip
  const gPos = geo.attributes['position']!;
  const gNorm = geo.attributes['normal']!;
  const colors = new Float32Array(gPos.count * 3);
  COL_BOT.setHex(baseHex);
  COL_TOP.setHex(tipHex);

  for (let i = 0; i < gPos.count; i++) {
    VEC_SCRATCH.set(gNorm.getX(i), Math.abs(gNorm.getY(i)) + 0.65, gNorm.getZ(i)).normalize();
    gNorm.setXYZ(i, VEC_SCRATCH.x, VEC_SCRATCH.y, VEC_SCRATCH.z);

    const dist = Math.hypot(gPos.getX(i) - originX, gPos.getZ(i) - originZ);
    const t = clamp01(dist / Math.max(0.5, length));
    COL_TMP.copy(COL_BOT).lerp(COL_TOP, t);
    colors[i * 3] = COL_TMP.r;
    colors[i * 3 + 1] = COL_TMP.g;
    colors[i * 3 + 2] = COL_TMP.b;
  }
  gNorm.needsUpdate = true;
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geo;
}

/** Build a tapered woody trunk or branch segment between `(x0,y0,z0)` and `(x1,y1,z1)`. */
function limbSegment(
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  rBot: number,
  rTop: number,
  botHex: number,
  topHex: number,
  segs = 7,
): BufferGeometry {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;
  const len = Math.max(0.05, Math.hypot(dx, dy, dz));
  const mx = (x0 + x1) * 0.5;
  const my = (y0 + y1) * 0.5;
  const mz = (z0 + z1) * 0.5;

  VEC_SCRATCH.set(dx, dy, dz).normalize();
  QUAT_SCRATCH.setFromUnitVectors(UP_VEC, VEC_SCRATCH);
  EULER_SCRATCH.setFromQuaternion(QUAT_SCRATCH);

  return bakeSolidPart(
    new CylinderGeometry(rTop, rBot, len, segs),
    botHex,
    topHex,
    mx,
    my,
    mz,
    EULER_SCRATCH.x,
    EULER_SCRATCH.y,
    EULER_SCRATCH.z,
    1,
    1,
    1,
    'bark',
    2.4,
  );
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (let i = 0; i < parts.length; i++) parts[i]!.dispose();
  return merged ?? new BoxGeometry(0.1, 0.1, 0.1);
}

/**
 * Helper: Populate a rich multi-angle volumetric foliage cluster of curved leaf-cards
 * around `(cx, cy, cz)` so the crown looks full, leafy, and photorealistic from both
 * horizon vistas and elevated isometric angles!
 */
function addCanopyClusterCards(
  out: BufferGeometry[],
  cx: number,
  cy: number,
  cz: number,
  radiusXZ: number,
  radiusY: number,
  cardCount: number,
  cardW: number,
  cardH: number,
  botHex: number,
  topHex: number,
  crownCenterY: number,
  crownAoR: number,
  phaseOffset: number,
): void {
  const goldenAngle = 2.3999632;
  for (let i = 0; i < cardCount; i++) {
    const frac = (i + 0.5) / cardCount;
    const a = i * goldenAngle + phaseOffset;
    const ringR = Math.sqrt(frac) * radiusXZ;
    const elev = (1 - frac) * 0.85 - 0.18 + Math.sin(i * 1.9 + phaseOffset) * 0.18;
    const px = cx + Math.cos(a) * ringR;
    const py = cy + elev * radiusY;
    const pz = cz + Math.sin(a) * ringR;

    // Mix tilted side-skirt cards + horizontal-domed top cards so both side & top-down views look dense
    const pitch = i % 3 === 0 ? -Math.PI * 0.42 + frac * 0.25 : -0.45 - frac * 0.55;
    const yaw = -a + Math.PI * 0.5 + Math.sin(i * 2.7) * 0.35;
    const roll = Math.cos(i * 1.7 + phaseOffset) * 0.32;
    const sc = 0.86 + (1 - frac) * 0.28;

    out.push(
      buildCurvedLeafCard(
        cardW * sc,
        cardH * sc,
        cardW * 0.16,
        px,
        py,
        pz,
        pitch,
        yaw,
        roll,
        botHex,
        topHex,
        0,
        crownCenterY,
        0,
        crownAoR,
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// 20 Photorealistic Botanical & Geological Archetype Builders
// ---------------------------------------------------------------------------

/** 0. Sunny Temperate Royal Broadleaf Oak (~13.8u tall). */
function buildBroadleafOak(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const foliage: BufferGeometry[] = [];

  // 5 flared organic root buttresses anchoring naturally into y = -0.56
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.25;
    solid.push(
      limbSegment(
        Math.cos(a) * 1.45,
        -0.58,
        Math.sin(a) * 1.45,
        Math.cos(a) * 0.34,
        1.25,
        Math.sin(a) * 0.34,
        0.4,
        0.24,
        0x362214,
        0x593a24,
        6,
      ),
    );
  }

  // Main gnarled oak trunk
  solid.push(
    limbSegment(0, -0.58, 0, 0.14, 3.1, -0.08, 0.78, 0.56, 0x422a19, 0x69452b, 8),
    limbSegment(0.14, 3.0, -0.08, -0.04, 5.5, 0.06, 0.56, 0.38, 0x573822, 0x754e32, 7),
  );

  // 4 spreading primary boughs + forked secondary limbs
  const boughs: readonly { x: number; y: number; z: number }[] = [
    { x: 2.8, y: 8.0, z: 1.25 },
    { x: -2.65, y: 7.7, z: 1.55 },
    { x: 1.3, y: 8.3, z: -2.7 },
    { x: -1.75, y: 8.6, z: -2.15 },
  ];
  for (let i = 0; i < boughs.length; i++) {
    const b = boughs[i]!;
    solid.push(
      limbSegment(
        0.02,
        4.8,
        0.0,
        b.x * 0.72,
        b.y - 1.2,
        b.z * 0.72,
        0.3,
        0.18,
        0x593a23,
        0x754e31,
        6,
      ),
      limbSegment(
        b.x * 0.68,
        b.y - 1.3,
        b.z * 0.68,
        b.x * 1.05,
        b.y + 0.3,
        b.z * 1.05,
        0.18,
        0.08,
        0x664329,
        0x805638,
        5,
      ),
      limbSegment(
        b.x * 0.62,
        b.y - 1.4,
        b.z * 0.62,
        b.x * 0.85 - b.z * 0.45,
        b.y + 0.6,
        b.z * 0.85 + b.x * 0.45,
        0.14,
        0.07,
        0x664329,
        0x805638,
        5,
      ),
    );
    addCanopyClusterCards(
      foliage,
      b.x * 0.96,
      b.y + 0.65,
      b.z * 0.96,
      2.2,
      1.35,
      4,
      3.95,
      3.55,
      0x275e2a,
      0x74b848,
      9.0,
      4.8,
      i * 1.45,
    );
  }

  // Lush sunlit upper oak crown leaf sprigs (22 cards total)
  addCanopyClusterCards(
    foliage,
    0.0,
    10.6,
    0.0,
    2.75,
    1.85,
    6,
    4.5,
    4.0,
    0x307032,
    0x92cf56,
    9.0,
    4.8,
    0.6,
  );

  return {
    kind: 'broadleaf_oak',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'broadleaf',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 13.8,
  };
}

/** 1. Slender Mediterranean Royal Cypress (~14.5u tall). */
function buildRoyalCypress(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    limbSegment(0, -0.58, 0, 0, 12.6, 0, 0.44, 0.08, 0x3b2719, 0x63422b, 7),
  ];
  const foliage: BufferGeometry[] = [];

  // 18 layered vertical feathered cypress foliage cards tapering into an organic spire
  const tiers: readonly { y: number; r: number; w: number; h: number; cards: number }[] = [
    { y: 3.1, r: 0.95, w: 2.35, h: 3.1, cards: 4 },
    { y: 5.4, r: 0.9, w: 2.25, h: 3.2, cards: 4 },
    { y: 7.7, r: 0.74, w: 1.95, h: 3.0, cards: 4 },
    { y: 10.0, r: 0.52, w: 1.55, h: 2.8, cards: 3 },
    { y: 12.2, r: 0.28, w: 1.15, h: 2.45, cards: 3 },
  ];
  for (let t = 0; t < tiers.length; t++) {
    const tier = tiers[t]!;
    for (let c = 0; c < tier.cards; c++) {
      const a = (c / tier.cards) * Math.PI * 2 + t * 0.72;
      foliage.push(
        buildCurvedLeafCard(
          tier.w,
          tier.h,
          0.32,
          Math.cos(a) * tier.r,
          tier.y,
          Math.sin(a) * tier.r,
          -0.24,
          -a + Math.PI * 0.5,
          0,
          0x164227,
          0x448c4f,
          0,
          7.6,
          0,
          3.4,
        ),
      );
    }
  }

  return {
    kind: 'royal_cypress',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'broadleaf',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 14.5,
  };
}

/** 2. Gnarled Buttress-Root Ancient Rainforest Tree with Hanging Vines (~16.2u tall). */
function buildRainforestButtressTree(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const foliage: BufferGeometry[] = [];

  // 5 dramatic flaring mossy buttress roots
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.18;
    solid.push(
      limbSegment(
        Math.cos(a) * 2.25,
        -0.58,
        Math.sin(a) * 2.25,
        Math.cos(a) * 0.42,
        2.75,
        Math.sin(a) * 0.42,
        0.5,
        0.26,
        0x2e1f14,
        0x4a592b,
        6,
      ),
    );
  }

  // Tall gnarled mossy trunk
  solid.push(
    limbSegment(0, -0.58, 0, -0.26, 4.4, 0.18, 0.96, 0.68, 0x382517, 0x4c5429, 8),
    limbSegment(-0.26, 4.3, 0.18, 0.16, 8.6, -0.1, 0.68, 0.44, 0x473822, 0x566931, 8),
  );

  // 5 sweeping emergent rainforest boughs + hanging moss vines + umbrella leaf sprigs
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.42;
    const reach = 3.6 + (i % 2) * 0.7;
    const bx = Math.cos(a) * reach;
    const bz = Math.sin(a) * reach;
    const by = 10.2 + (i % 3) * 0.85;

    solid.push(
      limbSegment(
        0.1,
        7.9,
        -0.06,
        bx * 0.86,
        by - 0.5,
        bz * 0.86,
        0.34,
        0.16,
        0x483923,
        0x566a30,
        6,
      ),
    );

    // Hanging mossy vine tendrils
    const vineLen = 4.4 + (i % 3) * 1.1;
    solid.push(
      bakeSolidPart(
        new CylinderGeometry(0.065, 0.025, vineLen, 5),
        0x246b3b,
        0x5bbf5c,
        bx * 0.95,
        by - vineLen * 0.5,
        bz * 0.95,
        0,
        0,
        0,
        1,
        1,
        1,
        'bark',
        2.0,
      ),
    );

    addCanopyClusterCards(
      foliage,
      bx,
      by + 0.6,
      bz,
      2.4,
      1.1,
      4,
      4.45,
      3.8,
      0x124f2d,
      0x44a658,
      11.5,
      5.8,
      i * 1.25,
    );
  }

  // Broad upper emergent umbrella crown
  addCanopyClusterCards(
    foliage,
    0.0,
    13.4,
    0.0,
    3.3,
    1.5,
    6,
    4.9,
    4.2,
    0x186136,
    0x62c468,
    11.5,
    5.8,
    0.9,
  );

  return {
    kind: 'rainforest_buttress_tree',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'broadleaf',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 16.2,
  };
}

/** 3. Layered Forest Mushroom Cluster on Mossy Nurse-Log (~4.5u tall). */
function buildMossyLogMushrooms(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const foliage: BufferGeometry[] = [];

  // Fallen mossy nurse-log grounded solidly
  solid.push(
    bakeSolidPart(
      sculptOrganic(new CylinderGeometry(0.62, 0.78, 4.4, 8), 0.09, 1.8, 1.5, 1.8, 0.4),
      0x3a2415,
      0x4f7836,
      0,
      -0.06,
      0,
      0.06,
      0.32,
      Math.PI * 0.48,
      1,
      1,
      1,
      'bark',
      2.0,
    ),
  );

  // 4 sculpted forest mushrooms
  const mushSpecs: readonly {
    x: number;
    yBase: number;
    z: number;
    h: number;
    capR: number;
    tiltZ: number;
    capBot: number;
    capTop: number;
  }[] = [
    {
      x: -0.35,
      yBase: 0.18,
      z: 0.1,
      h: 2.45,
      capR: 1.4,
      tiltZ: 0.08,
      capBot: 0xb02e56,
      capTop: 0xf786b4,
    },
    {
      x: 0.85,
      yBase: 0.02,
      z: 0.38,
      h: 1.75,
      capR: 1.02,
      tiltZ: -0.15,
      capBot: 0xc26026,
      capTop: 0xfac26b,
    },
    {
      x: -1.1,
      yBase: -0.38,
      z: -0.55,
      h: 1.5,
      capR: 0.84,
      tiltZ: 0.18,
      capBot: 0x269990,
      capTop: 0x8ef2e8,
    },
    {
      x: 0.25,
      yBase: -0.38,
      z: -0.78,
      h: 1.15,
      capR: 0.64,
      tiltZ: -0.1,
      capBot: 0x7344c9,
      capTop: 0xdfb2f8,
    },
  ];
  for (const m of mushSpecs) {
    solid.push(
      bakeSolidPart(
        new CylinderGeometry(m.capR * 0.17, m.capR * 0.25, m.h, 7),
        0xd4c6b2,
        0xfbf3e6,
        m.x,
        m.yBase + m.h * 0.5,
        m.z,
        0,
        0,
        m.tiltZ,
        1,
        1,
        1,
        'bark',
        2.5,
      ),
      bakeSolidPart(
        new SphereGeometry(m.capR, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.54),
        m.capBot,
        m.capTop,
        m.x - Math.sin(m.tiltZ) * m.h * 0.5,
        m.yBase + m.h,
        m.z,
        0,
        0,
        m.tiltZ,
        1.0,
        0.58,
        1.0,
        'box',
        3.0,
      ),
    );
  }

  // Flanking woodland fern fronds hugging the mossy nurse log
  for (let f = 0; f < 5; f++) {
    const a = (f / 5) * Math.PI * 2 + 0.5;
    foliage.push(
      buildArchedFrondCard(
        0.95,
        1.75,
        0.65,
        0.38,
        Math.cos(a) * 0.9,
        -0.46,
        Math.sin(a) * 0.9,
        a,
        0,
        0,
        0x266b38,
        0x66c462,
        FERN_PANEL_UV,
      ),
    );
  }

  return {
    kind: 'mossy_log_mushrooms',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'grassFern',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 4.5,
  };
}

/** 4. Lush Feathered Rainforest Fern Rosette (~2.2u tall). */
function buildRainforestFern(): BiomePropArchetype {
  const foliage: BufferGeometry[] = [];

  // 7 sweeping outer pinnate fern fronds + 5 upright inner fronds
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + 0.15;
    foliage.push(
      buildArchedFrondCard(
        1.12,
        2.35 + (i % 2) * 0.3,
        0.85,
        0.58,
        0,
        -0.46,
        0,
        a,
        -0.06,
        0,
        0x206834,
        0x64c864,
        FERN_PANEL_UV,
      ),
    );
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + 0.48;
    foliage.push(
      buildArchedFrondCard(
        0.92,
        1.75,
        1.1,
        0.25,
        0,
        -0.45,
        0,
        a,
        -0.28,
        0,
        0x2e8242,
        0x84de76,
        FERN_PANEL_UV,
      ),
    );
  }

  return {
    kind: 'rainforest_fern',
    solidGeo: null,
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'grassFern',
    isCrystalline: false,
    isGroundCover: true,
    baseHeight: 2.2,
  };
}

/** 5. Dark-Bark Weeping Sakura Cherry Tree with Airy 5-Petal Blossom Clusters (~12.8u tall). */
function buildWeepingSakura(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const foliage: BufferGeometry[] = [];

  // Flared dark-plum cherry roots
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    solid.push(
      limbSegment(
        Math.cos(a) * 1.25,
        -0.58,
        Math.sin(a) * 1.25,
        Math.cos(a) * 0.28,
        1.05,
        Math.sin(a) * 0.28,
        0.34,
        0.2,
        0x26151e,
        0x422634,
        6,
      ),
    );
  }

  // Graceful curving cherry trunk
  solid.push(
    limbSegment(0, -0.58, 0, 0.42, 2.9, -0.22, 0.74, 0.48, 0x2b1822, 0x482a3a, 8),
    limbSegment(0.42, 2.8, -0.22, -0.18, 5.2, 0.16, 0.48, 0.34, 0x38202d, 0x573446, 7),
  );

  // 4 sweeping dark-plum cherry boughs + delicate forks + airy sakura blossom cards
  const boughs: readonly { x: number; y: number; z: number }[] = [
    { x: 2.75, y: 7.4, z: 1.35 },
    { x: -2.85, y: 7.1, z: 0.85 },
    { x: 0.65, y: 7.8, z: -2.75 },
    { x: -1.4, y: 8.2, z: -2.0 },
  ];
  for (let i = 0; i < boughs.length; i++) {
    const b = boughs[i]!;
    solid.push(
      limbSegment(
        -0.1,
        4.6,
        0.1,
        b.x * 0.82,
        b.y - 0.7,
        b.z * 0.82,
        0.26,
        0.14,
        0x3b222f,
        0x5b374a,
        6,
      ),
      limbSegment(
        b.x * 0.76,
        b.y - 0.8,
        b.z * 0.76,
        b.x * 1.18,
        b.y + 0.1,
        b.z * 1.18,
        0.14,
        0.06,
        0x452837,
        0x613a4f,
        5,
      ),
    );
    addCanopyClusterCards(
      foliage,
      b.x,
      b.y + 0.4,
      b.z,
      2.3,
      1.3,
      4,
      4.3,
      3.9,
      0xf2c2d8,
      0xffffff,
      8.6,
      5.0,
      i * 1.5,
    );
  }

  // Crown blossoms
  addCanopyClusterCards(
    foliage,
    0,
    10.1,
    0,
    2.8,
    1.65,
    6,
    4.6,
    4.1,
    0xf7cfe2,
    0xffffff,
    8.6,
    5.0,
    0.4,
  );

  // 8 delicate cascading weeping sakura blossom curtains draping around outer rim
  for (let w = 0; w < 8; w++) {
    const a = (w / 8) * Math.PI * 2 + 0.24;
    const rad = 3.15 + (w % 2) * 0.55;
    foliage.push(
      buildCurvedLeafCard(
        2.45,
        3.4 + (w % 3) * 0.45,
        0.35,
        Math.cos(a) * rad,
        6.1 - (w % 2) * 0.35,
        Math.sin(a) * rad,
        0.16,
        -a + Math.PI * 0.5,
        0,
        0xf5c8de,
        0xffffff,
        0,
        8.6,
        0,
        5.0,
      ),
    );
  }

  return {
    kind: 'weeping_sakura',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'sakura',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 12.8,
  };
}

/** 6. Bamboo Grove Cluster with Jointed Culms & Feathery Leaf Sprays (~10.8u tall). */
function buildBambooGrove(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const foliage: BufferGeometry[] = [];

  const culms: readonly { x: number; z: number; h: number; rx: number; rz: number }[] = [
    { x: 0.0, z: 0.0, h: 10.4, rx: 0.03, rz: -0.02 },
    { x: -0.82, z: 0.48, h: 9.0, rx: 0.06, rz: 0.05 },
    { x: 0.86, z: 0.36, h: 9.6, rx: -0.05, rz: -0.07 },
    { x: -0.48, z: -0.78, h: 7.8, rx: -0.06, rz: 0.04 },
    { x: 0.62, z: -0.7, h: 8.3, rx: 0.04, rz: -0.06 },
    { x: 0.18, z: 0.88, h: 7.0, rx: 0.08, rz: 0.02 },
  ];

  for (let c = 0; c < culms.length; c++) {
    const cm = culms[c]!;
    const segs = 4;
    const segH = (cm.h + 0.05) / segs;
    for (let s = 0; s < segs; s++) {
      const y = -0.58 + (s + 0.5) * segH;
      const ox = cm.x + Math.sin(cm.rz) * y * -0.5;
      const oz = cm.z + Math.sin(cm.rx) * y * 0.5;
      const r = 0.21 - s * 0.022;
      solid.push(
        bakeSolidPart(
          new CylinderGeometry(r * 0.92, r, segH * 0.95, 6),
          0x3c7d36,
          0x86c75c,
          ox,
          y,
          oz,
          cm.rx,
          0,
          cm.rz,
          1,
          1,
          1,
          'bark',
          2.2,
        ),
        bakeSolidPart(
          new CylinderGeometry(r * 1.16, r * 1.16, 0.08, 6),
          0x2d5e28,
          0x639c42,
          ox,
          y + segH * 0.46,
          oz,
          cm.rx,
          0,
          cm.rz,
          1,
          1,
          1,
          'bark',
          2.0,
        ),
      );
    }

    // Feathery arching bamboo leaf-sprays near the upper culm nodes
    const topY = cm.h - 1.25;
    const topX = cm.x + Math.sin(cm.rz) * topY * -0.5;
    const topZ = cm.z + Math.sin(cm.rx) * topY * 0.5;
    for (let l = 0; l < 3; l++) {
      const la = (c * 1.4 + l * 2.1) % (Math.PI * 2);
      foliage.push(
        buildArchedFrondCard(
          1.35,
          2.35,
          0.75,
          0.55,
          topX,
          topY + (l - 1) * 0.65,
          topZ,
          la,
          -0.1,
          0,
          0x3d8f3c,
          0x9be06c,
          FERN_PANEL_UV,
        ),
      );
    }
  }

  return {
    kind: 'bamboo_grove',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'grassFern',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 10.8,
  };
}

/** 7. Mossy Japanese Stone Lantern (`Toro`) with Warm Glowing Core (~4.2u tall). */
function buildStoneLantern(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    bakeSolidPart(
      new CylinderGeometry(0.68, 0.92, 0.6, 6),
      0x4d5e4c,
      0x7e8c7f,
      0,
      -0.28,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.6,
    ),
    bakeSolidPart(
      new CylinderGeometry(0.28, 0.36, 1.55, 6),
      0x5c6b5a,
      0x8d998e,
      0,
      0.72,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.6,
    ),
    bakeSolidPart(
      new CylinderGeometry(0.76, 0.48, 0.34, 6),
      0x677566,
      0x9aa69b,
      0,
      1.66,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.6,
    ),
    bakeSolidPart(
      new OctahedronGeometry(0.38, 0),
      0xffa638,
      0xfff7c2,
      0,
      2.22,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.5,
    ),
  ];

  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    solid.push(
      bakeSolidPart(
        new BoxGeometry(0.14, 0.78, 0.14),
        0x677566,
        0x93a194,
        Math.cos(a) * 0.44,
        2.22,
        Math.sin(a) * 0.44,
        0,
        0,
        0,
        1,
        1,
        1,
        'box',
        1.5,
      ),
    );
  }

  solid.push(
    bakeSolidPart(
      new ConeGeometry(1.18, 0.72, 6),
      0x4c6e46,
      0x92a392,
      0,
      2.95,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.8,
    ),
    bakeSolidPart(
      new SphereGeometry(0.24, 6, 5),
      0x7e8c7f,
      0xc2cfc3,
      0,
      3.38,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.5,
    ),
    bakeSolidPart(
      new ConeGeometry(0.18, 0.35, 6),
      0x879688,
      0xd4e0d5,
      0,
      3.64,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.5,
    ),
  );

  return {
    kind: 'stone_lantern',
    solidGeo: mergeParts(solid),
    solidKind: 'crystal',
    foliageGeo: null,
    foliageKind: null,
    isCrystalline: true,
    isGroundCover: false,
    baseHeight: 4.2,
  };
}

/** 8. Feathery Snow-Laden Alpine Spruce / Fir (~15.2u tall — ZERO smooth cones!). */
function buildSnowSpruce(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    // Tapered weathered conifer trunk + root flare
    limbSegment(0, -0.58, 0, 0, 13.8, 0, 0.68, 0.08, 0x36241a, 0x593d2d, 7),
  ];
  for (let r = 0; r < 4; r++) {
    const a = (r / 4) * Math.PI * 2 + 0.3;
    solid.push(
      limbSegment(
        Math.cos(a) * 1.15,
        -0.58,
        Math.sin(a) * 1.15,
        Math.cos(a) * 0.25,
        0.85,
        Math.sin(a) * 0.25,
        0.28,
        0.16,
        0x322016,
        0x4f3526,
        5,
      ),
    );
  }

  const foliage: BufferGeometry[] = [];
  // 8 dense overlapping whorled tiers of snow-laden alpine spruce boughs drooping gracefully at 35-45 deg
  // so every tier skirts organically into the next with zero skeletal gaps from side OR top-down views!
  const tiers: readonly { y: number; w: number; h: number; pitch: number; count: number }[] = [
    { y: 3.6, w: 4.5, h: 4.1, pitch: 2.18, count: 7 },
    { y: 5.1, w: 4.15, h: 3.75, pitch: 2.15, count: 7 },
    { y: 6.6, w: 3.75, h: 3.4, pitch: 2.12, count: 6 },
    { y: 8.0, w: 3.35, h: 3.05, pitch: 2.08, count: 6 },
    { y: 9.4, w: 2.9, h: 2.65, pitch: 2.04, count: 6 },
    { y: 10.7, w: 2.45, h: 2.3, pitch: 1.98, count: 5 },
    { y: 12.0, w: 1.95, h: 1.95, pitch: 1.88, count: 5 },
    { y: 13.2, w: 1.5, h: 1.75, pitch: 1.65, count: 4 },
  ];

  for (let ti = 0; ti < tiers.length; ti++) {
    const tier = tiers[ti]!;
    for (let c = 0; c < tier.count; c++) {
      const a = (c / tier.count) * Math.PI * 2 + ti * 0.58;
      // Branch bough limb stub visible underneath snow-laden needles on lower tiers
      if (ti <= 2 && c % 2 === 0) {
        solid.push(
          limbSegment(
            0,
            tier.y - 0.15,
            0,
            Math.cos(a) * tier.h * 0.52,
            tier.y - 0.95,
            Math.sin(a) * tier.h * 0.52,
            0.14,
            0.05,
            0x3c281d,
            0x523728,
            5,
          ),
        );
      }
      foliage.push(
        buildCurvedLeafCard(
          tier.w,
          tier.h,
          -0.46,
          Math.cos(a) * 0.16,
          tier.y,
          Math.sin(a) * 0.16,
          tier.pitch,
          -a + Math.PI * 0.5,
          0,
          0xcce4f6,
          0xffffff,
          0,
          8.5,
          0,
          5.2,
          FULL_UV,
          true,
        ),
      );
    }
  }
  // Feathery snow-dusted crown leader sprigs at apex (y = 13.4..15.4)
  for (let k = 0; k < 3; k++) {
    foliage.push(
      buildCurvedLeafCard(
        1.45,
        2.15,
        0.18,
        0,
        13.5,
        0,
        0.12,
        (k / 3) * Math.PI + 0.3,
        0,
        0xdcf0ff,
        0xffffff,
        0,
        14.2,
        0,
        2.2,
        FULL_UV,
        true,
      ),
    );
  }

  return {
    kind: 'snow_spruce',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'snowPine',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 15.2,
  };
}

/** 9. Frost-Crusted Stratified Granite Crags & Glacial Ice Spire Cluster (~11.5u tall). */
function buildGlacialCrag(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(1.9, 1), 0.16, 1.5, 1.2, 1.5, 0.3, -0.56),
      0x3d4b63,
      0x8ca2be,
      -0.8,
      0.28,
      0.5,
      0.1,
      0.4,
      0.15,
      1.25,
      0.76,
      1.12,
      'box',
      2.6,
    ),
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(1.58, 1), 0.16, 1.6, 1.4, 1.6, 1.7, -0.56),
      0x43526b,
      0x9cb3cf,
      1.05,
      0.12,
      -0.55,
      -0.1,
      1.1,
      -0.12,
      1.18,
      0.7,
      1.05,
      'box',
      2.4,
    ),
    bakeSolidPart(
      sculptOrganic(new IcosahedronGeometry(1.45, 1), 0.14, 1.4, 1.6, 1.4, 0.9, -0.56),
      0xc7e6ff,
      0xffffff,
      0.35,
      0.08,
      0.85,
      0,
      0,
      0,
      1.42,
      0.52,
      1.16,
      'box',
      2.8,
    ),
  ];

  const spires: readonly { x: number; z: number; r: number; h: number; rx: number; rz: number }[] =
    [
      { x: 0.0, z: 0.0, r: 1.32, h: 11.0, rx: 0.04, rz: -0.05 },
      { x: -1.15, z: 0.45, r: 0.92, h: 7.4, rx: 0.14, rz: 0.24 },
      { x: 1.1, z: -0.4, r: 0.85, h: 6.6, rx: -0.1, rz: -0.26 },
      { x: 0.35, z: 0.95, r: 0.68, h: 4.8, rx: 0.24, rz: -0.1 },
    ];
  for (const sp of spires) {
    solid.push(
      bakeSolidPart(
        new ConeGeometry(sp.r, sp.h, 6),
        0x4bb2e6,
        0xebfbff,
        sp.x,
        sp.h * 0.46 - 0.12,
        sp.z,
        sp.rx,
        0.3,
        sp.rz,
        1,
        1,
        1,
        'box',
        2.8,
      ),
    );
  }

  return {
    kind: 'glacial_crag',
    solidGeo: mergeParts(solid),
    solidKind: 'crystal',
    foliageGeo: null,
    foliageKind: null,
    isCrystalline: true,
    isGroundCover: false,
    baseHeight: 11.5,
  };
}

/** 10. Curved Ringed Tropical Coconut Palm with Feathered Pinnate Fronds & Coconuts (~13.2u tall). */
function buildCoconutPalm(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const foliage: BufferGeometry[] = [];

  // Smoothly curved 6-segment ringed coconut trunk anchored at y = -0.58
  const pts: readonly [number, number, number, number][] = [
    [0.0, -0.58, 0.0, 0.5],
    [0.34, 1.5, 0.12, 0.42],
    [0.88, 3.6, 0.28, 0.36],
    [1.52, 5.7, 0.42, 0.31],
    [2.02, 7.8, 0.5, 0.26],
    [2.26, 9.65, 0.52, 0.22],
  ];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    solid.push(
      limbSegment(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p0[3], p1[3], 0x6e4e35, 0x997050, 8),
    );
  }

  const cx = 2.26;
  const cy = 9.72;
  const cz = 0.52;

  // 4 coconuts clustered beneath the palm crown
  for (let c = 0; c < 4; c++) {
    const a = (c / 4) * Math.PI * 2 + 0.35;
    solid.push(
      bakeSolidPart(
        new SphereGeometry(0.34, 8, 6),
        0x472a15,
        0x784a28,
        cx + Math.cos(a) * 0.44,
        cy - 0.36,
        cz + Math.sin(a) * 0.44,
        0,
        0,
        0,
        1,
        1.12,
        1,
        'box',
        1.4,
      ),
    );
  }

  // 11 realistic arched feathered pinnate palm fronds (6 sweeping outer + 5 rising crown fronds)
  for (let f = 0; f < 6; f++) {
    const a = (f / 6) * Math.PI * 2 + 0.12;
    foliage.push(
      buildArchedFrondCard(
        2.35,
        5.4 + (f % 2) * 0.45,
        1.65,
        2.35,
        cx,
        cy,
        cz,
        a,
        0.04,
        (f % 2 === 0 ? 1 : -1) * 0.12,
        0xdcf0c8,
        0xffffff,
        FULL_UV,
      ),
    );
  }
  for (let f = 0; f < 5; f++) {
    const a = (f / 5) * Math.PI * 2 + 0.68;
    foliage.push(
      buildArchedFrondCard(
        2.05,
        4.45,
        2.35,
        1.35,
        cx,
        cy + 0.25,
        cz,
        a,
        -0.22,
        0,
        0xe8f8d6,
        0xffffff,
        FULL_UV,
      ),
    );
  }

  return {
    kind: 'coconut_palm',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'palm',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 13.2,
  };
}

/** 11. Weathered Coastal Sea-Rocks & Coral Reef Mound (~4.5u tall). */
function buildCoastalCoralRock(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(1.55, 1), 0.15, 1.5, 1.3, 1.5, 0.5, -0.56),
      0x5e5c55,
      0xbab096,
      -0.55,
      0.14,
      0.2,
      0,
      0.3,
      0,
      1.26,
      0.72,
      1.12,
      'box',
      2.2,
    ),
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(1.2, 1), 0.15, 1.6, 1.4, 1.6, 2.1, -0.56),
      0x57564f,
      0xad9f84,
      0.95,
      -0.02,
      -0.45,
      0,
      1.1,
      0,
      1.15,
      0.66,
      1.05,
      'box',
      2.2,
    ),
    bakeSolidPart(
      sculptOrganic(new IcosahedronGeometry(0.76, 1), 0.1, 3.0, 3.0, 3.0, 0.7, -0.5),
      0xd47438,
      0xffcf7d,
      0.45,
      0.14,
      0.85,
      0,
      0,
      0,
      1.15,
      0.72,
      1.1,
      'box',
      1.6,
    ),
  ];

  const branches: readonly {
    x: number;
    y: number;
    z: number;
    h: number;
    rx: number;
    rz: number;
    c1: number;
    c2: number;
  }[] = [
    { x: -0.4, y: 1.5, z: 0.15, h: 2.6, rx: 0.1, rz: 0.22, c1: 0xe04a74, c2: 0xffb8cc },
    { x: -0.95, y: 1.3, z: 0.45, h: 2.0, rx: 0.18, rz: 0.42, c1: 0xe04a74, c2: 0xffcad8 },
    { x: 0.9, y: 1.25, z: -0.3, h: 2.35, rx: -0.14, rz: -0.25, c1: 0x10a39b, c2: 0x9cf7ec },
    { x: 1.35, y: 1.0, z: -0.05, h: 1.7, rx: 0.08, rz: -0.42, c1: 0x10a39b, c2: 0xb8fcf4 },
  ];
  for (const br of branches) {
    solid.push(
      bakeSolidPart(
        new CylinderGeometry(0.15, 0.28, br.h, 6),
        br.c1,
        br.c2,
        br.x,
        br.y,
        br.z,
        br.rx,
        0,
        br.rz,
        1,
        1,
        1,
        'box',
        1.6,
      ),
    );
  }
  solid.push(
    bakeSolidPart(
      new SphereGeometry(0.36, 8, 7),
      0xffeef8,
      0xffffff,
      0.1,
      0.65,
      0.45,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.2,
    ),
  );

  return {
    kind: 'coastal_coral_rock',
    solidGeo: mergeParts(solid),
    solidKind: 'crystal',
    foliageGeo: null,
    foliageKind: null,
    isCrystalline: true,
    isGroundCover: false,
    baseHeight: 4.5,
  };
}

/** 12. Warm Golden-Apricot / Peach Orchard Tree (~11.8u tall). */
function buildOrchardTree(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    limbSegment(0, -0.58, 0, 0.1, 3.0, 0.05, 0.66, 0.44, 0x52311d, 0x7d4e32, 7),
    limbSegment(0.1, 2.75, 0.05, 1.9, 5.4, 0.95, 0.34, 0.16, 0x663d25, 0x8c5839, 6),
    limbSegment(0.1, 2.75, 0.05, -1.95, 5.2, 0.6, 0.34, 0.16, 0x663d25, 0x8c5839, 6),
    limbSegment(0.1, 2.75, 0.05, 0.1, 5.6, -1.9, 0.34, 0.16, 0x663d25, 0x8c5839, 6),
  ];

  // Hanging ripe apricot/peach fruits
  for (let f = 0; f < 6; f++) {
    const a = (f / 6) * Math.PI * 2 + 0.25;
    solid.push(
      bakeSolidPart(
        new SphereGeometry(0.27, 7, 6),
        0xe05828,
        0xffc864,
        Math.cos(a) * 2.15,
        4.8 + (f % 2) * 0.55,
        Math.sin(a) * 2.15,
        0,
        0,
        0,
        1,
        1,
        1,
        'box',
        1.2,
      ),
    );
  }

  const foliage: BufferGeometry[] = [];
  // Golden-apricot, warm peach & olive-gold sunlit autumn foliage cards (20 cards)
  addCanopyClusterCards(
    foliage,
    1.85,
    6.4,
    0.95,
    1.8,
    1.2,
    4,
    3.7,
    3.3,
    0xb86220,
    0xffd066,
    7.6,
    4.2,
    0.2,
  );
  addCanopyClusterCards(
    foliage,
    -1.9,
    6.1,
    0.65,
    1.8,
    1.2,
    4,
    3.6,
    3.2,
    0xc45436,
    0xffb894,
    7.6,
    4.2,
    1.8,
  );
  addCanopyClusterCards(
    foliage,
    0.1,
    6.6,
    -1.85,
    1.8,
    1.2,
    4,
    3.6,
    3.2,
    0x7b8c2a,
    0xe8d45c,
    7.6,
    4.2,
    3.4,
  );
  addCanopyClusterCards(
    foliage,
    0.0,
    8.8,
    0.0,
    2.4,
    1.55,
    8,
    4.1,
    3.6,
    0xd47828,
    0xffe484,
    7.6,
    4.2,
    4.7,
  );

  return {
    kind: 'orchard_tree',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'broadleaf',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 11.8,
  };
}

/** 13. Sculpted Botanical Blossom Topiary & Orchard Berry Shrub (~9.6u tall). */
function buildCandyOrchardSpire(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    // Carved sandstone garden urn pedestal & timber topiary post
    bakeSolidPart(
      new CylinderGeometry(0.72, 0.96, 1.25, 8),
      0xc48e62,
      0xfae2c4,
      0,
      0.05,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.8,
    ),
    bakeSolidPart(
      new CylinderGeometry(0.28, 0.42, 6.8, 8),
      0x855a3e,
      0xb58665,
      0,
      3.9,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.8,
    ),
  ];

  // Flanking garden rocks & berries
  for (let b = 0; b < 5; b++) {
    const a = (b / 5) * Math.PI * 2;
    solid.push(
      bakeSolidPart(
        new SphereGeometry(0.2, 6, 5),
        b % 2 === 0 ? 0xf24478 : 0xf29438,
        0xffe4ec,
        1.15 + Math.cos(a) * 0.65,
        0.55 + (b % 2) * 0.25,
        0.45 + Math.sin(a) * 0.6,
        0,
        0,
        0,
        1,
        1,
        1,
        'box',
        1.0,
      ),
    );
  }

  const foliage: BufferGeometry[] = [];
  // Tiered airy pastel rose/peach blossom & orchard leaf clusters (no solid spheres!)
  addCanopyClusterCards(
    foliage,
    0,
    4.5,
    0,
    1.65,
    1.05,
    6,
    3.1,
    2.8,
    0xf2b4d2,
    0xfff2f8,
    6.2,
    3.6,
    0.5,
  );
  addCanopyClusterCards(
    foliage,
    0,
    6.9,
    0,
    1.25,
    1.05,
    5,
    2.6,
    2.5,
    0xffd2b8,
    0xfff8ec,
    6.2,
    3.6,
    2.1,
  );
  addCanopyClusterCards(
    foliage,
    0,
    8.7,
    0,
    0.65,
    0.8,
    4,
    2.0,
    2.2,
    0xffe4b8,
    0xffffff,
    6.2,
    3.6,
    3.7,
  );

  return {
    kind: 'candy_orchard_spire',
    solidGeo: mergeParts(solid),
    solidKind: 'rock',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'sakura',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 9.6,
  };
}

/** 14. Wind-Swept Alpine Pine (~13.2u tall — feathery windswept conifer needle boughs!). */
function buildWindsweptPine(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    // Gnarled wind-leaning alpine pine trunk + flared roots
    limbSegment(0, -0.58, 0, 0.55, 3.5, 0.1, 0.68, 0.46, 0x3b2a26, 0x5c443e, 7),
    limbSegment(0.55, 3.4, 0.1, 1.35, 7.6, 0.25, 0.46, 0.28, 0x4b3834, 0x6b524c, 7),
    limbSegment(1.35, 7.5, 0.25, 2.05, 11.4, 0.3, 0.28, 0.12, 0x59423e, 0x78605a, 6),
  ];

  const foliage: BufferGeometry[] = [];
  // Asymmetric wind-swept flat-tiered conifer boughs trailing downwind (+X)
  const pads: readonly { x: number; y: number; z: number; w: number; h: number }[] = [
    { x: 1.8, y: 4.9, z: -0.9, w: 4.1, h: 3.1 },
    { x: 2.35, y: 6.8, z: 0.95, w: 4.3, h: 3.2 },
    { x: 2.65, y: 8.8, z: -0.4, w: 3.8, h: 2.9 },
    { x: 2.9, y: 10.6, z: 0.42, w: 3.3, h: 2.6 },
    { x: 2.45, y: 12.1, z: 0.1, w: 2.7, h: 2.3 },
  ];
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i]!;
    solid.push(
      limbSegment(
        0.6 + i * 0.35,
        p.y - 0.5,
        0.15,
        p.x * 0.85,
        p.y - 0.08,
        p.z * 0.72,
        0.18,
        0.09,
        0x4f3a36,
        0x6e5650,
        5,
      ),
    );
    // 5 full layered windswept pine bough cards (drooping skirts + angled upper needles) so both side & top views look lush!
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + i * 0.85;
      const isUpper = k % 2 === 1;
      foliage.push(
        buildCurvedLeafCard(
          p.w * (isUpper ? 0.92 : 1.05),
          p.h * (isUpper ? 0.88 : 1.02),
          isUpper ? 0.36 : -0.4,
          p.x + Math.cos(a) * 0.35,
          p.y + (isUpper ? 0.32 : -0.1),
          p.z + Math.sin(a) * 0.35,
          isUpper ? -0.68 : 2.02,
          -a + Math.PI * 0.5,
          -0.06,
          0x88b8be,
          0xdcf2f5,
          2.0,
          8.5,
          0.15,
          4.8,
          FULL_UV,
          !isUpper,
        ),
      );
    }
  }

  return {
    kind: 'windswept_pine',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'pine',
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 13.2,
  };
}

/** 15. Celestial Standing-Stone Monolith & Stratified Alpine Slate Crags (~11.5u tall). */
function buildCelestialMonolith(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(1.75, 1), 0.16, 1.5, 1.3, 1.5, 0.5, -0.56),
      0x2b324d,
      0x6b7aa3,
      -0.9,
      0.18,
      0.4,
      0.12,
      0.4,
      0.18,
      1.25,
      0.78,
      1.1,
      'box',
      2.4,
    ),
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(1.4, 1), 0.15, 1.7, 1.4, 1.7, 1.9, -0.56),
      0x313957,
      0x7788b2,
      1.1,
      0.08,
      -0.45,
      -0.1,
      0.9,
      -0.22,
      1.15,
      0.85,
      0.95,
      'box',
      2.4,
    ),
    bakeSolidPart(
      new CylinderGeometry(0.62, 1.05, 8.7, 5),
      0x242a45,
      0x5f6e99,
      0,
      3.72,
      0,
      0,
      0.25,
      0.04,
      1,
      1,
      1,
      'box',
      2.4,
    ),
    bakeSolidPart(
      new ConeGeometry(0.62, 1.9, 5),
      0x505e87,
      0x90a3cf,
      0.17,
      8.92,
      0,
      0,
      0.25,
      0.04,
      1,
      1,
      1,
      'box',
      2.0,
    ),
    bakeSolidPart(
      new BoxGeometry(0.2, 6.2, 0.28),
      0x8c6eff,
      0xd4fcff,
      0.06,
      4.1,
      0.72,
      0.04,
      0,
      0.04,
      1,
      1,
      1,
      'box',
      1.8,
    ),
    bakeSolidPart(
      new OctahedronGeometry(0.76, 0),
      0x9e7aff,
      0xffffff,
      0.22,
      10.6,
      0,
      0,
      0,
      0,
      1,
      1,
      1,
      'box',
      1.5,
    ),
  ];

  return {
    kind: 'celestial_monolith',
    solidGeo: mergeParts(solid),
    solidKind: 'crystal',
    foliageGeo: null,
    foliageKind: null,
    isCrystalline: true,
    isGroundCover: false,
    baseHeight: 11.5,
  };
}

/** 16. Stratified Weathered Granite & Limestone Rock Outcrop (~3.6u tall). */
function buildRockOutcrop(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];
  const rocks: readonly {
    x: number;
    y: number;
    z: number;
    r: number;
    sx: number;
    sy: number;
    sz: number;
    ry: number;
    bot: number;
    top: number;
  }[] = [
    {
      x: -0.25,
      y: 0.62,
      z: 0.0,
      r: 1.48,
      sx: 1.28,
      sy: 0.92,
      sz: 1.12,
      ry: 0.3,
      bot: 0x4f565e,
      top: 0xb8c0c7,
    },
    {
      x: 1.05,
      y: 0.18,
      z: 0.55,
      r: 1.08,
      sx: 1.18,
      sy: 0.72,
      sz: 1.02,
      ry: 1.2,
      bot: 0x484f57,
      top: 0xa6aeb5,
    },
    {
      x: -1.15,
      y: 0.12,
      z: -0.58,
      r: 0.98,
      sx: 1.12,
      sy: 0.68,
      sz: 1.08,
      ry: 2.1,
      bot: 0x52595e,
      top: 0xadb5ba,
    },
    {
      x: 0.35,
      y: -0.14,
      z: -0.95,
      r: 0.74,
      sx: 1.2,
      sy: 0.58,
      sz: 0.95,
      ry: 0.8,
      bot: 0x4a524c,
      top: 0x9ca8a0,
    },
    {
      x: -0.55,
      y: -0.28,
      z: 1.08,
      r: 0.54,
      sx: 1.15,
      sy: 0.55,
      sz: 1.0,
      ry: 1.7,
      bot: 0x565c61,
      top: 0x9ea6ad,
    },
  ];
  for (let i = 0; i < rocks.length; i++) {
    const rk = rocks[i]!;
    solid.push(
      bakeSolidPart(
        sculptOrganic(new DodecahedronGeometry(rk.r, 1), 0.16, 1.6, 1.4, 1.6, i * 1.35, -0.56),
        rk.bot,
        rk.top,
        rk.x,
        rk.y,
        rk.z,
        0,
        rk.ry,
        0,
        rk.sx,
        rk.sy,
        rk.sz,
        'box',
        2.2,
      ),
    );
  }

  return {
    kind: 'rock_outcrop',
    solidGeo: mergeParts(solid),
    solidKind: 'rock',
    foliageGeo: null,
    foliageKind: null,
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 3.6,
  };
}

/** 17. Swaying Meadow Grass & Wildflower Tuft (~1.6u tall, pure alpha-tested grass cards!). */
function buildGrassWildflowerTuft(): BiomePropArchetype {
  const foliage: BufferGeometry[] = [];
  // 4 crossing curved meadow grass+wildflower cards tilted slightly outward so both side & top views look lush
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.28;
    const tilt = i % 2 === 0 ? 0.16 : -0.18;
    foliage.push(
      buildCurvedLeafCard(
        1.78,
        1.62 + (i % 2) * 0.22,
        0.24,
        Math.cos(a) * 0.12,
        -0.52,
        Math.sin(a) * 0.12,
        tilt,
        a,
        (i % 2 === 0 ? 1 : -1) * 0.08,
        0x9eb892,
        0xf5ffe8,
        0,
        0.2,
        0,
        1.6,
        GRASS_PANEL_UV,
        true,
      ),
    );
  }

  return {
    kind: 'grass_wildflower_tuft',
    solidGeo: null,
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'grassFern',
    isCrystalline: false,
    isGroundCover: true,
    baseHeight: 1.65,
  };
}

/** 18. Riverbank Cattail Reed Tuft (~2.15u tall). */
function buildRiverReedTuft(): BiomePropArchetype {
  const solid: BufferGeometry[] = [
    // Smooth river pebbles at water's edge
    bakeSolidPart(
      new DodecahedronGeometry(0.24, 0),
      0x5c666e,
      0x9aa4ab,
      -0.32,
      -0.44,
      0.26,
      0,
      0.4,
      0,
      1.2,
      0.52,
      1.0,
      'box',
      1.2,
    ),
    bakeSolidPart(
      new DodecahedronGeometry(0.19, 0),
      0x535d63,
      0x8d979e,
      0.3,
      -0.46,
      -0.22,
      0,
      1.2,
      0,
      1.1,
      0.48,
      1.0,
      'box',
      1.2,
    ),
  ];

  // 4 upright cattail stalks with cylindrical velvety dark-brown seed spikes
  const stalks: readonly { x: number; z: number; h: number }[] = [
    { x: -0.12, z: 0.1, h: 2.05 },
    { x: 0.2, z: -0.1, h: 1.8 },
    { x: -0.2, z: -0.2, h: 1.58 },
    { x: 0.08, z: 0.22, h: 1.68 },
  ];
  for (const st of stalks) {
    solid.push(
      bakeSolidPart(
        new CylinderGeometry(0.032, 0.045, st.h, 5),
        0x3b7838,
        0x72ad52,
        st.x,
        -0.5 + st.h * 0.5,
        st.z,
        0,
        0,
        0,
        1,
        1,
        1,
        'bark',
        1.4,
      ),
      bakeSolidPart(
        new CylinderGeometry(0.082, 0.082, 0.42, 6),
        0x452613,
        0x6e4022,
        st.x,
        -0.5 + st.h - 0.28,
        st.z,
        0,
        0,
        0,
        1,
        1,
        1,
        'bark',
        1.0,
      ),
    );
  }

  // 4 crossing curved tall marsh sedge grass cards
  const foliage: BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.18;
    foliage.push(
      buildCurvedLeafCard(
        1.55,
        1.85,
        0.22,
        0,
        -0.52,
        0,
        i % 2 === 0 ? 0.14 : -0.14,
        a,
        0,
        0x5a914c,
        0xbbe686,
        0,
        0.4,
        0,
        1.8,
        GRASS_PANEL_UV,
        true,
      ),
    );
  }

  return {
    kind: 'river_reed_tuft',
    solidGeo: mergeParts(solid),
    solidKind: 'bark',
    foliageGeo: mergeParts(foliage),
    foliageKind: 'grassFern',
    isCrystalline: false,
    isGroundCover: true,
    baseHeight: 2.15,
  };
}

/** 19. Scenic Rolling Hillock / Natural Stratified Earth & Boulder Mound (~2.1u base height). */
function buildRollingHillock(): BiomePropArchetype {
  const solid: BufferGeometry[] = [];

  const lobes: readonly {
    x: number;
    z: number;
    r: number;
    sx: number;
    sy: number;
    sz: number;
    ph: number;
  }[] = [
    { x: 0.0, z: 0.0, r: 3.45, sx: 1.24, sy: 0.58, sz: 1.1, ph: 0.3 },
    { x: -1.6, z: 0.75, r: 2.55, sx: 1.18, sy: 0.52, sz: 1.1, ph: 1.8 },
    { x: 1.55, z: -0.65, r: 2.35, sx: 1.14, sy: 0.46, sz: 1.06, ph: 3.1 },
  ];
  for (const lb of lobes) {
    const raw = new SphereGeometry(lb.r, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
    sculptOrganic(raw, 0.14, 0.65, 0.85, 0.65, lb.ph, -0.08);
    solid.push(
      bakeSolidPart(
        raw,
        0x878377,
        0xedf2e6,
        lb.x,
        -0.56,
        lb.z,
        0,
        lb.ph * 0.4,
        0,
        lb.sx,
        lb.sy,
        lb.sz,
        'box',
        4.5,
      ),
    );
  }

  solid.push(
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(0.95, 1), 0.15, 1.5, 1.3, 1.5, 0.6, -0.5),
      0x6b7178,
      0xc0c8cf,
      2.2,
      -0.14,
      1.1,
      0.1,
      0.6,
      0,
      1.3,
      0.7,
      1.05,
      'box',
      2.2,
    ),
    bakeSolidPart(
      sculptOrganic(new DodecahedronGeometry(0.8, 1), 0.15, 1.6, 1.4, 1.6, 2.2, -0.5),
      0x666c73,
      0xb6bec5,
      -2.3,
      -0.2,
      -0.95,
      0,
      1.4,
      -0.1,
      1.2,
      0.65,
      1.0,
      'box',
      2.2,
    ),
  );

  return {
    kind: 'rolling_hillock',
    solidGeo: mergeParts(solid),
    solidKind: 'rock',
    foliageGeo: null,
    foliageKind: null,
    isCrystalline: false,
    isGroundCover: false,
    baseHeight: 2.1,
  };
}

/** Build all 20 photorealistic 2-layer solid+foliage botanical biome prop archetypes. */
export function buildBiomePropArchetypes(): BiomePropArchetype[] {
  return [
    buildBroadleafOak(),
    buildRoyalCypress(),
    buildRainforestButtressTree(),
    buildMossyLogMushrooms(),
    buildRainforestFern(),
    buildWeepingSakura(),
    buildBambooGrove(),
    buildStoneLantern(),
    buildSnowSpruce(),
    buildGlacialCrag(),
    buildCoconutPalm(),
    buildCoastalCoralRock(),
    buildOrchardTree(),
    buildCandyOrchardSpire(),
    buildWindsweptPine(),
    buildCelestialMonolith(),
    buildRockOutcrop(),
    buildGrassWildflowerTuft(),
    buildRiverReedTuft(),
    buildRollingHillock(),
  ];
}

/** Backwards-compatible alias for `buildBiomePropArchetypes`. */
export const createBiomePropArchetypes = buildBiomePropArchetypes;
