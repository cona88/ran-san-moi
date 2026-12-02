/**
 * Live 3D regional weather particles, luminous floating pixie sparkle stars &
 * dreamy low-altitude mist wisps across all 7 kingdom climates.
 *
 * Uses exactly 3 GPU `InstancedMesh`es (360 crisp weather particles + 90 additive HDR
 * 4-point/diamond pixie sparkle stars catching bloom + 28 soft dreamy mist wisps),
 * deterministic seeded PRNG (zero `Math.random()`), zero per-frame heap allocations in `draw()`,
 * and full GPU disposal in `dispose()`.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  OctahedronGeometry,
  Quaternion,
  SphereGeometry,
  Vector3,
  type Scene,
} from 'three';
import { getRegionAt } from '../core/adventure';
import type { AdventureRegionId, GameState, VisualTheme } from '../core/types';

const WEATHER_PARTICLE_COUNT = 360;
const PIXIE_SPARKLE_COUNT = 90;
const MIST_WISP_COUNT = 28;
const WEATHER_BOX_SPAN = 54;
const WEATHER_HEIGHT_SPAN = 15;
const WEATHER_BASE_Y = 0.25;
const PIXIE_BOX_SPAN = 44;
const PIXIE_HEIGHT_SPAN = 11.5;
const PIXIE_BASE_Y = 0.55;
const MIST_BOX_SPAN = 64;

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

function wrapAroundFocus(base: number, focus: number, span: number): number {
  const half = span * 0.5;
  const rel = ((((base - focus + half) % span) + span) % span) - half;
  return focus + rel;
}

function wrapPositive(val: number, span: number): number {
  return ((val % span) + span) % span;
}

/**
 * Builds a lightweight 24-triangle 3-axis 6-point crystal sparkle star (`BufferGeometry`)
 * that projects as a crisp 4-point fairytale diamond glint from any camera angle.
 */
