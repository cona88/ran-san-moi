import {
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Quaternion,
  RingGeometry,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShelterHouse, ShelterKind } from '../core/types';
import {
  applyPbrSurface,
  enableShadowsOnObject,
  generateBoxUVs,
  type PbrSurfaceKind,
} from './pbrMaterials';

const UP_AXIS = new Vector3(0, 1, 0);
const SEG_DIR = new Vector3();

function boxUv<T extends BufferGeometry>(geo: T, tileWorldSize = 4): T {
  generateBoxUVs(geo, tileWorldSize);
  return geo;
}

function pbrMat(
  mat: MeshStandardMaterial,
  kind: PbrSurfaceKind,
  options?: {
    readonly bumpScale?: number;
    readonly normalScale?: number;
    readonly envMapIntensity?: number;
  },
): MeshStandardMaterial {
  return applyPbrSurface(mat, kind, options);
}

function markGroundOverlay(mesh: Mesh): Mesh {
  mesh.userData['noShadowCast'] = true;
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}

function markGlowDecor<T extends Mesh>(mesh: T): T {
  mesh.userData['noShadowCast'] = true;
  mesh.userData['noShadowReceive'] = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return mesh;
}

export interface CastlePrecinctHandle {
  readonly kind: ShelterKind;
  readonly group: Group;
  readonly shimmerRings: readonly {
    mesh: Mesh;
    baseOpacity: number;
    speed: number;
    phase: number;
    rotateSpeed: number;
  }[];
  readonly waveRings: readonly {
    mesh: Mesh;
    baseScale: number;
    baseOpacity: number;
    speed: number;
    phase: number;
  }[];
  readonly fountainJets: readonly {
    mesh: Mesh;
    baseY: number;
    amplitude: number;
    speed: number;
    phase: number;
  }[];
  readonly swayProps: readonly {
    obj: Group | Mesh;
    axis: 'x' | 'z';
    baseRot: number;
    amplitude: number;
    speed: number;
    phase: number;
  }[];
  readonly spinRings: readonly {
    mesh: Mesh;
    axis: 'x' | 'y' | 'z';
    speed: number;
  }[];
  readonly glowOrbs: readonly {
    mat: MeshStandardMaterial;
    baseIntensity: number;
    amplitude: number;
    speed: number;
    phase: number;
  }[];
  readonly mistRings: readonly {
    mesh: Mesh;
    baseY: number;
    baseOpacity: number;
    rotateSpeed: number;
    phase: number;
  }[];
  readonly bobItems: readonly {
    mesh: Mesh;
    baseY: number;
    amplitude: number;
    speed: number;
    phase: number;
  }[];
  readonly sparkleOrbs: readonly {
    mesh: Mesh;
    centerX: number;
    centerZ: number;
    orbitRadius: number;
    baseY: number;
    bobAmp: number;
    orbitSpeed: number;
    bobSpeed: number;
    phase: number;
  }[];
}

const PRECINCT_BY_HOUSE = new WeakMap<Group, CastlePrecinctHandle>();

