import {
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type {
  GameState,
  MonsterEventPhase,
  MonsterEventState,
  RoamingMonster,
  RoamingMonsterKind,
  ShelterHouse,
} from '../core/types';
import { cellToWorld } from './world';
import { createPrincessPalaceExterior } from './princessPalaceExterior3d';
import {
  createAcornLodge,
  createMushroomTowerCourt,
  createPrismTwinTowers,
  createSnowflakeCathedral,
} from './castleVariantExteriors3d';
import {
  animateCastlePrecinct,
  attachCastlePrecinct,
  getCastlePrecinct,
  type CastlePrecinctHandle,
} from './castlePrecincts3d';
import {
  applyPbrSurface,
  enableShadowsOnObject,
  generateBoxUVs,
  type PbrSurfaceKind,
} from './pbrMaterials';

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

function applyHouseShadows(houseGroup: Group): void {
  enableShadowsOnObject(houseGroup, true, true);
  houseGroup.traverse((obj) => {
    if (obj instanceof Mesh && obj.userData['noShadowCast'] === true) {
      obj.castShadow = false;
      obj.receiveShadow = obj.userData['noShadowReceive'] !== true;
    }
  });
}

const FLOOR_Y = -0.47;
const SHADOW_Y = 0.03; // Crisp ground shadow directly on the terrain (Y = 0.03)

// Reusable scratch objects (zero GC in draw)
const VEC_A = new Vector3();
const UP_AXIS = new Vector3(0, 1, 0);
const SEG_DIR = new Vector3();
const COLOR_SCRATCH = new Color();
const WARM_SHELTER_GOLD = new Color(0xfff0aa);

interface CastleTwinkleEntry {
  readonly mat: MeshStandardMaterial;
  readonly base: number;
  readonly amp: number;
  readonly speed: number;
  readonly phase: number;
}

const TWINKLE_BY_HOUSE = new WeakMap<Group, CastleTwinkleEntry[]>();
const NO_TWINKLES: readonly CastleTwinkleEntry[] = [];

function registerCastleTwinkle(
  house: Group,
  mat: MeshStandardMaterial,
  base: number,
  amp: number,
  speed: number,
  phase: number,
): MeshStandardMaterial {
  let list = TWINKLE_BY_HOUSE.get(house);
  if (!list) {
    list = [];
    TWINKLE_BY_HOUSE.set(house, list);
  }
  list.push({ mat, base, amp, speed, phase });
  return mat;
}

function createCastleBulbMats(
  house: Group,
  colors: readonly number[],
  base = 1.52,
  amp = 0.24,
): MeshStandardMaterial[] {
  const mats: MeshStandardMaterial[] = [];
  for (let i = 0; i < colors.length; i++) {
    const hex = colors[i]!;
    const mat = new MeshStandardMaterial({
      color: 0xfffef6,
      emissive: hex,
      emissiveIntensity: base,
      roughness: 0.1,
      metalness: 0.05,
    });
    registerCastleTwinkle(house, mat, base, amp, 2.9 + (i % 3) * 0.85, i * 1.4);
    mats.push(mat);
  }
  return mats;
}

/**
 * Drape a graceful catenary string-light garland of glowing HDR fairy bulbs between
 * castle bastion towers, turrets, gatehouses, or lampposts.
 */
function addCastleFairyGarland(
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
      bulb.position.set(nx, ny - 0.12, nz);
      parent.add(bulb);
    }

    px = nx;
    py = ny;
    pz = nz;
  }
}

/** Wreath a castle gateway arch with lush climbing roses & weeping wisteria blossom clusters. */
function addArchFloralWreath(
  parent: Group,
  radius: number,
  centerY: number,
  zOffset: number,
  roseHex: number,
  wisteriaHex: number,
  count = 9,
): void {
  const leafMat = new MeshStandardMaterial({
    color: 0x35964c,
    emissive: 0x165e2a,
    emissiveIntensity: 0.08,
    roughness: 0.72,
  });
  const roseMat = new MeshStandardMaterial({
    color: roseHex,
    emissive: roseHex,
    emissiveIntensity: 0.34,
    roughness: 0.34,
  });
  const wistMat = new MeshStandardMaterial({
    color: wisteriaHex,
    emissive: wisteriaHex,
    emissiveIntensity: 0.36,
    roughness: 0.34,
  });
  const leafGeo = new SphereGeometry(0.24, 7, 6);
  const bloomGeo = new SphereGeometry(0.18, 7, 6);
  const droopGeo = new ConeGeometry(0.11, 0.42, 6);

  for (let i = 0; i < count; i++) {
    const a = (i / (count - 1)) * Math.PI;
    const x = Math.cos(a) * radius;
    const y = centerY + Math.sin(a) * radius;
    const leaf = new Mesh(leafGeo, leafMat);
    leaf.scale.set(1.2, 0.85, 0.7);
    leaf.position.set(x, y, zOffset);
    parent.add(leaf);

    const bloom = new Mesh(bloomGeo, i % 2 === 0 ? roseMat : wistMat);
    bloom.position.set(x * 1.04, y + 0.08, zOffset + 0.12);
    parent.add(bloom);

    if (i > 0 && i < count - 1 && i % 2 === 1) {
      const droop = new Mesh(droopGeo, wistMat);
      droop.rotation.x = Math.PI;
      droop.position.set(x * 0.98, y - 0.24, zOffset + 0.14);
      parent.add(droop);
    }
  }
}

/** Create a small fluttering silk pennant flag mesh on a golden pole. */
function createSilkPennant(
  poleHeight: number,
  flagColor: number,
  name: string,
  poleMat: MeshStandardMaterial,
): Group {
  const grp = new Group();
  const pole = new Mesh(new CylinderGeometry(0.06, 0.08, poleHeight, 8), poleMat);
  pole.position.y = poleHeight * 0.5;
  grp.add(pole);

  const finial = new Mesh(new SphereGeometry(0.14, 8, 8), poleMat);
  finial.position.y = poleHeight;
  grp.add(finial);

  const flagGeo = new BoxGeometry(1.1, 0.48, 0.06);
  flagGeo.translate(0.55, 0, 0);
  const flagMat = new MeshStandardMaterial({
    color: flagColor,
    emissive: flagColor,
    emissiveIntensity: 0.22,
    roughness: 0.46,
    envMapIntensity: 0.9,
  });
  const flag = new Mesh(flagGeo, flagMat);
  flag.position.set(0.05, poleHeight - 0.3, 0);
  flag.name = name;
  grp.add(flag);

  return grp;
}

/** Create a glowing crystal garden lamppost for castle courtyards. */
function createGardenLamppost(
  postMat: MeshStandardMaterial,
  glowColor: number,
  height = 2.4,
  house?: Group,
): Group {
  const lamp = new Group();
  const post = new Mesh(boxUv(new CylinderGeometry(0.1, 0.16, height, 8), 2.0), postMat);
  post.position.y = height * 0.5;
  lamp.add(post);

  const cap = new Mesh(new ConeGeometry(0.32, 0.28, 6), postMat);
  cap.position.y = height + 0.52;
  lamp.add(cap);

  const lanternMat = new MeshStandardMaterial({
    color: 0xfffef4,
    emissive: glowColor,
    emissiveIntensity: 1.52,
    roughness: 0.1,
  });
  if (house) {
    registerCastleTwinkle(house, lanternMat, 1.52, 0.22, 3.2, height * 1.3);
  }
  const lantern = markGlowDecor(new Mesh(new OctahedronGeometry(0.34, 0), lanternMat));
  lantern.position.y = height + 0.22;
  lamp.add(lantern);
  return lamp;
}

/** Create a lush blooming fairytale courtyard rose bush cluster. */
function createCourtyardRoseBush(flowerColor: number): Group {
  const bush = new Group();
  const leafMat = new MeshStandardMaterial({
    color: 0x399c46,
    emissive: 0x1b5e20,
    emissiveIntensity: 0.08,
    roughness: 0.74,
    envMapIntensity: 0.72,
  });
  const mound = new Mesh(new SphereGeometry(0.78, 10, 8), leafMat);
  mound.scale.set(1.18, 0.8, 1.18);
  mound.position.y = 0.42;
  bush.add(mound);

  const roseGeo = new SphereGeometry(0.19, 8, 6);
  const roseMat = new MeshStandardMaterial({
    color: flowerColor,
    emissive: flowerColor,
    emissiveIntensity: 0.32,
    roughness: 0.36,
    envMapIntensity: 0.86,
  });
  const goldBudMat = new MeshStandardMaterial({
    color: 0xfff5cc,
    emissive: 0xffd54f,
    emissiveIntensity: 0.65,
    roughness: 0.24,
  });
  const roseOffsets: readonly [number, number, number][] = [
    [-0.36, 0.84, 0.28],
    [0.36, 0.8, 0.24],
    [0, 0.96, -0.14],
    [-0.2, 0.74, -0.36],
    [0.26, 0.72, -0.26],
    [0.04, 0.82, 0.42],
  ];
  for (let i = 0; i < roseOffsets.length; i++) {
    const [rx, ry, rz] = roseOffsets[i]!;
    const rose = new Mesh(roseGeo, i === 5 ? goldBudMat : roseMat);
    rose.position.set(rx, ry, rz);
    bush.add(rose);
  }
  return bush;
}

// --- Visual structures for Shelter Houses ---

interface ShelterSparkleMote {
  readonly mesh: Mesh<OctahedronGeometry, MeshStandardMaterial>;
  readonly baseAngle: number;
  readonly radius: number;
  readonly speed: number;
  readonly bobSpeed: number;
  readonly phase: number;
  readonly baseScale: number;
}

const SHELTER_CULL_DISTANCE = 70;
const NO_MOTES: readonly ShelterSparkleMote[] = [];

interface ShelterVisualEntry {
  readonly shelter: ShelterHouse;
  readonly group: Group;
  readonly houseGroup: Group;
  readonly domeGroup: Group;
  readonly domeMesh: Mesh<SphereGeometry, MeshStandardMaterial>;
  readonly domeMat: MeshStandardMaterial;
  readonly domeLattice: Mesh<SphereGeometry, MeshBasicMaterial>;
  readonly domeLatticeMat: MeshBasicMaterial;
  readonly groundRing: Mesh<RingGeometry, MeshBasicMaterial>;
  readonly groundRingMat: MeshBasicMaterial;
  readonly auraPillar: Mesh<CylinderGeometry, MeshBasicMaterial>;
  readonly auraPillarMat: MeshBasicMaterial;
  readonly beaconBeam: Mesh<CylinderGeometry, MeshBasicMaterial>;
  readonly beaconBeamMat: MeshBasicMaterial;
  readonly sparkMotes: readonly ShelterSparkleMote[];
  readonly precinct?: CastlePrecinctHandle;
  readonly twinkleMats: readonly CastleTwinkleEntry[];
  // Dynamic state
  insideLevel: number; // 0..1 smooth interpolation
  warningLevel: number; // 0..1 smooth interpolation
  strikeLevel: number; // 0..1 deflection flash
}

/**
 * Creates the 3D geometry for a Fairy Mushroom House:
 * Tapered ivory stem, plump pastel dome cap with decorative spots, rounded wooden door,
 * glowing entrance archway, round fairy windows, and cute chimney with spores.
 */
function createMushroomHouse(shelter: ShelterHouse): Group {
  const house = new Group();
  house.name = 'mushroom-cottage-exterior';
  const capColor = shelter.colorHex;

  // 1. Mushroom Stem / Stalk (tapered rounded ivory cylinder with subtle organic bark grain)
  const stemGeo = boxUv(new CylinderGeometry(2.3, 3.4, 4.0, 18), 3.2);
  const stemMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfff9f0,
      emissive: 0x443b30,
      emissiveIntensity: 0.04,
      roughness: 0.62,
      metalness: 0.03,
    }),
    'bark',
    { bumpScale: 0.14, envMapIntensity: 0.72 },
  );
  const stem = new Mesh(stemGeo, stemMat);
  stem.position.y = 1.6;
  house.add(stem);

  // 2. Mushroom Cap: plump fairy dome
  const capGeo = new SphereGeometry(5.4, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.52);
  capGeo.scale(1, 0.65, 1);
  const capMat = new MeshStandardMaterial({
    color: capColor,
    emissive: capColor,
    emissiveIntensity: 0.12,
    roughness: 0.36,
    metalness: 0.06,
    envMapIntensity: 0.85,
  });
  const cap = new Mesh(capGeo, capMat);
  cap.position.y = 3.6;
  house.add(cap);

  // Cap under-skirt / gills ring
  const skirtGeo = new RingGeometry(2.2, 5.3, 24);
  const skirtMat = new MeshStandardMaterial({
    color: 0xfff1dc,
    emissive: 0x554433,
    emissiveIntensity: 0.04,
    side: DoubleSide,
    roughness: 0.65,
  });
  const skirt = new Mesh(skirtGeo, skirtMat);
  skirt.rotation.x = Math.PI / 2;
  skirt.position.y = 3.58;
  house.add(skirt);

  // 3. Cute Polka Dots on the cap (pastel white/cream spots embedded on the curved cap)
  const spotGeo = new SphereGeometry(0.55, 10, 8);
  spotGeo.scale(1, 0.35, 1);
  const spotMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe6f5,
    emissiveIntensity: 0.08,
    roughness: 0.4,
    envMapIntensity: 0.82,
  });

  const spotAngles = [
    { azimuth: 0.2, elevation: 0.55, r: 4.1 },
    { azimuth: 1.1, elevation: 0.75, r: 3.4 },
    { azimuth: 2.3, elevation: 0.6, r: 3.9 },
    { azimuth: 3.5, elevation: 0.8, r: 3.2 },
    { azimuth: 4.6, elevation: 0.5, r: 4.2 },
    { azimuth: 5.7, elevation: 0.7, r: 3.6 },
    { azimuth: 0.9, elevation: 0.3, r: 4.8 },
    { azimuth: 2.9, elevation: 0.35, r: 4.7 },
    { azimuth: 4.1, elevation: 0.28, r: 4.85 },
    { azimuth: 0.0, elevation: 0.95, r: 2.1 }, // near top
  ];

  for (const s of spotAngles) {
    const spot = new Mesh(spotGeo, spotMat);
    const sx = Math.cos(s.azimuth) * s.r;
    const sz = Math.sin(s.azimuth) * s.r;
    const sy = 3.6 + Math.sin(s.elevation) * 2.3;
    spot.position.set(sx, sy, sz);
    spot.lookAt(sx * 1.5, sy + 0.8, sz * 1.5);
    house.add(spot);
  }

  // 4. Arched Fairy Door with warm glowing portal
  const doorGroup = new Group();
  doorGroup.position.set(0, 0, 3.1);

  // Wooden door slab (PBR timber bark texture)
  const doorGeo = boxUv(new RoundedBoxGeometry(1.6, 2.5, 0.25, 3, 0.08), 2.2);
  const doorMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x9c6836,
      roughness: 0.76,
      metalness: 0.05,
    }),
    'bark',
    { bumpScale: 0.2, envMapIntensity: 0.7 },
  );
  const doorMesh = new Mesh(doorGeo, doorMat);
  doorMesh.position.y = 1.25;
  doorGroup.add(doorMesh);

  // Glowing magical entrance arch + climbing floral wreath
  const archMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xfffef2,
      emissive: 0xffd54f,
      emissiveIntensity: 1.48,
      roughness: 0.14,
      side: DoubleSide,
    }),
    1.48,
    0.2,
    2.6,
    0.2,
  );
  const archGeo = new RingGeometry(0.85, 1.15, 18, 1, 0, Math.PI);
  const arch = markGlowDecor(new Mesh(archGeo, archMat));
  arch.position.set(0, 1.9, 0.15);
  doorGroup.add(arch);

  // Glowing doorway threshold light (warm storybook interior radiance!)
  const thresholdGeo = new CircleGeometry(0.78, 16, 0, Math.PI);
  const thresholdMat = new MeshStandardMaterial({
    color: 0xfff8d6,
    emissive: 0xffc848,
    emissiveIntensity: 1.42,
    transparent: true,
    opacity: 0.92,
    roughness: 0.14,
    side: DoubleSide,
  });
  const threshold = markGlowDecor(new Mesh(thresholdGeo, thresholdMat));
  threshold.position.set(0, 1.9, 0.14);
  doorGroup.add(threshold);
  addArchFloralWreath(doorGroup, 1.24, 1.9, 0.18, 0xff70a6, 0xd8a6ff, 7);

  // Brass knob
  const knobGeo = new SphereGeometry(0.12, 8, 8);
  const knobMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffd700,
      metalness: 0.86,
      roughness: 0.18,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.25 },
  );
  const knob = new Mesh(knobGeo, knobMat);
  knob.position.set(0.55, 1.15, 0.18);
  doorGroup.add(knob);

  house.add(doorGroup);

  // 5. Cute Round Fairy Windows on sides (radiant warm stained glass + muntin bars!)
  const windowAngles = [-Math.PI * 0.45, Math.PI * 0.45];
  const winFrameGeo = boxUv(new RingGeometry(0.48, 0.68, 16), 1.6);
  const winFrameMat = pbrMat(
    new MeshStandardMaterial({ color: 0x7d4e27, roughness: 0.78 }),
    'bark',
    { bumpScale: 0.16, envMapIntensity: 0.68 },
  );
  const winGlassGeo = new CircleGeometry(0.48, 16);
  const winGlassMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xfffef0,
      emissive: 0xffca48,
      emissiveIntensity: 1.46,
      roughness: 0.12,
      side: DoubleSide,
    }),
    1.46,
    0.18,
    2.4,
    1.1,
  );
  const muntinGeo = new BoxGeometry(0.92, 0.06, 0.05);

  for (const wa of windowAngles) {
    const winGrp = new Group();
    const wx = Math.sin(wa) * 2.85;
    const wz = Math.cos(wa) * 2.85;
    winGrp.position.set(wx, 2.0, wz);
    winGrp.rotation.y = wa;

    const frame = new Mesh(winFrameGeo, winFrameMat);
    const glass = markGlowDecor(new Mesh(winGlassGeo, winGlassMat));
    const barH = new Mesh(muntinGeo, winFrameMat);
    barH.position.z = 0.03;
    const barV = new Mesh(muntinGeo, winFrameMat);
    barV.rotation.z = Math.PI / 2;
    barV.position.z = 0.03;
    winGrp.add(frame, glass, barH, barV);
    house.add(winGrp);
  }

  // 6. Cute Mushroom Chimney on the roof (PBR stone masonry!)
  const chimneyGeo = boxUv(new CylinderGeometry(0.35, 0.42, 1.8, 10), 2.0);
  const chimneyMat = pbrMat(
    new MeshStandardMaterial({ color: 0xb08060, roughness: 0.84 }),
    'stoneMasonry',
    { bumpScale: 0.2, envMapIntensity: 0.72 },
  );
  const chimney = new Mesh(chimneyGeo, chimneyMat);
  chimney.position.set(1.6, 5.2, -1.2);
  chimney.rotation.z = -0.15;
  house.add(chimney);

  // Chimney cap
  const chimneyCapGeo = new SphereGeometry(0.55, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const chimneyCapMat = new MeshStandardMaterial({
    color: capColor,
    emissive: capColor,
    emissiveIntensity: 0.12,
    roughness: 0.4,
  });
  const chimneyCap = new Mesh(chimneyCapGeo, chimneyCapMat);
  chimneyCap.position.set(1.7, 6.1, -1.2);
  house.add(chimneyCap);

  // 7. Cozy cobblestone stepping path & fairy garden fence + blooming mini-mushrooms
  const stoneGeo = boxUv(new CylinderGeometry(0.58, 0.68, 0.14, 8), 2.0);
  const stoneMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xf7e1ec,
      emissive: 0x6b4b5d,
      emissiveIntensity: 0.04,
      roughness: 0.78,
    }),
    'stoneMasonry',
    { bumpScale: 0.18, envMapIntensity: 0.76 },
  );
  for (let i = 0; i < 5; i++) {
    const stone = markGroundOverlay(new Mesh(stoneGeo, stoneMat));
    stone.position.set(Math.sin(i * 0.7) * 0.45, 0.06, 4.0 + i * 1.25);
    stone.scale.set(1.1 - i * 0.06, 1, 0.85);
    house.add(stone);
  }

  const picketMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfff3e0,
      emissive: 0xffe0b2,
      emissiveIntensity: 0.05,
      roughness: 0.72,
    }),
    'bark',
    { bumpScale: 0.16, envMapIntensity: 0.7 },
  );
  const picketCount = 8;
  const mushCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const mushBulbGeo = new OctahedronGeometry(0.13, 0);
  const mushBulbMats = createCastleBulbMats(house, [0xffe070, capColor, 0xffb3e0], 1.5, 0.25);
  for (let i = 0; i < picketCount; i++) {
    const angle = (i / picketCount) * Math.PI * 2 + 0.35;
    if (Math.sin(angle) > 0.75 && Math.abs(Math.cos(angle)) < 0.55) continue;
    const lx = Math.cos(angle) * 6.5;
    const lz = Math.sin(angle) * 6.5;
    const lamp = createGardenLamppost(picketMat, capColor, 1.35, house);
    lamp.position.set(lx, 0, lz);
    house.add(lamp);

    // Graceful fairy-light garland draping from the mushroom cap eaves down to each garden lamppost!
    addCastleFairyGarland(
      house,
      Math.cos(angle) * 4.85,
      3.62,
      Math.sin(angle) * 4.85,
      lx,
      1.55,
      lz,
      0.34,
      5,
      picketMat,
      mushBulbMats,
      mushBulbGeo,
      mushCordGeo,
    );
  }

  const miniCapGeo = new SphereGeometry(0.62, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.52);
  const miniStemGeo = boxUv(new CylinderGeometry(0.24, 0.34, 0.75, 10), 1.8);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.25;
    const mx = Math.cos(a) * 4.5;
    const mz = Math.sin(a) * 4.5;
    if (mz > 3.2 && Math.abs(mx) < 2.2) continue;
    const ms = new Mesh(miniStemGeo, stemMat);
    ms.position.set(mx, 0.38, mz);
    const mc = new Mesh(miniCapGeo, capMat);
    mc.position.set(mx, 0.76, mz);
    house.add(ms, mc);
  }

  const sporeGeo = new SphereGeometry(0.16, 8, 8);
  const sporeMat = new MeshStandardMaterial({
    color: 0xfff5fb,
    emissive: 0xffb3e6,
    emissiveIntensity: 1.42,
    transparent: true,
    opacity: 0.9,
    roughness: 0.12,
  });
  for (let i = 0; i < 4; i++) {
    const spore = markGlowDecor(new Mesh(sporeGeo, sporeMat));
    spore.position.set(1.7 + Math.sin(i * 1.4) * 0.3, 6.7 + i * 0.55, -1.2 + Math.cos(i) * 0.25);
    spore.name = `mushroomSpore_${i}`;
    house.add(spore);
  }

  return house;
}

