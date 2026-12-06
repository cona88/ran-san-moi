import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  CanvasTexture,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PointLight,
  RingGeometry,
  Shape,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  Vector2,
  Vector3,
  type Material,
  type Scene,
} from 'three';
import {
  CASTLE_ACTIVITIES,
  CASTLE_ROYAL_SETS,
  castleActivityPerformTicks,
  getCastleOutfitSpec,
} from '../core/castleInterior';
import { getActivePrincessPlaygroundSite } from '../core/outdoorActivities';
import type {
  CastleInteractionKind,
  GameState,
  ShelterKind,
  SignatureWeaponKind,
} from '../core/types';
import { PrincessFace3D } from './princessFace3d';
import {
  buildFairyBlossom,
  buildFairyWing,
  buildFlowingHair,
  buildLeafBodice,
  buildRoyalGown,
  createLeafPanelGeometry,
  type BuiltFlowingHair,
  type BuiltRoyalGown,
} from './princessOutfit3d';
import {
  addWeighted,
  createFairyPose,
  poseCastleActivity,
  poseCastleGlide,
  poseCastleIdle,
  poseCastleWalk,
  poseFlight,
  poseKartDrive,
  poseOutdoorMakeup,
  resetPose,
} from './princessPose';

const OUTDOOR_GROUND_Y = -0.39;
const KART_SEAT_WORLD_Y = OUTDOOR_GROUND_Y + 0.72;

/** Base hover height (world Y) of the pixie's feet when barely lifted. */
export const PRINCESS_BASE_Y = 0.5;
/** Extra height gained at full fairy altitude. */
export const PRINCESS_LIFT = 3.2;
/** Model scale of the Fairy Pixie. */
export const PRINCESS_SCALE = 2.25;
/** Top of the head and tiara, including spacing for the nameplate. */
const PRINCESS_MODEL_HEIGHT = 2.02;

const FX_PILLAR_HEIGHT = 10;
const HELIX_STAR_COUNT = 18;
const PETAL_COUNT = 8;
const PIXIE_DUST_COUNT = 16;
const SKIRT_PANELS = 8;
const SKIRT_PANEL_TILT = -0.34;
const BLOOM_DURATION = 1.35;
const TELEPORT_SNAP_DIST_SQ = 16;

const RIBBON_COLORS: readonly number[] = [0x8fdcff, 0xbaaeff, 0xf0fdff];
const FROST_GLOW = 0xc8ebff;

const DEFAULT_OUTFIT = {
  gownPrimaryHex: 0x53b6e6,
  gownSecondaryHex: 0x3159ab,
  gownGoldHex: 0xd7f2ff,
};