/** Deterministic pseudo-random helper in [0, 1) so visuals never use Math.random(). */
function hash01(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/** Returns true if polar angle lies inside one of the 4 wide cardinal snake avenues. */
function isCardinalCorridor(angle: number, halfWidthRad = 0.34): boolean {
  const twoPi = Math.PI * 2;
  const a = ((angle % twoPi) + twoPi) % twoPi;
  for (let k = 0; k < 4; k++) {
    const target = (k * Math.PI) / 2;
    let diff = Math.abs(a - target);
    if (diff > Math.PI) diff = twoPi - diff;
    if (diff < halfWidthRad) return true;
  }
  return false;
}

/** Returns true if (x, z) lies inside the wide front (+Z) or side cardinal snake corridors. */
function isInPathway(x: number, z: number, frontHalfW = 3.0, sideHalfW = 2.4): boolean {
  if (z > 0 && Math.abs(x) < frontHalfW) return true;
  if (Math.abs(x) < sideHalfW || Math.abs(z) < sideHalfW) return true;
  return false;
}

interface MutablePrecinctCtx {
  handle: CastlePrecinctHandle;
  shimmerRings: CastlePrecinctHandle['shimmerRings'][number][];
  waveRings: CastlePrecinctHandle['waveRings'][number][];
  fountainJets: CastlePrecinctHandle['fountainJets'][number][];
  swayProps: CastlePrecinctHandle['swayProps'][number][];
  spinRings: CastlePrecinctHandle['spinRings'][number][];
  glowOrbs: CastlePrecinctHandle['glowOrbs'][number][];
  mistRings: CastlePrecinctHandle['mistRings'][number][];
  bobItems: CastlePrecinctHandle['bobItems'][number][];
  sparkleOrbs: CastlePrecinctHandle['sparkleOrbs'][number][];
}

function createMutableHandle(kind: ShelterKind, group: Group): MutablePrecinctCtx {
  const shimmerRings: CastlePrecinctHandle['shimmerRings'][number][] = [];
  const waveRings: CastlePrecinctHandle['waveRings'][number][] = [];
  const fountainJets: CastlePrecinctHandle['fountainJets'][number][] = [];
  const swayProps: CastlePrecinctHandle['swayProps'][number][] = [];
  const spinRings: CastlePrecinctHandle['spinRings'][number][] = [];
  const glowOrbs: CastlePrecinctHandle['glowOrbs'][number][] = [];
  const mistRings: CastlePrecinctHandle['mistRings'][number][] = [];
  const bobItems: CastlePrecinctHandle['bobItems'][number][] = [];
  const sparkleOrbs: CastlePrecinctHandle['sparkleOrbs'][number][] = [];
  return {
    handle: {
      kind,
      group,
      shimmerRings,
      waveRings,
      fountainJets,
      swayProps,
      spinRings,
      glowOrbs,
      mistRings,
      bobItems,
      sparkleOrbs,
    },
    shimmerRings,
    waveRings,
    fountainJets,
    swayProps,
    spinRings,
    glowOrbs,
    mistRings,
    bobItems,
    sparkleOrbs,
  };
}

/** Create staggered twinkling HDR emissive bulb materials for fairytale string-light garlands. */
function createTwinkleBulbMats(
  colors: readonly number[],
  ctx: MutablePrecinctCtx,
  baseIntensity = 1.52,
  amplitude = 0.24,
): MeshStandardMaterial[] {
  const mats: MeshStandardMaterial[] = [];
  for (let i = 0; i < colors.length; i++) {
    const hex = colors[i]!;
    const mat = new MeshStandardMaterial({
      color: 0xfffef5,
      emissive: hex,
      emissiveIntensity: baseIntensity,
      roughness: 0.12,
      metalness: 0.05,
    });
    mats.push(mat);
    ctx.glowOrbs.push({
      mat,
      baseIntensity,
      amplitude,
      speed: 2.8 + (i % 3) * 0.9,
      phase: i * 1.45,
    });
  }
  return mats;
}

/**
 * Drape a graceful catenary fairytale string-light garland between two 3D points with
 * slender golden cord segments and bright HDR glowing fairy-light bulbs.
 */
function addPrecinctFairyGarland(
  parent: Group,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  sag: number,
  bulbCount: number,
  cordMat: MeshStandardMaterial,
  bulbMats: readonly MeshStandardMaterial[],
  bulbGeo: BufferGeometry,
  cordGeo: BufferGeometry,
): void {
  const segs = Math.max(4, bulbCount + 1);
  let px = ax;
  let py = ay;
  let pz = az;

  for (let i = 1; i <= segs; i++) {
    const t = i / segs;
    const nx = ax + (bx - ax) * t;
    const ny = ay + (by - ay) * t - 4 * t * (1 - t) * sag;
    const nz = az + (bz - az) * t;

    const dx = nx - px;
    const dy = ny - py;
    const dz = nz - pz;
    const len = Math.hypot(dx, dy, dz);
    if (len > 1e-4) {
      const seg = markGlowDecor(new Mesh(cordGeo, cordMat));
      seg.position.set((px + nx) * 0.5, (py + ny) * 0.5, (pz + nz) * 0.5);
      seg.scale.set(1, len, 1);
      SEG_DIR.set(dx / len, dy / len, dz / len);
      seg.quaternion.setFromUnitVectors(UP_AXIS, SEG_DIR);
      parent.add(seg);
    }

    if (i < segs) {
      const bulb = markGlowDecor(new Mesh(bulbGeo, bulbMats[(i - 1) % bulbMats.length]!));
      bulb.position.set(nx, ny - 0.1, nz);
      parent.add(bulb);
    }

    px = nx;
    py = ny;
    pz = nz;
  }
}

/**
 * Add a glowing floating lotus water lantern (đèn hoa sen) with emerald lily pad,
 * translucent pastel petals, HDR golden candle heart, and soft water reflection ring.
 */
function addFloatingLotusLantern(
  parent: Group,
  x: number,
  y: number,
  z: number,
  petalMat: MeshStandardMaterial,
  coreMat: MeshStandardMaterial,
  padMat: MeshStandardMaterial,
  haloMat: MeshBasicMaterial,
  ctx: MutablePrecinctCtx,
  phase: number,
  scale = 1.0,
): void {
  const core = markGlowDecor(new Mesh(new OctahedronGeometry(0.14 * scale, 0), coreMat));
  core.position.set(x, y + 0.16 * scale, z);

  const pad = markGroundOverlay(
    new Mesh(new CircleGeometry(0.46 * scale, 12, 0.22, Math.PI * 1.84), padMat),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = -0.13 * scale;
  core.add(pad);

  const halo = markGlowDecor(new Mesh(new RingGeometry(0.24 * scale, 0.62 * scale, 16), haloMat));
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.14 * scale;
  core.add(halo);

  const petalGeo = new SphereGeometry(0.17 * scale, 7, 5);
  petalGeo.scale(0.68, 1.32, 0.34);
  for (let p = 0; p < 6; p++) {
    const pa = (p / 6) * Math.PI * 2;
    const petal = markGlowDecor(new Mesh(petalGeo, petalMat));
    petal.position.set(Math.cos(pa) * 0.2 * scale, -0.02 * scale, Math.sin(pa) * 0.2 * scale);
    petal.rotation.y = -pa + Math.PI / 2;
    petal.rotation.x = 0.62;
    core.add(petal);
  }

  parent.add(core);
  ctx.bobItems.push({
    mesh: core,
    baseY: y + 0.16 * scale,
    amplitude: 0.045,
    speed: 2.1 + (phase % 0.8),
    phase,
  });
}

/**
 * Upgrade any courtyard fountain or water basin with sparkling translucent parabolic
 * crystal water arcs, expanding water-surface mist shimmer rings, and dancing spray pearls.
 */
function addSparklingFountainArcs(
  parent: Group,
  x: number,
  y: number,
  z: number,
  arcCount: number,
  spreadR: number,
  arcHeight: number,
  waterHex: number,
  ctx: MutablePrecinctCtx,
  phaseOffset: number,
): void {
  const arcMat = new MeshStandardMaterial({
    color: 0xeaffff,
    emissive: waterHex,
    emissiveIntensity: 0.92,
    transparent: true,
    opacity: 0.78,
    roughness: 0.06,
    metalness: 0.12,
  });
  const arcGeo = new TorusGeometry(spreadR * 0.5, 0.048, 6, 14, Math.PI);
  const sprayGeo = new OctahedronGeometry(0.095, 0);
  const mistMat = new MeshBasicMaterial({
    color: 0xdffeff,
    transparent: true,
    opacity: 0.44,
    side: DoubleSide,
    depthWrite: false,
  });

  const grp = new Group();
  grp.position.set(x, y, z);

  for (let i = 0; i < arcCount; i++) {
    const a = (i / arcCount) * Math.PI * 2 + phaseOffset * 0.35;
    const arc = markGlowDecor(new Mesh(arcGeo, arcMat));
    arc.position.set(Math.cos(a) * spreadR * 0.5, arcHeight * 0.36, Math.sin(a) * spreadR * 0.5);
    arc.rotation.y = -a;
    arc.scale.set(1, arcHeight / Math.max(0.3, spreadR * 0.5), 1);
    grp.add(arc);

    const drop = markGlowDecor(new Mesh(sprayGeo, arcMat));
    drop.position.set(Math.cos(a) * spreadR * 0.88, 0.18, Math.sin(a) * spreadR * 0.88);
    grp.add(drop);
    ctx.fountainJets.push({
      mesh: drop,
      baseY: 0.18,
      amplitude: 0.24,
      speed: 5.2,
      phase: phaseOffset + i * 0.95,
    });
  }

  const mistRing = markGlowDecor(
    new Mesh(new RingGeometry(spreadR * 0.45, spreadR * 0.96, 20), mistMat),
  );
  mistRing.rotation.x = -Math.PI / 2;
  mistRing.position.y = 0.06;
  grp.add(mistRing);
  ctx.waveRings.push({
    mesh: mistRing,
    baseScale: 1.0,
    baseOpacity: 0.38,
    speed: 2.8,
    phase: phaseOffset,
  });

  ctx.glowOrbs.push({
    mat: arcMat,
    baseIntensity: 0.92,
    amplitude: 0.34,
    speed: 3.6,
    phase: phaseOffset,
  });

  parent.add(grp);
}

/**
 * Add lush climbing rose & weeping wisteria blossom clusters along a railing or arch span.
 */
function addClimbingFloralCluster(
  parent: Group,
  x: number,
  y: number,
  z: number,
  spanLen: number,
  rotY: number,
  roseMat: MeshStandardMaterial,
  wisteriaMat: MeshStandardMaterial,
  vineMat: MeshStandardMaterial,
  count = 6,
): void {
  const grp = new Group();
  grp.position.set(x, y, z);
  grp.rotation.y = rotY;

  const vine = new Mesh(new BoxGeometry(0.14, 0.1, spanLen), vineMat);
  grp.add(vine);

  const bloomGeo = new SphereGeometry(0.16, 7, 6);
  const droopGeo = new ConeGeometry(0.12, 0.38, 6);
  for (let i = 0; i < count; i++) {
    const t = count > 1 ? i / (count - 1) - 0.5 : 0;
    const bz = t * spanLen * 0.9;
    const isWisteria = i % 2 === 1;
    const bloom = new Mesh(bloomGeo, isWisteria ? wisteriaMat : roseMat);
    bloom.position.set((i % 2 === 0 ? 1 : -1) * 0.08, 0.08 + (i % 3) * 0.05, bz);
    grp.add(bloom);

    if (isWisteria) {
      const droop = new Mesh(droopGeo, wisteriaMat);
      droop.rotation.x = Math.PI;
      droop.position.set((i % 2 === 0 ? 1 : -1) * 0.11, -0.18, bz);
      grp.add(droop);
    }
  }
  parent.add(grp);
}

/**
 * Add gently drifting warm/pastel fairytale sparkle orbs orbiting across a castle courtyard.
 */
function addCourtyardSparkleOrbs(
  parent: Group,
  minR: number,
  maxR: number,
  count: number,
  paletteHexes: readonly number[],
  minY: number,
  maxY: number,
  ctx: MutablePrecinctCtx,
): void {
  const orbMats = createTwinkleBulbMats(paletteHexes, ctx, 1.58, 0.3);
  const orbGeo = new OctahedronGeometry(0.15, 0);

  for (let i = 0; i < count; i++) {
    const mat = orbMats[i % orbMats.length]!;
    const orb = markGlowDecor(new Mesh(orbGeo, mat));
    const orbitRadius = minR + hash01(i * 4.7 + minR) * (maxR - minR);
    const baseY = minY + hash01(i * 8.3 + maxR) * (maxY - minY);
    const phase = (i / count) * Math.PI * 2 + hash01(i * 2.1);
    const scale = 0.72 + hash01(i * 6.9) * 0.55;
    orb.scale.setScalar(scale);
    orb.position.set(Math.cos(phase) * orbitRadius, baseY, Math.sin(phase) * orbitRadius);
    parent.add(orb);

    ctx.sparkleOrbs.push({
      mesh: orb,
      centerX: 0,
      centerZ: 0,
      orbitRadius,
      baseY,
      bobAmp: 0.34 + (i % 3) * 0.14,
      orbitSpeed: (i % 2 === 0 ? 1 : -1) * (0.14 + (i % 4) * 0.045),
      bobSpeed: 1.7 + (i % 3) * 0.55,
      phase,
    });
  }
}

/**
 * 1. `castle` (0,0 — Temperate Royal Meadow):
 * Circular reflecting stone moat ring around plinth (`r = 12.2..14.4`) with 4 arched marble
 * bridges, manicured emerald hedge parterres, slender courtyard cypresses, twin tiered marble
 * fountains with shimmering water jets, stone balustrade segments, warm glowing lanterns.
 * Kept within `r <= 16.3` so it integrates cleanly inside the outer world moat (`r = 16.6..19.6`).
 */
function buildRoyalCastlePrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_castle';
  const ctx = createMutableHandle('castle', group);
  const R = Math.max(14, shelter.radius);

  const stoneMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xf4eee6,
      emissive: 0x3b332d,
      emissiveIntensity: 0.03,
      roughness: 0.78,
      metalness: 0.05,
    }),
    'stoneMasonry',
    { bumpScale: 0.18, envMapIntensity: 0.78 },
  );
  const marbleMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xf8f4ee,
      emissive: 0x3b332d,
      emissiveIntensity: 0.03,
      roughness: 0.3,
      metalness: 0.06,
    }),
    'marble',
    { bumpScale: 0.08, envMapIntensity: 0.85 },
  );
  const trimGoldMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffd57e,
      emissive: 0xffab40,
      emissiveIntensity: 0.12,
      roughness: 0.2,
      metalness: 0.84,
    }),
    'agedMetal',
    { bumpScale: 0.06, envMapIntensity: 1.25 },
  );
  const moatWaterMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x1eb9ed,
      emissive: 0x0a729c,
      emissiveIntensity: 0.16,
      roughness: 0.08,
      metalness: 0.16,
      transparent: true,
      opacity: 0.9,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'waterNormal',
    { normalScale: 0.5, envMapIntensity: 1.48 },
  );
  const shimmerMat = new MeshBasicMaterial({
    color: 0xcffafe,
    transparent: true,
    opacity: 0.3,
    side: DoubleSide,
    depthWrite: false,
  });
  const hedgeMat = new MeshStandardMaterial({
    color: 0x2e8b57,
    emissive: 0x14532d,
    emissiveIntensity: 0.05,
    roughness: 0.8,
    envMapIntensity: 0.65,
  });
  const cypressMat = new MeshStandardMaterial({
    color: 0x1f6b43,
    emissive: 0x0f3d25,
    emissiveIntensity: 0.04,
    roughness: 0.82,
    envMapIntensity: 0.65,
  });
  const trunkMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x6d4c3d,
      roughness: 0.86,
    }),
    'bark',
    { bumpScale: 0.2, envMapIntensity: 0.65 },
  );

  // Circular reflecting stone moat ring (r = 12.2..14.4)
  const moatWater = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(12.22, 14.38, 64), 4.5), moatWaterMat),
  );
  moatWater.rotation.x = -Math.PI / 2;
  moatWater.position.y = 0.012;
  group.add(moatWater);

  const moatShimmer = new Mesh(new RingGeometry(12.6, 14.0, 56), shimmerMat);
  moatShimmer.rotation.x = -Math.PI / 2;
  moatShimmer.position.y = 0.017;
  group.add(moatShimmer);
  ctx.shimmerRings.push({
    mesh: moatShimmer,
    baseOpacity: 0.26,
    speed: 2.0,
    phase: 0,
    rotateSpeed: 0.12,
  });

  const innerCurb = new Mesh(boxUv(new TorusGeometry(12.2, 0.16, 8, 56), 3.0), stoneMat);
  innerCurb.rotation.x = Math.PI / 2;
  innerCurb.scale.set(1, 1, 0.55);
  innerCurb.position.y = 0.06;
  const outerCurb = new Mesh(boxUv(new TorusGeometry(14.42, 0.18, 8, 56), 3.0), stoneMat);
  outerCurb.rotation.x = Math.PI / 2;
  outerCurb.scale.set(1, 1, 0.55);
  outerCurb.position.y = 0.07;
  group.add(innerCurb, outerCurb);

  // 4 Arched Marble Bridges (front/back/left/right) spanning r = 11.7..14.9
  const bridgeRampGeo = boxUv(new BoxGeometry(2.7, 0.14, 1.05), 3.0);
  const bridgeSpanGeo = boxUv(new BoxGeometry(2.7, 0.16, 1.55), 3.0);
  const railGeo = boxUv(new BoxGeometry(0.16, 0.36, 3.25), 2.5);
  const postGeo = boxUv(new CylinderGeometry(0.14, 0.17, 0.62, 8), 2.0);
  const finialGeo = new SphereGeometry(0.14, 8, 8);

  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2;
    const bridge = new Group();
    bridge.rotation.y = yaw;
    bridge.position.set(Math.sin(yaw) * 13.3, 0, Math.cos(yaw) * 13.3);

    const centerSpan = new Mesh(bridgeSpanGeo, stoneMat);
    centerSpan.position.set(0, 0.26, 0);
    const rampIn = new Mesh(bridgeRampGeo, stoneMat);
    rampIn.position.set(0, 0.14, -1.1);
    rampIn.rotation.x = -0.22;
    const rampOut = new Mesh(bridgeRampGeo, stoneMat);
    rampOut.position.set(0, 0.14, 1.1);
    rampOut.rotation.x = 0.22;
    bridge.add(centerSpan, rampIn, rampOut);

    for (const side of [-1, 1] as const) {
      const rail = new Mesh(railGeo, marbleMat);
      rail.position.set(side * 1.32, 0.38, 0);
      bridge.add(rail);
      for (const end of [-1.52, 1.52] as const) {
        const post = new Mesh(postGeo, marbleMat);
        post.position.set(side * 1.32, 0.34, end);
        const cap = new Mesh(finialGeo, trimGoldMat);
        cap.position.set(side * 1.32, 0.72, end);
        bridge.add(post, cap);
      }
    }
    group.add(bridge);
  }

  // Stone balustrade segments + manicured emerald hedge parterres around r = 14.7..15.7
  const balusterGeo = boxUv(new CylinderGeometry(0.08, 0.1, 0.44, 8), 2.0);
  const topRailGeo = boxUv(new BoxGeometry(1.15, 0.1, 0.2), 2.5);
  const hedgeArcGeo = new BoxGeometry(2.2, 0.44, 0.78);
  const flowerBedGeo = new SphereGeometry(0.15, 8, 6);
  const rosePinkMat = new MeshStandardMaterial({
    color: 0xff6b9d,
    emissive: 0xd81b60,
    emissiveIntensity: 0.14,
    roughness: 0.45,
    envMapIntensity: 0.75,
  });

  for (let q = 0; q < 4; q++) {
    const qCenter = q * (Math.PI / 2) + Math.PI / 4;

    // 4 balustrade posts/rails along each diagonal arc outside moat
    for (let s = -1; s <= 1; s++) {
      const a = qCenter + s * 0.22;
      if (isCardinalCorridor(a, 0.34)) continue;
      const rBal = 14.72;
      const bx = Math.cos(a) * rBal;
      const bz = Math.sin(a) * rBal;

      const post = new Mesh(balusterGeo, stoneMat);
      post.position.set(bx, 0.22, bz);
      const rail = new Mesh(topRailGeo, stoneMat);
      rail.position.set(bx, 0.46, bz);
      rail.rotation.y = -a + Math.PI / 2;
      group.add(post, rail);
    }

    // Manicured emerald hedge parterres flanking each diagonal quadrant
    for (const off of [-0.28, 0.28] as const) {
      const ha = qCenter + off;
      if (isCardinalCorridor(ha, 0.34)) continue;
      const rH = Math.min(15.4, R - 0.55);
      const hx = Math.cos(ha) * rH;
      const hz = Math.sin(ha) * rH;

      const hedge = new Mesh(hedgeArcGeo, hedgeMat);
      hedge.position.set(hx, 0.22, hz);
      hedge.rotation.y = -ha + Math.PI / 2;
      group.add(hedge);

      for (let f = -1; f <= 1; f += 2) {
        const rose = new Mesh(flowerBedGeo, rosePinkMat);
        rose.position.set(
          hx + Math.cos(ha + Math.PI / 2) * f * 0.55,
          0.46,
          hz + Math.sin(ha + Math.PI / 2) * f * 0.55,
        );
        group.add(rose);
      }
    }
  }

  // Slender courtyard cypresses in the 4 diagonal courtyard corners (kept concise near dome rim)
  const cypressTrunkGeo = new CylinderGeometry(0.11, 0.15, 0.65, 8);
  const cypressLowerGeo = new ConeGeometry(0.55, 1.85, 10);
  const cypressUpperGeo = new ConeGeometry(0.38, 1.45, 10);
  const cypressAngles = [Math.PI * 0.21, Math.PI * 0.79, Math.PI * 1.21, Math.PI * 1.79];
  for (let i = 0; i < cypressAngles.length; i++) {
    const a = cypressAngles[i]!;
    const rC = R - 0.7;
    const cx = Math.cos(a) * rC;
    const cz = Math.sin(a) * rC;
    const tree = new Group();
    tree.position.set(cx, 0, cz);

    const trunk = new Mesh(cypressTrunkGeo, trunkMat);
    trunk.position.y = 0.32;
    const lower = new Mesh(cypressLowerGeo, cypressMat);
    lower.position.y = 1.35;
    const upper = new Mesh(cypressUpperGeo, cypressMat);
    upper.position.y = 2.35;
    tree.add(trunk, lower, upper);
    group.add(tree);

    ctx.swayProps.push({
      obj: tree,
      axis: 'z',
      baseRot: 0,
      amplitude: 0.035,
      speed: 1.5,
      phase: i * 1.3,
    });
  }

  // Twin tiered marble fountains with shimmering water jets (NW & NE or Front-Left & Front-Right diagonals)
  const fountainBasinGeo = boxUv(new CylinderGeometry(1.05, 1.18, 0.28, 18), 2.5);
  const fountainPoolGeo = boxUv(new CircleGeometry(0.92, 18), 2.0);
  const fountainColGeo = boxUv(new CylinderGeometry(0.22, 0.3, 0.85, 12), 2.0);
  const fountainUpperGeo = boxUv(new CylinderGeometry(0.55, 0.35, 0.2, 16), 2.0);
  const fountainJetGeo = new ConeGeometry(0.18, 0.9, 10);
  const jetDropGeo = new SphereGeometry(0.1, 8, 6);
  const jetMat = new MeshStandardMaterial({
    color: 0xe0f7fa,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.32,
    transparent: true,
    opacity: 0.82,
    roughness: 0.08,
    metalness: 0.12,
    envMapIntensity: 1.4,
  });

  const fountainAngles = [Math.PI * 0.31, Math.PI * 0.69];
  for (let f = 0; f < fountainAngles.length; f++) {
    const fa = fountainAngles[f]!;
    const fr = R - 0.75;
    const fGrp = new Group();
    fGrp.position.set(Math.cos(fa) * fr, 0, Math.sin(fa) * fr);

    const basin = new Mesh(fountainBasinGeo, marbleMat);
    basin.position.y = 0.14;
    const pool = markGroundOverlay(new Mesh(fountainPoolGeo, moatWaterMat));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = 0.29;
    const col = new Mesh(fountainColGeo, marbleMat);
    col.position.y = 0.65;
    const upper = new Mesh(fountainUpperGeo, marbleMat);
    upper.position.y = 1.05;
    const jet = new Mesh(fountainJetGeo, jetMat);
    jet.position.y = 1.55;
    fGrp.add(basin, pool, col, upper, jet);

    ctx.fountainJets.push({
      mesh: jet,
      baseY: 1.55,
      amplitude: 0.18,
      speed: 4.5,
      phase: f * 1.4,
    });

    for (let d = 0; d < 4; d++) {
      const da = (d / 4) * Math.PI * 2;
      const drop = new Mesh(jetDropGeo, jetMat);
      drop.position.set(Math.cos(da) * 0.38, 1.28, Math.sin(da) * 0.38);
      fGrp.add(drop);
      ctx.fountainJets.push({
        mesh: drop,
        baseY: 1.28,
        amplitude: 0.22,
        speed: 5.5,
        phase: f + d * 0.9,
      });
    }

    group.add(fGrp);

    // Sparkling translucent crystal water arcs & expanding mist shimmer rings on each fountain!
    addSparklingFountainArcs(
      group,
      Math.cos(fa) * fr,
      0.34,
      Math.sin(fa) * fr,
      4,
      0.86,
      1.12,
      0x5ce1ff,
      ctx,
      f * 1.7,
    );
  }

  // Warm glowing courtyard lanterns flanking the 4 bridge entrances + fairytale string-light garlands!
  const lampPostGeo = boxUv(new CylinderGeometry(0.07, 0.11, 1.5, 8), 2.0);
  const lampOrbGeo = new OctahedronGeometry(0.24, 0);
  const garlandCordGeo = new CylinderGeometry(0.022, 0.022, 1, 5);
  const garlandBulbGeo = new OctahedronGeometry(0.14, 0);
  const garlandBulbMats = createTwinkleBulbMats([0xffd970, 0xffeeb0, 0xff9ed6], ctx, 1.55, 0.26);
  const bridgeVineMat = new MeshStandardMaterial({
    color: 0x2f8f4e,
    emissive: 0x165e2d,
    emissiveIntensity: 0.08,
    roughness: 0.72,
  });
  const bridgeRoseMat = new MeshStandardMaterial({
    color: 0xff6da8,
    emissive: 0xff3b8b,
    emissiveIntensity: 0.28,
    roughness: 0.36,
  });
  const bridgeWisteriaMat = new MeshStandardMaterial({
    color: 0xc996ff,
    emissive: 0x9b51e0,
    emissiveIntensity: 0.28,
    roughness: 0.36,
  });

  const bridgeLanternTips: [number, number, number][] = [];
  for (let b = 0; b < 4; b++) {
    const yaw = (b * Math.PI) / 2;
    const bxCenter = Math.sin(yaw) * 13.3;
    const bzCenter = Math.cos(yaw) * 13.3;

    // Lush climbing rose & wisteria garlands wreathing both marble bridge rails
    for (const side of [-1, 1] as const) {
      addClimbingFloralCluster(
        group,
        bxCenter + Math.cos(yaw) * side * 1.4,
        0.58,
        bzCenter - Math.sin(yaw) * side * 1.4,
        2.9,
        yaw,
        bridgeRoseMat,
        bridgeWisteriaMat,
        bridgeVineMat,
        6,
      );
    }

    for (const side of [-1, 1] as const) {
      const lx = Math.sin(yaw) * 14.9 + Math.cos(yaw) * side * 1.95;
      const lz = Math.cos(yaw) * 14.9 - Math.sin(yaw) * side * 1.95;

      const orbMat = new MeshStandardMaterial({
        color: 0xfffdf0,
        emissive: 0xffc65c,
        emissiveIntensity: 1.52,
        roughness: 0.12,
      });
      const post = new Mesh(lampPostGeo, trimGoldMat);
      post.position.set(lx, 0.75, lz);
      const orb = markGlowDecor(new Mesh(lampOrbGeo, orbMat));
      orb.position.set(lx, 1.62, lz);
      group.add(post, orb);

      bridgeLanternTips.push([lx, 1.58, lz]);
      ctx.glowOrbs.push({
        mat: orbMat,
        baseIntensity: 1.52,
        amplitude: 0.24,
        speed: 3.4,
        phase: b * 1.1 + side * 0.5,
      });

      // Festive catenary fairy-light swag linking each outer bridge lantern to the inner bridge post
      const innerX = Math.sin(yaw) * 11.9 + Math.cos(yaw) * side * 1.32;
      const innerZ = Math.cos(yaw) * 11.9 - Math.sin(yaw) * side * 1.32;
      addPrecinctFairyGarland(
        group,
        lx,
        1.54,
        lz,
        innerX,
        1.1,
        innerZ,
        0.28,
        5,
        trimGoldMat,
        garlandBulbMats,
        garlandBulbGeo,
        garlandCordGeo,
      );
    }

    // High welcoming fairy-light arch garland spanning above each bridge entrance (y = 2.65+)
    const leftTip = bridgeLanternTips[bridgeLanternTips.length - 2]!;
    const rightTip = bridgeLanternTips[bridgeLanternTips.length - 1]!;
    const midBridgeX = (leftTip[0] + rightTip[0]) * 0.5;
    const midBridgeZ = (leftTip[2] + rightTip[2]) * 0.5;
    addPrecinctFairyGarland(
      group,
      leftTip[0],
      1.6,
      leftTip[2],
      midBridgeX,
      2.55,
      midBridgeZ,
      -0.18,
      4,
      trimGoldMat,
      garlandBulbMats,
      garlandBulbGeo,
      garlandCordGeo,
    );
    addPrecinctFairyGarland(
      group,
      midBridgeX,
      2.55,
      midBridgeZ,
      rightTip[0],
      1.6,
      rightTip[2],
      -0.18,
      4,
      trimGoldMat,
      garlandBulbMats,
      garlandBulbGeo,
      garlandCordGeo,
    );
  }

  // Floating glowing lotus water lanterns (đèn hoa sen) drifting along the Royal reflecting moat
  const moatPadMat = new MeshStandardMaterial({
    color: 0x3da854,
    emissive: 0x17592a,
    emissiveIntensity: 0.06,
    roughness: 0.7,
    side: DoubleSide,
  });
  const moatLotusPetalMat = new MeshStandardMaterial({
    color: 0xffb7dc,
    emissive: 0xff69b4,
    emissiveIntensity: 0.45,
    roughness: 0.3,
    transparent: true,
    opacity: 0.92,
  });
  const moatLotusCoreMat = new MeshStandardMaterial({
    color: 0xfffef0,
    emissive: 0xffcb52,
    emissiveIntensity: 1.58,
    roughness: 0.1,
  });
  const moatLotusHaloMat = new MeshBasicMaterial({
    color: 0xffe48c,
    transparent: true,
    opacity: 0.36,
    side: DoubleSide,
    depthWrite: false,
  });
  ctx.glowOrbs.push({
    mat: moatLotusCoreMat,
    baseIntensity: 1.58,
    amplitude: 0.24,
    speed: 2.6,
    phase: 0.7,
  });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.26;
    if (isCardinalCorridor(a, 0.26)) continue;
    const rLotus = 12.9 + (i % 2) * 0.72;
    addFloatingLotusLantern(
      group,
      Math.cos(a) * rLotus,
      0.03,
      Math.sin(a) * rLotus,
      moatLotusPetalMat,
      moatLotusCoreMat,
      moatPadMat,
      moatLotusHaloMat,
      ctx,
      i * 0.85,
      1.05,
    );
  }

  // Drifting warm golden & rose-quartz fairytale sparkle orbs orbiting the royal courtyard
  addCourtyardSparkleOrbs(group, 12.4, 15.8, 12, [0xffe078, 0xffa6da, 0x9ef6ff], 1.1, 3.6, ctx);

  return ctx.handle;
}