/**
 * Creates the 3D geometry for the Central Royal Fairytale Citadel:
 * 3-tier white-marble & rose-gold octagonal plinth, velvet rose carpet runner,
 * outer curtain wall with 6 bastion towers, 2-tier cathedral keep with stained-glass
 * windows, 9 soaring spires with fluttering silk flags, rotating golden crown halo
 * & star finial, and grand royal gatehouse with blooming courtyard rose bushes.
 */
function createCastleHouse(shelter: ShelterHouse): Group {
  const house = new Group();
  const royalGold = shelter.colorHex;

  const marbleMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfffaf3,
      emissive: 0x523f4f,
      emissiveIntensity: 0.04,
      roughness: 0.3,
      metalness: 0.06,
    }),
    'marble',
    { bumpScale: 0.09, envMapIntensity: 0.85 },
  );
  const curtainStoneMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xf7f1e8,
      emissive: 0x453b36,
      emissiveIntensity: 0.03,
      roughness: 0.76,
      metalness: 0.05,
    }),
    'stoneMasonry',
    { bumpScale: 0.18, envMapIntensity: 0.78 },
  );
  const roseGoldMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffdf7a,
      emissive: 0xffb830,
      emissiveIntensity: 0.24,
      roughness: 0.16,
      metalness: 0.88,
    }),
    'agedMetal',
    { bumpScale: 0.06, envMapIntensity: 1.35 },
  );
  const royalPurpleRoofMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xa44cf2,
      emissive: 0x6b21b8,
      emissiveIntensity: 0.18,
      roughness: 0.38,
      metalness: 0.2,
    }),
    'roofSlate',
    { bumpScale: 0.18, envMapIntensity: 1.02 },
  );
  const rosePinkRoofMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xff6da8,
      emissive: 0xd6246f,
      emissiveIntensity: 0.15,
      roughness: 0.38,
      metalness: 0.18,
    }),
    'roofSlate',
    { bumpScale: 0.18, envMapIntensity: 1.0 },
  );
  const periwinkleRoofMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x5c7cfa,
      emissive: 0x2f49d6,
      emissiveIntensity: 0.16,
      roughness: 0.38,
      metalness: 0.2,
    }),
    'roofSlate',
    { bumpScale: 0.18, envMapIntensity: 1.02 },
  );
  const stainedGlassMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xfffef0,
      emissive: 0xffc648,
      emissiveIntensity: 1.48,
      roughness: 0.1,
      metalness: 0.06,
      side: DoubleSide,
    }),
    1.48,
    0.18,
    2.4,
    0.5,
  );
  const castleCordGeo = new CylinderGeometry(0.024, 0.024, 1, 5);
  const castleBulbGeo = new OctahedronGeometry(0.15, 0);
  const castleBulbMats = createCastleBulbMats(
    house,
    [0xffe072, 0xfff2ba, 0xff9ad5, 0x9ef6ff],
    1.56,
    0.26,
  );

  // 1. 3-Tier Octagonal White-Marble & Rose-Gold Plinth
  const plinthSpecs: readonly { r: number; h: number; y: number }[] = [
    { r: 12.0, h: 0.55, y: 0.27 },
    { r: 10.4, h: 0.5, y: 0.75 },
    { r: 8.6, h: 0.45, y: 1.2 },
  ];
  for (const p of plinthSpecs) {
    const tier = new Mesh(boxUv(new CylinderGeometry(p.r, p.r + 0.35, p.h, 8), 4.5), marbleMat);
    tier.position.y = p.y;
    house.add(tier);

    const trim = new Mesh(boxUv(new TorusGeometry(p.r, 0.09, 6, 32), 2.5), roseGoldMat);
    trim.rotation.x = Math.PI / 2;
    trim.position.y = p.y + p.h * 0.48;
    house.add(trim);
  }

  // Inlaid golden courtyard mosaic ring
  const mosaic = new Mesh(
    new RingGeometry(5.5, 8.2, 32),
    new MeshBasicMaterial({
      color: 0xffe082,
      transparent: true,
      opacity: 0.4,
      side: DoubleSide,
    }),
  );
  mosaic.rotation.x = -Math.PI / 2;
  mosaic.position.y = 1.45;
  house.add(mosaic);

  // Velvet rose-pink & gold royal carpet runner extending toward +Z
  const carpet = markGroundOverlay(
    new Mesh(
      new BoxGeometry(2.5, 0.08, 8.2),
      new MeshStandardMaterial({
        color: 0xd8326a,
        emissive: 0x880e4f,
        emissiveIntensity: 0.08,
        roughness: 0.76,
        envMapIntensity: 0.7,
      }),
    ),
  );
  carpet.position.set(0, 1.46, 8.2);
  house.add(carpet);

  for (const side of [-1, 1] as const) {
    const carpetBorder = markGroundOverlay(
      new Mesh(boxUv(new BoxGeometry(0.18, 0.1, 8.2), 2.5), roseGoldMat),
    );
    carpetBorder.position.set(side * 1.26, 1.47, 8.2);
    house.add(carpetBorder);
  }

  // 2. Outer Curtain Wall & 6 Perimeter Bastion Towers (stoneMasonry curtain wall!)
  const bastionAngles = [
    Math.PI * 0.18,
    Math.PI * 0.82,
    Math.PI * 1.08,
    Math.PI * 1.38,
    Math.PI * 1.62,
    Math.PI * 1.92,
  ];
  const wallGeo = boxUv(new BoxGeometry(3.8, 2.3, 0.55), 3.2);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    // Leave wide front royal gate avenue open around +Z (a ≈ PI/2)
    if (Math.sin(a) > 0.72 && Math.abs(Math.cos(a)) < 0.72) continue;
    const wall = new Mesh(wallGeo, curtainStoneMat);
    wall.position.set(Math.cos(a) * 9.5, 1.9, Math.sin(a) * 9.5);
    wall.rotation.y = -a + Math.PI / 2;
    house.add(wall);
  }

  let flagIndex = 0;
  const bastionBodyGeo = boxUv(new CylinderGeometry(1.15, 1.32, 4.4, 12), 3.2);
  const bastionRoofGeo = boxUv(new ConeGeometry(1.5, 3.2, 12), 2.4);
  for (let i = 0; i < bastionAngles.length; i++) {
    const a = bastionAngles[i]!;
    const bx = Math.cos(a) * 9.6;
    const bz = Math.sin(a) * 9.6;

    const tower = new Mesh(bastionBodyGeo, marbleMat);
    tower.position.set(bx, 2.9, bz);
    const roof = new Mesh(bastionRoofGeo, i % 2 === 0 ? rosePinkRoofMat : periwinkleRoofMat);
    roof.position.set(bx, 6.6, bz);
    house.add(tower, roof);

    const pennant = createSilkPennant(
      1.6,
      i % 2 === 0 ? 0xff80ab : 0x80d8ff,
      `castleFlag_${flagIndex++}`,
      roseGoldMat,
    );
    pennant.position.set(bx, 8.1, bz);
    house.add(pennant);

    // Radiant golden stained-glass window facing outward on each perimeter bastion tower!
    const bWin = markGlowDecor(new Mesh(new CircleGeometry(0.36, 12, 0, Math.PI), stainedGlassMat));
    bWin.position.set(bx + Math.cos(a) * 1.24, 3.85, bz + Math.sin(a) * 1.24);
    bWin.rotation.y = -a + Math.PI / 2;
    house.add(bWin);
  }

  // Twinkling catenary fairytale string-light garlands draped between all perimeter bastion towers!
  for (let i = 0; i < bastionAngles.length; i++) {
    const a0 = bastionAngles[i]!;
    const a1 = bastionAngles[(i + 1) % bastionAngles.length]!;
    const ax = Math.cos(a0) * 9.6;
    const az = Math.sin(a0) * 9.6;
    const bx = Math.cos(a1) * 9.6;
    const bz = Math.sin(a1) * 9.6;
    // Across the front royal entrance gap (i === 0), arch the festive swag high overhead!
    const sag = i === 0 ? 1.15 : 0.72;
    const hangY = i === 0 ? 5.65 : 5.05;
    addCastleFairyGarland(
      house,
      ax,
      hangY,
      az,
      bx,
      hangY,
      bz,
      sag,
      i === 0 ? 11 : 7,
      roseGoldMat,
      castleBulbMats,
      castleBulbGeo,
      castleCordGeo,
    );
  }

  // Courtyard lampposts, glowing promenade string lights & blooming rose bushes along the royal promenade
  for (const side of [-1, 1] as const) {
    for (const lz of [6.4, 10.2]) {
      const lamp = createGardenLamppost(roseGoldMat, 0xffd86b, 2.5, house);
      lamp.position.set(side * 2.1, 1.4, lz);
      house.add(lamp);
    }
    addCastleFairyGarland(
      house,
      side * 2.1,
      4.02,
      6.4,
      side * 2.1,
      4.02,
      10.2,
      0.34,
      6,
      roseGoldMat,
      castleBulbMats,
      castleBulbGeo,
      castleCordGeo,
    );
    const bush = createCourtyardRoseBush(side < 0 ? 0xff5ec4 : 0xff85c0);
    bush.position.set(side * 3.4, 1.4, 6.6);
    house.add(bush);
  }

  // 3. Grand 2-Tier Royal Cathedral Keep
  const lowerKeep = new Mesh(boxUv(new CylinderGeometry(4.6, 5.1, 5.0, 18), 4.2), marbleMat);
  lowerKeep.position.y = 3.8;
  house.add(lowerKeep);

  const midCornice = new Mesh(boxUv(new TorusGeometry(4.68, 0.14, 8, 28), 2.5), roseGoldMat);
  midCornice.rotation.x = Math.PI / 2;
  midCornice.position.y = 6.3;
  house.add(midCornice);

  // Parapet / Battlements ring on top of lower keep
  const battlementGeo = boxUv(new BoxGeometry(0.82, 0.72, 0.48), 2.0);
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2;
    const bm = new Mesh(battlementGeo, marbleMat);
    bm.position.set(Math.cos(angle) * 4.5, 6.65, Math.sin(angle) * 4.5);
    bm.rotation.y = -angle + Math.PI / 2;
    house.add(bm);
  }

  // Glowing golden stained-glass windows around lower & upper keep (with gilded arch trims!)
  const winPaneGeo = new CircleGeometry(0.48, 14, 0, Math.PI);
  const winRimGeo = new RingGeometry(0.47, 0.57, 14, 1, 0, Math.PI);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    if (Math.sin(a) > 0.85 && Math.abs(Math.cos(a)) < 0.5) continue;
    const win = markGlowDecor(new Mesh(winPaneGeo, stainedGlassMat));
    win.position.set(Math.cos(a) * 4.86, 4.1, Math.sin(a) * 4.86);
    win.rotation.y = -a + Math.PI / 2;
    const rim = new Mesh(winRimGeo, roseGoldMat);
    rim.position.set(Math.cos(a) * 4.88, 4.1, Math.sin(a) * 4.88);
    rim.rotation.y = -a + Math.PI / 2;
    house.add(win, rim);
  }

  // Upper Cathedral Keep & Balconies
  const upperKeep = new Mesh(boxUv(new CylinderGeometry(3.0, 3.35, 3.8, 16), 3.8), marbleMat);
  upperKeep.position.y = 8.2;
  house.add(upperKeep);

  const upperCornice = new Mesh(boxUv(new TorusGeometry(3.08, 0.12, 8, 24), 2.2), roseGoldMat);
  upperCornice.rotation.x = Math.PI / 2;
  upperCornice.position.y = 10.1;
  house.add(upperCornice);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const win = markGlowDecor(new Mesh(winPaneGeo, stainedGlassMat));
    win.scale.setScalar(0.88);
    win.position.set(Math.cos(a) * 3.18, 8.3, Math.sin(a) * 3.18);
    win.rotation.y = -a + Math.PI / 2;
    const rim = new Mesh(winRimGeo, roseGoldMat);
    rim.scale.setScalar(0.88);
    rim.position.set(Math.cos(a) * 3.2, 8.3, Math.sin(a) * 3.2);
    rim.rotation.y = -a + Math.PI / 2;
    house.add(win, rim);
  }

  // 4. Monumental Central Cathedral Spire + Golden Crown Halo + Star Finial
  const spireRoof = new Mesh(boxUv(new ConeGeometry(3.35, 8.6, 16), 3.0), royalPurpleRoofMat);
  spireRoof.position.y = 14.3;
  house.add(spireRoof);

  for (let i = 0; i < 3; i++) {
    const band = new Mesh(boxUv(new TorusGeometry(2.7 - i * 0.72, 0.09, 8, 24), 2.0), roseGoldMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 11.4 + i * 2.0;
    house.add(band);
  }

  // Floating Golden Crown Halo orbiting the spire
  const crownHaloGroup = new Group();
  crownHaloGroup.position.y = 17.5;
  crownHaloGroup.name = 'castleCrownHalo';
  const haloRing = new Mesh(boxUv(new TorusGeometry(2.1, 0.09, 8, 28), 2.0), roseGoldMat);
  haloRing.rotation.x = Math.PI / 2;
  crownHaloGroup.add(haloRing);
  const jewelGeo = new OctahedronGeometry(0.28, 0);
  const jewelMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xffd1ec,
      emissive: 0xff52a8,
      emissiveIntensity: 1.52,
      roughness: 0.1,
      metalness: 0.25,
      envMapIntensity: 1.4,
    }),
    1.52,
    0.26,
    3.1,
    0.8,
  );
  for (let i = 0; i < 6; i++) {
    const ja = (i / 6) * Math.PI * 2;
    const jewel = markGlowDecor(new Mesh(jewelGeo, jewelMat));
    jewel.position.set(Math.cos(ja) * 2.1, 0, Math.sin(ja) * 2.1);
    crownHaloGroup.add(jewel);
  }
  house.add(crownHaloGroup);

  // Golden star finial atop central spire (radiant HDR fairytale beacon!)
  const starGeo = new OctahedronGeometry(1.12, 0);
  const starMat = registerCastleTwinkle(
    house,
    pbrMat(
      new MeshStandardMaterial({
        color: 0xfff8c4,
        emissive: royalGold,
        emissiveIntensity: 1.62,
        roughness: 0.12,
        metalness: 0.72,
      }),
      'agedMetal',
      { bumpScale: 0.05, envMapIntensity: 1.45 },
    ),
    1.62,
    0.26,
    2.6,
    0,
  );
  const starFinial = markGlowDecor(new Mesh(starGeo, starMat));
  starFinial.position.y = 19.6;
  starFinial.name = 'starFinial';
  house.add(starFinial);

  const centerPennant = createSilkPennant(1.8, 0xffd700, `castleFlag_${flagIndex++}`, roseGoldMat);
  centerPennant.position.y = 18.6;
  house.add(centerPennant);

  // 5. 4 Tall Mid-Tier Flanking Corner Turrets + Upper Sky-Garlands to Central Keep!
  const turretAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const turretBodyGeo = boxUv(new CylinderGeometry(1.25, 1.42, 6.2, 12), 3.4);
  const turretRoofGeo = boxUv(new ConeGeometry(1.65, 3.8, 12), 2.5);

  for (let i = 0; i < turretAngles.length; i++) {
    const ta = turretAngles[i]!;
    const tx = Math.cos(ta) * 5.0;
    const tz = Math.sin(ta) * 5.0;

    const turret = new Mesh(turretBodyGeo, marbleMat);
    turret.position.set(tx, 4.4, tz);

    const roof = new Mesh(turretRoofGeo, i % 2 === 0 ? rosePinkRoofMat : periwinkleRoofMat);
    roof.position.set(tx, 9.3, tz);

    const pennant = createSilkPennant(1.5, 0xffd700, `castleFlag_${flagIndex++}`, roseGoldMat);
    pennant.position.set(tx, 11.1, tz);

    house.add(turret, roof, pennant);

    // Sweeping fairytale string-light garlands from each corner turret up to the upper keep cornice!
    addCastleFairyGarland(
      house,
      tx,
      7.45,
      tz,
      Math.cos(ta) * 3.05,
      10.1,
      Math.sin(ta) * 3.05,
      0.55,
      5,
      roseGoldMat,
      castleBulbMats,
      castleBulbGeo,
      castleCordGeo,
    );
    // And connecting adjacent corner turrets around the cathedral keep
    const nextA = turretAngles[(i + 1) % turretAngles.length]!;
    addCastleFairyGarland(
      house,
      tx,
      7.4,
      tz,
      Math.cos(nextA) * 5.0,
      7.4,
      Math.sin(nextA) * 5.0,
      0.65,
      7,
      roseGoldMat,
      castleBulbMats,
      castleBulbGeo,
      castleCordGeo,
    );
  }

  // 6. Grand Arched Royal Gatehouse, Climbing Roses & Glowing Golden Portal
  const gateGroup = new Group();
  gateGroup.position.set(0, 1.4, 4.8);

  for (const side of [-1, 1] as const) {
    const pillar = new Mesh(boxUv(new CylinderGeometry(0.42, 0.48, 3.6, 12), 2.5), marbleMat);
    pillar.position.set(side * 1.75, 1.8, 0.2);
    gateGroup.add(pillar);
  }

  const gateArchMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xfff5c0,
      emissive: royalGold,
      emissiveIntensity: 1.45,
      roughness: 0.16,
      metalness: 0.45,
      side: DoubleSide,
    }),
    1.45,
    0.2,
    2.5,
    0.4,
  );
  const gateArch = markGlowDecor(
    new Mesh(new RingGeometry(1.4, 1.88, 22, 1, 0, Math.PI), gateArchMat),
  );
  gateArch.position.set(0, 2.7, 0.25);
  gateGroup.add(gateArch);

  const gateCrest = markGlowDecor(new Mesh(new OctahedronGeometry(0.46, 0), jewelMat));
  gateCrest.position.set(0, 4.68, 0.32);
  gateGroup.add(gateCrest);

  const gatePortalMat = new MeshStandardMaterial({
    color: 0xfffef0,
    emissive: 0xffcf54,
    emissiveIntensity: 1.54,
    transparent: true,
    opacity: 0.94,
    roughness: 0.1,
    side: DoubleSide,
  });
  const gateLight = markGlowDecor(new Mesh(new CircleGeometry(1.4, 20, 0, Math.PI), gatePortalMat));
  gateLight.position.set(0, 2.7, 0.22);
  gateGroup.add(gateLight);
  addArchFloralWreath(gateGroup, 1.98, 2.7, 0.3, 0xff66a3, 0xc896ff, 9);

  house.add(gateGroup);
  attachCastlePrecinct(house, shelter);
  return house;
}

/**
 * Creates the 3D geometry for a Crystal Sanctuary:
 * Grand stepped hexagonal quartz dais, inner & outer crystalline geode monolith crowns,
 * floating rotating apex crystal prism bobbing gently with twin counter-rotating golden
 * rune halos, and glowing runic floor ring.
 */
function createCrystalSanctuary(shelter: ShelterHouse): Group {
  const house = new Group();
  house.name = 'crystal-geode-exterior';
  const crystalColor = shelter.colorHex;

  const daisMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xeef7ff,
      emissive: crystalColor,
      emissiveIntensity: 0.05,
      roughness: 0.26,
      metalness: 0.14,
    }),
    'marble',
    { bumpScale: 0.09, envMapIntensity: 1.0 },
  );

  const crystalMat = new MeshStandardMaterial({
    color: crystalColor,
    emissive: crystalColor,
    emissiveIntensity: 0.36,
    roughness: 0.1,
    metalness: 0.14,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.9,
  });

  // Grand 2-tier hexagonal quartz dais
  const daisLower = new Mesh(boxUv(new CylinderGeometry(8.6, 9.2, 0.55, 6), 4.2), daisMat);
  daisLower.position.y = 0.28;
  const daisUpper = new Mesh(boxUv(new CylinderGeometry(5.8, 6.4, 0.55, 6), 3.8), daisMat);
  daisUpper.position.y = 0.8;
  house.add(daisLower, daisUpper);

  // Cluster of 6 inner crystal monoliths
  const pillarConfigs = [
    { r: 2.9, angle: 0.3, height: 6.2, width: 1.15, tiltX: 0.08, tiltZ: -0.06 },
    { r: 3.3, angle: 1.3, height: 7.4, width: 1.35, tiltX: 0.05, tiltZ: 0.09 },
    { r: 2.8, angle: 2.4, height: 5.8, width: 1.05, tiltX: -0.07, tiltZ: 0.08 },
    { r: 3.5, angle: 3.6, height: 7.0, width: 1.3, tiltX: -0.09, tiltZ: -0.05 },
    { r: 3.0, angle: 4.8, height: 6.6, width: 1.2, tiltX: 0.04, tiltZ: -0.1 },
    { r: 3.2, angle: 5.8, height: 5.4, width: 1.1, tiltX: 0.08, tiltZ: 0.04 },
  ];

  for (const cfg of pillarConfigs) {
    const geo = new ConeGeometry(cfg.width, cfg.height, 6);
    const mesh = new Mesh(geo, crystalMat);
    const px = Math.cos(cfg.angle) * cfg.r;
    const pz = Math.sin(cfg.angle) * cfg.r;
    mesh.position.set(px, cfg.height * 0.5 + 0.6, pz);
    mesh.rotation.set(cfg.tiltX, cfg.angle, cfg.tiltZ);
    house.add(mesh);
  }

  // Outer ring of 8 luminous crystal obelisks
  const obeliskGeo = new ConeGeometry(0.65, 4.4, 6);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const ob = new Mesh(obeliskGeo, crystalMat);
    ob.position.set(Math.cos(a) * 7.2, 2.2, Math.sin(a) * 7.2);
    ob.rotation.set(Math.sin(a) * -0.12, a, Math.cos(a) * 0.12);
    house.add(ob);
  }

  // Floating giant central crystal prism (radiant HDR prism!)
  const apexGeo = new OctahedronGeometry(1.95, 0);
  apexGeo.scale(0.8, 1.45, 0.8);
  const apexMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: crystalColor,
      emissiveIntensity: 1.56,
      roughness: 0.08,
      metalness: 0.18,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.96,
    }),
    1.56,
    0.26,
    2.8,
    0.3,
  );
  const apexMesh = markGlowDecor(new Mesh(apexGeo, apexMat));
  apexMesh.position.set(0, 5.4, 0);
  apexMesh.name = 'crystalApex';
  house.add(apexMesh);

  // Twin counter-rotating golden rune halos around crystalApex
  const haloMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffe488,
      emissive: 0xffca3a,
      emissiveIntensity: 0.56,
      metalness: 0.86,
      roughness: 0.16,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.35 },
  );
  const haloA = new Mesh(boxUv(new TorusGeometry(2.6, 0.07, 8, 28), 2.0), haloMat);
  haloA.position.y = 5.4;
  haloA.rotation.x = Math.PI * 0.38;
  haloA.name = 'crystalHaloA';
  const haloB = new Mesh(boxUv(new TorusGeometry(2.2, 0.06, 8, 28), 2.0), haloMat);
  haloB.position.y = 5.4;
  haloB.rotation.x = -Math.PI * 0.38;
  haloB.name = 'crystalHaloB';
  house.add(haloA, haloB);

  // Twinkling ice-starlight fairy garlands linking the outer crystal obelisks!
  const cryCordGeo = new CylinderGeometry(0.02, 0.02, 1, 5);
  const cryBulbGeo = new OctahedronGeometry(0.14, 0);
  const cryBulbMats = createCastleBulbMats(house, [0x78f8ff, 0xffe680, 0xd8b4fe], 1.54, 0.28);
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2 + 0.2;
    const a1 = ((i + 1) / 8) * Math.PI * 2 + 0.2;
    addCastleFairyGarland(
      house,
      Math.cos(a0) * 7.2,
      3.85,
      Math.sin(a0) * 7.2,
      Math.cos(a1) * 7.2,
      3.85,
      Math.sin(a1) * 7.2,
      0.52,
      6,
      haloMat,
      cryBulbMats,
      cryBulbGeo,
      cryCordGeo,
    );
  }

  // Runic floor ring
  const runeRingGeo = new RingGeometry(4.2, 5.1, 32);
  const runeRingMat = new MeshBasicMaterial({
    color: crystalColor,
    transparent: true,
    opacity: 0.52,
    side: DoubleSide,
  });
  const runeRing = new Mesh(runeRingGeo, runeRingMat);
  runeRing.rotation.x = -Math.PI / 2;
  runeRing.position.y = 1.09;
  house.add(runeRing);

  return house;
}