function buildSparkleStarGeometry(radius = 0.22, waist = 0.036): BufferGeometry {
  const positions: number[] = [];

  const pushTri = (
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    cx: number,
    cy: number,
    cz: number,
  ): void => {
    positions.push(ax, ay, az, bx, by, bz, cx, cy, cz);
  };

  // Push one double-pyramid along unit axis u with orthogonal right-handed waist axes v, w (v × w = u)
  const pushAxisSpire = (
    ux: number,
    uy: number,
    uz: number,
    vx: number,
    vy: number,
    vz: number,
    wx: number,
    wy: number,
    wz: number,
    tipLen: number,
    wLen: number,
  ): void => {
    const tpx = ux * tipLen;
    const tpy = uy * tipLen;
    const tpz = uz * tipLen;
    const tnx = -tpx;
    const tny = -tpy;
    const tnz = -tpz;

    const ring: readonly [number, number, number][] = [
      [vx * wLen, vy * wLen, vz * wLen],
      [wx * wLen, wy * wLen, wz * wLen],
      [-vx * wLen, -vy * wLen, -vz * wLen],
      [-wx * wLen, -wy * wLen, -wz * wLen],
    ];

    for (let i = 0; i < 4; i++) {
      const a = ring[i]!;
      const b = ring[(i + 1) % 4]!;
      pushTri(a[0], a[1], a[2], b[0], b[1], b[2], tpx, tpy, tpz);
      pushTri(b[0], b[1], b[2], a[0], a[1], a[2], tnx, tny, tnz);
    }
  };

  // Tall vertical spire + crossed horizontal spikes for iconic fairytale sparkle glint
  pushAxisSpire(0, 1, 0, 0, 0, 1, 1, 0, 0, radius * 1.28, waist);
  pushAxisSpire(1, 0, 0, 0, 1, 0, 0, 0, 1, radius, waist);
  pushAxisSpire(0, 0, 1, 1, 0, 0, 0, 1, 0, radius, waist);

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

interface WeatherSeed {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly offsetZ: number;
  readonly driftFreq: number;
  readonly phase: number;
  readonly scaleVar: number;
  readonly spinSpeed: number;
  readonly colorSlot: number;
}

interface PixieSparkleSeed {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly offsetZ: number;
  readonly orbitRadius: number;
  readonly orbitSpeed: number;
  readonly riseSpeed: number;
  readonly twinkleSpeed: number;
  readonly phase: number;
  readonly scaleVar: number;
  readonly spinSpeed: number;
  readonly colorSlot: number;
}

interface MistSeed {
  readonly offsetX: number;
  readonly baseY: number;
  readonly offsetZ: number;
  readonly radiusX: number;
  readonly radiusZ: number;
  readonly driftX: number;
  readonly driftZ: number;
  readonly phase: number;
  readonly colorSlot: number;
}

interface ClimateWeatherProfile {
  readonly colors: readonly [number, number, number, number];
  readonly sparkleColors: readonly [number, number, number];
  readonly mistColors: readonly [number, number];
  readonly mistOpacity: number;
  readonly weatherOpacity: number;
  readonly vx: number;
  readonly vy: number;
  readonly vz: number;
  readonly swayAmp: number;
  readonly swaySpeed: number;
  readonly scaleXYZ: readonly [number, number, number];
  readonly spinMult: number;
  readonly blinkAmp: number;
  readonly mistScaleMult: number;
}

const CLIMATE_WEATHER_PROFILES: Readonly<Record<AdventureRegionId, ClimateWeatherProfile>> = {
  royal_citadel: {
    // Golden pixie-dust sparkles & warm champagne sunlit motes
    colors: [0xffe875, 0xfff8cc, 0xffd04a, 0xffefb0],
    sparkleColors: [0xffe880, 0xfff8dc, 0xffd060],
    mistColors: [0xfff2cc, 0xffe6b2],
    mistOpacity: 0.06,
    weatherOpacity: 0.88,
    vx: 0.65,
    vy: 0.28,
    vz: 0.35,
    swayAmp: 0.9,
    swaySpeed: 1.3,
    scaleXYZ: [0.8, 0.8, 0.8],
    spinMult: 0.8,
    blinkAmp: 0.42,
    mistScaleMult: 0.86,
  },
  mushroom_woods: {
    // Pulsing emerald-gold fireflies & dreamy emerald-aqua fairy mist wisps
    colors: [0x66ffb0, 0xffe055, 0xa8ff70, 0x40f8c8],
    sparkleColors: [0x6cffba, 0xffe466, 0x70f8ff],
    mistColors: [0x68e8c4, 0x9ef8da],
    mistOpacity: 0.115,
    weatherOpacity: 0.94,
    vx: 0.28,
    vy: 0.16,
    vz: -0.22,
    swayAmp: 1.4,
    swaySpeed: 1.7,
    scaleXYZ: [0.94, 0.94, 0.94],
    spinMult: 0.55,
    blinkAmp: 0.68,
    mistScaleMult: 1.28,
  },
  blossom_valley: {
    // Fluttering pink & white sakura petals with soft rosy-gold sparkles
    colors: [0xff9ad2, 0xffcbe8, 0xfff6fa, 0xff6eb8],
    sparkleColors: [0xffb0df, 0xfff4fa, 0xffe49e],
    mistColors: [0xffd4eb, 0xffecf6],
    mistOpacity: 0.072,
    weatherOpacity: 0.94,
    vx: 1.85,
    vy: -1.12,
    vz: 0.95,
    swayAmp: 1.5,
    swaySpeed: 1.95,
    scaleXYZ: [1.55, 0.2, 1.12],
    spinMult: 2.45,
    blinkAmp: 0.18,
    mistScaleMult: 0.96,
  },
  crystal_sanctum: {
    // Sparkling sapphire-white ice crystals & diamond snow dust
    colors: [0xf0fcff, 0x96eaff, 0xffffff, 0x6cd8ff],
    sparkleColors: [0xffffff, 0x9cf0ff, 0xd8f4ff],
    mistColors: [0xc4f2ff, 0xe8faff],
    mistOpacity: 0.095,
    weatherOpacity: 0.95,
    vx: 0.52,
    vy: -2.15,
    vz: 0.42,
    swayAmp: 0.92,
    swaySpeed: 1.5,
    scaleXYZ: [1.08, 0.48, 1.08],
    spinMult: 1.75,
    blinkAmp: 0.46,
    mistScaleMult: 1.14,
  },
  noel_village: {
    colors: [0xffffff, 0xe8f6ff, 0xfff5ea, 0xd1e7ff],
    sparkleColors: [0xffecd0, 0xffffff, 0xcbefff],
    mistColors: [0xe1f1ff, 0xb8d6f5],
    mistOpacity: 0.075,
    weatherOpacity: 0.9,
    vx: 0.38,
    vy: -1.3,
    vz: 0.28,
    swayAmp: 1.25,
    swaySpeed: 0.95,
    scaleXYZ: [1.1, 0.65, 1.1],
    spinMult: 0.8,
    blinkAmp: 0.18,
    mistScaleMult: 0.96,
  },
  mermaid_lagoon: {
    // Iridescent rainbow sea-bubbles & sparkling aqua pearl spray
    colors: [0x5cf6ff, 0xffb8f0, 0x7affea, 0xfff4b8],
    sparkleColors: [0x6ef8ff, 0xffc4ec, 0xfff0a8],
    mistColors: [0x82f4ff, 0xc8fbff],
    mistOpacity: 0.085,
    weatherOpacity: 0.9,
    vx: 0.45,
    vy: 1.55,
    vz: -0.35,
    swayAmp: 1.0,
    swaySpeed: 1.8,
    scaleXYZ: [0.98, 0.98, 0.98],
    spinMult: 0.7,
    blinkAmp: 0.36,
    mistScaleMult: 1.04,
  },
  candy_highlands: {
    // Warm golden dandelion & honey sparkles with pastel meadow fluff
    colors: [0xffda78, 0xffb0c8, 0xfff4c4, 0xffbe74],
    sparkleColors: [0xffe28a, 0xffc8d8, 0xe8d0ff],
    mistColors: [0xffe0b8, 0xffd0c8],
    mistOpacity: 0.068,
    weatherOpacity: 0.9,
    vx: 1.05,
    vy: 0.46,
    vz: 0.6,
    swayAmp: 1.2,
    swaySpeed: 1.45,
    scaleXYZ: [1.02, 0.84, 1.02],
    spinMult: 1.2,
    blinkAmp: 0.38,
    mistScaleMult: 0.94,
  },
  starlight_peaks: {
    // Glowing violet-silver starlight dust & aurora mist wisps
    colors: [0xe2c4ff, 0xf8f2ff, 0x82f8ff, 0xc08cff],
    sparkleColors: [0xf4ecff, 0xc89eff, 0x86f8ff],
    mistColors: [0xa090ff, 0x78e8ff],
    mistOpacity: 0.105,
    weatherOpacity: 0.94,
    vx: -0.65,
    vy: -1.38,
    vz: 0.55,
    swayAmp: 1.2,
    swaySpeed: 1.6,
    scaleXYZ: [1.06, 0.56, 1.06],
    spinMult: 1.85,
    blinkAmp: 0.54,
    mistScaleMult: 1.22,
  },
  fairy_realm: {
    // Iridescent pink-lilac-gold-aqua pixie dust & dreamy rose-petal twilight mist
    colors: [0xff9cf5, 0xffe47a, 0x7ef8ff, 0xd8a8ff],
    sparkleColors: [0xffb8fa, 0xfff2a6, 0x96faff],
    mistColors: [0xffc4f2, 0xe4b8ff],
    mistOpacity: 0.088,
    weatherOpacity: 0.94,
    vx: 0.72,
    vy: 0.34,
    vz: -0.48,
    swayAmp: 1.45,
    swaySpeed: 1.75,
    scaleXYZ: [1.05, 0.92, 1.05],
    spinMult: 1.35,
    blinkAmp: 0.58,
    mistScaleMult: 1.12,
  },
};

/**
 * Renders live, smoothly-transitioning 3D regional weather particles, luminous floating
 * pixie sparkle stars catching bloom, and dreamy low-altitude mist wisps centered around
 * the player's world camera focus.
 */
export class ClimateWeather3DView {
  private readonly weatherGeo = new OctahedronGeometry(0.16, 0);
  private readonly weatherMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.88,
    depthWrite: false,
  });
  private readonly weatherMesh: InstancedMesh;

  private readonly sparkleGeo = buildSparkleStarGeometry(0.22, 0.036);
  private readonly sparkleMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.94,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly sparkleMesh: InstancedMesh;

  private readonly mistGeo = new SphereGeometry(1, 10, 8);
  private readonly mistMat = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.08,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly mistMesh: InstancedMesh;

  private readonly weatherSeeds: WeatherSeed[] = [];
  private readonly sparkleSeeds: PixieSparkleSeed[] = [];
  private readonly mistSeeds: MistSeed[] = [];
  private readonly weatherColors: Color[] = [];
  private readonly sparkleColors: Color[] = [];
  private readonly mistColors: Color[] = [];

  private readonly scratchMatrix = new Matrix4();
  private readonly scratchPos = new Vector3();
  private readonly scratchScale = new Vector3();
  private readonly scratchEuler = new Euler();
  private readonly scratchQuat = new Quaternion();
  private readonly scratchTargetColor = new Color();
  private readonly scratchHdrColor = new Color();

  private activeTheme: VisualTheme = 'honeycomb_arena';
  private activeRegion: AdventureRegionId = 'royal_citadel';
  private smoothFocusX = 0;
  private smoothFocusZ = 0;
  private hasFocusSnap = false;

  // Smoothed kinematic weather parameters (zero heap allocations during draw)
  private curVx = CLIMATE_WEATHER_PROFILES.royal_citadel.vx;
  private curVy = CLIMATE_WEATHER_PROFILES.royal_citadel.vy;
  private curVz = CLIMATE_WEATHER_PROFILES.royal_citadel.vz;
  private curSwayAmp = CLIMATE_WEATHER_PROFILES.royal_citadel.swayAmp;
  private curSwaySpeed = CLIMATE_WEATHER_PROFILES.royal_citadel.swaySpeed;
  private curScaleX = CLIMATE_WEATHER_PROFILES.royal_citadel.scaleXYZ[0];
  private curScaleY = CLIMATE_WEATHER_PROFILES.royal_citadel.scaleXYZ[1];
  private curScaleZ = CLIMATE_WEATHER_PROFILES.royal_citadel.scaleXYZ[2];
  private curSpinMult = CLIMATE_WEATHER_PROFILES.royal_citadel.spinMult;
  private curBlinkAmp = CLIMATE_WEATHER_PROFILES.royal_citadel.blinkAmp;
  private curMistScaleMult = CLIMATE_WEATHER_PROFILES.royal_citadel.mistScaleMult;
  private curWeatherOpacity = CLIMATE_WEATHER_PROFILES.royal_citadel.weatherOpacity;
  private curMistOpacity = CLIMATE_WEATHER_PROFILES.royal_citadel.mistOpacity;
  private colorBlendRemaining = 0;

  private driftX = 0;
  private driftY = 0;
  private driftZ = 0;

  constructor(private readonly scene: Scene) {
    this.weatherMesh = new InstancedMesh(this.weatherGeo, this.weatherMat, WEATHER_PARTICLE_COUNT);
    this.weatherMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.weatherMesh.frustumCulled = false;

    this.sparkleMesh = new InstancedMesh(this.sparkleGeo, this.sparkleMat, PIXIE_SPARKLE_COUNT);
    this.sparkleMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.sparkleMesh.frustumCulled = false;

    this.mistMesh = new InstancedMesh(this.mistGeo, this.mistMat, MIST_WISP_COUNT);
    this.mistMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mistMesh.frustumCulled = false;

    const rng = createSeededRng(0x5c1a7e33);
    const initialProfile = CLIMATE_WEATHER_PROFILES.royal_citadel;

    for (let i = 0; i < WEATHER_PARTICLE_COUNT; i++) {
      const slot = i % 4;
      this.weatherSeeds.push({
        offsetX: (rng.next() - 0.5) * WEATHER_BOX_SPAN,
        offsetY: rng.next() * WEATHER_HEIGHT_SPAN,
        offsetZ: (rng.next() - 0.5) * WEATHER_BOX_SPAN,
        driftFreq: 0.75 + rng.next() * 0.7,
        phase: rng.next() * Math.PI * 2,
        scaleVar: 0.68 + rng.next() * 0.64,
        spinSpeed: (rng.next() > 0.5 ? 1 : -1) * (0.6 + rng.next() * 1.4),
        colorSlot: slot,
      });
      const col = new Color(initialProfile.colors[slot]!);
      this.weatherColors.push(col);
      this.weatherMesh.setColorAt(i, col);
    }
    if (this.weatherMesh.instanceColor) {
      this.weatherMesh.instanceColor.needsUpdate = true;
    }

    const initialHdrGain = this.getSparkleHdrGain();
    for (let i = 0; i < PIXIE_SPARKLE_COUNT; i++) {
      const slot = i % 3;
      this.sparkleSeeds.push({
        offsetX: (rng.next() - 0.5) * PIXIE_BOX_SPAN,
        offsetY: rng.next() * PIXIE_HEIGHT_SPAN,
        offsetZ: (rng.next() - 0.5) * PIXIE_BOX_SPAN,
        orbitRadius: 0.55 + rng.next() * 1.35,
        orbitSpeed: (rng.next() > 0.5 ? 1 : -1) * (0.45 + rng.next() * 0.85),
        riseSpeed: 0.22 + rng.next() * 0.58,
        twinkleSpeed: 2.4 + rng.next() * 3.4,
        phase: rng.next() * Math.PI * 2,
        scaleVar: 0.72 + rng.next() * 0.78,
        spinSpeed: (rng.next() > 0.5 ? 1 : -1) * (0.5 + rng.next() * 1.2),
        colorSlot: slot,
      });
      const col = new Color(initialProfile.sparkleColors[slot]!);
      this.sparkleColors.push(col);
      this.scratchHdrColor.copy(col).multiplyScalar(initialHdrGain);
      this.sparkleMesh.setColorAt(i, this.scratchHdrColor);
    }
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }

    for (let i = 0; i < MIST_WISP_COUNT; i++) {
      const slot = i % 2;
      this.mistSeeds.push({
        offsetX: (rng.next() - 0.5) * MIST_BOX_SPAN,
        baseY: 0.5 + rng.next() * 2.3,
        offsetZ: (rng.next() - 0.5) * MIST_BOX_SPAN,
        radiusX: 3.4 + rng.next() * 3.8,
        radiusZ: 2.5 + rng.next() * 3.1,
        driftX: (rng.next() - 0.5) * 0.9,
        driftZ: (rng.next() - 0.5) * 0.7,
        phase: rng.next() * Math.PI * 2,
        colorSlot: slot,
      });
      const col = new Color(initialProfile.mistColors[slot]!);
      this.mistColors.push(col);
      this.mistMesh.setColorAt(i, col);
    }
    if (this.mistMesh.instanceColor) {
      this.mistMesh.instanceColor.needsUpdate = true;
    }

    this.scene.add(this.mistMesh);
    this.scene.add(this.weatherMesh);
    this.scene.add(this.sparkleMesh);
  }

  /** Adapt weather opacity and HDR sparkle intensity when switching VisualThemes. */
  setTheme(theme: VisualTheme): void {
    this.activeTheme = theme;
    const hdrGain = this.getSparkleHdrGain();
    for (let i = 0; i < PIXIE_SPARKLE_COUNT; i++) {
      this.scratchHdrColor.copy(this.sparkleColors[i]!).multiplyScalar(hdrGain);
      this.sparkleMesh.setColorAt(i, this.scratchHdrColor);
    }
    if (this.sparkleMesh.instanceColor) {
      this.sparkleMesh.instanceColor.needsUpdate = true;
    }
  }

  /** Update regional weather particles, pixie sparkle stars & mist wisps (zero per-frame allocations). */
  draw(elapsed: number, delta: number, state: GameState, focusPos: Vector3): void {
    const insideCastle = state.castleInterior !== null;
    this.weatherMesh.visible = !insideCastle;
    this.sparkleMesh.visible = !insideCastle;
    this.mistMesh.visible = !insideCastle;
    if (insideCastle) return;

    const dt = Math.min(Math.max(delta, 0), 0.1);
    const region = getRegionAt(focusPos, state.config.worldRadius);
    if (region.id !== this.activeRegion) {
      this.activeRegion = region.id;
      this.colorBlendRemaining = 3.2;
    }

    if (!this.hasFocusSnap) {
      this.smoothFocusX = focusPos.x;
      this.smoothFocusZ = focusPos.z;
      this.hasFocusSnap = true;
    } else {
      const focusSmooth = 1 - Math.exp(-8 * dt);
      this.smoothFocusX += (focusPos.x - this.smoothFocusX) * focusSmooth;
      this.smoothFocusZ += (focusPos.z - this.smoothFocusZ) * focusSmooth;
    }

    const profile = CLIMATE_WEATHER_PROFILES[this.activeRegion];
    const smooth = 1 - Math.exp(-2.1 * dt);

    this.curVx += (profile.vx - this.curVx) * smooth;
    this.curVy += (profile.vy - this.curVy) * smooth;
    this.curVz += (profile.vz - this.curVz) * smooth;
    this.curSwayAmp += (profile.swayAmp - this.curSwayAmp) * smooth;
    this.curSwaySpeed += (profile.swaySpeed - this.curSwaySpeed) * smooth;
    this.curScaleX += (profile.scaleXYZ[0] - this.curScaleX) * smooth;
    this.curScaleY += (profile.scaleXYZ[1] - this.curScaleY) * smooth;
    this.curScaleZ += (profile.scaleXYZ[2] - this.curScaleZ) * smooth;
    this.curSpinMult += (profile.spinMult - this.curSpinMult) * smooth;
    this.curBlinkAmp += (profile.blinkAmp - this.curBlinkAmp) * smooth;
    this.curMistScaleMult += (profile.mistScaleMult - this.curMistScaleMult) * smooth;

    const darkThemeMistScale =
      this.activeTheme === 'starlight_galaxy' || this.activeTheme === 'crystal_garden' ? 0.45 : 1.0;
    this.curWeatherOpacity += (profile.weatherOpacity - this.curWeatherOpacity) * smooth;
    this.curMistOpacity +=
      (profile.mistOpacity * darkThemeMistScale - this.curMistOpacity) * smooth;

    this.weatherMat.opacity = this.curWeatherOpacity;
    this.mistMat.opacity = this.curMistOpacity;

    this.driftX += this.curVx * dt;
    this.driftY += this.curVy * dt;
    this.driftZ += this.curVz * dt;

    // Smoothly transition instance colors only while settling after a border crossing.
    const updateColors = this.colorBlendRemaining > 0;
    if (updateColors) {
      this.colorBlendRemaining = Math.max(0, this.colorBlendRemaining - dt);
      const colorSmooth = Math.min(1, 1 - Math.exp(-2.4 * dt));
      const hdrGain = this.getSparkleHdrGain();

      for (let i = 0; i < WEATHER_PARTICLE_COUNT; i++) {
        const seed = this.weatherSeeds[i]!;
        const cur = this.weatherColors[i]!;
        this.scratchTargetColor.setHex(profile.colors[seed.colorSlot]!);
        cur.lerp(this.scratchTargetColor, colorSmooth);
        this.weatherMesh.setColorAt(i, cur);
      }
      if (this.weatherMesh.instanceColor) {
        this.weatherMesh.instanceColor.needsUpdate = true;
      }

      for (let i = 0; i < PIXIE_SPARKLE_COUNT; i++) {
        const seed = this.sparkleSeeds[i]!;
        const cur = this.sparkleColors[i]!;
        this.scratchTargetColor.setHex(profile.sparkleColors[seed.colorSlot]!);
        cur.lerp(this.scratchTargetColor, colorSmooth);
        this.scratchHdrColor.copy(cur).multiplyScalar(hdrGain);
        this.sparkleMesh.setColorAt(i, this.scratchHdrColor);
      }
      if (this.sparkleMesh.instanceColor) {
        this.sparkleMesh.instanceColor.needsUpdate = true;
      }

      for (let i = 0; i < MIST_WISP_COUNT; i++) {
        const seed = this.mistSeeds[i]!;
        const cur = this.mistColors[i]!;
        this.scratchTargetColor.setHex(profile.mistColors[seed.colorSlot]!);
        cur.lerp(this.scratchTargetColor, colorSmooth);
        this.mistMesh.setColorAt(i, cur);
      }
      if (this.mistMesh.instanceColor) {
        this.mistMesh.instanceColor.needsUpdate = true;
      }
    }

    for (let i = 0; i < WEATHER_PARTICLE_COUNT; i++) {
      const s = this.weatherSeeds[i]!;
      const swayPhase = elapsed * this.curSwaySpeed * s.driftFreq + s.phase;
      const baseX = s.offsetX + this.driftX * s.driftFreq + Math.sin(swayPhase) * this.curSwayAmp;
      const baseZ =
        s.offsetZ + this.driftZ * s.driftFreq + Math.cos(swayPhase * 0.85) * this.curSwayAmp * 0.8;

      const wx = wrapAroundFocus(baseX, this.smoothFocusX, WEATHER_BOX_SPAN);
      const wz = wrapAroundFocus(baseZ, this.smoothFocusZ, WEATHER_BOX_SPAN);
      const wy =
        WEATHER_BASE_Y + wrapPositive(s.offsetY + this.driftY * s.driftFreq, WEATHER_HEIGHT_SPAN);

      // Gentle fade at top/bottom bounds so recycling is invisible
      const yNorm = (wy - WEATHER_BASE_Y) / WEATHER_HEIGHT_SPAN;
      const edgeFade = Math.min(1, yNorm * 7) * Math.min(1, (1 - yNorm) * 7);
      const blink = 1 - this.curBlinkAmp * (0.5 + 0.5 * Math.sin(elapsed * 3.1 + s.phase * 2.3));
      const scaleFactor = s.scaleVar * edgeFade * blink;

      this.scratchPos.set(wx, wy, wz);
      this.scratchScale.set(
        this.curScaleX * scaleFactor,
        this.curScaleY * scaleFactor,
        this.curScaleZ * scaleFactor,
      );
      this.scratchEuler.set(
        elapsed * s.spinSpeed * this.curSpinMult * 0.7 + s.phase,
        elapsed * s.spinSpeed * this.curSpinMult + s.phase,
        Math.sin(swayPhase) * 0.45 * this.curSpinMult,
      );
      this.scratchQuat.setFromEuler(this.scratchEuler);
      this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.weatherMesh.setMatrixAt(i, this.scratchMatrix);
    }
    this.weatherMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < PIXIE_SPARKLE_COUNT; i++) {
      const p = this.sparkleSeeds[i]!;
      const orbitAngle = elapsed * p.orbitSpeed + p.phase;
      const baseX = p.offsetX + this.driftX * 0.35 + Math.cos(orbitAngle) * p.orbitRadius;
      const baseZ = p.offsetZ + this.driftZ * 0.35 + Math.sin(orbitAngle) * p.orbitRadius;

      const wx = wrapAroundFocus(baseX, this.smoothFocusX, PIXIE_BOX_SPAN);
      const wz = wrapAroundFocus(baseZ, this.smoothFocusZ, PIXIE_BOX_SPAN);
      const wy = PIXIE_BASE_Y + wrapPositive(p.offsetY + elapsed * p.riseSpeed, PIXIE_HEIGHT_SPAN);

      const yNorm = (wy - PIXIE_BASE_Y) / PIXIE_HEIGHT_SPAN;
      const edgeFade = Math.min(1, yNorm * 6) * Math.min(1, (1 - yNorm) * 6);
      // Cubic glint curve so pixie stars flash crisply like diamonds in sunbeams
      const rawWave = 0.5 + 0.5 * Math.sin(elapsed * p.twinkleSpeed + p.phase * 1.7);
      const glint = 0.14 + 1.06 * rawWave * rawWave * rawWave;
      const scale = p.scaleVar * edgeFade * glint;

      this.scratchPos.set(wx, wy, wz);
      this.scratchScale.set(scale, scale, scale);
      this.scratchEuler.set(
        Math.sin(elapsed * 0.9 + p.phase) * 0.35,
        elapsed * p.spinSpeed + p.phase,
        Math.cos(elapsed * 0.75 + p.phase) * 0.35,
      );
      this.scratchQuat.setFromEuler(this.scratchEuler);
      this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.sparkleMesh.setMatrixAt(i, this.scratchMatrix);
    }
    this.sparkleMesh.instanceMatrix.needsUpdate = true;

    for (let i = 0; i < MIST_WISP_COUNT; i++) {
      const m = this.mistSeeds[i]!;
      const wx = wrapAroundFocus(
        m.offsetX + elapsed * m.driftX + this.driftX * 0.45,
        this.smoothFocusX,
        MIST_BOX_SPAN,
      );
      const wz = wrapAroundFocus(
        m.offsetZ + elapsed * m.driftZ + this.driftZ * 0.45,
        this.smoothFocusZ,
        MIST_BOX_SPAN,
      );
      const wy = m.baseY + Math.sin(elapsed * 0.45 + m.phase) * 0.25;
      const pulse = 0.92 + 0.12 * Math.sin(elapsed * 0.7 + m.phase);

      this.scratchPos.set(wx, wy, wz);
      this.scratchScale.set(
        m.radiusX * this.curMistScaleMult * pulse,
        0.24 * this.curMistScaleMult,
        m.radiusZ * this.curMistScaleMult * pulse,
      );
      this.scratchEuler.set(0, m.phase + elapsed * 0.04, 0);
      this.scratchQuat.setFromEuler(this.scratchEuler);
      this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.mistMesh.setMatrixAt(i, this.scratchMatrix);
    }
    this.mistMesh.instanceMatrix.needsUpdate = true;
  }

  /** Dispose all geometries, materials and scene attachments. */
  dispose(): void {
    this.scene.remove(this.weatherMesh);
    this.scene.remove(this.sparkleMesh);
    this.scene.remove(this.mistMesh);
    this.weatherGeo.dispose();
    this.weatherMat.dispose();
    this.sparkleGeo.dispose();
    this.sparkleMat.dispose();
    this.mistGeo.dispose();
    this.mistMat.dispose();
  }

  private getSparkleHdrGain(): number {
    return this.activeTheme === 'crystal_garden' || this.activeTheme === 'starlight_galaxy'
      ? 1.95
      : 2.15;
  }
}