const DEFAULT_MAKEUP = {
  hairHex: 0xd1cbe8,
  hairHighlightHex: 0xfff8f4,
  irisHex: 0x4e90c5,
  blushHex: 0xf09aad,
  lipHex: 0xc66386,
  crownHex: 0xaacced,
  crownGemHex: 0x79def4,
};

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutBack(t: number): number {
  const c1 = 1.55;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function normalizeAngle(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

/**
 * Continuous 0..1 snake→fairy morph factor (0 = snake, 1 = fully fairy),
 * interpolated between simulation ticks with `alpha` for silky 60fps visuals.
 */
export function princessMorphFactor(state: GameState, alpha = 0): number {
  const stage = state.princessStage ?? 'snake';
  if (stage === 'snake') return 0;
  if (stage === 'princess') return 1;
  const max = Math.max(1, state.princessMaxTicks);
  const progress = clamp01((max - state.princessTicks + clamp01(alpha)) / max);
  return stage === 'transforming' ? progress : 1 - progress;
}

/** Progress (0..1) of the currently playing transformation or return animation. */
export function princessStageProgress(state: GameState, alpha = 0): number {
  const stage = state.princessStage ?? 'snake';
  if (stage !== 'transforming' && stage !== 'returning') return 0;
  const max = Math.max(1, state.princessMaxTicks);
  return clamp01((max - state.princessTicks + clamp01(alpha)) / max);
}

/** World height of the fairy's head top (for nameplate placement). */
export function princessHeadHeight(morph: number): number {
  return PRINCESS_BASE_Y + morph * PRINCESS_LIFT + PRINCESS_MODEL_HEIGHT * PRINCESS_SCALE;
}

/** Small beveled crescent used in the fairy's jewelry. */
function createCrescentGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(0.017, 0.036);
  shape.bezierCurveTo(-0.019, 0.049, -0.043, 0.024, -0.038, -0.005);
  shape.bezierCurveTo(-0.034, -0.037, 0.003, -0.049, 0.026, -0.024);
  shape.bezierCurveTo(-0.008, -0.035, -0.026, 0.008, 0.017, 0.036);
  return new ExtrudeGeometry(shape, {
    depth: 0.006,
    bevelThickness: 0.002,
    bevelSize: 0.002,
    bevelSegments: 2,
    curveSegments: 10,
  });
}

/** A satin sash following the shoulder, curved bodice and opposite hip. */
function createEveningSash(): BufferGeometry {
  const seam = new CatmullRomCurve3([
    new Vector3(-0.157, 1.358, 0.015),
    new Vector3(-0.122, 1.33, 0.07),
    new Vector3(-0.074, 1.273, 0.116),
    new Vector3(0.005, 1.177, 0.119),
    new Vector3(0.067, 1.071, 0.084),
    new Vector3(0.122, 0.971, 0.061),
  ]);
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= 32; i++) {
    const point = seam.getPoint(i / 32);
    const tangent = seam.getTangent(i / 32);
    const across = new Vector3(-tangent.y, tangent.x, 0).normalize();
    for (const edge of [-1, 0, 1]) {
      positions.push(
        point.x + across.x * edge * 0.02,
        point.y + across.y * edge * 0.02,
        point.z + (edge === 0 ? 0.005 : 0),
      );
    }
    if (i === 32) break;
    for (let j = 0; j < 2; j++) {
      const k = i * 3 + j;
      indices.push(k, k + 3, k + 1, k + 1, k + 3, k + 4);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Six beveled ice rays meet at the center of the fairy's hair ornament. */
function createFrostFlakeGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  const radii = [0.057, 0.025, 0.038, 0.02, 0.038, 0.025];
  for (let i = 0; i < 36; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / 18;
    const radius = radii[i % radii.length]!;
    const x = radius * Math.cos(angle);
    const y = radius * Math.sin(angle);
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new ExtrudeGeometry(shape, {
    depth: 0.005,
    bevelThickness: 0.0025,
    bevelSize: 0.0025,
    bevelSegments: 1,
  });
}

function createDressSkirtGeometry(): LatheGeometry {
  const geometry = new LatheGeometry(
    [
      new Vector2(0.355, -0.84),
      new Vector2(0.295, -0.72),
      new Vector2(0.17, -0.42),
      new Vector2(0.175, -0.19),
      new Vector2(0.137, -0.042),
      new Vector2(0.123, 0.01),
    ],
    44,
  );
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const angle = Math.atan2(x, z);
    const drape = Math.max(0, -y / 0.84);
    const fold = 1 + Math.sin(angle * 8 + drape * 1.8) * drape * 0.065;
    positions.setXYZ(i, x * fold, y + Math.cos(angle + 0.36) * drape * 0.092, z * fold * 0.9);
  }
  geometry.computeVertexNormals();
  return geometry;
}

export interface BuiltCosmeticAsset {
  readonly group: Group;
  readonly geometries: BufferGeometry[];
  readonly materials: Material[];
}

/**
 * Shared 3D Royal Crown / Tiara builder used on both the Fairy Princess's head
 * and the Castle Interior Makeup & Crown Pedestal.
 */
export function buildRoyalCrownMesh(
  crownHex: number,
  gemHex: number,
): BuiltCosmeticAsset & {
  readonly crownMat: MeshStandardMaterial;
  readonly gemMat: MeshStandardMaterial;
} {
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const crownMat = new MeshStandardMaterial({
    color: crownHex,
    emissive: crownHex,
    emissiveIntensity: 0.48,
    metalness: 0.72,
    roughness: 0.18,
  });
  const gemMat = new MeshStandardMaterial({
    color: gemHex,
    emissive: gemHex,
    emissiveIntensity: 0.78,
    metalness: 0.25,
    roughness: 0.12,
  });
  const pearlMat = new MeshBasicMaterial({ color: 0xffffff });
  const materials: Material[] = [crownMat, gemMat, pearlMat];

  const bandGeo = new TorusGeometry(0.2, 0.024, 8, 24);
  bandGeo.rotateX(Math.PI / 2);
  const spireGeo = new ConeGeometry(0.036, 0.16, 6);
  const tallSpireGeo = new ConeGeometry(0.048, 0.24, 6);
  const centerGemGeo = new OctahedronGeometry(0.068, 0);
  const tipPearlGeo = new SphereGeometry(0.022, 8, 8);
  geometries.push(bandGeo, spireGeo, tallSpireGeo, centerGemGeo, tipPearlGeo);

  group.add(new Mesh(bandGeo, crownMat));

  const centerSpire = new Mesh(tallSpireGeo, crownMat);
  centerSpire.position.set(0, 0.12, 0.19);
  const centerGem = new Mesh(centerGemGeo, gemMat);
  centerGem.position.set(0, 0.11, 0.22);
  const topPearl = new Mesh(tipPearlGeo, pearlMat);
  topPearl.position.set(0, 0.25, 0.19);
  group.add(centerSpire, centerGem, topPearl);

  for (const i of [-2, -1, 1, 2] as const) {
    const a = i * 0.44;
    const h = Math.abs(i) === 1 ? 0.16 : 0.12;
    const sp = new Mesh(spireGeo, crownMat);
    sp.scale.y = h / 0.16;
    sp.position.set(Math.sin(a) * 0.195, h * 0.5, Math.cos(a) * 0.195);
    const tip = new Mesh(tipPearlGeo, Math.abs(i) === 1 ? gemMat : pearlMat);
    tip.position.set(Math.sin(a) * 0.195, h + 0.015, Math.cos(a) * 0.195);
    group.add(sp, tip);
  }

  return { group, crownMat, gemMat, geometries, materials };
}

/**
 * Shared 3D Signature Weapon builder rendering all 7 distinct royal weapons
 * (`y = 0` at grip, extending along `+Y`) for both the Fairy Princess's right hand
 * and the Castle Interior Weapon Display Pedestal.
 */
export function buildSignatureWeaponMesh(
  kind: SignatureWeaponKind,
  primaryHex: number,
  accentHex: number,
): BuiltCosmeticAsset {
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const primaryMat = new MeshStandardMaterial({
    color: primaryHex,
    emissive: primaryHex,
    emissiveIntensity: 0.52,
    metalness: 0.62,
    roughness: 0.2,
  });
  const accentMat = new MeshStandardMaterial({
    color: accentHex,
    emissive: accentHex,
    emissiveIntensity: 0.72,
    metalness: 0.3,
    roughness: 0.15,
  });
  const glowMat = new MeshBasicMaterial({ color: 0xffffff });
  const materials: Material[] = [primaryMat, accentMat, glowMat];

  const addMesh = (geo: BufferGeometry, mat: Material): Mesh => {
    geometries.push(geo);
    const m = new Mesh(geo, mat);
    group.add(m);
    return m;
  };

  // Base handle shaft shared across weapons (except crystal_bow which uses a bow riser)
  if (kind !== 'crystal_bow') {
    const shaftLen = kind === 'royal_sword' || kind === 'pixie_wand' ? 0.42 : 1.08;
    const shaftY = kind === 'royal_sword' || kind === 'pixie_wand' ? -0.05 : 0.28;
    const shaft = addMesh(new CylinderGeometry(0.028, 0.032, shaftLen, 10), primaryMat);
    shaft.position.y = shaftY;
    const pommel = addMesh(new OctahedronGeometry(0.058, 0), accentMat);
    pommel.position.y = shaftY - shaftLen * 0.5 - 0.03;
  }

  switch (kind) {
    case 'royal_sword': {
      const guard = addMesh(new BoxGeometry(0.38, 0.055, 0.08), primaryMat);
      guard.position.y = 0.16;
      const guardGem = addMesh(new OctahedronGeometry(0.075, 0), accentMat);
      guardGem.position.y = 0.16;
      const blade = addMesh(new ConeGeometry(0.068, 1.05, 4), glowMat);
      blade.scale.set(1, 1, 0.36);
      blade.position.y = 0.71;
      const fuller = addMesh(new ConeGeometry(0.035, 0.85, 4), primaryMat);
      fuller.scale.set(1, 1, 0.42);
      fuller.position.y = 0.62;
      break;
    }
    case 'ocean_trident': {
      const collar = addMesh(new TorusGeometry(0.14, 0.028, 6, 18, Math.PI), primaryMat);
      collar.position.y = 0.82;
      collar.rotation.z = Math.PI;
      const centerProng = addMesh(new ConeGeometry(0.055, 0.52, 6), accentMat);
      centerProng.position.y = 1.08;
      for (const side of [-1, 1] as const) {
        const prong = addMesh(new ConeGeometry(0.042, 0.4, 6), primaryMat);
        prong.position.set(side * 0.14, 1.0, 0);
        prong.rotation.z = -side * 0.12;
      }
      const pearl = addMesh(new SphereGeometry(0.068, 12, 10), glowMat);
      pearl.position.y = 0.82;
      break;
    }
    case 'candy_scepter': {
      const disc = addMesh(new CylinderGeometry(0.24, 0.24, 0.075, 20), primaryMat);
      disc.rotation.x = Math.PI / 2;
      disc.position.y = 0.96;
      const swirl = addMesh(new TorusGeometry(0.15, 0.036, 8, 22), accentMat);
      swirl.position.set(0, 0.96, 0.038);
      const swirlB = addMesh(new TorusGeometry(0.15, 0.036, 8, 22), accentMat);
      swirlB.position.set(0, 0.96, -0.038);
      const topper = addMesh(new OctahedronGeometry(0.085, 0), glowMat);
      topper.position.y = 1.26;
      break;
    }
    case 'sakura_staff': {
      const cradle = addMesh(new TorusGeometry(0.16, 0.026, 6, 20, Math.PI * 1.4), accentMat);
      cradle.position.y = 0.94;
      cradle.rotation.z = Math.PI * 0.8;
      const core = addMesh(new SphereGeometry(0.075, 10, 10), glowMat);
      core.position.y = 0.96;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const petal = addMesh(new ConeGeometry(0.068, 0.2, 6), primaryMat);
        petal.position.set(Math.cos(a) * 0.12, 0.96 + Math.sin(a) * 0.12, 0);
        petal.rotation.z = a - Math.PI / 2;
      }
      break;
    }
    case 'crystal_bow': {
      const arc = addMesh(new TorusGeometry(0.56, 0.038, 8, 28, Math.PI * 1.16), primaryMat);
      arc.rotation.z = -Math.PI * 0.58;
      arc.position.set(0.16, 0.35, 0);
      const bowString = addMesh(new CylinderGeometry(0.008, 0.008, 1.06, 6), glowMat);
      bowString.position.set(-0.02, 0.35, 0);
      const arrowShaft = addMesh(new CylinderGeometry(0.014, 0.014, 0.86, 6), accentMat);
      arrowShaft.rotation.z = -Math.PI / 2;
      arrowShaft.position.set(0.24, 0.35, 0);
      const arrowHead = addMesh(new ConeGeometry(0.062, 0.22, 5), glowMat);
      arrowHead.rotation.z = -Math.PI / 2;
      arrowHead.position.set(0.72, 0.35, 0);
      break;
    }
    case 'starlight_wand': {
      const moon = addMesh(new TorusGeometry(0.19, 0.042, 8, 24, Math.PI * 1.35), accentMat);
      moon.position.y = 0.98;
      moon.rotation.z = Math.PI * 0.72;
      const star = addMesh(new OctahedronGeometry(0.1, 0), glowMat);
      star.position.set(0.03, 0.98, 0);
      const orbit = addMesh(new TorusGeometry(0.24, 0.014, 6, 24), primaryMat);
      orbit.rotation.x = Math.PI / 3;
      orbit.position.y = 0.98;
      break;
    }
    case 'pixie_wand': {
      const starA = addMesh(new OctahedronGeometry(0.14, 0), accentMat);
      starA.position.y = 0.28;
      const starB = addMesh(new OctahedronGeometry(0.11, 0), glowMat);
      starB.rotation.y = Math.PI / 4;
      starB.position.y = 0.28;
      const halo = addMesh(new TorusGeometry(0.2, 0.018, 6, 24), primaryMat);
      halo.position.y = 0.28;
      break;
    }
    case 'fairy_queen_wand': {
      const collar = addMesh(new TorusGeometry(0.12, 0.024, 8, 20), accentMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.84;
      for (const side of [-1, 1] as const) {
        const upperWing = addMesh(new ConeGeometry(0.11, 0.34, 6), primaryMat);
        upperWing.scale.set(1, 1, 0.28);
        upperWing.position.set(side * 0.18, 1.02, 0);
        upperWing.rotation.z = -side * 0.95;
        const lowerWing = addMesh(new ConeGeometry(0.075, 0.22, 6), accentMat);
        lowerWing.scale.set(1, 1, 0.28);
        lowerWing.position.set(side * 0.14, 0.88, 0);
        lowerWing.rotation.z = -side * 1.35;
      }
      const heartCore = addMesh(new OctahedronGeometry(0.115, 0), glowMat);
      heartCore.scale.set(1.08, 1.28, 0.78);
      heartCore.position.y = 0.98;
      const haloA = addMesh(new TorusGeometry(0.23, 0.016, 6, 28), accentMat);
      haloA.rotation.x = Math.PI / 3;
      haloA.position.y = 0.98;
      const crownTip = addMesh(new ConeGeometry(0.055, 0.16, 5), glowMat);
      crownTip.position.y = 1.24;
      break;
    }
  }

  return { group, geometries, materials };
}

/**
 * 3D Fairy Pixie form of the player's snake — a luminous, expressive pixie
 * with a draped dress, flowing hair, and articulated eyes and brows,
 * four iridescent filigree wings with phase-lagged flutter, and critically
 * damped 60/120fps flight physics with overlapping secondary motion.
 *
 * Zero per-frame heap allocations inside `draw()`; full cleanup in `dispose()`.
 */
export class PrincessFairy3DView {
  private readonly root = new Group();

  // Articulated fairy rig
  private readonly princessGroup = new Group();
  private readonly bodyGroup = new Group();
  private readonly headPivot = new Group();
  private readonly wingUpperL = new Group();
  private readonly wingUpperR = new Group();
  private readonly wingLowerL = new Group();
  private readonly wingLowerR = new Group();
  private readonly leftArm = new Group();
  private readonly leftElbow = new Group();
  private readonly rightArm = new Group();
  private readonly rightElbow = new Group();
  private readonly handSparkle: Mesh<OctahedronGeometry, MeshBasicMaterial>;
  private readonly legFront = new Group();
  private readonly kneeFront = new Group();
  private readonly legBack = new Group();
  private readonly kneeBack = new Group();
  private readonly skirtGroup = new Group();
  private readonly skirtPanels: Group[] = [];

  private glowSprite: Sprite | null = null;
  private glowTexture: CanvasTexture | null = null;
  private readonly glowSpriteMat = new SpriteMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly pixieDust: Mesh[] = [];
  private readonly glowLight: PointLight;
  private readonly groundGlow: Mesh<CircleGeometry, MeshBasicMaterial>;

  // Transformation FX
  private readonly fxGroup = new Group();
  private readonly pillarOuter: Mesh<CylinderGeometry, MeshBasicMaterial>;
  private readonly pillarInner: Mesh<CylinderGeometry, MeshBasicMaterial>;
  private readonly runeGroup = new Group();
  private readonly ribbons: Mesh<TorusGeometry, MeshBasicMaterial>[] = [];
  private readonly helixStars: Mesh<OctahedronGeometry, MeshBasicMaterial>[] = [];
  private readonly flashSphere: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly petalPivots: Group[] = [];
  private readonly petalGroup = new Group();

  // Materials
  private readonly leafLightMat = new MeshStandardMaterial({
    color: DEFAULT_OUTFIT.gownPrimaryHex,
    emissive: new Color(DEFAULT_OUTFIT.gownPrimaryHex).multiplyScalar(0.55),
    emissiveIntensity: 0.18,
    roughness: 0.48,
    metalness: 0.06,
    envMapIntensity: 0.72,
    side: DoubleSide,
  });
  private readonly leafDeepMat = new MeshStandardMaterial({
    color: DEFAULT_OUTFIT.gownSecondaryHex,
    emissive: new Color(DEFAULT_OUTFIT.gownSecondaryHex).multiplyScalar(0.5),
    emissiveIntensity: 0.22,
    roughness: 0.48,
    metalness: 0.08,
    envMapIntensity: 0.72,
    side: DoubleSide,
  });
  private readonly leafTrimMat = new MeshStandardMaterial({
    color: DEFAULT_OUTFIT.gownGoldHex,
    emissive: DEFAULT_OUTFIT.gownGoldHex,
    emissiveIntensity: 0.25,
    roughness: 0.32,
    metalness: 0.32,
  });
  private readonly skinMat = new MeshStandardMaterial({
    color: 0xffe4dd,
    emissive: 0xe8bdb9,
    emissiveIntensity: 0.14,
    roughness: 0.62,
    envMapIntensity: 0.65,
  });
  private readonly face = new PrincessFace3D(this.skinMat);
  private readonly hairMat = new MeshStandardMaterial({
    color: DEFAULT_MAKEUP.hairHex,
    emissive: new Color(DEFAULT_MAKEUP.hairHex).multiplyScalar(0.65),
    emissiveIntensity: 0.32,
    roughness: 0.46,
    metalness: 0.04,
  });
  private readonly hairHighlightMat = new MeshStandardMaterial({
    color: DEFAULT_MAKEUP.hairHighlightHex,
    emissive: DEFAULT_MAKEUP.hairHighlightHex,
    emissiveIntensity: 0.42,
    roughness: 0.4,
    metalness: 0.06,
  });
  private readonly pearlMat = new MeshStandardMaterial({
    color: 0xeafaff,
    emissive: 0x9ac3ec,
    emissiveIntensity: 0.18,
    roughness: 0.3,
    metalness: 0.11,
  });
  private readonly wingMembraneMat = new MeshBasicMaterial({
    vertexColors: true,
    color: 0xe5f5ff,
    transparent: true,
    opacity: 0.91,
    side: DoubleSide,
    depthWrite: false,
    forceSinglePass: true,
    toneMapped: false,
  });
  private readonly wingFiligreeMat = new MeshBasicMaterial({
    color: 0xe6faff,
    transparent: true,
    opacity: 0.67,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly pixieDustMat = new MeshBasicMaterial({
    color: 0xcff4ff,
    transparent: true,
    opacity: 0.95,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly groundGlowMat = new MeshBasicMaterial({
    color: FROST_GLOW,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
  });
  private readonly pillarOuterMat = new MeshBasicMaterial({
    color: FROST_GLOW,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  private readonly pillarInnerMat = new MeshBasicMaterial({
    color: 0xeafaff,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  private readonly runeMat = new MeshBasicMaterial({
    color: 0xaadfff,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  private readonly ribbonMats: MeshBasicMaterial[] = [];
  private readonly helixStarMat = new MeshBasicMaterial({
    color: 0xd8f6ff,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly flashMat = new MeshBasicMaterial({
    color: 0xeafaff,
    transparent: true,
    opacity: 0,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  private readonly petalMat = new MeshStandardMaterial({
    color: DEFAULT_OUTFIT.gownPrimaryHex,
    emissive: 0x4e92d1,
    emissiveIntensity: 0.5,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    roughness: 0.28,
    depthWrite: false,
  });

  // Shared geometries & scratch colors
  private readonly sparkleGeo = new OctahedronGeometry(0.062, 0);
  private readonly helixStarGeo = new OctahedronGeometry(0.16, 0);
  private readonly petalGeo = new SphereGeometry(0.6, 12, 10);

  // Dynamic 60/120fps smoothed flight state
  private readonly smoothPos = new Vector3();
  private readonly princessWorldPos = new Vector3();
  private hasSmoothPos = false;
  private smoothSpeed = 0;
  private smoothTourClimb = 0;
  private currentYaw = 0;
  private yawVel = 0;
  private hasYaw = false;
  private smoothBank = 0;
  private smoothPitch = 0.2;
  private smoothLookSide = 0;
  private smoothLookFront = 0.5;
  private readonly headTopWorldPos = new Vector3(
    0,
    PRINCESS_BASE_Y + PRINCESS_MODEL_HEIGHT * PRINCESS_SCALE,
    0,
  );

  private lastStage: GameState['princessStage'] = 'snake';
  private lastInCastle = false;
  private lastOutfitKey = '';
  private lastMakeupKind: ShelterKind | null = null;
  private lastWeaponKind: ShelterKind | null = null;
  private readonly royalCrown: ReturnType<typeof buildRoyalCrownMesh>;
  private readonly weaponHolder = new Group();
  private heldWeaponAsset: BuiltCosmeticAsset | null = null;
  private royalGown: BuiltRoyalGown | null = null;
  private flowingHair: BuiltFlowingHair | null = null;
  private puffPropGroup: Group | null = null;
  private mirrorPropGroup: Group | null = null;
  private forkPropGroup: Group | null = null;

  private readonly poseOut = createFairyPose();
  private readonly poseFlightScratch = createFairyPose();
  private readonly poseIdleScratch = createFairyPose();
  private readonly poseWalkScratch = createFairyPose();
  private readonly poseGlideScratch = createFairyPose();
  private readonly poseActivityScratch = createFairyPose();
  private wFlight = 1;
  private wIdle = 0;
  private wWalk = 0;
  private wGlide = 0;
  private wActivity = 0;
  private walkPhase = 0;
  private wingPhase = 0;
  private smoothGroupY = PRINCESS_BASE_Y;
  private lastActKind: CastleInteractionKind = 'sit_throne';
  private lastPerformSec = 0;
  private lastActShelterKind: ShelterKind = 'castle';

  private bloomTimer = 0;
  private visible = false;

  constructor(private readonly scene: Scene) {
    this.handSparkle = new Mesh(this.sparkleGeo, this.pixieDustMat);
    this.face.setMakeup(DEFAULT_MAKEUP);
    this.royalCrown = buildRoyalCrownMesh(DEFAULT_MAKEUP.crownHex, DEFAULT_MAKEUP.crownGemHex);
    this.royalCrown.group.position.set(0, 0.27, 0.079);
    this.royalCrown.group.rotation.x = 0.22;
    this.royalCrown.group.scale.setScalar(0.72);
    this.buildFairyModel();

    this.glowLight = new PointLight(FROST_GLOW, 0, 9.5, 1.6);
    this.glowLight.position.set(0, 1.25, 0.2);
    this.princessGroup.add(this.glowLight);

    this.groundGlow = new Mesh(new CircleGeometry(1.5, 28), this.groundGlowMat);
    this.groundGlow.rotation.x = -Math.PI / 2;
    this.groundGlow.position.y = 0.03;
    this.groundGlow.visible = false;

    // --- Transformation FX ---
    this.pillarOuter = new Mesh(
      new CylinderGeometry(1.3, 1.7, FX_PILLAR_HEIGHT, 28, 1, true),
      this.pillarOuterMat,
    );
    this.pillarOuter.position.y = FX_PILLAR_HEIGHT / 2;
    this.pillarInner = new Mesh(
      new CylinderGeometry(0.5, 0.7, FX_PILLAR_HEIGHT, 20, 1, true),
      this.pillarInnerMat,
    );
    this.pillarInner.position.y = FX_PILLAR_HEIGHT / 2;
    this.fxGroup.add(this.pillarOuter, this.pillarInner);

    // Magic rune circle on the ground
    const runeOuter = new Mesh(new RingGeometry(2.2, 2.45, 64), this.runeMat);
    const runeMid = new Mesh(new RingGeometry(1.55, 1.68, 6), this.runeMat);
    const runeMid2 = new Mesh(new RingGeometry(1.55, 1.68, 6), this.runeMat);
    runeMid2.rotation.z = Math.PI / 6;
    const runeInner = new Mesh(new RingGeometry(0.85, 0.95, 48), this.runeMat);
    this.runeGroup.add(runeOuter, runeMid, runeMid2, runeInner);
    const runeDotGeo = new CircleGeometry(0.14, 10);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const dot = new Mesh(runeDotGeo, this.runeMat);
      dot.position.set(Math.cos(a) * 1.95, Math.sin(a) * 1.95, 0);
      this.runeGroup.add(dot);
    }
    this.runeGroup.rotation.x = -Math.PI / 2;
    this.runeGroup.position.y = 0.05;
    this.fxGroup.add(this.runeGroup);

    // Rising ribbons of frost-colored light
    const ribbonGeo = new TorusGeometry(1.45, 0.062, 8, 48);
    for (const hex of RIBBON_COLORS) {
      const mat = new MeshBasicMaterial({
        color: hex,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
      });
      this.ribbonMats.push(mat);
      const ribbon = new Mesh(ribbonGeo, mat);
      ribbon.rotation.x = Math.PI / 2;
      this.ribbons.push(ribbon);
      this.fxGroup.add(ribbon);
    }

    // Double helix of rising stars
    for (let i = 0; i < HELIX_STAR_COUNT; i++) {
      const star = new Mesh(this.helixStarGeo, this.helixStarMat);
      this.helixStars.push(star);
      this.fxGroup.add(star);
    }

    // Reveal flash sphere
    this.flashSphere = new Mesh(new SphereGeometry(1, 24, 18), this.flashMat);
    this.flashSphere.visible = false;
    this.fxGroup.add(this.flashSphere);

    // Leaf bud that wraps around and then blooms open to reveal the pixie
    for (let i = 0; i < PETAL_COUNT; i++) {
      const pivot = new Group();
      pivot.rotation.order = 'YXZ';
      pivot.rotation.y = (i / PETAL_COUNT) * Math.PI * 2;
      const petal = new Mesh(this.petalGeo, this.petalMat);
      petal.scale.set(0.5, 0.08, 1.3);
      petal.position.set(0, 0, 0.78);
      pivot.add(petal);
      this.petalPivots.push(pivot);
      this.petalGroup.add(pivot);
    }
    this.fxGroup.add(this.petalGroup);

    this.fxGroup.visible = false;
    this.princessGroup.visible = false;

    this.root.add(this.princessGroup, this.groundGlow, this.fxGroup);
    this.scene.add(this.root);
  }

  private buildFairyModel(): void {
    // Articulated legs and pointed slippers with a fine ankle strap
    const hipJointGeo = new SphereGeometry(0.058, 10, 8);
    const thighGeo = new CapsuleGeometry(0.054, 0.3, 4, 12);
    const kneeJointGeo = new SphereGeometry(0.045, 10, 8);
    const shinGeo = new CapsuleGeometry(0.042, 0.3, 4, 12);
    const slipperGeo = new SphereGeometry(0.068, 12, 10);
    const slipperCuffGeo = new TorusGeometry(0.038, 0.005, 6, 20);
    const slipperGemGeo = new OctahedronGeometry(0.015, 0);

    const buildLeg = (leg: Group, knee: Group, side: number): void => {
      leg.position.set(side * 0.068, 0.8, 0);
      const hipJoint = new Mesh(hipJointGeo, this.skinMat);
      const thigh = new Mesh(thighGeo, this.skinMat);
      thigh.position.y = -0.175;
      leg.add(hipJoint, thigh);

      knee.position.y = -0.35;
      const kneeBall = new Mesh(kneeJointGeo, this.skinMat);
      const shin = new Mesh(shinGeo, this.skinMat);
      shin.position.y = -0.175;
      const cuff = new Mesh(slipperCuffGeo, this.leafTrimMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(0, -0.33, 0.01);
      const slipper = new Mesh(slipperGeo, this.leafDeepMat);
      slipper.scale.set(0.72, 0.48, 1.67);
      slipper.rotation.x = 0.16;
      slipper.position.set(0, -0.37, 0.045);
      const shoeGem = new Mesh(slipperGemGeo, this.pearlMat);
      shoeGem.position.set(0, -0.339, 0.106);
      knee.add(kneeBall, shin, cuff, slipper, shoeGem);
      leg.add(knee);
      this.bodyGroup.add(leg);
    };
    buildLeg(this.legFront, this.kneeFront, -1);
    buildLeg(this.legBack, this.kneeBack, 1);

    // A fitted base skirt under asymmetric folds that trail behind the hips.
    this.skirtGroup.position.y = 0.96;
    this.skirtGroup.add(new Mesh(createDressSkirtGeometry(), this.leafDeepMat));
    const panelGeometry = createLeafPanelGeometry(0.13, 0.65);
    const panelMaterial = this.leafLightMat.clone();
    panelMaterial.vertexColors = true;
    panelMaterial.roughness = 0.38;
    for (let i = 0; i < SKIRT_PANELS; i++) {
      const angle = ((i + 0.35) / SKIRT_PANELS) * Math.PI * 2;
      const pivot = new Group();
      pivot.rotation.order = 'YXZ';
      pivot.rotation.set(SKIRT_PANEL_TILT, angle, 0.035 * Math.cos(angle));
      pivot.position.set(Math.sin(angle) * 0.129, 0, Math.cos(angle) * 0.12);
      const panel = new Mesh(panelGeometry, panelMaterial);
      panel.scale.y = 0.69 - 0.34 * Math.cos(angle + 0.28) + 0.05 * Math.sin(angle * 3);
      pivot.add(panel);
      this.skirtGroup.add(pivot);
      this.skirtPanels.push(pivot);
    }
    this.bodyGroup.add(this.skirtGroup);

    // Royal Gown (shown when a palace outfit is equipped)
    this.royalGown = buildRoyalGown();
    this.royalGown.group.position.y = 0.97;
    this.royalGown.group.visible = false;
    this.bodyGroup.add(this.royalGown.group);

    // 3. Curved sweetheart bodice and botanical waist clasp
    const hips = new Mesh(new SphereGeometry(0.135, 14, 12), this.leafDeepMat);
    hips.scale.set(1.04, 0.78, 0.96);
    hips.position.y = 0.92;
    this.bodyGroup.add(hips);

    const bodice = buildLeafBodice(this.leafLightMat, this.leafTrimMat);
    bodice.scale.x = 1.13;
    this.bodyGroup.add(bodice);
    const sash = new Mesh(
      createEveningSash(),
      new MeshStandardMaterial({
        color: 0xccedff,
        roughness: 0.36,
        metalness: 0.14,
        side: DoubleSide,
      }),
    );
    this.bodyGroup.add(sash);

    const vineBelt = new Mesh(new TorusGeometry(0.13, 0.0085, 8, 32), this.leafTrimMat);
    vineBelt.scale.set(1.05, 0.9, 1);
    vineBelt.rotation.x = Math.PI / 2;
    vineBelt.position.y = 0.971;
    this.bodyGroup.add(vineBelt);

    const clasp = buildFairyBlossom(this.leafTrimMat, this.leafDeepMat);
    clasp.position.set(0, 0.976, 0.136);
    clasp.rotation.x = -0.18;
    this.bodyGroup.add(clasp);

    // Dainty shoulders & collarbone
    const chest = new Mesh(new SphereGeometry(0.105, 14, 12), this.skinMat);
    chest.scale.set(1.79, 0.68, 0.91);
    chest.position.set(0, 1.33, 0.005);
    this.bodyGroup.add(chest);

    const neck = new Mesh(new CylinderGeometry(0.034, 0.049, 0.23, 16), this.skinMat);
    neck.position.set(0, 1.465, 0.005);
    this.bodyGroup.add(neck);

    const crescentGeo = createCrescentGeometry();
    const necklace = new Mesh(new TorusGeometry(0.046, 0.0038, 6, 26), this.leafTrimMat);
    necklace.rotation.x = Math.PI / 2 + 0.14;
    necklace.position.set(0, 1.39, 0.012);
    const pendant = new Mesh(crescentGeo, this.leafTrimMat);
    pendant.position.set(0.003, 1.353, 0.073);
    pendant.scale.setScalar(0.52);
    pendant.rotation.z = -0.24;
    this.bodyGroup.add(necklace, pendant);

    // 4. Smoothly jointed balletic arms (shoulder ball → upper arm → elbow ball → forearm → hand)
    const upperArmGeo = new LatheGeometry(
      [
        new Vector2(0, -0.292),
        new Vector2(0.025, -0.267),
        new Vector2(0.033, -0.125),
        new Vector2(0.043, -0.035),
        new Vector2(0.036, 0.014),
        new Vector2(0.018, 0.035),
        new Vector2(0, 0.04),
      ],
      14,
    );
    const elbowGeo = new SphereGeometry(0.027, 12, 10);
    const foreArmGeo = new LatheGeometry(
      [
        new Vector2(0, -0.272),
        new Vector2(0.016, -0.253),
        new Vector2(0.024, -0.158),
        new Vector2(0.03, -0.068),
        new Vector2(0.025, 0),
        new Vector2(0, 0.027),
      ],
      14,
    );
    const handGeo = new SphereGeometry(0.027, 12, 10);
    const braceletGeo = new TorusGeometry(0.02, 0.004, 6, 14);

    const buildArm = (shoulder: Group, elbow: Group, side: number): void => {
      shoulder.position.set(side * 0.18, 1.32, 0.005);
      shoulder.rotation.order = 'ZYX';
      shoulder.add(new Mesh(upperArmGeo, this.skinMat));

      elbow.position.y = -0.27;
      elbow.rotation.order = 'ZYX';
      const eBall = new Mesh(elbowGeo, this.skinMat);
      const fore = new Mesh(foreArmGeo, this.skinMat);
      const hand = new Mesh(handGeo, this.skinMat);
      hand.scale.set(0.85, 1.55, 0.6);
      hand.position.y = -0.275;
      hand.rotation.z = side * 0.08;
      const bracelet = new Mesh(braceletGeo, this.leafTrimMat);
      bracelet.rotation.x = Math.PI / 2;
      bracelet.position.y = -0.245;
      elbow.add(eBall, fore, hand, bracelet);
      shoulder.add(elbow);
      this.bodyGroup.add(shoulder);
    };
    buildArm(this.leftArm, this.leftElbow, -1);
    buildArm(this.rightArm, this.rightElbow, 1);

    if (this.royalGown) {
      this.royalGown.sleeveL.visible = false;
      this.royalGown.sleeveR.visible = false;
      this.leftArm.add(this.royalGown.sleeveL);
      this.rightArm.add(this.royalGown.sleeveR);
    }

    // Pixie dust and the signature weapon socket in her right hand
    this.handSparkle.position.set(0, -0.35, 0.05);
    this.rightElbow.add(this.handSparkle);
    this.weaponHolder.position.set(0, -0.27, 0.05);
    this.weaponHolder.rotation.set(0.42, 0.22, -0.34);
    this.weaponHolder.scale.setScalar(0.82);
    this.rightElbow.add(this.weaponHolder);

    // Activity hand props (powder puff, birthday fork, hand mirror)
    const propGoldMat = new MeshStandardMaterial({
      color: 0xffd700,
      emissive: 0xffb703,
      emissiveIntensity: 0.25,
      roughness: 0.25,
      metalness: 0.6,
    });
    const puffMat = new MeshStandardMaterial({
      color: 0xffb3d9,
      emissive: 0xff85c0,
      emissiveIntensity: 0.2,
      roughness: 0.85,
    });
    const puffGroup = new Group();
    puffGroup.position.set(0, -0.29, 0.03);
    const puffBall = new Mesh(new SphereGeometry(0.055, 10, 8), puffMat);
    const puffHandle = new Mesh(new CylinderGeometry(0.015, 0.015, 0.05, 8), propGoldMat);
    puffHandle.position.y = 0.045;
    puffGroup.add(puffBall, puffHandle);
    puffGroup.visible = false;
    this.rightElbow.add(puffGroup);
    this.puffPropGroup = puffGroup;

    const forkGroup = new Group();
    forkGroup.position.set(0, -0.29, 0.03);
    const forkShaft = new Mesh(new CylinderGeometry(0.008, 0.008, 0.14, 8), propGoldMat);
    forkShaft.position.y = -0.04;
    const cakePiece = new Mesh(
      new BoxGeometry(0.044, 0.038, 0.044),
      new MeshStandardMaterial({ color: 0xff85c0, emissive: 0xff5ca8, emissiveIntensity: 0.2 }),
    );
    cakePiece.position.y = -0.115;
    forkGroup.add(forkShaft, cakePiece);
    forkGroup.visible = false;
    this.rightElbow.add(forkGroup);
    this.forkPropGroup = forkGroup;

    const mirrorGroup = new Group();
    mirrorGroup.position.set(0, -0.29, 0.03);
    const mirrorRim = new Mesh(new TorusGeometry(0.075, 0.012, 6, 18), propGoldMat);
    const mirrorGlass = new Mesh(
      new CircleGeometry(0.068, 16),
      new MeshBasicMaterial({ color: 0xb8f4ff, side: DoubleSide }),
    );
    const mirrorHandle = new Mesh(new CylinderGeometry(0.012, 0.012, 0.08, 8), propGoldMat);
    mirrorHandle.position.y = -0.1;
    mirrorGroup.add(mirrorRim, mirrorGlass, mirrorHandle);
    mirrorGroup.visible = false;
    this.leftElbow.add(mirrorGroup);
    this.mirrorPropGroup = mirrorGroup;

    // Face, flowing hair and a snowflake comb under the tiara.
    this.headPivot.position.set(0, 1.665, 0.015);
    this.headPivot.scale.setScalar(0.7);
    this.headPivot.rotation.order = 'YXZ';
    this.headPivot.add(this.face.group, this.royalCrown.group);
    this.flowingHair = buildFlowingHair(this.hairMat, this.hairHighlightMat);
    this.headPivot.add(this.flowingHair.group);

    const hairComb = new Group();
    hairComb.position.set(0.213, 0.185, 0.201);
    hairComb.rotation.set(-0.25, 0.42, -0.31);
    const flake = new Mesh(createFrostFlakeGeometry(), this.pearlMat);
    const combGem = new Mesh(new OctahedronGeometry(0.015, 0), this.royalCrown.gemMat);
    combGem.position.z = 0.013;
    hairComb.add(flake, combGem);
    this.headPivot.add(hairComb);
    this.bodyGroup.add(this.headPivot);

    // 7. Four sweeping iridescent filigree pixie wings (forewings + hindwings)
    const upperWing = buildFairyWing(true, this.wingMembraneMat, this.wingFiligreeMat);
    const lowerWing = buildFairyWing(false, this.wingMembraneMat, this.wingFiligreeMat);

    for (const side of [-1, 1] as const) {
      const upperPivot = side < 0 ? this.wingUpperL : this.wingUpperR;
      upperPivot.position.set(side * 0.055, 1.29, -0.105);
      upperPivot.rotation.order = 'ZYX';

      const upperTilt = new Group();
      upperTilt.rotation.order = 'YXZ';
      upperTilt.rotation.y = -side * 0.28;
      upperTilt.rotation.x = -0.68;
      upperTilt.rotation.z = side * 0.23;
      const upper = side < 0 ? upperWing : upperWing.clone();
      upper.scale.x = side;
      upperTilt.add(upper);
      upperPivot.add(upperTilt);
      this.bodyGroup.add(upperPivot);

      const lowerPivot = side < 0 ? this.wingLowerL : this.wingLowerR;
      lowerPivot.position.set(side * 0.05, 1.13, -0.105);
      lowerPivot.rotation.order = 'ZYX';

      const lowerTilt = new Group();
      lowerTilt.rotation.order = 'YXZ';
      lowerTilt.rotation.y = -side * 0.36;
      lowerTilt.rotation.x = -0.68;
      lowerTilt.rotation.z = -side * 0.22;

      const lower = side < 0 ? lowerWing : lowerWing.clone();
      lower.scale.x = side;
      lowerTilt.add(lower);
      lowerPivot.add(lowerTilt);
      this.bodyGroup.add(lowerPivot);
    }

    this.bodyGroup.rotation.order = 'YXZ';
    this.princessGroup.add(this.bodyGroup);

    // Soft blue pixie aura sprite (browser only)
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
        g.addColorStop(0, 'rgba(233, 248, 255, 0.88)');
        g.addColorStop(0.28, 'rgba(180, 225, 255, 0.44)');
        g.addColorStop(0.62, 'rgba(132, 190, 255, 0.12)');
        g.addColorStop(1, 'rgba(132, 190, 255, 0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, 128, 128);
        this.glowTexture = new CanvasTexture(canvas);
        this.glowTexture.colorSpace = SRGBColorSpace;
        this.glowSpriteMat.map = this.glowTexture;
        this.glowSpriteMat.needsUpdate = true;
        this.glowSprite = new Sprite(this.glowSpriteMat);
        this.glowSprite.scale.set(2.5, 2.7, 1);
        this.glowSprite.position.set(0, 1.18, -0.05);
        this.princessGroup.add(this.glowSprite);
      }
    }

    // 9. Orbiting pixie dust motes
    for (let i = 0; i < PIXIE_DUST_COUNT; i++) {
      const mote = new Mesh(this.sparkleGeo, this.pixieDustMat);
      this.pixieDust.push(mote);
      this.princessGroup.add(mote);
    }
  }

  /** Current interpolated world position of the fairy (center of her body). */
  getPrincessWorldPosition(target: Vector3): Vector3 {
    return target.copy(this.princessWorldPos);
  }

  /** Current world position of the top of her hair bun (for smooth nameplate tracking). */
  getHeadTopWorldPosition(target: Vector3): Vector3 {
    return target.copy(this.headTopWorldPos);
  }

  /** Copy the fairy's current smoothed world XZ anchor and return her heading yaw. */
  getSmoothedRideAnchor(out: Vector3): { yaw: number; yawVel: number; visible: boolean } {
    out.copy(this.smoothPos);
    return { yaw: this.currentYaw, yawVel: this.yawVel, visible: this.visible };
  }

  /** Whether the fairy model is currently shown. */
  isVisible(): boolean {
    return this.visible;
  }

  /**
   * Animate the fairy & transformation FX at 60/120fps with critically damped
   * flight smoothing and overlapping secondary motion.
   */
  draw(elapsed: number, delta: number, state: GameState, headWorld: Vector3, alpha = 1): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    const stage = state.princessStage ?? 'snake';
    const gameover = state.phase === 'gameover';
    const interior = state.castleInterior;
    const inCastle = !gameover && interior !== null;
    const outdoorSite = !gameover && !inCastle ? getActivePrincessPlaygroundSite(state) : null;
    const playgroundKind = outdoorSite?.princessPlayground ?? null;
    const inOutdoorPlayground = playgroundKind !== null;
    const isKartRide = playgroundKind === 'chicken_kart' || playgroundKind === 'royal_kart';

    if (inCastle !== this.lastInCastle) {
      this.lastInCastle = inCastle;
      this.hasSmoothPos = false;
      this.hasYaw = false;
    }

    this.syncWardrobe(state);

    const morph = gameover ? 0 : inCastle ? 1 : princessMorphFactor(state, alpha);
    const fxProgress = inCastle ? 0 : princessStageProgress(state, alpha);

    // Bloom when the fairy is revealed (including instant playground transformation!)
    if (stage === 'princess' && this.lastStage !== 'princess') {
      this.bloomTimer = BLOOM_DURATION;
    }
    if (stage !== 'princess') {
      this.bloomTimer = stage === 'transforming' ? 0 : Math.max(0, this.bloomTimer - dt);
    } else if (this.bloomTimer > 0) {
      this.bloomTimer = Math.max(0, this.bloomTimer - dt);
    }
    this.lastStage = stage;

    const reveal = inCastle ? 1 : smoothstep(0.46, 1, morph);
    this.visible = reveal > 0.001;
    this.princessGroup.visible = this.visible;
    this.groundGlow.visible = this.visible;

    // Smooth XZ trajectory to round off 20Hz simulation corners & turn snaps
    let posWasReset = false;
    if (!this.visible) {
      this.smoothPos.copy(headWorld);
      this.hasSmoothPos = false;
      this.hasYaw = false;
      this.yawVel = 0;
      this.smoothSpeed = 0;
      this.smoothBank = 0;
      this.smoothTourClimb = 0;
      this.glowLight.intensity = 0;
    } else if (
      !this.hasSmoothPos ||
      this.smoothPos.distanceToSquared(headWorld) > TELEPORT_SNAP_DIST_SQ
    ) {
      this.smoothPos.copy(headWorld);
      this.hasSmoothPos = true;
      posWasReset = true;
    } else if (dt > 0) {
      const prevX = this.smoothPos.x;
      const prevZ = this.smoothPos.z;
      const posBlend = 1 - Math.exp(-24 * dt);
      this.smoothPos.x += (headWorld.x - this.smoothPos.x) * posBlend;
      this.smoothPos.z += (headWorld.z - this.smoothPos.z) * posBlend;
      this.smoothPos.y = headWorld.y;
      const instSpeed = Math.hypot(this.smoothPos.x - prevX, this.smoothPos.z - prevZ) / dt;
      this.smoothSpeed += (clamp(instSpeed, 0, 16) - this.smoothSpeed) * (1 - Math.exp(-8 * dt));
    }

    // Scenic altitude lift when sweeping behind a toured castle so spires never hide her
    let targetTourClimb = 0;
    if (!inCastle && stage === 'princess' && state.princessTourShelterId !== null) {
      const toured = (state.shelters ?? []).find((s) => s.id === state.princessTourShelterId);
      if (toured) {
        const relZ = (this.smoothPos.z - toured.z) / Math.max(6, toured.radius);
        targetTourClimb = 1.45 * smoothstep(0.15, -0.85, relZ);
      }
    }
    this.smoothTourClimb +=
      (targetTourClimb - this.smoothTourClimb) * (dt > 0 ? 1 - Math.exp(-4.5 * dt) : 1);

    const activeScale = inCastle ? PRINCESS_SCALE * 1.48 : PRINCESS_SCALE;
    const hoverBob =
      (Math.sin(elapsed * 2.3) * 0.13 + Math.sin(elapsed * 3.9 + 0.8) * 0.035) * reveal;
    const flightBaseY = PRINCESS_BASE_Y + morph * PRINCESS_LIFT + this.smoothTourClimb + hoverBob;

    if (this.visible) {
      const speedNorm = clamp01(this.smoothSpeed / 9.5);
      const scale = activeScale * Math.max(0.001, easeOutBack(reveal));
      const activeAct = inCastle && interior ? (interior.activity ?? null) : null;
      const performTicks = activeAct ? castleActivityPerformTicks(activeAct, alpha) : -1;
      const isPerformingCastle = activeAct !== null && performTicks >= 0;
      const outdoorRun = inOutdoorPlayground ? state.outdoorActivities.active : null;
      const outdoorPoseTicks = outdoorRun?.poseTicks ?? 0;
      const outdoorPoseKind = outdoorPoseTicks > 0 ? (outdoorRun?.poseKind ?? null) : null;
      const isPerformingOutdoor = outdoorPoseKind !== null;
      const isPerforming = isPerformingCastle || isPerformingOutdoor;

      if (isPerformingCastle && activeAct) {
        this.lastActKind = activeAct.kind;
        this.lastPerformSec = performTicks * 0.05;
        this.lastActShelterKind = interior!.shelterKind;
      } else if (isPerformingOutdoor && outdoorPoseKind) {
        this.lastActKind = outdoorPoseKind;
        this.lastPerformSec = (36 - outdoorPoseTicks + clamp01(alpha)) * 0.05;
        this.lastActShelterKind = state.wardrobe.equippedOutfit ?? 'princess';
      }

      // Compute smoothed pose mode weights
      let tFlight = 0;
      let tIdle = 0;
      let tWalk = 0;
      let tGlide = 0;
      let tAct = 0;
      if (!inCastle && !inOutdoorPlayground) {
        tFlight = 1;
      } else if (isKartRide) {
        tAct = 1;
      } else if (isPerforming) {
        tAct = 1;
      } else if (inCastle && (interior?.isDashing || this.smoothSpeed > 10)) {
        tGlide = 1;
      } else {
        tWalk = smoothstep(0.35, 2.0, this.smoothSpeed);
        tIdle = 1 - tWalk;
      }

      const modeBlend = dt > 0 ? 1 - Math.exp(-8 * dt) : 1;
      if (posWasReset) {
        this.wFlight = tFlight;
        this.wIdle = tIdle;
        this.wWalk = tWalk;
        this.wGlide = tGlide;
        this.wActivity = tAct;
      } else {
        this.wFlight += (tFlight - this.wFlight) * modeBlend;
        this.wIdle += (tIdle - this.wIdle) * modeBlend;
        this.wWalk += (tWalk - this.wWalk) * modeBlend;
        this.wGlide += (tGlide - this.wGlide) * modeBlend;
        this.wActivity += (tAct - this.wActivity) * modeBlend;
      }

      if (dt > 0) {
        this.walkPhase += this.smoothSpeed * dt * 1.7;
      }

      const wSum = Math.max(
        1e-4,
        this.wFlight + this.wIdle + this.wWalk + this.wGlide + this.wActivity,
      );
      const pose = this.poseOut;
      resetPose(pose);
      if (this.wFlight > 0.001) {
        const flightWingFreq = stage === 'princess' ? 12.8 : 17.5;
        poseFlight(this.poseFlightScratch, elapsed, speedNorm, flightBaseY, flightWingFreq);
        addWeighted(pose, this.poseFlightScratch, this.wFlight / wSum);
      }
      if (this.wIdle > 0.001) {
        poseCastleIdle(this.poseIdleScratch, elapsed, activeScale);
        if (inOutdoorPlayground) this.poseIdleScratch.baseY += OUTDOOR_GROUND_Y;
        addWeighted(pose, this.poseIdleScratch, this.wIdle / wSum);
      }
      if (this.wWalk > 0.001) {
        poseCastleWalk(this.poseWalkScratch, elapsed, this.walkPhase, speedNorm, activeScale);
        if (inOutdoorPlayground) this.poseWalkScratch.baseY += OUTDOOR_GROUND_Y;
        addWeighted(pose, this.poseWalkScratch, this.wWalk / wSum);
      }
      if (this.wGlide > 0.001) {
        poseCastleGlide(this.poseGlideScratch, elapsed, speedNorm, activeScale);
        addWeighted(pose, this.poseGlideScratch, this.wGlide / wSum);
      }
      if (this.wActivity > 0.001) {
        if (isKartRide) {
          poseKartDrive(
            this.poseActivityScratch,
            elapsed,
            speedNorm,
            this.yawVel * 0.16,
            KART_SEAT_WORLD_Y,
            activeScale,
          );
        } else if (inOutdoorPlayground && this.lastActKind === 'makeup') {
          poseOutdoorMakeup(this.poseActivityScratch, this.lastPerformSec, elapsed, activeScale);
          this.poseActivityScratch.baseY += OUTDOOR_GROUND_Y;
        } else {
          const actKind = isPerformingCastle && activeAct ? activeAct.kind : this.lastActKind;
          const pSec = isPerformingCastle ? performTicks * 0.05 : this.lastPerformSec;
          const sKind =
            isPerformingCastle && interior ? interior.shelterKind : this.lastActShelterKind;
          poseCastleActivity(this.poseActivityScratch, actKind, pSec, elapsed, activeScale, sKind);
          if (inOutdoorPlayground) this.poseActivityScratch.baseY += OUTDOOR_GROUND_Y;
        }
        addWeighted(pose, this.poseActivityScratch, this.wActivity / wSum);
      }

      if (dt > 0) {
        this.wingPhase += dt * pose.wingRate;
      }

      // Critically-damped 2nd-order angular spring on heading
      const posingForBoutique =
        inCastle &&
        interior !== null &&
        interior.targetHeading === null &&
        interior.fairyTour?.status !== 'guiding' &&
        activeAct === null;
      const activeHeading = inCastle && interior ? interior.heading : state.heading;
      let targetYaw: number;
      if (activeAct !== null && performTicks < 0) {
        const spec = CASTLE_ACTIVITIES[activeAct.kind];
        const dx = spec.anchor.x - activeAct.fromPos.x;
        const dz = spec.anchor.z - activeAct.fromPos.z;
        targetYaw =
          Math.hypot(dx, dz) > 1e-4
            ? Math.atan2(dx, dz)
            : Math.atan2(Math.cos(spec.facing), Math.sin(spec.facing));
      } else if (isPerformingCastle && activeAct) {
        const spec = CASTLE_ACTIVITIES[activeAct.kind];
        const specYaw = Math.atan2(Math.cos(spec.facing), Math.sin(spec.facing));
        targetYaw = normalizeAngle(specYaw + normalizeAngle(-specYaw) * pose.faceCamera);
      } else {
        targetYaw = posingForBoutique
          ? Math.sin(elapsed * 0.75) * 0.28
          : Math.atan2(Math.cos(activeHeading), Math.sin(activeHeading));
      }

      if (!this.hasYaw) {
        this.currentYaw = targetYaw;
        this.yawVel = 0;
        this.hasYaw = true;
      } else if (dt > 0) {
        const yawErr = normalizeAngle(targetYaw - this.currentYaw);
        const omega = 12.5;
        const accel = omega * omega * yawErr - 2 * omega * this.yawVel;
        this.yawVel = clamp(this.yawVel + accel * dt, -8, 8);
        this.currentYaw = normalizeAngle(this.currentYaw + this.yawVel * dt);
      }

      // Continuous, wrap-free camera glance: sin(-yaw) is smooth across all 360° (0 at ±π!)
      const targetLookSide = Math.sin(-this.currentYaw);
      const targetLookFront = Math.max(0, Math.cos(this.currentYaw));
      const lookBlend = dt > 0 ? 1 - Math.exp(-8 * dt) : 1;
      this.smoothLookSide += (targetLookSide - this.smoothLookSide) * lookBlend;
      this.smoothLookFront += (targetLookFront - this.smoothLookFront) * lookBlend;

      const bodyTurn = isPerforming || isKartRide ? 0 : this.smoothLookSide * 0.24;
      const headTurn =
        isPerforming || isKartRide
          ? 0
          : this.smoothLookSide * 0.42 + clamp(this.yawVel * 0.045, -0.18, 0.18);

      const spin = (1 - reveal) * Math.PI * 3.2;

      const targetY = inCastle || inOutdoorPlayground ? pose.baseY : flightBaseY;
      if (
        posWasReset ||
        dt <= 0 ||
        isKartRide ||
        (isPerformingCastle && activeAct?.kind === 'swing')
      ) {
        this.smoothGroupY = targetY;
      } else {
        this.smoothGroupY += (targetY - this.smoothGroupY) * (1 - Math.exp(-12 * dt));
      }

      this.princessGroup.position.set(
        this.smoothPos.x,
        this.smoothGroupY,
        this.smoothPos.z + pose.offsetZ,
      );
      this.princessGroup.rotation.x = pose.groupPitchX;
      this.princessGroup.rotation.y = this.currentYaw + bodyTurn + spin + pose.yawOffset;
      this.princessGroup.scale.setScalar(scale);
      this.princessWorldPos
        .set(0, 1.1 * activeScale, 0)
        .applyQuaternion(this.princessGroup.quaternion)
        .add(this.princessGroup.position);
      this.headTopWorldPos
        .set(0, PRINCESS_MODEL_HEIGHT * scale, 0)
        .applyQuaternion(this.princessGroup.quaternion)
        .add(this.princessGroup.position);

      // Smooth bank roll & pose pitch/twist
      const targetBank = isPerforming ? 0 : clamp(-this.yawVel * 0.082, -0.32, 0.32);
      const poseBlend = dt > 0 ? 1 - Math.exp(-8.5 * dt) : 1;
      this.smoothBank += (targetBank - this.smoothBank) * poseBlend;
      this.smoothPitch += (pose.bodyPitch - this.smoothPitch) * poseBlend;

      this.bodyGroup.rotation.z = this.smoothBank + pose.bodyRoll;
      this.bodyGroup.rotation.x = this.smoothPitch;
      this.bodyGroup.rotation.y = pose.bodyTwist;

      // Head gently counter-tilts upward toward the isometric camera + pose expression
      this.headPivot.rotation.y = headTurn + pose.headYaw;
      this.headPivot.rotation.x =
        -this.smoothPitch * 0.65 -
        (isPerforming ? 0 : 0.09 + 0.13 * this.smoothLookFront) +
        pose.headPitch;
      this.headPivot.rotation.z = -this.smoothBank * 0.35 + pose.headRoll;

      this.face.animate(
        elapsed,
        pose.happy,
        pose.mouthOpen,
        headTurn + pose.headYaw,
        isPerforming ? 0 : this.smoothLookFront,
      );

      // Wings driven by pose.wingAmp and accumulated wingPhase
      const foreFlap = Math.sin(this.wingPhase);
      const foreFeather = Math.cos(this.wingPhase) * 0.14 * pose.wingAmp;
      const hindFlap = Math.sin(this.wingPhase - 0.52);

      this.wingUpperL.rotation.z = -0.1 - foreFlap * 0.48 * pose.wingAmp;
      this.wingUpperR.rotation.z = 0.1 + foreFlap * 0.48 * pose.wingAmp;
      this.wingUpperL.rotation.x = foreFeather;
      this.wingUpperR.rotation.x = foreFeather;

      this.wingLowerL.rotation.z = -0.04 - hindFlap * 0.38 * pose.wingAmp;
      this.wingLowerR.rotation.z = 0.04 + hindFlap * 0.38 * pose.wingAmp;

      // Brightness follows the wingbeat while the membrane keeps its color gradients.
      const shimmerWave = 0.5 + 0.5 * Math.sin(elapsed * 2.4);
      this.wingMembraneMat.opacity = (inCastle ? 0.78 : 0.88) + 0.08 * shimmerWave;
      this.wingFiligreeMat.opacity = (inCastle ? 0.61 : 0.68) + 0.1 * shimmerWave;

      // Articulated arms & elbows driven by blended pose
      this.leftArm.rotation.z = pose.leftArmZ + (isPerforming ? 0 : this.smoothBank * 0.25);
      this.leftArm.rotation.x = pose.leftArmX;
      this.leftElbow.rotation.z = pose.leftElbowZ;
      this.leftElbow.rotation.x = pose.leftElbowX;

      this.rightArm.rotation.z = pose.rightArmZ;
      this.rightArm.rotation.x = pose.rightArmX;
      this.rightElbow.rotation.z = pose.rightElbowZ;
      this.rightElbow.rotation.x = pose.rightElbowX;

      const hideWeaponForAct = isPerforming || isKartRide;
      this.weaponHolder.visible = !hideWeaponForAct;
      this.handSparkle.visible = !hideWeaponForAct && !inCastle && !isKartRide;
      if (this.puffPropGroup) this.puffPropGroup.visible = pose.propPuff >= 0.5;
      if (this.mirrorPropGroup) this.mirrorPropGroup.visible = pose.propMirror >= 0.5;
      if (this.forkPropGroup) this.forkPropGroup.visible = pose.propFork >= 0.5;

      if (this.handSparkle.visible) {
        this.handSparkle.scale.setScalar(0.7 + 0.24 * Math.sin(elapsed * 7.5));
        this.handSparkle.rotation.y = elapsed * 4.2;
      }

      // Articulated legs & knees driven by blended pose
      this.legFront.rotation.x = pose.legFrontX;
      this.legFront.rotation.z = pose.legFrontZ;
      this.kneeFront.rotation.x = pose.kneeFrontX;
      this.legBack.rotation.x = pose.legBackX;
      this.legBack.rotation.z = pose.legBackZ;
      this.kneeBack.rotation.x = pose.kneeBackX;

      // Animate only the visible skirt.
      if (this.royalGown?.group.visible) {
        const gown = this.royalGown.group;
        gown.rotation.z = pose.skirtSway;
        gown.rotation.x = -pose.skirtDrape * 0.9 + speedNorm * 0.12;
        const xzScale = 1 + pose.skirtFlare * 0.3;
        const yScale = 1 - pose.skirtFlare * 0.12 - pose.skirtDrape * 0.2;
        gown.scale.set(xzScale, yScale, xzScale);
      } else {
        this.skirtGroup.rotation.y = Math.sin(elapsed * 1.7) * 0.04;
        this.skirtGroup.rotation.z = pose.skirtSway;
        this.skirtGroup.rotation.x = -pose.skirtDrape * 0.82;
        this.skirtGroup.scale.y = 1 - pose.skirtDrape * 0.21;
        const skirtPitch = SKIRT_PANEL_TILT - speedNorm * 0.1 - pose.skirtFlare * 0.24;
        for (let i = 0; i < this.skirtPanels.length; i++) {
          this.skirtPanels[i]!.rotation.x = skirtPitch + Math.sin(elapsed * 2.8 + i * 0.65) * 0.045;
        }
      }

      // Long locks lag behind turns while the lighter strands frame the face.
      if (this.flowingHair) {
        const { locks, faceLocks } = this.flowingHair;
        for (let i = 0; i < locks.length; i++) {
          const wave = elapsed * 2.6 + i * 0.66;
          locks[i]!.rotation.x = 0.05 + speedNorm * 0.25 + Math.sin(wave) * 0.032;
          locks[i]!.rotation.z =
            (i - 2) * 0.033 + Math.sin(wave - 0.8) * 0.024 - this.smoothBank * 0.24;
        }
        for (let i = 0; i < faceLocks.length; i++) {
          const wave = elapsed * 2.15 + i * 1.06;
          faceLocks[i]!.rotation.x = speedNorm * 0.105 + Math.sin(wave) * 0.022;
          faceLocks[i]!.rotation.z = Math.sin(wave - 0.72) * 0.033 - this.smoothBank * 0.13;
        }
      }

      // Keep the glow gentle inside the palace so facial details stay visible.
      const glowPulse = 0.88 + Math.sin(elapsed * 2.8) * 0.12;
      this.glowSpriteMat.opacity = (inCastle ? 0.12 : 0.29) * glowPulse * reveal;
      if (this.glowSprite) {
        const gs = (inCastle ? 1.85 : 2.45) + Math.sin(elapsed * 2.8) * 0.14;
        this.glowSprite.scale.set(gs, gs * 1.12, 1);
      }
      this.glowLight.intensity = (inCastle ? 0.55 : 1.25) * glowPulse * reveal;
      this.skinMat.emissiveIntensity = inCastle ? 0.045 : 0.14;
      this.face.setEmissiveIntensity(this.skinMat.emissiveIntensity);
      this.hairMat.emissiveIntensity = inCastle ? 0.08 : 0.24;
      this.hairHighlightMat.emissiveIntensity = inCastle ? 0.12 : 0.3;

      // Spiralling pixie dust motes
      for (let i = 0; i < this.pixieDust.length; i++) {
        const mote = this.pixieDust[i]!;
        const t = (elapsed * 0.38 + i / this.pixieDust.length) % 1;
        const a = i * 2.39996 + elapsed * 1.45;
        const r = (inCastle ? 0.46 : 0.32) + t * 0.78;
        mote.position.set(
          Math.cos(a) * r,
          (inCastle ? 1.48 : 1.72) - t * 1.92,
          Math.sin(a) * r - t * 0.38,
        );
        const motePulse = 0.85 + 0.25 * Math.sin(elapsed * 8 + i);
        mote.scale.setScalar((1.22 - t * 0.88) * motePulse * (inCastle ? 0.72 : 1));
        mote.rotation.y = elapsed * 3.6 + i;
      }

      this.groundGlow.position.set(this.smoothPos.x, 0.03, this.smoothPos.z);
      this.groundGlow.scale.setScalar(0.9 + Math.sin(elapsed * 2.8) * 0.08);
      this.groundGlowMat.opacity = 0.26 * reveal;
    }

    // --- Transformation FX ---
    const fxActive =
      !gameover &&
      !inCastle &&
      (stage === 'transforming' || stage === 'returning' || this.bloomTimer > 0);
    this.fxGroup.visible = fxActive;
    if (!fxActive) return;

    this.fxGroup.position.set(this.smoothPos.x, 0, this.smoothPos.z);
    const env =
      stage === 'transforming' || stage === 'returning' ? Math.sin(Math.PI * fxProgress) : 0;

    // Crisp magical light pillar (balanced to avoid washing out warm pastel arenas)
    this.pillarOuterMat.opacity = env * 0.14;
    this.pillarInnerMat.opacity = env * 0.24;
    this.pillarOuter.rotation.y = elapsed * 1.5;
    const pillarPulse = 1 + Math.sin(elapsed * 8) * 0.05;
    this.pillarOuter.scale.set(pillarPulse, 1, pillarPulse);

    // Rune circle
    this.runeMat.opacity = env * 0.78;
    this.runeGroup.rotation.z = elapsed * 2.0;
    this.runeGroup.scale.setScalar(0.72 + env * 0.48);

    // Rising ribbons
    for (let i = 0; i < this.ribbons.length; i++) {
      const ribbon = this.ribbons[i]!;
      const phase = (fxProgress * 1.8 + i / this.ribbons.length) % 1;
      ribbon.position.y = 0.3 + phase * 6.5;
      ribbon.scale.setScalar(1.25 - phase * 0.65);
      ribbon.rotation.z = elapsed * (2 + i);
      ribbon.rotation.x = Math.PI / 2 + Math.sin(elapsed * 3 + i) * 0.25;
      this.ribbonMats[i]!.opacity = env * (1 - phase * 0.6) * 0.88;
    }

    // Double helix of stars spiralling upward
    this.helixStarMat.opacity = env * 0.95;
    const helixRadius = 1.6 - fxProgress * 0.9;
    for (let i = 0; i < this.helixStars.length; i++) {
      const star = this.helixStars[i]!;
      const strand = i % 2 === 0 ? 0 : Math.PI;
      const t = i / this.helixStars.length;
      const a = strand + t * Math.PI * 4 + elapsed * 4.2;
      star.position.set(
        Math.cos(a) * helixRadius,
        0.4 + t * 6 * (0.3 + fxProgress * 0.7),
        Math.sin(a) * helixRadius,
      );
      star.rotation.y = elapsed * 5.5 + i;
      star.scale.setScalar(0.72 + Math.sin(elapsed * 9 + i) * 0.28);
    }

    // Reveal flash
    let flash = 0;
    if (stage === 'transforming') {
      flash = smoothstep(0.62, 0.72, fxProgress) * (1 - smoothstep(0.72, 1, fxProgress));
    } else if (stage === 'returning') {
      flash = smoothstep(0.35, 0.5, fxProgress) * (1 - smoothstep(0.5, 0.8, fxProgress));
    }
    this.flashSphere.visible = flash > 0.01;
    if (this.flashSphere.visible) {
      const centerY = PRINCESS_BASE_Y + morph * PRINCESS_LIFT + 1.4;
      this.flashSphere.position.set(0, centerY, 0);
      this.flashSphere.scale.setScalar(0.8 + flash * 2.2);
      this.flashMat.opacity = flash * 0.45;
    }

    // Leaf bud: closes around her near the end of the transform, then blooms open on reveal
    let petalOpen = 0;
    let petalAlpha = 0;
    let petalScale = 1;
    if (stage === 'transforming') {
      const bud = smoothstep(0.35, 0.65, fxProgress);
      petalAlpha = bud * 0.9;
      petalScale = 0.6 + bud * 0.6;
    } else if (this.bloomTimer > 0) {
      const t = 1 - this.bloomTimer / BLOOM_DURATION;
      petalOpen = easeOutBack(clamp01(t * 1.55));
      petalAlpha = 0.9 * (1 - smoothstep(0.55, 1, t));
      petalScale = 1.2 + t * 0.9;
    }
    this.petalMat.opacity = petalAlpha;
    this.petalGroup.visible = petalAlpha > 0.01;
    if (this.petalGroup.visible) {
      this.petalGroup.position.y = PRINCESS_BASE_Y + morph * PRINCESS_LIFT + 0.65;
      this.petalGroup.rotation.y = elapsed * 0.8;
      this.petalGroup.scale.setScalar(petalScale);
      for (const pivot of this.petalPivots) {
        pivot.rotation.x = -1.25 + petalOpen * 1.5;
      }
    }
  }

  private syncWardrobe(state: GameState): void {
    const wardrobe = state.wardrobe;
    const outfitKind = wardrobe?.equippedOutfit ?? null;
    const outfitVariant = wardrobe?.equippedOutfitVariant ?? 0;
    const outfitKey = outfitKind ? `${outfitKind}:${outfitVariant}` : '';
    const makeupKind = wardrobe?.equippedMakeup ?? null;
    const weaponKind = wardrobe?.equippedWeapon ?? null;

    if (outfitKey !== this.lastOutfitKey) {
      this.lastOutfitKey = outfitKey;
      const outfitSpec = outfitKind ? getCastleOutfitSpec(outfitKind, outfitVariant) : null;
      const primaryHex = outfitSpec ? outfitSpec.primaryHex : DEFAULT_OUTFIT.gownPrimaryHex;
      const secondaryHex = outfitSpec ? outfitSpec.secondaryHex : DEFAULT_OUTFIT.gownSecondaryHex;
      const goldHex = outfitSpec ? outfitSpec.goldHex : DEFAULT_OUTFIT.gownGoldHex;
      this.leafLightMat.color.setHex(primaryHex);
      this.leafLightMat.emissive.copy(this.leafLightMat.color).multiplyScalar(0.55);
      this.leafDeepMat.color.setHex(secondaryHex);
      this.leafDeepMat.emissive.copy(this.leafDeepMat.color).multiplyScalar(0.5);
      this.leafTrimMat.color.setHex(goldHex);
      this.leafTrimMat.emissive.copy(this.leafTrimMat.color);
      if (this.royalGown) {
        const equipped = outfitSpec !== null;
        this.royalGown.group.visible = equipped;
        this.royalGown.sleeveL.visible = equipped;
        this.royalGown.sleeveR.visible = equipped;
        this.skirtGroup.visible = !equipped;
        if (outfitSpec) {
          this.royalGown.applySilhouette(outfitSpec.silhouette);
          this.royalGown.gownMat.color.setHex(primaryHex);
          this.royalGown.gownMat.emissive.setHex(primaryHex).multiplyScalar(0.08);
          this.royalGown.petticoatMat.color.setHex(secondaryHex);
          this.royalGown.petticoatMat.emissive.setHex(secondaryHex).multiplyScalar(0.08);
          this.royalGown.trimMat.color.setHex(goldHex);
          this.royalGown.trimMat.emissive.setHex(goldHex).multiplyScalar(0.12);
        }
      }
    }

    if (makeupKind !== this.lastMakeupKind) {
      this.lastMakeupKind = makeupKind;
      const set = makeupKind ? CASTLE_ROYAL_SETS[makeupKind] : DEFAULT_MAKEUP;
      this.hairMat.color.setHex(set.hairHex);
      this.hairMat.emissive.copy(this.hairMat.color).multiplyScalar(0.65);
      this.hairHighlightMat.color.setHex(set.hairHighlightHex);
      this.hairHighlightMat.emissive.copy(this.hairHighlightMat.color);
      this.face.setMakeup(set);
      this.royalCrown.crownMat.color.setHex(set.crownHex);
      this.royalCrown.crownMat.emissive.copy(this.royalCrown.crownMat.color);
      this.royalCrown.gemMat.color.setHex(set.crownGemHex);
      this.royalCrown.gemMat.emissive.copy(this.royalCrown.gemMat.color);
    }

    if (weaponKind !== this.lastWeaponKind) {
      this.lastWeaponKind = weaponKind;
      this.clearHeldWeapon();
      if (weaponKind) {
        const set = CASTLE_ROYAL_SETS[weaponKind];
        this.heldWeaponAsset = buildSignatureWeaponMesh(
          set.weaponKind,
          set.weaponPrimaryHex,
          set.weaponAccentHex,
        );
        this.weaponHolder.add(this.heldWeaponAsset.group);
      }
    }
  }

  private clearHeldWeapon(): void {
    if (!this.heldWeaponAsset) return;
    this.weaponHolder.remove(this.heldWeaponAsset.group);
    for (const g of this.heldWeaponAsset.geometries) g.dispose();
    for (const m of this.heldWeaponAsset.materials) m.dispose();
    this.heldWeaponAsset = null;
  }

  /** Remove the view and free every GPU resource. */
  dispose(): void {
    this.clearHeldWeapon();
    this.scene.remove(this.root);
    const geos = new Set<BufferGeometry>();
    const mats = new Set<Material>();
    this.root.traverse((obj) => {
      if (obj instanceof Mesh) {
        geos.add(obj.geometry as BufferGeometry);
        const m = obj.material as Material | Material[];
        if (Array.isArray(m)) for (const mm of m) mats.add(mm);
        else mats.add(m);
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    this.glowSpriteMat.dispose();
    this.glowTexture?.dispose();
    this.glowLight.dispose();
  }
}