/**
 * Creates the 3D geometry for Mermaid Palace (Cung Điện Nàng Tiên Cá Đại Dương):
 * Tiered mother-of-pearl lagoon platform, monumental sculpted scallop-shell throne fan,
 * 6 spiraling coral & aquamarine spires with sea-silk ribbons, arched coral bridges,
 * luminous oyster pavilion cradling the giant glowing pearl & pearl halo,
 * sparkling water ripples and rising air bubbles.
 */
export function createMermaidPalace(shelter: ShelterHouse): Group {
  const house = new Group();
  const cyanAqua = shelter.colorHex || 0x00e5ff;
  const coralPink = 0xff6987;
  const pearlGlow = 0xebffff;

  const pearlShellMat = pbrMat(
    new MeshStandardMaterial({
      color: pearlGlow,
      emissive: 0x00bcd4,
      emissiveIntensity: 0.06,
      roughness: 0.24,
      metalness: 0.18,
    }),
    'marble',
    { bumpScale: 0.08, envMapIntensity: 1.1 },
  );
  const goldSeaMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffe082,
      emissive: 0xffd54f,
      emissiveIntensity: 0.16,
      metalness: 0.84,
      roughness: 0.2,
    }),
    'agedMetal',
    { bumpScale: 0.06, envMapIntensity: 1.25 },
  );

  // 0. Tiered Mother-of-Pearl Lagoon Platform
  const lagBase = new Mesh(boxUv(new CylinderGeometry(10.6, 11.2, 0.5, 28), 4.5), pearlShellMat);
  lagBase.position.y = 0.25;
  const lagMid = new Mesh(boxUv(new CylinderGeometry(7.8, 8.4, 0.5, 24), 4.0), pearlShellMat);
  lagMid.position.y = 0.72;
  house.add(lagBase, lagMid);

  // 1. Conch Shell Citadel Keep
  const keep = new Mesh(boxUv(new CylinderGeometry(4.4, 5.2, 5.2, 20), 4.0), pearlShellMat);
  keep.position.y = 3.2;
  house.add(keep);

  // Conch shell spiraling ridges
  const ridgeMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: cyanAqua,
      emissiveIntensity: 0.08,
      roughness: 0.22,
      metalness: 0.16,
    }),
    'ceramicTile',
    { bumpScale: 0.08, envMapIntensity: 1.1 },
  );
  for (let i = 0; i < 4; i++) {
    const ridge = new Mesh(boxUv(new TorusGeometry(4.8 - i * 0.32, 0.2, 8, 28), 2.5), ridgeMat);
    ridge.rotation.x = Math.PI / 2;
    ridge.position.y = 1.6 + i * 1.25;
    house.add(ridge);
  }

  // Monumental Sculpted Scallop-Shell Throne Fan rising behind the pearl pavilion
  const shellRibGeo = new SphereGeometry(2.6, 14, 12);
  shellRibGeo.scale(0.45, 2.2, 0.28);
  boxUv(shellRibGeo, 3.0);
  for (let i = -3; i <= 3; i++) {
    const ribAngle = i * 0.22;
    const rib = new Mesh(shellRibGeo, i % 2 === 0 ? pearlShellMat : ridgeMat);
    rib.position.set(Math.sin(ribAngle) * 2.8, 6.8 + Math.cos(ribAngle) * 1.4, -4.4);
    rib.rotation.z = -ribAngle;
    rib.rotation.x = -0.18;
    house.add(rib);
  }

  // Giant glowing pearl dome apex in coral oyster cup
  const oysterCup = new Mesh(
    boxUv(new CylinderGeometry(2.7, 2.0, 1.35, 18), 2.8),
    pbrMat(
      new MeshStandardMaterial({
        color: coralPink,
        emissive: 0xff4081,
        emissiveIntensity: 0.12,
        roughness: 0.42,
      }),
      'ceramicTile',
      { bumpScale: 0.1, envMapIntensity: 0.92 },
    ),
  );
  oysterCup.position.y = 6.0;
  house.add(oysterCup);

  const pearlMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x7ef8ff,
      emissiveIntensity: 1.5,
      roughness: 0.08,
      metalness: 0.28,
      envMapIntensity: 1.45,
    }),
    1.5,
    0.24,
    2.4,
    0.2,
  );
  const pearl = markGlowDecor(new Mesh(new SphereGeometry(1.9, 24, 20), pearlMat));
  pearl.position.y = 7.9;
  pearl.name = 'mermaidPearl';
  house.add(pearl);

  const pearlHalo = new Mesh(boxUv(new TorusGeometry(2.65, 0.08, 8, 28), 2.0), goldSeaMat);
  pearlHalo.position.y = 7.9;
  pearlHalo.rotation.x = Math.PI * 0.4;
  pearlHalo.name = 'mermaidPearlHalo';
  house.add(pearlHalo);

  // 2. 6 Spiraling Coral & Aquamarine Grand Spires + Sea-Silk Ribbons
  const turretConfigs = [
    {
      angle: Math.PI * 0.25,
      radius: 5.0,
      height: 4.8,
      coneH: 4.0,
      color: cyanAqua,
      emissive: 0x00b4d8,
    },
    {
      angle: Math.PI * 0.75,
      radius: 5.0,
      height: 4.8,
      coneH: 4.0,
      color: coralPink,
      emissive: 0xff4081,
    },
    {
      angle: Math.PI * 1.25,
      radius: 5.0,
      height: 4.8,
      coneH: 4.0,
      color: cyanAqua,
      emissive: 0x00b4d8,
    },
    {
      angle: Math.PI * 1.75,
      radius: 5.0,
      height: 4.8,
      coneH: 4.0,
      color: coralPink,
      emissive: 0xff4081,
    },
    {
      angle: Math.PI * 0.12,
      radius: 8.6,
      height: 3.6,
      coneH: 3.2,
      color: coralPink,
      emissive: 0xff4081,
    },
    {
      angle: Math.PI * 0.88,
      radius: 8.6,
      height: 3.6,
      coneH: 3.2,
      color: cyanAqua,
      emissive: 0x00b4d8,
    },
  ];

  const miniPearlGeo = new SphereGeometry(0.38, 10, 8);
  const miniPearlMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x4ef6ff,
    emissiveIntensity: 1.42,
    roughness: 0.1,
    metalness: 0.3,
    envMapIntensity: 1.4,
  });

  const merCordGeo = new CylinderGeometry(0.022, 0.022, 1, 5);
  const merBulbGeo = new OctahedronGeometry(0.14, 0);
  const merBulbMats = createCastleBulbMats(house, [0x6ef8ff, 0xffe68a, 0xff9ec7], 1.54, 0.26);

  for (let i = 0; i < turretConfigs.length; i++) {
    const t = turretConfigs[i]!;
    const tx = Math.cos(t.angle) * t.radius;
    const tz = Math.sin(t.angle) * t.radius;

    const turretMat = pbrMat(
      new MeshStandardMaterial({
        color: t.color,
        emissive: t.emissive,
        emissiveIntensity: 0.16,
        roughness: 0.32,
        metalness: 0.16,
      }),
      'ceramicTile',
      { bumpScale: 0.12, envMapIntensity: 1.02 },
    );

    const colMesh = new Mesh(boxUv(new CylinderGeometry(1.1, 1.32, t.height, 14), 3.0), turretMat);
    colMesh.position.set(tx, 0.8 + t.height * 0.5, tz);

    const coneMesh = new Mesh(boxUv(new ConeGeometry(1.4, t.coneH, 14), 2.4), turretMat);
    coneMesh.position.set(tx, 0.8 + t.height + t.coneH * 0.5, tz);

    const miniPearl = markGlowDecor(new Mesh(miniPearlGeo, miniPearlMat));
    miniPearl.position.set(tx, 0.8 + t.height + t.coneH + 0.25, tz);

    const ribbon = createSilkPennant(
      1.3,
      i % 2 === 0 ? cyanAqua : coralPink,
      `mermaidRibbon_${i}`,
      goldSeaMat,
    );
    ribbon.position.set(tx, 0.8 + t.height + t.coneH + 0.4, tz);

    house.add(colMesh, coneMesh, miniPearl, ribbon);
  }

  // Drape luminous ocean-pearl fairy-light garlands between the 4 inner mermaid spires & front outer spires!
  for (let i = 0; i < 4; i++) {
    const a = turretConfigs[i]!;
    const b = turretConfigs[(i + 1) % 4]!;
    addCastleFairyGarland(
      house,
      Math.cos(a.angle) * a.radius,
      5.6,
      Math.sin(a.angle) * a.radius,
      Math.cos(b.angle) * b.radius,
      5.6,
      Math.sin(b.angle) * b.radius,
      0.62,
      7,
      goldSeaMat,
      merBulbMats,
      merBulbGeo,
      merCordGeo,
    );
  }
  addCastleFairyGarland(
    house,
    Math.cos(turretConfigs[4]!.angle) * turretConfigs[4]!.radius,
    4.5,
    Math.sin(turretConfigs[4]!.angle) * turretConfigs[4]!.radius,
    Math.cos(turretConfigs[0]!.angle) * turretConfigs[0]!.radius,
    5.6,
    Math.sin(turretConfigs[0]!.angle) * turretConfigs[0]!.radius,
    0.45,
    6,
    goldSeaMat,
    merBulbMats,
    merBulbGeo,
    merCordGeo,
  );
  addCastleFairyGarland(
    house,
    Math.cos(turretConfigs[5]!.angle) * turretConfigs[5]!.radius,
    4.5,
    Math.sin(turretConfigs[5]!.angle) * turretConfigs[5]!.radius,
    Math.cos(turretConfigs[1]!.angle) * turretConfigs[1]!.radius,
    5.6,
    Math.sin(turretConfigs[1]!.angle) * turretConfigs[1]!.radius,
    0.45,
    6,
    goldSeaMat,
    merBulbMats,
    merBulbGeo,
    merCordGeo,
  );

  // 3. Sparkling water ripples
  const ripples = new Mesh(
    new RingGeometry(6.8, 10.2, 36),
    new MeshBasicMaterial({
      color: 0x29b6f6,
      transparent: true,
      opacity: 0.42,
      side: DoubleSide,
    }),
  );
  ripples.rotation.x = -Math.PI / 2;
  ripples.position.y = 0.53;
  ripples.name = 'mermaidRipples';
  house.add(ripples);

  // 4. Rising air bubbles
  const bubbleCount = 7;
  const bubbleGeo = new SphereGeometry(0.28, 10, 8);
  const bubbleMat = new MeshStandardMaterial({
    color: 0xe0f7fa,
    emissive: 0x80deea,
    emissiveIntensity: 0.65,
    roughness: 0.08,
    metalness: 0.25,
    envMapIntensity: 1.4,
    transparent: true,
    opacity: 0.84,
  });
  for (let i = 0; i < bubbleCount; i++) {
    const bubble = new Mesh(bubbleGeo, bubbleMat);
    const a = (i / bubbleCount) * Math.PI * 2 + 0.3;
    const r = 2.4 + (i % 3) * 1.4;
    bubble.position.set(Math.cos(a) * r, 2.0 + i * 0.7, Math.sin(a) * r);
    bubble.name = `mermaidBubble_${i}`;
    house.add(bubble);
  }

  // 5. Grand Seashell Archway & Coral Pillars (radiant turquoise-pearl portal & floral wreath!)
  const gateGroup = new Group();
  gateGroup.position.set(0, 0.95, 5.2);

  for (const side of [-1, 1] as const) {
    const lamp = createGardenLamppost(pearlShellMat, cyanAqua, 2.6, house);
    lamp.position.set(side * 2.2, 0, 2.8);
    gateGroup.add(lamp);
  }

  const archMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xe6ffff,
      emissive: cyanAqua,
      emissiveIntensity: 1.48,
      roughness: 0.12,
      side: DoubleSide,
    }),
    1.48,
    0.22,
    2.8,
    0.5,
  );
  const arch = markGlowDecor(new Mesh(new RingGeometry(1.4, 2.0, 22, 1, 0, Math.PI), archMat));
  arch.position.set(0, 2.6, 0.2);
  gateGroup.add(arch);

  const portal = markGlowDecor(
    new Mesh(
      new CircleGeometry(1.4, 20, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xf0ffff,
        emissive: 0x5cf6ff,
        emissiveIntensity: 1.44,
        transparent: true,
        opacity: 0.92,
        roughness: 0.1,
        side: DoubleSide,
      }),
    ),
  );
  portal.position.set(0, 2.6, 0.18);
  gateGroup.add(portal);
  addArchFloralWreath(gateGroup, 2.08, 2.6, 0.25, 0xff70a6, 0x7ef8ff, 9);

  house.add(gateGroup);
  attachCastlePrecinct(house, shelter);
  return house;
}

/**
 * Creates the 3D geometry for Candy Castle (Lâu Đài Kẹo Ngọt Cầu Vồng):
 * Multi-tier frosted cake & macaron royal terrace with scalloped cream dollops,
 * 8 marshmallow & wafer-roll towers with spinning swirled lollipop spires,
 * spun-sugar crystal spire surrounded by orbiting pastel macarons,
 * and rainbow gradient light arches.
 */
export function createCandyCastle(shelter: ShelterHouse): Group {
  const house = new Group();
  const marshmallowPink = 0xffc1e3;
  const marshmallowLavender = 0xebd9fc;
  const mintIcing = 0xa7ffeb;
  const candyPink = shelter.colorHex || 0xff4081;
  const lollipopCyan = 0x00e5ff;
  const sugarCrystal = 0xff85c0;

  const creamMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfff8fc,
      emissive: 0xffd1e6,
      emissiveIntensity: 0.06,
      roughness: 0.42,
    }),
    'marble',
    { bumpScale: 0.06, envMapIntensity: 0.88 },
  );

  // 0. Multi-Tier Frosted Cake Terrace
  const cakeTier1 = new Mesh(
    boxUv(new CylinderGeometry(10.2, 10.6, 0.75, 28), 4.5),
    pbrMat(
      new MeshStandardMaterial({
        color: mintIcing,
        emissive: 0x64ffda,
        emissiveIntensity: 0.05,
        roughness: 0.48,
      }),
      'marble',
      { bumpScale: 0.06, envMapIntensity: 0.85 },
    ),
  );
  cakeTier1.position.y = 0.38;
  const cakeTier2 = new Mesh(
    boxUv(new CylinderGeometry(7.6, 8.0, 0.7, 24), 4.0),
    pbrMat(
      new MeshStandardMaterial({
        color: marshmallowPink,
        emissive: 0xff80ab,
        emissiveIntensity: 0.06,
        roughness: 0.46,
      }),
      'marble',
      { bumpScale: 0.06, envMapIntensity: 0.85 },
    ),
  );
  cakeTier2.position.y = 1.05;
  house.add(cakeTier1, cakeTier2);

  // Scalloped whipped-cream frosting dollops around the cake rims
  const dollopGeo = new SphereGeometry(0.45, 10, 8);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    const d1 = new Mesh(dollopGeo, creamMat);
    d1.position.set(Math.cos(a) * 10.1, 0.85, Math.sin(a) * 10.1);
    house.add(d1);
  }

  // 1. Marshmallow central keep
  const keep = new Mesh(
    boxUv(new CylinderGeometry(4.4, 4.9, 5.2, 18), 3.8),
    pbrMat(
      new MeshStandardMaterial({
        color: marshmallowPink,
        emissive: 0xba68c8,
        emissiveIntensity: 0.06,
        roughness: 0.46,
        metalness: 0.04,
      }),
      'marble',
      { bumpScale: 0.07, envMapIntensity: 0.86 },
    ),
  );
  keep.position.y = 3.6;
  house.add(keep);

  // 2. 4 Inner Marshmallow Towers with Swirled Lollipop Spires + 4 Outer Wafer Towers
  const towerAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const towerGeo = boxUv(new CylinderGeometry(1.28, 1.45, 5.2, 14), 3.2);
  const towerMat = pbrMat(
    new MeshStandardMaterial({
      color: marshmallowLavender,
      emissive: 0x9c27b0,
      emissiveIntensity: 0.07,
      roughness: 0.44,
    }),
    'marble',
    { bumpScale: 0.07, envMapIntensity: 0.86 },
  );

  for (let i = 0; i < towerAngles.length; i++) {
    const ta = towerAngles[i]!;
    const tx = Math.cos(ta) * 4.8;
    const tz = Math.sin(ta) * 4.8;

    const tower = new Mesh(towerGeo, towerMat);
    tower.position.set(tx, 3.6, tz);
    house.add(tower);

    const stick = new Mesh(
      new CylinderGeometry(0.18, 0.18, 2.4, 8),
      new MeshStandardMaterial({ color: 0xffffff, roughness: 0.28 }),
    );
    stick.position.set(tx, 7.2, tz);
    house.add(stick);

    const lolliColor = i % 2 === 0 ? candyPink : lollipopCyan;
    const lolliHeadGeo = new CylinderGeometry(0.95, 0.95, 0.34, 16);
    lolliHeadGeo.rotateX(Math.PI / 2);
    const lolliMesh = new Mesh(
      lolliHeadGeo,
      new MeshStandardMaterial({
        color: lolliColor,
        emissive: lolliColor,
        emissiveIntensity: 0.32,
        roughness: 0.16,
        metalness: 0.12,
        envMapIntensity: 1.2,
      }),
    );
    lolliMesh.position.set(tx, 8.6, tz);
    lolliMesh.name = `candyLolli_${i}`;
    house.add(lolliMesh);
  }

  // 4 Outer Wafer-Roll Gatehouse & Corner Towers
  const outerAngles = [Math.PI * 0.14, Math.PI * 0.86, Math.PI * 1.18, Math.PI * 1.82];
  const outerTowerMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffe0b2,
      emissive: 0xffb74d,
      emissiveIntensity: 0.04,
      roughness: 0.64,
    }),
    'sandstone',
    { bumpScale: 0.14, envMapIntensity: 0.78 },
  );
  for (let i = 0; i < outerAngles.length; i++) {
    const oa = outerAngles[i]!;
    const ox = Math.cos(oa) * 8.2;
    const oz = Math.sin(oa) * 8.2;
    const ot = new Mesh(boxUv(new CylinderGeometry(1.0, 1.15, 3.8, 12), 2.8), outerTowerMat);
    ot.position.set(ox, 2.4, oz);
    const dome = new Mesh(
      boxUv(new SphereGeometry(1.25, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55), 2.2),
      pbrMat(
        new MeshStandardMaterial({
          color: i % 2 === 0 ? candyPink : lollipopCyan,
          emissive: i % 2 === 0 ? 0xff4081 : 0x00b4d8,
          emissiveIntensity: 0.12,
          roughness: 0.38,
        }),
        'roofSlate',
        { bumpScale: 0.12, envMapIntensity: 0.9 },
      ),
    );
    dome.position.set(ox, 4.3, oz);
    house.add(ot, dome);
  }

  // Candy lampposts along front carpet path + fairytale sugar-light garlands between towers!
  const candyCordGeo = new CylinderGeometry(0.022, 0.022, 1, 5);
  const candyBulbGeo = new OctahedronGeometry(0.14, 0);
  const candyBulbMats = createCastleBulbMats(
    house,
    [0xffe070, 0xff80c8, 0x78f8ff, 0x9effc8],
    1.54,
    0.26,
  );
  for (let i = 0; i < towerAngles.length; i++) {
    const a0 = towerAngles[i]!;
    const a1 = towerAngles[(i + 1) % towerAngles.length]!;
    addCastleFairyGarland(
      house,
      Math.cos(a0) * 4.8,
      6.15,
      Math.sin(a0) * 4.8,
      Math.cos(a1) * 4.8,
      6.15,
      Math.sin(a1) * 4.8,
      0.58,
      7,
      creamMat,
      candyBulbMats,
      candyBulbGeo,
      candyCordGeo,
    );
  }
  for (let i = 0; i < outerAngles.length; i++) {
    const oa = outerAngles[i]!;
    const ia = towerAngles[i]!;
    addCastleFairyGarland(
      house,
      Math.cos(oa) * 8.2,
      4.35,
      Math.sin(oa) * 8.2,
      Math.cos(ia) * 4.8,
      6.15,
      Math.sin(ia) * 4.8,
      0.48,
      6,
      creamMat,
      candyBulbMats,
      candyBulbGeo,
      candyCordGeo,
    );
  }
  for (const side of [-1, 1] as const) {
    const lamp = createGardenLamppost(creamMat, side < 0 ? candyPink : lollipopCyan, 2.3, house);
    lamp.position.set(side * 2.1, 1.2, 6.8);
    house.add(lamp);
  }
  addCastleFairyGarland(
    house,
    -2.1,
    3.65,
    6.8,
    2.1,
    3.65,
    6.8,
    -0.55,
    7,
    creamMat,
    candyBulbMats,
    candyBulbGeo,
    candyCordGeo,
  );

  // 3. Spun-sugar crystal roof & Orbiting Pastel Macarons
  const roofBase = new Mesh(
    boxUv(new CylinderGeometry(2.7, 3.0, 2.6, 14), 3.0),
    pbrMat(
      new MeshStandardMaterial({
        color: 0xfff0f8,
        emissive: 0xff80ab,
        emissiveIntensity: 0.08,
        roughness: 0.32,
      }),
      'marble',
      { bumpScale: 0.07, envMapIntensity: 0.9 },
    ),
  );
  roofBase.position.y = 7.0;
  house.add(roofBase);

  const roofCone = new Mesh(
    boxUv(new ConeGeometry(3.0, 6.8, 16), 2.6),
    pbrMat(
      new MeshStandardMaterial({
        color: sugarCrystal,
        emissive: 0xff1493,
        emissiveIntensity: 0.24,
        roughness: 0.16,
        metalness: 0.12,
        transparent: true,
        opacity: 0.92,
      }),
      'ceramicTile',
      { bumpScale: 0.08, envMapIntensity: 1.25 },
    ),
  );
  roofCone.position.y = 11.4;
  roofCone.name = 'candyRoofCone';
  house.add(roofCone);

  // Orbiting Pastel Macarons around the upper spire
  const macaronColors = [0xff80ab, 0x80d8ff, 0xfff59d, 0xb9f6ca, 0xea80fc, 0xffcc80];
  const macaronGeo = new CylinderGeometry(0.55, 0.55, 0.36, 14);
  for (let i = 0; i < 6; i++) {
    const ma = (i / 6) * Math.PI * 2;
    const mc = macaronColors[i]!;
    const macaron = new Mesh(
      macaronGeo,
      new MeshStandardMaterial({
        color: mc,
        emissive: mc,
        emissiveIntensity: 0.24,
        roughness: 0.3,
        envMapIntensity: 0.95,
      }),
    );
    macaron.position.set(Math.cos(ma) * 3.4, 9.6, Math.sin(ma) * 3.4);
    macaron.name = `candyMacaron_${i}`;
    house.add(macaron);
  }

  const starMat = registerCastleTwinkle(
    house,
    pbrMat(
      new MeshStandardMaterial({
        color: 0xfff8c8,
        emissive: 0xffd700,
        emissiveIntensity: 1.62,
        roughness: 0.12,
        metalness: 0.72,
      }),
      'agedMetal',
      { bumpScale: 0.05, envMapIntensity: 1.4 },
    ),
    1.62,
    0.26,
    2.7,
    0.4,
  );
  const star = markGlowDecor(new Mesh(new OctahedronGeometry(1.1, 0), starMat));
  star.position.y = 15.2;
  star.name = 'candyStarFinial';
  house.add(star);

  // 4. Rainbow gradient light arches + radiant golden honey-cream portal & floral sugar wreath
  const rainbowGroup = new Group();
  rainbowGroup.position.set(0, 1.3, 4.7);
  const rainbowColors = [0xff4081, 0xff9800, 0xffeb3b, 0x4caf50, 0x00e5ff, 0x7c4dff];
  for (let i = 0; i < rainbowColors.length; i++) {
    const rIn = 1.25 + i * 0.2;
    const rOut = rIn + 0.18;
    const rc = rainbowColors[i]!;
    const archRing = markGlowDecor(
      new Mesh(
        new RingGeometry(rIn, rOut, 22, 1, 0, Math.PI),
        new MeshStandardMaterial({
          color: rc,
          emissive: rc,
          emissiveIntensity: 1.28,
          roughness: 0.14,
          side: DoubleSide,
        }),
      ),
    );
    archRing.position.set(0, 2.0, 0.22 - i * 0.03);
    rainbowGroup.add(archRing);
  }

  const portal = markGlowDecor(
    new Mesh(
      new CircleGeometry(1.2, 20, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xfffef0,
        emissive: 0xffd566,
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.94,
        roughness: 0.1,
        side: DoubleSide,
      }),
    ),
  );
  portal.position.set(0, 2.0, 0.24);
  rainbowGroup.add(portal);
  addArchFloralWreath(rainbowGroup, 2.52, 2.0, 0.25, 0xff70a6, 0x80f0ff, 9);

  house.add(rainbowGroup);
  attachCastlePrecinct(house, shelter);
  return house;
}