/**
 * 2. `mushroom` (0,-160 / 0,160 / -140,-140 — Misty Ancient Forest Glade):
 * Gnarled mossy root tendrils spreading across the earth, lush ring of rainforest ferns &
 * woodland boulders, curved mossy wooden footbridge over a shimmering forest dew-pool,
 * rustic timber garden fence posts with glowing lantern-caps, clustered woodland toadstools.
 */
function buildMushroomGladePrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_mushroom';
  const ctx = createMutableHandle('mushroom', group);
  const R = Math.max(12, shelter.radius);

  const barkMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x6e4a2e,
      emissive: 0x26160b,
      emissiveIntensity: 0.03,
      roughness: 0.86,
    }),
    'bark',
    { bumpScale: 0.22, envMapIntensity: 0.65 },
  );
  const mossMat = new MeshStandardMaterial({
    color: 0x3b8c47,
    emissive: 0x1b4d24,
    emissiveIntensity: 0.05,
    roughness: 0.84,
    envMapIntensity: 0.62,
  });
  const fernMat = new MeshStandardMaterial({
    color: 0x2e9a4f,
    emissive: 0x165b2b,
    emissiveIntensity: 0.05,
    roughness: 0.76,
    envMapIntensity: 0.65,
    side: DoubleSide,
  });
  const boulderMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x768279,
      roughness: 0.88,
    }),
    'rock',
    { bumpScale: 0.26, envMapIntensity: 0.7 },
  );
  const dewPoolMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x38bfb8,
      emissive: 0x0d5c63,
      emissiveIntensity: 0.1,
      roughness: 0.08,
      metalness: 0.16,
      transparent: true,
      opacity: 0.86,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'waterNormal',
    { normalScale: 0.48, envMapIntensity: 1.45 },
  );
  const dewShimmerMat = new MeshBasicMaterial({
    color: 0xdffef9,
    transparent: true,
    opacity: 0.28,
    side: DoubleSide,
    depthWrite: false,
  });

  // Gnarled mossy root tendrils spreading radially from r = 3.5..11.2
  const rootSegGeo = boxUv(new CylinderGeometry(0.18, 0.26, 2.5, 7), 2.0);
  const rootTipGeo = boxUv(new CylinderGeometry(0.06, 0.18, 2.3, 7), 2.0);
  const mossCapGeo = new SphereGeometry(0.28, 7, 5);
  mossCapGeo.scale(1.4, 0.38, 0.9);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.38;
    if (isCardinalCorridor(a, 0.36)) continue;

    const rMid = 6.2;
    const rx = Math.cos(a) * rMid;
    const rz = Math.sin(a) * rMid;
    const seg1 = new Mesh(rootSegGeo, barkMat);
    seg1.position.set(rx, 0.14, rz);
    seg1.rotation.z = Math.PI / 2 - 0.08;
    seg1.rotation.y = -a;
    group.add(seg1);

    const bend = a + (i % 2 === 0 ? 0.18 : -0.18);
    const tip = new Mesh(rootTipGeo, barkMat);
    tip.position.set(Math.cos(bend) * 8.4, 0.09, Math.sin(bend) * 8.4);
    tip.rotation.z = Math.PI / 2 - 0.05;
    tip.rotation.y = -bend;
    group.add(tip);

    const mossPatch = new Mesh(mossCapGeo, mossMat);
    mossPatch.position.set(rx, 0.28, rz);
    mossPatch.rotation.y = -a;
    group.add(mossPatch);
  }

  // Shimmering forest dew-pool along front approach (+Z) + curved mossy wooden footbridge spanning it
  const poolZ = R - 3.3; // e.g. ~10.7 for R=14, ~9.7 for R=13
  const dewPoolGeo = new CircleGeometry(3.8, 28);
  dewPoolGeo.scale(1.35, 0.62, 1);
  boxUv(dewPoolGeo, 3.6);
  const dewPool = markGroundOverlay(new Mesh(dewPoolGeo, dewPoolMat));
  dewPool.rotation.x = -Math.PI / 2;
  dewPool.position.set(0, 0.011, poolZ);
  group.add(dewPool);

  const dewShimmerGeo = new RingGeometry(1.6, 3.3, 28);
  dewShimmerGeo.scale(1.35, 0.62, 1);
  const dewShimmer = new Mesh(dewShimmerGeo, dewShimmerMat);
  dewShimmer.rotation.x = -Math.PI / 2;
  dewShimmer.position.set(0, 0.016, poolZ);
  group.add(dewShimmer);
  ctx.shimmerRings.push({
    mesh: dewShimmer,
    baseOpacity: 0.26,
    speed: 2.3,
    phase: 0.6,
    rotateSpeed: 0,
  });

  // Curved mossy wooden footbridge over the dew-pool along +Z
  const bridge = new Group();
  bridge.position.set(0, 0, poolZ);
  const plankGeo = boxUv(new BoxGeometry(2.7, 0.13, 0.55), 2.2);
  for (let p = -3; p <= 3; p++) {
    const t = p / 3;
    const py = 0.34 - t * t * 0.22;
    const plank = new Mesh(plankGeo, barkMat);
    plank.position.set(0, py, p * 0.62);
    plank.rotation.x = t * 0.14;
    bridge.add(plank);
  }
  const railPostGeo = boxUv(new CylinderGeometry(0.08, 0.1, 0.62, 7), 1.8);
  const railBeamGeo = boxUv(new BoxGeometry(0.11, 0.09, 4.4), 2.2);
  for (const side of [-1, 1] as const) {
    const beam = new Mesh(railBeamGeo, mossMat);
    beam.position.set(side * 1.32, 0.64, 0);
    bridge.add(beam);
    for (const pz of [-1.7, 0, 1.7] as const) {
      const post = new Mesh(railPostGeo, barkMat);
      post.position.set(side * 1.32, pz === 0 ? 0.56 : 0.42, pz);
      bridge.add(post);
    }
  }
  group.add(bridge);

  // Rustic timber garden fence posts with glowing lantern-caps + twinkling fairy-light garlands!
  const fencePostGeo = boxUv(new CylinderGeometry(0.11, 0.14, 1.15, 7), 1.8);
  const fenceRailGeo = boxUv(new BoxGeometry(1.75, 0.09, 0.1), 1.8);
  const lanternCapGeo = new SphereGeometry(0.2, 8, 8);
  const cordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const bulbGeo = new OctahedronGeometry(0.13, 0);
  const bulbMats = createTwinkleBulbMats(
    [0xffd66b, shelter.colorHex || 0xff9ec7, 0x9effc8],
    ctx,
    1.5,
    0.26,
  );
  const fencePostPts: [number, number, number][] = [];
  const fenceCount = 14;
  for (let i = 0; i < fenceCount; i++) {
    const a = (i / fenceCount) * Math.PI * 2 + 0.14;
    if (isCardinalCorridor(a, 0.36)) continue;
    const rF = R - 0.75;
    const fx = Math.cos(a) * rF;
    const fz = Math.sin(a) * rF;

    const post = new Mesh(fencePostGeo, barkMat);
    post.position.set(fx, 0.58, fz);
    group.add(post);

    const rail = new Mesh(fenceRailGeo, barkMat);
    rail.position.set(fx, 0.68, fz);
    rail.rotation.y = -a + Math.PI / 2;
    group.add(rail);

    if (i % 2 === 0) {
      const capMat = new MeshStandardMaterial({
        color: 0xfffce8,
        emissive: shelter.colorHex || 0xff9eb5,
        emissiveIntensity: 1.48,
        roughness: 0.14,
      });
      const cap = markGlowDecor(new Mesh(lanternCapGeo, capMat));
      cap.position.set(fx, 1.24, fz);
      group.add(cap);
      ctx.glowOrbs.push({
        mat: capMat,
        baseIntensity: 1.48,
        amplitude: 0.26,
        speed: 3.1,
        phase: i * 0.8,
      });
    }
    fencePostPts.push([fx, 1.12, fz]);
  }
  for (let i = 0; i < fencePostPts.length; i++) {
    const pA = fencePostPts[i]!;
    const pB = fencePostPts[(i + 1) % fencePostPts.length]!;
    if (Math.hypot(pA[0] - pB[0], pA[2] - pB[2]) < 5.6) {
      addPrecinctFairyGarland(
        group,
        pA[0],
        pA[1],
        pA[2],
        pB[0],
        pB[1],
        pB[2],
        0.24,
        5,
        barkMat,
        bulbMats,
        bulbGeo,
        cordGeo,
      );
    }
  }

  // Lush climbing rose & wisteria garlands wreathing the mossy footbridge + floating dew-pool lotus lanterns!
  const mushRoseMat = new MeshStandardMaterial({
    color: 0xff80b5,
    emissive: 0xff4081,
    emissiveIntensity: 0.26,
    roughness: 0.38,
  });
  const mushWistMat = new MeshStandardMaterial({
    color: 0xffe680,
    emissive: 0xffc107,
    emissiveIntensity: 0.28,
    roughness: 0.38,
  });
  for (const side of [-1, 1] as const) {
    addClimbingFloralCluster(
      group,
      side * 1.38,
      0.72,
      poolZ,
      3.8,
      0,
      mushRoseMat,
      mushWistMat,
      mossMat,
      7,
    );
  }
  addSparklingFountainArcs(group, -2.5, 0.04, poolZ, 3, 0.72, 0.78, 0x64ffda, ctx, 0.4);
  addSparklingFountainArcs(group, 2.5, 0.04, poolZ, 3, 0.72, 0.78, 0x64ffda, ctx, 2.2);

  const dewLotusCoreMat = new MeshStandardMaterial({
    color: 0xfffef0,
    emissive: 0xffd54f,
    emissiveIntensity: 1.54,
    roughness: 0.12,
  });
  const dewLotusHaloMat = new MeshBasicMaterial({
    color: 0xffe696,
    transparent: true,
    opacity: 0.34,
    side: DoubleSide,
    depthWrite: false,
  });
  ctx.glowOrbs.push({
    mat: dewLotusCoreMat,
    baseIntensity: 1.54,
    amplitude: 0.24,
    speed: 2.5,
    phase: 0.4,
  });
  const dewLotusCoords: readonly [number, number][] = [
    [-3.1, poolZ - 0.85],
    [-2.4, poolZ + 0.95],
    [2.4, poolZ - 0.9],
    [3.1, poolZ + 0.85],
  ];
  for (let i = 0; i < dewLotusCoords.length; i++) {
    const [lx, lz] = dewLotusCoords[i]!;
    addFloatingLotusLantern(
      group,
      lx,
      0.03,
      lz,
      mushRoseMat,
      dewLotusCoreMat,
      mossMat,
      dewLotusHaloMat,
      ctx,
      i * 1.1,
      0.86,
    );
  }
  addCourtyardSparkleOrbs(group, 5.8, R + 1.2, 10, [0xffe47a, 0x80ffcb, 0xffa6df], 0.9, 3.2, ctx);

  // Lush ring of rainforest ferns, woodland boulders, and clustered toadstools (r = R + 0.6 .. R + 2.7)
  const boulderGeo = boxUv(new DodecahedronGeometry(0.68, 0), 2.4);
  const fernBladeGeo = new ConeGeometry(0.24, 1.05, 4);
  fernBladeGeo.scale(1, 1, 0.25);
  const toadStemGeo = new CylinderGeometry(0.09, 0.13, 0.42, 8);
  const toadCapGeo = new SphereGeometry(0.32, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const toadMat = new MeshStandardMaterial({
    color: 0xff6b8b,
    emissive: 0xd81b60,
    emissiveIntensity: 0.12,
    roughness: 0.42,
    envMapIntensity: 0.8,
  });
  const toadCreamMat = new MeshStandardMaterial({
    color: 0xfff8e7,
    roughness: 0.65,
  });

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.22;
    const rOuter = R + 0.95 + hash01(i * 3.1) * 1.4;
    const x = Math.cos(a) * rOuter;
    const z = Math.sin(a) * rOuter;
    if (isInPathway(x, z, 3.0, 2.4)) continue;

    // Woodland boulder + moss cap
    const rock = new Mesh(boulderGeo, boulderMat);
    const s = 0.72 + hash01(i * 7.3) * 0.55;
    rock.scale.set(s * 1.15, s * 0.68, s);
    rock.position.set(x, 0.24 * s, z);
    rock.rotation.y = i * 1.1;
    group.add(rock);

    const mossTop = new Mesh(mossCapGeo, mossMat);
    mossTop.scale.setScalar(s * 1.4);
    mossTop.position.set(x, 0.48 * s, z);
    group.add(mossTop);

    // Rainforest fern rosette
    const fernGrp = new Group();
    fernGrp.position.set(x + Math.cos(a + 0.5) * 0.9, 0, z + Math.sin(a + 0.5) * 0.9);
    for (let b = 0; b < 5; b++) {
      const ba = (b / 5) * Math.PI * 2;
      const blade = new Mesh(fernBladeGeo, fernMat);
      blade.position.set(Math.cos(ba) * 0.28, 0.36, Math.sin(ba) * 0.28);
      blade.rotation.y = -ba + Math.PI / 2;
      blade.rotation.x = 0.78;
      fernGrp.add(blade);
    }
    group.add(fernGrp);
    ctx.swayProps.push({
      obj: fernGrp,
      axis: 'x',
      baseRot: 0,
      amplitude: 0.06,
      speed: 2.1,
      phase: i * 0.7,
    });

    // Clustered woodland toadstools (3 per cluster)
    if (i % 2 === 1) {
      for (let t = 0; t < 3; t++) {
        const ta = a - 0.14 + t * 0.08;
        const tr = rOuter - 1.15 + (t % 2) * 0.35;
        const tx = Math.cos(ta) * tr;
        const tz = Math.sin(ta) * tr;
        if (isInPathway(tx, tz, 3.0, 2.4)) continue;
        const ts = 0.7 + t * 0.25;
        const stem = new Mesh(toadStemGeo, toadCreamMat);
        stem.scale.setScalar(ts);
        stem.position.set(tx, 0.21 * ts, tz);
        const cap = new Mesh(toadCapGeo, toadMat);
        cap.scale.setScalar(ts);
        cap.position.set(tx, 0.42 * ts, tz);
        group.add(stem, cap);
      }
    }
  }

  return ctx.handle;
}

/**
 * 3. `crystal` (160,0 / -160,0 / 140,140 — Glacial Frost Tundra):
 * Mirror-smooth frozen ice lake terrace with radial frost cracks, jagged snowdrifts &
 * frost-covered dark slate boulders, ring of carved ice-stone obelisks & crystalline frost
 * arches, glowing blue glacial braziers, low frost-mist ring.
 */
function buildCrystalTundraPrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_crystal';
  const ctx = createMutableHandle('crystal', group);
  const R = Math.max(12, shelter.radius);
  const accent = shelter.colorHex || 0x00e5ff;

  const iceLakeMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xcbeeff,
      emissive: accent,
      emissiveIntensity: 0.08,
      roughness: 0.1,
      metalness: 0.12,
      transparent: true,
      opacity: 0.88,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'waterNormal',
    { normalScale: 0.16, envMapIntensity: 1.4 },
  );
  const crackMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.55,
    side: DoubleSide,
    depthWrite: false,
  });
  const snowMat = new MeshStandardMaterial({
    color: 0xf4fbff,
    emissive: 0x90caf9,
    emissiveIntensity: 0.04,
    roughness: 0.76,
    envMapIntensity: 0.75,
  });
  const slateMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x7cb8ee,
      emissive: 0x266ab8,
      emissiveIntensity: 0.16,
      roughness: 0.28,
      metalness: 0.22,
    }),
    'marble',
    { bumpScale: 0.14, envMapIntensity: 1.28 },
  );
  const iceCrystalMat = new MeshStandardMaterial({
    color: accent,
    emissive: accent,
    emissiveIntensity: 0.36,
    roughness: 0.1,
    metalness: 0.14,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.88,
  });
  const mistMat = new MeshBasicMaterial({
    color: 0xdff6ff,
    transparent: true,
    opacity: 0.2,
    side: DoubleSide,
    depthWrite: false,
  });

  // Mirror-smooth frozen ice lake terrace (r = 8.6 .. R + 2.4)
  const lakeRing = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(8.6, R + 2.4, 36), 5.0), iceLakeMat),
  );
  lakeRing.rotation.x = -Math.PI / 2;
  lakeRing.position.y = 0.011;
  group.add(lakeRing);

  // Radial frost cracks across the frozen terrace
  const crackGeo = new BoxGeometry(0.06, 0.008, R - 6.2);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.15;
    const crack = new Mesh(crackGeo, crackMat);
    const rMid = 8.8 + (R - 6.2) * 0.5;
    crack.position.set(Math.cos(a) * rMid, 0.016, Math.sin(a) * rMid);
    crack.rotation.y = -a + Math.PI / 2 + (i % 2 === 0 ? 0.08 : -0.08);
    group.add(crack);
  }

  // Twin crystalline frost arches framing the front (+Z) approach (wide 5.2u clearance)
  const archPillarGeo = new ConeGeometry(0.42, 3.0, 6);
  const archSpanGeo = new TorusGeometry(2.6, 0.16, 6, 18, Math.PI);
  const archGroup = new Group();
  archGroup.position.set(0, 0, R - 2.6);
  for (const side of [-1, 1] as const) {
    const pillar = new Mesh(archPillarGeo, iceCrystalMat);
    pillar.position.set(side * 2.6, 1.5, 0);
    archGroup.add(pillar);
  }
  const archTop = new Mesh(archSpanGeo, iceCrystalMat);
  archTop.position.set(0, 2.75, 0);
  archGroup.add(archTop);
  group.add(archGroup);

  // Ring of carved frost-sapphire glacier obelisks & glowing blue glacial braziers around r = R - 1.2
  const obeliskBodyGeo = boxUv(new CylinderGeometry(0.24, 0.4, 1.9, 6), 2.0);
  const obeliskCollarGeo = new TorusGeometry(0.32, 0.055, 6, 12);
  const obeliskTipGeo = new ConeGeometry(0.26, 0.65, 6);
  const brazierBowlGeo = boxUv(new CylinderGeometry(0.45, 0.25, 0.52, 8), 2.0);
  const flameGeo = new OctahedronGeometry(0.28, 0);
  flameGeo.scale(0.8, 1.4, 0.8);

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.26;
    if (isCardinalCorridor(a, 0.34)) continue;
    const rRing = R - 1.1;
    const ox = Math.cos(a) * rRing;
    const oz = Math.sin(a) * rRing;

    if (i % 2 === 0) {
      const obBase = new Mesh(obeliskBodyGeo, slateMat);
      obBase.position.set(ox, 0.95, oz);
      const obCollar = new Mesh(obeliskCollarGeo, iceCrystalMat);
      obCollar.rotation.x = Math.PI / 2;
      obCollar.position.set(ox, 1.88, oz);
      const obTip = new Mesh(obeliskTipGeo, iceCrystalMat);
      obTip.position.set(ox, 2.22, oz);
      group.add(obBase, obCollar, obTip);
    } else {
      const bowl = new Mesh(brazierBowlGeo, slateMat);
      bowl.position.set(ox, 0.26, oz);
      const flameMat = new MeshStandardMaterial({
        color: 0xf0ffff,
        emissive: 0x38f6ff,
        emissiveIntensity: 1.56,
        roughness: 0.1,
      });
      const flame = markGlowDecor(new Mesh(flameGeo, flameMat));
      flame.position.set(ox, 0.72, oz);
      group.add(bowl, flame);
      ctx.glowOrbs.push({
        mat: flameMat,
        baseIntensity: 1.56,
        amplitude: 0.3,
        speed: 4.2,
        phase: i * 1.1,
      });
      ctx.bobItems.push({
        mesh: flame,
        baseY: 0.72,
        amplitude: 0.08,
        speed: 3.4,
        phase: i * 0.9,
      });
    }
  }

  // Sparkling crystalline ice-fountain arcs & aurora fairy-light garlands across the frozen lake!
  const crystalCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const crystalBulbGeo = new OctahedronGeometry(0.14, 0);
  const crystalCordMat = new MeshStandardMaterial({
    color: 0xc2f0ff,
    emissive: 0x56d4ff,
    emissiveIntensity: 0.42,
    roughness: 0.2,
    metalness: 0.6,
  });
  const crystalBulbMats = createTwinkleBulbMats([0x78f8ff, 0xfff0a8, 0xd4a6ff], ctx, 1.56, 0.28);
  const crystalGarlandPts: [number, number, number][] = [];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.26;
    if (isCardinalCorridor(a, 0.34)) continue;
    const rRing = R - 1.1;
    crystalGarlandPts.push([Math.cos(a) * rRing, i % 2 === 0 ? 2.2 : 1.35, Math.sin(a) * rRing]);
  }
  for (let i = 0; i < crystalGarlandPts.length; i++) {
    const pA = crystalGarlandPts[i]!;
    const pB = crystalGarlandPts[(i + 1) % crystalGarlandPts.length]!;
    if (Math.hypot(pA[0] - pB[0], pA[2] - pB[2]) < 11.0) {
      addPrecinctFairyGarland(
        group,
        pA[0],
        pA[1],
        pA[2],
        pB[0],
        pB[1],
        pB[2],
        0.48,
        7,
        crystalCordMat,
        crystalBulbMats,
        crystalBulbGeo,
        crystalCordGeo,
      );
    }
  }
  // Twin sparkling crystal ice-fountain arcs flanking the front frost arch
  for (const side of [-1, 1] as const) {
    addSparklingFountainArcs(
      group,
      side * 4.4,
      0.1,
      R - 2.4,
      4,
      0.84,
      1.05,
      accent,
      ctx,
      side > 0 ? 0.3 : 1.9,
    );
  }
  addCourtyardSparkleOrbs(group, 8.8, R + 1.4, 10, [0x7ef8ff, 0xfff3b0, 0xd8b4fe], 1.1, 3.8, ctx);

  // Jagged snowdrifts & frost-covered dark slate boulders around r = R + 0.8 .. R + 2.8
  const snowdriftGeo = new SphereGeometry(1.15, 10, 8);
  const rockGeo = boxUv(new DodecahedronGeometry(0.74, 0), 2.5);
  const frostCapGeo = new ConeGeometry(0.56, 0.35, 6);

  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.18;
    const rOut = R + 1.0 + hash01(i * 5.2) * 1.6;
    const x = Math.cos(a) * rOut;
    const z = Math.sin(a) * rOut;
    if (isInPathway(x, z, 3.0, 2.4)) continue;

    const drift = new Mesh(snowdriftGeo, snowMat);
    drift.scale.set(1.45, 0.32, 0.85);
    drift.position.set(x, 0.14, z);
    drift.rotation.y = -a + Math.PI / 2;
    group.add(drift);

    if (i % 2 === 0) {
      const bx = Math.cos(a + 0.12) * (rOut - 0.5);
      const bz = Math.sin(a + 0.12) * (rOut - 0.5);
      if (!isInPathway(bx, bz, 3.0, 2.4)) {
        const rock = new Mesh(rockGeo, slateMat);
        rock.scale.set(1.1, 0.75, 0.95);
        rock.position.set(bx, 0.34, bz);
        rock.rotation.y = i * 0.8;
        const frost = new Mesh(frostCapGeo, snowMat);
        frost.position.set(bx, 0.74, bz);
        group.add(rock, frost);
      }
    }
  }

  // Low frost-mist ring hovering gently around the tundra perimeter
  const mistRing = new Mesh(new RingGeometry(R - 1.2, R + 2.6, 40), mistMat);
  mistRing.rotation.x = -Math.PI / 2;
  mistRing.position.y = 0.22;
  group.add(mistRing);
  ctx.mistRings.push({
    mesh: mistRing,
    baseY: 0.22,
    baseOpacity: 0.22,
    rotateSpeed: 0.08,
    phase: 0.4,
  });

  return ctx.handle;
}

/** Shallow reefs on either side of the mermaid causeway, batched into a single mesh. */
function addMermaidReefGardens(parent: Group, radius: number): void {
  function unindex(indexed: BufferGeometry): BufferGeometry {
    const geometry = indexed.toNonIndexed();
    indexed.dispose();
    return geometry;
  }

  const reefParts: BufferGeometry[] = [];
  const rock = new DodecahedronGeometry(1, 0);
  const stem = unindex(new CylinderGeometry(0.67, 1, 1, 6));
  const shelf = unindex(new CylinderGeometry(0.98, 0.74, 0.18, 10));
  const sponge = unindex(new CylinderGeometry(1, 0.52, 1, 8, 1, true));
  const spongeLip = unindex(new TorusGeometry(1, 0.13, 5, 9)).rotateX(-Math.PI / 2);
  const tip = unindex(new SphereGeometry(1, 6, 4));
  const bladeProfile = new Shape();
  bladeProfile.moveTo(-0.025, 0);
  bladeProfile.quadraticCurveTo(-0.22, 0.68, 0.28, 1.3);
  bladeProfile.quadraticCurveTo(-0.03, 0.62, 0.055, 0);
  const blade = unindex(new ShapeGeometry(bladeProfile, 5));
  const tint = new Color();
  const direction = new Vector3();
  const facing = new Quaternion();

  function addPart(geometry: BufferGeometry, hex: number): void {
    tint.setHex(hex);
    const count = geometry.getAttribute('position').count;
    const colors = new Float32BufferAttribute(new Float32Array(count * 3), 3);
    for (let i = 0; i < count; i++) colors.setXYZ(i, tint.r, tint.g, tint.b);
    geometry.setAttribute('color', colors);
    reefParts.push(geometry);
  }

  function branch(start: Vector3, end: Vector3, width: number, hex: number): void {
    direction.subVectors(end, start);
    const length = direction.length();
    facing.setFromUnitVectors(UP_AXIS, direction.multiplyScalar(1 / length));
    addPart(
      stem
        .clone()
        .scale(width, length, width)
        .applyQuaternion(facing)
        .translate((start.x + end.x) * 0.5, (start.y + end.y) * 0.5, (start.z + end.z) * 0.5),
      hex,
    );
  }

  const beds = [
    { x: -9.7, z: 12.7, turn: -0.18, size: 1.07, coral: 0xff6486, shelf: 0xf7b577 },
    { x: 10.1, z: 12.0, turn: 0.4, size: 1.12, coral: 0xd986dc, shelf: 0xf3a680 },
    { x: -13.7, z: radius + 2.3, turn: 0.48, size: 1.25, coral: 0xc581dc, shelf: 0xf7a183 },
    { x: 13.3, z: radius + 3.9, turn: -0.47, size: 1.18, coral: 0xff6f8e, shelf: 0xfacc8c },
    { x: -9.5, z: radius + 6.4, turn: -0.33, size: 0.71, coral: 0xfb9e7b, shelf: 0xe995c6 },
    { x: 16.1, z: radius - 4.5, turn: 0.17, size: 0.82, coral: 0xff9782, shelf: 0xf6c48e },
  ];

  for (const [index, bed] of beds.entries()) {
    const { x, z, size, turn } = bed;
    const mirror = x < 0 ? -1 : 1;
    const cos = Math.cos(turn) * size;
    const sin = Math.sin(turn) * size;
    const point = (px: number, py: number, pz: number): Vector3 =>
      new Vector3(x + px * cos + pz * sin, py * size, z - px * sin + pz * cos);

    // Broken gray-green reef ledges beneath the brighter coral and sponge forms.
    for (let j = 0; j < 5; j++) {
      const angle = j * 2.4 + turn;
      const spread = j === 0 ? 0 : 1.45 + (j % 3) * 0.46;
      const rockPos = point(Math.cos(angle) * spread, 0.1, Math.sin(angle) * spread * 0.7);
      const width = (j === 0 ? 1.55 : 0.48 + hash01(index * 19 + j) * 0.44) * size;
      addPart(
        rock
          .clone()
          .scale(width, width * 0.33, width * 0.81)
          .rotateY(angle)
          .translate(rockPos.x, rockPos.y, rockPos.z),
        j % 2 === 0 ? 0x6e9093 : 0x496b7d,
      );
    }

    // Broad fans traced with tapering branches. The exposed tips form a scalloped edge.
    const coralBase = point(-0.16, 0.16, -0.2);
    const coralCrown = point(0.1, 0.82, -0.24);
    const spread = index % 2 === 0 ? 1.12 : 0.84;
    const crownHeight = index % 2 === 0 ? 0.85 : 1.08;
    branch(coralBase, coralCrown, 0.22 * size, bed.coral);
    for (let j = -2; j <= 2; j++) {
      const fanRoot = j % 2 === 0 ? coralCrown : coralBase;
      const unevenGrowth = hash01(index * 13 + j + 8) * 0.34;
      const elbow = point(j * 0.39 * spread, 1.18 + (2 - Math.abs(j)) * 0.12, -0.13);
      const end = point(
        j * 0.63 * spread + 0.13,
        (1.75 + unevenGrowth + (2 - Math.abs(j)) * 0.25) * crownHeight,
        -0.28,
      );
      branch(fanRoot, elbow, 0.13 * size, bed.coral);
      branch(elbow, end, 0.098 * size, bed.coral);
      const fork = point(j * 0.63 + (j < 0 ? 0.42 : -0.36), 1.76 + (2 - Math.abs(j)) * 0.17, 0.18);
      branch(elbow, fork, 0.072 * size, bed.coral);
      addPart(
        tip
          .clone()
          .scale(0.105 * size, 0.12 * size, 0.105 * size)
          .translate(end.x, end.y, end.z),
        bed.coral,
      );
    }

    // Layered plate corals and a cluster of open barrel sponges at the foot of the fan.
    for (let j = 0; j < 3; j++) {
      const edge = (0.92 - j * 0.17) * size;
      const center = point(-1.34 * mirror + j * 0.17 * mirror, 0.21 + j * 0.23, 0.28 - j * 0.2);
      addPart(
        shelf
          .clone()
          .scale(edge, size, edge * 0.78)
          .rotateZ(0.11 * mirror)
          .translate(center.x, center.y, center.z),
        bed.shelf,
      );

      const tubeWidth = (0.16 + j * 0.035) * size;
      const tubeHeight = (0.44 + j * 0.22) * size;
      const base = point((1.09 + j * 0.34) * mirror, 0.04, 0.62 - j * 0.15);
      const tubeColor = j % 2 === 0 ? 0xf7ba70 : 0xf69f71;
      addPart(
        sponge
          .clone()
          .scale(tubeWidth, tubeHeight, tubeWidth)
          .translate(base.x, base.y + tubeHeight * 0.5, base.z),
        tubeColor,
      );
      addPart(
        spongeLip
          .clone()
          .scale(tubeWidth, tubeWidth, tubeWidth)
          .translate(base.x, base.y + tubeHeight * 0.98, base.z),
        tubeColor,
      );
      addPart(
        tip
          .clone()
          .scale(tubeWidth * 0.8, 0.025, tubeWidth * 0.8)
          .translate(base.x, base.y + tubeHeight * 0.85, base.z),
        0xa96166,
      );
    }

    // Eelgrass fills the gaps between the rocks and the brighter coral silhouettes.
    const grassPos = point(mirror * 0.95, 0.06, 1.28);
    for (let j = 0; j < 5; j++) {
      const height = (0.73 + hash01(index * 17 + j) * 0.45) * size;
      addPart(
        blade
          .clone()
          .scale(0.9 * size, height, 1)
          .rotateY(j * 2.4 + turn)
          .translate(grassPos.x, grassPos.y, grassPos.z),
        j % 2 === 0 ? 0x35ac91 : 0x4ab8aa,
      );
    }
  }

  for (const shape of [rock, stem, shelf, sponge, spongeLip, tip, blade]) shape.dispose();
  const geometry = mergeGeometries(reefParts);
  for (const part of reefParts) part.dispose();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.71,
    side: DoubleSide,
  });
  const gardens = markGroundOverlay(new Mesh(geometry, material));
  gardens.name = 'mermaidReefGardens';
  parent.add(gardens);
}

