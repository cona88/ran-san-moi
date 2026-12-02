import {
  ACESFilmicToneMapping,
  AmbientLight,
  BackSide,
  Color,
  DirectionalLight,
  DynamicDrawUsage,
  Euler,
  Float32BufferAttribute,
  Fog,
  HemisphereLight,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OctahedronGeometry,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  PointLight,
  Quaternion,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import type { AdventureRegionId, VisualTheme } from '../core/types';
import { cameraFitDistance } from './cameraFit';
import { THEMES } from './palette';

const FOV = 50;
const FOG_NEAR = 175;
const FOG_FAR = 940;
const CAMERA_FAR = 1550;
const INTRO_ORBIT_RADIUS = 48;
const INTRO_ORBIT_ELEV_RAD = (15 * Math.PI) / 180;
const INTRO_ORBIT_SPEED = 0.11;
const INTRO_LOOK_Y = 14.5;
const PANORAMIC_VISTA_BLEND = 0.9;
const DEFAULT_ADVENTURE_VISTA = 0.12;
const MAX_LOOK_OFFSET = 4.2;
const AMBIENT_PARTICLE_COUNT = 84;
const SNAP_DISTANCE_SQ = 12 * 12;

const SHADOW_MAP_SIZE = 2048;
const SHADOW_FRUSTUM_HALF = 78;
const SHADOW_TEXEL_SIZE = (SHADOW_FRUSTUM_HALF * 2) / SHADOW_MAP_SIZE;
const SUN_OFFSET_X = -52;
const SUN_OFFSET_Y = 68;
const SUN_OFFSET_Z = 44;
const SUN_DIR = new Vector3(SUN_OFFSET_X, SUN_OFFSET_Y, SUN_OFFSET_Z).normalize();

interface AmbientMote {
  readonly baseAngle: number;
  readonly radius: number;
  readonly baseY: number;
  readonly speed: number;
  readonly bobSpeed: number;
  readonly phase: number;
  readonly scale: number;
  readonly spinSpeed: number;
}

interface ClimateLightingSpec {
  readonly dirTint: number;
  readonly dirIntensityMult: number;
  readonly hemiSky: number;
  readonly hemiGround: number;
  readonly hemiIntensity: number;
  readonly fogTint: number;
  readonly fogNearMult: number;
  readonly fogFarMult: number;
  readonly tintStrength: number;
}

const CLIMATE_LIGHTING: Readonly<Record<AdventureRegionId, ClimateLightingSpec>> = {
  royal_citadel: {
    // Crisp sunlit fairytale daylight with rich luminous sky-azure aerial perspective
    dirTint: 0xffefc8,
    dirIntensityMult: 1.04,
    hemiSky: 0x76c8ff,
    hemiGround: 0x569a52,
    hemiIntensity: 0.44,
    fogTint: 0x9cd2ff,
    fogNearMult: 1.18,
    fogFarMult: 1.24,
    tintStrength: 0.72,
  },
  mushroom_woods: {
    // Enchanting bioluminescent valley with luminous emerald-aqua fairy mist
    dirTint: 0xd8f8da,
    dirIntensityMult: 0.92,
    hemiSky: 0x5ecdb2,
    hemiGround: 0x2c6b44,
    hemiIntensity: 0.48,
    fogTint: 0x66c8b4,
    fogNearMult: 0.84,
    fogFarMult: 0.82,
    tintStrength: 0.72,
  },
  blossom_valley: {
    // Radiant spring sunlight with soft rosy-sakura storybook haze
    dirTint: 0xffe8e6,
    dirIntensityMult: 1.02,
    hemiSky: 0xb2ceff,
    hemiGround: 0x6ca864,
    hemiIntensity: 0.46,
    fogTint: 0xf4c2e4,
    fogNearMult: 1.08,
    fogFarMult: 1.12,
    tintStrength: 0.7,
  },
  crystal_sanctum: {
    // Sparkling alpine brilliance with crisp icy sapphire-blue air & sculpted snow contrast
    dirTint: 0xe8f6ff,
    dirIntensityMult: 1.0,
    hemiSky: 0x84ccff,
    hemiGround: 0xa6d6f5,
    hemiIntensity: 0.46,
    fogTint: 0x9ed8ff,
    fogNearMult: 1.04,
    fogFarMult: 1.02,
    tintStrength: 0.74,
  },
  mermaid_lagoon: {
    // Sun-drenched Caribbean fantasy coast with radiant tropical aqua bounce
    dirTint: 0xfff6dc,
    dirIntensityMult: 1.04,
    hemiSky: 0x56d4ff,
    hemiGround: 0x32c4b8,
    hemiIntensity: 0.46,
    fogTint: 0x7ee2fa,
    fogNearMult: 1.14,
    fogFarMult: 1.18,
    tintStrength: 0.72,
  },
  candy_highlands: {
    // Storybook golden-hour sunlight with warm golden-peach alpenglow haze
    dirTint: 0xffd594,
    dirIntensityMult: 1.02,
    hemiSky: 0xffd2a4,
    hemiGround: 0x9e7456,
    hemiIntensity: 0.44,
    fogTint: 0xfac09a,
    fogNearMult: 1.08,
    fogFarMult: 1.1,
    tintStrength: 0.7,
  },
  starlight_peaks: {
    // Dreamy royal twilight with luminous starlight violet-aurora mist
    dirTint: 0xc8d4ff,
    dirIntensityMult: 0.92,
    hemiSky: 0x828cff,
    hemiGround: 0x454680,
    hemiIntensity: 0.46,
    fogTint: 0x8684e0,
    fogNearMult: 0.96,
    fogFarMult: 0.94,
    tintStrength: 0.74,
  },
  fairy_realm: {
    // Enchanted twilight-sunset glow with rosy-lilac sky bounce & pearlescent pink fairy mist
    dirTint: 0xffe0f2,
    dirIntensityMult: 1.04,
    hemiSky: 0xffb8f6,
    hemiGround: 0x8ad4a4,
    hemiIntensity: 0.48,
    fogTint: 0xf7b8eb,
    fogNearMult: 1.06,
    fogFarMult: 1.08,
    tintStrength: 0.72,
  },
  noel_village: {
    dirTint: 0xffead6,
    dirIntensityMult: 0.9,
    hemiSky: 0x9ccaff,
    hemiGround: 0x7898ac,
    hemiIntensity: 0.48,
    fogTint: 0xb3d2ed,
    fogNearMult: 0.94,
    fogFarMult: 0.92,
    tintStrength: 0.76,
  },
};

interface SkyEnvPalette {
  readonly zenith: number;
  readonly midSky: number;
  readonly horizon: number;
  readonly ground: number;
  readonly nadir: number;
  readonly sunGlow: number;
  readonly sunDiscRgb: readonly [number, number, number];
  readonly cloudRgb: readonly [number, number, number];
}

const SKY_ENV_PALETTES: Readonly<Record<VisualTheme, SkyEnvPalette>> = {
  honeycomb_arena: {
    zenith: 0x1b6fe8,
    midSky: 0x6ecbff,
    horizon: 0xffdfb0,
    ground: 0x4b9450,
    nadir: 0x2f6a3b,
    sunGlow: 0xffd98a,
    sunDiscRgb: [4.8, 3.9, 2.5],
    cloudRgb: [1.42, 1.32, 1.18],
  },
  candy_island: {
    zenith: 0x5868d4,
    midSky: 0xc292e8,
    horizon: 0xffd2cc,
    ground: 0x8e6b86,
    nadir: 0x563d58,
    sunGlow: 0xffcc96,
    sunDiscRgb: [4.0, 3.0, 2.3],
    cloudRgb: [1.38, 1.18, 1.24],
  },
  crystal_garden: {
    zenith: 0x0c0524,
    midSky: 0x220f4a,
    horizon: 0x4b2470,
    ground: 0x120828,
    nadir: 0x090416,
    sunGlow: 0x8a5cd8,
    sunDiscRgb: [1.8, 1.5, 2.8],
    cloudRgb: [0.55, 0.38, 0.82],
  },
  starlight_galaxy: {
    zenith: 0x050a20,
    midSky: 0x0e1d4a,
    horizon: 0x1d3b68,
    ground: 0x081028,
    nadir: 0x040814,
    sunGlow: 0x4ea4e8,
    sunDiscRgb: [1.6, 2.1, 3.2],
    cloudRgb: [0.38, 0.62, 0.92],
  },
};

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * The renderer rig: WebGL renderer, scene graph, player-following adaptive
 * isometric camera with level-based zoom & smooth DualSense Right-Stick tilt,
 * theme-aware lighting & anti-glare bloom + OutputPass pipeline.
 */
export class SceneRig {
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  private readonly viewport = { width: 0, height: 0 };
  private viewportDirty = true;

  private readonly renderer: WebGLRenderer;
  private readonly pmremGenerator: PMREMGenerator;
  private readonly envTargets = new Map<VisualTheme, WebGLRenderTarget>();
  private readonly composer: EffectComposer;
  private readonly bloomPass: UnrealBloomPass;
  private readonly outputPass: OutputPass;
  private readonly fog: Fog;

  private readonly ambientLight: AmbientLight;
  private readonly dirLight: DirectionalLight;
  private readonly hemiLight: HemisphereLight;
  private readonly fillLight: PointLight;
  private readonly accentLight: PointLight;

  private readonly ambientGeometry = new OctahedronGeometry(0.13, 0);
  private readonly ambientMaterial = new MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  private readonly ambientMesh: InstancedMesh;
  private readonly motes: AmbientMote[] = [];
  private readonly scratchMatrix = new Matrix4();
  private readonly scratchPos = new Vector3();
  private readonly scratchScale = new Vector3();
  private readonly scratchEuler = new Euler();
  private readonly scratchQuat = new Quaternion();
  private readonly scratchColor = new Color();

  private readonly cameraDir = new Vector3(0, 17, 10.5);
  private readonly vistaDir = new Vector3(0, 5.0, 27.0).normalize();
  private readonly blendedDir = new Vector3();
  private readonly scratchFollowPos = new Vector3();
  private readonly scratchFollowLook = new Vector3();
  private readonly scratchOrbitPos = new Vector3();
  private readonly scratchOrbitLook = new Vector3();
  private readonly baseDistance: number;
  private fittedDistance = 20;

  private currentFollowX = 0;
  private currentFollowZ = 0;
  private hasSnappedFollow = false;

  private targetZoom = 1;
  private currentZoom = 1;
  private zoomPulse = 0;
  private aerialAltitude = 0;
  private extraZoomTarget = 0;
  private extraZoom = 0;
  private vistaTarget = DEFAULT_ADVENTURE_VISTA;
  private vistaBlend = DEFAULT_ADVENTURE_VISTA;
  private panoramicMode = false;
  private introOrbitActive = false;
  private introOrbitBlend = 0;
  private introOrbitAngle = -0.18;
  private hasSnappedIntro = false;

  private targetLookX = 0;
  private targetLookZ = 0;
  private currentLookX = 0;
  private currentLookZ = 0;

  private shakeIntensity = 0;
  private shakeDuration = 0;
  private shakeTimer = 0;
  private shakePhase = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;
  private shakeOffsetZ = 0;

  private baseAmbientOpacity = 0.72;
  private baseFillIntensity = 0.28;
  private baseAccentIntensity = 0.24;

  private currentTheme: VisualTheme = 'honeycomb_arena';
  private targetClimateRegion: AdventureRegionId = 'royal_citadel';

  private readonly curDirColor = new Color();
  private readonly targetDirColor = new Color();
  private curDirIntensity = 0.92;
  private targetDirIntensity = 0.92;

  private readonly curHemiSky = new Color();
  private readonly targetHemiSky = new Color();
  private readonly curHemiGround = new Color();
  private readonly targetHemiGround = new Color();
  private curHemiIntensity = 0.44;
  private targetHemiIntensity = 0.44;

  private readonly curFogColor = new Color();
  private readonly targetFogColor = new Color();
  private readonly curBgColor = new Color();
  private readonly targetBgColor = new Color();
  private curFogNearMult = 1;
  private targetFogNearMult = 1;
  private curFogFarMult = 1;
  private targetFogFarMult = 1;
  private readonly scratchClimateColor = new Color();

  constructor(
    private readonly container: HTMLElement,
    private readonly viewHalfExtent = 11.5,
  ) {
    const w = Math.max(1, container.clientWidth || window.innerWidth || 800);
    const h = Math.max(1, container.clientHeight || window.innerHeight || 600);

    this.baseDistance = this.cameraDir.length();
    this.cameraDir.normalize();

    this.renderer = new WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.98;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    container.appendChild(this.renderer.domElement);

    this.pmremGenerator = new PMREMGenerator(this.renderer);

    const palette = THEMES[this.currentTheme];
    this.scene.background = new Color(palette.background);
    this.fog = new Fog(palette.fogColor, FOG_NEAR, FOG_FAR);
    this.scene.fog = this.fog;

    this.camera = new PerspectiveCamera(FOV, w / h, 0.1, CAMERA_FAR);

    this.ambientLight = new AmbientLight(palette.ambientColor, palette.ambientIntensity * 0.14);
    this.scene.add(this.ambientLight);

    this.dirLight = new DirectionalLight(palette.dirColor, palette.dirIntensity * 2.12);
    this.dirLight.position.set(SUN_OFFSET_X, SUN_OFFSET_Y, SUN_OFFSET_Z);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.set(SHADOW_MAP_SIZE, SHADOW_MAP_SIZE);
    this.dirLight.shadow.camera.left = -SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.right = SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.top = SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.bottom = -SHADOW_FRUSTUM_HALF;
    this.dirLight.shadow.camera.near = 10;
    this.dirLight.shadow.camera.far = 250;
    this.dirLight.shadow.camera.updateProjectionMatrix();
    this.dirLight.shadow.bias = -0.00045;
    this.dirLight.shadow.normalBias = 0.045;
    this.dirLight.shadow.radius = 2.4;
    this.scene.add(this.dirLight);
    this.scene.add(this.dirLight.target);

    this.hemiLight = new HemisphereLight(0x76c8ff, 0x569a52, 0.44);
    this.scene.add(this.hemiLight);

    this.fillLight = new PointLight(palette.fillColor, palette.fillIntensity, 64);
    this.fillLight.position.set(-10, 8, -9);
    this.scene.add(this.fillLight);

    this.accentLight = new PointLight(palette.accentColor, palette.accentIntensity, 64);
    this.accentLight.position.set(10, 7, 10);
    this.scene.add(this.accentLight);

    this.ambientMesh = new InstancedMesh(
      this.ambientGeometry,
      this.ambientMaterial,
      AMBIENT_PARTICLE_COUNT,
    );
    this.ambientMesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.ambientMesh.frustumCulled = false;
    this.initAmbientMotes();
    this.scene.add(this.ambientMesh);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new Vector2(w, h), 0.26, 0.5, 0.96);
    this.composer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.setTheme(this.currentTheme);
    this.fitCamera();
  }

  /** Apply a visual theme to background, fog, lights, PMREM sky IBL, bloom & ambient motes. */
  setTheme(theme: VisualTheme): void {
    this.currentTheme = theme;
    const palette = THEMES[theme];

    this.ambientLight.color.setHex(palette.ambientColor);
    this.fillLight.color.setHex(palette.fillColor);
    this.accentLight.color.setHex(palette.accentColor);

    const envTarget = this.getOrBuildThemeEnvironment(theme);
    this.scene.environment = envTarget.texture;
    this.scene.environmentIntensity =
      theme === 'honeycomb_arena' ? 0.54 : theme === 'candy_island' ? 0.58 : 0.34;

    this.recomputeClimateTargets();
    this.applyClimateImmediate();

    // Sculpted ACES filmic exposure, crisp shadows & selective HDR bloom (lights/sparkles only).
    if (theme === 'honeycomb_arena') {
      this.renderer.toneMappingExposure = 0.98;
      this.ambientLight.intensity = palette.ambientIntensity * 0.14;
      this.bloomPass.threshold = 0.96;
      this.bloomPass.strength = 0.26;
      this.bloomPass.radius = 0.5;
      this.baseAmbientOpacity = 0.62;
      this.baseFillIntensity = palette.fillIntensity * 0.8;
      this.baseAccentIntensity = palette.accentIntensity * 0.8;
    } else if (theme === 'candy_island') {
      this.renderer.toneMappingExposure = 0.98;
      this.ambientLight.intensity = palette.ambientIntensity * 0.26;
      this.bloomPass.threshold = 0.9;
      this.bloomPass.strength = 0.3;
      this.bloomPass.radius = 0.52;
      this.baseAmbientOpacity = 0.72;
      this.baseFillIntensity = palette.fillIntensity * 0.95;
      this.baseAccentIntensity = palette.accentIntensity * 0.95;
    } else {
      this.renderer.toneMappingExposure = 0.98;
      this.ambientLight.intensity = palette.ambientIntensity * 0.24;
      this.bloomPass.threshold = 0.82;
      this.bloomPass.strength = 0.42;
      this.bloomPass.radius = 0.54;
      this.baseAmbientOpacity = 0.84;
      this.baseFillIntensity = palette.fillIntensity * 0.65;
      this.baseAccentIntensity = palette.accentIntensity * 0.65;
    }
    this.ambientMaterial.opacity = this.baseAmbientOpacity;
    this.fillLight.intensity = this.baseFillIntensity;
    this.accentLight.intensity = this.baseAccentIntensity;

    const paletteColors = palette.ambientColors;
    for (let i = 0; i < AMBIENT_PARTICLE_COUNT; i++) {
      const hex = paletteColors[i % paletteColors.length] ?? 0xffffff;
      this.scratchColor.setHex(hex);
      this.ambientMesh.setColorAt(i, this.scratchColor);
    }
    if (this.ambientMesh.instanceColor) {
      this.ambientMesh.instanceColor.needsUpdate = true;
    }
  }

  /** Trigger a smoothly damped camera impact shake (in world units). */
  triggerShake(intensity: number, durationSec = 0.26): void {
    if (!Number.isFinite(intensity) || !Number.isFinite(durationSec)) return;
    const safeIntensity = clamp(intensity, 0, 1.5);
    const safeDuration = clamp(durationSec, 0.05, 1.5);
    if (safeIntensity <= 0) return;

    const currentEnvelope =
      this.shakeTimer > 0 && this.shakeDuration > 0
        ? this.shakeIntensity * (this.shakeTimer / this.shakeDuration)
        : 0;
    this.shakeIntensity = Math.max(currentEnvelope, safeIntensity);
    this.shakeDuration = safeDuration;
    this.shakeTimer = safeDuration;
  }

  /** Trigger a smoothly damped zoom pulse (negative = punch in, positive = kick out). */
  triggerZoomPulse(amount: number): void {
    if (!Number.isFinite(amount)) return;
    this.zoomPulse = clamp(this.zoomPulse + amount, -0.16, 0.2);
  }

  /** Smoothly pull the camera back (e.g. `0.85` = 85% farther) for panoramic vistas & sightseeing tours. */
  setExtraZoom(amount: number): void {
    this.extraZoomTarget = Number.isFinite(amount) ? clamp(amount, 0, 1.15) : 0;
  }

  /** Smoothly tilt toward a panoramic horizon vista (`0..1`) around colossal landmarks & aerial flight. */
  setVistaBlend(amount: number): void {
    this.vistaTarget = Number.isFinite(amount) ? clamp(amount, 0, 1) : DEFAULT_ADVENTURE_VISTA;
  }

  /** Toggle cinematic panoramic horizon mode (`0.72` smooth horizon lock). */
  setPanoramicMode(enabled: boolean): void {
    this.panoramicMode = enabled;
  }

  /** Flip cinematic panoramic horizon mode and return the new state. */
  togglePanoramicMode(): boolean {
    this.panoramicMode = !this.panoramicMode;
    return this.panoramicMode;
  }

  /** Whether cinematic panoramic horizon mode is currently enabled. */
  isPanoramicMode(): boolean {
    return this.panoramicMode;
  }

  /** Enable or disable the title-screen panoramic intro orbit around Central Royal Castle. */
  setIntroOrbit(active: boolean): void {
    if (active && !this.introOrbitActive && !this.hasSnappedIntro) {
      this.introOrbitBlend = 1;
      this.hasSnappedIntro = true;
    }
    this.introOrbitActive = active;
  }

  /** Set normalized camera look offset (-1..1) from DualSense Right Stick. */
  setCameraLook(nx: number, ny: number): void {
    const safeX = Number.isFinite(nx) ? clamp(nx, -1, 1) : 0;
    const safeY = Number.isFinite(ny) ? clamp(ny, -1, 1) : 0;
    this.targetLookX = safeX * MAX_LOOK_OFFSET;
    this.targetLookZ = safeY * MAX_LOOK_OFFSET;
  }

  /** Snap the camera immediately to a world position (e.g. initial spawn, wrap, reset). */
  snapFollowTarget(x: number, z: number, playerLevel = 5): void {
    this.currentFollowX = x;
    this.currentFollowZ = z;
    this.hasSnappedFollow = true;
    this.targetZoom = this.computeZoomScale(playerLevel);
    this.currentZoom = this.targetZoom;
    this.zoomPulse = 0;
    this.aerialAltitude = 0;
    const baseVista = this.panoramicMode ? PANORAMIC_VISTA_BLEND : DEFAULT_ADVENTURE_VISTA;
    this.vistaTarget = baseVista;
    this.vistaBlend = baseVista;
    this.introOrbitBlend = this.introOrbitActive ? 1 : 0;
    this.shakeTimer = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.shakeOffsetZ = 0;
    this.applyCameraTransform();
  }

  /** Update smooth player-following camera, level zoom, look tilt, shake & ambient motes. */
  update(
    elapsed: number,
    delta: number,
    followX = 0,
    followZ = 0,
    playerLevel = 5,
    aerialAltitude = 0,
  ): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    const lookSmooth = 1 - Math.exp(-9 * dt);
    this.currentLookX += (this.targetLookX - this.currentLookX) * lookSmooth;
    this.currentLookZ += (this.targetLookZ - this.currentLookZ) * lookSmooth;

    const dx = followX - this.currentFollowX;
    const dz = followZ - this.currentFollowZ;
    if (!this.hasSnappedFollow || dx * dx + dz * dz > SNAP_DISTANCE_SQ) {
      this.currentFollowX = followX;
      this.currentFollowZ = followZ;
      this.hasSnappedFollow = true;
    } else {
      const followSmooth = 1 - Math.exp(-14 * dt);
      this.currentFollowX += dx * followSmooth;
      this.currentFollowZ += dz * followSmooth;
    }

    this.aerialAltitude = Math.max(0, aerialAltitude);
    this.targetZoom = this.computeZoomScale(playerLevel);
    const zoomSmooth = 1 - Math.exp(-5 * dt);
    this.currentZoom += (this.targetZoom - this.currentZoom) * zoomSmooth;
    this.extraZoom += (this.extraZoomTarget - this.extraZoom) * (1 - Math.exp(-3.2 * dt));
    const effectiveVistaTarget = this.panoramicMode ? PANORAMIC_VISTA_BLEND : this.vistaTarget;
    this.vistaBlend += (effectiveVistaTarget - this.vistaBlend) * (1 - Math.exp(-3.2 * dt));

    if (this.introOrbitActive) {
      this.introOrbitAngle += INTRO_ORBIT_SPEED * dt;
    }
    const introTarget = this.introOrbitActive ? 1 : 0;
    const introRate = this.introOrbitActive ? 3.2 : 2.6;
    this.introOrbitBlend += (introTarget - this.introOrbitBlend) * (1 - Math.exp(-introRate * dt));
    if (!this.introOrbitActive && this.introOrbitBlend < 1e-4) {
      this.introOrbitBlend = 0;
    } else if (this.introOrbitActive && this.introOrbitBlend > 0.9999) {
      this.introOrbitBlend = 1;
    }

    if (this.zoomPulse !== 0) {
      this.zoomPulse *= Math.exp(-9 * dt);
      if (Math.abs(this.zoomPulse) < 1e-4) this.zoomPulse = 0;
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      const ratio = this.shakeDuration > 0 ? this.shakeTimer / this.shakeDuration : 0;
      const amp = this.shakeIntensity * ratio * ratio;
      this.shakePhase += dt * 46;
      this.shakeOffsetX =
        (Math.sin(this.shakePhase * 1.13) * 0.65 + Math.cos(this.shakePhase * 2.37) * 0.35) * amp;
      this.shakeOffsetY =
        (Math.cos(this.shakePhase * 1.57) * 0.6 + Math.sin(this.shakePhase * 2.71) * 0.4) *
        amp *
        0.65;
      this.shakeOffsetZ =
        (Math.sin(this.shakePhase * 1.89 + 1.1) * 0.65 + Math.cos(this.shakePhase * 2.93) * 0.35) *
        amp;
    } else if (this.shakeOffsetX !== 0 || this.shakeOffsetY !== 0 || this.shakeOffsetZ !== 0) {
      const settle = Math.exp(-26 * dt);
      this.shakeOffsetX *= settle;
      this.shakeOffsetY *= settle;
      this.shakeOffsetZ *= settle;
      if (
        Math.abs(this.shakeOffsetX) < 1e-4 &&
        Math.abs(this.shakeOffsetY) < 1e-4 &&
        Math.abs(this.shakeOffsetZ) < 1e-4
      ) {
        this.shakeOffsetX = 0;
        this.shakeOffsetY = 0;
        this.shakeOffsetZ = 0;
      }
    }

    this.fillLight.intensity = this.baseFillIntensity * (1 + 0.06 * Math.sin(elapsed * 1.6));
    this.accentLight.intensity =
      this.baseAccentIntensity * (1 + 0.07 * Math.cos(elapsed * 1.9 + 0.8));

    this.updateClimateLighting(dt);
    this.applyCameraTransform();
    this.updateAmbientMotes(elapsed);
  }

  /** Set target kingdom climate region for smooth directional/hemisphere/fog blending. */
  setClimateRegion(regionId: AdventureRegionId): void {
    if (this.targetClimateRegion === regionId) return;
    this.targetClimateRegion = regionId;
    this.recomputeClimateTargets();
  }

  /** Render one frame through the bloom composer. */
  render(): void {
    this.composer.render();
  }

  /** Effective viewport dimensions for 2D UI projection. */
  getViewportSize(): { width: number; height: number } {
    // Cached: reading clientWidth/clientHeight every call forces a synchronous layout
    // whenever the DOM HUD is dirty (this runs per frame for survival arrows).
    if (this.viewportDirty) {
      this.viewport.width = this.container.clientWidth || window.innerWidth;
      this.viewport.height = this.container.clientHeight || window.innerHeight;
      this.viewportDirty = false;
    }
    return this.viewport;
  }

  /** Current world-space focus point `(followX, followZ)`. */
  getFollowTarget(target = new Vector3()): Vector3 {
    return target.set(this.currentFollowX, 0, this.currentFollowZ);
  }

  /** Current smooth zoom scale (`1.0 .. 1.55`). */
  getZoomScale(): number {
    return this.currentZoom;
  }

  /** Normalized world-space direction pointing toward the primary directional sun. */
  getSunDirection(out = new Vector3()): Vector3 {
    return out.copy(SUN_DIR);
  }

  /** Match renderer, composer and camera to the current window size. */
  resize(): void {
    this.viewportDirty = true;
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    this.fitCamera();
  }

  dispose(): void {
    this.scene.environment = null;
    for (const target of this.envTargets.values()) {
      target.dispose();
    }
    this.envTargets.clear();
    this.pmremGenerator.dispose();

    this.scene.remove(this.ambientMesh);
    this.scene.remove(this.ambientLight);
    this.scene.remove(this.dirLight);
    this.scene.remove(this.dirLight.target);
    this.scene.remove(this.hemiLight);
    this.scene.remove(this.fillLight);
    this.scene.remove(this.accentLight);
    this.ambientLight.dispose();
    this.dirLight.dispose();
    this.hemiLight.dispose();
    this.fillLight.dispose();
    this.accentLight.dispose();
    this.ambientGeometry.dispose();
    this.ambientMaterial.dispose();
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Bake (and cache) a procedural sky-dome + sun + horizon + earth-bounce PMREM environment map. */
  private getOrBuildThemeEnvironment(theme: VisualTheme): WebGLRenderTarget {
    const existing = this.envTargets.get(theme);
    if (existing) return existing;

    const spec = SKY_ENV_PALETTES[theme];
    const envScene = new Scene();
    const disposables: { dispose(): void }[] = [];

    // 1. Procedural Sky + Horizon Mie Glow + Earth Bounce dome (vertex-colored, zero shader risk)
    const domeGeo = new SphereGeometry(42, 32, 20);
    const pos = domeGeo.getAttribute('position');
    const colors = new Float32Array(pos.count * 3);

    const zenithCol = new Color(spec.zenith);
    const midSkyCol = new Color(spec.midSky);
    const horizonCol = new Color(spec.horizon);
    const groundCol = new Color(spec.ground);
    const nadirCol = new Color(spec.nadir);
    const sunGlowCol = new Color(spec.sunGlow);
    const tmpCol = new Color();
    const tmpDir = new Vector3();

    for (let i = 0; i < pos.count; i++) {
      tmpDir.set(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
      const ny = tmpDir.y;

      if (ny >= 0) {
        if (ny < 0.26) {
          const t = Math.pow(ny / 0.26, 0.7);
          tmpCol.copy(horizonCol).lerp(midSkyCol, t);
        } else {
          const t = Math.pow((ny - 0.26) / 0.74, 0.82);
          tmpCol.copy(midSkyCol).lerp(zenithCol, t);
        }
        // Warm golden Mie solar forward-scattering glow around the sun azimuth
        const sunDot = Math.max(0, tmpDir.dot(SUN_DIR));
        const mieHalo = Math.pow(sunDot, 4.2) * 0.65;
        if (mieHalo > 0.001) {
          tmpCol.lerp(sunGlowCol, Math.min(0.88, mieHalo));
        }
      } else {
        const down = Math.min(1, -ny);
        const horizonBlend = Math.pow(down, 0.38);
        tmpCol.copy(horizonCol).lerp(groundCol, Math.min(1, horizonBlend * 1.18));
        if (down > 0.32) {
          tmpCol.lerp(nadirCol, (down - 0.32) / 0.68);
        }
      }

      colors[i * 3] = tmpCol.r;
      colors[i * 3 + 1] = tmpCol.g;
      colors[i * 3 + 2] = tmpCol.b;
    }
    domeGeo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    const domeMat = new MeshBasicMaterial({ vertexColors: true, side: BackSide });
    envScene.add(new Mesh(domeGeo, domeMat));
    disposables.push(domeGeo, domeMat);

    // 2. HDR Solar / Lunar specular disc & soft atmospheric corona for crisp water/metal glints
    const sunGeo = new SphereGeometry(3.6, 16, 12);
    const sunMat = new MeshBasicMaterial({ color: 0xffffff });
    sunMat.color.setRGB(spec.sunDiscRgb[0], spec.sunDiscRgb[1], spec.sunDiscRgb[2]);
    const sunMesh = new Mesh(sunGeo, sunMat);
    sunMesh.position.copy(SUN_DIR).multiplyScalar(31);
    envScene.add(sunMesh);
    disposables.push(sunGeo, sunMat);

    const coronaGeo = new SphereGeometry(9.6, 16, 12);
    const coronaMat = new MeshBasicMaterial({
      color: spec.sunGlow,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    const coronaMesh = new Mesh(coronaGeo, coronaMat);
    coronaMesh.position.copy(SUN_DIR).multiplyScalar(33);
    envScene.add(coronaMesh);
    disposables.push(coronaGeo, coronaMat);

    // 3. Soft sunlit golden-ivory sky-cloud / aurora specular bounce cards for rich reflections
    const patchGeo = new SphereGeometry(6.5, 12, 8);
    const patchMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
    });
    patchMat.color.setRGB(spec.cloudRgb[0], spec.cloudRgb[1], spec.cloudRgb[2]);
    disposables.push(patchGeo, patchMat);

    const patchPositions: readonly [number, number, number, number, number, number][] = [
      [18, 16, -24, 1.95, 0.55, 1.15],
      [-22, 13, -18, 1.75, 0.5, 1.05],
      [25, 11, 14, 1.65, 0.52, 1.2],
      [-8, 22, 22, 1.85, 0.48, 1.05],
      [-24, 8, 18, 2.0, 0.45, 1.15],
    ];
    for (let i = 0; i < patchPositions.length; i++) {
      const p = patchPositions[i]!;
      const patch = new Mesh(patchGeo, patchMat);
      patch.position.set(p[0], p[1], p[2]);
      patch.scale.set(p[3], p[4], p[5]);
      envScene.add(patch);
    }

    const target = this.pmremGenerator.fromScene(envScene, 0.032);
    for (let i = 0; i < disposables.length; i++) {
      disposables[i]!.dispose();
    }
    this.envTargets.set(theme, target);
    return target;
  }

  private recomputeClimateTargets(): void {
    const palette = THEMES[this.currentTheme];
    const spec = CLIMATE_LIGHTING[this.targetClimateRegion];
    const isDarkTheme =
      this.currentTheme === 'crystal_garden' || this.currentTheme === 'starlight_galaxy';
    const isPastelTheme = this.currentTheme === 'candy_island';

    const dirMix = isDarkTheme ? 0.12 : spec.tintStrength * 0.82;
    const hemiMix = isDarkTheme ? 0.82 : 0.2;
    const hemiScale = isDarkTheme ? 0.42 : isPastelTheme ? 0.82 : 0.76;
    const sunKeyScale = isDarkTheme ? 0.84 : isPastelTheme ? 1.85 : 2.12;

    this.targetDirColor
      .setHex(palette.dirColor)
      .lerp(
        this.scratchClimateColor.setHex(isDarkTheme ? palette.ambientColor : spec.dirTint),
        dirMix,
      );
    this.targetDirIntensity = palette.dirIntensity * sunKeyScale * spec.dirIntensityMult;

    this.targetHemiSky
      .setHex(spec.hemiSky)
      .lerp(this.scratchClimateColor.setHex(palette.ambientColor), hemiMix);
    this.targetHemiGround
      .setHex(spec.hemiGround)
      .lerp(this.scratchClimateColor.setHex(palette.floorBase), isDarkTheme ? 0.88 : hemiMix);
    this.targetHemiIntensity = spec.hemiIntensity * hemiScale;

    if (isDarkTheme) {
      // Never mix bright daylight fog tints into night themes; keep deep midnight indigo/sapphire
      this.scratchClimateColor.setHex(spec.fogTint).multiplyScalar(0.14);
      this.targetFogColor.setHex(palette.fogColor).lerp(this.scratchClimateColor, 0.12);
      this.targetBgColor.setHex(palette.background).lerp(this.scratchClimateColor, 0.08);
    } else {
      const fogMix = isPastelTheme
        ? spec.tintStrength * 0.65
        : Math.min(0.88, spec.tintStrength * 1.24);
      this.targetFogColor
        .setHex(palette.fogColor)
        .lerp(this.scratchClimateColor.setHex(spec.fogTint), fogMix);
      this.targetBgColor
        .setHex(palette.background)
        .lerp(this.scratchClimateColor.setHex(spec.fogTint), fogMix);
    }
    this.targetFogNearMult = spec.fogNearMult;
    this.targetFogFarMult = spec.fogFarMult;
  }

  private applyClimateImmediate(): void {
    this.curDirColor.copy(this.targetDirColor);
    this.curDirIntensity = this.targetDirIntensity;
    this.curHemiSky.copy(this.targetHemiSky);
    this.curHemiGround.copy(this.targetHemiGround);
    this.curHemiIntensity = this.targetHemiIntensity;
    this.curFogColor.copy(this.targetFogColor);
    this.curBgColor.copy(this.targetBgColor);
    this.curFogNearMult = this.targetFogNearMult;
    this.curFogFarMult = this.targetFogFarMult;
    this.syncClimateObjects();
  }

  private updateClimateLighting(dt: number): void {
    const smooth = 1 - Math.exp(-1.8 * dt);
    this.curDirColor.lerp(this.targetDirColor, smooth);
    this.curDirIntensity += (this.targetDirIntensity - this.curDirIntensity) * smooth;
    this.curHemiSky.lerp(this.targetHemiSky, smooth);
    this.curHemiGround.lerp(this.targetHemiGround, smooth);
    this.curHemiIntensity += (this.targetHemiIntensity - this.curHemiIntensity) * smooth;
    this.curFogColor.lerp(this.targetFogColor, smooth);
    this.curBgColor.lerp(this.targetBgColor, smooth);
    this.curFogNearMult += (this.targetFogNearMult - this.curFogNearMult) * smooth;
    this.curFogFarMult += (this.targetFogFarMult - this.curFogFarMult) * smooth;
    this.syncClimateObjects();
  }

  private syncClimateObjects(): void {
    this.dirLight.color.copy(this.curDirColor);
    this.dirLight.intensity = this.curDirIntensity;
    this.hemiLight.color.copy(this.curHemiSky);
    this.hemiLight.groundColor.copy(this.curHemiGround);
    this.hemiLight.intensity = this.curHemiIntensity;
    this.fog.color.copy(this.curFogColor);
    (this.scene.background as Color).copy(this.curBgColor);
  }

  private computeZoomScale(level: number): number {
    return clamp(1 + Math.sqrt(Math.max(0, level - 5)) * 0.045, 1, 1.55);
  }

  private initAmbientMotes(): void {
    for (let i = 0; i < AMBIENT_PARTICLE_COUNT; i++) {
      const frac = (i + 0.5) / AMBIENT_PARTICLE_COUNT;
      const baseAngle = i * 2.3999632;
      const radius = 8 + frac * 18;
      const baseY = -0.2 + ((i * 7) % 11) * 0.55;
      this.motes.push({
        baseAngle,
        radius,
        baseY,
        speed: 0.05 + (i % 5) * 0.018,
        bobSpeed: 0.9 + (i % 4) * 0.35,
        phase: i * 0.73,
        scale: 0.55 + (i % 5) * 0.16,
        spinSpeed: 0.7 + (i % 3) * 0.5,
      });
      this.scratchColor.setHex(0xffffff);
      this.ambientMesh.setColorAt(i, this.scratchColor);
    }
    if (this.ambientMesh.instanceColor) {
      this.ambientMesh.instanceColor.needsUpdate = true;
    }
  }

  private updateAmbientMotes(elapsed: number): void {
    const style = THEMES[this.currentTheme].particleStyle;
    this.ambientMesh.position.set(this.currentFollowX, 0, this.currentFollowZ);
    this.ambientMaterial.opacity =
      this.baseAmbientOpacity * (0.86 + 0.14 * Math.sin(elapsed * 2.2));

    for (let i = 0; i < AMBIENT_PARTICLE_COUNT; i++) {
      const m = this.motes[i];
      if (!m) continue;

      let angle = m.baseAngle + elapsed * m.speed;
      let y = m.baseY + Math.sin(elapsed * m.bobSpeed + m.phase) * 0.85;
      let r = m.radius * this.currentZoom;
      let s = m.scale;

      const shimmer =
        0.78 + 0.34 * (0.5 + 0.5 * Math.sin(elapsed * (3.2 + (i % 5) * 0.65) + m.phase * 1.9));

      if (style === 'stars') {
        angle = m.baseAngle + elapsed * 0.012;
        y = 1.2 + ((i * 11) % 14) * 0.55;
        r = (11 + (i % 12) * 1.4) * this.currentZoom;
        s = m.scale * (0.55 + 0.55 * (0.5 + 0.5 * Math.sin(elapsed * 2.6 + m.phase))) * shimmer;
      } else if (style === 'bubbles') {
        const rise = ((elapsed * 0.55 + m.phase) % 7) - 0.3;
        y = rise;
        r = m.radius * this.currentZoom + Math.sin(elapsed * 0.8 + m.phase) * 0.6;
        s = m.scale * (0.88 + 0.24 * Math.sin(elapsed * 2.4 + m.phase)) * shimmer;
      } else if (style === 'pollen') {
        angle = m.baseAngle + elapsed * m.speed * 0.65;
        y = 0.6 + ((i * 5) % 9) * 0.48 + Math.sin(elapsed * 1.6 + m.phase) * 0.45;
        s = m.scale * 0.86 * (0.76 + 0.36 * Math.sin(elapsed * 2.5 + m.phase)) * shimmer;
      } else {
        s = m.scale * (0.72 + 0.4 * (0.5 + 0.5 * Math.sin(elapsed * 3.1 + m.phase))) * shimmer;
      }

      this.scratchPos.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
      this.scratchScale.set(s, s, s);
      this.scratchEuler.set(
        elapsed * m.spinSpeed * 0.55 + m.phase,
        elapsed * m.spinSpeed + m.phase,
        0,
      );
      this.scratchQuat.setFromEuler(this.scratchEuler);
      this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
      this.ambientMesh.setMatrixAt(i, this.scratchMatrix);
    }
    this.ambientMesh.instanceMatrix.needsUpdate = true;
  }

  private fitCamera(): void {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (w <= 0 || h <= 0) return;
    const distance = cameraFitDistance(w / h, this.baseDistance, this.viewHalfExtent, FOV);
    if (!Number.isFinite(distance)) return;

    this.fittedDistance = distance;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.applyCameraTransform();
  }

  private applyCameraTransform(): void {
    const effectiveZoom = Math.max(0.78, this.currentZoom * (1 + this.extraZoom) + this.zoomPulse);
    const dist = this.fittedDistance * effectiveZoom;
    const scale = dist / this.baseDistance;
    this.fog.near = FOG_NEAR * scale * this.curFogNearMult;
    this.fog.far = FOG_FAR * scale * this.curFogFarMult;

    const vBlend = this.vistaBlend;
    this.blendedDir.copy(this.cameraDir);
    if (vBlend > 1e-4) {
      this.blendedDir.lerp(this.vistaDir, vBlend).normalize();
    }

    const lookX = this.currentFollowX + this.currentLookX + this.shakeOffsetX * 0.45;
    const lookY =
      (this.aerialAltitude > 0.005 ? this.aerialAltitude * 0.55 : 0) +
      vBlend * 14.5 +
      this.shakeOffsetY * 0.35;
    const lookZ =
      this.currentFollowZ + this.currentLookZ - vBlend * 22.0 + this.shakeOffsetZ * 0.45;

    const aerialY = this.aerialAltitude > 0.005 ? this.aerialAltitude * 1.5 : 0;
    const aerialZ = this.aerialAltitude > 0.005 ? this.aerialAltitude * 1.2 : 0;

    this.scratchFollowPos.set(
      this.currentFollowX + this.blendedDir.x * dist + this.currentLookX * 0.45 + this.shakeOffsetX,
      this.blendedDir.y * dist - this.currentLookZ * 0.2 + aerialY + this.shakeOffsetY,
      this.currentFollowZ +
        this.blendedDir.z * dist +
        this.currentLookZ * 0.3 +
        aerialZ +
        this.shakeOffsetZ,
    );
    this.scratchFollowLook.set(lookX, lookY, lookZ);

    if (this.introOrbitBlend > 1e-4) {
      const horizR = INTRO_ORBIT_RADIUS * Math.cos(INTRO_ORBIT_ELEV_RAD);
      const orbitY = INTRO_ORBIT_RADIUS * Math.sin(INTRO_ORBIT_ELEV_RAD);
      this.scratchOrbitPos.set(
        Math.sin(this.introOrbitAngle) * horizR,
        orbitY,
        Math.cos(this.introOrbitAngle) * horizR,
      );
      this.scratchOrbitLook.set(0, INTRO_LOOK_Y, 0);
      const b = this.introOrbitBlend;
      const smooth = b * b * (3 - 2 * b);
      this.scratchFollowPos.lerp(this.scratchOrbitPos, smooth);
      this.scratchFollowLook.lerp(this.scratchOrbitLook, smooth);
    }

    this.camera.position.copy(this.scratchFollowPos);
    this.camera.lookAt(this.scratchFollowLook);
    this.camera.updateMatrixWorld();

    // Player-following texel-snapped directional sun shadow frustum (zero allocations)
    const snappedSunX = Math.round(this.currentFollowX / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    const snappedSunZ = Math.round(this.currentFollowZ / SHADOW_TEXEL_SIZE) * SHADOW_TEXEL_SIZE;
    this.dirLight.target.position.set(snappedSunX, 0, snappedSunZ);
    this.dirLight.position.set(
      snappedSunX + SUN_OFFSET_X,
      SUN_OFFSET_Y,
      snappedSunZ + SUN_OFFSET_Z,
    );
    this.dirLight.target.updateMatrixWorld();

    this.fillLight.position.set(this.currentFollowX - 10, 8, this.currentFollowZ - 9);
    this.accentLight.position.set(this.currentFollowX + 10, 7, this.currentFollowZ + 10);
  }
}