/**
 * Creates the 3D geometry for Blossom Sanctuary (Lâu Đài Hoa Tiên Bướm):
 * Tiered jade-leaf & rose-quartz courtyard terrace, 3-tier monumental lotus/rose
 * petal cathedral, 4 flanking fairy floral gazebo towers, rotating petal crown ring,
 * iridescent butterfly wing entrance, and swirling golden pollen particles.
 */
export function createBlossomSanctuary(shelter: ShelterHouse): Group {
  const house = new Group();
  const petalPink = shelter.colorHex || 0xff80bf;
  const coreGold = 0xffd700;
  const leafGreen = 0x56ab5a;

  const roseQuartzMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffeff6,
      emissive: 0xff80ab,
      emissiveIntensity: 0.05,
      roughness: 0.28,
      metalness: 0.08,
    }),
    'marble',
    { bumpScale: 0.08, envMapIntensity: 0.92 },
  );

  // 0. Grand Tiered Jade-Leaf & Rose-Quartz Terrace
  const terraceOuter = new Mesh(
    new CylinderGeometry(9.8, 10.4, 0.5, 24),
    new MeshStandardMaterial({
      color: leafGreen,
      emissive: 0x2e7d32,
      emissiveIntensity: 0.05,
      roughness: 0.78,
      envMapIntensity: 0.65,
    }),
  );
  terraceOuter.position.y = 0.25;
  const terraceInner = new Mesh(
    boxUv(new CylinderGeometry(7.0, 7.5, 0.55, 20), 4.0),
    roseQuartzMat,
  );
  terraceInner.position.y = 0.72;
  house.add(terraceOuter, terraceInner);

  // 1. 3-Tier Layered Glowing Lotus/Rose Petals
  const outerPetalGeo = new SphereGeometry(1.65, 12, 10);
  outerPetalGeo.scale(0.85, 2.1, 0.26);
  const petalMat = new MeshStandardMaterial({
    color: petalPink,
    emissive: 0xff4081,
    emissiveIntensity: 0.16,
    roughness: 0.36,
    metalness: 0.06,
    envMapIntensity: 0.85,
    transparent: true,
    opacity: 0.94,
  });

  const outerCount = 10;
  for (let i = 0; i < outerCount; i++) {
    const a = (i / outerCount) * Math.PI * 2;
    const petal = new Mesh(outerPetalGeo, petalMat);
    const r = 5.2;
    petal.position.set(Math.cos(a) * r, 2.7, Math.sin(a) * r);
    petal.rotation.y = -a + Math.PI / 2;
    petal.rotation.x = 0.55;
    house.add(petal);
  }

  const midPetalGeo = new SphereGeometry(1.45, 12, 10);
  midPetalGeo.scale(0.78, 2.1, 0.24);
  const midCount = 8;
  for (let i = 0; i < midCount; i++) {
    const a = (i / midCount) * Math.PI * 2 + 0.2;
    const petal = new Mesh(midPetalGeo, petalMat);
    const r = 3.7;
    petal.position.set(Math.cos(a) * r, 3.6, Math.sin(a) * r);
    petal.rotation.y = -a + Math.PI / 2;
    petal.rotation.x = 0.36;
    house.add(petal);
  }

  const innerPetalGeo = new SphereGeometry(1.2, 12, 10);
  innerPetalGeo.scale(0.7, 2.2, 0.22);
  const innerCount = 6;
  for (let i = 0; i < innerCount; i++) {
    const a = (i / innerCount) * Math.PI * 2 + 0.45;
    const petal = new Mesh(innerPetalGeo, petalMat);
    const r = 2.3;
    petal.position.set(Math.cos(a) * r, 4.7, Math.sin(a) * r);
    petal.rotation.y = -a + Math.PI / 2;
    petal.rotation.x = 0.18;
    house.add(petal);
  }

  // Golden lotus core gazebo spire (radiant inner blossom glow!)
  const core = new Mesh(
    boxUv(new CylinderGeometry(1.75, 2.2, 5.0, 16), 3.0),
    pbrMat(
      new MeshStandardMaterial({
        color: 0xfff9c4,
        emissive: coreGold,
        emissiveIntensity: 0.88,
        roughness: 0.18,
        metalness: 0.48,
      }),
      'agedMetal',
      { bumpScale: 0.06, envMapIntensity: 1.3 },
    ),
  );
  core.position.y = 3.3;
  core.name = 'blossomCore';
  house.add(core);

  // Rotating petal crown ring
  const crownRingMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffe480,
      emissive: 0xffc107,
      emissiveIntensity: 0.56,
      metalness: 0.86,
      roughness: 0.16,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.35 },
  );
  const crownRing = new Mesh(boxUv(new TorusGeometry(2.5, 0.1, 8, 24), 2.0), crownRingMat);
  crownRing.rotation.x = Math.PI / 2;
  crownRing.position.y = 6.2;
  crownRing.name = 'blossomCrownRing';
  house.add(crownRing);

  // Floating blossom apex jewel (HDR rose-gold radiance!)
  const apexGeo = new OctahedronGeometry(1.35, 0);
  apexGeo.scale(0.82, 1.4, 0.82);
  const apexMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xff70b8,
      emissiveIntensity: 1.62,
      roughness: 0.08,
      metalness: 0.25,
      envMapIntensity: 1.48,
    }),
    1.62,
    0.26,
    2.6,
    0.3,
  );
  const apex = markGlowDecor(new Mesh(apexGeo, apexMat));
  apex.position.y = 7.9;
  apex.name = 'blossomApex';
  house.add(apex);

  // 4 Flanking Fairy Floral Gazebo Towers + draped golden-blush fairy-light garlands!
  const gazeboAngles = [Math.PI * 0.25, Math.PI * 0.75, Math.PI * 1.25, Math.PI * 1.75];
  const gazeboColGeo = boxUv(new CylinderGeometry(0.42, 0.55, 3.6, 10), 2.5);
  const gazeboCanopyGeo = boxUv(new ConeGeometry(1.5, 1.8, 10), 2.2);
  const gazeboRoofMat = pbrMat(
    new MeshStandardMaterial({
      color: petalPink,
      emissive: 0xd81b60,
      emissiveIntensity: 0.18,
      roughness: 0.38,
    }),
    'roofSlate',
    { bumpScale: 0.14, envMapIntensity: 0.96 },
  );
  const blosCordGeo = new CylinderGeometry(0.022, 0.022, 1, 5);
  const blosBulbGeo = new OctahedronGeometry(0.14, 0);
  const blosBulbMats = createCastleBulbMats(house, [0xffe07a, 0xff8ec8, 0xd8b4fe], 1.54, 0.26);
  for (let i = 0; i < gazeboAngles.length; i++) {
    const ga = gazeboAngles[i]!;
    const gx = Math.cos(ga) * 7.8;
    const gz = Math.sin(ga) * 7.8;
    const col = new Mesh(gazeboColGeo, roseQuartzMat);
    col.position.set(gx, 2.2, gz);
    const canopy = new Mesh(gazeboCanopyGeo, gazeboRoofMat);
    canopy.position.set(gx, 4.7, gz);
    house.add(col, canopy);

    // Fairy-light garland sweeping from each floral gazebo canopy up to the central lotus core!
    addCastleFairyGarland(
      house,
      gx,
      4.0,
      gz,
      Math.cos(ga) * 2.5,
      6.1,
      Math.sin(ga) * 2.5,
      0.62,
      7,
      crownRingMat,
      blosBulbMats,
      blosBulbGeo,
      blosCordGeo,
    );
    const nextGa = gazeboAngles[(i + 1) % gazeboAngles.length]!;
    addCastleFairyGarland(
      house,
      gx,
      3.95,
      gz,
      Math.cos(nextGa) * 7.8,
      3.95,
      Math.sin(nextGa) * 7.8,
      0.85,
      9,
      crownRingMat,
      blosBulbMats,
      blosBulbGeo,
      blosCordGeo,
    );
  }

  // 2. Fairy butterfly wing entrance (iridescent glow + floral arch wreath!)
  const wingGroup = new Group();
  wingGroup.position.set(0, 0.85, 5.2);

  const wingGeo = new CircleGeometry(1.9, 16, 0, Math.PI * 1.3);
  const wingMat = new MeshStandardMaterial({
    color: 0xff62a8,
    emissive: 0x9b51e0,
    emissiveIntensity: 0.72,
    transparent: true,
    opacity: 0.84,
    side: DoubleSide,
    roughness: 0.18,
    envMapIntensity: 1.25,
  });

  const leftWing = new Mesh(wingGeo, wingMat);
  leftWing.position.set(-1.35, 2.5, 0.22);
  leftWing.rotation.z = 0.4;
  leftWing.rotation.y = 0.2;
  leftWing.name = 'blossomWingLeft';

  const rightWing = new Mesh(wingGeo, wingMat);
  rightWing.position.set(1.35, 2.5, 0.22);
  rightWing.rotation.z = -0.4;
  rightWing.rotation.y = -0.2;
  rightWing.scale.x = -1;
  rightWing.name = 'blossomWingRight';

  wingGroup.add(leftWing, rightWing);

  const portal = markGlowDecor(
    new Mesh(
      new CircleGeometry(1.25, 18, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xfffef4,
        emissive: 0xffb3da,
        emissiveIntensity: 1.5,
        transparent: true,
        opacity: 0.94,
        roughness: 0.1,
        side: DoubleSide,
      }),
    ),
  );
  portal.position.set(0, 2.1, 0.16);
  wingGroup.add(portal);
  addArchFloralWreath(wingGroup, 1.48, 2.1, 0.24, 0xff70a6, 0xd4a6ff, 9);

  house.add(wingGroup);

  // 3. Floating golden pollen particles
  const pollenCount = 8;
  const pollenGeo = new SphereGeometry(0.22, 8, 6);
  const pollenMat = new MeshBasicMaterial({ color: 0xffeb3b });
  for (let i = 0; i < pollenCount; i++) {
    const pollen = new Mesh(pollenGeo, pollenMat);
    const a = (i / pollenCount) * Math.PI * 2;
    const r = 2.6 + (i % 3) * 1.1;
    pollen.position.set(Math.cos(a) * r, 2.0 + (i % 4) * 0.95, Math.sin(a) * r);
    pollen.name = `blossomPollen_${i}`;
    house.add(pollen);
  }

  // Lotus base lily pad moat ring
  const pad = markGroundOverlay(
    new Mesh(
      new RingGeometry(7.2, 9.6, 28),
      new MeshStandardMaterial({
        color: leafGreen,
        emissive: 0x2e7d32,
        emissiveIntensity: 0.05,
        roughness: 0.78,
        envMapIntensity: 0.65,
        side: DoubleSide,
      }),
    ),
  );
  pad.rotation.x = -Math.PI / 2;
  pad.position.y = 0.52;
  house.add(pad);

  attachCastlePrecinct(house, shelter);
  return house;
}

/**
 * Creates the 3D geometry for Starlight Palace (Cung Điện Tinh Tú Ánh Sao):
 * Celestial marble astrolabe terrace, 12 crystal zodiac obelisks, sapphire &
 * amethyst observatory citadel, 6 celestial towers with glowing crescent moons,
 * twin rotating golden orbital armillary rings, rotating star apex, and constellation ring.
 */
export function createStarlightPalace(shelter: ShelterHouse): Group {
  const house = new Group();
  const celestialNavy = 0x26328a;
  const cosmicViolet = shelter.colorHex || 0x7c4dff;
  const starCyan = 0x00e5ff;
  const moonGold = 0xfff8e1;

  const astrolabeMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x2a3373,
      emissive: cosmicViolet,
      emissiveIntensity: 0.08,
      roughness: 0.3,
      metalness: 0.28,
    }),
    'marble',
    { bumpScale: 0.1, envMapIntensity: 1.05 },
  );

  // 0. Celestial Marble Astrolabe Terrace
  const terraceOuter = new Mesh(boxUv(new CylinderGeometry(9.6, 10.2, 0.5, 12), 4.5), astrolabeMat);
  terraceOuter.position.y = 0.25;
  const terraceInner = new Mesh(boxUv(new CylinderGeometry(6.8, 7.3, 0.55, 12), 4.0), astrolabeMat);
  terraceInner.position.y = 0.72;
  house.add(terraceOuter, terraceInner);

  // 1. Central hexagonal observatory tower
  const keep = new Mesh(
    boxUv(new CylinderGeometry(3.8, 4.4, 6.4, 6), 3.8),
    pbrMat(
      new MeshStandardMaterial({
        color: celestialNavy,
        emissive: cosmicViolet,
        emissiveIntensity: 0.12,
        roughness: 0.28,
        metalness: 0.3,
      }),
      'marble',
      { bumpScale: 0.1, envMapIntensity: 1.08 },
    ),
  );
  keep.position.y = 3.8;
  house.add(keep);

  // 2. 6 Slender Celestial Towers with Crescent Moon Finials
  const towerPositions = [
    { angle: Math.PI * 0.25, radius: 4.8, height: 5.8, coneH: 3.6 },
    { angle: Math.PI * 0.75, radius: 4.8, height: 5.8, coneH: 3.6 },
    { angle: Math.PI * 1.25, radius: 4.8, height: 5.8, coneH: 3.6 },
    { angle: Math.PI * 1.75, radius: 4.8, height: 5.8, coneH: 3.6 },
    { angle: Math.PI * 0.12, radius: 8.2, height: 4.0, coneH: 2.8 },
    { angle: Math.PI * 0.88, radius: 8.2, height: 4.0, coneH: 2.8 },
  ];
  const towerMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x3b26a6,
      emissive: cosmicViolet,
      emissiveIntensity: 0.12,
      roughness: 0.32,
      metalness: 0.24,
    }),
    'marble',
    { bumpScale: 0.1, envMapIntensity: 1.0 },
  );
  const coneMat = pbrMat(
    new MeshStandardMaterial({
      color: 0x536dfe,
      emissive: 0x304ffe,
      emissiveIntensity: 0.18,
      roughness: 0.36,
      metalness: 0.22,
    }),
    'roofSlate',
    { bumpScale: 0.14, envMapIntensity: 1.05 },
  );
  const moonMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: moonGold,
      emissive: 0xffd54f,
      emissiveIntensity: 1.5,
      roughness: 0.12,
      metalness: 0.55,
      envMapIntensity: 1.35,
      side: DoubleSide,
    }),
    1.5,
    0.24,
    2.6,
    0.5,
  );

  const crescentGeo = new RingGeometry(0.48, 0.78, 16, 1, 0, Math.PI * 1.5);
  for (let i = 0; i < towerPositions.length; i++) {
    const tp = towerPositions[i]!;
    const tx = Math.cos(tp.angle) * tp.radius;
    const tz = Math.sin(tp.angle) * tp.radius;

    const tower = new Mesh(boxUv(new CylinderGeometry(1.05, 1.28, tp.height, 6), 3.0), towerMat);
    tower.position.set(tx, 0.8 + tp.height * 0.5, tz);

    const cone = new Mesh(boxUv(new ConeGeometry(1.32, tp.coneH, 6), 2.4), coneMat);
    cone.position.set(tx, 0.8 + tp.height + tp.coneH * 0.5, tz);

    const crescent = markGlowDecor(new Mesh(crescentGeo, moonMat));
    crescent.position.set(tx, 0.8 + tp.height + tp.coneH + 0.5, tz);
    crescent.rotation.y = tp.angle;
    crescent.name = `moonCrescent_${i}`;

    house.add(tower, cone, crescent);
  }

  // 3. Central Spire, Twin Golden Orbital Armillary Rings & Rotating Star Apex
  const spire = new Mesh(
    boxUv(new ConeGeometry(2.6, 7.6, 8), 2.8),
    pbrMat(
      new MeshStandardMaterial({
        color: 0x4556d6,
        emissive: 0x7c4dff,
        emissiveIntensity: 0.24,
        roughness: 0.32,
        metalness: 0.28,
      }),
      'roofSlate',
      { bumpScale: 0.14, envMapIntensity: 1.15 },
    ),
  );
  spire.position.y = 10.2;
  house.add(spire);

  const orbitRingMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffe688,
      emissive: 0xffd54f,
      emissiveIntensity: 0.58,
      metalness: 0.88,
      roughness: 0.16,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.38 },
  );
  const orbitRingA = new Mesh(boxUv(new TorusGeometry(3.4, 0.08, 8, 32), 2.2), orbitRingMat);
  orbitRingA.position.y = 10.6;
  orbitRingA.rotation.x = Math.PI * 0.35;
  orbitRingA.name = 'starlightOrbitRingA';

  const orbitRingB = new Mesh(boxUv(new TorusGeometry(2.8, 0.07, 8, 32), 2.0), orbitRingMat);
  orbitRingB.position.y = 11.4;
  orbitRingB.rotation.x = -Math.PI * 0.35;
  orbitRingB.name = 'starlightOrbitRingB';
  house.add(orbitRingA, orbitRingB);

  // Twinkling celestial star-garlands draping between the 6 crescent-crowned towers!
  const starCordGeo = new CylinderGeometry(0.022, 0.022, 1, 5);
  const starBulbGeo = new OctahedronGeometry(0.14, 0);
  const starBulbMats = createCastleBulbMats(house, [0xffe680, 0x70f8ff, 0xd4a6ff], 1.58, 0.28);
  for (let i = 0; i < 4; i++) {
    const a = towerPositions[i]!;
    const b = towerPositions[(i + 1) % 4]!;
    addCastleFairyGarland(
      house,
      Math.cos(a.angle) * a.radius,
      6.5,
      Math.sin(a.angle) * a.radius,
      Math.cos(b.angle) * b.radius,
      6.5,
      Math.sin(b.angle) * b.radius,
      0.62,
      7,
      orbitRingMat,
      starBulbMats,
      starBulbGeo,
      starCordGeo,
    );
  }
  addCastleFairyGarland(
    house,
    Math.cos(towerPositions[4]!.angle) * towerPositions[4]!.radius,
    4.8,
    Math.sin(towerPositions[4]!.angle) * towerPositions[4]!.radius,
    Math.cos(towerPositions[0]!.angle) * towerPositions[0]!.radius,
    6.5,
    Math.sin(towerPositions[0]!.angle) * towerPositions[0]!.radius,
    0.45,
    6,
    orbitRingMat,
    starBulbMats,
    starBulbGeo,
    starCordGeo,
  );
  addCastleFairyGarland(
    house,
    Math.cos(towerPositions[5]!.angle) * towerPositions[5]!.radius,
    4.8,
    Math.sin(towerPositions[5]!.angle) * towerPositions[5]!.radius,
    Math.cos(towerPositions[1]!.angle) * towerPositions[1]!.radius,
    6.5,
    Math.sin(towerPositions[1]!.angle) * towerPositions[1]!.radius,
    0.45,
    6,
    orbitRingMat,
    starBulbMats,
    starBulbGeo,
    starCordGeo,
  );

  const starApexMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: starCyan,
      emissiveIntensity: 1.68,
      roughness: 0.08,
      metalness: 0.45,
      envMapIntensity: 1.5,
    }),
    1.68,
    0.28,
    2.8,
    0.2,
  );
  const starApex = markGlowDecor(new Mesh(new OctahedronGeometry(1.48, 0), starApexMat));
  starApex.position.y = 14.8;
  starApex.name = 'starlightApex';
  house.add(starApex);

  // 4. Constellation floor ring & 12 Zodiac Star Obelisks
  const constRing = new Mesh(
    new RingGeometry(5.6, 7.4, 36),
    new MeshBasicMaterial({
      color: 0x80d8ff,
      transparent: true,
      opacity: 0.55,
      side: DoubleSide,
    }),
  );
  constRing.rotation.x = -Math.PI / 2;
  constRing.position.y = 0.52;
  constRing.name = 'constellationRing';
  house.add(constRing);

  const starNodeGeo = new OctahedronGeometry(0.32, 0);
  const starNodeMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe484,
    emissiveIntensity: 1.52,
    roughness: 0.1,
  });
  const obeliskGeo = boxUv(new ConeGeometry(0.28, 1.5, 5), 2.0);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const node = markGlowDecor(new Mesh(starNodeGeo, starNodeMat));
    node.position.set(Math.cos(a) * 6.5, 1.05, Math.sin(a) * 6.5);
    const ob = new Mesh(obeliskGeo, coneMat);
    ob.position.set(Math.cos(a) * 8.8, 1.25, Math.sin(a) * 8.8);
    house.add(node, ob);
  }

  // 5. Arched celestial gateway (radiant stardust portal & floral wreath!)
  const gateGroup = new Group();
  gateGroup.position.set(0, 0.95, 4.4);

  const arch = markGlowDecor(
    new Mesh(
      new RingGeometry(1.3, 1.8, 22, 1, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xeaffff,
        emissive: starCyan,
        emissiveIntensity: 1.5,
        roughness: 0.12,
        side: DoubleSide,
      }),
    ),
  );
  arch.position.set(0, 2.5, 0.2);
  gateGroup.add(arch);

  const portal = markGlowDecor(
    new Mesh(
      new CircleGeometry(1.3, 20, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xf4ebff,
        emissive: 0xc084fc,
        emissiveIntensity: 1.48,
        transparent: true,
        opacity: 0.94,
        roughness: 0.1,
        side: DoubleSide,
      }),
    ),
  );
  portal.position.set(0, 2.5, 0.18);
  gateGroup.add(portal);
  addArchFloralWreath(gateGroup, 1.9, 2.5, 0.24, 0xd8a6ff, 0x7ef8ff, 9);

  house.add(gateGroup);
  attachCastlePrecinct(house, shelter);
  return house;
}