/**
 * 4. `mermaid` (-180,120 — Tropical Coastal Lagoon Cove):
 * Golden sandy beach terrace surrounded by shallow crystal-turquoise lagoon water with
 * animated foam wave ring, weathered sea-rocks & tide-pools, curved coastal palm trees
 * framing the back arc, shallow reef gardens, and a pearl causeway leading through
 * the coral-arch entrance.
 */
function buildMermaidLagoonPrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_mermaid';
  const ctx = createMutableHandle('mermaid', group);
  const R = Math.max(13, shelter.radius);

  const sandMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xf4d898,
      emissive: 0x8a6d3b,
      emissiveIntensity: 0.03,
      roughness: 0.88,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'sandstone',
    { bumpScale: 0.14, envMapIntensity: 0.68 },
  );
  const lagoonMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x10d8e8,
      emissive: 0x067f94,
      emissiveIntensity: 0.16,
      roughness: 0.08,
      metalness: 0.16,
      transparent: true,
      opacity: 0.88,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'waterNormal',
    { normalScale: 0.52, envMapIntensity: 1.5 },
  );
  const foamMat = new MeshBasicMaterial({
    color: 0xebffff,
    transparent: true,
    opacity: 0.44,
    side: DoubleSide,
    depthWrite: false,
  });
  const seaRockMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x73848e,
      roughness: 0.88,
    }),
    'rock',
    { bumpScale: 0.26, envMapIntensity: 0.72 },
  );
  const coralMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xff6b8b,
      emissive: 0xff4081,
      emissiveIntensity: 0.12,
      roughness: 0.46,
    }),
    'rock',
    { bumpScale: 0.16, envMapIntensity: 0.82 },
  );
  const palmTrunkMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x996543,
      roughness: 0.86,
    }),
    'bark',
    { bumpScale: 0.22, envMapIntensity: 0.66 },
  );
  const palmLeafMat = new MeshStandardMaterial({
    color: 0x2ea043,
    emissive: 0x14532d,
    emissiveIntensity: 0.05,
    roughness: 0.72,
    envMapIntensity: 0.68,
    side: DoubleSide,
  });
  const kelpMat = new MeshStandardMaterial({
    color: 0x1abc9c,
    emissive: 0x0e7490,
    emissiveIntensity: 0.08,
    roughness: 0.6,
    envMapIntensity: 0.72,
    side: DoubleSide,
  });
  const shellMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfff0f5,
      emissive: 0x00bcd4,
      emissiveIntensity: 0.05,
      roughness: 0.26,
      metalness: 0.18,
    }),
    'marble',
    { bumpScale: 0.07, envMapIntensity: 1.05 },
  );

  // Golden sandy beach terrace (r = 10.6 .. 13.4)
  const sandTerrace = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(10.55, 13.4, 44), 4.5), sandMat),
  );
  sandTerrace.rotation.x = -Math.PI / 2;
  sandTerrace.position.y = 0.01;
  group.add(sandTerrace);

  // Shallow crystal-turquoise lagoon water (r = 13.1 .. R + 3.6)
  const lagoonRing = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(13.1, R + 3.6, 48), 5.0), lagoonMat),
  );
  lagoonRing.rotation.x = -Math.PI / 2;
  lagoonRing.position.y = 0.013;
  group.add(lagoonRing);

  // Animated foam wave rings along shoreline and outer lagoon
  const innerFoam = new Mesh(new RingGeometry(13.0, 13.55, 48), foamMat);
  innerFoam.rotation.x = -Math.PI / 2;
  innerFoam.position.y = 0.017;
  group.add(innerFoam);
  ctx.waveRings.push({
    mesh: innerFoam,
    baseScale: 1.0,
    baseOpacity: 0.44,
    speed: 2.1,
    phase: 0,
  });

  const outerFoam = new Mesh(new RingGeometry(R + 1.4, R + 2.0, 48), foamMat);
  outerFoam.rotation.x = -Math.PI / 2;
  outerFoam.position.y = 0.017;
  group.add(outerFoam);
  ctx.waveRings.push({
    mesh: outerFoam,
    baseScale: 1.0,
    baseOpacity: 0.34,
    speed: 1.8,
    phase: Math.PI * 0.7,
  });

  // Coral-arch entrance pillars flanking +Z path (wide 5.4u entryway)
  const pillarGeo = boxUv(new CylinderGeometry(0.32, 0.45, 2.7, 10), 2.2);
  const coralArchGeo = boxUv(new TorusGeometry(2.7, 0.17, 8, 22, Math.PI), 2.5);
  const orbGeo = new SphereGeometry(0.28, 10, 8);
  const gateArch = new Group();
  gateArch.position.set(0, 0, 12.2);
  for (const side of [-1, 1] as const) {
    const pillar = new Mesh(pillarGeo, coralMat);
    pillar.position.set(side * 2.7, 1.35, 0);
    const orbMat = new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x38f8ff,
      emissiveIntensity: 1.54,
      roughness: 0.1,
    });
    const orb = markGlowDecor(new Mesh(orbGeo, orbMat));
    orb.position.set(side * 2.7, 2.85, 0);
    gateArch.add(pillar, orb);
    ctx.glowOrbs.push({
      mat: orbMat,
      baseIntensity: 1.54,
      amplitude: 0.26,
      speed: 2.8,
      phase: side,
    });
  }
  const archSpan = new Mesh(coralArchGeo, coralMat);
  archSpan.position.set(0, 2.6, 0);
  gateArch.add(archSpan);
  group.add(gateArch);

  // Tropical hibiscus & pearl blossom garlands + aquamarine string lights around the coral arch!
  const merCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const merBulbGeo = new OctahedronGeometry(0.14, 0);
  const merCordMat = new MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: 0x7ef8ff,
    emissiveIntensity: 0.3,
    roughness: 0.22,
    metalness: 0.6,
  });
  const merBulbMats = createTwinkleBulbMats([0x6ef8ff, 0xffe696, 0xff9ec7], ctx, 1.55, 0.28);
  const merBloomMat = new MeshStandardMaterial({
    color: 0xff7aa8,
    emissive: 0xff4081,
    emissiveIntensity: 0.32,
    roughness: 0.34,
  });
  const merSeaLavenderMat = new MeshStandardMaterial({
    color: 0x9ef8ff,
    emissive: 0x00d4e8,
    emissiveIntensity: 0.34,
    roughness: 0.34,
  });
  addClimbingFloralCluster(
    group,
    0,
    5.2,
    12.2,
    3.6,
    Math.PI / 2,
    merBloomMat,
    merSeaLavenderMat,
    kelpMat,
    7,
  );
  // Pearl-crowned lagoon posts flanking the cove with twinkling fairy garlands
  const seaPostGeo = boxUv(new CylinderGeometry(0.09, 0.13, 1.9, 8), 2.0);
  for (const side of [-1, 1] as const) {
    const px = side * 6.2;
    const pz = 11.4;
    const sPost = new Mesh(seaPostGeo, shellMat);
    sPost.position.set(px, 0.95, pz);
    group.add(sPost);
    addPrecinctFairyGarland(
      group,
      side * 2.7,
      2.75,
      12.2,
      px,
      1.92,
      pz,
      0.42,
      6,
      merCordMat,
      merBulbMats,
      merBulbGeo,
      merCordGeo,
    );
  }

  // Giant pearl shells nestled along the sandy beach terrace + sparkling sea-spray water arcs
  const shellCupGeo = new SphereGeometry(0.65, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55);
  shellCupGeo.scale(1.2, 0.42, 1.0);
  boxUv(shellCupGeo, 2.0);
  const pearlOrbGeo = new SphereGeometry(0.24, 10, 8);
  const pearlOrbMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x7ef8ff,
    emissiveIntensity: 1.48,
    roughness: 0.08,
    metalness: 0.25,
    envMapIntensity: 1.4,
  });
  const shellAngles = [Math.PI * 0.28, Math.PI * 0.72, Math.PI * 1.25, Math.PI * 1.75];
  for (let i = 0; i < shellAngles.length; i++) {
    const a = shellAngles[i]!;
    const sr = 12.1;
    const sx = Math.cos(a) * sr;
    const sz = Math.sin(a) * sr;
    const bottom = new Mesh(shellCupGeo, shellMat);
    bottom.rotation.x = Math.PI;
    bottom.position.set(sx, 0.24, sz);
    const lid = new Mesh(shellCupGeo, shellMat);
    lid.position.set(sx, 0.36, sz);
    lid.rotation.y = -a;
    lid.rotation.x = -0.55;
    const pearl = markGlowDecor(new Mesh(pearlOrbGeo, pearlOrbMat));
    pearl.position.set(sx, 0.32, sz);
    group.add(bottom, lid, pearl);
    if (i < 2) {
      addSparklingFountainArcs(
        group,
        Math.cos(a) * (sr + 1.9),
        0.04,
        Math.sin(a) * (sr + 1.9),
        4,
        0.82,
        0.95,
        0x4ef6ff,
        ctx,
        i * 1.8,
      );
    }
  }

  // Low nacre stepping stones carry the +Z approach across the lagoon to the coral gate.
  const causeway = new Group();
  causeway.name = 'mermaidPearlCauseway';
  const stepShape = new CylinderGeometry(1, 1, 0.075, 12);
  const steps: BufferGeometry[] = [];
  const edgePearls: BufferGeometry[] = [];
  const stepCount = 8;
  for (let i = 0; i < stepCount; i++) {
    const t = i / (stepCount - 1);
    const x = Math.sin(t * Math.PI) * 0.45;
    const z = 12.9 + (R + 8.8 - 12.9) * t;
    const width = 1.95 + t * 0.38;
    steps.push(stepShape.clone().scale(width, 1, 0.64).translate(x, 0.07, z));
    for (const side of [-1, 1]) {
      edgePearls.push(
        pearlOrbGeo
          .clone()
          .scale(0.68, 0.68, 0.68)
          .translate(x + side * (width + 0.2), 0.18, z),
      );
    }
  }
  stepShape.dispose();
  const stepGeometry = mergeGeometries(steps);
  const edgeGeometry = mergeGeometries(edgePearls);
  for (const part of [...steps, ...edgePearls]) part.dispose();
  causeway.add(
    markGroundOverlay(new Mesh(boxUv(stepGeometry, 2.2), shellMat)),
    markGlowDecor(new Mesh(edgeGeometry, pearlOrbMat)),
  );

  // Open scallops on the shoreline hold two beacon pearls outside the walking line.
  const ribShape = new SphereGeometry(1, 10, 8);
  const shellRibs: BufferGeometry[] = [];
  for (let rib = -4; rib <= 4; rib++) {
    const angle = rib * 0.23;
    const length = 1.29 - Math.abs(rib) * 0.045;
    shellRibs.push(
      ribShape
        .clone()
        .scale(0.34, length, 0.21)
        .rotateZ(-angle)
        .translate(Math.sin(angle) * 1.02, Math.cos(angle) * 1.02, 0),
    );
  }
  ribShape.dispose();
  const scallopFan = boxUv(mergeGeometries(shellRibs), 2.0);
  for (const rib of shellRibs) rib.dispose();
  const basinRing = new TorusGeometry(1.69, 0.08, 6, 24);
  for (const side of [-1, 1]) {
    const lantern = new Group();
    lantern.position.set(side * 6.1, 0.03, R + 2.0);
    lantern.rotation.y = side * -0.24;

    const base = new Mesh(shellCupGeo, shellMat);
    base.scale.set(2.32, 1.42, 2.5);
    base.rotation.x = Math.PI;
    base.position.y = 0.36;
    const rim = new Mesh(basinRing, shellMat);
    rim.rotation.x = -Math.PI / 2;
    rim.scale.set(1.05, 0.96, 1);
    rim.position.y = 0.29;
    const fan = new Mesh(scallopFan, shellMat);
    fan.position.set(0, 0.35, -0.54);
    fan.rotation.x = -0.4;
    const pearl = markGlowDecor(new Mesh(pearlOrbGeo, pearlOrbMat));
    pearl.scale.setScalar(2.2);
    pearl.position.set(0, 0.94, 0.28);
    ctx.bobItems.push({ mesh: pearl, baseY: 0.94, amplitude: 0.11, speed: 2.0, phase: side });
    lantern.add(base, rim, fan, pearl);
    causeway.add(lantern);
  }
  group.add(causeway);
  addMermaidReefGardens(group, R);

  // Floating glowing sea-lotus lanterns bobbing on the turquoise Mermaid cove
  const covePadMat = new MeshStandardMaterial({
    color: 0x26b89e,
    emissive: 0x0b6b64,
    emissiveIntensity: 0.08,
    roughness: 0.65,
    side: DoubleSide,
  });
  const coveLotusCoreMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe48c,
    emissiveIntensity: 1.56,
    roughness: 0.1,
  });
  const coveLotusHaloMat = new MeshBasicMaterial({
    color: 0x8efaff,
    transparent: true,
    opacity: 0.36,
    side: DoubleSide,
    depthWrite: false,
  });
  ctx.glowOrbs.push({
    mat: coveLotusCoreMat,
    baseIntensity: 1.56,
    amplitude: 0.26,
    speed: 2.5,
    phase: 0.9,
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.38;
    if (isCardinalCorridor(a, 0.28)) continue;
    const lr = 14.3 + (i % 2) * 1.1;
    addFloatingLotusLantern(
      group,
      Math.cos(a) * lr,
      0.03,
      Math.sin(a) * lr,
      i % 2 === 0 ? merBloomMat : merSeaLavenderMat,
      coveLotusCoreMat,
      covePadMat,
      coveLotusHaloMat,
      ctx,
      i * 0.95,
      1.0,
    );
  }
  addCourtyardSparkleOrbs(group, 11.4, R + 1.6, 10, [0x7ef8ff, 0xffe48e, 0xff9ec7], 1.1, 3.8, ctx);

  // Weathered sea-rocks, tide-pools & swaying kelp/sea-fan clusters in the lagoon
  const rockGeo = boxUv(new DodecahedronGeometry(0.75, 0), 2.5);
  const tidePoolGeo = boxUv(new CircleGeometry(1.15, 16), 2.5);
  const kelpBladeGeo = new BoxGeometry(0.18, 1.35, 0.05);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.24;
    const r = R + 0.4 + hash01(i * 4.7) * 2.0;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (isInPathway(x, z, 3.1, 2.5)) continue;

    const rock = new Mesh(rockGeo, seaRockMat);
    const s = 0.7 + hash01(i * 9.1) * 0.65;
    rock.scale.set(s * 1.3, s * 0.6, s);
    rock.position.set(x, 0.22 * s, z);
    rock.rotation.y = i * 1.4;
    group.add(rock);

    if (i % 2 === 0) {
      const tp = markGroundOverlay(new Mesh(tidePoolGeo, lagoonMat));
      tp.rotation.x = -Math.PI / 2;
      tp.position.set(x * 0.9, 0.016, z * 0.9);
      group.add(tp);
    }

    // Swaying kelp / sea-fan cluster
    const kelpGrp = new Group();
    kelpGrp.position.set(x * 0.92, 0, z * 0.92);
    for (let k = 0; k < 3; k++) {
      const stalk = new Mesh(kelpBladeGeo, k === 1 ? coralMat : kelpMat);
      stalk.position.set((k - 1) * 0.22, 0.65, (k % 2) * 0.15);
      stalk.rotation.z = (k - 1) * 0.18;
      kelpGrp.add(stalk);
    }
    group.add(kelpGrp);
    ctx.swayProps.push({
      obj: kelpGrp,
      axis: 'z',
      baseRot: 0,
      amplitude: 0.14,
      speed: 2.2,
      phase: i * 0.9,
    });
  }

  // Curved coastal palm trees framing the back arc (-Z hemisphere)
  const trunkSegGeo = boxUv(new CylinderGeometry(0.16, 0.22, 1.35, 8), 2.0);
  const frondGeo = new ConeGeometry(0.45, 2.3, 4);
  frondGeo.scale(1, 1, 0.18);
  const palmAngles = [Math.PI * 1.18, Math.PI * 1.38, Math.PI * 1.62, Math.PI * 1.82];
  for (let i = 0; i < palmAngles.length; i++) {
    const a = palmAngles[i]!;
    const pr = R + 1.4;
    const palm = new Group();
    palm.position.set(Math.cos(a) * pr, 0, Math.sin(a) * pr);
    palm.rotation.y = -a + Math.PI / 2;

    const seg1 = new Mesh(trunkSegGeo, palmTrunkMat);
    seg1.position.set(0, 0.65, 0);
    seg1.rotation.z = 0.14;
    const seg2 = new Mesh(trunkSegGeo, palmTrunkMat);
    seg2.position.set(-0.22, 1.9, 0);
    seg2.rotation.z = 0.26;
    const seg3 = new Mesh(trunkSegGeo, palmTrunkMat);
    seg3.position.set(-0.56, 3.05, 0);
    seg3.rotation.z = 0.34;
    palm.add(seg1, seg2, seg3);

    const crown = new Group();
    crown.position.set(-0.78, 3.65, 0);
    for (let f = 0; f < 6; f++) {
      const fa = (f / 6) * Math.PI * 2;
      const frond = new Mesh(frondGeo, palmLeafMat);
      frond.position.set(Math.cos(fa) * 0.95, -0.15, Math.sin(fa) * 0.95);
      frond.rotation.y = -fa + Math.PI / 2;
      frond.rotation.x = 1.18;
      crown.add(frond);
    }
    palm.add(crown);
    group.add(palm);

    ctx.swayProps.push({
      obj: crown,
      axis: 'z',
      baseRot: 0,
      amplitude: 0.08,
      speed: 1.7,
      phase: i * 1.1,
    });
  }

  return ctx.handle;
}

