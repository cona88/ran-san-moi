/**
 * "Vương Quốc Huyền Thoại Hoành Tráng" — Colossal Photorealistic 3D Open-World Scenery.
 *
 * Purely deterministic (seeded Mulberry32 PRNG + SimplexNoise),
 * GPU-batched (mergeGeometries + 2-layer solid/foliage botanical InstancedMeshes with
 * GPU vertex wind-sway & real-time shadows + Rayleigh/Mie atmospheric sky & volumetric clouds
 * + animated Schlick-Fresnel reflective water + ridged multifractal alpine mountain ranges),
 * zero per-frame allocations inside `draw()`, and 100% leak-free in `dispose()`.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type Material,
  type Scene,
  type ShaderMaterial,
} from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DEFAULT_LANDMARKS, getRegionAt } from '../core/adventure';
import { DEFAULT_CONFIG } from '../core/config';
import { createOutdoorActivities } from '../core/outdoorActivities';
import { DEFAULT_SHELTERS } from '../core/shelter';
import type {
  AdventureRegionId,
  GameState,
  OutdoorActivitySite,
  ShelterHouse,
  Vec2,
  VisualTheme,
  WorldLandmark,
} from '../core/types';
import {
  buildBiomePropArchetypes,
  disposeBiomePropTextures,
  getBiomePropTextures,
  type BiomePropArchetype,
  type BiomePropKind,
  type FoliageTextureKind,
} from './biomeProps3d';
import { populateFantasyVista } from './fantasyVistas3d';
import { buildKingdomDecorations, getKingdomDecorationSites } from './kingdomDecorations3d';
import { populateNoelVillage } from './noelVillage3d';
import { applyPbrSurface, generateBoxUVs } from './pbrMaterials';
import {
  createRealisticWaterMaterial,
  ensureWaterColorAttribute,
  getAtmosphereHorizonHex,
  getAtmosphereMidHex,
  setRealisticWaterTheme,
  SkyAtmosphere3D,
  updateRealisticWaterTime,
} from './skyAtmosphere3d';
import {
  populateRealWorldWonder,
  type WonderGlideItem,
  type WonderSpotlightItem,
  type WonderSwayItem,
} from './worldWonders3d';

const SKY_CITADEL_COUNT = 8;
const LANDMARK_DETAIL_CULL_DIST_SQ = 185 * 185;
const ROAD_Y = -0.482;
const RIVER_Y = -0.476;
const OCEAN_Y = -1.8;

interface SeededRng {
  next(): number;
  random(): number;
}

/** Deterministic Mulberry32 PRNG — purely seeded and repeatable. */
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

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

interface SkyThemeSpec {
  readonly zenithHex: number;
  readonly midHex: number;
  readonly horizonHex: number;
  readonly sunHex: number;
  readonly twinMoonHex: number;
  readonly twinMoonOpacity: number;
  readonly auroraA: number;
  readonly auroraB: number;
  readonly auroraOpacity: number;
  readonly cloudHex: number;
  readonly oceanHex: number;
  readonly oceanEmissiveHex: number;
  readonly foamHex: number;
  readonly riverHex: number;
  readonly riverEmissiveHex: number;
  readonly mtnAtmosphereHex: number;
  readonly mtnRockHex: number;
  readonly mtnTitanBaseHex: number;
  readonly mtnTitanPeakHex: number;
}

const SKY_THEMES: Readonly<Record<VisualTheme, SkyThemeSpec>> = {
  honeycomb_arena: {
    zenithHex: 0xee9f4a,
    midHex: 0xfad296,
    horizonHex: 0xf7e4c5,
    sunHex: 0xfff5bd,
    twinMoonHex: 0xffd6a5,
    twinMoonOpacity: 0.58,
    auroraA: 0xffd166,
    auroraB: 0xff9770,
    auroraOpacity: 0.22,
    cloudHex: 0xfff9ee,
    oceanHex: 0x2cb7d8,
    oceanEmissiveHex: 0x16789c,
    foamHex: 0xfff8e6,
    riverHex: 0x3ef2ff,
    riverEmissiveHex: 0x14b8d4,
    mtnAtmosphereHex: 0x62739e,
    mtnRockHex: 0x4f5a7a,
    mtnTitanBaseHex: 0x566494,
    mtnTitanPeakHex: 0xfff7e4,
  },
  crystal_garden: {
    zenithHex: 0x0f0526,
    midHex: 0x361569,
    horizonHex: 0x220f47,
    sunHex: 0xffb8f2,
    twinMoonHex: 0x7ef7e4,
    twinMoonOpacity: 0.9,
    auroraA: 0x48f5d2,
    auroraB: 0xff6be6,
    auroraOpacity: 0.48,
    cloudHex: 0xdab6ff,
    oceanHex: 0x182b6e,
    oceanEmissiveHex: 0x285888,
    foamHex: 0x9ef9ef,
    riverHex: 0x52f8ff,
    riverEmissiveHex: 0x20d6e8,
    mtnAtmosphereHex: 0x3b2270,
    mtnRockHex: 0x54328e,
    mtnTitanBaseHex: 0x2e1b63,
    mtnTitanPeakHex: 0xf2d9ff,
  },
  starlight_galaxy: {
    zenithHex: 0x030716,
    midHex: 0x102460,
    horizonHex: 0x0b1538,
    sunHex: 0xc4e8ff,
    twinMoonHex: 0xffe28a,
    twinMoonOpacity: 0.96,
    auroraA: 0x38f6ff,
    auroraB: 0xb388ff,
    auroraOpacity: 0.52,
    cloudHex: 0x9ec5ff,
    oceanHex: 0x0a2254,
    oceanEmissiveHex: 0x1a4b8a,
    foamHex: 0x8be9ff,
    riverHex: 0x4ef6ff,
    riverEmissiveHex: 0x22a8ff,
    mtnAtmosphereHex: 0x1c2b66,
    mtnRockHex: 0x2f4185,
    mtnTitanBaseHex: 0x152052,
    mtnTitanPeakHex: 0xd8f2ff,
  },
  candy_island: {
    zenithHex: 0x774e90,
    midHex: 0xc479a5,
    horizonHex: 0x986882,
    sunHex: 0xfff0b8,
    twinMoonHex: 0xa8ffea,
    twinMoonOpacity: 0.74,
    auroraA: 0xffa6dc,
    auroraB: 0x8ff5dd,
    auroraOpacity: 0.36,
    cloudHex: 0xffeaf6,
    oceanHex: 0x3ecfd6,
    oceanEmissiveHex: 0x249fb0,
    foamHex: 0xfff0fa,
    riverHex: 0x62f8f5,
    riverEmissiveHex: 0x2cd4d8,
    mtnAtmosphereHex: 0x7a558c,
    mtnRockHex: 0x966399,
    mtnTitanBaseHex: 0x6e4a85,
    mtnTitanPeakHex: 0xfff0fa,
  },
};

const M4_SCRATCH = new Matrix4();
const POS_SCRATCH = new Vector3();
const SCALE_SCRATCH = new Vector3();
const EULER_SCRATCH = new Euler();
const QUAT_SCRATCH = new Quaternion();
const COL_BOTTOM = new Color();
const COL_MID = new Color();
const COL_TOP = new Color();
const COL_TMP = new Color();
const COL_SLOPE = new Color();
const COL_ROCK = new Color();
const COL_PEAK = new Color();
const COL_ATMO = new Color();
const COL_ATMO_MID = new Color();
const COL_ALPENGLOW = new Color();
const COL_FOOTHILL = new Color();

/**
 * Convert any primitive BufferGeometry into a non-indexed geometry with `{ position, normal, color }`
 * attributes and optional two-tone vertical color gradient, disposing `rawGeo` immediately.
 */
function bakePart(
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

  COL_BOTTOM.setHex(bottomHex);
  COL_TOP.setHex(topHex);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / spanY;
    COL_TMP.copy(COL_BOTTOM).lerp(COL_TOP, t);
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

/**
 * Bake a UV-preserving non-indexed soft painterly cloud/mist card with uniform vertex tint,
 * suitable for merging into textured alpha-blended cloud wisps & waterfall mist plumes.
 */
function bakeCloudCard(
  w: number,
  h: number,
  hex: number,
  tx = 0,
  ty = 0,
  tz = 0,
  rx = 0,
  ry = 0,
  rz = 0,
): BufferGeometry {
  const raw = new PlaneGeometry(w, h, 1, 1);
  const geo = raw.index ? raw.toNonIndexed() : raw.clone();
  raw.dispose();

  const pos = geo.attributes['position']!;
  COL_TMP.setHex(hex);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    colors[i * 3] = COL_TMP.r;
    colors[i * 3 + 1] = COL_TMP.g;
    colors[i * 3 + 2] = COL_TMP.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));

  EULER_SCRATCH.set(rx, ry, rz, 'YXZ');
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(tx, ty, tz);
  SCALE_SCRATCH.set(1, 1, 1);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
  geo.applyMatrix4(M4_SCRATCH);
  return geo;
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? new BoxGeometry(0.1, 0.1, 0.1);
}

interface MountainColorMeta {
  readonly geo: BufferGeometry;
  readonly heights: Float32Array;
  readonly radialFrac: Float32Array;
  readonly normalX: Float32Array;
  readonly normalY: Float32Array;
  readonly normalZ: Float32Array;
  readonly dirX: Float32Array;
  readonly dirZ: Float32Array;
  readonly angularSegs: number;
  readonly radialRings: number;
  readonly isOuter: boolean;
}

interface SkyCitadelAnim {
  readonly group: Group;
  readonly coreCrystal: Mesh;
  readonly runeRingA: Mesh;
  readonly runeRingB: Mesh;
  readonly cloudWispRing: Group;
  readonly waterfall: Mesh;
  readonly waterfallMat: MeshBasicMaterial;
  readonly mistRingOuter: Mesh;
  readonly mistRingInner: Mesh;
  readonly baseY: number;
  readonly bobSpeed: number;
  readonly phase: number;
}

interface BannerAnim {
  readonly mesh: Mesh;
  readonly baseRotY: number;
  readonly phase: number;
}

interface LeafSwirlItem {
  readonly mesh: Mesh;
  readonly radius: number;
  readonly baseAngle: number;
  readonly minY: number;
  readonly spanY: number;
  readonly speed: number;
  readonly phase: number;
}

interface OrbitPlanetItem {
  readonly mesh: Mesh;
  readonly radius: number;
  readonly centerY: number;
  readonly tilt: number;
  readonly speed: number;
  readonly phase: number;
}

interface LandmarkVisual {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  readonly colorHex: number;
  readonly root: Group;
  readonly detailGroup: Group;
  readonly spinItems: readonly Mesh[];
  readonly bobItems: readonly {
    readonly mesh: Mesh;
    readonly baseY: number;
    readonly phase: number;
  }[];
  readonly pulseRings: readonly Mesh[];
  readonly leafItems: readonly LeafSwirlItem[];
  readonly orbitPlanets: readonly OrbitPlanetItem[];
  readonly spotlightItems: readonly WonderSpotlightItem[];
  readonly swayItems: readonly WonderSwayItem[];
  readonly glideItems: readonly WonderGlideItem[];
  readonly animateVista: readonly ((elapsed: number) => void)[];
  readonly beaconBeam: Mesh;
  readonly beaconMat: MeshBasicMaterial;
  readonly groundRing: Mesh;
  readonly groundRingMat: MeshBasicMaterial;
  discovered: boolean;
}

interface Segment2D {
  readonly ax: number;
  readonly az: number;
  readonly bx: number;
  readonly bz: number;
}

interface LakeCircle2D {
  readonly x: number;
  readonly z: number;
  readonly r: number;
}

function distSqPointToSeg2D(px: number, pz: number, s: Segment2D): number {
  const vx = s.bx - s.ax;
  const vz = s.bz - s.az;
  const wx = px - s.ax;
  const wz = pz - s.az;
  const lenSq = vx * vx + vz * vz;
  if (lenSq < 1e-6) return wx * wx + wz * wz;
  const t = Math.max(0, Math.min(1, (wx * vx + wz * vz) / lenSq));
  const dx = px - (s.ax + vx * t);
  const dz = pz - (s.az + vz * t);
  return dx * dx + dz * dz;
}

/**
 * Renders the colossal AAA fantasy kingdom surrounding and enriching the 560×560 world:
 * - Panoramic Sky Dome (r = 1080), twin moons, Aurora Borealis ribbons & 24 instanced clouds
 * - Shimmering Outer Ocean + Double-Layered Fog-Free Mega-Mountain Ranges (Inner 65–125u + Outer Titans 160–260u!)
 * - 4 Luminous Starlight Rivers, Crystal Lakes, 6 Grand Arched Marble Bridges & 5.2u Royal Avenues with Triumphal Archways
 * - 10 Colossal Floating Sky Citadels (1.8× Laputa scale) with multi-stream waterfalls, rune rings & orbiting boulders
 * - 6 Legendary Colossal Wonders (45–58u tall) with sky beacons & distance-culled sub-details
 * - ~760 Clustered Multi-Scale Biome Grove Props across 8 InstancedMesh batches (8 draw calls total!)
 */