/**
 * Builds "Lâu Đài Nữ Hoàng Tiên" (Fairy Queen Palace) — the grandest ~52u crystal-blossom
 * palace in the kingdom: stepped rose-quartz citadel, 6 slender pastel fairy towers with
 * rose-gold cones & fluttering silk pennants, 6 arched crystal-gold flying buttresses,
 * soaring ~48u prismatic central crystal spire, hovering rotating Crown of Light & rainbow
 * halos at ~51.5u, twinkling fairy-light garlands, and an enchanted blossom gateway!
 */
function createFairyQueenPalace(shelter: ShelterHouse): Group {
  const house = new Group();
  house.name = 'shelterHouse_fairy';

  const pearlWallMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfff2fa,
      emissive: 0xff85d8,
      emissiveIntensity: 0.12,
      roughness: 0.34,
      metalness: 0.16,
    }),
    'marble',
    { bumpScale: 0.08, envMapIntensity: 1.25 },
  );
  const roseGoldMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffcf80,
      emissive: 0xff9a5a,
      emissiveIntensity: 0.34,
      roughness: 0.18,
      metalness: 0.88,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.42 },
  );
  const crystalSpireMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xffc6f6,
      emissive: 0xd875ff,
      emissiveIntensity: 0.42,
      roughness: 0.12,
      metalness: 0.38,
      transparent: true,
      opacity: 0.94,
    }),
    'roofSlate',
    { bumpScale: 0.1, envMapIntensity: 1.5 },
  );

  // 1. Stepped Rose-Quartz Octagonal Citadel Plinth & Tiered Grand Keep (y = 0 .. 22u)
  const baseTierA = new Mesh(boxUv(new CylinderGeometry(10.8, 11.8, 2.4, 12), 4.0), pearlWallMat);
  baseTierA.position.y = 1.2;
  const baseTrimA = new Mesh(boxUv(new TorusGeometry(11.0, 0.24, 8, 36), 3.0), roseGoldMat);
  baseTrimA.rotation.x = Math.PI / 2;
  baseTrimA.position.y = 2.4;

  const keepLower = new Mesh(boxUv(new CylinderGeometry(7.2, 8.2, 9.5, 12), 3.6), pearlWallMat);
  keepLower.position.y = 7.1;
  const keepBalcony = new Mesh(boxUv(new CylinderGeometry(7.9, 7.4, 0.9, 12), 3.2), roseGoldMat);
  keepBalcony.position.y = 12.1;

  const keepUpper = new Mesh(boxUv(new CylinderGeometry(4.8, 6.2, 10.5, 12), 3.2), pearlWallMat);
  keepUpper.position.y = 17.5;
  const keepCrownTrim = new Mesh(boxUv(new TorusGeometry(5.1, 0.22, 8, 32), 2.5), roseGoldMat);
  keepCrownTrim.rotation.x = Math.PI / 2;
  keepCrownTrim.position.y = 22.8;
  house.add(baseTierA, baseTrimA, keepLower, keepBalcony, keepUpper, keepCrownTrim);

  // Luminous arched rose-stained-glass windows around the grand keep
  const winGeo = new PlaneGeometry(1.15, 2.8);
  const winMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xff9cf5,
    emissiveIntensity: 1.45,
    roughness: 0.1,
    side: DoubleSide,
  });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    const w = markGlowDecor(new Mesh(winGeo, winMat));
    w.position.set(Math.cos(a) * 7.75, 7.6, Math.sin(a) * 7.75);
    w.rotation.y = -a + Math.PI / 2;
    house.add(w);
  }

  // 2. Central Prismatic Crystal Spire soaring to y = 48.5u!
  const midSpire = new Mesh(boxUv(new CylinderGeometry(2.6, 4.4, 11.0, 8), 2.8), crystalSpireMat);
  midSpire.position.y = 28.2;
  const upperSpire = new Mesh(boxUv(new ConeGeometry(2.85, 16.5, 8), 2.5), crystalSpireMat);
  upperSpire.position.y = 41.8;
  house.add(midSpire, upperSpire);

  // Hovering Crown of Light (~50.5..53.5u) + Twin Counter-Rotating Rainbow Halos!
  const lightCrownGroup = new Group();
  lightCrownGroup.position.set(0, 50.8, 0);
  lightCrownGroup.name = 'fairyLightCrown';
  const crownBand = markGlowDecor(
    new Mesh(
      new TorusGeometry(2.35, 0.16, 8, 28),
      new MeshStandardMaterial({
        color: 0xfff5cc,
        emissive: 0xffd54f,
        emissiveIntensity: 1.55,
        roughness: 0.1,
      }),
    ),
  );
  crownBand.rotation.x = Math.PI / 2;
  lightCrownGroup.add(crownBand);
  const crownSpikeGeo = new ConeGeometry(0.28, 1.45, 5);
  const spikeColors = [0xff7ac8, 0xffe066, 0x64f5ff, 0xd888ff] as const;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    const sp = markGlowDecor(
      new Mesh(
        crownSpikeGeo,
        new MeshStandardMaterial({
          color: 0xffffff,
          emissive: spikeColors[i % spikeColors.length]!,
          emissiveIntensity: 1.6,
          roughness: 0.08,
        }),
      ),
    );
    sp.position.set(Math.cos(a) * 2.35, 0.78, Math.sin(a) * 2.35);
    lightCrownGroup.add(sp);
  }
  house.add(lightCrownGroup);

  const haloA = markGlowDecor(
    new Mesh(
      new TorusGeometry(3.85, 0.09, 6, 36),
      new MeshBasicMaterial({ color: 0xff9cf5, transparent: true, opacity: 0.85 }),
    ),
  );
  haloA.position.y = 46.5;
  haloA.rotation.x = Math.PI * 0.34;
  haloA.name = 'fairyHaloA';

  const haloB = markGlowDecor(
    new Mesh(
      new TorusGeometry(3.2, 0.08, 6, 36),
      new MeshBasicMaterial({ color: 0x7ef8ff, transparent: true, opacity: 0.85 }),
    ),
  );
  haloB.position.y = 47.4;
  haloB.rotation.x = -Math.PI * 0.34;
  haloB.name = 'fairyHaloB';

  const fairyApexMat = registerCastleTwinkle(
    house,
    new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xff9cf5,
      emissiveIntensity: 1.75,
      roughness: 0.06,
      metalness: 0.35,
    }),
    1.75,
    0.32,
    2.8,
    0.1,
  );
  const fairyApex = markGlowDecor(new Mesh(new OctahedronGeometry(1.55, 0), fairyApexMat));
  fairyApex.position.y = 53.2;
  fairyApex.name = 'fairyApex';
  house.add(haloA, haloB, fairyApex);

  // 3. Six Slender Pastel Towers with Rose-Gold Cones, Silk Pennants & Flying Buttresses!
  const towerPastels = [0xffb8e6, 0xdcc2ff, 0xb8f8ff, 0xc2fce0, 0xffeab8, 0xffd2c2] as const;
  const flagGeo = new PlaneGeometry(1.35, 0.55);
  flagGeo.translate(0.68, 0, 0);
  const buttressGeo = boxUv(new TorusGeometry(4.2, 0.22, 8, 20, Math.PI * 0.58), 2.2);

  const cordGeo = new CylinderGeometry(0.024, 0.024, 1, 5);
  const bulbGeo = new OctahedronGeometry(0.16, 0);
  const bulbMats = createCastleBulbMats(house, [0xff9cf5, 0xffe47a, 0x7ef8ff, 0xd8a8ff], 1.62, 0.3);

  const towerCoords: { x: number; z: number; topY: number }[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const tr = 9.8;
    const tx = Math.cos(a) * tr;
    const tz = Math.sin(a) * tr;
    const th = 19.5 + (i % 2) * 3.8;
    const coneH = 7.4;

    const tMat = pbrMat(
      new MeshStandardMaterial({
        color: towerPastels[i]!,
        emissive: towerPastels[i]!,
        emissiveIntensity: 0.14,
        roughness: 0.34,
        metalness: 0.12,
      }),
      'marble',
      { bumpScale: 0.08, envMapIntensity: 1.2 },
    );
    const shaft = new Mesh(boxUv(new CylinderGeometry(1.32, 1.68, th, 12), 2.8), tMat);
    shaft.position.set(tx, th * 0.5 + 1.2, tz);
    const collar = new Mesh(boxUv(new TorusGeometry(1.52, 0.16, 6, 20), 2.0), roseGoldMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.set(tx, th + 1.2, tz);
    const roofCone = new Mesh(boxUv(new ConeGeometry(1.85, coneH, 12), 2.2), roseGoldMat);
    roofCone.position.set(tx, th + 1.2 + coneH * 0.5, tz);

    const tipY = th + 1.2 + coneH;
    const finial = markGlowDecor(
      new Mesh(new OctahedronGeometry(0.36, 0), new MeshBasicMaterial({ color: 0xfff5cc })),
    );
    finial.position.set(tx, tipY + 0.32, tz);

    const flagPivot = new Group();
    flagPivot.position.set(tx, tipY + 0.1, tz);
    flagPivot.name = `fairyFlag_${i}`;
    const flagMesh = new Mesh(
      flagGeo,
      new MeshStandardMaterial({
        color: towerPastels[i]!,
        emissive: 0xff80d5,
        emissiveIntensity: 0.45,
        side: DoubleSide,
      }),
    );
    flagPivot.add(flagMesh);

    // Arched crystal-gold flying buttress sweeping inward from outer tower to central spire!
    const buttress = new Mesh(buttressGeo, roseGoldMat);
    buttress.position.set(tx * 0.64, th * 0.86, tz * 0.64);
    buttress.rotation.y = -a;
    buttress.rotation.z = 0.24;

    house.add(shaft, collar, roofCone, finial, flagPivot, buttress);
    towerCoords.push({ x: tx, z: tz, topY: th + 1.0 });
  }

  // Drape twinkling fairy-light garlands between adjacent towers & up to the upper keep!
  for (let i = 0; i < 6; i++) {
    const cur = towerCoords[i]!;
    const nxt = towerCoords[(i + 1) % 6]!;
    addCastleFairyGarland(
      house,
      cur.x,
      cur.topY * 0.68,
      cur.z,
      nxt.x,
      nxt.topY * 0.68,
      nxt.z,
      0.85,
      8,
      roseGoldMat,
      bulbMats,
      bulbGeo,
      cordGeo,
    );
  }

  // 4. Grand Rainbow-Blossom Palace Gateway at +Z (z = +8.2)
  const gateGroup = new Group();
  gateGroup.position.set(0, 1.2, 8.2);
  const gateArch = markGlowDecor(
    new Mesh(
      new RingGeometry(1.9, 2.65, 26, 1, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xfff5fc,
        emissive: 0xff88e8,
        emissiveIntensity: 1.48,
        roughness: 0.1,
        side: DoubleSide,
      }),
    ),
  );
  gateArch.position.set(0, 2.6, 0.22);
  const gatePortal = markGlowDecor(
    new Mesh(
      new CircleGeometry(1.9, 24, 0, Math.PI),
      new MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0x7ef8ff,
        emissiveIntensity: 1.42,
        transparent: true,
        opacity: 0.94,
        side: DoubleSide,
      }),
    ),
  );
  gatePortal.position.set(0, 2.6, 0.2);
  gateGroup.add(gateArch, gatePortal);
  addArchFloralWreath(gateGroup, 2.75, 2.6, 0.26, 0xff9cf5, 0xffe066, 11);
  house.add(gateGroup);

  attachCastlePrecinct(house, shelter);
  return house;
}

/**
 * Builds the visual representation of a single Sanctuary Shelter:
 * The house model, the protective translucent dome, ground boundary ring,
 * soothing aura light pillar, sky guidance beacon beam, and floating fairy motes.
 */
export function createShelterVisual(shelter: ShelterHouse): ShelterVisualEntry {
  const group = new Group();
  cellToWorld(shelter.x, shelter.z, 0, group.position);
  group.position.y = FLOOR_Y;

  // 1. House model based on kind
  let houseGroup: Group;
  switch (shelter.kind) {
    case 'castle':
      houseGroup = createCastleHouse(shelter);
      break;
    case 'fairy':
      houseGroup = createFairyQueenPalace(shelter);
      break;
    case 'princess':
      houseGroup = createPrincessPalaceExterior();
      break;
    case 'mushroom':
      if (shelter.id === 'shelter-mushroom-south') houseGroup = createAcornLodge(shelter);
      else if (shelter.id === 'shelter-mushroom-nw') {
        houseGroup = createMushroomTowerCourt(shelter);
      } else houseGroup = createMushroomHouse(shelter);
      attachCastlePrecinct(houseGroup, shelter);
      break;
    case 'crystal':
      if (shelter.id === 'shelter-crystal-west') houseGroup = createSnowflakeCathedral(shelter);
      else if (shelter.id === 'shelter-crystal-se') houseGroup = createPrismTwinTowers(shelter);
      else houseGroup = createCrystalSanctuary(shelter);
      attachCastlePrecinct(houseGroup, shelter);
      break;
    case 'mermaid':
      houseGroup = createMermaidPalace(shelter);
      break;
    case 'candy':
      houseGroup = createCandyCastle(shelter);
      break;
    case 'blossom':
      houseGroup = createBlossomSanctuary(shelter);
      break;
    case 'starlight':
      houseGroup = createStarlightPalace(shelter);
      break;
    default:
      houseGroup = createCastleHouse(shelter);
      break;
  }
  applyHouseShadows(houseGroup);
  group.add(houseGroup);

  // 2. Translucent Protective Dome / Shield
  const domeGroup = new Group();
  const domeRadius = shelter.radius;

  // Outer smooth protective dome (ultra-sheer crystal-clear at rest so jewel roofs & fairy lights shine crisply!)
  const domeGeo = new SphereGeometry(domeRadius, 32, 18, 0, Math.PI * 2, 0, Math.PI * 0.5);
  const domeMat = new MeshStandardMaterial({
    color: shelter.colorHex,
    emissive: shelter.colorHex,
    emissiveIntensity: 0.04,
    roughness: 0.1,
    metalness: 0.08,
    transparent: true,
    opacity: 0.018,
    side: DoubleSide,
    depthWrite: false,
  });
  const domeMesh = new Mesh(domeGeo, domeMat);
  domeGroup.add(domeMesh);

  // Wireframe / hexagonal energy lattice (whisper-sheer at rest, flares bright on shelter entry/strike)
  const latticeGeo = new SphereGeometry(
    domeRadius * 1.002,
    18,
    10,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.5,
  );
  const domeLatticeMat = new MeshBasicMaterial({
    color: shelter.colorHex,
    wireframe: true,
    transparent: true,
    opacity: 0.015,
    depthWrite: false,
  });
  const domeLattice = new Mesh(latticeGeo, domeLatticeMat);
  domeGroup.add(domeLattice);

  // Ground boundary ring
  const ringGeo = new RingGeometry(domeRadius - 0.5, domeRadius + 0.1, 48);
  const groundRingMat = new MeshBasicMaterial({
    color: shelter.colorHex,
    transparent: true,
    opacity: 0.45,
    side: DoubleSide,
    depthWrite: false,
  });
  const groundRing = new Mesh(ringGeo, groundRingMat);
  groundRing.rotation.x = -Math.PI / 2;
  groundRing.position.y = 0.03;
  domeGroup.add(groundRing);

  // Soothing vertical aura pillar (illuminates when player is inside)
  const pillarGeo = new CylinderGeometry(domeRadius * 0.45, domeRadius * 0.55, 8.5, 24, 1, true);
  const auraPillarMat = new MeshBasicMaterial({
    color: shelter.colorHex,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
  });
  const auraPillar = new Mesh(pillarGeo, auraPillarMat);
  auraPillar.position.y = 4.25;
  domeGroup.add(auraPillar);

  // Guidance beacon beam (illuminates sky during warning)
  const beaconGeo = new CylinderGeometry(0.8, 1.6, 55, 16, 1, true);
  const beaconBeamMat = new MeshBasicMaterial({
    color: 0xffea78,
    transparent: true,
    opacity: 0,
    side: DoubleSide,
    depthWrite: false,
  });
  const beaconBeam = new Mesh(beaconGeo, beaconBeamMat);
  beaconBeam.position.y = 27.5;
  domeGroup.add(beaconBeam);

  // Floating fairy sparkle motes inside sanctuary (radiant golden-white HDR fairytale sparkles!)
  const sparkleMotes: ShelterSparkleMote[] = [];
  const sparkleCount = 14;
  const moteGeo = new OctahedronGeometry(0.18, 0);
  const moteMat = new MeshStandardMaterial({
    color: 0xfffef4,
    emissive: 0xffe48c,
    emissiveIntensity: 1.56,
    transparent: true,
    opacity: 0.92,
    roughness: 0.1,
  });

  for (let i = 0; i < sparkleCount; i++) {
    const mesh = markGlowDecor(new Mesh(moteGeo, moteMat));
    const baseAngle = (i / sparkleCount) * Math.PI * 2;
    const r = 2.4 + (i % 4) * 2.1;
    sparkleMotes.push({
      mesh,
      baseAngle,
      radius: r,
      speed: 0.34 + (i % 4) * 0.12,
      bobSpeed: 1.45 + (i % 3) * 0.48,
      phase: i * 0.78,
      baseScale: 0.76 + (i % 3) * 0.28,
    });
    domeGroup.add(mesh);
  }

  group.add(domeGroup);

  return {
    shelter,
    group,
    houseGroup,
    domeGroup,
    domeMesh,
    domeMat,
    domeLattice,
    domeLatticeMat,
    groundRing,
    groundRingMat,
    auraPillar,
    auraPillarMat,
    beaconBeam,
    beaconBeamMat,
    sparkMotes: sparkleMotes,
    precinct: getCastlePrecinct(houseGroup),
    twinkleMats: TWINKLE_BY_HOUSE.get(houseGroup) ?? NO_TWINKLES,
    insideLevel: 0,
    warningLevel: 0,
    strikeLevel: 0,
  };
}

// --- Visual structure for the Sky Monster Calamity (Storm Dragon Behemoth) ---

interface SkyMonsterVisual {
  readonly root: Group;
  readonly dragonGroup: Group;
  readonly behemothGroup: Group;
  readonly shadowMesh: Mesh<CircleGeometry, MeshBasicMaterial>;
  readonly headGroup: Group;
  readonly lowerJawGroup: Group;
  readonly eyeLeft: Mesh<SphereGeometry, MeshBasicMaterial>;
  readonly eyeRight: Mesh<SphereGeometry, MeshBasicMaterial>;
  readonly eyePupilLeft: Mesh<SphereGeometry, MeshBasicMaterial>;
  readonly eyePupilRight: Mesh<SphereGeometry, MeshBasicMaterial>;
  readonly clawLeft: Group;
  readonly clawRight: Group;
  readonly bodySegments: readonly Mesh[];
  readonly dorsalSpines: readonly Mesh[];
  readonly wingLeft: Group;
  readonly wingRight: Group;
  readonly stormArcs: readonly Mesh[];
  readonly wingMotes: readonly Mesh[];
  // Dynamic flight state
  flightAngle: number;
  altitude: number;
  targetAltitude: number;
  currentX: number;
  currentZ: number;
  swoopProgress: number;
  activePhase: MonsterEventPhase;
  hasSpawned: boolean;
  clawSwipePhase: number;
  roarIntensity: number;
}

/**
 * Creates the Sky Monster Calamity 3D entity:
 * An imposing, distinct, awesome 3D Behemoth / Storm Dragon:
 * - Large horned draconic skull with glowing red/cyan eyes, gaping animated jaws that chomp/snap as it pursues.
 * - Muscular segmented serpentine body with glowing dorsal spines and lightning sparks.
 * - Massive articulated wings that flap strongly, generating wind particle trails or storm arcs.
 * - Front claws/talons reaching forward toward the snake!
 * - Bold colors and emissive highlights (deep obsidian, vivid purple/crimson storm glow) visible against any floor theme.
 * - Large crisp ground shadow directly beneath the monster on the terrain (Y = 0.03).
 */