/**
 * 5. `candy` (180,-120 — Sunlit Golden-Pastel Orchard Courtyard):
 * Warm cobblestone & cream-stone radial plaza, manicured pastel-berry hedges & golden-peach
 * blossom orchard shrubs, charming striped courtyard gazebos/pergolas, caramel-stone
 * stepping avenue, glowing honey-orb lamp posts.
 */
function buildCandyOrchardPrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_candy';
  const ctx = createMutableHandle('candy', group);
  const R = Math.max(13, shelter.radius);

  const creamStoneMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfff1dc,
      emissive: 0xffe0b2,
      emissiveIntensity: 0.04,
      roughness: 0.76,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'stoneMasonry',
    { bumpScale: 0.16, envMapIntensity: 0.78 },
  );
  const caramelMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xdf9559,
      emissive: 0x8d4e1f,
      emissiveIntensity: 0.04,
      roughness: 0.68,
    }),
    'sandstone',
    { bumpScale: 0.14, envMapIntensity: 0.78 },
  );
  const hedgeLeafMat = new MeshStandardMaterial({
    color: 0x5cad60,
    emissive: 0x2e7d32,
    emissiveIntensity: 0.05,
    roughness: 0.78,
    envMapIntensity: 0.65,
  });
  const berryPinkMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xff6b9d,
      emissive: 0xff4081,
      emissiveIntensity: 0.12,
      roughness: 0.42,
    }),
    'roofSlate',
    { bumpScale: 0.12, envMapIntensity: 0.88 },
  );
  const peachBlossomMat = new MeshStandardMaterial({
    color: 0xffb38a,
    emissive: 0xff8a65,
    emissiveIntensity: 0.14,
    roughness: 0.48,
    envMapIntensity: 0.76,
  });
  const mintStripeMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x80cbc4,
      emissive: 0x26a69a,
      emissiveIntensity: 0.08,
      roughness: 0.44,
    }),
    'roofSlate',
    { bumpScale: 0.12, envMapIntensity: 0.88 },
  );

  // Warm cobblestone & cream-stone radial plaza (r = 10.1 .. R + 0.8)
  const plazaRing = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(10.05, R + 0.8, 40), 4.0), creamStoneMat),
  );
  plazaRing.rotation.x = -Math.PI / 2;
  plazaRing.position.y = 0.01;
  group.add(plazaRing);

  const plazaCurb = new Mesh(boxUv(new TorusGeometry(R + 0.82, 0.14, 8, 44), 3.0), caramelMat);
  plazaCurb.rotation.x = Math.PI / 2;
  plazaCurb.scale.set(1, 1, 0.55);
  plazaCurb.position.y = 0.05;
  group.add(plazaCurb);

  // Caramel-stone stepping avenue along +Z entrance and side paths
  const stepStoneGeo = boxUv(new CylinderGeometry(0.95, 1.05, 0.09, 10), 2.5);
  for (let i = 0; i < 6; i++) {
    const sz = 10.7 + i * 1.45;
    if (sz > R + 3.6) break;
    const st = markGroundOverlay(new Mesh(stepStoneGeo, caramelMat));
    st.scale.set(1.45, 1, 0.82);
    st.position.set(Math.sin(i * 0.9) * 0.32, 0.035, sz);
    group.add(st);
  }
  const sideStepGeo = boxUv(new CylinderGeometry(0.72, 0.8, 0.08, 10), 2.5);
  for (const angle of [0, Math.PI, -Math.PI / 2] as const) {
    for (let i = 0; i < 4; i++) {
      const sr = 11.2 + i * 1.55;
      if (sr > R + 3.2) break;
      const st = markGroundOverlay(new Mesh(sideStepGeo, caramelMat));
      st.position.set(Math.cos(angle) * sr, 0.032, Math.sin(angle) * sr);
      group.add(st);
    }
  }

  // Manicured pastel-berry hedges along r = R - 1.6
  const hedgeGeo = new BoxGeometry(2.1, 0.48, 0.72);
  const berryGeo = new SphereGeometry(0.14, 8, 6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.35;
    if (isCardinalCorridor(a, 0.34)) continue;
    const hr = R - 1.65;
    const hx = Math.cos(a) * hr;
    const hz = Math.sin(a) * hr;

    const hedge = new Mesh(hedgeGeo, hedgeLeafMat);
    hedge.position.set(hx, 0.24, hz);
    hedge.rotation.y = -a + Math.PI / 2;
    group.add(hedge);

    for (let b = -1; b <= 1; b++) {
      const berry = new Mesh(berryGeo, b === 0 ? peachBlossomMat : berryPinkMat);
      berry.position.set(
        hx + Math.cos(a + Math.PI / 2) * b * 0.58,
        0.5,
        hz + Math.sin(a + Math.PI / 2) * b * 0.58,
      );
      group.add(berry);
    }
  }

  // Charming striped courtyard gazebos/pergolas in back diagonal gardens
  const gazeboColGeo = boxUv(new CylinderGeometry(0.12, 0.14, 2.1, 8), 2.0);
  const gazeboRoofGeo = boxUv(new ConeGeometry(1.75, 1.15, 8), 2.2);
  const gazeboRingGeo = boxUv(new TorusGeometry(1.45, 0.11, 6, 16), 2.2);
  const gazeboAngles = [Math.PI * 1.24, Math.PI * 1.76];
  for (let g = 0; g < gazeboAngles.length; g++) {
    const ga = gazeboAngles[g]!;
    const gr = R - 0.6;
    const gzGrp = new Group();
    gzGrp.position.set(Math.cos(ga) * gr, 0, Math.sin(ga) * gr);

    for (let c = 0; c < 4; c++) {
      const ca = (c / 4) * Math.PI * 2 + Math.PI / 4;
      const col = new Mesh(gazeboColGeo, creamStoneMat);
      col.position.set(Math.cos(ca) * 1.15, 1.05, Math.sin(ca) * 1.15);
      gzGrp.add(col);
    }
    const roof = new Mesh(gazeboRoofGeo, g === 0 ? berryPinkMat : mintStripeMat);
    roof.position.y = 2.65;
    const trim = new Mesh(gazeboRingGeo, caramelMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = 2.1;
    gzGrp.add(roof, trim);
    group.add(gzGrp);
  }

  // Glowing honey-orb lamp posts flanking +Z avenue and diagonal plaza
  const postGeo = boxUv(new CylinderGeometry(0.08, 0.12, 1.75, 8), 2.0);
  const honeyOrbGeo = new SphereGeometry(0.26, 10, 8);
  const lampPositions: readonly [number, number][] = [
    [-2.4, 12.2],
    [2.4, 12.2],
    [-2.4, R + 1.2],
    [2.4, R + 1.2],
    [Math.cos(Math.PI * 0.25) * (R - 0.4), Math.sin(Math.PI * 0.25) * (R - 0.4)],
    [Math.cos(Math.PI * 0.75) * (R - 0.4), Math.sin(Math.PI * 0.75) * (R - 0.4)],
  ];
  for (let i = 0; i < lampPositions.length; i++) {
    const [lx, lz] = lampPositions[i]!;
    const orbMat = new MeshStandardMaterial({
      color: 0xfffdf0,
      emissive: 0xffc648,
      emissiveIntensity: 1.52,
      roughness: 0.12,
    });
    const post = new Mesh(postGeo, caramelMat);
    post.position.set(lx, 0.88, lz);
    const orb = markGlowDecor(new Mesh(honeyOrbGeo, orbMat));
    orb.position.set(lx, 1.88, lz);
    group.add(post, orb);

    ctx.glowOrbs.push({
      mat: orbMat,
      baseIntensity: 1.52,
      amplitude: 0.25,
      speed: 2.9,
      phase: i * 0.85,
    });
  }

  // Festive candy fairytale string-light garlands, floral gazebo vines & twin sparkling crystal fountains!
  const candyCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const candyBulbGeo = new OctahedronGeometry(0.14, 0);
  const candyBulbMats = createTwinkleBulbMats([0xffe070, 0xff88c8, 0x7efce8], ctx, 1.55, 0.26);
  const candyGarlandPairs: readonly [number, number][] = [
    [0, 2],
    [1, 3],
    [0, 5],
    [1, 4],
  ];
  for (const [ia, ib] of candyGarlandPairs) {
    const a = lampPositions[ia]!;
    const b = lampPositions[ib]!;
    addPrecinctFairyGarland(
      group,
      a[0],
      1.82,
      a[1],
      b[0],
      1.82,
      b[1],
      0.38,
      6,
      caramelMat,
      candyBulbMats,
      candyBulbGeo,
      candyCordGeo,
    );
  }
  const candyRoseMat = new MeshStandardMaterial({
    color: 0xff7cb8,
    emissive: 0xff4081,
    emissiveIntensity: 0.26,
    roughness: 0.36,
  });
  const candyWistMat = new MeshStandardMaterial({
    color: 0xffd180,
    emissive: 0xffab40,
    emissiveIntensity: 0.28,
    roughness: 0.36,
  });
  for (let g = 0; g < gazeboAngles.length; g++) {
    const ga = gazeboAngles[g]!;
    const gr = R - 0.6;
    addClimbingFloralCluster(
      group,
      Math.cos(ga) * gr,
      2.18,
      Math.sin(ga) * gr,
      2.3,
      -ga,
      candyRoseMat,
      candyWistMat,
      hedgeLeafMat,
      6,
    );
  }
  // Twin sparkling pastel crystal courtyard fountains on the front diagonal orchard plaza
  const candyBasinGeo = boxUv(new CylinderGeometry(0.95, 1.08, 0.26, 16), 2.2);
  const candyWaterMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x7ef8f2,
      emissive: 0x26c6da,
      emissiveIntensity: 0.22,
      roughness: 0.08,
      metalness: 0.14,
      transparent: true,
      opacity: 0.88,
      side: DoubleSide,
    }),
    'waterNormal',
    { normalScale: 0.45, envMapIntensity: 1.4 },
  );
  const candyPoolGeo = new CircleGeometry(0.84, 16);
  const candyFountainAngles = [Math.PI * 0.34, Math.PI * 0.66];
  for (let f = 0; f < candyFountainAngles.length; f++) {
    const fa = candyFountainAngles[f]!;
    const fr = R - 1.1;
    const fx = Math.cos(fa) * fr;
    const fz = Math.sin(fa) * fr;
    const basin = new Mesh(candyBasinGeo, creamStoneMat);
    basin.position.set(fx, 0.13, fz);
    const pool = markGroundOverlay(new Mesh(candyPoolGeo, candyWaterMat));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(fx, 0.27, fz);
    group.add(basin, pool);
    addSparklingFountainArcs(
      group,
      fx,
      0.28,
      fz,
      4,
      0.76,
      0.98,
      f === 0 ? 0xff85c8 : 0x70f8ff,
      ctx,
      f * 1.6,
    );
  }
  addCourtyardSparkleOrbs(group, 10.6, R + 1.2, 10, [0xffe07a, 0xff94d2, 0x84fff0], 1.1, 3.6, ctx);

  // Golden-peach blossom orchard shrubs around outer perimeter (r = R + 1.2 .. R + 2.8)
  const shrubGeo = new SphereGeometry(0.85, 10, 8);
  const blossomGeo = new SphereGeometry(0.22, 8, 6);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.18;
    const r = R + 1.5 + hash01(i * 6.4) * 1.1;
    const sx = Math.cos(a) * r;
    const sz = Math.sin(a) * r;
    if (isInPathway(sx, sz, 3.0, 2.4)) continue;

    const shrub = new Mesh(shrubGeo, hedgeLeafMat);
    shrub.scale.set(1.15, 0.82, 1.15);
    shrub.position.set(sx, 0.45, sz);
    group.add(shrub);

    for (let k = 0; k < 4; k++) {
      const ka = (k / 4) * Math.PI * 2 + i;
      const fl = new Mesh(blossomGeo, peachBlossomMat);
      fl.position.set(sx + Math.cos(ka) * 0.62, 0.72 + (k % 2) * 0.22, sz + Math.sin(ka) * 0.62);
      group.add(fl);
    }
  }

  return ctx.handle;
}

/**
 * 6. `blossom` (-120,-180 — Spring Sakura Zen Garden):
 * Tranquil curved lotus pond with floating green lily pads & pink lotus flowers, arching
 * red-lacquer wooden garden bridge at the entrance approach, carved mossy stone lanterns (`toro`),
 * raked gravel garden border, weeping cherry-blossom trees framing the sanctuary, drifts of
 * fallen pink petals.
 */
function buildBlossomZenPrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_blossom';
  const ctx = createMutableHandle('blossom', group);
  const R = Math.max(12, shelter.radius);

  const pondMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x2cb3aa,
      emissive: 0x0a544e,
      emissiveIntensity: 0.1,
      roughness: 0.08,
      metalness: 0.16,
      transparent: true,
      opacity: 0.88,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'waterNormal',
    { normalScale: 0.48, envMapIntensity: 1.45 },
  );
  const pondShimmerMat = new MeshBasicMaterial({
    color: 0xdffef9,
    transparent: true,
    opacity: 0.26,
    side: DoubleSide,
    depthWrite: false,
  });
  const gravelMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xe6e0d4,
      roughness: 0.9,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'sandstone',
    { bumpScale: 0.14, envMapIntensity: 0.66 },
  );
  const rakeLineMat = new MeshBasicMaterial({
    color: 0xcbc2b4,
    transparent: true,
    opacity: 0.52,
    side: DoubleSide,
    depthWrite: false,
  });
  const lacquerRedMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xc62828,
      emissive: 0x7f1d1d,
      emissiveIntensity: 0.06,
      roughness: 0.36,
    }),
    'bark',
    { bumpScale: 0.12, envMapIntensity: 0.88 },
  );
  const graniteMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x9c9e9f,
      roughness: 0.84,
    }),
    'stoneMasonry',
    { bumpScale: 0.2, envMapIntensity: 0.74 },
  );
  const lilyMat = new MeshStandardMaterial({
    color: 0x459e49,
    emissive: 0x1b5e20,
    emissiveIntensity: 0.04,
    roughness: 0.76,
    envMapIntensity: 0.65,
    side: DoubleSide,
  });
  const lotusMat = new MeshStandardMaterial({
    color: 0xff85c0,
    emissive: 0xff4081,
    emissiveIntensity: 0.16,
    roughness: 0.42,
    envMapIntensity: 0.78,
  });
  const sakuraBarkMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x5c3e38,
      roughness: 0.88,
    }),
    'bark',
    { bumpScale: 0.22, envMapIntensity: 0.64 },
  );
  const sakuraCanopyMat = new MeshStandardMaterial({
    color: 0xffa6d0,
    emissive: 0xff69b4,
    emissiveIntensity: 0.08,
    roughness: 0.72,
    envMapIntensity: 0.7,
  });
  const petalDriftMat = new MeshBasicMaterial({
    color: 0xffb7dc,
    transparent: true,
    opacity: 0.68,
    side: DoubleSide,
    depthWrite: false,
  });

  // Tranquil curved lotus pond (r = 10.1 .. 13.1)
  const pond = markGroundOverlay(new Mesh(boxUv(new RingGeometry(10.05, 13.1, 48), 4.5), pondMat));
  pond.rotation.x = -Math.PI / 2;
  pond.position.y = 0.011;
  group.add(pond);

  const pondShimmer = new Mesh(new RingGeometry(10.6, 12.5, 44), pondShimmerMat);
  pondShimmer.rotation.x = -Math.PI / 2;
  pondShimmer.position.y = 0.016;
  group.add(pondShimmer);
  ctx.shimmerRings.push({
    mesh: pondShimmer,
    baseOpacity: 0.26,
    speed: 1.9,
    phase: 0.3,
    rotateSpeed: 0.08,
  });

  // Raked gravel garden border (r = 13.1 .. R + 2.4)
  const gravel = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(13.05, R + 2.4, 48), 4.5), gravelMat),
  );
  gravel.rotation.x = -Math.PI / 2;
  gravel.position.y = 0.009;
  group.add(gravel);

  for (let k = 0; k < 3; k++) {
    const rLine = 13.6 + k * 0.9;
    const rake = new Mesh(new RingGeometry(rLine, rLine + 0.08, 48), rakeLineMat);
    rake.rotation.x = -Math.PI / 2;
    rake.position.y = 0.014;
    group.add(rake);
  }

  // Floating green lily pads & pink lotus flowers on the pond
  const lilyGeo = new CircleGeometry(0.56, 14, 0.25, Math.PI * 1.82);
  const lotusGeo = new ConeGeometry(0.24, 0.32, 7);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + 0.22;
    if (isCardinalCorridor(a, 0.32)) continue;
    const lr = 11.1 + (i % 2) * 1.05;
    const lx = Math.cos(a) * lr;
    const lz = Math.sin(a) * lr;

    const pad = markGroundOverlay(new Mesh(lilyGeo, lilyMat));
    pad.rotation.x = -Math.PI / 2;
    pad.rotation.z = i * 1.2;
    pad.position.set(lx, 0.022, lz);
    group.add(pad);

    if (i % 2 === 0) {
      const lotus = new Mesh(lotusGeo, lotusMat);
      lotus.rotation.x = Math.PI;
      lotus.position.set(lx, 0.18, lz);
      group.add(lotus);
      ctx.bobItems.push({
        mesh: lotus,
        baseY: 0.18,
        amplitude: 0.04,
        speed: 2.4,
        phase: i * 0.7,
      });
    }
  }

  // Arching red-lacquer wooden garden bridge at the +Z entrance approach (z = 9.9 .. 13.3)
  const bridge = new Group();
  bridge.position.set(0, 0, 11.55);
  const deckGeo = boxUv(new BoxGeometry(2.8, 0.13, 0.56), 2.4);
  for (let p = -3; p <= 3; p++) {
    const t = p / 3;
    const plank = new Mesh(deckGeo, lacquerRedMat);
    plank.position.set(0, 0.38 - t * t * 0.26, p * 0.54);
    plank.rotation.x = t * 0.16;
    bridge.add(plank);
  }
  const bRailGeo = boxUv(new BoxGeometry(0.12, 0.1, 3.8), 2.4);
  const bPostGeo = boxUv(new CylinderGeometry(0.08, 0.1, 0.65, 8), 1.8);
  for (const side of [-1, 1] as const) {
    const rail = new Mesh(bRailGeo, lacquerRedMat);
    rail.position.set(side * 1.38, 0.68, 0);
    bridge.add(rail);
    for (const pz of [-1.55, 0, 1.55] as const) {
      const post = new Mesh(bPostGeo, lacquerRedMat);
      post.position.set(side * 1.38, pz === 0 ? 0.62 : 0.45, pz);
      bridge.add(post);
    }
  }
  group.add(bridge);

  // Carved mossy stone lanterns (toro)
  const toroBaseGeo = boxUv(new CylinderGeometry(0.28, 0.36, 0.35, 6), 1.8);
  const toroShaftGeo = boxUv(new CylinderGeometry(0.15, 0.18, 0.65, 6), 1.8);
  const toroBoxGeo = new BoxGeometry(0.36, 0.34, 0.36);
  const toroRoofGeo = boxUv(new ConeGeometry(0.52, 0.34, 6), 1.8);
  const toroAngles = [
    Math.PI * 0.38,
    Math.PI * 0.62,
    Math.PI * 0.88,
    Math.PI * 1.12,
    Math.PI * 1.88,
    Math.PI * 0.12,
  ];
  for (let i = 0; i < toroAngles.length; i++) {
    const a = toroAngles[i]!;
    const tr = 13.9;
    const tx = Math.cos(a) * tr;
    const tz = Math.sin(a) * tr;
    if (isInPathway(tx, tz, 2.7, 2.2)) continue;

    const base = new Mesh(toroBaseGeo, graniteMat);
    base.position.set(tx, 0.18, tz);
    const shaft = new Mesh(toroShaftGeo, graniteMat);
    shaft.position.set(tx, 0.68, tz);
    const lanternMat = new MeshStandardMaterial({
      color: 0xfffdf0,
      emissive: 0xffc45c,
      emissiveIntensity: 1.54,
      roughness: 0.14,
    });
    const box = markGlowDecor(new Mesh(toroBoxGeo, lanternMat));
    box.position.set(tx, 1.16, tz);
    const roof = new Mesh(toroRoofGeo, graniteMat);
    roof.position.set(tx, 1.48, tz);
    group.add(base, shaft, box, roof);

    ctx.glowOrbs.push({
      mat: lanternMat,
      baseIntensity: 1.54,
      amplitude: 0.24,
      speed: 3.0,
      phase: i * 1.2,
    });
  }

  // Climbing sakura & wisteria blossom garlands on the arching lacquer bridge + glowing lotus pond lanterns!
  const blosWisteriaMat = new MeshStandardMaterial({
    color: 0xd4a6ff,
    emissive: 0xa266ff,
    emissiveIntensity: 0.3,
    roughness: 0.36,
  });
  for (const side of [-1, 1] as const) {
    addClimbingFloralCluster(
      group,
      side * 1.44,
      0.74,
      11.55,
      3.5,
      0,
      lotusMat,
      blosWisteriaMat,
      lilyMat,
      7,
    );
  }
  const blosCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const blosBulbGeo = new OctahedronGeometry(0.14, 0);
  const blosBulbMats = createTwinkleBulbMats([0xffd978, 0xff9ed6, 0xdeb8ff], ctx, 1.54, 0.26);
  // Warm golden paper-lantern fairy garlands connecting the bridge to flanking stone toro lanterns
  for (const side of [-1, 1] as const) {
    const a = side < 0 ? Math.PI * 0.62 : Math.PI * 0.38;
    addPrecinctFairyGarland(
      group,
      side * 1.38,
      1.05,
      13.1,
      Math.cos(a) * 13.9,
      1.35,
      Math.sin(a) * 13.9,
      0.34,
      6,
      lacquerRedMat,
      blosBulbMats,
      blosBulbGeo,
      blosCordGeo,
    );
  }
  // Sparkling zen water fountain arcs in the lotus pond flanking the red-lacquer bridge
  for (const side of [-1, 1] as const) {
    addSparklingFountainArcs(
      group,
      side * 3.8,
      0.04,
      11.2,
      3,
      0.72,
      0.84,
      0x70f8e8,
      ctx,
      side > 0 ? 0.5 : 2.1,
    );
  }
  // Floating glowing lotus flower lanterns (đèn hoa sen) across the Blossom Sanctuary lotus pond
  const blosLotusCoreMat = new MeshStandardMaterial({
    color: 0xfffef2,
    emissive: 0xffcf54,
    emissiveIntensity: 1.58,
    roughness: 0.1,
  });
  const blosLotusHaloMat = new MeshBasicMaterial({
    color: 0xffe494,
    transparent: true,
    opacity: 0.36,
    side: DoubleSide,
    depthWrite: false,
  });
  ctx.glowOrbs.push({
    mat: blosLotusCoreMat,
    baseIntensity: 1.58,
    amplitude: 0.25,
    speed: 2.4,
    phase: 0.5,
  });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    if (isCardinalCorridor(a, 0.28)) continue;
    const lr = 10.9 + (i % 2) * 1.25;
    addFloatingLotusLantern(
      group,
      Math.cos(a) * lr,
      0.03,
      Math.sin(a) * lr,
      lotusMat,
      blosLotusCoreMat,
      lilyMat,
      blosLotusHaloMat,
      ctx,
      i * 0.9,
      1.02,
    );
  }
  addCourtyardSparkleOrbs(group, 10.4, R + 1.4, 10, [0xffe082, 0xff9cd8, 0xd8b4fe], 1.1, 3.8, ctx);

  // Weeping cherry-blossom trees framing the back & outer diagonal sanctuary
  const sakuraTrunkGeo = boxUv(new CylinderGeometry(0.18, 0.28, 2.2, 8), 2.0);
  const sakuraDomeGeo = new SphereGeometry(1.55, 12, 10);
  const sakuraWeepGeo = new ConeGeometry(0.45, 1.5, 6);
  const treeAngles = [Math.PI * 1.18, Math.PI * 1.42, Math.PI * 1.58, Math.PI * 1.82];
  for (let i = 0; i < treeAngles.length; i++) {
    const a = treeAngles[i]!;
    const tr = R + 1.55;
    const tree = new Group();
    tree.position.set(Math.cos(a) * tr, 0, Math.sin(a) * tr);

    const trunk = new Mesh(sakuraTrunkGeo, sakuraBarkMat);
    trunk.position.y = 1.1;
    trunk.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.12;
    tree.add(trunk);

    const canopy = new Group();
    canopy.position.set(0, 2.45, 0);
    const puff = new Mesh(sakuraDomeGeo, sakuraCanopyMat);
    puff.scale.set(1.2, 0.72, 1.2);
    canopy.add(puff);
    for (let w = 0; w < 4; w++) {
      const wa = (w / 4) * Math.PI * 2 + 0.4;
      const weep = new Mesh(sakuraWeepGeo, sakuraCanopyMat);
      weep.rotation.x = Math.PI;
      weep.position.set(Math.cos(wa) * 1.05, -0.55, Math.sin(wa) * 1.05);
      canopy.add(weep);
    }
    tree.add(canopy);
    group.add(tree);

    ctx.swayProps.push({
      obj: canopy,
      axis: 'z',
      baseRot: 0,
      amplitude: 0.06,
      speed: 1.6,
      phase: i * 1.0,
    });
  }

  // Drifts of fallen pink sakura petals
  const driftGeo = new CircleGeometry(0.9, 12);
  driftGeo.scale(1.5, 0.75, 1);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.3;
    const dr = R + 0.4 + hash01(i * 4.1) * 1.8;
    const dx = Math.cos(a) * dr;
    const dz = Math.sin(a) * dr;
    if (isInPathway(dx, dz, 3.0, 2.4)) continue;
    const drift = new Mesh(driftGeo, petalDriftMat);
    drift.rotation.x = -Math.PI / 2;
    drift.rotation.z = i * 0.7;
    drift.position.set(dx, 0.017, dz);
    group.add(drift);
  }

  return ctx.handle;
}

/**
 * 7. `starlight` (120,180 — Alpine Observatory Peak):
 * Stepped dark-slate alpine terrace, outer ring of ancient standing stones carved with glowing
 * starlight runes, gilded astronomical armillary/sundial pedestals, frost-rimmed mountain crags,
 * mirror starlight reflecting pool, low drifting alpine cloud mist ring.
 */
function buildStarlightPeakPrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_starlight';
  const ctx = createMutableHandle('starlight', group);
  const R = Math.max(12, shelter.radius);
  const cosmicViolet = shelter.colorHex || 0xb388ff;

  const slateMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x354066,
      emissive: 0x1a1e3a,
      emissiveIntensity: 0.05,
      roughness: 0.78,
      metalness: 0.14,
    }),
    'stoneMasonry',
    { bumpScale: 0.2, envMapIntensity: 0.82 },
  );
  const cragRockMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x3d4869,
      emissive: 0x1a1e3a,
      emissiveIntensity: 0.04,
      roughness: 0.86,
      metalness: 0.1,
    }),
    'rock',
    { bumpScale: 0.26, envMapIntensity: 0.76 },
  );
  const mirrorPoolMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x13203d,
      emissive: 0x312e81,
      emissiveIntensity: 0.14,
      roughness: 0.08,
      metalness: 0.42,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
    'waterNormal',
    { normalScale: 0.32, envMapIntensity: 1.45 },
  );
  const goldMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffe082,
      emissive: 0xffca28,
      emissiveIntensity: 0.18,
      metalness: 0.84,
      roughness: 0.2,
    }),
    'agedMetal',
    { bumpScale: 0.06, envMapIntensity: 1.25 },
  );
  const frostMat = new MeshStandardMaterial({
    color: 0xe6f2ff,
    emissive: 0x90caf9,
    emissiveIntensity: 0.05,
    roughness: 0.72,
    envMapIntensity: 0.78,
  });
  const cloudMistMat = new MeshBasicMaterial({
    color: 0xc4b5fd,
    transparent: true,
    opacity: 0.18,
    side: DoubleSide,
    depthWrite: false,
  });

  // Stepped dark-slate alpine terrace (r = 9.7 .. 13.3)
  const terraceDisc = new Mesh(boxUv(new CylinderGeometry(13.3, 13.8, 0.22, 12), 4.5), slateMat);
  terraceDisc.position.y = 0.11;
  group.add(terraceDisc);

  // Mirror starlight reflecting pool ring atop the terrace (r = 10.2 .. 12.6)
  const mirrorPool = markGroundOverlay(
    new Mesh(boxUv(new RingGeometry(10.2, 12.6, 36), 4.2), mirrorPoolMat),
  );
  mirrorPool.rotation.x = -Math.PI / 2;
  mirrorPool.position.y = 0.23;
  group.add(mirrorPool);

  const starTwinkleMat = new MeshBasicMaterial({
    color: 0xe0f7fa,
    transparent: true,
    opacity: 0.55,
    side: DoubleSide,
    depthWrite: false,
  });
  const starRing = new Mesh(new RingGeometry(11.1, 11.45, 36), starTwinkleMat);
  starRing.rotation.x = -Math.PI / 2;
  starRing.position.y = 0.235;
  group.add(starRing);
  ctx.shimmerRings.push({
    mesh: starRing,
    baseOpacity: 0.42,
    speed: 2.4,
    phase: 0.5,
    rotateSpeed: -0.1,
  });

  // Flat slate entrance causeways across the reflecting pool at +Z and cardinal paths
  const causewayGeo = boxUv(new BoxGeometry(3.0, 0.12, 3.8), 3.0);
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2;
    const causeway = new Mesh(causewayGeo, slateMat);
    causeway.rotation.y = yaw;
    causeway.position.set(Math.sin(yaw) * 11.6, 0.22, Math.cos(yaw) * 11.6);
    group.add(causeway);
  }

  // Twin gilded astronomical armillary / sundial pedestals flanking +Z approach
  const pedColGeo = boxUv(new CylinderGeometry(0.32, 0.44, 0.95, 8), 2.0);
  const armRingGeo = boxUv(new TorusGeometry(0.55, 0.045, 6, 20), 1.6);
  const armStarGeo = new OctahedronGeometry(0.16, 0);
  for (const side of [-1, 1] as const) {
    const px = side * 4.4;
    const pz = 11.2;
    const ped = new Mesh(pedColGeo, slateMat);
    ped.position.set(px, 0.68, pz);
    const ringA = new Mesh(armRingGeo, goldMat);
    ringA.position.set(px, 1.65, pz);
    ringA.rotation.x = Math.PI * 0.3;
    const ringB = new Mesh(armRingGeo, goldMat);
    ringB.scale.setScalar(0.76);
    ringB.position.set(px, 1.65, pz);
    ringB.rotation.y = Math.PI * 0.4;
    const core = new Mesh(armStarGeo, goldMat);
    core.position.set(px, 1.65, pz);
    group.add(ped, ringA, ringB, core);

    ctx.spinRings.push({ mesh: ringA, axis: 'y', speed: 0.75 * side });
    ctx.spinRings.push({ mesh: ringB, axis: 'z', speed: -1.05 * side });
  }

  // Outer ring of ancient standing stones carved with glowing starlight runes (r = R + 0.4)
  const menhirGeo = boxUv(new BoxGeometry(0.68, 1.85, 0.42), 2.2);
  const runeBandGeo = new BoxGeometry(0.72, 0.24, 0.46);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.25;
    if (isCardinalCorridor(a, 0.34)) continue;
    const sr = R + 0.4;
    const sx = Math.cos(a) * sr;
    const sz = Math.sin(a) * sr;

    const stone = new Mesh(menhirGeo, cragRockMat);
    stone.position.set(sx, 0.92, sz);
    stone.rotation.y = -a + Math.PI / 2;
    stone.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.06;

    const runeMat = new MeshStandardMaterial({
      color: 0xf0ffff,
      emissive: i % 2 === 0 ? cosmicViolet : 0x38f6ff,
      emissiveIntensity: 1.54,
      roughness: 0.14,
    });
    const rune = markGlowDecor(new Mesh(runeBandGeo, runeMat));
    rune.position.set(sx, 1.15, sz);
    rune.rotation.y = stone.rotation.y;
    rune.rotation.z = stone.rotation.z;
    group.add(stone, rune);

    ctx.glowOrbs.push({
      mat: runeMat,
      baseIntensity: 1.54,
      amplitude: 0.3,
      speed: 2.7,
      phase: i * 0.9,
    });
  }

  // Twinkling celestial starlight string-light garlands between standing stones + mirror pool star-lanterns!
  const starCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const starBulbGeo = new OctahedronGeometry(0.14, 0);
  const starBulbMats = createTwinkleBulbMats([0xffe680, 0x6ef8ff, 0xd4a6ff], ctx, 1.58, 0.3);
  const menhirTips: [number, number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.25;
    if (isCardinalCorridor(a, 0.34)) continue;
    const sr = R + 0.4;
    menhirTips.push([Math.cos(a) * sr, 1.78, Math.sin(a) * sr]);
  }
  for (let i = 0; i < menhirTips.length; i++) {
    const pA = menhirTips[i]!;
    const pB = menhirTips[(i + 1) % menhirTips.length]!;
    if (Math.hypot(pA[0] - pB[0], pA[2] - pB[2]) < 10.5) {
      addPrecinctFairyGarland(
        group,
        pA[0],
        pA[1],
        pA[2],
        pB[0],
        pB[1],
        pB[2],
        0.42,
        6,
        goldMat,
        starBulbMats,
        starBulbGeo,
        starCordGeo,
      );
    }
  }
  // Twin sparkling stardust crystal water arcs flanking the armillary pedestals
  for (const side of [-1, 1] as const) {
    addSparklingFountainArcs(
      group,
      side * 6.0,
      0.24,
      10.0,
      4,
      0.78,
      0.96,
      side > 0 ? 0x5cf6ff : 0xc084fc,
      ctx,
      side > 0 ? 0.4 : 2.0,
    );
  }
  // Floating celestial star-lotus lanterns on the Starlight mirror reflecting pool
  const starPadMat = new MeshStandardMaterial({
    color: 0x3949ab,
    emissive: 0x5c6bc0,
    emissiveIntensity: 0.22,
    roughness: 0.35,
    side: DoubleSide,
  });
  const starPetalMat = new MeshStandardMaterial({
    color: 0xd8b4fe,
    emissive: 0xa855f7,
    emissiveIntensity: 0.52,
    roughness: 0.22,
    transparent: true,
    opacity: 0.92,
  });
  const starCoreMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe478,
    emissiveIntensity: 1.62,
    roughness: 0.1,
  });
  const starHaloMat = new MeshBasicMaterial({
    color: 0x8efaff,
    transparent: true,
    opacity: 0.36,
    side: DoubleSide,
    depthWrite: false,
  });
  ctx.glowOrbs.push({
    mat: starCoreMat,
    baseIntensity: 1.62,
    amplitude: 0.28,
    speed: 2.8,
    phase: 0.6,
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.39;
    if (isCardinalCorridor(a, 0.28)) continue;
    const lr = 11.4 + (i % 2) * 0.55;
    addFloatingLotusLantern(
      group,
      Math.cos(a) * lr,
      0.24,
      Math.sin(a) * lr,
      starPetalMat,
      starCoreMat,
      starPadMat,
      starHaloMat,
      ctx,
      i * 0.95,
      0.95,
    );
  }
  addCourtyardSparkleOrbs(group, 10.2, R + 1.5, 10, [0xffe880, 0x70f8ff, 0xd4a6ff], 1.2, 4.0, ctx);

  // Frost-rimmed mountain crags around outer alpine rim (r = R + 1.5 .. R + 2.9)
  const cragGeo = boxUv(new ConeGeometry(0.95, 1.75, 5), 2.5);
  const cragFrostGeo = new ConeGeometry(0.55, 0.7, 5);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.14;
    const cr = R + 1.7 + hash01(i * 5.8) * 1.1;
    const cx = Math.cos(a) * cr;
    const cz = Math.sin(a) * cr;
    if (isInPathway(cx, cz, 3.0, 2.4)) continue;

    const crag = new Mesh(cragGeo, cragRockMat);
    const s = 0.72 + hash01(i * 2.9) * 0.55;
    crag.scale.set(s, s, s);
    crag.position.set(cx, 0.8 * s, cz);
    crag.rotation.y = i * 1.2;
    const cap = new Mesh(cragFrostGeo, frostMat);
    cap.scale.set(s, s, s);
    cap.position.set(cx, 1.32 * s, cz);
    cap.rotation.y = crag.rotation.y;
    group.add(crag, cap);
  }

  // Low drifting alpine cloud mist ring
  const mist = new Mesh(new RingGeometry(R - 0.6, R + 3.0, 40), cloudMistMat);
  mist.rotation.x = -Math.PI / 2;
  mist.position.y = 0.26;
  group.add(mist);
  ctx.mistRings.push({
    mesh: mist,
    baseY: 0.26,
    baseOpacity: 0.18,
    rotateSpeed: -0.07,
    phase: 1.1,
  });

  return ctx.handle;
}

/**
 * 8. `fairy` (205,205 — Lâu Đài Nữ Hoàng Tiên):
 * Iridescent rose-quartz royal terrace, 7-hue shimmering rainbow moat & mini-waterfall cascades,
 * arched crystal-gold entrance bridge at +Z, blooming bell-flower lantern pedestals, and dreamy
 * pink-gold pixie mist ring.
 */
function buildFairyQueenPrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  const group = new Group();
  group.name = 'precinct_fairy';
  const ctx = createMutableHandle('fairy', group);
  const R = Math.max(16, shelter.radius);

  const quartzMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffeaf6,
      emissive: 0xff80d5,
      emissiveIntensity: 0.08,
      roughness: 0.36,
      metalness: 0.18,
    }),
    'marble',
    { bumpScale: 0.1, envMapIntensity: 1.18 },
  );
  const roseGoldMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffcf86,
      emissive: 0xff9e5e,
      emissiveIntensity: 0.22,
      metalness: 0.86,
      roughness: 0.18,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.32 },
  );

  // Pearlescent rose-quartz terrace disc
  const terrace = new Mesh(boxUv(new CylinderGeometry(R - 1.4, R - 0.6, 0.26, 24), 4.5), quartzMat);
  terrace.position.y = 0.13;
  group.add(terrace);

  // 7-hue shimmering Rainbow Moat around the Fairy Queen Palace (r = R - 3.6 .. R - 0.8)
  const rainbowBands = [0xff6ec7, 0xffa65c, 0xffe46b, 0x64f5b8, 0x56e8ff, 0xb988ff] as const;
  const moatInner = R - 3.8;
  const bandSpan = 2.8 / rainbowBands.length;
  for (let i = 0; i < rainbowBands.length; i++) {
    const r0 = moatInner + i * bandSpan;
    const r1 = r0 + bandSpan + 0.03;
    const bandMat = new MeshBasicMaterial({
      color: rainbowBands[i]!,
      transparent: true,
      opacity: 0.52,
      side: DoubleSide,
      depthWrite: false,
    });
    const band = markGroundOverlay(new Mesh(new RingGeometry(r0, r1, 48), bandMat));
    band.rotation.x = -Math.PI / 2;
    band.position.y = 0.28;
    group.add(band);
    ctx.shimmerRings.push({
      mesh: band,
      baseOpacity: 0.48,
      speed: 2.2 + i * 0.25,
      phase: i * 0.7,
      rotateSpeed: i % 2 === 0 ? 0.08 : -0.08,
    });
  }

  // Arched Crystal-Gold Entrance Bridge at +Z (+ 3 auxiliary crystal causeways)
  const bridgeDeckGeo = boxUv(new BoxGeometry(3.8, 0.22, 4.6), 3.0);
  const bridgeArchGeo = boxUv(new TorusGeometry(2.1, 0.16, 8, 20, Math.PI), 2.0);
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2;
    const dist = R - 2.3;
    const deck = new Mesh(bridgeDeckGeo, quartzMat);
    deck.rotation.y = yaw;
    deck.position.set(Math.sin(yaw) * dist, 0.36, Math.cos(yaw) * dist);
    group.add(deck);
    if (i === 0) {
      for (const side of [-1, 1] as const) {
        const rail = new Mesh(bridgeArchGeo, roseGoldMat);
        rail.rotation.y = Math.PI / 2;
        rail.position.set(side * 1.85, 0.42, dist);
        group.add(rail);
      }
    }
  }

  // 8 Blooming Bell-Flower Lantern Posts circling the outer moat rim
  const postGeo = boxUv(new CylinderGeometry(0.18, 0.26, 2.2, 8), 1.8);
  const bellGeo = new ConeGeometry(0.52, 0.78, 10);
  const bellColors = [0xff7ac8, 0xc788ff, 0x56f2ff, 0xffe066] as const;
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) / 8) * Math.PI * 2;
    const px = Math.cos(a) * (R - 0.5);
    const pz = Math.sin(a) * (R - 0.5);
    const post = new Mesh(postGeo, roseGoldMat);
    post.position.set(px, 1.1, pz);
    const bellMat = new MeshStandardMaterial({
      color: bellColors[i % bellColors.length]!,
      emissive: bellColors[i % bellColors.length]!,
      emissiveIntensity: 1.25,
      roughness: 0.15,
    });
    const bell = new Mesh(bellGeo, bellMat);
    bell.rotation.x = Math.PI;
    bell.position.set(px, 2.35, pz);
    group.add(post, bell);
  }

  // Dreamy pink-lilac pixie mist ring
  const mistMat = new MeshBasicMaterial({
    color: 0xffacee,
    transparent: true,
    opacity: 0.2,
    side: DoubleSide,
    depthWrite: false,
  });
  const mist = new Mesh(new RingGeometry(R - 0.8, R + 3.2, 44), mistMat);
  mist.rotation.x = -Math.PI / 2;
  mist.position.y = 0.25;
  group.add(mist);
  ctx.mistRings.push({
    mesh: mist,
    baseY: 0.25,
    baseOpacity: 0.2,
    rotateSpeed: 0.09,
    phase: 0.4,
  });

  return ctx.handle;
}

/** Create the signature surrounding courtyard precinct for the given shelter kind. */
export function createCastlePrecinct(shelter: ShelterHouse): CastlePrecinctHandle {
  switch (shelter.kind) {
    case 'castle':
      return buildRoyalCastlePrecinct(shelter);
    case 'fairy':
      return buildFairyQueenPrecinct(shelter);
    case 'mushroom':
      return buildMushroomGladePrecinct(shelter);
    case 'crystal':
      return buildCrystalTundraPrecinct(shelter);
    case 'mermaid':
      return buildMermaidLagoonPrecinct(shelter);
    case 'candy':
      return buildCandyOrchardPrecinct(shelter);
    case 'blossom':
      return buildBlossomZenPrecinct(shelter);
    case 'starlight':
      return buildStarlightPeakPrecinct(shelter);
    default:
      return buildRoyalCastlePrecinct(shelter);
  }
}

/** Build and attach a signature precinct to `houseGroup`, registering its animation handle. */
export function attachCastlePrecinct(
  houseGroup: Group,
  shelter: ShelterHouse,
): CastlePrecinctHandle {
  const handle = createCastlePrecinct(shelter);
  houseGroup.add(handle.group);
  PRECINCT_BY_HOUSE.set(houseGroup, handle);
  enableShadowsOnObject(houseGroup, true, true);
  houseGroup.traverse((obj) => {
    if (obj instanceof Mesh && obj.userData['noShadowCast'] === true) {
      obj.castShadow = false;
      obj.receiveShadow = obj.userData['noShadowReceive'] !== true;
    }
  });
  return handle;
}

/** Retrieve the precinct handle previously attached to `houseGroup`. */
export function getCastlePrecinct(houseGroup: Group): CastlePrecinctHandle | undefined {
  return PRECINCT_BY_HOUSE.get(houseGroup);
}

/** Animate precinct water, fountains, swaying flora, lanterns, and mist with zero allocations. */
export function animateCastlePrecinct(handle: CastlePrecinctHandle, elapsed: number): void {
  for (let i = 0; i < handle.shimmerRings.length; i++) {
    const item = handle.shimmerRings[i]!;
    const mat = item.mesh.material as MeshBasicMaterial;
    mat.opacity = item.baseOpacity + Math.sin(elapsed * item.speed + item.phase) * 0.16;
    if (item.rotateSpeed !== 0) {
      item.mesh.rotation.z = elapsed * item.rotateSpeed;
    }
  }

  for (let i = 0; i < handle.waveRings.length; i++) {
    const wave = handle.waveRings[i]!;
    const pulse = Math.sin(elapsed * wave.speed + wave.phase);
    const s = wave.baseScale + pulse * 0.025;
    wave.mesh.scale.set(s, s, 1);
    (wave.mesh.material as MeshBasicMaterial).opacity = wave.baseOpacity + pulse * 0.16;
  }

  for (let i = 0; i < handle.fountainJets.length; i++) {
    const jet = handle.fountainJets[i]!;
    const wave = Math.abs(Math.sin(elapsed * jet.speed + jet.phase));
    jet.mesh.position.y = jet.baseY + wave * jet.amplitude;
    jet.mesh.scale.y = 0.85 + wave * 0.35;
  }

  for (let i = 0; i < handle.swayProps.length; i++) {
    const prop = handle.swayProps[i]!;
    const rot = prop.baseRot + Math.sin(elapsed * prop.speed + prop.phase) * prop.amplitude;
    if (prop.axis === 'x') {
      prop.obj.rotation.x = rot;
    } else {
      prop.obj.rotation.z = rot;
    }
  }

  for (let i = 0; i < handle.spinRings.length; i++) {
    const ring = handle.spinRings[i]!;
    if (ring.axis === 'x') ring.mesh.rotation.x = elapsed * ring.speed;
    else if (ring.axis === 'y') ring.mesh.rotation.y = elapsed * ring.speed;
    else ring.mesh.rotation.z = elapsed * ring.speed;
  }

  for (let i = 0; i < handle.glowOrbs.length; i++) {
    const orb = handle.glowOrbs[i]!;
    orb.mat.emissiveIntensity =
      orb.baseIntensity + Math.sin(elapsed * orb.speed + orb.phase) * orb.amplitude;
  }

  for (let i = 0; i < handle.mistRings.length; i++) {
    const mist = handle.mistRings[i]!;
    mist.mesh.rotation.z = elapsed * mist.rotateSpeed;
    mist.mesh.position.y = mist.baseY + Math.sin(elapsed * 1.2 + mist.phase) * 0.06;
    (mist.mesh.material as MeshBasicMaterial).opacity =
      mist.baseOpacity + Math.sin(elapsed * 1.5 + mist.phase) * 0.06;
  }

  for (let i = 0; i < handle.bobItems.length; i++) {
    const item = handle.bobItems[i]!;
    item.mesh.position.y =
      item.baseY + Math.sin(elapsed * item.speed + item.phase) * item.amplitude;
  }

  for (let i = 0; i < handle.sparkleOrbs.length; i++) {
    const orb = handle.sparkleOrbs[i]!;
    const a = orb.phase + elapsed * orb.orbitSpeed;
    orb.mesh.position.set(
      orb.centerX + Math.cos(a) * orb.orbitRadius,
      orb.baseY + Math.sin(elapsed * orb.bobSpeed + orb.phase) * orb.bobAmp,
      orb.centerZ + Math.sin(a) * orb.orbitRadius,
    );
    orb.mesh.rotation.y = elapsed * 1.8 + orb.phase;
    orb.mesh.rotation.x = elapsed * 1.1;
  }
}