export class WorldScenery3DView {
  private readonly root = new Group();

  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];

  // Sky & atmosphere (Rayleigh+Mie dome & soft volumetric cumulus/cirrus clouds)
  private skyAtmosphere!: SkyAtmosphere3D;

  // Ocean, rivers, roads & mountains
  private oceanMat?: ShaderMaterial;
  private riverMat?: ShaderMaterial;
  private roadMat?: MeshStandardMaterial;
  private mtnSeamMat?: MeshBasicMaterial;
  private mtnMistMat?: MeshBasicMaterial;
  private skyIslandCloudMat?: MeshBasicMaterial;
  private readonly windUniform = { value: 0 };
  private readonly mountainMetas: MountainColorMeta[] = [];
  private readonly skyCitadels: SkyCitadelAnim[] = [];
  private readonly banners: BannerAnim[] = [];

  // Dynamic world layout (rebuilt only if worldRadius / shelter / landmark layout changes)
  private readonly worldGroup = new Group();
  private readonly worldGeos: BufferGeometry[] = [];
  private readonly worldMats: Material[] = [];
  private readonly worldInstancedMeshes: InstancedMesh[] = [];
  private readonly landmarks: LandmarkVisual[] = [];
  private crystalPropMat?: MeshStandardMaterial;
  private builtSignature = '';
  private lastDiscoveredRef: readonly string[] | null = null;
  private currentTheme: VisualTheme = 'honeycomb_arena';

  constructor(
    private readonly scene: Scene,
    initialWorldRadius = 280,
  ) {
    this.root.name = 'worldScenery3D';
    this.buildSkyAndClouds();
    this.root.add(this.worldGroup);
    this.rebuildWorldLayout(initialWorldRadius, DEFAULT_SHELTERS, DEFAULT_LANDMARKS);
    this.setTheme(this.currentTheme);
    this.scene.add(this.root);
  }

  /** Sync world landmarks, shelters & discovery beacon states on game ticks. */
  sync(state: GameState): void {
    const worldRadius = state.config.worldRadius;
    const shelters = state.shelters ?? DEFAULT_SHELTERS;
    const landmarks = state.landmarks ?? DEFAULT_LANDMARKS;
    const firstLm = landmarks[0];
    const sig = `${worldRadius}|${shelters.length}|${landmarks.length}|${firstLm ? firstLm.x : 0}`;
    if (sig !== this.builtSignature) {
      this.rebuildWorldLayout(worldRadius, shelters, landmarks);
      this.lastDiscoveredRef = null;
    }

    const discovered = state.discoveredLandmarkIds ?? [];
    if (discovered !== this.lastDiscoveredRef) {
      this.lastDiscoveredRef = discovered;
      for (let i = 0; i < this.landmarks.length; i++) {
        const lm = this.landmarks[i]!;
        lm.discovered = discovered.includes(lm.id);
      }
    }
  }

  /** Adapt sky dome, volumetric clouds, Fresnel water, roads & aerial-perspective mountains to the theme. */
  setTheme(theme: VisualTheme): void {
    this.currentTheme = theme;
    const spec = SKY_THEMES[theme];
    this.skyAtmosphere.setTheme(theme);

    if (this.oceanMat) {
      setRealisticWaterTheme(this.oceanMat, theme);
    }
    if (this.riverMat) {
      setRealisticWaterTheme(this.riverMat, theme);
    }
    if (this.roadMat) {
      this.roadMat.emissiveIntensity =
        theme === 'honeycomb_arena' ? 0.04 : theme === 'candy_island' ? 0.1 : 0.22;
    }
    if (this.mtnSeamMat) {
      this.mtnSeamMat.color.setHex(
        theme === 'honeycomb_arena' ? 0xdaf8ff : theme === 'candy_island' ? 0xffe6f4 : spec.auroraA,
      );
      this.mtnSeamMat.opacity =
        theme === 'honeycomb_arena' ? 0.42 : theme === 'candy_island' ? 0.46 : 0.52;
    }
    if (this.mtnMistMat) {
      this.mtnMistMat.color.setHex(
        theme === 'honeycomb_arena' ? 0xd2f8ff : theme === 'candy_island' ? 0xffe0f2 : spec.auroraA,
      );
      this.mtnMistMat.opacity =
        theme === 'honeycomb_arena' ? 0.32 : theme === 'candy_island' ? 0.34 : 0.4;
    }
    if (this.skyIslandCloudMat) {
      this.skyIslandCloudMat.color.setHex(spec.cloudHex);
      this.skyIslandCloudMat.opacity =
        theme === 'honeycomb_arena' ? 0.88 : theme === 'candy_island' ? 0.84 : 0.56;
    }
    if (this.crystalPropMat) {
      this.crystalPropMat.emissive.setHex(spec.horizonHex);
      this.crystalPropMat.emissiveIntensity =
        theme === 'honeycomb_arena' ? 0.08 : theme === 'candy_island' ? 0.14 : 0.28;
    }

    const atmoHorizonHex = getAtmosphereHorizonHex(theme);
    const atmoMidHex = getAtmosphereMidHex(theme);
    for (let i = 0; i < this.mountainMetas.length; i++) {
      this.applyMountainThemeColors(
        this.mountainMetas[i]!,
        spec,
        atmoHorizonHex,
        atmoMidHex,
        theme,
      );
    }

    // Graceful sunlit Miyazaki / Disney floating sky islands are visible & luminous in ALL 4 themes!
    for (let i = 0; i < this.skyCitadels.length; i++) {
      this.skyCitadels[i]!.group.visible = true;
    }
  }

  /**
   * Animate sky dome, volumetric clouds, Fresnel water, GPU wind-swaying foliage, banners,
   * 8 floating fairytale sky islands, and nearby landmark sub-details at 60fps with ZERO heap allocations.
   */
  draw(elapsed: number, _delta: number, _state: GameState, focusPos: Vector3): void {
    // 1. Physically-based sky dome (stars/aurora, double rainbow) & drifting soft volumetric clouds
    this.skyAtmosphere.update(elapsed);

    // 2. Animated Fresnel reflective water (Outer Ocean, 4 Rivers, Moat, Crystal Lakes) & GPU wind-sway
    this.windUniform.value = elapsed;
    if (this.oceanMat) {
      updateRealisticWaterTime(this.oceanMat, elapsed);
    }
    if (this.riverMat) {
      updateRealisticWaterTime(this.riverMat, elapsed);
    }
    if (this.mtnSeamMat) {
      const baseSeamOp =
        this.currentTheme === 'honeycomb_arena'
          ? 0.42
          : this.currentTheme === 'candy_island'
            ? 0.46
            : 0.52;
      this.mtnSeamMat.opacity = baseSeamOp * (0.86 + 0.14 * Math.sin(elapsed * 3.1));
    }
    if (this.mtnMistMat) {
      const baseMistOp =
        this.currentTheme === 'honeycomb_arena'
          ? 0.32
          : this.currentTheme === 'candy_island'
            ? 0.34
            : 0.4;
      this.mtnMistMat.opacity = baseMistOp * (0.82 + 0.18 * Math.sin(elapsed * 2.2 + 0.8));
    }

    // 3. Fluttering Triumphal Avenue Banners
    for (let i = 0; i < this.banners.length; i++) {
      const b = this.banners[i]!;
      b.mesh.rotation.y = b.baseRotY + Math.sin(elapsed * 4.4 + b.phase) * 0.22;
      b.mesh.rotation.z = Math.sin(elapsed * 3.6 + b.phase * 1.3) * 0.09;
    }

    // 4. Graceful Floating Fairytale Sky Islands (visible & shimmering in ALL 4 themes!)
    for (let i = 0; i < this.skyCitadels.length; i++) {
      const cit = this.skyCitadels[i]!;
      cit.group.position.y = cit.baseY + Math.sin(elapsed * cit.bobSpeed + cit.phase) * 1.75;
      cit.coreCrystal.rotation.y = elapsed * 1.15 + cit.phase;
      cit.runeRingA.rotation.z = elapsed * 0.62 + cit.phase;
      cit.runeRingB.rotation.z = -elapsed * 0.88 - cit.phase;
      cit.cloudWispRing.rotation.y = elapsed * 0.09 + cit.phase;

      cit.waterfallMat.opacity = 0.72 + 0.2 * Math.sin(elapsed * 4.8 + cit.phase);
      cit.waterfall.scale.x = 0.94 + 0.09 * Math.sin(elapsed * 5.8 + cit.phase);
      const mistWave = (elapsed * 0.52 + cit.phase * 0.3) % 1;
      cit.mistRingOuter.scale.setScalar(0.82 + mistWave * 0.98);
      cit.mistRingInner.scale.setScalar(0.62 + ((mistWave + 0.5) % 1) * 0.85);
    }

    // Discovery beacons and distance-culled landmark animations.
    const fx = focusPos.x;
    const fz = focusPos.z;
    for (let i = 0; i < this.landmarks.length; i++) {
      const lm = this.landmarks[i]!;
      const dx = lm.x - fx;
      const dz = lm.z - fz;
      const distSq = dx * dx + dz * dz;
      const dist = Math.sqrt(distSq);

      // Smoothly fade the sky beacon beam away when up close so it never bisects the monument silhouette
      const closeFade = smoothstep(lm.radius + 8, lm.radius + 48, dist);
      const pulseFreq = lm.discovered ? 3.4 : 1.9;
      const baseBeam = lm.discovered ? 0.14 : 0.11;
      const ampBeam = lm.discovered ? 0.05 : 0.04;
      const beamOpacity = (baseBeam + ampBeam * Math.sin(elapsed * pulseFreq + i)) * closeFade;
      lm.beaconMat.opacity = beamOpacity;
      lm.beaconBeam.visible = beamOpacity > 0.008;
      lm.beaconBeam.rotation.y = elapsed * (lm.discovered ? 0.65 : 0.25);
      lm.groundRingMat.opacity =
        (lm.discovered ? 0.68 : 0.4) + 0.16 * Math.sin(elapsed * (lm.discovered ? 3.8 : 2.0) + i);
      lm.groundRing.rotation.z = elapsed * 0.22;

      const near = distSq <= LANDMARK_DETAIL_CULL_DIST_SQ;
      if (near) {
        if (!lm.detailGroup.parent) lm.root.add(lm.detailGroup);
        for (const animate of lm.animateVista) animate(elapsed);
        for (let s = 0; s < lm.spinItems.length; s++) {
          const item = lm.spinItems[s]!;
          const dir = s % 2 === 0 ? 1 : -1;
          item.rotation.y = elapsed * dir * (0.7 + s * 0.24);
          if (s % 2 === 1) {
            item.rotation.x = Math.sin(elapsed * 0.65 + s) * 0.55;
          } else if (s >= 2) {
            item.rotation.z = elapsed * 0.48;
          }
        }
        for (let b = 0; b < lm.bobItems.length; b++) {
          const bi = lm.bobItems[b]!;
          bi.mesh.position.y = bi.baseY + Math.sin(elapsed * 2.4 + bi.phase) * 0.55;
          bi.mesh.rotation.y = elapsed * 0.9 + bi.phase;
        }
        for (let p = 0; p < lm.pulseRings.length; p++) {
          const pr = lm.pulseRings[p]!;
          pr.scale.setScalar(0.88 + 0.24 * Math.sin(elapsed * 4.4 + p * 1.2));
        }
        for (let l = 0; l < lm.leafItems.length; l++) {
          const lf = lm.leafItems[l]!;
          const fallT = (elapsed * lf.speed + lf.phase) % 1;
          const a = lf.baseAngle + elapsed * 0.65 + fallT * 4.5;
          const r = lf.radius * (0.75 + 0.35 * Math.sin(fallT * Math.PI));
          lf.mesh.position.set(Math.cos(a) * r, lf.minY + (1 - fallT) * lf.spanY, Math.sin(a) * r);
          lf.mesh.rotation.y = a * 2;
          lf.mesh.rotation.x = elapsed * 2.5 + lf.phase;
        }
        for (let o = 0; o < lm.orbitPlanets.length; o++) {
          const pl = lm.orbitPlanets[o]!;
          const a = elapsed * pl.speed + pl.phase;
          const cx = Math.cos(a) * pl.radius;
          const cz = Math.sin(a) * pl.radius;
          pl.mesh.position.set(cx, pl.centerY + Math.sin(a) * pl.radius * pl.tilt, cz);
          pl.mesh.rotation.y = elapsed * 1.6 + pl.phase;
        }
        for (let sp = 0; sp < lm.spotlightItems.length; sp++) {
          const sl = lm.spotlightItems[sp]!;
          sl.mesh.rotation.y = elapsed * sl.speed + sl.phase;
        }
        for (let sw = 0; sw < lm.swayItems.length; sw++) {
          const fl = lm.swayItems[sw]!;
          fl.mesh.rotation.y = fl.baseRotY + Math.sin(elapsed * fl.speed + fl.phase) * fl.swayAmp;
          fl.mesh.rotation.z = Math.sin(elapsed * fl.speed * 0.8 + fl.phase * 1.3) * 0.08;
        }
        for (let g = 0; g < lm.glideItems.length; g++) {
          const gl = lm.glideItems[g]!;
          const t = elapsed * gl.speed + gl.phase;
          const vx = Math.cos(t) * gl.ampX;
          const vz = -Math.sin(t) * gl.ampZ;
          gl.mesh.position.set(
            gl.baseX + Math.sin(t) * gl.ampX,
            gl.baseY + Math.sin(t * 2.2) * 0.12,
            gl.baseZ + Math.cos(t) * gl.ampZ,
          );
          gl.mesh.rotation.y = Math.hypot(vx, vz) > 1e-4 ? Math.atan2(vx, vz) : gl.baseRotY;
          gl.mesh.rotation.z = Math.sin(t * 2.5) * gl.rockAmp;
        }
      } else if (lm.detailGroup.parent) {
        lm.root.remove(lm.detailGroup);
      }
    }
  }

  dispose(): void {
    this.disposeWorldLayout();
    this.scene.remove(this.root);
    this.skyAtmosphere.dispose();
    disposeBiomePropTextures();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }

  // ---------------------------------------------------------------------------
  // Physically-Based Atmospheric Sky Dome & Soft Volumetric Cumulus/Cirrus Clouds
  // ---------------------------------------------------------------------------

  private buildSkyAndClouds(): void {
    this.skyAtmosphere = new SkyAtmosphere3D(this.currentTheme);
    this.root.add(this.skyAtmosphere.group);
  }

  // ---------------------------------------------------------------------------
  // Dynamic World Layout
  // ---------------------------------------------------------------------------

  private disposeWorldLayout(): void {
    for (const lm of this.landmarks) {
      if (!lm.detailGroup.parent) lm.root.add(lm.detailGroup);
    }
    this.worldGroup.clear();
    for (const inst of this.worldInstancedMeshes) inst.dispose();
    for (const g of this.worldGeos) g.dispose();
    for (const m of this.worldMats) m.dispose();
    this.worldInstancedMeshes.length = 0;
    this.worldGeos.length = 0;
    this.worldMats.length = 0;
    this.oceanMat = undefined;
    this.riverMat = undefined;
    this.roadMat = undefined;
    this.mtnSeamMat = undefined;
    this.mtnMistMat = undefined;
    this.skyIslandCloudMat = undefined;
    this.crystalPropMat = undefined;
    this.mountainMetas.length = 0;
    this.landmarks.length = 0;
    this.skyCitadels.length = 0;
    this.banners.length = 0;
  }

  private rebuildWorldLayout(
    worldRadius: number,
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
  ): void {
    this.disposeWorldLayout();
    this.builtSignature = `${worldRadius}|${shelters.length}|${landmarks.length}|${landmarks[0]?.x ?? 0}`;

    this.buildOceanAndMegaMountains(worldRadius);
    this.buildFloatingSkyCitadels(worldRadius);
    const { riverSegments, lakes } = this.buildStarlightRiversAndLakes(worldRadius);
    const roadSegments = this.buildRoyalAvenuesAndBridges(worldRadius, shelters, landmarks);
    this.buildColossalLandmarks(landmarks, worldRadius);
    const outdoorSites = createOutdoorActivities({ ...DEFAULT_CONFIG, worldRadius }).sites;
    const decorationSites = getKingdomDecorationSites(
      worldRadius,
      shelters,
      landmarks,
      roadSegments.map(({ ax, az, bx, bz }) => [
        { x: ax, z: az },
        { x: bx, z: bz },
      ]),
      outdoorSites,
    );
    this.buildBiomeEcosystem(
      worldRadius,
      shelters,
      landmarks,
      roadSegments,
      riverSegments,
      lakes,
      decorationSites,
      outdoorSites,
    );
    buildKingdomDecorations(
      this.worldGroup,
      decorationSites,
      this.worldGeos,
      this.worldMats,
      this.worldInstancedMeshes,
    );
    this.setTheme(this.currentTheme);
  }

  // ---------------------------------------------------------------------------
  // 1. Fresnel Reflective Outer Ocean + Ridged Multifractal Alpine Mega-Mountains
  // ---------------------------------------------------------------------------

  private buildOceanAndMegaMountains(worldRadius: number): void {
    const scale = worldRadius / 280;
    const outerLimit = Math.max(780 * scale, worldRadius + 500);
    const propTex = getBiomePropTextures();

    // Photorealistic Animated Fresnel Reflective Outer Ocean (y = -1.8)
    const oceanGeo = new RingGeometry(worldRadius * 0.96, outerLimit * 1.18, 96, 10);
    oceanGeo.rotateX(-Math.PI / 2);
    ensureWaterColorAttribute(oceanGeo, 1.0);
    this.worldGeos.push(oceanGeo);

    this.oceanMat = createRealisticWaterMaterial({
      isOcean: true,
      worldRadius,
      theme: this.currentTheme,
      waveScale: 0.068,
      flowSpeed: 0.82,
      normalStrength: 1.75,
    });
    this.worldMats.push(this.oceanMat);
    const oceanMesh = new Mesh(oceanGeo, this.oceanMat);
    oceanMesh.position.y = OCEAN_Y;
    this.worldGroup.add(oceanMesh);

    // Shoreline weathered coastal granite cliff wall
    const span = worldRadius * 2 + 2.4;
    const cliffParts: BufferGeometry[] = [
      bakePart(
        new BoxGeometry(span + 2.4, 1.35, 2.2),
        0x5a646e,
        0xc4b49a,
        0,
        -1.15,
        -worldRadius - 1.1,
      ),
      bakePart(
        new BoxGeometry(span + 2.4, 1.35, 2.2),
        0x5a646e,
        0xc4b49a,
        0,
        -1.15,
        worldRadius + 1.1,
      ),
      bakePart(
        new BoxGeometry(2.2, 1.35, span + 2.4),
        0x5a646e,
        0xc4b49a,
        -worldRadius - 1.1,
        -1.15,
        0,
      ),
      bakePart(
        new BoxGeometry(2.2, 1.35, span + 2.4),
        0x5a646e,
        0xc4b49a,
        worldRadius + 1.1,
        -1.15,
        0,
      ),
    ];
    const cliffGeo = mergeParts(cliffParts);
    this.worldGeos.push(cliffGeo);
    const cliffMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.88,
      metalness: 0.04,
    });
    this.worldMats.push(cliffMat);
    const cliffMesh = new Mesh(cliffGeo, cliffMat);
    cliffMesh.receiveShadow = true;
    this.worldGroup.add(cliffMesh);

    // Textured Ridged Multifractal Jewel-Toned Fairytale Alpine Mountain Material
    // Low envMapIntensity preserves crisp jewel-toned cliffs in daylight and deep dark silhouettes at night!
    const mtnMat = new MeshStandardMaterial({
      vertexColors: true,
      map: propTex.rockMap,
      bumpMap: propTex.rockBumpMap,
      bumpScale: 0.09,
      roughness: 0.88,
      metalness: 0.02,
      envMapIntensity: 0.28,
      fog: false,
    });
    this.worldMats.push(mtnMat);

    // Layer 1: Scenic Inner Foothill Range (r = 286..430, height ~24..54u with valley passes so 45-55% sky shines!)
    const innerSimplex = new SimplexNoise(createSeededRng(0x51a7e3d));
    const innerMeta = this.buildMountainRingGeometry(
      innerSimplex,
      worldRadius + 6,
      144 * scale,
      192,
      20,
      20,
      34,
      false,
    );
    this.mountainMetas.push(innerMeta);
    this.worldGeos.push(innerMeta.geo);
    this.worldGroup.add(new Mesh(innerMeta.geo, mtnMat));

    // Layer 2: Scenic Outer Alpine Peak Ring (r = 420..760, ~56..114u flanking peaks with deep N/NW/NE sky passes!)
    const outerSimplex = new SimplexNoise(createSeededRng(0x717a49b));
    const outerMeta = this.buildMountainRingGeometry(
      outerSimplex,
      worldRadius + 138 * scale,
      340 * scale,
      208,
      20,
      46,
      66,
      true,
    );
    this.mountainMetas.push(outerMeta);
    this.worldGeos.push(outerMeta.geo);
    this.worldGroup.add(new Mesh(outerMeta.geo, mtnMat));

    // 12 Silky Tapered Silver-Aqua Mountain Waterfall Ribbons cascading down scenic cliffs into soft mist plumes
    const waterfallParts: BufferGeometry[] = [];
    const mistPlumeParts: BufferGeometry[] = [];
    const waterfallCount = 12;
    const innerPos = innerMeta.geo.attributes['position']!;
    const stride = innerMeta.angularSegs + 1;

    for (let i = 0; i < waterfallCount; i++) {
      // Pick the highest scenic ridge crest in each of the 12 sectors around the kingdom
      const sectorCenter = Math.round(((i + 0.35) / waterfallCount) * innerMeta.angularSegs);
      let bestIa = sectorCenter % innerMeta.angularSegs;
      let bestH = -Infinity;
      const irCrest = 7;
      for (let off = -5; off <= 5; off++) {
        const candIa = (sectorCenter + off + innerMeta.angularSegs) % innerMeta.angularSegs;
        const h = innerMeta.heights[irCrest * stride + candIa]!;
        if (h > bestH) {
          bestH = h;
          bestIa = candIa;
        }
      }

      const topIdx = irCrest * stride + bestIa;
      const midIdx = 4 * stride + bestIa;
      const botIdx = 1 * stride + bestIa;

      const dx = innerMeta.dirX[topIdx]!;
      const dz = innerMeta.dirZ[topIdx]!;
      // Tangent vector perpendicular to radial cliff face for slender silky ribbons
      const tx = -dz;
      const tz = dx;

      const topX = innerPos.getX(topIdx) - dx * 2.8;
      const topY = Math.max(18, innerPos.getY(topIdx) - 1.2);
      const topZ = innerPos.getZ(topIdx) - dz * 2.8;

      const midX = innerPos.getX(midIdx) - dx * 3.4;
      const midY = Math.max(8, Math.min(topY * 0.56, innerPos.getY(midIdx) + 1.8));
      const midZ = innerPos.getZ(midIdx) - dz * 3.4;

      const botX = innerPos.getX(botIdx) - dx * 2.4;
      const botY = OCEAN_Y + 0.5;
      const botZ = innerPos.getZ(botIdx) - dz * 2.4;

      // Delicate tapered silky mist-water ribbons (graceful central veil + slender side gossamer)
      const ribbonSpecs: readonly {
        latOff: number;
        wTop: number;
        wBot: number;
        topDrop: number;
      }[] = [
        { latOff: 0, wTop: 0.9, wBot: 2.35, topDrop: 0 },
        { latOff: -1.7, wTop: 0.42, wBot: 1.05, topDrop: 2.2 },
        { latOff: 1.7, wTop: 0.42, wBot: 1.05, topDrop: 2.6 },
      ];

      for (let r = 0; r < ribbonSpecs.length; r++) {
        const rs = ribbonSpecs[r]!;
        const wVerts: number[] = [];
        const wCols: number[] = [];
        const steps = 6;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const omt = 1 - t;
          const cx = omt * omt * topX + 2 * omt * t * midX + t * t * botX + tx * rs.latOff;
          const cy = omt * omt * (topY - rs.topDrop) + 2 * omt * t * midY + t * t * botY;
          const cz = omt * omt * topZ + 2 * omt * t * midZ + t * t * botZ + tz * rs.latOff;
          const halfW = rs.wTop + (rs.wBot - rs.wTop) * t;
          // Soft silky mist-water gradient: gentle top feather -> luminous silver-aqua mid -> misty dissolve at base
          const hex =
            s === 0 ? 0x98d8ec : s === steps ? 0x76b8d2 : s === 2 || s === 3 ? 0xe0fbff : 0xb4eeff;
          COL_TMP.setHex(hex);
          wVerts.push(cx - tx * halfW, cy, cz - tz * halfW);
          wCols.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
          wVerts.push(cx + tx * halfW, cy, cz + tz * halfW);
          wCols.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
        }
        waterfallParts.push(this.buildStripGeometry(wVerts, wCols, steps + 1, 2));
      }

      // Soft airy mist plumes blossoming at the splash base of each mountain waterfall
      const faceYaw = Math.atan2(-dx, -dz);
      mistPlumeParts.push(
        bakeCloudCard(
          18 + (i % 3) * 3,
          14 + (i % 2) * 3,
          0xb4f2ff,
          botX - dx * 1.6,
          OCEAN_Y + 1.1,
          botZ - dz * 1.6,
          -Math.PI * 0.5,
          faceYaw,
          0,
        ),
        bakeCloudCard(
          16 + (i % 3) * 3,
          10 + (i % 2) * 2,
          0xd8faff,
          botX - dx * 2.4,
          OCEAN_Y + 4.4,
          botZ - dz * 2.4,
          -0.08,
          faceYaw,
          0,
        ),
      );
    }

    const seamGeo = mergeParts(waterfallParts);
    this.worldGeos.push(seamGeo);
    this.mtnSeamMat = new MeshBasicMaterial({
      color: 0xdaf8ff,
      vertexColors: true,
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
      fog: false,
    });
    this.worldMats.push(this.mtnSeamMat);
    const waterfallMesh = new Mesh(seamGeo, this.mtnSeamMat);
    waterfallMesh.renderOrder = 3;
    this.worldGroup.add(waterfallMesh);

    const mistGeo = mergeParts(mistPlumeParts);
    this.worldGeos.push(mistGeo);
    const cloudMistTex = this.skyAtmosphere.getCumulusTexture();
    this.mtnMistMat = new MeshBasicMaterial({
      color: 0xd2f8ff,
      map: cloudMistTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.32,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
      fog: false,
    });
    this.worldMats.push(this.mtnMistMat);
    const mistMesh = new Mesh(mistGeo, this.mtnMistMat);
    mistMesh.renderOrder = 4;
    this.worldGroup.add(mistMesh);
  }

  private buildMountainRingGeometry(
    simplex: SimplexNoise,
    innerPad: number,
    radialSpan: number,
    angularSegs: number,
    radialRings: number,
    basePeakHeight: number,
    ridgeAmp: number,
    isOuter: boolean,
  ): MountainColorMeta {
    const vertCount = (angularSegs + 1) * (radialRings + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const colors = new Float32Array(vertCount * 3);
    const heights = new Float32Array(vertCount);
    const radialFrac = new Float32Array(vertCount);
    const dirXs = new Float32Array(vertCount);
    const dirZs = new Float32Array(vertCount);
    const indices: number[] = [];

    const baseFreq = isOuter ? 0.0038 : 0.0058;

    for (let ir = 0; ir <= radialRings; ir++) {
      const v = ir / radialRings;
      const outDist = v * radialSpan;

      const riseMask = smoothstep(0.02, 0.34, v);
      const outerFade = 1 - 0.64 * smoothstep(0.74, 1.0, v);
      const envelope = riseMask * outerFade;

      for (let ia = 0; ia <= angularSegs; ia++) {
        const theta = (ia / angularSegs) * Math.PI * 2;
        const dirX = Math.cos(theta);
        const dirZ = Math.sin(theta);

        const maxAxis = Math.max(Math.abs(dirX), Math.abs(dirZ), 1e-4);
        const rimX = (dirX / maxAxis) * innerPad;
        const rimZ = (dirZ / maxAxis) * innerPad;
        const wx = rimX + dirX * outDist;
        const wz = rimZ + dirZ * outDist;

        // 5-octave Musgrave ridged multifractal alpine FBM (sharp arêtes, glacial cirques & peaks!)
        let freq = baseFreq;
        let amp = 0.56;
        let weight = 1.0;
        let sum = 0.0;
        let norm = 0.0;
        for (let oct = 0; oct < 5; oct++) {
          const rawN = simplex.noise(wx * freq + oct * 13.7, wz * freq - oct * 9.3);
          let signal = 1.0 - Math.abs(rawN);
          signal *= signal * weight;
          weight = Math.max(0.22, Math.min(1.0, signal * 1.85));
          sum += signal * amp;
          norm += amp;
          freq *= 2.12;
          amp *= 0.48;
        }
        const ridged = norm > 0 ? sum / norm : 0.5;

        // Scenic alpine valley passes along N (-Z), NW, and NE vistas so 45-55% of the upper frame showcases sky, clouds, double rainbow & aurora!
        const northPass = Math.pow(Math.max(0, -dirZ), 4.0) * smoothstep(0.55, 0.0, Math.abs(dirX));
        const nwPass = Math.pow(Math.max(0, (-dirX - dirZ) * Math.SQRT1_2), 6.0);
        const nePass = Math.pow(Math.max(0, (dirX - dirZ) * Math.SQRT1_2), 6.0);
        const valleyDip = 1.0 - Math.min(0.62, northPass * 0.58 + nwPass * 0.42 + nePass * 0.42);

        // Cathedral spire modulation on flanking outer alpine summits
        const spireBoost = isOuter ? Math.pow(Math.max(0, Math.sin(theta * 9 + 0.7)), 4) * 0.34 : 0;
        const height =
          ir === 0 || ir === radialRings
            ? OCEAN_Y - 0.8
            : OCEAN_Y +
              envelope *
                valleyDip *
                (basePeakHeight * 0.7 + (ridged * 1.18 + spireBoost) * ridgeAmp);

        const idx = ir * (angularSegs + 1) + ia;
        positions[idx * 3] = wx;
        positions[idx * 3 + 1] = height;
        positions[idx * 3 + 2] = wz;
        uvs[idx * 2] = (ia / angularSegs) * (isOuter ? 54 : 38);
        uvs[idx * 2 + 1] = v * (isOuter ? 18 : 12);
        heights[idx] = height;
        radialFrac[idx] = v;
        dirXs[idx] = dirX;
        dirZs[idx] = dirZ;
      }
    }

    for (let ir = 0; ir < radialRings; ir++) {
      for (let ia = 0; ia < angularSegs; ia++) {
        const a = ir * (angularSegs + 1) + ia;
        const b = a + 1;
        const c = a + (angularSegs + 1);
        const d = c + 1;
        // Outward-skyward CCW winding so inner sunlit slopes face the kingdom with +Y upward normals!
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const normAttr = geo.attributes['normal']!;
    const normalX = new Float32Array(vertCount);
    const normalY = new Float32Array(vertCount);
    const normalZ = new Float32Array(vertCount);
    for (let i = 0; i < vertCount; i++) {
      normalX[i] = normAttr.getX(i);
      normalY[i] = Math.max(0, Math.min(1, normAttr.getY(i)));
      normalZ[i] = normAttr.getZ(i);
    }
    return {
      geo,
      heights,
      radialFrac,
      normalX,
      normalY,
      normalZ,
      dirX: dirXs,
      dirZ: dirZs,
      angularSegs,
      radialRings,
      isOuter,
    };
  }

  private applyMountainThemeColors(
    meta: MountainColorMeta,
    _spec: SkyThemeSpec,
    atmoHorizonHex: number,
    atmoMidHex: number,
    theme: VisualTheme,
  ): void {
    const colAttr = meta.geo.attributes['color'] as Float32BufferAttribute;
    const count = meta.heights.length;
    const isDaylight = theme === 'honeycomb_arena';
    const isSunset = theme === 'candy_island';
    const isDarkNight = !isDaylight && !isSunset;
    const isCrystalNight = theme === 'crystal_garden';

    // Deep saturated jewel-toned alpine cliffs in daylight/sunset; deep midnight sapphire/amethyst silhouettes at night!
    COL_ROCK.setHex(
      isDaylight
        ? meta.isOuter
          ? 0x3b3e88
          : 0x2c3c7a
        : isSunset
          ? meta.isOuter
            ? 0x643c8c
            : 0x54327e
          : isCrystalNight
            ? meta.isOuter
              ? 0x1a0e46
              : 0x24145c
            : meta.isOuter
              ? 0x0c1944
              : 0x0f2052,
    );
    // Crisp golden-rose alpenglow snow caps ONLY on true high peaks in daylight/sunset; subtle moonlit rim at night!
    COL_TOP.setHex(
      isDaylight ? 0xfff0df : isSunset ? 0xffe0d4 : isCrystalNight ? 0x5c4294 : 0x34548e,
    );
    COL_ALPENGLOW.setHex(
      isDaylight ? 0xffd4b8 : isSunset ? 0xffb8ae : isCrystalNight ? 0x48327c : 0x264478,
    );
    // Deep velvety pine-emerald foothills in daylight; midnight indigo/plum foothills at night
    COL_FOOTHILL.setHex(
      isDaylight ? 0x0e5e40 : isSunset ? 0x226258 : isCrystalNight ? 0x140b36 : 0x081533,
    );

    // Rich azure/midnight atmospheric veil (zero milky grey wash!)
    COL_ATMO.setHex(
      isDaylight
        ? atmoHorizonHex
        : isSunset
          ? atmoHorizonHex
          : isCrystalNight
            ? 0x1c0f48
            : 0x0b183c,
    );
    COL_ATMO_MID.setHex(
      isDaylight ? 0x4698e6 : isSunset ? atmoMidHex : isCrystalNight ? 0x140a36 : 0x07122e,
    );

    for (let i = 0; i < count; i++) {
      const h = meta.heights[i]!;
      const rf = meta.radialFrac[i]!;
      const nx = meta.normalX[i]!;
      const ny = meta.normalY[i]!;
      const nz = meta.normalZ[i]!;
      const dx = meta.dirX[i]!;
      const dz = meta.dirZ[i]!;

      this.sampleMountainBiomeColors(dx, dz, COL_SLOPE, COL_PEAK);

      const sunDot = Math.max(0, Math.min(1, nx * -0.52 + ny * 0.56 + nz * 0.42));
      const steepCliff = smoothstep(0.32, 0.78, 1.0 - ny);

      if (isDarkNight) {
        // Deep midnight sapphire/amethyst silhouettes (NEVER pale grey-white!)
        COL_SLOPE.multiplyScalar(0.24).lerp(COL_FOOTHILL, 0.76);
        COL_PEAK.copy(COL_TOP);
      } else {
        // Deep velvety emerald-teal pine foothills grounding the mountain base
        const pineSkirt = 1.0 - smoothstep(0, meta.isOuter ? 28 : 16, h);
        COL_SLOPE.multiplyScalar(isDaylight ? 0.76 : 0.78).lerp(
          COL_FOOTHILL,
          pineSkirt * (isDaylight ? 0.55 : 0.42),
        );
        COL_PEAK.lerp(COL_TOP, isDaylight ? 0.78 : 0.6);
        COL_PEAK.lerp(COL_ALPENGLOW, (0.24 + 0.52 * sunDot) * 0.62);
      }

      if (meta.isOuter) {
        const rockMix = smoothstep(14, 52, h);
        COL_TMP.copy(COL_SLOPE).lerp(COL_ROCK, Math.max(rockMix * 0.9, steepCliff * 0.78));
        if (!isDarkNight) {
          COL_TMP.lerp(COL_ALPENGLOW, sunDot * smoothstep(32, 82, h) * 0.16);
        }
        // Snow caps strictly on true high summits (72..104u), preserving dark dramatic rock cliffs!
        const snowMask =
          smoothstep(70, 102, h) * (1.0 - steepCliff * 0.72) * (isDarkNight ? 0.42 : 0.92);
        COL_TMP.lerp(COL_PEAK, snowMask);
      } else {
        const rockMix = smoothstep(9, 28, h);
        COL_TMP.copy(COL_SLOPE).lerp(COL_ROCK, Math.max(rockMix * 0.85, steepCliff * 0.74));
        if (!isDarkNight) {
          COL_TMP.lerp(COL_ALPENGLOW, sunDot * smoothstep(18, 42, h) * 0.14);
        }
        // Snow caps strictly on true high inner summits (36..52u)
        const snowMask =
          smoothstep(36, 51, h) * (1.0 - steepCliff * 0.72) * (isDarkNight ? 0.36 : 0.88);
        COL_TMP.lerp(COL_PEAK, snowMask);
      }

      // Crisp subtle aerial perspective (never washes out jewel mountain contrast!)
      const sunAzBias = Math.max(0, Math.min(1, (-dx * 0.46 - dz * 0.81) * 0.5 + 0.5));
      const goldenHorizonShare =
        (1.0 - smoothstep(6, meta.isOuter ? 64 : 32, h)) * 0.45 + sunAzBias * 0.22;
      COL_BOTTOM.copy(COL_ATMO_MID).lerp(
        COL_ATMO,
        isDarkNight ? 0.35 : Math.max(0, Math.min(0.68, goldenHorizonShare)),
      );

      const baseHaze = meta.isOuter ? 0.1 + rf * 0.16 : 0.04 + rf * 0.08;
      const altitudeClear = 1.0 - smoothstep(26, meta.isOuter ? 98 : 48, h) * 0.45;
      const hazeAmt = Math.max(0, Math.min(meta.isOuter ? 0.28 : 0.14, baseHaze * altitudeClear));
      COL_TMP.lerp(COL_BOTTOM, hazeAmt);

      colAttr.setXYZ(i, COL_TMP.r, COL_TMP.g, COL_TMP.b);
    }
    colAttr.needsUpdate = true;
  }

  /**
   * Smoothly blend the 7 kingdom climates around the 360° mountain horizon with zero hard seams.
   * Jewel-toned fairytale alpine palette: velvety emerald-teal pine foothills, rose-blossom slopes,
   * sapphire glaciers, turquoise coastal ridges & golden-apricot highlands.
   * Zero allocations: writes directly into `outSlope` and `outPeak`.
   */
  private sampleMountainBiomeColors(
    dirX: number,
    dirZ: number,
    outSlope: Color,
    outPeak: Color,
  ): void {
    const anchors: readonly {
      ax: number;
      az: number;
      slopeHex: number;
      peakHex: number;
    }[] = [
      // North: Mushroom Woods (velvety emerald-teal pine rainforest foothills)
      { ax: 0, az: -1, slopeHex: 0x169464, peakHex: 0xfff0dc },
      // NW: Blossom Valley (lush spring emerald & sakura-rose mountain foothills)
      { ax: -Math.SQRT1_2, az: -Math.SQRT1_2, slopeHex: 0x9c5ca6, peakHex: 0xffe4f0 },
      // West: Crystal Sanctum (velvety alpine teal-cobalt & glistening snow peaks)
      { ax: -1, az: 0, slopeHex: 0x2682a8, peakHex: 0xf6fcff },
      // SW: Mermaid Lagoon (lush tropical emerald-turquoise coastal ridges)
      { ax: -Math.SQRT1_2, az: Math.SQRT1_2, slopeHex: 0x1ca898, peakHex: 0xfff5e0 },
      // South: Crystal Sanctum (cobalt-sapphire foothills & alpenglow snow peaks)
      { ax: 0, az: 1, slopeHex: 0x2c7ea8, peakHex: 0xf6fcff },
      // SE: Starlight Peaks (rich twilight indigo-amethyst alpine peaks)
      { ax: Math.SQRT1_2, az: Math.SQRT1_2, slopeHex: 0x454da6, peakHex: 0xeee0ff },
      // East: Crystal Sanctum (alpine pine-teal & snowy glacier ridges)
      { ax: 1, az: 0, slopeHex: 0x2686a6, peakHex: 0xf6fcff },
      // NE: Candy Highlands (sun-drenched golden-apricot & warm honey ridges)
      { ax: Math.SQRT1_2, az: -Math.SQRT1_2, slopeHex: 0xd68846, peakHex: 0xfff2cc },
    ];

    let totalW = 0;
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let pr = 0;
    let pg = 0;
    let pb = 0;

    for (let i = 0; i < anchors.length; i++) {
      const a = anchors[i]!;
      const dot = dirX * a.ax + dirZ * a.az;
      const w = smoothstep(0.62, 0.98, dot);
      if (w <= 0) continue;
      totalW += w;
      COL_BOTTOM.setHex(a.slopeHex);
      COL_MID.setHex(a.peakHex);
      sr += COL_BOTTOM.r * w;
      sg += COL_BOTTOM.g * w;
      sb += COL_BOTTOM.b * w;
      pr += COL_MID.r * w;
      pg += COL_MID.g * w;
      pb += COL_MID.b * w;
    }

    if (totalW > 1e-5) {
      const inv = 1 / totalW;
      outSlope.setRGB(sr * inv, sg * inv, sb * inv);
      outPeak.setRGB(pr * inv, pg * inv, pb * inv);
    } else {
      outSlope.setHex(this.biomeSlopeColor(dirX, dirZ));
      outPeak.setHex(this.biomePeakColor(dirX, dirZ));
    }
  }

  private biomeSlopeColor(dirX: number, dirZ: number): number {
    if (dirZ < -0.55 && Math.abs(dirX) < 0.48) return 0x169464; // Mushroom Woods
    if (dirX < -0.35 && dirZ < -0.25) return 0x9c5ca6; // Blossom Valley
    if (dirX > 0.35 && dirZ < -0.25) return 0xd68846; // Candy Highlands
    if (dirX < -0.35 && dirZ >= 0.25) return 0x1ca898; // Mermaid Lagoon
    if (dirX > 0.35 && dirZ >= 0.25) return 0x454da6; // Starlight Peaks
    return 0x2682a8; // Crystal Sanctum glaciers
  }

  private biomePeakColor(dirX: number, dirZ: number): number {
    if (dirZ < -0.55 && Math.abs(dirX) < 0.48) return 0xfff0dc; // Mushroom Woods
    if (dirX < -0.35 && dirZ < -0.25) return 0xffe4f0; // Blossom Valley
    if (dirX > 0.35 && dirZ < -0.25) return 0xfff2cc; // Candy Highlands
    if (dirX < -0.35 && dirZ >= 0.25) return 0xfff5e0; // Mermaid Lagoon
    if (dirX > 0.35 && dirZ >= 0.25) return 0xeee0ff; // Starlight Peaks
    return 0xf6fcff; // Crystal Sanctum snow peaks
  }

  // ---------------------------------------------------------------------------
  // 2. 8 Graceful Sunlit Floating Fairytale Sky Islands (Miyazaki Laputa / Disney!)
  // ---------------------------------------------------------------------------

  private buildFloatingSkyCitadels(worldRadius: number): void {
    const scale = worldRadius / 280;
    const citadelMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.54,
      metalness: 0.14,
      fog: true,
    });
    const coreMat = new MeshBasicMaterial({ color: 0x9efaff, fog: true });
    const runeMat = new MeshBasicMaterial({ color: 0xffe494, fog: true });
    // Sunlit rainbow mist halos blossoming beneath each gossamer waterfall
    const mistOuterMat = new MeshBasicMaterial({
      color: 0xffdaf0,
      transparent: true,
      opacity: 0.42,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
      fog: true,
    });
    const mistInnerMat = new MeshBasicMaterial({
      color: 0xb8f8ff,
      transparent: true,
      opacity: 0.48,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
      fog: true,
    });

    // Soft flat painterly cloud wisps underneath each island (NO blocky icosahedron collars!)
    const cloudTex = this.skyAtmosphere.getCumulusTexture();
    const cloudWispMat = new MeshBasicMaterial({
      color: SKY_THEMES[this.currentTheme].cloudHex,
      map: cloudTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.86,
      side: DoubleSide,
      depthWrite: false,
      fog: true,
    });
    this.skyIslandCloudMat = cloudWispMat;

    const coreGeo = new OctahedronGeometry(2.6, 0);
    const runeGeoA = new TorusGeometry(6.8, 0.18, 6, 36);
    const runeGeoB = new TorusGeometry(4.6, 0.15, 6, 32);
    runeGeoA.rotateX(Math.PI / 2);
    runeGeoB.rotateX(Math.PI / 2);

    // Shimmering gossamer multi-stream waterfall tapering & dissolving softly into sunlit rainbow mist
    const wfParts: BufferGeometry[] = [
      bakePart(new CylinderGeometry(1.15, 0.16, 32, 10, 1, true), 0xffdff2, 0xffffff, 0, 0, 0),
      bakePart(
        new CylinderGeometry(0.65, 0.1, 28, 8, 1, true),
        0xc8fbff,
        0xffffff,
        -2.2,
        1.6,
        -0.4,
      ),
      bakePart(new CylinderGeometry(0.65, 0.1, 28, 8, 1, true), 0xfff2c2, 0xffffff, 2.2, 1.6, -0.4),
    ];
    const waterfallGeo = mergeParts(wfParts);

    const mistOuterGeo = new RingGeometry(3.2, 8.6, 28);
    const mistInnerGeo = new RingGeometry(1.4, 4.4, 24);
    mistOuterGeo.rotateX(-Math.PI / 2);
    mistInnerGeo.rotateX(-Math.PI / 2);

    // Delicate layered painterly cloud wisps floating gracefully underneath the floating island hull
    const wispParts: BufferGeometry[] = [
      bakeCloudCard(46, 22, 0xfffaf2, 0, -14.5, 6, 0.14, 0, 0),
      bakeCloudCard(42, 20, 0xffece6, -12, -16.8, -5, 0.18, 0.72, 0),
      bakeCloudCard(40, 19, 0xebf2ff, 13, -16.2, -4, 0.16, -0.68, 0),
      bakeCloudCard(36, 24, 0xfff8ec, 0, -18.5, 0, -Math.PI * 0.5, 0.35, 0),
      bakeCloudCard(28, 16, 0xffeef8, 2, -23.5, 3, 0.12, 0.3, 0),
    ];
    const cloudWispGeo = mergeParts(wispParts);

    this.worldGeos.push(
      coreGeo,
      runeGeoA,
      runeGeoB,
      waterfallGeo,
      mistOuterGeo,
      mistInnerGeo,
      cloudWispGeo,
    );
    this.worldMats.push(citadelMat, coreMat, runeMat, mistOuterMat, mistInnerMat, cloudWispMat);

    // Placed high (y = 66..92) at scenic horizon azimuths so they float in the open sky WITHOUT photobombing foreground monuments!
    const specs: readonly {
      angle: number;
      r: number;
      y: number;
      scale: number;
      goldFall: boolean;
      roofHex: number;
      blossomHex: number;
    }[] = [
      {
        angle: -Math.PI * 0.62,
        r: 295,
        y: 70,
        scale: 1.04,
        goldFall: false,
        roofHex: 0xff8ec4,
        blossomHex: 0xffa8d8,
      },
      {
        angle: -Math.PI * 0.36,
        r: 305,
        y: 78,
        scale: 1.08,
        goldFall: true,
        roofHex: 0x62cbff,
        blossomHex: 0xffd970,
      },
      {
        angle: -Math.PI * 0.84,
        r: 325,
        y: 86,
        scale: 0.98,
        goldFall: false,
        roofHex: 0xc296ff,
        blossomHex: 0xffb6e2,
      },
      {
        angle: -Math.PI * 0.14,
        r: 320,
        y: 74,
        scale: 0.94,
        goldFall: true,
        roofHex: 0xffb370,
        blossomHex: 0xffe07d,
      },
      {
        angle: Math.PI * 0.16,
        r: 335,
        y: 90,
        scale: 1.02,
        goldFall: false,
        roofHex: 0x72e2ff,
        blossomHex: 0xffa2d4,
      },
      {
        angle: Math.PI * 0.38,
        r: 290,
        y: 68,
        scale: 0.9,
        goldFall: true,
        roofHex: 0xff8ec8,
        blossomHex: 0xffd46e,
      },
      {
        angle: Math.PI * 0.66,
        r: 330,
        y: 88,
        scale: 1.0,
        goldFall: false,
        roofHex: 0xa69cff,
        blossomHex: 0xffbae4,
      },
      {
        angle: Math.PI * 0.88,
        r: 300,
        y: 76,
        scale: 0.92,
        goldFall: true,
        roofHex: 0x5ee0d4,
        blossomHex: 0xffe488,
      },
    ];

    for (let i = 0; i < SKY_CITADEL_COUNT; i++) {
      const s = specs[i]!;
      const parts: BufferGeometry[] = [
        // Sculpted sunlit alabaster-limestone & amethyst-rose floating cliff hull tapering delicately downward
        bakePart(new ConeGeometry(15.2, 23, 10), 0x766c9e, 0xd8c8e2, 0, -11.5, 0, Math.PI),
        bakePart(new ConeGeometry(9.4, 15.5, 8), 0x665e92, 0xcab8d8, 7.2, -7.8, 3.6, Math.PI),
        bakePart(new ConeGeometry(8.6, 14.5, 8), 0x665e92, 0xcab8d8, -6.9, -7.2, -3.8, Math.PI),
        bakePart(new ConeGeometry(6.8, 12.2, 7), 0x6f669a, 0xd4c4e0, 0, -8.2, -7.6, Math.PI),

        // Terraced sunlit emerald grassy plateau (2 lush cascading steps + rose-gold & marble terrace rims!)
        bakePart(new CylinderGeometry(16.4, 14.8, 2.4, 14), 0x26b864, 0x7ef296, 0, 1.1, 0),
        bakePart(new CylinderGeometry(12.2, 13.4, 1.8, 12), 0x36cc74, 0x9effa8, 0, 2.9, 0),
        bakePart(new TorusGeometry(16.0, 0.44, 6, 32), 0xf6b698, 0xfff0c8, 0, 2.2, 0, Math.PI / 2),
        bakePart(new TorusGeometry(12.2, 0.34, 6, 28), 0xfff4e6, 0xffffff, 0, 3.8, 0, Math.PI / 2),

        // Dainty white-marble & rose-gold fairytale central keep & slender spire
        bakePart(new CylinderGeometry(5.6, 6.4, 1.8, 10), 0xfaf5f0, 0xffffff, 0, 4.4, 0),
        bakePart(new CylinderGeometry(3.4, 4.0, 8.2, 10), 0xfffaf6, 0xffffff, 0, 9.2, 0),
        bakePart(new TorusGeometry(3.7, 0.28, 6, 24), 0xf4ae92, 0xffe8b2, 0, 13.2, 0, Math.PI / 2),
        bakePart(new ConeGeometry(4.8, 9.6, 10), s.roofHex, 0xfff4d0, 0, 18.0, 0),
        bakePart(new CylinderGeometry(0.16, 0.26, 3.2, 6), 0xffcf6e, 0xfff7c8, 0, 23.6, 0),
        bakePart(new OctahedronGeometry(1.15, 0), 0xffe070, 0xffffff, 0, 25.4, 0),

        // 4 Dainty white-marble & rose-gold flanking fairytale turrets
        bakePart(new CylinderGeometry(1.1, 1.38, 6.8, 8), 0xfffaf6, 0xffffff, -6.2, 6.8, 4.2),
        bakePart(new ConeGeometry(1.95, 5.4, 8), s.roofHex, 0xfff2c6, -6.2, 12.8, 4.2),
        bakePart(new CylinderGeometry(1.1, 1.38, 6.8, 8), 0xfffaf6, 0xffffff, 6.2, 6.8, 4.2),
        bakePart(new ConeGeometry(1.95, 5.4, 8), s.roofHex, 0xfff2c6, 6.2, 12.8, 4.2),
        bakePart(new CylinderGeometry(1.05, 1.3, 6.2, 8), 0xfffaf6, 0xffffff, -5.8, 6.4, -4.8),
        bakePart(new ConeGeometry(1.85, 5.0, 8), 0xf6b29a, 0xfff5d4, -5.8, 11.9, -4.8),
        bakePart(new CylinderGeometry(1.05, 1.3, 6.2, 8), 0xfffaf6, 0xffffff, 5.8, 6.4, -4.8),
        bakePart(new ConeGeometry(1.85, 5.0, 8), 0xf6b29a, 0xfff5d4, 5.8, 11.9, -4.8),
      ];

      // Blooming pink & golden fairytale trees crowning the emerald terraces
      const treeSpecs: readonly { x: number; z: number; h: number; crown: number; hex: number }[] =
        [
          { x: -10.2, z: 1.4, h: 4.0, crown: 3.1, hex: s.blossomHex },
          { x: 10.4, z: 0.8, h: 3.8, crown: 2.9, hex: 0xffd46e },
          { x: -8.6, z: -6.4, h: 3.4, crown: 2.6, hex: 0xffa4d4 },
          { x: 8.8, z: -6.2, h: 3.5, crown: 2.7, hex: s.blossomHex },
          { x: 0.5, z: -9.8, h: 4.2, crown: 3.2, hex: 0xffda78 },
        ];
      for (let t = 0; t < treeSpecs.length; t++) {
        const tr = treeSpecs[t]!;
        parts.push(
          bakePart(
            new CylinderGeometry(0.28, 0.48, tr.h, 6),
            0x8a6458,
            0xb88c78,
            tr.x,
            3.2 + tr.h * 0.5,
            tr.z,
          ),
          bakePart(
            new SphereGeometry(tr.crown, 8, 6),
            tr.hex,
            0xfff6fa,
            tr.x,
            3.4 + tr.h + tr.crown * 0.55,
            tr.z,
            0,
            0,
            0,
            1.15,
            0.82,
            1.1,
          ),
          bakePart(
            new SphereGeometry(tr.crown * 0.68, 7, 5),
            tr.hex,
            0xfff9e2,
            tr.x + tr.crown * 0.52,
            3.2 + tr.h + tr.crown * 0.25,
            tr.z + 0.4,
            0,
            0,
            0,
            1.1,
            0.78,
            1.0,
          ),
        );
      }

      // Delicate emerald & golden blossom vines draping softly off the grassy cliff rim
      for (let v = 0; v < 8; v++) {
        const va = (v / 8) * Math.PI * 2 + 0.35;
        const vr = 14.2;
        parts.push(
          bakePart(
            new CylinderGeometry(0.2, 0.05, 8.5 + (v % 3) * 3.2, 5),
            0x3ee888,
            v % 2 === 0 ? 0xffb8e0 : 0xffe47a,
            Math.cos(va) * vr,
            -3.8,
            Math.sin(va) * vr,
          ),
        );
      }

      const bodyGeo = mergeParts(parts);
      this.worldGeos.push(bodyGeo);

      const group = new Group();
      const dist = s.r * scale;
      group.position.set(Math.cos(s.angle) * dist, s.y, Math.sin(s.angle) * dist);
      // Face the gossamer waterfall gently inward toward the kingdom center
      group.rotation.y = Math.atan2(-Math.cos(s.angle), -Math.sin(s.angle));
      group.scale.setScalar(s.scale);
      group.add(new Mesh(bodyGeo, citadelMat));

      const coreCrystal = new Mesh(coreGeo, coreMat);
      coreCrystal.position.y = -24.5;
      const runeRingA = new Mesh(runeGeoA, runeMat);
      runeRingA.position.y = -22.8;
      const runeRingB = new Mesh(runeGeoB, coreMat);
      runeRingB.position.y = -25.8;
      group.add(coreCrystal, runeRingA, runeRingB);

      // Soft flat painterly cloud wisps floating gracefully beneath the island
      const cloudWispRing = new Group();
      const cloudMesh = new Mesh(cloudWispGeo, cloudWispMat);
      cloudMesh.renderOrder = 2;
      cloudWispRing.add(cloudMesh);
      group.add(cloudWispRing);

      const waterfallMat = new MeshBasicMaterial({
        color: s.goldFall ? 0xfff0be : 0xbefaff,
        vertexColors: true,
        transparent: true,
        opacity: 0.74,
        blending: AdditiveBlending,
        side: DoubleSide,
        depthWrite: false,
        fog: true,
      });
      this.worldMats.push(waterfallMat);
      const waterfall = new Mesh(waterfallGeo, waterfallMat);
      waterfall.position.set(0, -14.8, 13.8);
      group.add(waterfall);

      const mistRingOuter = new Mesh(mistOuterGeo, mistOuterMat);
      mistRingOuter.position.set(0, -30.5, 13.8);
      const mistRingInner = new Mesh(mistInnerGeo, mistInnerMat);
      mistRingInner.position.set(0, -30.8, 13.8);
      group.add(mistRingOuter, mistRingInner);

      group.visible = true;
      this.worldGroup.add(group);
      this.skyCitadels.push({
        group,
        coreCrystal,
        runeRingA,
        runeRingB,
        cloudWispRing,
        waterfall,
        waterfallMat,
        mistRingOuter,
        mistRingInner,
        baseY: s.y,
        bobSpeed: 0.52 + (i % 3) * 0.14,
        phase: i * 1.15,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // 3. 4 Luminous Starlight Rivers, Central Castle Moat & 2 Crystal Lakes (y = -0.476)
  // ---------------------------------------------------------------------------

  private buildStarlightRiversAndLakes(worldRadius: number): {
    riverSegments: Segment2D[];
    lakes: readonly LakeCircle2D[];
  } {
    const scale = worldRadius / 280;
    const riverSegments: Segment2D[] = [];
    const waterParts: BufferGeometry[] = [];
    const bankParts: BufferGeometry[] = [];
    const lotusParts: BufferGeometry[] = [];

    // Shimmering Central Castle Moat Ring around (0, 0) (r = 16.6..19.6) with bank-to-center depth
    {
      const moatRaw = new RingGeometry(16.6, 19.6, 64, 3);
      moatRaw.rotateX(-Math.PI / 2);
      const moatGeo = moatRaw.toNonIndexed();
      moatRaw.dispose();
      for (const name of Object.keys(moatGeo.attributes)) {
        if (name !== 'position' && name !== 'normal') moatGeo.deleteAttribute(name);
      }
      const mPos = moatGeo.attributes['position']!;
      const mCols = new Float32Array(mPos.count * 3);
      for (let i = 0; i < mPos.count; i++) {
        const px = mPos.getX(i);
        const pz = mPos.getZ(i);
        mPos.setY(i, RIVER_Y);
        const r = Math.hypot(px, pz);
        const depth = Math.sin(Math.max(0, Math.min(1, (r - 16.6) / 3.0)) * Math.PI);
        mCols[i * 3] = depth;
        mCols[i * 3 + 1] = depth;
        mCols[i * 3 + 2] = depth;
      }
      mPos.needsUpdate = true;
      moatGeo.setAttribute('color', new Float32BufferAttribute(mCols, 3));
      waterParts.push(moatGeo);
    }
    bankParts.push(
      bakePart(
        new RingGeometry(16.0, 16.7, 56),
        0xdbe2ea,
        0xf5f7fa,
        0,
        RIVER_Y - 0.002,
        0,
        -Math.PI / 2,
      ),
      bakePart(
        new RingGeometry(19.5, 20.3, 56),
        0xdbe2ea,
        0xf5f7fa,
        0,
        RIVER_Y - 0.002,
        0,
        -Math.PI / 2,
      ),
    );

    // 4 Organic Winding Starlight Rivers radiating out toward SW, NW, NE, SE biomes!
    const riverPaths: readonly (readonly [number, number][])[] = [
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

    const addRiverRibbon = (pts: readonly [number, number][]): void => {
      // Sample smooth polyline with Catmull-Rom-like quadratic subdivisions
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

      const count = sampled.length;
      const waterHalf = 2.45;
      const bankHalf = 3.25;
      const wVerts: number[] = [];
      const wCols: number[] = [];
      const bVerts: number[] = [];
      const bCols: number[] = [];

      for (let i = 0; i < count; i++) {
        const prev = sampled[Math.max(0, i - 1)]!;
        const curr = sampled[i]!;
        const next = sampled[Math.min(count - 1, i + 1)]!;
        const tx = next.x - prev.x;
        const tz = next.z - prev.z;
        const len = Math.hypot(tx, tz) || 1;
        const nx = -tz / len;
        const nz = tx / len;

        // Water strip: encode shallow bank (0.0) -> deep river channel (1.0) in vertex color.r for Fresnel shader
        const wOffs = [-waterHalf, 0, waterHalf] as const;
        for (let k = 0; k < 3; k++) {
          const off = wOffs[k]!;
          const depth = k === 1 ? 1.0 : 0.0;
          wVerts.push(curr.x + nx * off, RIVER_Y, curr.z + nz * off);
          wCols.push(depth, depth, depth);
        }

        // White marble stone riverbanks flanking both sides
        const bOffs = [-bankHalf, -waterHalf + 0.15, waterHalf - 0.15, bankHalf] as const;
        for (let k = 0; k < 4; k++) {
          const off = bOffs[k]!;
          bVerts.push(curr.x + nx * off, RIVER_Y - 0.002, curr.z + nz * off);
          COL_TMP.setHex(k === 0 || k === 3 ? 0xd9e4f2 : 0xffffff);
          bCols.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
        }

        if (i > 0) {
          riverSegments.push({ ax: prev.x, az: prev.z, bx: curr.x, bz: curr.z });
          // Glowing lotus pads & pink blossoms dotted near banks
          if (i % 4 === 2 && i < count - 2) {
            const side = i % 8 === 2 ? 1.55 : -1.55;
            const lx = curr.x + nx * side;
            const lz = curr.z + nz * side;
            lotusParts.push(
              bakePart(
                new CylinderGeometry(0.65, 0.65, 0.06, 8),
                0x2ec4b6,
                0x80ffdb,
                lx,
                RIVER_Y + 0.04,
                lz,
              ),
              bakePart(
                new ConeGeometry(0.35, 0.36, 6),
                0xff70a6,
                0xfff0f6,
                lx,
                RIVER_Y + 0.22,
                lz,
                Math.PI,
              ),
            );
          }
        }
      }

      waterParts.push(this.buildStripGeometry(wVerts, wCols, count, 3));
      // Build left bank (bands 0..1) and right bank (bands 2..3)
      const bankSteps = count - 1;
      const posArr = new Float32Array(bankSteps * 2 * 2 * 3 * 3);
      const normArr = new Float32Array(bankSteps * 2 * 2 * 3 * 3);
      const colArr = new Float32Array(bankSteps * 2 * 2 * 3 * 3);
      let out = 0;
      const pushB = (vi: number): void => {
        posArr[out] = bVerts[vi * 3]!;
        posArr[out + 1] = bVerts[vi * 3 + 1]!;
        posArr[out + 2] = bVerts[vi * 3 + 2]!;
        normArr[out] = 0;
        normArr[out + 1] = 1;
        normArr[out + 2] = 0;
        colArr[out] = bCols[vi * 3]!;
        colArr[out + 1] = bCols[vi * 3 + 1]!;
        colArr[out + 2] = bCols[vi * 3 + 2]!;
        out += 3;
      };
      for (let i = 0; i < bankSteps; i++) {
        const rA = i * 4;
        const rB = (i + 1) * 4;
        for (const band of [0, 2]) {
          pushB(rA + band);
          pushB(rB + band);
          pushB(rA + band + 1);
          pushB(rA + band + 1);
          pushB(rB + band);
          pushB(rB + band + 1);
        }
      }
      const bGeo = new BufferGeometry();
      bGeo.setAttribute('position', new Float32BufferAttribute(posArr, 3));
      bGeo.setAttribute('normal', new Float32BufferAttribute(normArr, 3));
      bGeo.setAttribute('color', new Float32BufferAttribute(colArr, 3));
      bankParts.push(bGeo);
    };

    for (const path of riverPaths) addRiverRibbon(path);

    // 2 Scenic Crystal Lakes along SW & NW rivers (radial shoreline depth 0 -> 1 for Fresnel shader)
    const lakes: readonly { x: number; z: number; r: number }[] = [
      { x: -134 * scale, z: 96 * scale, r: 10.5 },
      { x: -106 * scale, z: -104 * scale, r: 9.2 },
    ];
    for (const lk of lakes) {
      const lakeRaw = new CircleGeometry(lk.r, 32);
      lakeRaw.rotateX(-Math.PI / 2);
      const lakeGeo = lakeRaw.toNonIndexed();
      lakeRaw.dispose();
      for (const name of Object.keys(lakeGeo.attributes)) {
        if (name !== 'position' && name !== 'normal') lakeGeo.deleteAttribute(name);
      }
      const lPos = lakeGeo.attributes['position']!;
      const lCols = new Float32Array(lPos.count * 3);
      for (let i = 0; i < lPos.count; i++) {
        const lx = lPos.getX(i);
        const lz = lPos.getZ(i);
        const depth = Math.max(0, Math.min(1, 1 - Math.hypot(lx, lz) / lk.r));
        lPos.setXYZ(i, lx + lk.x, RIVER_Y, lz + lk.z);
        lCols[i * 3] = depth;
        lCols[i * 3 + 1] = depth;
        lCols[i * 3 + 2] = depth;
      }
      lPos.needsUpdate = true;
      lakeGeo.setAttribute('color', new Float32BufferAttribute(lCols, 3));
      waterParts.push(lakeGeo);

      bankParts.push(
        bakePart(
          new RingGeometry(lk.r - 0.2, lk.r + 1.15, 28),
          0xd5dce6,
          0xf2f4f7,
          lk.x,
          RIVER_Y - 0.002,
          lk.z,
          -Math.PI / 2,
        ),
      );
    }

    const waterGeo = mergeParts(waterParts);
    const bankGeo = mergeParts(bankParts);
    this.worldGeos.push(waterGeo, bankGeo);

    this.riverMat = createRealisticWaterMaterial({
      isOcean: false,
      worldRadius,
      theme: this.currentTheme,
      waveScale: 0.28,
      flowSpeed: 1.12,
      normalStrength: 1.35,
    });
    const bankMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.72,
      metalness: 0.05,
    });
    this.worldMats.push(this.riverMat, bankMat);

    const bankMesh = new Mesh(bankGeo, bankMat);
    bankMesh.receiveShadow = true;
    const waterMesh = new Mesh(waterGeo, this.riverMat);
    waterMesh.renderOrder = 2;
    this.worldGroup.add(bankMesh, waterMesh);

    if (lotusParts.length > 0) {
      const lotusGeo = mergeParts(lotusParts);
      this.worldGeos.push(lotusGeo);
      const lotusMat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.45 });
      this.worldMats.push(lotusMat);
      const lotusMesh = new Mesh(lotusGeo, lotusMat);
      lotusMesh.receiveShadow = true;
      this.worldGroup.add(lotusMesh);
    }

    return { riverSegments, lakes };
  }

  private buildStripGeometry(
    verts: readonly number[],
    cols: readonly number[],
    rowCount: number,
    colsPerRow: number,
  ): BufferGeometry {
    const steps = rowCount - 1;
    const bands = colsPerRow - 1;
    const triCount = steps * bands * 2;
    const posArr = new Float32Array(triCount * 3 * 3);
    const normArr = new Float32Array(triCount * 3 * 3);
    const colArr = new Float32Array(triCount * 3 * 3);
    let out = 0;
    const pushV = (vi: number): void => {
      posArr[out] = verts[vi * 3]!;
      posArr[out + 1] = verts[vi * 3 + 1]!;
      posArr[out + 2] = verts[vi * 3 + 2]!;
      normArr[out] = 0;
      normArr[out + 1] = 1;
      normArr[out + 2] = 0;
      colArr[out] = cols[vi * 3]!;
      colArr[out + 1] = cols[vi * 3 + 1]!;
      colArr[out + 2] = cols[vi * 3 + 2]!;
      out += 3;
    };
    for (let i = 0; i < steps; i++) {
      const rA = i * colsPerRow;
      const rB = (i + 1) * colsPerRow;
      for (let b = 0; b < bands; b++) {
        pushV(rA + b);
        pushV(rB + b);
        pushV(rA + b + 1);
        pushV(rA + b + 1);
        pushV(rB + b);
        pushV(rB + b + 1);
      }
    }
    const geo = new BufferGeometry();
    geo.setAttribute('position', new Float32BufferAttribute(posArr, 3));
    geo.setAttribute('normal', new Float32BufferAttribute(normArr, 3));
    geo.setAttribute('color', new Float32BufferAttribute(colArr, 3));
    return geo;
  }

  // ---------------------------------------------------------------------------
  // 4. Bold 5.2u Royal Avenues, Triumphal Archways, Banners & 6 Arched Marble Bridges
  // ---------------------------------------------------------------------------

  private buildRoyalAvenuesAndBridges(
    worldRadius: number,
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
  ): Segment2D[] {
    const scale = worldRadius / 280;
    const roadSegments: Segment2D[] = [];
    const cobbleParts: BufferGeometry[] = [];
    const archStoneParts: BufferGeometry[] = [];
    const lanternGemParts: BufferGeometry[] = [];
    const flowerParts: BufferGeometry[] = [];
    const bridgeParts: BufferGeometry[] = [];

    // Shared fluttering banner geometry & material
    const bannerGeo = bakePart(new PlaneGeometry(1.15, 2.8), 0xff4d6d, 0xffd166, 0, -1.4, 0);
    const bannerMat = new MeshBasicMaterial({ vertexColors: true, side: DoubleSide });
    this.worldGeos.push(bannerGeo);
    this.worldMats.push(bannerMat);

    // Grand Royal Plaza Ring just outside Central Castle Moat (r = 20.0..24.4)
    const plazaInner = 20.1;
    const plazaOuter = 24.5;
    cobbleParts.push(
      bakePart(
        new RingGeometry(plazaInner, plazaOuter, 56),
        0xf2c252,
        0xfff4c2,
        0,
        ROAD_Y,
        0,
        -Math.PI / 2,
      ),
    );

    const addGrandAvenue = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      startTrim: number,
      endTrim: number,
      curveBow: number,
      placeArches: boolean,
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
      const halfW = 2.6; // Bold 5.2u-wide golden cobblestone Royal Avenue!
      const innerW = 2.02;
      const rVerts: number[] = [];
      const rCols: number[] = [];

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
        const nx = -tz / tLen;
        const nz = tx / tLen;

        const offsets = [-halfW, -innerW, innerW, halfW] as const;
        const stoneHex = i % 2 === 0 ? 0xe0a63a : 0xf5cc62;
        const railHex = 0xfff6c4;

        for (let k = 0; k < 4; k++) {
          const off = offsets[k]!;
          rVerts.push(cx + nx * off, ROAD_Y, cz + nz * off);
          COL_TMP.setHex(k === 0 || k === 3 ? railHex : stoneHex);
          rCols.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
        }

        if (i > 0) {
          if (Math.hypot(cx - prevX, cz - prevZ) > 0.05) {
            roadSegments.push({ ax: prevX, az: prevZ, bx: cx, bz: cz });
          }

          // Grand Triumphal Archway draped with climbing rose blossoms, golden fairy lanterns & banners
          if (placeArches && i === Math.floor(steps * 0.52) && steps >= 10) {
            const yaw = Math.atan2(tx, tz);
            const span = 3.6;
            const lx = cx + nx * span;
            const lz = cz + nz * span;
            const rx = cx - nx * span;
            const rz = cz - nz * span;
            archStoneParts.push(
              bakePart(new CylinderGeometry(0.52, 0.68, 7.6, 8), 0xf0eaf8, 0xffffff, lx, 3.3, lz),
              bakePart(new CylinderGeometry(0.52, 0.68, 7.6, 8), 0xf0eaf8, 0xffffff, rx, 3.3, rz),
              bakePart(
                new TorusGeometry(span, 0.42, 7, 20, Math.PI),
                0xe6ac36,
                0xfff5be,
                cx,
                7.1,
                cz,
                0,
                yaw + Math.PI * 0.5,
                0,
              ),
              // Gilded fairy lantern caps crowning both pillars & central arch keystone
              bakePart(new ConeGeometry(0.52, 0.44, 6), 0xebb038, 0xfff5bc, lx, 8.2, lz),
              bakePart(new ConeGeometry(0.52, 0.44, 6), 0xebb038, 0xfff5bc, rx, 8.2, rz),
              bakePart(new ConeGeometry(0.46, 0.4, 6), 0xebb038, 0xfff5bc, cx, 11.45, cz),
            );
            lanternGemParts.push(
              bakePart(new OctahedronGeometry(0.56, 0), 0xffe484, 0xfff8d0, lx, 7.72, lz),
              bakePart(new OctahedronGeometry(0.56, 0), 0xffe484, 0xfff8d0, rx, 7.72, rz),
              bakePart(new OctahedronGeometry(0.48, 0), 0xffe68a, 0xffffff, cx, 10.95, cz),
            );
            // Delicate climbing rose & deep-emerald vine clusters (0.20..0.28u) twining up archway pillars & arch curve!
            for (let k = 0; k < 6; k++) {
              const fy = 1.5 + k * 1.05;
              const ang = k * 1.35;
              const ox = Math.cos(ang) * 0.6;
              const oz = Math.sin(ang) * 0.6;
              const bloomHex = k % 2 === 0 ? 0xe03a78 : 0xeb9c24;
              const tipHex = k % 2 === 0 ? 0xffa8ce : 0xffe67a;
              flowerParts.push(
                bakePart(new SphereGeometry(0.26, 6, 5), 0x167840, 0x2fb562, lx + ox, fy, lz + oz),
                bakePart(
                  new SphereGeometry(0.21, 6, 5),
                  bloomHex,
                  tipHex,
                  lx + ox * 1.18,
                  fy + 0.16,
                  lz + oz * 1.18,
                ),
                bakePart(new SphereGeometry(0.26, 6, 5), 0x167840, 0x2fb562, rx - ox, fy, rz - oz),
                bakePart(
                  new SphereGeometry(0.21, 6, 5),
                  bloomHex,
                  tipHex,
                  rx - ox * 1.18,
                  fy + 0.16,
                  rz - oz * 1.18,
                ),
              );
            }
            for (let k = 0; k < 9; k++) {
              const a = ((k + 0.5) / 9) * Math.PI;
              const arcOff = Math.cos(a) * span;
              const arcY = 7.1 + Math.sin(a) * span;
              const axPos = cx + nx * arcOff;
              const azPos = cz + nz * arcOff;
              const bloomHex = k % 2 === 0 ? 0xe64684 : 0xf0a62e;
              const tipHex = k % 2 === 0 ? 0xffb2d4 : 0xffe882;
              flowerParts.push(
                bakePart(
                  new SphereGeometry(0.28, 6, 5),
                  0x187d44,
                  0x32bd66,
                  axPos,
                  arcY + 0.08,
                  azPos,
                ),
                bakePart(
                  new SphereGeometry(0.22, 6, 5),
                  bloomHex,
                  tipHex,
                  axPos + nx * 0.16,
                  arcY + 0.24,
                  azPos + nz * 0.16,
                ),
                bakePart(
                  new SphereGeometry(0.18, 5, 4),
                  k % 2 === 0 ? 0xf0a62e : 0xe64684,
                  0xfff0f6,
                  axPos - nx * 0.14,
                  arcY + 0.2,
                  azPos - nz * 0.14,
                ),
              );
            }
            // Twin fluttering kingdom banners hanging from archway pillars
            for (const [bxPos, bzPos, sign] of [
              [lx - nx * 0.6, lz - nz * 0.6, 1],
              [rx + nx * 0.6, rz + nz * 0.6, -1],
            ] as const) {
              const bMesh = new Mesh(bannerGeo, bannerMat);
              bMesh.position.set(bxPos, 6.6, bzPos);
              bMesh.rotation.y = yaw;
              this.worldGroup.add(bMesh);
              this.banners.push({ mesh: bMesh, baseRotY: yaw, phase: (cx + cz) * 0.08 + sign });
            }
          } else if (i % 5 === 2 && i < steps - 1) {
            // Enchanted golden fairy-lantern avenue lampposts with delicate rose-vine collars
            const side = (i % 10 === 2 ? 1 : -1) * 3.35;
            const lx = cx + nx * side;
            const lz = cz + nz * side;
            archStoneParts.push(
              bakePart(new CylinderGeometry(0.18, 0.34, 2.35, 6), 0xd8d0e4, 0xfffaf6, lx, 0.68, lz),
              bakePart(new ConeGeometry(0.42, 0.32, 6), 0xe8ae38, 0xfff4bc, lx, 2.32, lz),
            );
            lanternGemParts.push(
              bakePart(new OctahedronGeometry(0.38, 0), 0xffe484, 0xfff9d6, lx, 1.96, lz),
            );
            flowerParts.push(
              bakePart(new SphereGeometry(0.24, 5, 4), 0x167a42, 0x30b864, lx, 1.15, lz),
              bakePart(
                new SphereGeometry(0.18, 5, 4),
                i % 10 === 2 ? 0xe44482 : 0xefa22a,
                0xffd6e8,
                lx + nx * (side > 0 ? -0.18 : 0.18),
                1.28,
                lz + nz * (side > 0 ? -0.18 : 0.18),
              ),
            );
          }
        }
        prevX = cx;
        prevZ = cz;
      }

      cobbleParts.push(this.buildStripGeometry(rVerts, rCols, steps + 1, 4));
    };

    // Connect Central Plaza to inner landmarks (dist <= 140 * scale)
    const innerLimit = 140 * scale;
    const innerLandmarks: WorldLandmark[] = [];
    const outerLandmarks: WorldLandmark[] = [];
    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i]!;
      if (Math.hypot(lm.x, lm.z) <= innerLimit) {
        innerLandmarks.push(lm);
        const bow = (i % 2 === 0 ? 1 : -1) * 6.0;
        addGrandAvenue(0, 0, lm.x, lm.z, plazaOuter - 0.5, lm.radius + 1.2, bow, true);
      } else {
        outerLandmarks.push(lm);
      }
    }

    // Connect all 10 Regional Castles to their closest closer inner landmark (or plaza)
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
        addGrandAvenue(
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

    // Connect outer landmarks to their closest shelter or inner landmark.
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
      addGrandAvenue(
        hubX,
        hubZ,
        lm.x,
        lm.z,
        hubR,
        lm.radius + 1.2,
        (i % 2 === 0 ? 1 : -1) * 4.5,
        true,
      );
    }

    // 6 Grand Arched Golden-Marble Bridges spanning the Central Moat & 4 Starlight Rivers!
    const bridgeSpecs: readonly { x: number; z: number; yaw: number }[] = [
      // 4 Grand Moat Bridges at N, S, E, W gateways of Central Royal Castle
      { x: 0, z: -18.1, yaw: 0 },
      { x: 0, z: 18.1, yaw: 0 },
      { x: 18.1, z: 0, yaw: Math.PI / 2 },
      { x: -18.1, z: 0, yaw: Math.PI / 2 },
      // 2 Scenic River Crossing Bridges on SW & NW Royal Highways
      { x: -58 * scale, z: 40 * scale, yaw: Math.atan2(-88, 68) },
      { x: -56 * scale, z: -48 * scale, yaw: Math.atan2(-82, -62) },
    ];

    for (const br of bridgeSpecs) {
      const c = Math.cos(br.yaw);
      const s = Math.sin(br.yaw);
      // Graceful low-arched white-marble & rose-gold bridge deck (snakes glide cleanly across!)
      bridgeParts.push(
        bakePart(
          new BoxGeometry(5.8, 0.36, 7.6),
          0xebe6f2,
          0xffffff,
          br.x,
          -0.32,
          br.z,
          0,
          br.yaw,
          0,
        ),
        bakePart(
          new BoxGeometry(4.4, 0.38, 7.8),
          0xe6b850,
          0xfff1b8,
          br.x,
          -0.3,
          br.z,
          0,
          br.yaw,
          0,
        ),
      );
      // Arched golden-marble side balustrades draped with lush climbing pink/gold rose-blossom clusters & HDR fairy lanterns
      for (const side of [-2.85, 2.85]) {
        const bx = br.x + c * side;
        const bz = br.z - s * side;
        bridgeParts.push(
          bakePart(
            new TorusGeometry(3.5, 0.24, 6, 16, Math.PI),
            0xe4ac36,
            0xfff5c6,
            bx,
            -0.35,
            bz,
            0,
            br.yaw + Math.PI * 0.5,
            0,
            1,
            0.46,
            1,
          ),
        );
        // Delicate climbing emerald vines & rose-blossom clusters (0.20..0.28u) draping gracefully along the arched balustrade!
        for (let k = 0; k < 9; k++) {
          const a = ((k + 0.5) / 9) * Math.PI;
          const along = Math.cos(a) * 3.2;
          const archY = -0.35 + Math.sin(a) * 3.5 * 0.46;
          const fx = bx + s * along;
          const fz = bz + c * along;
          const bloomHex = k % 2 === 0 ? 0xe03a78 : 0xeb9c24;
          const tipHex = k % 2 === 0 ? 0xffa8ce : 0xffe67a;
          flowerParts.push(
            bakePart(new SphereGeometry(0.26, 6, 5), 0x167840, 0x2fb562, fx, archY + 0.06, fz),
            bakePart(new SphereGeometry(0.21, 6, 5), bloomHex, tipHex, fx, archY + 0.22, fz),
            bakePart(
              new SphereGeometry(0.18, 5, 4),
              k % 2 === 0 ? 0xf0a62e : 0xe44482,
              0xffd8ea,
              fx + c * (side > 0 ? 0.18 : -0.18),
              archY + 0.1,
              fz - s * (side > 0 ? 0.18 : -0.18),
            ),
          );
        }
        for (const end of [-3.4, 3.4]) {
          const px = bx + s * end;
          const pz = bz + c * end;
          bridgeParts.push(
            bakePart(new CylinderGeometry(0.28, 0.38, 2.35, 6), 0xf8f4fc, 0xffffff, px, 0.68, pz),
            bakePart(new ConeGeometry(0.46, 0.34, 6), 0xeba834, 0xfff4bc, px, 2.52, pz),
          );
          lanternGemParts.push(
            bakePart(new OctahedronGeometry(0.48, 0), 0xffe484, 0xfffbe0, px, 2.12, pz),
          );
          // Delicate rose-blossom collar twining around each bridge corner lantern post
          flowerParts.push(
            bakePart(new SphereGeometry(0.26, 6, 5), 0x167a42, 0x30b864, px, 1.38, pz),
            bakePart(
              new SphereGeometry(0.2, 6, 5),
              end > 0 ? 0xe44482 : 0xefa22a,
              0xffd6ea,
              px + c * (side > 0 ? 0.18 : -0.18),
              1.5,
              pz - s * (side > 0 ? 0.18 : -0.18),
            ),
          );
        }
      }
    }

    if (cobbleParts.length > 0) {
      const roadGeo = generateBoxUVs(mergeParts(cobbleParts), 3.6);
      this.worldGeos.push(roadGeo);
      const roadMat = applyPbrSurface(
        new MeshStandardMaterial({
          vertexColors: true,
          emissive: 0xffc857,
          emissiveIntensity: 0.04,
          roughness: 0.78,
          metalness: 0.06,
        }),
        'stoneMasonry',
        { bumpScale: 0.14, envMapIntensity: 0.62 },
      );
      this.roadMat = roadMat;
      this.worldMats.push(roadMat);
      const roadMesh = new Mesh(roadGeo, roadMat);
      roadMesh.renderOrder = 1;
      roadMesh.receiveShadow = true;
      this.worldGroup.add(roadMesh);
    }

    if (bridgeParts.length > 0) {
      const bGeo = generateBoxUVs(mergeParts(bridgeParts), 3.0);
      this.worldGeos.push(bGeo);
      const bMat = applyPbrSurface(
        new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.36,
          metalness: 0.12,
        }),
        'marble',
        { bumpScale: 0.14, envMapIntensity: 0.88 },
      );
      this.worldMats.push(bMat);
      const bridgeMesh = new Mesh(bGeo, bMat);
      bridgeMesh.castShadow = true;
      bridgeMesh.receiveShadow = true;
      this.worldGroup.add(bridgeMesh);
    }

    if (archStoneParts.length > 0) {
      const stoneGeo = generateBoxUVs(mergeParts(archStoneParts), 2.8);
      this.worldGeos.push(stoneGeo);
      const stoneMat = applyPbrSurface(
        new MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.8,
          metalness: 0.08,
        }),
        'stoneMasonry',
        { bumpScale: 0.24, envMapIntensity: 0.78 },
      );
      this.worldMats.push(stoneMat);
      const archMesh = new Mesh(stoneGeo, stoneMat);
      archMesh.castShadow = true;
      archMesh.receiveShadow = true;
      this.worldGroup.add(archMesh);
    }

    if (flowerParts.length > 0) {
      const flowerGeo = mergeParts(flowerParts);
      this.worldGeos.push(flowerGeo);
      const flowerMat = new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.52,
        metalness: 0.02,
        emissive: 0x3a1828,
        emissiveIntensity: 0.14,
      });
      this.worldMats.push(flowerMat);
      const flowerMesh = new Mesh(flowerGeo, flowerMat);
      flowerMesh.castShadow = true;
      flowerMesh.receiveShadow = true;
      this.worldGroup.add(flowerMesh);
    }

    if (lanternGemParts.length > 0) {
      const gemGeo = mergeParts(lanternGemParts);
      this.worldGeos.push(gemGeo);
      // Warm HDR-glowing golden fairy lanterns (0xfff2b0) catching dreamy UnrealBloomPass!
      const gemMat = new MeshStandardMaterial({
        color: 0xfff2b0,
        vertexColors: true,
        emissive: 0xffe27c,
        emissiveIntensity: 2.35,
        roughness: 0.14,
        metalness: 0.05,
      });
      this.worldMats.push(gemMat);
      this.worldGroup.add(new Mesh(gemGeo, gemMat));
    }

    return roadSegments;
  }

  // ---------------------------------------------------------------------------
  // Colossal landmarks and world wonders
  // ---------------------------------------------------------------------------

  private buildColossalLandmarks(landmarks: readonly WorldLandmark[], worldRadius: number): void {
    const monumentMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.4,
      metalness: 0.22,
    });
    const glowDetailMat = new MeshBasicMaterial({ vertexColors: true });
    const beaconGeo = new CylinderGeometry(0.75, 3.2, 86, 14, 1, true);
    this.worldGeos.push(beaconGeo);
    this.worldMats.push(monumentMat, glowDetailMat);

    for (let i = 0; i < landmarks.length; i++) {
      const lm = landmarks[i]!;
      const root = new Group();
      root.name = lm.id;
      root.position.set(lm.x, 0, lm.z);

      const detailGroup = new Group();
      const spinItems: Mesh[] = [];
      const bobItems: { readonly mesh: Mesh; readonly baseY: number; readonly phase: number }[] =
        [];
      const pulseRings: Mesh[] = [];
      const leafItems: LeafSwirlItem[] = [];
      const orbitPlanets: OrbitPlanetItem[] = [];
      const spotlightItems: WonderSpotlightItem[] = [];
      const swayItems: WonderSwayItem[] = [];
      const glideItems: WonderGlideItem[] = [];
      const animateVista: ((elapsed: number) => void)[] = [];
      const staticParts: BufferGeometry[] = [];

      switch (lm.kind) {
        case 'world_tree':
          this.populateWorldTree(
            root,
            staticParts,
            detailGroup,
            spinItems,
            bobItems,
            leafItems,
            glowDetailMat,
          );
          break;
        case 'rainbow_arch':
          this.populateRainbowArch(staticParts, detailGroup, spinItems, bobItems, glowDetailMat);
          break;
        case 'crystal_falls':
          this.populateCrystalFalls(staticParts, detailGroup, bobItems, pulseRings, glowDetailMat);
          break;
        case 'astral_observatory':
          this.populateAstralObservatory(
            staticParts,
            detailGroup,
            spinItems,
            orbitPlanets,
            monumentMat,
            glowDetailMat,
          );
          break;
        case 'moon_shrine':
          this.populateMoonShrine(
            root,
            staticParts,
            detailGroup,
            spinItems,
            bobItems,
            glowDetailMat,
          );
          break;
        case 'dragon_colosseum':
          this.populateDragonColosseum(
            staticParts,
            detailGroup,
            spinItems,
            pulseRings,
            glowDetailMat,
          );
          break;
        case 'aurora_palace':
        case 'skywater_isles':
        case 'moonlit_mushrooms':
          populateFantasyVista(lm.kind, {
            root,
            details: detailGroup,
            ground: staticParts,
            geometries: this.worldGeos,
            materials: this.worldMats,
            animate: animateVista,
          });
          break;
        case 'noel_village':
          populateNoelVillage({
            root,
            details: detailGroup,
            geometries: this.worldGeos,
            materials: this.worldMats,
            animate: animateVista,
            scale: worldRadius / 280,
          });
          break;
        case 'eiffel_tower':
        case 'great_pyramid':
        case 'great_wall':
        case 'taj_mahal':
        case 'roman_colosseum':
        case 'statue_of_liberty':
        case 'sydney_opera':
        case 'ha_long_bay':
          populateRealWorldWonder(lm.kind, {
            root,
            staticParts,
            detailGroup,
            spinItems,
            bobItems,
            pulseRings,
            spotlightItems,
            swayItems,
            glideItems,
            worldGeos: this.worldGeos,
            worldMats: this.worldMats,
            monumentMat,
            glowMat: glowDetailMat,
          });
          break;
      }

      if (staticParts.length > 0) {
        const monumentGeo = mergeParts(staticParts);
        this.worldGeos.push(monumentGeo);
        const monumentMesh = new Mesh(monumentGeo, monumentMat);
        monumentMesh.castShadow = true;
        monumentMesh.receiveShadow = true;
        root.add(monumentMesh);
      }
      root.add(detailGroup);

      // Ground sanctuary discovery rune ring
      const ringGeo = new RingGeometry(lm.radius - 0.6, lm.radius, 48);
      ringGeo.rotateX(-Math.PI / 2);
      this.worldGeos.push(ringGeo);
      const groundRingMat = new MeshBasicMaterial({
        color: lm.colorHex,
        transparent: true,
        opacity: 0.44,
        side: DoubleSide,
        depthWrite: false,
      });
      this.worldMats.push(groundRingMat);
      const groundRing = new Mesh(ringGeo, groundRingMat);
      groundRing.position.y = -0.45;
      root.add(groundRing);

      // Tall Sky-Beacon Beam (86u tall!)
      const beaconMat = new MeshBasicMaterial({
        color: lm.colorHex,
        transparent: true,
        opacity: 0.14,
        side: DoubleSide,
        depthWrite: false,
      });
      this.worldMats.push(beaconMat);
      const beaconBeam = new Mesh(beaconGeo, beaconMat);
      beaconBeam.position.y = 43;
      root.add(beaconBeam);

      this.worldGroup.add(root);
      this.landmarks.push({
        id: lm.id,
        x: lm.x,
        z: lm.z,
        radius: lm.radius,
        colorHex: lm.colorHex,
        root,
        detailGroup,
        spinItems,
        bobItems,
        pulseRings,
        leafItems,
        orbitPlanets,
        spotlightItems,
        swayItems,
        glideItems,
        animateVista,
        beaconBeam,
        beaconMat,
        groundRing,
        groundRingMat,
        discovered: false,
      });
    }
  }

  /**
   * Build a gently cupped curved alpha-tested botanical foliage card for colossal landmark trees
   * with spherical outward+upward canopy normals & interior AO (eliminating smooth ball canopies!).
   */
  private buildMonumentLeafCard(
    w: number,
    h: number,
    cupDepth: number,
    tx: number,
    ty: number,
    tz: number,
    rx: number,
    ry: number,
    rz: number,
    botHex: number,
    topHex: number,
    aoCenterX: number,
    aoCenterY: number,
    aoCenterZ: number,
    aoRadius: number,
  ): BufferGeometry {
    const raw = new PlaneGeometry(w, h, 2, 2);
    const pos = raw.attributes['position']!;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const ly = pos.getY(i);
      const nx = lx / Math.max(1e-4, w * 0.5);
      const ny = ly / Math.max(1e-4, h * 0.5);
      pos.setZ(i, (1 - 0.55 * nx * nx - 0.45 * ny * ny) * cupDepth);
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
    COL_BOTTOM.setHex(botHex);
    COL_TOP.setHex(topHex);
    const invAoR = 1 / Math.max(1, aoRadius);

    for (let i = 0; i < gPos.count; i++) {
      const px = gPos.getX(i);
      const py = gPos.getY(i);
      const pz = gPos.getZ(i);
      const dx = px - aoCenterX;
      const dy = py - aoCenterY;
      const dz = pz - aoCenterZ;
      POS_SCRATCH.set(dx, dy * 1.1 + aoRadius * 0.48, dz);
      if (POS_SCRATCH.lengthSq() < 1e-5) POS_SCRATCH.set(0, 1, 0);
      else POS_SCRATCH.normalize();
      normals[i * 3] = POS_SCRATCH.x;
      normals[i * 3 + 1] = POS_SCRATCH.y;
      normals[i * 3 + 2] = POS_SCRATCH.z;

      const dist = Math.hypot(dx, dy, dz) * invAoR;
      const hT = Math.max(0, Math.min(1, 0.5 + dy * invAoR * 0.55));
      const ao = 0.62 + 0.38 * Math.max(0, Math.min(1, dist * 0.85 + 0.14));
      COL_TMP.copy(COL_BOTTOM).lerp(COL_TOP, hT);
      colors[i * 3] = COL_TMP.r * ao;
      colors[i * 3 + 1] = COL_TMP.g * ao;
      colors[i * 3 + 2] = COL_TMP.b * ao;
    }
    geo.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    return geo;
  }

  private pushMonumentCanopyCluster(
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
    aoCenterX: number,
    aoCenterY: number,
    aoCenterZ: number,
    aoRadius: number,
    phase: number,
  ): void {
    const goldenAngle = 2.3999632;
    for (let i = 0; i < cardCount; i++) {
      const frac = (i + 0.5) / cardCount;
      const a = i * goldenAngle + phase;
      const ringR = Math.sqrt(frac) * radiusXZ;
      const elev = (1 - frac) * 0.82 - 0.18 + Math.sin(i * 1.9 + phase) * 0.18;
      const px = cx + Math.cos(a) * ringR;
      const py = cy + elev * radiusY;
      const pz = cz + Math.sin(a) * ringR;
      const pitch = i % 3 === 0 ? -Math.PI * 0.42 + frac * 0.22 : -0.46 - frac * 0.52;
      const yaw = -a + Math.PI * 0.5 + Math.sin(i * 2.5) * 0.32;
      const roll = Math.cos(i * 1.7 + phase) * 0.28;
      const sc = 0.86 + (1 - frac) * 0.28;
      out.push(
        this.buildMonumentLeafCard(
          cardW * sc,
          cardH * sc,
          cardW * 0.15,
          px,
          py,
          pz,
          pitch,
          yaw,
          roll,
          botHex,
          topHex,
          aoCenterX,
          aoCenterY,
          aoCenterZ,
          aoRadius,
        ),
      );
    }
  }

  /** 1. Đại Thụ Thế Giới Ngàn Năm (58u): textured bark trunk with golden sap veins, terraced roots, botanical leaf-card emerald & sakura blossom canopy & falling leaf-sparkles. */
  private populateWorldTree(
    root: Group,
    parts: BufferGeometry[],
    detailGroup: Group,
    spinItems: Mesh[],
    bobItems: { readonly mesh: Mesh; readonly baseY: number; readonly phase: number }[],
    leafItems: LeafSwirlItem[],
    glowMat: Material,
  ): void {
    const barkParts: BufferGeometry[] = [];
    const leafCards: BufferGeometry[] = [];
    const blossomCards: BufferGeometry[] = [];

    // 2-tier mossy stone rune sanctuary plinth + golden sap veins stay on monumentMat
    parts.push(
      bakePart(new CylinderGeometry(12.2, 13.5, 0.55, 16), 0x2f6845, 0x5ea868, 0, -0.22, 0),
      bakePart(new CylinderGeometry(8.8, 9.6, 0.55, 14), 0x3b7a52, 0x76bf78, 0, 0.3, 0),
      bakePart(new OctahedronGeometry(2.6, 0), 0xffd700, 0xffffff, 0, 57.5, 0),
    );

    // 8 walk-through gnarled bark buttress root arches
    for (let r = 0; r < 8; r++) {
      const a = (r / 8) * Math.PI * 2;
      barkParts.push(
        bakePart(
          new TorusGeometry(5.6, 0.85, 7, 16, Math.PI),
          0x4a2f1d,
          0x825735,
          Math.cos(a) * 5.6,
          0.1,
          Math.sin(a) * 5.6,
          0,
          -a,
          0,
        ),
      );
    }

    // Fluted colossal bark trunk (y = 0..38) + spiraling golden sap veins
    barkParts.push(
      bakePart(new CylinderGeometry(3.4, 5.4, 18, 12), 0x4b2f1d, 0x734a2d, 0, 9, 0),
      bakePart(
        new CylinderGeometry(2.5, 3.6, 20, 12),
        0x5c3a23,
        0x8a5e39,
        0.3,
        27,
        -0.2,
        0.04,
        0.3,
        -0.03,
      ),
    );
    for (let v = 0; v < 6; v++) {
      const a = (v / 6) * Math.PI * 2;
      barkParts.push(
        bakePart(
          new CylinderGeometry(0.45, 0.95, 22, 6),
          0x452b1a,
          0x734a2d,
          Math.cos(a) * 3.8,
          11,
          Math.sin(a) * 3.8,
        ),
      );
      parts.push(
        bakePart(
          new CylinderGeometry(0.18, 0.22, 24, 5),
          0xffc83d,
          0xfff6b8,
          Math.cos(a + 0.28) * 3.45,
          14,
          Math.sin(a + 0.28) * 3.45,
        ),
      );
    }

    // 7 Sweeping upper bark boughs + botanical alpha-tested leaf-card & blossom canopies (ZERO smooth balls!)
    for (let b = 0; b < 7; b++) {
      const a = (b / 7) * Math.PI * 2 + 0.2;
      const bx = Math.cos(a) * 9.5;
      const bz = Math.sin(a) * 9.5;
      const tierY = 30 + (b % 3) * 4.5;
      barkParts.push(
        bakePart(
          new CylinderGeometry(0.75, 1.65, 14, 7),
          0x5c3a23,
          0x8c603b,
          bx * 0.52,
          tierY - 4,
          bz * 0.52,
          Math.sin(a) * 0.62,
          0,
          -Math.cos(a) * 0.62,
        ),
      );
      this.pushMonumentCanopyCluster(
        leafCards,
        bx * 1.12,
        tierY + 2.4,
        bz * 1.12,
        6.2,
        3.6,
        7,
        10.5,
        9.4,
        0x1d6634,
        0x82cf58,
        0,
        42,
        0,
        18,
        b * 1.35,
      );
      this.pushMonumentCanopyCluster(
        blossomCards,
        bx * 1.42,
        tierY + 4.4,
        bz * 1.42,
        4.2,
        2.6,
        4,
        7.8,
        7.0,
        b % 2 === 0 ? 0xf5c0d8 : 0xf7dc92,
        b % 2 === 0 ? 0xffffff : 0xfff8cc,
        0,
        42,
        0,
        18,
        b * 2.1,
      );
    }

    // Upper terraced crown botanical leaf-card canopy soaring to 55u!
    for (let c = 0; c < 5; c++) {
      const a = (c / 5) * Math.PI * 2 + 0.5;
      this.pushMonumentCanopyCluster(
        leafCards,
        Math.cos(a) * 6.4,
        44.2 + (c % 2) * 3.0,
        Math.sin(a) * 6.4,
        5.5,
        3.2,
        5,
        9.8,
        8.6,
        0x22783c,
        0x98de62,
        0,
        44,
        0,
        18,
        c * 1.7,
      );
    }
    this.pushMonumentCanopyCluster(
      leafCards,
      0,
      50.5,
      0,
      7.2,
      4.2,
      8,
      11.2,
      9.8,
      0x2c8a44,
      0xb6eb70,
      0,
      46,
      0,
      18,
      0.8,
    );

    const propTex = getBiomePropTextures();
    const barkGeo = generateBoxUVs(mergeParts(barkParts), 3.4);
    const barkMat = applyPbrSurface(
      new MeshStandardMaterial({ vertexColors: true, roughness: 0.88, metalness: 0.02 }),
      'bark',
      { bumpScale: 0.26, envMapIntensity: 0.6 },
    );
    const canopyLeafGeo = mergeParts(leafCards);
    const canopyLeafMat = this.createWindFoliageMaterial('broadleaf', propTex.broadleafLeafMap);
    const blossomGeo = mergeParts(blossomCards);
    const blossomMat = this.createWindFoliageMaterial('sakura', propTex.sakuraBlossomMap);
    this.worldGeos.push(barkGeo, canopyLeafGeo, blossomGeo);
    this.worldMats.push(barkMat, canopyLeafMat, blossomMat);

    const barkMesh = new Mesh(barkGeo, barkMat);
    barkMesh.castShadow = true;
    barkMesh.receiveShadow = true;
    const leafMesh = new Mesh(canopyLeafGeo, canopyLeafMat);
    leafMesh.castShadow = true;
    leafMesh.receiveShadow = true;
    const blossomMesh = new Mesh(blossomGeo, blossomMat);
    blossomMesh.castShadow = true;
    blossomMesh.receiveShadow = true;
    root.add(barkMesh, leafMesh, blossomMesh);

    // Animated swaying spirit lanterns, 2 counter-rotating golden halos & 14 swirling falling golden leaf-sparkles!
    const lanternGeo = bakePart(new OctahedronGeometry(0.68, 0), 0x6ef29a, 0xfff5b0);
    const haloGeoA = bakePart(
      new TorusGeometry(12.2, 0.22, 6, 40),
      0x6ef29a,
      0xffe066,
      0,
      0,
      0,
      Math.PI / 2,
    );
    const haloGeoB = bakePart(
      new TorusGeometry(8.6, 0.18, 6, 36),
      0xff9de6,
      0xfff3b0,
      0,
      0,
      0,
      Math.PI / 2,
    );
    const leafGeo = bakePart(
      new OctahedronGeometry(0.38, 0),
      0xffd700,
      0xfff8b8,
      0,
      0,
      0,
      0,
      0,
      0,
      1.2,
      0.4,
      1.0,
    );
    this.worldGeos.push(lanternGeo, haloGeoA, haloGeoB, leafGeo);

    const haloA = new Mesh(haloGeoA, glowMat);
    haloA.position.y = 22.5;
    const haloB = new Mesh(haloGeoB, glowMat);
    haloB.position.y = 38.0;
    detailGroup.add(haloA, haloB);
    spinItems.push(haloA, haloB);

    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const m = new Mesh(lanternGeo, glowMat);
      const baseY = 9.5 + (i % 4) * 5.2;
      m.position.set(Math.cos(a) * 11.4, baseY, Math.sin(a) * 11.4);
      detailGroup.add(m);
      bobItems.push({ mesh: m, baseY, phase: i * 0.85 });
    }

    for (let i = 0; i < 14; i++) {
      const lf = new Mesh(leafGeo, glowMat);
      detailGroup.add(lf);
      leafItems.push({
        mesh: lf,
        radius: 8 + (i % 4) * 3.2,
        baseAngle: (i / 14) * Math.PI * 2,
        minY: 3.5,
        spanY: 38,
        speed: 0.08 + (i % 3) * 0.025,
        phase: i / 14,
      });
    }
  }

  /** 2. Cổng Cầu Vồng Ngân Hà (52u span, 46u tall): twin winged crystal guardian towers, double concentric 7-band rainbow arches & apex sun-star! */
  private populateRainbowArch(
    parts: BufferGeometry[],
    detailGroup: Group,
    spinItems: Mesh[],
    bobItems: { readonly mesh: Mesh; readonly baseY: number; readonly phase: number }[],
    glowMat: Material,
  ): void {
    // Twin Winged Crystal Guardian Towers at x = ±24 (52u total span!)
    for (const side of [-1, 1]) {
      const cx = side * 23.5;
      parts.push(
        bakePart(new CylinderGeometry(5.6, 6.4, 1.8, 12), 0xf4ecfc, 0xffffff, cx, 0.5, 0),
        bakePart(
          new IcosahedronGeometry(4.6, 1),
          0xe6daf8,
          0xffffff,
          cx,
          2.8,
          0,
          0,
          0,
          0,
          1.38,
          0.72,
          1.2,
        ),
        bakePart(new IcosahedronGeometry(3.4, 1), 0xf2eaff, 0xffffff, cx - side * 2.8, 2.2, 2.4),
        bakePart(new IcosahedronGeometry(3.4, 1), 0xf2eaff, 0xffffff, cx + side * 2.4, 2.3, -2.2),
        // Guardian Crystal Tower + Sweeping Crystal Wings soaring to 28u!
        bakePart(new CylinderGeometry(1.4, 2.1, 22, 8), 0xffe4a0, 0xffffff, cx, 12.0, 0),
        bakePart(new ConeGeometry(2.8, 7.5, 8), 0xff85d0, 0xfff8cc, cx, 26.2, 0),
        bakePart(
          new ConeGeometry(2.2, 13.5, 5),
          0x62f6ff,
          0xffffff,
          cx + side * 4.2,
          17.5,
          0,
          0,
          0,
          -side * 0.55,
        ),
        bakePart(
          new ConeGeometry(1.7, 10.5, 5),
          0xc792ff,
          0xffe8fa,
          cx + side * 3.4,
          13.5,
          0,
          0,
          0,
          -side * 0.72,
        ),
      );
    }

    const bands: readonly number[] = [
      0xff4d6d, 0xff9e3d, 0xffe66d, 0x52f296, 0x38e4ff, 0x6c8cff, 0xd972ff,
    ];
    // Inner 7-band crystalline rainbow arch (r = 17..20.6 -> y = 34u)
    for (let b = 0; b < bands.length; b++) {
      const r = 17.0 + b * 0.6;
      parts.push(
        bakePart(
          new TorusGeometry(r, 0.36, 8, 48, Math.PI),
          bands[b]!,
          0xffffff,
          0,
          2.5,
          0,
          0,
          0,
          0,
          1.0,
          1.52,
          1.0,
        ),
      );
    }
    // Outer concentric 7-band crystalline rainbow arch (r = 22.8..26.4 -> y = 43.5u!)
    for (let b = 0; b < bands.length; b++) {
      const r = 22.8 + b * 0.6;
      parts.push(
        bakePart(
          new TorusGeometry(r, 0.38, 8, 52, Math.PI),
          bands[b]!,
          0xfff8f0,
          0,
          3.0,
          0,
          0,
          0,
          0,
          1.0,
          1.54,
          1.0,
        ),
      );
    }

    // Radiant Apex Sun-Star Crystal (y = 46u) + spinning double prism rings + 10 prism shards
    const starCrestGeo = bakePart(new OctahedronGeometry(3.2, 0), 0xffd700, 0xffffff);
    const starRingGeo = bakePart(new TorusGeometry(5.2, 0.22, 6, 32), 0xff85d0, 0x7ef8ff);
    const shardGeo = bakePart(new OctahedronGeometry(0.82, 0), 0x7ef8ff, 0xff9ee6);
    this.worldGeos.push(starCrestGeo, starRingGeo, shardGeo);

    const crest = new Mesh(starCrestGeo, glowMat);
    crest.position.y = 46.2;
    const starRing = new Mesh(starRingGeo, glowMat);
    starRing.position.y = 46.2;
    detailGroup.add(crest, starRing);
    spinItems.push(crest, starRing);

    for (let i = 0; i < 10; i++) {
      const t = ((i + 0.5) / 10) * Math.PI;
      const m = new Mesh(shardGeo, glowMat);
      const baseY = 4.0 + Math.sin(t) * 29.0;
      m.position.set(Math.cos(t) * 19.5, baseY, (i % 2 === 0 ? 1 : -1) * 2.4);
      detailGroup.add(m);
      bobItems.push({ mesh: m, baseY, phase: i * 0.9 });
    }
  }

  /** 3. Thác Pha Lê Vĩnh Cửu (50u): 3 tiered floating diamond cliffs, 3 glowing cascading waterfalls, giant glowing lotus bloom & orbiting prism shards! */
  private populateCrystalFalls(
    parts: BufferGeometry[],
    detailGroup: Group,
    bobItems: { readonly mesh: Mesh; readonly baseY: number; readonly phase: number }[],
    pulseRings: Mesh[],
    glowMat: Material,
  ): void {
    // Turquoise sanctuary pool + marble rim
    parts.push(
      bakePart(new CylinderGeometry(13.2, 14.0, 0.5, 28), 0x1698bd, 0x62f8ff, 0, -0.22, 1.5),
      bakePart(new TorusGeometry(13.4, 0.65, 6, 36), 0x90d4e8, 0xffffff, 0, 0.08, 1.5, Math.PI / 2),
    );

    // Giant Glowing Multi-Petal 3D Lotus Bloom in the pool center!
    parts.push(
      bakePart(new CylinderGeometry(4.4, 4.4, 0.14, 14), 0x2ec4b6, 0x80ffdb, 0, 0.12, 3.2),
      bakePart(new SphereGeometry(1.45, 12, 10), 0xffd700, 0xfff8b8, 0, 1.4, 3.2),
    );
    for (let p = 0; p < 10; p++) {
      const a = (p / 10) * Math.PI * 2;
      const r = p % 2 === 0 ? 2.4 : 1.75;
      parts.push(
        bakePart(
          new ConeGeometry(1.05, 2.8, 6),
          0xff5ca8,
          0xffeef6,
          Math.cos(a) * r,
          1.35,
          3.2 + Math.sin(a) * r,
          Math.sin(a) * 0.65,
          0,
          -Math.cos(a) * 0.65,
        ),
      );
    }

    // 3 Tiered Floating Diamond Cliffs stepping up to y = 50u!
    parts.push(
      // Lower cliff (y = 0..24)
      bakePart(new ConeGeometry(8.5, 24, 8), 0x2a4580, 0x56cfe1, -5.2, 12, -5.8),
      bakePart(new ConeGeometry(7.8, 22, 8), 0x2a4580, 0x56cfe1, 5.5, 11, -5.2),
      // Mid levitating diamond cliff (y = 14..36)
      bakePart(new ConeGeometry(7.4, 14, 8), 0x3b4894, 0x72efdd, 0, 21, -7.2, Math.PI),
      bakePart(new CylinderGeometry(7.6, 6.8, 1.8, 8), 0x48bfe3, 0xe0fbfc, 0, 28.5, -7.2),
      // Upper floating diamond crown cliff soaring to y = 50u!
      bakePart(new ConeGeometry(5.2, 11, 7), 0x4e3fa8, 0x9ef9ff, 0, 36, -7.6, Math.PI),
      bakePart(new ConeGeometry(3.2, 15, 6), 0x00b4d8, 0xffffff, 0, 44.5, -7.6),
      bakePart(new ConeGeometry(2.1, 12, 6), 0x7209b7, 0xc77dff, -3.8, 41.0, -7.2, 0.1, 0, 0.24),
      bakePart(new ConeGeometry(2.1, 12, 6), 0x4cc9f0, 0xffffff, 3.8, 41.0, -7.2, 0.1, 0, -0.24),
    );

    // 3 Glowing Cascading Waterfalls + pulsing mist rings + 8 orbiting prism shards
    const fallMat = new MeshBasicMaterial({
      color: 0x62f8ff,
      transparent: true,
      opacity: 0.84,
      side: DoubleSide,
      depthWrite: false,
    });
    this.worldMats.push(fallMat);
    const fallCenterGeo = new CylinderGeometry(1.3, 2.6, 38, 12, 1, true);
    const fallSideGeo = new CylinderGeometry(0.95, 1.9, 25, 10, 1, true);
    const rippleGeo = bakePart(
      new TorusGeometry(3.4, 0.18, 6, 28),
      0x9ef9ff,
      0xffffff,
      0,
      0,
      0,
      Math.PI / 2,
    );
    const prismGeo = bakePart(new OctahedronGeometry(0.95, 0), 0x38f6ff, 0xf2c4ff);
    this.worldGeos.push(fallCenterGeo, fallSideGeo, rippleGeo, prismGeo);

    const fallC = new Mesh(fallCenterGeo, fallMat);
    fallC.position.set(0, 19, -3.5);
    const fallL = new Mesh(fallSideGeo, fallMat);
    fallL.position.set(-4.6, 12.5, -2.5);
    const fallR = new Mesh(fallSideGeo, fallMat);
    fallR.position.set(4.8, 12.5, -2.5);
    detailGroup.add(fallC, fallL, fallR);

    for (const [rx, rz] of [
      [0, -3.2],
      [-4.6, -2.2],
      [4.8, -2.2],
    ] as const) {
      const rip = new Mesh(rippleGeo, glowMat);
      rip.position.set(rx, 0.18, rz);
      detailGroup.add(rip);
      pulseRings.push(rip);
    }

    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const orb = new Mesh(prismGeo, glowMat);
      const baseY = 16 + (i % 4) * 7.5;
      orb.position.set(Math.cos(a) * 9.2, baseY, -4.5 + Math.sin(a) * 6.5);
      detailGroup.add(orb);
      bobItems.push({ mesh: orb, baseY, phase: i * 1.1 });
    }
  }

  /** 4. Đài Thiên Văn Tinh Tú (48u): 2-tier marble Pantheon colonnade, 5 counter-rotating golden astrolabe rings, 6 orbiting miniature planets & blazing star-core beam! */
  private populateAstralObservatory(
    parts: BufferGeometry[],
    detailGroup: Group,
    spinItems: Mesh[],
    orbitPlanets: OrbitPlanetItem[],
    monumentMat: Material,
    glowMat: Material,
  ): void {
    // Grand 2-Tier Marble Pantheon Colonnade (r = 13.4, height 18u)
    parts.push(
      bakePart(new CylinderGeometry(13.2, 14.2, 0.8, 20), 0x262866, 0xeae4f8, 0, -0.05, 0),
      bakePart(new CylinderGeometry(10.8, 11.4, 0.7, 20), 0x3b3e8f, 0xfff8eb, 0, 0.65, 0),
      bakePart(new TorusGeometry(11.0, 0.28, 6, 40), 0xffd700, 0xfff3b0, 0, 1.05, 0, Math.PI / 2),
      bakePart(new CylinderGeometry(1.5, 2.4, 18.5, 12), 0xd8d2ec, 0xffffff, 0, 9.5, 0),
      // Lower & upper Pantheon entablature rings
      bakePart(new TorusGeometry(11.0, 0.62, 8, 36), 0xeae4f8, 0xffd700, 0, 10.6, 0, Math.PI / 2),
      bakePart(new TorusGeometry(9.6, 0.52, 8, 36), 0xf6f0ff, 0xffe484, 0, 18.2, 0, Math.PI / 2),
      // Fixed grand meridian arch reaching 48u!
      bakePart(new TorusGeometry(15.2, 0.44, 8, 52), 0xd49b2a, 0xfff099, 0, 31.8, 0),
      bakePart(new OctahedronGeometry(1.9, 0), 0xffd700, 0xffffff, 0, 48.0, 0),
    );

    for (let c = 0; c < 12; c++) {
      const a = (c / 12) * Math.PI * 2;
      parts.push(
        bakePart(
          new CylinderGeometry(0.52, 0.62, 9.6, 8),
          0xdcd6f0,
          0xffffff,
          Math.cos(a) * 11.0,
          5.6,
          Math.sin(a) * 11.0,
        ),
        bakePart(
          new CylinderGeometry(0.42, 0.48, 7.2, 7),
          0xebe6f8,
          0xfff8e6,
          Math.cos(a + Math.PI / 12) * 9.6,
          14.4,
          Math.sin(a + Math.PI / 12) * 9.6,
        ),
      );
    }

    // 5 Counter-Rotating Golden & Cyan Celestial Astrolabe Rings + Blazing Star Core Beam!
    const ringSpecs: readonly { r: number; tube: number; c1: number; c2: number; tilt: number }[] =
      [
        { r: 13.4, tube: 0.34, c1: 0xffb703, c2: 0xfff3b0, tilt: 0 },
        { r: 11.4, tube: 0.3, c1: 0x38f6ff, c2: 0xd0faff, tilt: Math.PI / 3 },
        { r: 9.4, tube: 0.28, c1: 0xc792ff, c2: 0xffe885, tilt: -Math.PI / 4 },
        { r: 7.4, tube: 0.26, c1: 0xff85c0, c2: 0xfff3b0, tilt: Math.PI / 5 },
        { r: 5.5, tube: 0.24, c1: 0xffd700, c2: 0xffffff, tilt: -Math.PI / 3 },
      ];
    for (const rs of ringSpecs) {
      const rg = bakePart(new TorusGeometry(rs.r, rs.tube, 8, 40), rs.c1, rs.c2, 0, 0, 0, rs.tilt);
      this.worldGeos.push(rg);
      const m = new Mesh(rg, monumentMat);
      m.position.y = 31.8;
      detailGroup.add(m);
      spinItems.push(m);
    }

    const coreStarGeo = bakePart(new IcosahedronGeometry(2.8, 1), 0xffaa00, 0xffffff);
    const coreBeamGeo = new CylinderGeometry(0.55, 1.35, 44, 12, 1, true);
    const coreBeamMat = new MeshBasicMaterial({
      color: 0xffe985,
      transparent: true,
      opacity: 0.38,
      side: DoubleSide,
      depthWrite: false,
    });
    this.worldGeos.push(coreStarGeo, coreBeamGeo);
    this.worldMats.push(coreBeamMat);

    const core = new Mesh(coreStarGeo, glowMat);
    core.position.y = 31.8;
    const beam = new Mesh(coreBeamGeo, coreBeamMat);
    beam.position.y = 28.0;
    detailGroup.add(core, beam);
    spinItems.push(core);

    // 6 Orbiting Miniature Glowing Planets!
    const planetSpecs: readonly {
      r: number;
      size: number;
      hex: number;
      tilt: number;
      speed: number;
    }[] = [
      { r: 7.2, size: 0.72, hex: 0xff5c8a, tilt: 0.25, speed: 1.25 },
      { r: 9.2, size: 0.86, hex: 0x56f6ff, tilt: -0.32, speed: 0.96 },
      { r: 11.2, size: 0.95, hex: 0x6ef29a, tilt: 0.38, speed: 0.78 },
      { r: 13.0, size: 1.1, hex: 0xffd166, tilt: -0.22, speed: 0.62 },
      { r: 14.8, size: 0.9, hex: 0xc792ff, tilt: 0.42, speed: 0.5 },
      { r: 16.4, size: 0.82, hex: 0x9cfaff, tilt: -0.35, speed: 0.4 },
    ];
    for (let i = 0; i < planetSpecs.length; i++) {
      const ps = planetSpecs[i]!;
      const pGeo = bakePart(new SphereGeometry(ps.size, 12, 10), ps.hex, 0xffffff);
      this.worldGeos.push(pGeo);
      const pm = new Mesh(pGeo, glowMat);
      detailGroup.add(pm);
      orbitPlanets.push({
        mesh: pm,
        radius: ps.r,
        centerY: 31.8,
        tilt: ps.tilt,
        speed: ps.speed,
        phase: i * 1.15,
      });
    }
  }

  /** 5. Đền Cổ Ánh Trăng (45u): monumental triple crimson-gold Torii promenade, giant levitating crescent moon & twin Spirit Sakura trees! */
  private populateMoonShrine(
    root: Group,
    parts: BufferGeometry[],
    detailGroup: Group,
    spinItems: Mesh[],
    bobItems: { readonly mesh: Mesh; readonly baseY: number; readonly phase: number }[],
    glowMat: Material,
  ): void {
    parts.push(
      bakePart(new CylinderGeometry(12.2, 13.0, 0.6, 18), 0x392b58, 0xe0d0ff, 0, -0.2, 0),
      bakePart(new TorusGeometry(12.3, 0.26, 6, 40), 0xc792ff, 0xffffff, 0, 0.14, 0, Math.PI / 2),
    );

    // Monumental Triple Crimson-Gold Torii Promenade ascending to 35u!
    const gates: readonly { z: number; span: number; h: number }[] = [
      { z: 8.8, span: 6.2, h: 16.5 },
      { z: 0.6, span: 7.8, h: 24.5 },
      { z: -7.6, span: 9.8, h: 34.0 },
    ];
    for (const g of gates) {
      parts.push(
        bakePart(
          new CylinderGeometry(0.68, 0.86, g.h, 8),
          0x9e1220,
          0xff4d6d,
          -g.span,
          g.h * 0.5,
          g.z,
        ),
        bakePart(
          new CylinderGeometry(0.68, 0.86, g.h, 8),
          0x9e1220,
          0xff4d6d,
          g.span,
          g.h * 0.5,
          g.z,
        ),
        bakePart(new BoxGeometry(g.span * 2.65, 1.1, 1.4), 0xb81428, 0xffd166, 0, g.h + 0.4, g.z),
        bakePart(new BoxGeometry(g.span * 2.25, 0.72, 1.0), 0x9e1424, 0xff85a1, 0, g.h - 2.8, g.z),
        // Upturned golden kasagi eave tips
        bakePart(
          new BoxGeometry(2.6, 0.8, 1.2),
          0xffb703,
          0xfff5bd,
          -g.span * 1.38,
          g.h + 0.95,
          g.z,
          0,
          0,
          -0.32,
        ),
        bakePart(
          new BoxGeometry(2.6, 0.8, 1.2),
          0xffb703,
          0xfff5bd,
          g.span * 1.38,
          g.h + 0.95,
          g.z,
          0,
          0,
          0.32,
        ),
      );
    }

    // Twin Giant Spirit Sakura Trees (22u tall!) flanking the Torii promenade with airy botanical blossom cards
    const shrineSakuraCards: BufferGeometry[] = [];
    for (const side of [-1, 1]) {
      const sx = side * 12.2;
      parts.push(
        bakePart(new CylinderGeometry(0.65, 1.25, 13.5, 8), 0x4a2c40, 0x734663, sx, 6.5, -2.5),
      );
      this.pushMonumentCanopyCluster(
        shrineSakuraCards,
        sx,
        15.6,
        -2.5,
        5.2,
        3.2,
        10,
        7.8,
        6.8,
        0xf2b8d4,
        0xffffff,
        sx,
        15.5,
        -2.5,
        8.5,
        side > 0 ? 0.5 : 2.1,
      );
      this.pushMonumentCanopyCluster(
        shrineSakuraCards,
        sx - side * 2.8,
        18.2,
        -0.8,
        3.8,
        2.5,
        6,
        6.6,
        5.8,
        0xf7c8de,
        0xffffff,
        sx,
        15.5,
        -2.5,
        8.5,
        side > 0 ? 1.4 : 3.2,
      );
    }
    const shrineSakuraGeo = mergeParts(shrineSakuraCards);
    const shrineSakuraMat = this.createWindFoliageMaterial(
      'sakura',
      getBiomePropTextures().sakuraBlossomMap,
    );
    this.worldGeos.push(shrineSakuraGeo);
    this.worldMats.push(shrineSakuraMat);
    const shrineSakuraMesh = new Mesh(shrineSakuraGeo, shrineSakuraMat);
    shrineSakuraMesh.castShadow = true;
    shrineSakuraMesh.receiveShadow = true;
    root.add(shrineSakuraMesh);

    // Giant Levitating Luminous Crescent Moon (soaring to 45u!) + Pearl Orb + Lunar Halos
    const crescentGeo = bakePart(
      new TorusGeometry(5.6, 0.88, 10, 32, Math.PI * 1.35),
      0xffb703,
      0xfff9d6,
      0,
      0,
      0,
      0,
      0,
      Math.PI * 0.82,
    );
    const moonOrbGeo = bakePart(new SphereGeometry(3.0, 18, 14), 0xd8bbff, 0xffffff);
    const moonHaloGeo = bakePart(
      new TorusGeometry(6.2, 0.18, 6, 36),
      0xc792ff,
      0xffffff,
      0,
      0,
      0,
      Math.PI / 3,
    );
    this.worldGeos.push(crescentGeo, moonOrbGeo, moonHaloGeo);

    const crescent = new Mesh(crescentGeo, glowMat);
    crescent.position.set(0, 41.2, -7.6);
    detailGroup.add(crescent);
    bobItems.push({ mesh: crescent, baseY: 41.2, phase: 0.2 });

    const orb = new Mesh(moonOrbGeo, glowMat);
    orb.position.set(0, 29.0, -3.2);
    detailGroup.add(orb);
    bobItems.push({ mesh: orb, baseY: 29.0, phase: 1.4 });

    const halo = new Mesh(moonHaloGeo, glowMat);
    halo.position.set(0, 29.0, -3.2);
    detailGroup.add(halo);
    spinItems.push(halo);
  }

  /** 6. Đấu Trường Rồng Cổ Đại (46u): 2-tier golden-obsidian Colosseum, giant sculpted rearing golden Dragon Wings, 12 eternal flame braziers & floating rune halo! */
  private populateDragonColosseum(
    parts: BufferGeometry[],
    detailGroup: Group,
    spinItems: Mesh[],
    pulseRings: Mesh[],
    glowMat: Material,
  ): void {
    const arenaR = 13.0;
    parts.push(
      bakePart(
        new CylinderGeometry(arenaR + 1.4, arenaR + 2.0, 0.55, 24),
        0x3b2c3a,
        0xf2cc8f,
        0,
        -0.22,
        0,
      ),
      bakePart(
        new TorusGeometry(arenaR - 1.2, 0.28, 6, 40),
        0xff7043,
        0xffd166,
        0,
        0.1,
        0,
        Math.PI / 2,
      ),
      // Upper golden-obsidian gallery ring at y = 21.5u
      bakePart(new TorusGeometry(arenaR, 0.65, 8, 40), 0x2f2433, 0xffd166, 0, 21.2, 0, Math.PI / 2),
    );

    // 16-bay 2-tier golden-obsidian amphitheater colonnade (open cardinal triumphal gates!)
    for (let i = 0; i < 16; i++) {
      if (i % 4 === 0) continue;
      const a = (i / 16) * Math.PI * 2;
      const cx = Math.cos(a) * arenaR;
      const cz = Math.sin(a) * arenaR;
      parts.push(
        bakePart(new CylinderGeometry(0.62, 0.78, 12.0, 8), 0x2f2536, 0xd49a52, cx, 6.0, cz),
        bakePart(new CylinderGeometry(0.52, 0.62, 9.2, 7), 0x453447, 0xffd875, cx, 16.5, cz),
        bakePart(new BoxGeometry(3.2, 1.3, 1.5), 0x382a3d, 0xffe08a, cx, 12.2, cz, 0, -a, 0),
      );
    }

    // Giant Sculpted Rearing Golden Dragon Wings & Triumphal Dragon Arch soaring to y = 46u!
    parts.push(
      bakePart(
        new CylinderGeometry(1.8, 2.5, 25, 8),
        0x332238,
        0xffb703,
        -5.6,
        12.5,
        -arenaR + 0.6,
      ),
      bakePart(new CylinderGeometry(1.8, 2.5, 25, 8), 0x332238, 0xffb703, 5.6, 12.5, -arenaR + 0.6),
      bakePart(
        new TorusGeometry(5.6, 0.85, 8, 28, Math.PI),
        0xd96b27,
        0xffe885,
        0,
        25.0,
        -arenaR + 0.6,
      ),
      // Massive sweeping multi-feather golden Dragon Wings reaching 46u!
      bakePart(
        new ConeGeometry(4.4, 21.5, 5),
        0xd95d24,
        0xfff2a8,
        -11.8,
        35.5,
        -arenaR + 0.6,
        0,
        0,
        0.48,
      ),
      bakePart(
        new ConeGeometry(4.4, 21.5, 5),
        0xd95d24,
        0xfff2a8,
        11.8,
        35.5,
        -arenaR + 0.6,
        0,
        0,
        -0.48,
      ),
      bakePart(
        new ConeGeometry(3.2, 16.0, 5),
        0xb84318,
        0xffd166,
        -14.8,
        28.5,
        -arenaR + 0.6,
        0,
        0,
        0.82,
      ),
      bakePart(
        new ConeGeometry(3.2, 16.0, 5),
        0xb84318,
        0xffd166,
        14.8,
        28.5,
        -arenaR + 0.6,
        0,
        0,
        -0.82,
      ),
      // Dragon Crest Crown Orb
      bakePart(new OctahedronGeometry(2.6, 0), 0xff4500, 0xfff3a0, 0, 38.5, -arenaR + 0.6),
    );

    // 12 Roaring Eternal Flame Braziers + Floating Spinning Golden Dragon Rune Halo
    const flameGeo = bakePart(new ConeGeometry(1.05, 3.6, 7), 0xff4500, 0xfff599);
    const haloGeo = bakePart(
      new TorusGeometry(8.2, 0.24, 6, 36),
      0xff7043,
      0xffe885,
      0,
      0,
      0,
      Math.PI / 2,
    );
    this.worldGeos.push(flameGeo, haloGeo);

    for (let b = 0; b < 12; b++) {
      const a = (b / 12) * Math.PI * 2 + Math.PI / 24;
      const bx = Math.cos(a) * arenaR;
      const bz = Math.sin(a) * arenaR;
      parts.push(
        bakePart(new CylinderGeometry(1.05, 0.55, 1.4, 8), 0x3b2836, 0xe8b954, bx, 22.4, bz),
      );
      const flame = new Mesh(flameGeo, glowMat);
      flame.position.set(bx, 24.8, bz);
      detailGroup.add(flame);
      pulseRings.push(flame);
    }

    const halo = new Mesh(haloGeo, glowMat);
    halo.position.y = 32.5;
    detailGroup.add(halo);
    spinItems.push(halo);
  }

  // ---------------------------------------------------------------------------
  // 6. Photorealistic 2-Layer Botanical Ecosystem (~2,700+ GPU-Instanced Props + Wind Sway)
  // ---------------------------------------------------------------------------

  private createWindFoliageMaterial(
    kind: FoliageTextureKind,
    map: ReturnType<typeof getBiomePropTextures>['broadleafLeafMap'],
  ): MeshStandardMaterial {
    // Subtle translucent sunlit subsurface bounce prevents muddy olive-brown canopy undersides
    const sssEmissive =
      kind === 'sakura'
        ? 0x3b182c
        : kind === 'snowPine'
          ? 0x162b3d
          : kind === 'palm'
            ? 0x163822
            : 0x14331b;
    const mat = new MeshStandardMaterial({
      vertexColors: true,
      map,
      alphaTest: 0.42,
      transparent: false,
      side: DoubleSide,
      roughness: kind === 'snowPine' ? 0.5 : 0.62,
      metalness: 0.0,
      envMapIntensity: 0.88,
      emissive: sssEmissive,
      emissiveIntensity: 0.14,
    });

    const windAmp =
      kind === 'palm' ? 0.24 : kind === 'sakura' ? 0.18 : kind === 'grassFern' ? 0.14 : 0.13;
    const windMinY =
      kind === 'grassFern' ? -0.52 : kind === 'palm' ? 6.2 : kind === 'sakura' ? 3.4 : 2.6;
    const windSpanY = kind === 'grassFern' ? 1.6 : kind === 'palm' ? 6.0 : 9.2;
    const windTimeUniform = this.windUniform;

    mat.customProgramCacheKey = () => `botanical-wind-${kind}`;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uWindTime'] = windTimeUniform;
      shader.uniforms['uWindAmp'] = { value: windAmp };
      shader.uniforms['uWindMinY'] = { value: windMinY };
      shader.uniforms['uWindSpanY'] = { value: windSpanY };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uWindTime;
uniform float uWindAmp;
uniform float uWindMinY;
uniform float uWindSpanY;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
{
  vec3 windSeedPos = vec3(0.0);
  #ifdef USE_INSTANCING
    windSeedPos = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #endif
  float windH = clamp((transformed.y - uWindMinY) / uWindSpanY, 0.0, 1.0);
  windH = windH * windH;
  float windPhase = uWindTime * 1.52 + windSeedPos.x * 0.085 + windSeedPos.z * 0.068;
  float windGust = sin(windPhase + transformed.y * 0.34) + 0.4 * cos(windPhase * 1.85 + transformed.x * 0.55);
  transformed.x += windGust * uWindAmp * windH;
  transformed.z += cos(windPhase * 0.88 - transformed.z * 0.38) * (uWindAmp * 0.65) * windH;
}`,
        );
    };

    return mat;
  }

  private buildBiomeEcosystem(
    worldRadius: number,
    shelters: readonly ShelterHouse[],
    landmarks: readonly WorldLandmark[],
    roadSegments: readonly Segment2D[],
    riverSegments: readonly Segment2D[],
    lakes: readonly LakeCircle2D[],
    decorationSites: readonly Vec2[],
    outdoorSites: readonly OutdoorActivitySite[],
  ): void {
    const archetypes: readonly BiomePropArchetype[] = buildBiomePropArchetypes();
    const waterCourseViews = outdoorSites
      .filter((site) => site.regionId === 'mermaid_lagoon')
      .map((site) => {
        const points = [site.start, ...site.checkpoints];
        const xs = points.map((point) => point.x);
        const zs = points.map((point) => point.z);
        // Give palm canopies clearance on the south side, where the camera follows the player.
        return {
          minX: Math.min(...xs) - 11,
          maxX: Math.max(...xs) + 11,
          minZ: Math.min(...zs) - 8,
          maxZ: Math.max(...zs) + 23,
        };
      });
    const playgroundSegments: Segment2D[] = [];
    for (const site of outdoorSites) {
      if (!site.princessPlayground) continue;
      const pts = [site.start, ...site.checkpoints];
      for (let i = 1; i < pts.length; i++) {
        playgroundSegments.push({
          ax: pts[i - 1]!.x,
          az: pts[i - 1]!.z,
          bx: pts[i]!.x,
          bz: pts[i]!.z,
        });
      }
    }
    const propTex = getBiomePropTextures();
    const kindToIdx = new Map<BiomePropKind, number>();
    const buckets: {
      x: number;
      z: number;
      rotY: number;
      sx: number;
      sy: number;
      sz: number;
      tint: number;
    }[][] = [];
    for (let i = 0; i < archetypes.length; i++) {
      const arch = archetypes[i]!;
      if (arch.solidGeo) this.worldGeos.push(arch.solidGeo);
      if (arch.foliageGeo) this.worldGeos.push(arch.foliageGeo);
      kindToIdx.set(arch.kind, i);
      buckets.push([]);
    }

    const barkMat = new MeshStandardMaterial({
      vertexColors: true,
      map: propTex.barkMap,
      bumpMap: propTex.barkBumpMap,
      bumpScale: 0.24,
      roughness: 0.88,
      metalness: 0.02,
    });
    const rockMat = new MeshStandardMaterial({
      vertexColors: true,
      map: propTex.rockMap,
      bumpMap: propTex.rockBumpMap,
      bumpScale: 0.26,
      roughness: 0.86,
      metalness: 0.04,
    });
    const crystalPropMat = new MeshStandardMaterial({
      vertexColors: true,
      map: propTex.rockMap,
      bumpMap: propTex.rockBumpMap,
      bumpScale: 0.16,
      roughness: 0.24,
      metalness: 0.16,
      envMapIntensity: 1.25,
      emissive: SKY_THEMES[this.currentTheme].horizonHex,
      emissiveIntensity: 0.08,
    });
    this.crystalPropMat = crystalPropMat;

    const foliageMats: Record<FoliageTextureKind, MeshStandardMaterial> = {
      broadleaf: this.createWindFoliageMaterial('broadleaf', propTex.broadleafLeafMap),
      pine: this.createWindFoliageMaterial('pine', propTex.pineNeedleMap),
      snowPine: this.createWindFoliageMaterial('snowPine', propTex.snowPineNeedleMap),
      sakura: this.createWindFoliageMaterial('sakura', propTex.sakuraBlossomMap),
      palm: this.createWindFoliageMaterial('palm', propTex.palmFrondMap),
      grassFern: this.createWindFoliageMaterial('grassFern', propTex.grassFernMap),
    };

    this.worldMats.push(
      barkMat,
      rockMat,
      crystalPropMat,
      foliageMats.broadleaf,
      foliageMats.pine,
      foliageMats.snowPine,
      foliageMats.sakura,
      foliageMats.palm,
      foliageMats.grassFern,
    );

    // Spatial hash grid for O(1) prop-to-prop clearance checks
    const cellSize = 8;
    const gridDim = Math.max(8, Math.ceil((worldRadius * 2) / cellSize) + 2);
    const gridOrigin = -worldRadius - cellSize;
    const spatialCells: number[][] = Array.from({ length: gridDim * gridDim }, () => []);
    const placed: { x: number; z: number; r: number }[] = [];
    const hillocks: { x: number; z: number; r: number }[] = [];

    const rng = createSeededRng(0x9e3779b9);
    const margin = Math.max(18, worldRadius - 7);
    const hillockMargin = Math.max(20, worldRadius - 14);
    const areaRatio = Math.min(1.25, Math.max(0.08, (worldRadius / 280) * (worldRadius / 280)));

    const cellCoord = (v: number): number =>
      Math.max(0, Math.min(gridDim - 1, Math.floor((v - gridOrigin) / cellSize)));

    const isClearZone = (
      x: number,
      z: number,
      bound: number,
      minCenterDist: number,
      shelterPad: number,
      landmarkPad: number,
      roadPad: number,
      riverPad: number,
      lakePad: number,
    ): boolean => {
      if (Math.abs(x) > bound || Math.abs(z) > bound) return false;
      if (x * x + z * z < minCenterDist * minCenterDist) return false;
      for (const site of decorationSites) {
        const dx = x - site.x;
        const dz = z - site.z;
        if (dx * dx + dz * dz < 3.5 ** 2) return false;
        // The main camera approaches from the south. Keep tall foliage clear in front.
        if (landmarkPad >= 9 && Math.abs(dx) < 5 && dz > 0 && dz < 11) return false;
      }
      // Keep princess playground clearings ("vùng đất trống") bright, flat, and free of trees/rocks!
      const playgroundPadSq = (landmarkPad >= 9 ? 13.5 : 9.5) ** 2;
      for (let i = 0; i < playgroundSegments.length; i++) {
        if (distSqPointToSeg2D(x, z, playgroundSegments[i]!) < playgroundPadSq) return false;
      }
      // Keep Fairy Realm (center 205, 205, radius 70) clear of generic biome trees/hillocks so custom bell-flowers, moonstones & waterfalls shine unobstructed!
      const frScale = worldRadius / 280;
      const fdx = x - 205 * frScale;
      const fdz = z - 205 * frScale;
      const fairyClearR = (shelterPad >= 7 ? 68 : 26) * frScale;
      if (fdx * fdx + fdz * fdz < fairyClearR * fairyClearR) return false;

      for (let i = 0; i < shelters.length; i++) {
        const s = shelters[i]!;
        const pad = s.radius + shelterPad;
        const dx = x - s.x;
        const dz = z - s.z;
        if (dx * dx + dz * dz < pad * pad) return false;
        // Keep a wide southern (+Z) camera approach vista completely clear of tall hero/mid trees in front of every Sanctuary Castle
        if (
          shelterPad >= 7 &&
          Math.abs(dx) < Math.max(s.radius + 10, 18) &&
          dz > 0 &&
          dz < Math.max(s.radius + 44, 52)
        ) {
          return false;
        }
      }
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i]!;
        const pad = lm.radius + landmarkPad;
        const dx = x - lm.x;
        const dz = z - lm.z;
        if (dx * dx + dz * dz < pad * pad) return false;
        // Keep a wide southern (+Z) camera approach vista completely clear of tall hero/mid trees in front of EVERY Landmark & World Wonder!
        if (
          landmarkPad >= 9 &&
          Math.abs(dx) < Math.max(lm.radius + 12, 22) &&
          dz > 0 &&
          dz < Math.max(lm.radius + 48, 56)
        ) {
          return false;
        }
      }
      for (let i = 0; i < lakes.length; i++) {
        const lk = lakes[i]!;
        const pad = lk.r + lakePad;
        const dx = x - lk.x;
        const dz = z - lk.z;
        if (dx * dx + dz * dz < pad * pad) return false;
      }
      const roadPadSq = roadPad * roadPad;
      for (let i = 0; i < roadSegments.length; i++) {
        if (distSqPointToSeg2D(x, z, roadSegments[i]!) < roadPadSq) return false;
      }
      const riverPadSq = riverPad * riverPad;
      for (let i = 0; i < riverSegments.length; i++) {
        if (distSqPointToSeg2D(x, z, riverSegments[i]!) < riverPadSq) return false;
      }
      return true;
    };

    const hasPlacedConflict = (x: number, z: number, minGap: number): boolean => {
      const cx = cellCoord(x);
      const cz = cellCoord(z);
      const searchCells = Math.max(1, Math.ceil((minGap + 5) / cellSize));
      const x0 = Math.max(0, cx - searchCells);
      const x1 = Math.min(gridDim - 1, cx + searchCells);
      const z0 = Math.max(0, cz - searchCells);
      const z1 = Math.min(gridDim - 1, cz + searchCells);

      for (let gz = z0; gz <= z1; gz++) {
        const rowOff = gz * gridDim;
        for (let gx = x0; gx <= x1; gx++) {
          const list = spatialCells[rowOff + gx]!;
          for (let k = 0; k < list.length; k++) {
            const p = placed[list[k]!]!;
            const gap = Math.max(minGap, p.r);
            const dx = x - p.x;
            const dz = z - p.z;
            if (dx * dx + dz * dz < gap * gap) return true;
          }
        }
      }
      return false;
    };

    const insideHillockCore = (x: number, z: number, factor: number): boolean => {
      for (let i = 0; i < hillocks.length; i++) {
        const h = hillocks[i]!;
        const pad = h.r * factor;
        const dx = x - h.x;
        const dz = z - h.z;
        if (dx * dx + dz * dz < pad * pad) return true;
      }
      return false;
    };

    const pushProp = (
      x: number,
      z: number,
      kind: BiomePropKind,
      sx: number,
      sy: number,
      sz: number,
      minGap: number,
      tint: number,
      recordPlacement = true,
    ): void => {
      if (recordPlacement) {
        const idx = placed.length;
        placed.push({ x, z, r: minGap });
        spatialCells[cellCoord(z) * gridDim + cellCoord(x)]!.push(idx);
      }
      const bucketIdx = kindToIdx.get(kind)!;
      buckets[bucketIdx]!.push({
        x,
        z,
        rotY: rng.next() * Math.PI * 2,
        sx,
        sy,
        sz,
        tint,
      });
    };

    // -------------------------------------------------------------------------
    // Layer A: ~36–48 Scenic Outer Rolling Hillocks (radius 6..12u, height 1.8..4.5u)
    // -------------------------------------------------------------------------
    const targetHillocks = Math.max(6, Math.round(44 * areaRatio));
    let hillockAttempts = 0;
    while (hillocks.length < targetHillocks && hillockAttempts < 1400) {
      hillockAttempts++;
      const x = (rng.next() * 2 - 1) * hillockMargin;
      const z = (rng.next() * 2 - 1) * hillockMargin;
      if (!isClearZone(x, z, hillockMargin, 58, 22, 22, 14, 14, 14)) continue;

      const sx = 1.35 + rng.next() * 1.25; // ~6.1..11.7u radius
      const sz = 1.32 + rng.next() * 1.22;
      const sy = 0.92 + rng.next() * 1.28; // ~1.84..4.4u height
      const effR = Math.max(sx, sz) * 4.5;
      if (decorationSites.some((site) => Math.hypot(x - site.x, z - site.z) < effR + 3.5)) {
        continue;
      }
      if (
        playgroundSegments.some(
          (seg) => distSqPointToSeg2D(x, z, seg) < (effR + 10.5) * (effR + 10.5),
        )
      ) {
        continue;
      }

      let overlapsHill = false;
      for (let i = 0; i < hillocks.length; i++) {
        const h = hillocks[i]!;
        const gap = effR + h.r + 5;
        const dx = x - h.x;
        const dz = z - h.z;
        if (dx * dx + dz * dz < gap * gap) {
          overlapsHill = true;
          break;
        }
      }
      if (overlapsHill) continue;

      hillocks.push({ x, z, r: effR });
      const regionId = getRegionAt({ x, z }, worldRadius).id;
      pushProp(
        x,
        z,
        'rolling_hillock',
        sx,
        sy,
        sz,
        effR * 0.55,
        this.hillockTintForRegion(regionId, rng),
        false,
      );
    }

    // -------------------------------------------------------------------------
    // Helpers for Layer B / C / D placement
    // -------------------------------------------------------------------------
    const tryPlaceProp = (
      x: number,
      z: number,
      kind: BiomePropKind,
      scale: number,
      minGap: number,
      tint: number,
      avoidHillockFactor = 0.72,
      riverPad = 5.0,
      lakePad = 2.6,
    ): boolean => {
      if (
        kind === 'coconut_palm' &&
        waterCourseViews.some(
          ({ minX, maxX, minZ, maxZ }) => x > minX && x < maxX && z > minZ && z < maxZ,
        )
      ) {
        return false;
      }
      const lmPad = minGap >= 1.9 ? 10 : 8;
      if (!isClearZone(x, z, margin, 26, 10, lmPad, 5.5, riverPad, lakePad)) return false;
      if (avoidHillockFactor > 0 && insideHillockCore(x, z, avoidHillockFactor)) return false;
      if (hasPlacedConflict(x, z, minGap)) return false;
      pushProp(x, z, kind, scale, scale, scale, minGap, tint, true);
      return true;
    };

    const targetHeroes = Math.round(520 * areaRatio);
    const targetMid = Math.round(560 * areaRatio);
    const targetReeds = Math.round(280 * areaRatio);
    const targetGround = Math.round(1340 * areaRatio);

    let heroCount = 0;
    let midCount = 0;
    let reedCount = 0;
    let groundCount = 0;

    // -------------------------------------------------------------------------
    // Layer B + C + Grove-Skirt Layer D: Seeded Organic Biome Groves & Roadside Vistas
    // -------------------------------------------------------------------------
    const groveCenters: { x: number; z: number }[] = [];
    const desiredGroves = Math.max(18, Math.round(115 * areaRatio));
    let groveAttempts = 0;

    // Seed dedicated inner Royal Citadel & Crystal Sanctum groves first so smaller regions stay lush
    const citadelTarget = Math.max(2, Math.round(10 * areaRatio));
    const crystalTarget = Math.max(3, Math.round(14 * areaRatio));
    let citadelSeeded = 0;
    let crystalSeeded = 0;

    while (groveCenters.length < desiredGroves && groveAttempts < 2400) {
      groveAttempts++;
      let gx: number;
      let gz: number;

      if (citadelSeeded < citadelTarget) {
        const a = rng.next() * Math.PI * 2;
        const r = 29 + rng.next() * 29;
        gx = Math.cos(a) * r;
        gz = Math.sin(a) * r;
      } else if (crystalSeeded < crystalTarget) {
        if (rng.next() < 0.52) {
          // East Crystal corridor (x > 44, -18 <= z < 38)
          gx = (46 + rng.next() * 215) * (worldRadius / 280);
          gz = (-17 + rng.next() * 53) * (worldRadius / 280);
        } else {
          // South Crystal corridor (|x| <= 38, z >= 64)
          gx = (-36 + rng.next() * 72) * (worldRadius / 280);
          gz = (66 + rng.next() * 195) * (worldRadius / 280);
        }
      } else if (roadSegments.length > 0 && rng.next() < 0.34) {
        // Scenic roadside vistas (offset 9.5..22u from Royal Avenues)
        const seg = roadSegments[Math.floor(rng.next() * roadSegments.length)]!;
        const side = rng.next() < 0.5 ? 1 : -1;
        const rdx = seg.bx - seg.ax;
        const rdz = seg.bz - seg.az;
        const rlen = Math.hypot(rdx, rdz) || 1;
        const off = 9.5 + rng.next() * 12.5;
        gx = (seg.ax + seg.bx) * 0.5 + (-rdz / rlen) * side * off;
        gz = (seg.az + seg.bz) * 0.5 + (rdx / rlen) * side * off;
      } else {
        gx = (rng.next() * 2 - 1) * (margin - 8);
        gz = (rng.next() * 2 - 1) * (margin - 8);
      }

      if (!isClearZone(gx, gz, margin - 4, 27, 10.5, 10.5, 6.0, 5.5, 3.0)) continue;
      if (insideHillockCore(gx, gz, 0.78)) continue;

      let tooCloseGrove = false;
      for (let i = 0; i < groveCenters.length; i++) {
        const g = groveCenters[i]!;
        const dx = gx - g.x;
        const dz = gz - g.z;
        if (dx * dx + dz * dz < 14 * 14) {
          tooCloseGrove = true;
          break;
        }
      }
      if (tooCloseGrove) continue;

      groveCenters.push({ x: gx, z: gz });
      const regId = getRegionAt({ x: gx, z: gz }, worldRadius).id;
      if (regId === 'royal_citadel') citadelSeeded++;
      if (regId === 'crystal_sanctum') crystalSeeded++;
    }

    // Populate each organic grove with layered Hero Trees (B), Mid-Story Flora (C), and Understory Tufts (D)
    for (let gi = 0; gi < groveCenters.length; gi++) {
      const g = groveCenters[gi]!;
      const regId = getRegionAt({ x: g.x, z: g.z }, worldRadius).id;

      // Layer B: 3–5 Towering Biome Hero Trees / Palms / Glaciers / Monoliths
      const groveHeroes = 3 + Math.floor(rng.next() * 3);
      for (let h = 0; h < groveHeroes && heroCount < targetHeroes; h++) {
        const a = rng.next() * Math.PI * 2;
        const dist = h === 0 ? 0 : 4.2 + rng.next() * 7.2;
        const px = g.x + Math.cos(a) * dist;
        const pz = g.z + Math.sin(a) * dist;
        const pReg = getRegionAt({ x: px, z: pz }, worldRadius).id;
        const kind = this.pickHeroProp(pReg, rng);
        const sc = 0.85 + rng.next() * 0.52;
        const tint = this.heroColorTempTint(pReg, rng);
        if (tryPlaceProp(px, pz, kind, sc, 4.1, tint, 0.74)) {
          heroCount++;
        }
      }

      // Layer C: 4–6 Mid-Story Companion Flora (bamboo, ferns, Toro lanterns, coral, boulders, snow crags)
      const groveMids = 4 + Math.floor(rng.next() * 3);
      for (let m = 0; m < groveMids && midCount < targetMid; m++) {
        const a = (m / groveMids) * Math.PI * 2 + rng.next() * 0.75;
        const dist = 4.6 + rng.next() * 10.5;
        const px = g.x + Math.cos(a) * dist;
        const pz = g.z + Math.sin(a) * dist;
        const pReg = getRegionAt({ x: px, z: pz }, worldRadius).id;
        const spec = this.pickMidProp(pReg, rng);
        if (tryPlaceProp(px, pz, spec.kind, spec.scale, spec.gap, spec.tint, 0.85)) {
          midCount++;
        }
      }

      // Layer D (grove skirt): 5–8 Low Ground-Cover Tufts framing the grove
      const groveTufts = 5 + Math.floor(rng.next() * 4);
      for (let f = 0; f < groveTufts && groundCount < targetGround; f++) {
        const a = rng.next() * Math.PI * 2;
        const dist = 3.2 + rng.next() * 13.0;
        const px = g.x + Math.cos(a) * dist;
        const pz = g.z + Math.sin(a) * dist;
        const pReg = getRegionAt({ x: px, z: pz }, worldRadius).id;
        const spec = this.pickGroundProp(pReg, rng);
        if (tryPlaceProp(px, pz, spec.kind, spec.scale, 1.45, spec.tint, 0.45)) {
          groundCount++;
        }
      }

      // Extra roadside Japanese Toro stone lanterns in Blossom Valley
      if (regId === 'blossom_valley' && midCount < targetMid && rng.next() < 0.45) {
        const lx = g.x + (rng.next() - 0.5) * 8;
        const lz = g.z + (rng.next() - 0.5) * 8;
        if (tryPlaceProp(lx, lz, 'stone_lantern', 0.88 + rng.next() * 0.25, 2.5, 0xffffff, 0.8)) {
          midCount++;
        }
      }
    }

    // Fallback scatter passes to ensure Layer B & Layer C reach exact target density
    let fillAttempts = 0;
    while (heroCount < targetHeroes && fillAttempts < 2400) {
      fillAttempts++;
      const x = (rng.next() * 2 - 1) * margin;
      const z = (rng.next() * 2 - 1) * margin;
      const pReg = getRegionAt({ x, z }, worldRadius).id;
      const kind = this.pickHeroProp(pReg, rng);
      const sc = 0.82 + rng.next() * 0.52;
      if (tryPlaceProp(x, z, kind, sc, 4.0, this.heroColorTempTint(pReg, rng), 0.74)) {
        heroCount++;
      }
    }

    fillAttempts = 0;
    while (midCount < targetMid && fillAttempts < 2400) {
      fillAttempts++;
      const x = (rng.next() * 2 - 1) * margin;
      const z = (rng.next() * 2 - 1) * margin;
      const pReg = getRegionAt({ x, z }, worldRadius).id;
      const spec = this.pickMidProp(pReg, rng);
      if (tryPlaceProp(x, z, spec.kind, spec.scale, spec.gap, spec.tint, 0.85)) {
        midCount++;
      }
    }

    // -------------------------------------------------------------------------
    // Layer D1: Riverbank Cattail Reed Tufts & River Stones (offset 4.2..7.5u along banks!)
    // -------------------------------------------------------------------------
    let reedAttempts = 0;
    while (reedCount < targetReeds && reedAttempts < 2200 && riverSegments.length > 0) {
      reedAttempts++;
      const seg = riverSegments[Math.floor(rng.next() * riverSegments.length)]!;
      const t = rng.next();
      const bx = seg.ax + (seg.bx - seg.ax) * t;
      const bz = seg.az + (seg.bz - seg.az) * t;
      const rdx = seg.bx - seg.ax;
      const rdz = seg.bz - seg.az;
      const rlen = Math.hypot(rdx, rdz) || 1;
      const side = rng.next() < 0.5 ? 1 : -1;
      const off = 4.2 + rng.next() * 3.3; // strictly 4.2..7.5u on banks!
      const px = bx + (-rdz / rlen) * side * off;
      const pz = bz + (rdx / rlen) * side * off;

      const pReg = getRegionAt({ x: px, z: pz }, worldRadius).id;
      const isRiverRock = rng.next() < 0.16;
      const kind: BiomePropKind = isRiverRock ? 'rock_outcrop' : 'river_reed_tuft';
      const sc = isRiverRock ? 0.34 + rng.next() * 0.2 : 0.74 + rng.next() * 0.38; // 1.48..2.24u tall
      const tint = isRiverRock
        ? this.rockTintForRegion(pReg, rng)
        : this.reedTintForRegion(pReg, rng);

      if (tryPlaceProp(px, pz, kind, sc, 1.35, tint, 0.4, 4.15, 1.1)) {
        reedCount++;
      }
    }

    // Also ring the 2 Crystal Lakes with scenic cattail reeds
    for (let li = 0; li < lakes.length && reedCount < targetReeds; li++) {
      const lk = lakes[li]!;
      const shoreReeds = Math.round(14 * areaRatio);
      for (let sr = 0; sr < shoreReeds && reedCount < targetReeds; sr++) {
        const a = (sr / shoreReeds) * Math.PI * 2 + rng.next() * 0.25;
        const r = lk.r + 1.6 + rng.next() * 2.2;
        const px = lk.x + Math.cos(a) * r;
        const pz = lk.z + Math.sin(a) * r;
        const pReg = getRegionAt({ x: px, z: pz }, worldRadius).id;
        const sc = 0.76 + rng.next() * 0.34;
        if (
          tryPlaceProp(
            px,
            pz,
            'river_reed_tuft',
            sc,
            1.35,
            this.reedTintForRegion(pReg, rng),
            0.4,
            4.15,
            1.1,
          )
        ) {
          reedCount++;
        }
      }
    }

    // -------------------------------------------------------------------------
    // Layer D2: Open Meadow Grass, Wildflowers, Fallen-Petal Tufts & Snow-Dusted Stones
    // -------------------------------------------------------------------------
    let groundAttempts = 0;
    while (groundCount < targetGround && groundAttempts < 6800) {
      groundAttempts++;
      let px: number;
      let pz: number;

      if (roadSegments.length > 0 && rng.next() < 0.26) {
        // Lush roadside verge tufts (6.2..11.2u from road center)
        const seg = roadSegments[Math.floor(rng.next() * roadSegments.length)]!;
        const side = rng.next() < 0.5 ? 1 : -1;
        const rdx = seg.bx - seg.ax;
        const rdz = seg.bz - seg.az;
        const rlen = Math.hypot(rdx, rdz) || 1;
        const off = 6.2 + rng.next() * 5.0;
        px = (seg.ax + seg.bx) * 0.5 + (-rdz / rlen) * side * off;
        pz = (seg.az + seg.bz) * 0.5 + (rdx / rlen) * side * off;
      } else if (hillocks.length > 0 && rng.next() < 0.18) {
        // Wildflowers & stones dotting hillock flanks
        const h = hillocks[Math.floor(rng.next() * hillocks.length)]!;
        const a = rng.next() * Math.PI * 2;
        const dist = h.r * (0.72 + rng.next() * 0.65);
        px = h.x + Math.cos(a) * dist;
        pz = h.z + Math.sin(a) * dist;
      } else {
        px = (rng.next() * 2 - 1) * margin;
        pz = (rng.next() * 2 - 1) * margin;
      }

      const pReg = getRegionAt({ x: px, z: pz }, worldRadius).id;
      const spec = this.pickGroundProp(pReg, rng);
      if (tryPlaceProp(px, pz, spec.kind, spec.scale, 1.35, spec.tint, 0.42)) {
        groundCount++;
      }
    }

    // Upload 2-layer Solid + Alpha-Tested Botanical Foliage GPU InstancedMesh batches with real shadows!
    for (let k = 0; k < archetypes.length; k++) {
      const list = buckets[k]!;
      if (list.length === 0) continue;
      const arch = archetypes[k]!;

      const solidMat =
        arch.solidKind === 'crystal'
          ? crystalPropMat
          : arch.solidKind === 'rock'
            ? rockMat
            : barkMat;
      const solidInst = arch.solidGeo
        ? new InstancedMesh(arch.solidGeo, solidMat, list.length)
        : null;
      const foliageInst =
        arch.foliageGeo && arch.foliageKind
          ? new InstancedMesh(arch.foliageGeo, foliageMats[arch.foliageKind], list.length)
          : null;

      if (solidInst) {
        solidInst.castShadow = !arch.isGroundCover;
        solidInst.receiveShadow = true;
      }
      if (foliageInst) {
        foliageInst.castShadow = !arch.isGroundCover;
        foliageInst.receiveShadow = true;
      }

      for (let i = 0; i < list.length; i++) {
        const item = list[i]!;
        // Grounding shift: local Y=-0.5 maps cleanly to world Y=-0.5 regardless of scale!
        const posY = -0.5 + 0.5 * item.sy;
        POS_SCRATCH.set(item.x, posY, item.z);
        EULER_SCRATCH.set(0, item.rotY, 0);
        QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
        SCALE_SCRATCH.set(item.sx, item.sy, item.sz);
        M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
        COL_TMP.setHex(item.tint);

        if (solidInst) {
          solidInst.setMatrixAt(i, M4_SCRATCH);
          solidInst.setColorAt(i, COL_TMP);
        }
        if (foliageInst) {
          foliageInst.setMatrixAt(i, M4_SCRATCH);
          foliageInst.setColorAt(i, COL_TMP);
        }
      }

      if (solidInst) {
        solidInst.instanceMatrix.needsUpdate = true;
        if (solidInst.instanceColor) solidInst.instanceColor.needsUpdate = true;
        this.worldInstancedMeshes.push(solidInst);
        this.worldGroup.add(solidInst);
      }
      if (foliageInst) {
        foliageInst.instanceMatrix.needsUpdate = true;
        if (foliageInst.instanceColor) foliageInst.instanceColor.needsUpdate = true;
        this.worldInstancedMeshes.push(foliageInst);
        this.worldGroup.add(foliageInst);
      }
    }
  }

  private pickHeroProp(regionId: AdventureRegionId, rng: SeededRng): BiomePropKind {
    switch (regionId) {
      case 'royal_citadel':
        return rng.next() < 0.68 ? 'broadleaf_oak' : 'royal_cypress';
      case 'mushroom_woods':
        return rng.next() < 0.82 ? 'rainforest_buttress_tree' : 'mossy_log_mushrooms';
      case 'blossom_valley':
        return rng.next() < 0.78 ? 'weeping_sakura' : 'bamboo_grove';
      case 'crystal_sanctum':
        return rng.next() < 0.68 ? 'snow_spruce' : 'glacial_crag';
      case 'noel_village':
        return 'snow_spruce';
      case 'mermaid_lagoon':
        return rng.next() < 0.78 ? 'coconut_palm' : 'coastal_coral_rock';
      case 'candy_highlands':
        return rng.next() < 0.72 ? 'orchard_tree' : 'candy_orchard_spire';
      case 'starlight_peaks':
        return rng.next() < 0.66 ? 'windswept_pine' : 'celestial_monolith';
      case 'fairy_realm':
        return rng.next() < 0.7 ? 'weeping_sakura' : 'celestial_monolith';
    }
  }

  private pickMidProp(
    regionId: AdventureRegionId,
    rng: SeededRng,
  ): { kind: BiomePropKind; scale: number; gap: number; tint: number } {
    const r = rng.next();
    switch (regionId) {
      case 'royal_citadel':
        if (r < 0.38) {
          return {
            kind: 'rock_outcrop',
            scale: 0.65 + rng.next() * 0.35,
            gap: 2.4,
            tint: this.rockTintForRegion(regionId, rng),
          };
        }
        if (r < 0.72) {
          return {
            kind: 'rainforest_fern',
            scale: 0.78 + rng.next() * 0.32,
            gap: 2.0,
            tint: 0xdff5be,
          };
        }
        return {
          kind: 'royal_cypress',
          scale: 0.56 + rng.next() * 0.2,
          gap: 2.8,
          tint: this.heroColorTempTint(regionId, rng),
        };

      case 'mushroom_woods':
        if (r < 0.42) {
          return {
            kind: 'mossy_log_mushrooms',
            scale: 0.72 + rng.next() * 0.38,
            gap: 2.6,
            tint: this.heroColorTempTint(regionId, rng),
          };
        }
        if (r < 0.78) {
          return {
            kind: 'rainforest_fern',
            scale: 0.85 + rng.next() * 0.42,
            gap: 2.0,
            tint: r < 0.6 ? 0xeafce6 : 0xd0f5dc,
          };
        }
        return {
          kind: 'rock_outcrop',
          scale: 0.68 + rng.next() * 0.34,
          gap: 2.4,
          tint: this.rockTintForRegion(regionId, rng),
        };

      case 'blossom_valley':
        if (r < 0.44) {
          return {
            kind: 'bamboo_grove',
            scale: 0.7 + rng.next() * 0.36,
            gap: 2.5,
            tint: this.heroColorTempTint(regionId, rng),
          };
        }
        if (r < 0.76) {
          return {
            kind: 'stone_lantern',
            scale: 0.82 + rng.next() * 0.28,
            gap: 2.2,
            tint: 0xf8fff6,
          };
        }
        return {
          kind: 'rock_outcrop',
          scale: 0.62 + rng.next() * 0.32,
          gap: 2.4,
          tint: this.rockTintForRegion(regionId, rng),
        };

      case 'crystal_sanctum':
        if (r < 0.44) {
          return {
            kind: 'glacial_crag',
            scale: 0.54 + rng.next() * 0.3,
            gap: 2.6,
            tint: 0xf5fbff,
          };
        }
        if (r < 0.76) {
          return {
            kind: 'rock_outcrop',
            scale: 0.68 + rng.next() * 0.38,
            gap: 2.4,
            tint: this.rockTintForRegion(regionId, rng),
          };
        }
        return {
          kind: 'snow_spruce',
          scale: 0.52 + rng.next() * 0.2,
          gap: 2.8,
          tint: 0xf2faff,
        };

      case 'noel_village':
        return {
          kind: r < 0.62 ? 'snow_spruce' : 'rock_outcrop',
          scale: 0.48 + rng.next() * 0.22,
          gap: 2.6,
          tint: 0xe2f3ff,
        };

      case 'mermaid_lagoon':
        if (r < 0.5) {
          return {
            kind: 'coastal_coral_rock',
            scale: 0.72 + rng.next() * 0.38,
            gap: 2.5,
            tint: 0xfff8f4,
          };
        }
        if (r < 0.78) {
          return {
            kind: 'rainforest_fern',
            scale: 0.8 + rng.next() * 0.36,
            gap: 2.0,
            tint: 0xd4fce4,
          };
        }
        return {
          kind: 'rock_outcrop',
          scale: 0.64 + rng.next() * 0.35,
          gap: 2.4,
          tint: this.rockTintForRegion(regionId, rng),
        };

      case 'candy_highlands':
        if (r < 0.48) {
          return {
            kind: 'candy_orchard_spire',
            scale: 0.58 + rng.next() * 0.28,
            gap: 2.5,
            tint: 0xfff8f5,
          };
        }
        if (r < 0.76) {
          return {
            kind: 'orchard_tree',
            scale: 0.56 + rng.next() * 0.2,
            gap: 2.7,
            tint: this.heroColorTempTint(regionId, rng),
          };
        }
        return {
          kind: 'rock_outcrop',
          scale: 0.62 + rng.next() * 0.32,
          gap: 2.4,
          tint: this.rockTintForRegion(regionId, rng),
        };

      case 'starlight_peaks':
        if (r < 0.42) {
          return {
            kind: 'celestial_monolith',
            scale: 0.58 + rng.next() * 0.26,
            gap: 2.6,
            tint: 0xf4f0ff,
          };
        }
        if (r < 0.76) {
          return {
            kind: 'rock_outcrop',
            scale: 0.72 + rng.next() * 0.38,
            gap: 2.4,
            tint: this.rockTintForRegion(regionId, rng),
          };
        }
        return {
          kind: 'windswept_pine',
          scale: 0.54 + rng.next() * 0.2,
          gap: 2.7,
          tint: 0xebf6ff,
        };

      case 'fairy_realm':
        return {
          kind: 'stone_lantern',
          scale: 0.8 + rng.next() * 0.28,
          gap: 2.4,
          tint: 0xffeaf8,
        };
    }
  }

  private pickGroundProp(
    regionId: AdventureRegionId,
    rng: SeededRng,
  ): { kind: BiomePropKind; scale: number; tint: number } {
    const r = rng.next();
    if (r < 0.14) {
      // Small weathered / snow-dusted ground stones
      return {
        kind: 'rock_outcrop',
        scale: 0.3 + rng.next() * 0.18,
        tint: this.rockTintForRegion(regionId, rng),
      };
    }
    if ((regionId === 'mushroom_woods' || regionId === 'mermaid_lagoon') && r < 0.42) {
      return {
        kind: 'rainforest_fern',
        scale: 0.52 + rng.next() * 0.36, // ~1.1..1.9u
        tint: regionId === 'mushroom_woods' ? 0xcff5d2 : 0xd8fce0,
      };
    }

    const sc = 0.72 + rng.next() * 0.58; // ~1.04..1.88u tall
    let tint = 0xe8ffd0;
    switch (regionId) {
      case 'royal_citadel':
        tint = r < 0.5 ? 0xd8ff98 : 0xf4ffd0;
        break;
      case 'mushroom_woods':
        tint = r < 0.5 ? 0x6ef59a : 0x98ffb8;
        break;
      case 'blossom_valley':
        tint = r < 0.48 ? 0xffd0ec : 0xd6ffc0;
        break;
      case 'crystal_sanctum':
        tint = r < 0.5 ? 0xe4f7ff : 0xf6fcff;
        break;
      case 'noel_village':
        tint = r < 0.5 ? 0xd6eeff : 0xedfbff;
        break;
      case 'mermaid_lagoon':
        tint = r < 0.5 ? 0x7affd2 : 0xd8ffea;
        break;
      case 'candy_highlands':
        tint = r < 0.5 ? 0xffd67a : 0xffe8b0;
        break;
      case 'starlight_peaks':
        tint = r < 0.5 ? 0xc8d2ff : 0xe8e0ff;
        break;
      case 'fairy_realm':
        tint = r < 0.5 ? 0xffb8f0 : 0xdffce8;
        break;
    }
    return { kind: 'grass_wildflower_tuft', scale: sc, tint };
  }

  private heroColorTempTint(regionId: AdventureRegionId, rng: SeededRng): number {
    const v = rng.next();
    switch (regionId) {
      case 'royal_citadel':
        // Vibrant sunlit emerald & golden-sunbeam canopy tint (zero drab olive-brown!)
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xeaffdc : 0xfff8d8;
      case 'mushroom_woods':
        // Lush luminous rainforest emerald-jade tint
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xd8ffeb : 0xeaffde;
      case 'blossom_valley':
        // Radiant blooming rose-sakura & sunlit spring cream
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xffe8f6 : 0xfff8e6;
      case 'crystal_sanctum':
        // Sparkling frost-white & crystalline glacial blue-white
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xedf9ff : 0xf6f4ff;
      case 'noel_village':
        return v < 0.5 ? 0xffffff : 0xe1f2eb;
      case 'mermaid_lagoon':
        // Sunlit tropical emerald-aqua & warm golden breeze
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xfff8de : 0xdffff8;
      case 'candy_highlands':
        // Golden-autumn amber, honey-apricot & warm peach blossom
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xffefc8 : 0xffe6dc;
      case 'starlight_peaks':
        // Luminous alpine frost-lavender & starlight blue-white
        return v < 0.34 ? 0xffffff : v < 0.68 ? 0xeaf0ff : 0xf4ecff;
      case 'fairy_realm':
        return v < 0.5 ? 0xffeaf8 : 0xf4e8ff;
    }
  }

  private rockTintForRegion(regionId: AdventureRegionId, rng: SeededRng): number {
    const warm = rng.next() < 0.5;
    switch (regionId) {
      case 'royal_citadel':
        return warm ? 0xd2e0c4 : 0xc4d4c0;
      case 'mushroom_woods':
        return warm ? 0x8cc8a0 : 0x7ab896;
      case 'blossom_valley':
        return warm ? 0xdce2d6 : 0xead6e4;
      case 'crystal_sanctum':
        return warm ? 0xe2f2ff : 0xd0e8ff;
      case 'noel_village':
        return warm ? 0xf0f6fb : 0xd1e9f4;
      case 'mermaid_lagoon':
        return warm ? 0xf0e2c4 : 0xcce8e2;
      case 'candy_highlands':
        return warm ? 0xf0d2ae : 0xe8c8b0;
      case 'starlight_peaks':
        return warm ? 0xa6b2dc : 0x98a2d4;
      case 'fairy_realm':
        return warm ? 0xf2c8eb : 0xdac8f4;
    }
  }

  private reedTintForRegion(regionId: AdventureRegionId, rng: SeededRng): number {
    const alt = rng.next() < 0.5;
    switch (regionId) {
      case 'crystal_sanctum':
      case 'noel_village':
        return alt ? 0xdcf4ff : 0xf0faff;
      case 'starlight_peaks':
        return alt ? 0xc8d4ff : 0xdce4ff;
      case 'candy_highlands':
        return alt ? 0xffe69c : 0xfff4c6;
      case 'blossom_valley':
        return alt ? 0xe6ffd0 : 0xffe8f4;
      case 'fairy_realm':
        return alt ? 0xffccf5 : 0xd8fcf0;
      default:
        return alt ? 0xffffff : 0xe4ffd6;
    }
  }

  private hillockTintForRegion(regionId: AdventureRegionId, rng: SeededRng): number {
    const alt = rng.next() < 0.5;
    switch (regionId) {
      case 'royal_citadel':
        return alt ? 0x76d668 : 0x8ae074;
      case 'mushroom_woods':
        return alt ? 0x36c278 : 0x46d284;
      case 'blossom_valley':
        return alt ? 0x96e484 : 0xcce4a4;
      case 'crystal_sanctum':
        return alt ? 0xe2f4ff : 0xf4fbff;
      case 'noel_village':
        return alt ? 0xd6eaf5 : 0xf1f8ff;
      case 'mermaid_lagoon':
        return alt ? 0xf0dc9e : 0xa8e8a4;
      case 'candy_highlands':
        return alt ? 0xf6c274 : 0xf2b46c;
      case 'starlight_peaks':
        return alt ? 0x7e8cd0 : 0x8f9ce0;
      case 'fairy_realm':
        return alt ? 0xeb9ee2 : 0xd49ef5;
    }
  }
}