function createSkyMonsterVisual(): SkyMonsterVisual {
  const root = new Group();
  const dragonGroup = new Group();
  const behemothGroup = new Group();
  dragonGroup.add(behemothGroup);

  // Palettes:
  // Deep obsidian violet body with intense purple emissive glow
  const bodyMat = new MeshStandardMaterial({
    color: 0x140a22,
    emissive: 0x5a1288,
    emissiveIntensity: 0.75,
    roughness: 0.28,
    metalness: 0.65,
  });

  // Metallic dark horn with electric cyan glow
  const hornMat = new MeshStandardMaterial({
    color: 0x080210,
    emissive: 0x00e5ff,
    emissiveIntensity: 0.6,
    roughness: 0.2,
    metalness: 0.8,
  });

  // Glowing electric dorsal spines
  const spineMat = new MeshStandardMaterial({
    color: 0x100320,
    emissive: 0x00ffff,
    emissiveIntensity: 0.9,
    roughness: 0.2,
    metalness: 0.5,
  });

  // Sharp crimson/cyan fangs
  const fangMat = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xff0055,
    emissiveIntensity: 0.65,
    roughness: 0.15,
  });

  // Articulated dragon wing membrane: deep storm purple with high translucency & emissive
  const wingMembraneMat = new MeshStandardMaterial({
    color: 0x220938,
    emissive: 0x8a15b8,
    emissiveIntensity: 0.65,
    side: DoubleSide,
    transparent: true,
    opacity: 0.9,
    roughness: 0.35,
  });

  // 1. Dragon Head & Jaws Group
  const headGroup = new Group();

  // Cranium / Upper Skull
  const craniumGeo = new RoundedBoxGeometry(2.4, 1.7, 3.2, 3, 0.25);
  const cranium = new Mesh(craniumGeo, bodyMat);
  cranium.position.set(0, 0.2, 1.4);
  headGroup.add(cranium);

  // Snout (Upper Jaw)
  const snoutGeo = new RoundedBoxGeometry(1.8, 1.0, 2.4, 2, 0.15);
  const snout = new Mesh(snoutGeo, bodyMat);
  snout.position.set(0, -0.1, 3.7);
  headGroup.add(snout);

  // Upper fangs (4 vicious downward-pointing fangs)
  const fangGeo = new ConeGeometry(0.12, 0.6, 4);
  fangGeo.rotateX(Math.PI);
  const fangsUpPos: readonly [number, number, number][] = [
    [-0.65, -0.55, 4.4],
    [0.65, -0.55, 4.4],
    [-0.75, -0.55, 3.3],
    [0.75, -0.55, 3.3],
  ];
  for (const [fx, fy, fz] of fangsUpPos) {
    const f = new Mesh(fangGeo, fangMat);
    f.position.set(fx, fy, fz);
    headGroup.add(f);
  }

  // Animated Lower Jaw (hinged at back of skull)
  const lowerJawGroup = new Group();
  lowerJawGroup.position.set(0, -0.45, 1.6);

  const lowerJawGeo = new RoundedBoxGeometry(1.6, 0.65, 2.8, 2, 0.12);
  const lowerJaw = new Mesh(lowerJawGeo, bodyMat);
  lowerJaw.position.set(0, -0.15, 1.3);
  lowerJawGroup.add(lowerJaw);

  // Lower fangs (4 upward-pointing fangs)
  const lowerFangGeo = new ConeGeometry(0.12, 0.6, 4);
  const fangsLowPos: readonly [number, number, number][] = [
    [-0.55, 0.25, 2.3],
    [0.55, 0.25, 2.3],
    [-0.65, 0.25, 1.3],
    [0.65, 0.25, 1.3],
  ];
  for (const [fx, fy, fz] of fangsLowPos) {
    const f = new Mesh(lowerFangGeo, fangMat);
    f.position.set(fx, fy, fz);
    lowerJawGroup.add(f);
  }

  // Chin spike / barb
  const chinGeo = new ConeGeometry(0.2, 0.75, 4);
  chinGeo.rotateX(-0.4);
  const chin = new Mesh(chinGeo, hornMat);
  chin.position.set(0, -0.45, 2.3);
  lowerJawGroup.add(chin);

  headGroup.add(lowerJawGroup);

  // Fierce dual-layer glowing eyes (Electric Cyan + Crimson Core)
  const eyeOrbGeo = new SphereGeometry(0.35, 10, 10);
  const eyeOrbMat = new MeshBasicMaterial({ color: 0x00ffff });
  const eyeLeft = new Mesh(eyeOrbGeo, eyeOrbMat);
  eyeLeft.position.set(-1.05, 0.55, 2.4);
  const eyeRight = new Mesh(eyeOrbGeo, eyeOrbMat);
  eyeRight.position.set(1.05, 0.55, 2.4);

  const eyePupilGeo = new SphereGeometry(0.18, 8, 8);
  const eyePupilMat = new MeshBasicMaterial({ color: 0xff1744 });
  const eyePupilLeft = new Mesh(eyePupilGeo, eyePupilMat);
  eyePupilLeft.position.set(-1.12, 0.55, 2.62);
  const eyePupilRight = new Mesh(eyePupilGeo, eyePupilMat);
  eyePupilRight.position.set(1.12, 0.55, 2.62);

  headGroup.add(eyeLeft, eyeRight, eyePupilLeft, eyePupilRight);

  // Primary Swept Horns (grand draconic horns sweeping backward)
  const hornGeo = new ConeGeometry(0.48, 3.6, 7);
  const hornLeft = new Mesh(hornGeo, hornMat);
  hornLeft.position.set(-1.1, 1.45, 0.2);
  hornLeft.rotation.set(-0.5, -0.15, -0.32);

  const hornRight = new Mesh(hornGeo, hornMat);
  hornRight.position.set(1.1, 1.45, 0.2);
  hornRight.rotation.set(-0.5, 0.15, 0.32);

  // Cheek Mandible Spikes
  const cheekGeo = new ConeGeometry(0.3, 1.8, 5);
  const cheekLeft = new Mesh(cheekGeo, hornMat);
  cheekLeft.position.set(-1.3, -0.15, 1.6);
  cheekLeft.rotation.set(0.1, -0.3, -0.7);

  const cheekRight = new Mesh(cheekGeo, hornMat);
  cheekRight.position.set(1.3, -0.15, 1.6);
  cheekRight.rotation.set(0.1, 0.3, 0.7);

  headGroup.add(hornLeft, hornRight, cheekLeft, cheekRight);
  behemothGroup.add(headGroup);

  // 2. Front Claws / Talons Reaching Forward Toward Prey
  const clawLeft = new Group();
  clawLeft.position.set(-1.45, -0.25, 1.1);

  // Upper arm
  const armGeo1 = new CylinderGeometry(0.3, 0.22, 1.8, 8);
  const armUpperL = new Mesh(armGeo1, bodyMat);
  armUpperL.position.set(-0.5, -0.6, 0.4);
  armUpperL.rotation.set(0.4, 0, -0.3);
  clawLeft.add(armUpperL);

  // Forearm reaching forward
  const armGeo2 = new CylinderGeometry(0.22, 0.16, 1.6, 8);
  const forearmL = new Mesh(armGeo2, bodyMat);
  forearmL.position.set(-0.7, -1.3, 1.2);
  forearmL.rotation.set(-0.6, 0.2, 0);
  clawLeft.add(forearmL);

  // 3 Sharp Talons curving forward
  const talonGeo = new ConeGeometry(0.14, 0.9, 5);
  talonGeo.rotateX(-0.5);
  const talonL1 = new Mesh(talonGeo, hornMat);
  talonL1.position.set(-0.95, -1.9, 1.8);
  const talonL2 = new Mesh(talonGeo, hornMat);
  talonL2.position.set(-0.7, -1.95, 2.05);
  const talonL3 = new Mesh(talonGeo, hornMat);
  talonL3.position.set(-0.45, -1.9, 1.8);
  clawLeft.add(talonL1, talonL2, talonL3);

  // Mirrored Right Claw
  const clawRight = new Group();
  clawRight.position.set(1.45, -0.25, 1.1);

  const armUpperR = new Mesh(armGeo1, bodyMat);
  armUpperR.position.set(0.5, -0.6, 0.4);
  armUpperR.rotation.set(0.4, 0, 0.3);
  clawRight.add(armUpperR);

  const forearmR = new Mesh(armGeo2, bodyMat);
  forearmR.position.set(0.7, -1.3, 1.2);
  forearmR.rotation.set(-0.6, -0.2, 0);
  clawRight.add(forearmR);

  const talonR1 = new Mesh(talonGeo, hornMat);
  talonR1.position.set(0.95, -1.9, 1.8);
  const talonR2 = new Mesh(talonGeo, hornMat);
  talonR2.position.set(0.7, -1.95, 2.05);
  const talonR3 = new Mesh(talonGeo, hornMat);
  talonR3.position.set(0.45, -1.9, 1.8);
  clawRight.add(talonR1, talonR2, talonR3);

  behemothGroup.add(clawLeft, clawRight);

  // 3. Segmented Serpentine Dragon Body & Dorsal Spines
  const bodySegments: Mesh[] = [];
  const dorsalSpines: Mesh[] = [];
  const segCount = 8;

  for (let i = 0; i < segCount; i++) {
    const t = 1.0 - (i / segCount) * 0.62;
    const segGeo = new SphereGeometry(1.65 * t, 12, 10);
    segGeo.scale(1, 0.88, 1.45);
    const seg = new Mesh(segGeo, bodyMat);
    seg.position.set(0, 0, -1.8 - i * 2.2);
    behemothGroup.add(seg);
    bodySegments.push(seg);

    // Glowing dorsal spine
    const spineGeo = new ConeGeometry(0.36 * t, 1.5 * t, 4);
    const spine = new Mesh(spineGeo, spineMat);
    spine.position.set(0, 1.45 * t, -1.8 - i * 2.2);
    spine.rotation.x = -0.25;
    behemothGroup.add(spine);
    dorsalSpines.push(spine);
  }

  // Tail barb and horizontal stabilizers at the end of the serpentine body
  const tailBarbGeo = new ConeGeometry(0.38, 2.2, 4);
  tailBarbGeo.rotateX(-Math.PI / 2);
  const tailBarb = new Mesh(tailBarbGeo, hornMat);
  tailBarb.position.set(0, 0, -1.8 - segCount * 2.2 + 0.3);
  behemothGroup.add(tailBarb);

  const tailFinGeo = new BoxGeometry(2.4, 0.12, 1.2);
  const tailFin = new Mesh(tailFinGeo, wingMembraneMat);
  tailFin.position.set(0, 0, -1.8 - segCount * 2.2 + 0.5);
  behemothGroup.add(tailFin);

  // 4. Massive Articulated Wings (Left & Right)
  const wingLeft = new Group();
  wingLeft.position.set(-1.4, 0.9, -0.3);

  // Primary Wing Spar
  const spar1Geo = new CylinderGeometry(0.32, 0.24, 4.6, 8);
  spar1Geo.rotateZ(Math.PI / 2.3);
  const spar1L = new Mesh(spar1Geo, bodyMat);
  spar1L.position.set(-2.2, 0.6, 0);
  wingLeft.add(spar1L);

  // Secondary Wing Spar
  const spar2Geo = new CylinderGeometry(0.24, 0.14, 5.4, 8);
  spar2Geo.rotateZ(Math.PI / 2.6);
  const spar2L = new Mesh(spar2Geo, bodyMat);
  spar2L.position.set(-5.8, 1.6, -0.4);
  wingLeft.add(spar2L);

  // Wing Membrane
  const wingGeo = new RingGeometry(1.0, 8.5, 10, 1, 0, Math.PI * 0.88);
  const membraneL = new Mesh(wingGeo, wingMembraneMat);
  membraneL.rotation.x = Math.PI / 2;
  membraneL.position.set(-4.5, 0.9, -2.2);
  wingLeft.add(membraneL);

  // Right Wing
  const wingRight = new Group();
  wingRight.position.set(1.4, 0.9, -0.3);

  const spar1R = new Mesh(spar1Geo, bodyMat);
  spar1R.position.set(2.2, 0.6, 0);
  spar1R.rotation.y = Math.PI;
  wingRight.add(spar1R);

  const spar2R = new Mesh(spar2Geo, bodyMat);
  spar2R.position.set(5.8, 1.6, -0.4);
  spar2R.rotation.y = Math.PI;
  wingRight.add(spar2R);

  const membraneR = new Mesh(wingGeo, wingMembraneMat);
  membraneR.rotation.x = Math.PI / 2;
  membraneR.rotation.z = Math.PI;
  membraneR.position.set(4.5, 0.9, -2.2);
  wingRight.add(membraneR);

  behemothGroup.add(wingLeft, wingRight);

  // 5. Storm Lightning Arcs & Wingtip Particles
  const stormArcs: Mesh[] = [];
  const arcGeo = new OctahedronGeometry(0.35, 0);
  const arcMat = new MeshBasicMaterial({ color: 0x7df9ff });
  for (let i = 0; i < 8; i++) {
    const arc = new Mesh(arcGeo, arcMat);
    arc.visible = false;
    behemothGroup.add(arc);
    stormArcs.push(arc);
  }

  const wingMotes: Mesh[] = [];
  const moteGeo = new OctahedronGeometry(0.24, 0);
  const moteMat = new MeshBasicMaterial({
    color: 0xdf66ff,
    transparent: true,
    opacity: 0.85,
  });
  for (let i = 0; i < 4; i++) {
    const mote = new Mesh(moteGeo, moteMat);
    mote.visible = false;
    behemothGroup.add(mote);
    wingMotes.push(mote);
  }

  root.add(dragonGroup);

  // 6. Large Crisp Ground Shadow directly beneath monster on terrain (Y = 0.03)
  const shadowGeo = new CircleGeometry(7.5, 32);
  const shadowMat = new MeshBasicMaterial({
    color: 0x030108,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  const shadowMesh = new Mesh(shadowGeo, shadowMat);
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = SHADOW_Y;
  root.add(shadowMesh);

  return {
    root,
    dragonGroup,
    behemothGroup,
    shadowMesh,
    headGroup,
    lowerJawGroup,
    eyeLeft,
    eyeRight,
    eyePupilLeft,
    eyePupilRight,
    clawLeft,
    clawRight,
    bodySegments,
    dorsalSpines,
    wingLeft,
    wingRight,
    stormArcs,
    wingMotes,
    flightAngle: 0,
    altitude: 95,
    targetAltitude: 95,
    currentX: 0,
    currentZ: 0,
    swoopProgress: 0,
    activePhase: 'idle',
    hasSpawned: false,
    clawSwipePhase: 0,
    roarIntensity: 0,
  };
}

/** Create decorative enchanted waystone arches along the royal avenues toward grand palaces. */
function buildWaystonesInto(group: Group, shelters: readonly ShelterHouse[]): void {
  const origin = shelters.find((s) => s.kind === 'castle') ?? { x: 0, z: 0 };
  const grandKinds = new Set(['mermaid', 'candy', 'blossom', 'starlight']);
  const destinations = shelters.filter((s) => grandKinds.has(s.kind));
  if (destinations.length === 0) return;

  const pillarGeo = boxUv(new CylinderGeometry(0.24, 0.34, 3.6, 8), 2.2);
  const archGeo = boxUv(new TorusGeometry(2.3, 0.2, 8, 22, Math.PI), 2.5);
  const starGeo = new OctahedronGeometry(0.42, 0);
  const baseGeo = boxUv(new CylinderGeometry(0.48, 0.56, 0.28, 8), 2.0);

  const starMat = pbrMat(
    new MeshStandardMaterial({
      color: 0xfffef0,
      emissive: 0xffd54f,
      emissiveIntensity: 1.56,
      roughness: 0.14,
      metalness: 0.7,
    }),
    'agedMetal',
    { bumpScale: 0.05, envMapIntensity: 1.35 },
  );
  const hangingOrbGeo = new OctahedronGeometry(0.24, 0);
  const hangingOrbMat = new MeshStandardMaterial({
    color: 0xfffef4,
    emissive: 0xffcf5c,
    emissiveIntensity: 1.52,
    roughness: 0.1,
  });

  for (const dest of destinations) {
    const dx = dest.x - origin.x;
    const dz = dest.z - origin.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 45) continue;

    const pillarMat = pbrMat(
      new MeshStandardMaterial({
        color: 0xfff8fc,
        emissive: dest.colorHex,
        emissiveIntensity: 0.06,
        roughness: 0.32,
        metalness: 0.08,
      }),
      'marble',
      { bumpScale: 0.1, envMapIntensity: 0.9 },
    );
    const archMat = pbrMat(
      new MeshStandardMaterial({
        color: dest.colorHex,
        emissive: dest.colorHex,
        emissiveIntensity: 0.22,
        roughness: 0.42,
        metalness: 0.14,
      }),
      'stoneMasonry',
      { bumpScale: 0.14, envMapIntensity: 0.88 },
    );

    const rotY = Math.atan2(dx, dz);
    const steps = Math.floor(dist / 45);
    for (let i = 1; i < steps; i++) {
      const t = (i * 45) / dist;
      const ax = origin.x + dx * t;
      const az = origin.z + dz * t;

      // Never overlap any shelter protective dome
      const tooClose = shelters.some((s) => Math.hypot(ax - s.x, az - s.z) < s.radius + 7);
      if (tooClose) continue;

      const archGroup = new Group();
      archGroup.position.set(ax, FLOOR_Y, az);
      archGroup.rotation.y = rotY;

      for (const side of [-1, 1] as const) {
        const base = new Mesh(baseGeo, pillarMat);
        base.position.set(side * 2.3, 0.14, 0);
        const pillar = new Mesh(pillarGeo, pillarMat);
        pillar.position.set(side * 2.3, 1.9, 0);
        archGroup.add(base, pillar);
      }

      const arch = new Mesh(archGeo, archMat);
      arch.position.set(0, 3.6, 0);
      const star = markGlowDecor(new Mesh(starGeo, starMat));
      star.position.set(0, 6.25, 0);

      for (const side of [-1, 1] as const) {
        const orb = markGlowDecor(new Mesh(hangingOrbGeo, hangingOrbMat));
        orb.position.set(side * 1.9, 4.0, 0);
        archGroup.add(orb);
      }
      addArchFloralWreath(archGroup, 2.32, 3.6, 0.12, dest.colorHex, 0xffe484, 7);

      archGroup.add(arch, star);
      group.add(archGroup);
    }
  }

  enableShadowsOnObject(group, true, true);
  group.traverse((obj) => {
    if (obj instanceof Mesh && obj.userData['noShadowCast'] === true) {
      obj.castShadow = false;
      obj.receiveShadow = obj.userData['noShadowReceive'] !== true;
    }
  });
}

/**
 * 3D Rendering Controller for Snake Shelters (Fairy Houses) and the Sky Monster Calamity.
 *
 * Responsibilities:
 * - Renders 13 Grand Sanctuary Castles, Palaces & Fairy Houses with lush fairytale architecture.
 * - Renders decorative enchanted waystone arches along royal avenues toward the grand palaces.
 * - Smoothly manages the glowing protective domes, ground boundary rings, and soothing entrance auras.
 * - Renders the Sky Monster Calamity: soaring across clouds during warning, casting moving ground shadows,
 *   swooping down during strike, and deflecting against shelter shields.
 * - Ensures zero GC during 60fps draw and clean mesh disposal on reset.
 */
export class Shelter3DView {
  private readonly root = new Group();
  private readonly shelterVisuals: ShelterVisualEntry[] = [];
  private readonly waystonesGroup = new Group();
  private readonly skyMonster: SkyMonsterVisual;

  constructor(
    private readonly scene: Scene,
    _maxGrid = 560,
  ) {
    this.waystonesGroup.name = 'waystonesGroup';
    this.root.add(this.waystonesGroup);
    this.skyMonster = createSkyMonsterVisual();
    this.root.add(this.skyMonster.root);
    this.scene.add(this.root);
  }

  /**
   * Sync active shelter houses from GameState into 3D view.
   * If shelters array has changed or is initialized, updates or creates visuals.
   */
  sync(state: GameState): void {
    const shelters = state.shelters ?? [];
    if (this.shelterVisuals.length !== shelters.length) {
      this.rebuildShelters(shelters);
    }
  }

  private rebuildShelters(shelters: readonly ShelterHouse[]): void {
    // Clear old visuals
    for (const v of this.shelterVisuals) {
      // Re-attach culled subtrees so disposeGroup reaches their geometry/materials.
      if (!v.houseGroup.parent) {
        v.group.add(v.houseGroup);
        v.group.add(v.domeGroup);
      }
      this.root.remove(v.group);
      disposeGroup(v.group);
    }
    this.shelterVisuals.length = 0;

    // Clear old waystones
    disposeGroup(this.waystonesGroup);
    this.waystonesGroup.clear();

    // Create fresh visuals
    for (const s of shelters) {
      const visual = createShelterVisual(s);
      this.root.add(visual.group);
      this.shelterVisuals.push(visual);
    }

    buildWaystonesInto(this.waystonesGroup, shelters);
  }

  /**
   * Render and animate shelter houses, protective domes, and the Sky Monster Calamity.
   * Runs at 60fps with zero allocations.
   */
  draw(elapsed: number, delta: number, state: GameState): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);
    const monsterEvent: MonsterEventState = state.monsterEvent ?? {
      phase: 'idle',
      ticksRemaining: 1000,
      maxTicks: 1000,
      countdownSec: 50,
      progress: 0,
      monsterPos: { x: 0, z: -100 },
      monsterHeading: 0,
      monsterSpeed: 0,
      distanceToPlayer: 999,
      isChasing: false,
      isBlockedByShelter: false,
      targetShelterId: null,
    };
    const playerInShelter = state.inShelter ?? false;
    const currentShelterId = state.currentShelterId ?? null;
    const playerHead = state.snake[0];

    // 1. Animate Sanctuary Houses & Protective Domes
    for (const entry of this.shelterVisuals) {
      const isPlayerInside = playerInShelter && currentShelterId === entry.shelter.id;
      const isWarning = monsterEvent.phase === 'warning';
      const isStrike = monsterEvent.phase === 'strike';

      // Smooth interpolation for inside aura (kept faint while the Fairy Princess sightsees so the castle stays crisp)
      const princessSightseeing = (state.princessStage ?? 'snake') !== 'snake';
      const targetInside = isPlayerInside ? (princessSightseeing ? 0.12 : 1.0) : 0.0;
      entry.insideLevel += (targetInside - entry.insideLevel) * (1 - Math.exp(-6 * dt));

      // Warning urgency level
      const targetWarning = isWarning ? 1.0 : 0.0;
      entry.warningLevel += (targetWarning - entry.warningLevel) * (1 - Math.exp(-8 * dt));

      // Strike deflection level
      const targetStrike = isStrike ? 1.0 : 0.0;
      entry.strikeLevel += (targetStrike - entry.strikeLevel) * (1 - Math.exp(-12 * dt));

      // Distance culling: far castles are off-screen, so hide the heavy meshes and skip their
      // decorative animation (name lookups + dozens of transforms per frame). Beacon beam,
      // ground ring and pillar stay live so distant castles remain discoverable.
      const near =
        !playerHead ||
        isPlayerInside ||
        entry.insideLevel > 0.01 ||
        state.princessTourShelterId === entry.shelter.id ||
        Math.hypot(playerHead.x - entry.shelter.x, playerHead.z - entry.shelter.z) <
          entry.shelter.radius + SHELTER_CULL_DISTANCE;
      if (near) {
        if (!entry.houseGroup.parent) {
          entry.group.add(entry.houseGroup);
          entry.group.add(entry.domeGroup);
        }
      } else if (entry.houseGroup.parent) {
        entry.group.remove(entry.houseGroup);
        entry.group.remove(entry.domeGroup);
      }

      // Gentle decorative animations
      if (!near) {
        // skipped while far away
      } else if (entry.shelter.kind === 'castle') {
        const star = entry.houseGroup.getObjectByName('starFinial');
        if (star) {
          star.rotation.y = elapsed * 1.5;
          star.position.y = 19.6 + Math.sin(elapsed * 2.5) * 0.22;
        }
        const crownHalo = entry.houseGroup.getObjectByName('castleCrownHalo');
        if (crownHalo) {
          crownHalo.rotation.y = elapsed * 0.95;
          crownHalo.position.y = 17.5 + Math.sin(elapsed * 2.0) * 0.18;
        }
        for (let i = 0; i < 11; i++) {
          const flag = entry.houseGroup.getObjectByName(`castleFlag_${i}`);
          if (flag) {
            flag.rotation.y = Math.sin(elapsed * 5.2 + i * 0.9) * 0.28;
          }
        }
      } else if (entry.shelter.kind === 'mushroom') {
        for (let i = 0; i < 4; i++) {
          const spore = entry.houseGroup.getObjectByName(`mushroomSpore_${i}`);
          if (spore) {
            spore.position.y = 6.7 + ((elapsed * 0.9 + i * 0.65) % 2.4);
          }
        }
      } else if (entry.shelter.kind === 'crystal') {
        const apex = entry.houseGroup.getObjectByName('crystalApex');
        if (apex) {
          apex.rotation.y = elapsed * 1.2;
          apex.rotation.x = Math.sin(elapsed * 0.8) * 0.15;
          apex.position.y = 5.4 + Math.sin(elapsed * 2.0) * 0.25;
        }
        const haloA = entry.houseGroup.getObjectByName('crystalHaloA');
        const haloB = entry.houseGroup.getObjectByName('crystalHaloB');
        if (haloA) haloA.rotation.z = elapsed * 1.1;
        if (haloB) haloB.rotation.z = -elapsed * 1.3;
      } else if (entry.shelter.kind === 'mermaid') {
        const pearl = entry.houseGroup.getObjectByName('mermaidPearl');
        if (pearl) {
          pearl.rotation.y = elapsed * 0.8;
          pearl.position.y = 7.9 + Math.sin(elapsed * 2.0) * 0.22;
        }
        const pearlHalo = entry.houseGroup.getObjectByName('mermaidPearlHalo');
        if (pearlHalo) {
          pearlHalo.rotation.z = elapsed * 0.9;
          pearlHalo.position.y = 7.9 + Math.sin(elapsed * 2.0) * 0.22;
        }
        const ripples = entry.houseGroup.getObjectByName('mermaidRipples');
        if (ripples) {
          ripples.rotation.z = elapsed * 0.25;
        }
        for (let i = 0; i < 7; i++) {
          const bubble = entry.houseGroup.getObjectByName(`mermaidBubble_${i}`);
          if (bubble) {
            bubble.position.y = 1.8 + ((elapsed * 1.2 + i * 0.8) % 5.0);
            bubble.scale.setScalar(0.8 + Math.sin(elapsed * 3.0 + i) * 0.2);
          }
        }
        for (let i = 0; i < 6; i++) {
          const ribbon = entry.houseGroup.getObjectByName(`mermaidRibbon_${i}`);
          if (ribbon) {
            ribbon.rotation.y = Math.sin(elapsed * 4.5 + i * 1.1) * 0.26;
          }
        }
      } else if (entry.shelter.kind === 'candy') {
        const star = entry.houseGroup.getObjectByName('candyStarFinial');
        if (star) {
          star.rotation.y = elapsed * 1.6;
        }
        const roof = entry.houseGroup.getObjectByName('candyRoofCone');
        if (roof) {
          roof.rotation.y = -elapsed * 0.3;
        }
        for (let i = 0; i < 4; i++) {
          const lolli = entry.houseGroup.getObjectByName(`candyLolli_${i}`);
          if (lolli) {
            lolli.rotation.z = elapsed * 1.8 * (i % 2 === 0 ? 1 : -1);
          }
        }
        for (let i = 0; i < 6; i++) {
          const mac = entry.houseGroup.getObjectByName(`candyMacaron_${i}`);
          if (mac) {
            const a = (i / 6) * Math.PI * 2 + elapsed * 0.55;
            mac.position.set(
              Math.cos(a) * 3.4,
              9.6 + Math.sin(elapsed * 2.8 + i) * 0.28,
              Math.sin(a) * 3.4,
            );
            mac.rotation.y = elapsed * 1.4;
          }
        }
      } else if (entry.shelter.kind === 'blossom') {
        const apex = entry.houseGroup.getObjectByName('blossomApex');
        if (apex) {
          apex.rotation.y = elapsed * 1.3;
          apex.position.y = 7.9 + Math.sin(elapsed * 2.0) * 0.2;
        }
        const crownRing = entry.houseGroup.getObjectByName('blossomCrownRing');
        if (crownRing) {
          crownRing.rotation.z = elapsed * 0.7;
        }
        const leftWing = entry.houseGroup.getObjectByName('blossomWingLeft');
        const rightWing = entry.houseGroup.getObjectByName('blossomWingRight');
        if (leftWing && rightWing) {
          leftWing.rotation.y = 0.2 + Math.sin(elapsed * 3.5) * 0.15;
          rightWing.rotation.y = -0.2 - Math.sin(elapsed * 3.5) * 0.15;
        }
        for (let i = 0; i < 8; i++) {
          const pollen = entry.houseGroup.getObjectByName(`blossomPollen_${i}`);
          if (pollen) {
            pollen.position.y = 2.0 + (i % 4) * 0.95 + Math.sin(elapsed * 2.5 + i) * 0.28;
            pollen.rotation.y = elapsed * 1.5;
          }
        }
      } else if (entry.shelter.kind === 'starlight') {
        const apex = entry.houseGroup.getObjectByName('starlightApex');
        if (apex) {
          apex.rotation.y = elapsed * 2.0;
          apex.rotation.x = Math.sin(elapsed * 1.2) * 0.2;
        }
        const orbitA = entry.houseGroup.getObjectByName('starlightOrbitRingA');
        const orbitB = entry.houseGroup.getObjectByName('starlightOrbitRingB');
        if (orbitA) orbitA.rotation.z = elapsed * 0.9;
        if (orbitB) orbitB.rotation.z = -elapsed * 1.15;
        const ring = entry.houseGroup.getObjectByName('constellationRing');
        if (ring) {
          ring.rotation.z = elapsed * 0.2;
        }
        for (let i = 0; i < 6; i++) {
          const crescent = entry.houseGroup.getObjectByName(`moonCrescent_${i}`);
          if (crescent) {
            crescent.rotation.z = Math.sin(elapsed * 2.0 + i) * 0.15;
          }
        }
      } else if (entry.shelter.kind === 'fairy') {
        const crown = entry.houseGroup.getObjectByName('fairyLightCrown');
        if (crown) {
          crown.rotation.y = elapsed * 0.85;
          crown.position.y = 50.8 + Math.sin(elapsed * 2.1) * 0.35;
        }
        const apex = entry.houseGroup.getObjectByName('fairyApex');
        if (apex) {
          apex.rotation.y = -elapsed * 1.8;
          apex.position.y = 53.2 + Math.sin(elapsed * 2.4 + 0.6) * 0.3;
        }
        const haloA = entry.houseGroup.getObjectByName('fairyHaloA');
        const haloB = entry.houseGroup.getObjectByName('fairyHaloB');
        if (haloA) haloA.rotation.z = elapsed * 0.95;
        if (haloB) haloB.rotation.z = -elapsed * 1.15;
        for (let i = 0; i < 6; i++) {
          const flag = entry.houseGroup.getObjectByName(`fairyFlag_${i}`);
          if (flag) {
            flag.rotation.y = Math.sin(elapsed * 4.8 + i * 0.9) * 0.3;
          }
        }
      }

      if (near && entry.precinct) {
        animateCastlePrecinct(entry.precinct, elapsed);
      }

      if (near) {
        for (let t = 0; t < entry.twinkleMats.length; t++) {
          const tw = entry.twinkleMats[t]!;
          tw.mat.emissiveIntensity = tw.base + Math.sin(elapsed * tw.speed + tw.phase) * tw.amp;
        }
      }

      // Protective Dome visual pulsation (ultra-sheer crystal-clear at rest so castles never look hazy!)
      const baseOpacity = 0.018;
      const insidePulse = Math.sin(elapsed * 3.5) * 0.06;
      const warningPulse = isWarning ? Math.sin(elapsed * 8.0) * 0.1 : 0;
      const strikeFlash = entry.strikeLevel * 0.55;

      const domeOpacity =
        baseOpacity +
        entry.insideLevel * 0.32 +
        insidePulse * entry.insideLevel +
        warningPulse +
        strikeFlash;
      entry.domeMat.opacity = Math.min(0.92, Math.max(0.016, domeOpacity));

      // Emissive glow modulation (zero resting haze, luminous shield when active)
      const baseEmissive = 0.04;
      entry.domeMat.emissiveIntensity =
        baseEmissive +
        entry.insideLevel * 0.58 +
        Math.sin(elapsed * 4.0) * 0.15 * entry.insideLevel +
        entry.strikeLevel * 0.85;

      // Lattice rotation
      entry.domeLattice.rotation.y = elapsed * 0.15;
      entry.domeLatticeMat.opacity = 0.015 + entry.insideLevel * 0.24 + entry.strikeLevel * 0.4;

      // Ground safety ring: pulses brightly and rotates slowly
      entry.groundRing.rotation.z = elapsed * 0.25;
      const ringPulse = Math.sin(elapsed * 3.0) * 0.12;
      const warningRingPulse = isWarning ? Math.sin(elapsed * 12.0) * 0.35 : 0;
      entry.groundRingMat.opacity =
        0.4 + entry.insideLevel * 0.45 + ringPulse + warningRingPulse + entry.strikeLevel * 0.5;

      // Color shift when inside (soothing warm golden/pastel radiance, zero-GC)
      if (entry.insideLevel > 0.05) {
        COLOR_SCRATCH.setHex(entry.shelter.colorHex).lerp(
          WARM_SHELTER_GOLD,
          entry.insideLevel * 0.4,
        );
        entry.groundRingMat.color.copy(COLOR_SCRATCH);
      } else {
        entry.groundRingMat.color.setHex(entry.shelter.colorHex);
      }

      // Vertical soothing aura pillar
      entry.auraPillarMat.opacity =
        entry.insideLevel * 0.38 * (0.8 + Math.sin(elapsed * 4.5) * 0.2);
      entry.auraPillar.rotation.y = -elapsed * 0.5;

      // Sky guidance beacon beam: permanent soft pastel spire for Grand Castles, bright gold during warning
      const isGrandPalace =
        entry.shelter.kind === 'castle' ||
        entry.shelter.kind === 'mermaid' ||
        entry.shelter.kind === 'candy' ||
        entry.shelter.kind === 'blossom' ||
        entry.shelter.kind === 'starlight';
      const restingBeacon = isGrandPalace ? 0.085 + 0.025 * Math.sin(elapsed * 1.8) : 0;
      if (entry.warningLevel > 0.05) {
        const beaconPulse = 0.45 + Math.sin(elapsed * 6.0) * 0.3;
        entry.beaconBeamMat.color.setHex(0xffea78);
        entry.beaconBeamMat.opacity = Math.max(restingBeacon, entry.warningLevel * beaconPulse);
        entry.beaconBeam.rotation.y = elapsed * 0.8;
      } else if (restingBeacon > 0) {
        entry.beaconBeamMat.color.setHex(entry.shelter.colorHex);
        entry.beaconBeamMat.opacity = restingBeacon;
        entry.beaconBeam.rotation.y = elapsed * 0.35;
      } else {
        entry.beaconBeamMat.opacity = 0;
      }

      // Floating fairy sparkle motes inside sanctuary
      for (const mote of near ? entry.sparkMotes : NO_MOTES) {
        const a = mote.baseAngle + elapsed * mote.speed;
        const mx = Math.cos(a) * mote.radius;
        const mz = Math.sin(a) * mote.radius;
        const my = 0.6 + Math.sin(elapsed * mote.bobSpeed + mote.phase) * 0.7 + mote.phase * 0.4;
        mote.mesh.position.set(mx, my, mz);
        mote.mesh.rotation.x = elapsed * 2.0 + mote.phase;
        mote.mesh.rotation.y = elapsed * 1.5;

        // Sparkles grow slightly brighter when player enters
        const moteScale = mote.baseScale * (1.0 + entry.insideLevel * 0.6);
        mote.mesh.scale.setScalar(moteScale);
      }
    }

    // 2. Animate the Sky Monster Calamity
    this.animateSkyMonster(elapsed, dt, state, monsterEvent);
  }

  private animateSkyMonster(
    elapsed: number,
    dt: number,
    state: GameState,
    monsterEvent: MonsterEventState,
  ): void {
    const sm = this.skyMonster;
    const playerHead = state.snake[0];
    const playerX = playerHead ? playerHead.x : 0;
    const playerZ = playerHead ? playerHead.z : 0;
    const isPlayerInShelter = state.inShelter ?? false;

    sm.activePhase = monsterEvent.phase;

    if (monsterEvent.phase === 'idle') {
      // Monster retreats to upper stratosphere
      sm.targetAltitude = 110;
      sm.altitude += (sm.targetAltitude - sm.altitude) * (1 - Math.exp(-4 * dt));
      sm.dragonGroup.position.set(sm.currentX, sm.altitude, sm.currentZ);
      sm.dragonGroup.visible = sm.altitude < 90;
      sm.shadowMesh.visible = false;
      sm.hasSpawned = false;
      return;
    }

    sm.dragonGroup.visible = true;

    if (monsterEvent.phase === 'warning') {
      const progress = monsterEvent.progress ?? 0;

      // Spawn swooping in when warning first starts
      if (!sm.hasSpawned) {
        sm.hasSpawned = true;
        if (monsterEvent.monsterPos) {
          sm.currentX = monsterEvent.monsterPos.x;
          sm.currentZ = monsterEvent.monsterPos.z;
        } else {
          sm.currentX = playerX;
          sm.currentZ = playerZ - 25;
        }
        sm.altitude = 7.5; // Starts just above chase altitude and swoops in immediately
      }

      // Camera-visible Low-Altitude Pursuit: Y = 3.5 to 5.5 units
      // Hovering menacingly right above the snake and terrain, squarely inside the camera viewport!
      sm.targetAltitude = 4.2 + Math.sin(elapsed * 3.5) * 0.45;
      sm.altitude += (sm.targetAltitude - sm.altitude) * (1 - Math.exp(-10 * dt));

      // Pursuit Coordinates: Track monsterEvent.monsterPos (simulated by core) or fallback toward player
      let targetX = playerX;
      let targetZ = playerZ;
      if (monsterEvent.monsterPos) {
        targetX = monsterEvent.monsterPos.x;
        targetZ = monsterEvent.monsterPos.z;
      }

      // Smooth pursuit interpolation (fast, agile hunter)
      sm.currentX += (targetX - sm.currentX) * (1 - Math.exp(-14 * dt));
      sm.currentZ += (targetZ - sm.currentZ) * (1 - Math.exp(-14 * dt));
      sm.dragonGroup.position.set(sm.currentX, sm.altitude, sm.currentZ);

      // Facing: Point monster directly toward playerHead / snake tail
      // Facing slightly downward toward the snake on the terrain
      VEC_A.set(playerX, sm.altitude * 0.72, playerZ);
      sm.dragonGroup.lookAt(VEC_A);

      // Shield Collision & Blocked State Check
      const isBlocked = Boolean(monsterEvent.isBlockedByShelter || isPlayerInShelter);

      if (isBlocked) {
        // Monster is blocked at the perimeter of the shelter's protective dome!
        // 1. Claws furiously swipe and slash at the glowing shield dome
        sm.clawSwipePhase += dt * 18;
        sm.clawLeft.rotation.x = Math.sin(sm.clawSwipePhase) * 0.75;
        sm.clawRight.rotation.x = -Math.sin(sm.clawSwipePhase) * 0.75;
        sm.clawLeft.rotation.y = 0.4 + Math.cos(sm.clawSwipePhase * 0.8) * 0.35;
        sm.clawRight.rotation.y = -0.4 - Math.cos(sm.clawSwipePhase * 0.8) * 0.35;

        // 2. Gaping animated jaws roaring furiously, unable to enter
        sm.roarIntensity += (1.0 - sm.roarIntensity) * (1 - Math.exp(-10 * dt));
        sm.lowerJawGroup.rotation.x = 0.65 + Math.sin(elapsed * 12) * 0.22;

        // 3. Wings flapping furiously in hover
        const flapFreq = 14.0;
        const wingFlap = Math.sin(elapsed * flapFreq) * 0.58;
        sm.wingLeft.rotation.z = wingFlap;
        sm.wingRight.rotation.z = -wingFlap;
        sm.wingLeft.rotation.x = Math.cos(elapsed * flapFreq) * 0.3;
        sm.wingRight.rotation.x = Math.cos(elapsed * flapFreq) * 0.3;

        // 4. Frustrated recoil shudder on the behemoth
        sm.behemothGroup.position.set(
          (Math.random() - 0.5) * 0.16,
          (Math.random() - 0.5) * 0.16,
          (Math.random() - 0.5) * 0.16,
        );

        // 5. Electric sparks discharging at the barrier shield
        for (let i = 0; i < sm.stormArcs.length; i++) {
          const arc = sm.stormArcs[i]!;
          arc.visible = true;
          arc.position.set(
            (Math.sin(elapsed * 25 + i * 1.7) - 0.5) * 3.2,
            (Math.cos(elapsed * 30 + i * 2.1) - 0.5) * 2.4,
            3.0 + Math.sin(elapsed * 40 + i) * 1.5,
          );
        }
      } else {
        // Active predatory chase in the open arena!
        sm.roarIntensity += (0.0 - sm.roarIntensity) * (1 - Math.exp(-6 * dt));
        sm.behemothGroup.position.set(0, 0, 0);

        // 1. Animated chomping jaws: rhythmically snaps shut as it pursues
        sm.lowerJawGroup.rotation.x = Math.max(0, Math.sin(elapsed * 7.5) * 0.48);

        // 2. Front claws reach forward toward the snake
        sm.clawLeft.rotation.x = 0.35 + Math.sin(elapsed * 6.0) * 0.22;
        sm.clawRight.rotation.x = 0.35 + Math.sin(elapsed * 6.0 + 1.2) * 0.22;
        sm.clawLeft.rotation.y = 0.15;
        sm.clawRight.rotation.y = -0.15;

        // 3. Strong flapping wings (accelerates as warning progresses)
        const flapFreq = 7.0 + progress * 3.5;
        const wingFlap = Math.sin(elapsed * flapFreq) * 0.48;
        sm.wingLeft.rotation.z = wingFlap;
        sm.wingRight.rotation.z = -wingFlap;
        sm.wingLeft.rotation.x = Math.cos(elapsed * flapFreq) * 0.22;
        sm.wingRight.rotation.x = Math.cos(elapsed * flapFreq) * 0.22;

        // 4. Crackling lightning sparks along dragon spine
        for (let i = 0; i < sm.stormArcs.length; i++) {
          const arc = sm.stormArcs[i]!;
          const flash = Math.sin(elapsed * 20 + i * 2.3) > 0.4;
          arc.visible = flash;
          if (flash) {
            arc.position.set(
              (Math.sin(i * 1.5) - 0.5) * 2.5,
              (Math.cos(i * 2.1) - 0.5) * 1.6,
              -1.5 - i * 1.8,
            );
          }
        }
      }

      // Sinuous serpentine undulation along the 8 muscular body segments
      for (let i = 0; i < sm.bodySegments.length; i++) {
        const seg = sm.bodySegments[i]!;
        const spine = sm.dorsalSpines[i]!;
        const wave = Math.sin(elapsed * 6.0 - i * 0.55);
        const bob = Math.cos(elapsed * 4.5 - i * 0.42);
        const latOffset = wave * (0.32 + i * 0.08);

        seg.position.x = latOffset;
        seg.position.y = bob * 0.16;
        seg.rotation.y = Math.cos(elapsed * 6.0 - i * 0.55) * 0.22;

        if (spine) {
          spine.position.x = latOffset;
          spine.position.y = 1.45 - (i / 8) * 0.85 + bob * 0.16;
          spine.rotation.y = seg.rotation.y;
        }
      }

      // Wingtip wind vortex trails shedding behind
      for (let i = 0; i < sm.wingMotes.length; i++) {
        const mote = sm.wingMotes[i]!;
        mote.visible = true;
        const side = i % 2 === 0 ? -1 : 1;
        const phaseOffset = Math.floor(i / 2) * 1.5;
        mote.position.set(
          side * (7.5 + Math.sin(elapsed * 12 + phaseOffset) * 0.8),
          sm.altitude * 0.1 + Math.cos(elapsed * 10 + phaseOffset) * 0.5,
          -2.5 - ((elapsed * 5 + phaseOffset * 2) % 4.0),
        );
      }

      // Crisp Ground Shadow directly beneath the monster on the terrain (Y = 0.03)
      sm.shadowMesh.visible = true;
      sm.shadowMesh.position.set(sm.currentX, SHADOW_Y, sm.currentZ);

      // Shadow scales and darkens realistically at low altitude
      const shadowScale = Math.max(0.85, Math.min(2.0, sm.altitude / 3.5));
      sm.shadowMesh.scale.set(shadowScale, shadowScale, shadowScale);
      sm.shadowMesh.material.opacity = Math.min(
        0.85,
        Math.max(0.45, 0.55 + (1 - sm.altitude / 10) * 0.3),
      );
    } else if (monsterEvent.phase === 'strike') {
      // Ferocious Strike Dive / Pounce!
      const strikeProgress = monsterEvent.progress ?? 0;

      if (!sm.hasSpawned) {
        sm.hasSpawned = true;
        sm.altitude = 4.2;
        sm.currentX = playerX;
        sm.currentZ = playerZ;
      }

      // Dives right toward ground level (Y = 1.0) and bites!
      const diveAltitude = 1.1 + Math.abs(strikeProgress - 0.5) * 3.5;
      sm.altitude += (diveAltitude - sm.altitude) * (1 - Math.exp(-14 * dt));

      // Lunge forward directly toward player
      VEC_A.set(playerX, 0.2, playerZ);
      sm.dragonGroup.lookAt(VEC_A);

      sm.currentX += (playerX - sm.currentX) * (1 - Math.exp(-10 * dt));
      sm.currentZ += (playerZ - sm.currentZ) * (1 - Math.exp(-10 * dt));
      sm.dragonGroup.position.set(sm.currentX, sm.altitude, sm.currentZ);

      // Jaws snapping violently shut
      sm.lowerJawGroup.rotation.x = Math.abs(Math.sin(elapsed * 24)) * 0.55;

      // Claws pounce downward
      sm.clawLeft.rotation.x = 0.85;
      sm.clawRight.rotation.x = 0.85;

      // Wings swept back in aggressive dive pose
      sm.wingLeft.rotation.set(-0.6, -0.4, -0.7);
      sm.wingRight.rotation.set(-0.6, 0.4, 0.7);

      // Ground shadow tight and intense
      sm.shadowMesh.visible = true;
      sm.shadowMesh.position.set(sm.currentX, SHADOW_Y, sm.currentZ);
      sm.shadowMesh.scale.set(1.1, 1.1, 1.1);
      sm.shadowMesh.material.opacity = 0.9;

      // All storm lightning arcs flare violently
      for (let i = 0; i < sm.stormArcs.length; i++) {
        const arc = sm.stormArcs[i]!;
        arc.visible = true;
        arc.position.set(
          (Math.sin(elapsed * 35 + i * 2) - 0.5) * 3.5,
          (Math.cos(elapsed * 40 + i * 3) - 0.5) * 2.2,
          -1.0 - i * 1.5,
        );
      }
    }
  }

  /**
   * Complete recursive cleanup of all geometries, materials, and textures
   * to guarantee zero memory leaks when restarting or transitioning.
   */
  dispose(): void {
    this.scene.remove(this.root);
    for (const v of this.shelterVisuals) {
      if (!v.houseGroup.parent) {
        v.group.add(v.houseGroup);
        v.group.add(v.domeGroup);
      }
      disposeGroup(v.group);
    }
    this.shelterVisuals.length = 0;
    disposeGroup(this.skyMonster.root);
    disposeGroup(this.root);
  }
}

// --- Roaming Monsters 3D Rendering ---

interface RoamingMonsterVisualEntry {
  readonly id: number;
  readonly kind: RoamingMonsterKind;
  readonly group: Group;
  readonly creatureGroup: Group;
  readonly shadowMesh: Mesh<CircleGeometry, MeshBasicMaterial>;
  readonly flipperLeft?: Mesh;
  readonly flipperRight?: Mesh;
  readonly tailMesh?: Group;
  readonly armLeft?: Mesh;
  readonly armRight?: Mesh;
  readonly bioluminescentSpots?: readonly Mesh[];
  currentX: number;
  currentZ: number;
  currentY: number;
  targetX: number;
  targetZ: number;
  heading: number;
  frozenTicks: number;
}

function createSeaBeastMesh(): {
  creatureGroup: Group;
  flipperLeft: Mesh;
  flipperRight: Mesh;
  tailMesh: Group;
  bioluminescentSpots: Mesh[];
} {
  const creatureGroup = new Group();

  const bodyMat = new MeshStandardMaterial({
    color: 0x00838f,
    emissive: 0x004d40,
    emissiveIntensity: 0.28,
    roughness: 0.32,
    metalness: 0.2,
  });

  const bellyMat = new MeshStandardMaterial({
    color: 0xb2ebf2,
    emissive: 0x80deea,
    emissiveIntensity: 0.2,
    roughness: 0.45,
  });

  const eyeWhiteMat = new MeshBasicMaterial({ color: 0xffffff });
  const eyeIrisMat = new MeshStandardMaterial({
    color: 0x00e5ff,
    emissive: 0x00e5ff,
    emissiveIntensity: 0.95,
  });
  const eyePupilMat = new MeshBasicMaterial({ color: 0x0a0a14 });

  const spotMat = new MeshStandardMaterial({
    color: 0x00ffff,
    emissive: 0x00ffff,
    emissiveIntensity: 0.95,
    roughness: 0.1,
  });

  // Plump rounded sea-turtle / drake body
  const bodyGeo = new SphereGeometry(1.2, 16, 12);
  bodyGeo.scale(1.05, 0.72, 1.45);
  const body = new Mesh(bodyGeo, bodyMat);
  body.position.y = 0.35;
  creatureGroup.add(body);

  // Soft belly
  const bellyGeo = new SphereGeometry(1.05, 14, 10);
  bellyGeo.scale(0.95, 0.32, 1.35);
  const belly = new Mesh(bellyGeo, bellyMat);
  belly.position.y = 0.08;
  creatureGroup.add(belly);

  // Cute neck & head
  const head = new Group();
  head.position.set(0, 0.55, 1.4);

  const skullGeo = new SphereGeometry(0.72, 14, 10);
  skullGeo.scale(0.92, 0.82, 1.05);
  const skull = new Mesh(skullGeo, bodyMat);
  head.add(skull);

  // Friendly rounded snout
  const snoutGeo = new RoundedBoxGeometry(0.75, 0.45, 0.7, 2, 0.1);
  const snout = new Mesh(snoutGeo, bodyMat);
  snout.position.set(0, -0.15, 0.65);
  head.add(snout);

  // Big cute eyes
  const eyeGeo = new SphereGeometry(0.22, 10, 8);
  const irisGeo = new SphereGeometry(0.15, 10, 8);
  const pupilGeo = new SphereGeometry(0.09, 8, 8);

  for (const side of [-1, 1]) {
    const eyeWhite = new Mesh(eyeGeo, eyeWhiteMat);
    eyeWhite.position.set(side * 0.46, 0.22, 0.35);

    const iris = new Mesh(irisGeo, eyeIrisMat);
    iris.position.set(side * 0.49, 0.22, 0.45);

    const pupil = new Mesh(pupilGeo, eyePupilMat);
    pupil.position.set(side * 0.51, 0.22, 0.52);

    head.add(eyeWhite, iris, pupil);

    // Cute coral horns on head
    const hornGeo = new ConeGeometry(0.12, 0.5, 6);
    const hornMat = new MeshStandardMaterial({
      color: 0x26c6da,
      emissive: 0x00bcd4,
      emissiveIntensity: 0.5,
    });
    const horn = new Mesh(hornGeo, hornMat);
    horn.position.set(side * 0.32, 0.62, -0.15);
    horn.rotation.x = -0.35;
    horn.rotation.z = -side * 0.25;
    head.add(horn);
  }
  creatureGroup.add(head);

  // Fin wings / flippers (left and right)
  const finGeo = new SphereGeometry(1.0, 10, 6);
  finGeo.scale(1.15, 0.1, 0.48);
  const finMat = new MeshStandardMaterial({
    color: 0x26c6da,
    emissive: 0x00acc1,
    emissiveIntensity: 0.35,
    roughness: 0.35,
    side: DoubleSide,
  });

  const flipperLeft = new Mesh(finGeo, finMat);
  flipperLeft.position.set(-1.15, 0.22, 0.35);
  flipperLeft.rotation.y = 0.25;
  creatureGroup.add(flipperLeft);

  const flipperRight = new Mesh(finGeo, finMat);
  flipperRight.position.set(1.15, 0.22, 0.35);
  flipperRight.rotation.y = -0.25;
  creatureGroup.add(flipperRight);

  // Bioluminescent blue spots along spine & shell
  const bioluminescentSpots: Mesh[] = [];
  const spotGeo = new SphereGeometry(0.12, 8, 8);
  const spotCoords: readonly [number, number, number][] = [
    [0, 0.95, 0.5],
    [0, 1.02, 0],
    [0, 0.95, -0.6],
    [-0.55, 0.72, 0.2],
    [0.55, 0.72, 0.2],
    [-0.55, 0.72, -0.4],
    [0.55, 0.72, -0.4],
  ];
  for (const [sx, sy, sz] of spotCoords) {
    const sp = new Mesh(spotGeo, spotMat);
    sp.position.set(sx, sy, sz);
    creatureGroup.add(sp);
    bioluminescentSpots.push(sp);
  }

  // Wagging tail with caudal fin fan
  const tailMesh = new Group();
  tailMesh.position.set(0, 0.25, -1.35);

  const tailConeGeo = new ConeGeometry(0.38, 1.3, 8);
  tailConeGeo.rotateX(-Math.PI / 2);
  const tailCone = new Mesh(tailConeGeo, bodyMat);
  tailCone.position.z = -0.65;
  tailMesh.add(tailCone);

  const tailFinGeo = new SphereGeometry(0.7, 8, 4);
  tailFinGeo.scale(0.85, 0.08, 0.55);
  const tailFin = new Mesh(tailFinGeo, finMat);
  tailFin.position.z = -1.4;
  tailMesh.add(tailFin);

  creatureGroup.add(tailMesh);

  return { creatureGroup, flipperLeft, flipperRight, tailMesh, bioluminescentSpots };
}

function createForestGolemMesh(): {
  creatureGroup: Group;
  armLeft: Mesh;
  armRight: Mesh;
} {
  const creatureGroup = new Group();

  const stoneMat = new MeshStandardMaterial({
    color: 0x4e5d4e,
    emissive: 0x2e3d2e,
    emissiveIntensity: 0.18,
    roughness: 0.85,
    metalness: 0.08,
  });

  const leafMat = new MeshStandardMaterial({
    color: 0x388e3c,
    emissive: 0x1b5e20,
    emissiveIntensity: 0.28,
    roughness: 0.65,
  });

  const eyeMat = new MeshStandardMaterial({
    color: 0xffb300,
    emissive: 0xff9100,
    emissiveIntensity: 1.0,
    roughness: 0.2,
  });

  // Sturdy mossy stone torso
  const torsoGeo = new RoundedBoxGeometry(1.6, 1.7, 1.3, 2, 0.25);
  const torso = new Mesh(torsoGeo, stoneMat);
  torso.position.y = 0.85;
  creatureGroup.add(torso);

  // Carved blocky stone head
  const headGeo = new RoundedBoxGeometry(1.05, 0.95, 0.95, 2, 0.18);
  const head = new Mesh(headGeo, stoneMat);
  head.position.set(0, 2.05, 0.15);
  creatureGroup.add(head);

  // Gentle glowing amber eyes
  const eyeGeo = new SphereGeometry(0.16, 8, 8);
  for (const side of [-1, 1]) {
    const eye = new Mesh(eyeGeo, eyeMat);
    eye.position.set(side * 0.28, 2.12, 0.68);
    creatureGroup.add(eye);
  }

  // Leafy shoulder cushions and head canopy
  const leafClusterGeo = new SphereGeometry(0.42, 8, 6);
  const leafPositions: readonly [number, number, number][] = [
    [-1.0, 1.75, 0],
    [1.0, 1.75, 0],
    [-0.35, 2.62, 0.1],
    [0.35, 2.62, 0.1],
  ];
  for (const [lx, ly, lz] of leafPositions) {
    const leaf = new Mesh(leafClusterGeo, leafMat);
    leaf.position.set(lx, ly, lz);
    creatureGroup.add(leaf);
  }

  // Blooming flowers on head
  const flowerGeo = new SphereGeometry(0.16, 6, 6);
  const pinkFlowerMat = new MeshStandardMaterial({
    color: 0xff69b4,
    emissive: 0xff4081,
    emissiveIntensity: 0.6,
  });
  const yellowFlowerMat = new MeshStandardMaterial({
    color: 0xffeb3b,
    emissive: 0xffd700,
    emissiveIntensity: 0.6,
  });
  const fl1 = new Mesh(flowerGeo, pinkFlowerMat);
  fl1.position.set(-0.25, 2.82, 0.2);
  const fl2 = new Mesh(flowerGeo, yellowFlowerMat);
  fl2.position.set(0.3, 2.84, 0.15);
  creatureGroup.add(fl1, fl2);

  // Chunky stone arms swinging gently
  const armGeo = new CylinderGeometry(0.32, 0.4, 1.4, 8);
  const armLeft = new Mesh(armGeo, stoneMat);
  armLeft.position.set(-1.18, 0.85, 0);
  creatureGroup.add(armLeft);

  const armRight = new Mesh(armGeo, stoneMat);
  armRight.position.set(1.18, 0.85, 0);
  creatureGroup.add(armRight);

  // Chunky stone feet
  const footGeo = new RoundedBoxGeometry(0.5, 0.35, 0.72, 2, 0.1);
  for (const side of [-1, 1]) {
    const foot = new Mesh(footGeo, stoneMat);
    foot.position.set(side * 0.52, -0.05, 0.1);
    creatureGroup.add(foot);
  }

  return { creatureGroup, armLeft, armRight };
}

function createCandyTrollMesh(): {
  creatureGroup: Group;
  armLeft: Mesh;
  armRight: Mesh;
} {
  const creatureGroup = new Group();

  const gummyMat = new MeshStandardMaterial({
    color: 0xff69b4,
    emissive: 0xff80ab,
    emissiveIntensity: 0.48,
    roughness: 0.15,
    metalness: 0.08,
    transparent: true,
    opacity: 0.92,
  });

  const hornMat = new MeshStandardMaterial({
    color: 0xffeb3b,
    emissive: 0xffd700,
    emissiveIntensity: 0.75,
    roughness: 0.2,
    metalness: 0.25,
  });

  const eyeWhiteMat = new MeshBasicMaterial({ color: 0xffffff });
  const eyePupilMat = new MeshBasicMaterial({ color: 0x1a0a22 });
  const cheekMat = new MeshStandardMaterial({
    color: 0xff4081,
    emissive: 0xff4081,
    emissiveIntensity: 0.65,
    roughness: 0.3,
  });

  // Plump bouncy round gummy marshmallow body
  const bodyGeo = new SphereGeometry(1.25, 16, 14);
  bodyGeo.scale(1.15, 1.05, 1.1);
  const body = new Mesh(bodyGeo, gummyMat);
  body.position.y = 0.95;
  creatureGroup.add(body);

  // Swirled unicorn candy horn on forehead
  const hornGeo = new ConeGeometry(0.28, 1.25, 12);
  hornGeo.rotateX(0.35);
  const horn = new Mesh(hornGeo, hornMat);
  horn.position.set(0, 2.15, 0.65);
  creatureGroup.add(horn);

  // Big friendly eyes
  const eyeWhiteGeo = new SphereGeometry(0.24, 10, 8);
  const eyePupilGeo = new SphereGeometry(0.12, 8, 8);
  const cheekGeo = new SphereGeometry(0.18, 8, 6);

  for (const side of [-1, 1]) {
    const ew = new Mesh(eyeWhiteGeo, eyeWhiteMat);
    ew.position.set(side * 0.42, 1.15, 1.08);

    const ep = new Mesh(eyePupilGeo, eyePupilMat);
    ep.position.set(side * 0.45, 1.15, 1.25);

    const cheek = new Mesh(cheekGeo, cheekMat);
    cheek.position.set(side * 0.65, 0.82, 0.95);

    // Cute marshmallow ear tufts
    const earGeo = new SphereGeometry(0.32, 10, 8);
    const ear = new Mesh(earGeo, gummyMat);
    ear.position.set(side * 0.75, 1.95, 0);

    creatureGroup.add(ew, ep, cheek, ear);
  }

  // Chubby gummy arms
  const armGeo = new SphereGeometry(0.35, 10, 8);
  armGeo.scale(0.65, 1.15, 0.65);

  const armLeft = new Mesh(armGeo, gummyMat);
  armLeft.position.set(-1.25, 0.85, 0);
  creatureGroup.add(armLeft);

  const armRight = new Mesh(armGeo, gummyMat);
  armRight.position.set(1.25, 0.85, 0);
  creatureGroup.add(armRight);

  // Chubby gummy feet
  const footGeo = new SphereGeometry(0.38, 10, 8);
  footGeo.scale(0.85, 0.48, 1.12);
  for (const side of [-1, 1]) {
    const foot = new Mesh(footGeo, gummyMat);
    foot.position.set(side * 0.58, -0.05, 0.15);
    creatureGroup.add(foot);
  }

  return { creatureGroup, armLeft, armRight };
}

/**
 * 3D Rendering Controller for Roaming Monsters:
 * - Renders 4–6 slow-moving roaming creatures across the arena:
 *   * 'sea_beast': Cute aquatic serpent / sea turtle drake with fin wings and bioluminescent blue spots.
 *   * 'forest_golem': Mossy stone/flower golem with leafy shoulders and gentle glowing amber eyes.
 *   * 'candy_troll': Round gummy marshmallow monster with candy horn.
 * - Low-altitude slow lumbering animation (Y: 0.8 .. 1.4), slow bobbing walk, small soft ground shadow.
 * - Syncs with state.roamingMonsters and animates smoothly at 60fps.
 */
export class RoamingMonstersView {
  private readonly root = new Group();
  private readonly entries = new Map<number, RoamingMonsterVisualEntry>();

  constructor(private readonly scene: Scene) {
    this.scene.add(this.root);
  }

  sync(state: GameState): void {
    const monsters: readonly RoamingMonster[] = state.roamingMonsters ?? [];
    const activeIds = new Set<number>();

    for (const m of monsters) {
      activeIds.add(m.id);
      let entry = this.entries.get(m.id);
      if (!entry) {
        entry = this.createEntry(m);
        this.entries.set(m.id, entry);
        this.root.add(entry.group);
      }
      entry.targetX = m.x;
      entry.targetZ = m.z;
      entry.heading = m.heading;
      entry.frozenTicks = m.frozenTicks ?? 0;
    }

    for (const [id, entry] of this.entries.entries()) {
      if (!activeIds.has(id)) {
        this.root.remove(entry.group);
        disposeGroup(entry.group);
        this.entries.delete(id);
      }
    }
  }

  private createEntry(m: RoamingMonster): RoamingMonsterVisualEntry {
    const group = new Group();
    const shadowGeo = new CircleGeometry(1.35, 20);
    const shadowMat = new MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.35,
      side: DoubleSide,
      depthWrite: false,
    });
    const shadowMesh = new Mesh(shadowGeo, shadowMat);
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = SHADOW_Y;
    group.add(shadowMesh);

    let creatureGroup: Group;
    let flipperLeft: Mesh | undefined;
    let flipperRight: Mesh | undefined;
    let tailMesh: Group | undefined;
    let armLeft: Mesh | undefined;
    let armRight: Mesh | undefined;
    let bioluminescentSpots: Mesh[] | undefined;

    switch (m.kind) {
      case 'sea_beast': {
        const res = createSeaBeastMesh();
        creatureGroup = res.creatureGroup;
        flipperLeft = res.flipperLeft;
        flipperRight = res.flipperRight;
        tailMesh = res.tailMesh;
        bioluminescentSpots = res.bioluminescentSpots;
        break;
      }
      case 'forest_golem': {
        const res = createForestGolemMesh();
        creatureGroup = res.creatureGroup;
        armLeft = res.armLeft;
        armRight = res.armRight;
        break;
      }
      case 'candy_troll': {
        const res = createCandyTrollMesh();
        creatureGroup = res.creatureGroup;
        armLeft = res.armLeft;
        armRight = res.armRight;
        break;
      }
    }

    group.add(creatureGroup);

    return {
      id: m.id,
      kind: m.kind,
      group,
      creatureGroup,
      shadowMesh,
      flipperLeft,
      flipperRight,
      tailMesh,
      armLeft,
      armRight,
      bioluminescentSpots,
      currentX: m.x,
      currentZ: m.z,
      currentY: 1.0,
      targetX: m.x,
      targetZ: m.z,
      heading: m.heading,
      frozenTicks: m.frozenTicks ?? 0,
    };
  }

  draw(elapsed: number, delta: number, _state: GameState): void {
    const dt = Math.min(Math.max(delta, 0), 0.1);

    for (const entry of this.entries.values()) {
      // Smooth position interpolation
      entry.currentX += (entry.targetX - entry.currentX) * (1 - Math.exp(-10 * dt));
      entry.currentZ += (entry.targetZ - entry.currentZ) * (1 - Math.exp(-10 * dt));

      const isFrozen = entry.frozenTicks > 0;
      const bobRate = isFrozen ? 0 : 3.2;
      const bob = Math.abs(Math.sin(elapsed * bobRate + entry.id * 1.5)) * 0.35;
      entry.currentY = 0.85 + bob;

      // Position creature group (Y: 0.85 .. 1.2, within 0.8 .. 1.4)
      entry.creatureGroup.position.set(entry.currentX, entry.currentY, entry.currentZ);

      // Facing direction
      entry.creatureGroup.rotation.y = entry.heading;

      // Bobbing waddle tilt
      entry.creatureGroup.rotation.z = isFrozen
        ? Math.sin(elapsed * 30) * 0.03
        : Math.sin(elapsed * 3.2 + entry.id) * 0.08;

      // Small soft ground shadow beneath monster on terrain
      entry.shadowMesh.position.set(entry.currentX, SHADOW_Y, entry.currentZ);
      const shadowScale = 1.0 - (entry.currentY - 0.85) * 0.3;
      entry.shadowMesh.scale.set(shadowScale, shadowScale, shadowScale);
      entry.shadowMesh.material.opacity = 0.38 - (entry.currentY - 0.85) * 0.12;

      // Creature specific animations
      if (entry.kind === 'sea_beast') {
        if (entry.flipperLeft && entry.flipperRight) {
          const flap = Math.sin(elapsed * 4.2 + entry.id) * 0.32;
          entry.flipperLeft.rotation.z = flap;
          entry.flipperRight.rotation.z = -flap;
        }
        if (entry.tailMesh) {
          entry.tailMesh.rotation.y = Math.sin(elapsed * 4.2 + entry.id) * 0.28;
        }
        if (entry.bioluminescentSpots) {
          const pulse = 0.8 + Math.sin(elapsed * 5.0 + entry.id) * 0.2;
          for (const sp of entry.bioluminescentSpots) {
            (sp.material as MeshStandardMaterial).emissiveIntensity = pulse;
          }
        }
      } else if (entry.kind === 'forest_golem') {
        if (entry.armLeft && entry.armRight) {
          const armSwing = Math.sin(elapsed * 2.6 + entry.id) * 0.36;
          entry.armLeft.rotation.x = armSwing;
          entry.armRight.rotation.x = -armSwing;
        }
      } else if (entry.kind === 'candy_troll') {
        const squish = 1.0 + Math.sin(elapsed * 6.5 + entry.id) * 0.08;
        entry.creatureGroup.scale.set(1.0 / Math.sqrt(squish), squish, 1.0 / Math.sqrt(squish));
        if (entry.armLeft && entry.armRight) {
          entry.armLeft.rotation.z = 0.25 + Math.sin(elapsed * 5.0 + entry.id) * 0.18;
          entry.armRight.rotation.z = -0.25 - Math.sin(elapsed * 5.0 + entry.id) * 0.18;
        }
      }
    }
  }

  dispose(): void {
    this.scene.remove(this.root);
    for (const entry of this.entries.values()) {
      disposeGroup(entry.group);
    }
    this.entries.clear();
    disposeGroup(this.root);
  }
}

// --- Utilities ---

function disposeGroup(group: Group): void {
  const disposedGeos = new Set<BufferGeometry>();
  const disposedMats = new Set<Material>();

  group.traverse((obj) => {
    if (obj instanceof Mesh) {
      if (obj.geometry && !disposedGeos.has(obj.geometry)) {
        disposedGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mat = obj.material;
      if (Array.isArray(mat)) {
        for (const m of mat) {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose();
          }
        }
      } else if (mat && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose();
      }
    }
  });
}
