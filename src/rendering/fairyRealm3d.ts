/**
 * Fairy Realm vistas, garden details and instanced fairy choreography. Vistas remain visible
 * at a distance while character animation and fine scenery are culled together near the realm.
 */
import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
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
  QuadraticBezierCurve3,
  RingGeometry,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type BufferGeometry,
  type Material,
  type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAIRY_REALM_CENTER, FAIRY_REALM_RADIUS } from '../core';
import type { GameState, VisualTheme } from '../core/types';

const REALM_CULL_DIST = 172;
const VISTA_CULL_DIST = 350;
const FAIRIES_PER_GARDEN = 5;
const COURTIER_FAIRY_COUNT = 6;
const TOTAL_FAIRIES = 48 + FAIRIES_PER_GARDEN * 2 + COURTIER_FAIRY_COUNT;
const MOTE_COUNT = 90;
const LANTERN_COUNT = 28;
const ARRIVAL_GATE = { x: -42, z: -22, clearance: 9 };
const ARRIVAL_YAW = Math.atan2(-ARRIVAL_GATE.x, -ARRIVAL_GATE.z);
const ARRIVAL_FORWARD_X = Math.sin(ARRIVAL_YAW);
const ARRIVAL_FORWARD_Z = Math.cos(ARRIVAL_YAW);
const LOTUS_POND = { x: -49, z: 4, clearance: 13 };
const BLOSSOM_GROVE = { x: 37, z: 35, clearance: 11 };
const SCENIC_CLEARINGS = [ARRIVAL_GATE, LOTUS_POND, BLOSSOM_GROVE];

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

const M4_A = new Matrix4();
const M4_B = new Matrix4();
const M4_ROOT = new Matrix4();
const V3_POS = new Vector3();
const V3_SCALE = new Vector3();
const EUL_A = new Euler();
const QUAT_A = new Quaternion();
const COL_BOT = new Color();
const COL_TOP = new Color();
const COL_TMP = new Color();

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

  COL_BOT.setHex(bottomHex);
  COL_TOP.setHex(topHex);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = (pos.getY(i) - minY) / spanY;
    COL_TMP.copy(COL_BOT).lerp(COL_TOP, t);
    colors[i * 3] = COL_TMP.r;
    colors[i * 3 + 1] = COL_TMP.g;
    colors[i * 3 + 2] = COL_TMP.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));

  EUL_A.set(rx, ry, rz);
  QUAT_A.setFromEuler(EUL_A);
  V3_POS.set(tx, ty, tz);
  V3_SCALE.set(sx, sy, sz);
  M4_A.compose(V3_POS, QUAT_A, V3_SCALE);
  geo.applyMatrix4(M4_A);

  if (!geo.attributes['normal']) {
    geo.computeVertexNormals();
  }
  return geo;
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged ?? new BoxGeometry(0.05, 0.05, 0.05);
}

function createWingGeometry(spanX: number, spanY: number, isUpper: boolean): BufferGeometry {
  const shape = new Shape();
  shape.moveTo(0, 0);
  if (isUpper) {
    shape.bezierCurveTo(
      spanX * 0.35,
      spanY * 0.85,
      spanX * 0.95,
      spanY * 0.95,
      spanX,
      spanY * 0.35,
    );
    shape.bezierCurveTo(spanX * 0.98, -spanY * 0.15, spanX * 0.45, -spanY * 0.25, 0, 0);
  } else {
    shape.bezierCurveTo(
      spanX * 0.45,
      spanY * 0.15,
      spanX * 0.95,
      -spanY * 0.2,
      spanX * 0.82,
      -spanY * 0.78,
    );
    shape.bezierCurveTo(spanX * 0.52, -spanY * 1.05, spanX * 0.18, -spanY * 0.65, 0, 0);
  }
  const geo = new ShapeGeometry(shape, 10);
  geo.deleteAttribute('uv');
  geo.computeVertexNormals();
  return geo;
}

type FairyRole =
  | 'spire_orbit'
  | 'ring_dance'
  | 'flower_hover'
  | 'waterfall_swoop'
  | 'garden_glide'
  | 'courtier';

interface FairyActor {
  readonly role: FairyRole;
  readonly anchorX: number;
  readonly anchorZ: number;
  readonly radiusX: number;
  readonly radiusZ: number;
  readonly baseY: number;
  readonly ampY: number;
  readonly speed: number;
  readonly phase: number;
  readonly scale: number;
  readonly dressHex: number;
  readonly hairHex: number;
  readonly wingHex: number;
}

interface WaterfallBandAnim {
  readonly mesh: Mesh;
  readonly baseY: number;
  readonly phase: number;
}

interface MoteSeed {
  readonly x: number;
  readonly z: number;
  readonly minY: number;
  readonly spanY: number;
  readonly radius: number;
  readonly speed: number;
  readonly phase: number;
  readonly scale: number;
}

interface LanternSeed {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly phase: number;
  readonly scale: number;
}

const FAIRY_DRESS_PALETTE = [
  0xff7ac8, // rose-pink
  0xc788ff, // enchanted lilac
  0x52f2ff, // crystal aqua
  0xffd85c, // champagne gold
  0x64f5b8, // fairy mint
  0xff9e7d, // sunset peach
  0xd53182, // raspberry
  0x637af5, // periwinkle
  0x298b83, // jade
] as const;

const FAIRY_HAIR_PALETTE = [
  0xffd166, // honey-blonde
  0xff9ec7, // sakura-pink
  0xd8b4fe, // lavender-silk
  0x90f1ef, // mermaid-aqua
  0xffe5b4, // sunlit cream
  0xf4a261, // warm amber
  0x562c29, // chestnut
  0x473e70, // indigo
  0xa34637, // copper
] as const;

const FAIRY_WING_PALETTE = [0xffccf9, 0xe2c6ff, 0xaefaff, 0xfff3b8, 0xb8ffe6, 0xffd8c8] as const;
const FAIRY_SKIN_TINTS = [0xffffff, 0xffe3cf, 0xe0baab, 0xc38d71, 0x9f6e61] as const;

const RAINBOW_HEXES = [
  0xff5ca8, 0xff9a52, 0xffe466, 0x64f5b0, 0x52e8ff, 0x8a9eff, 0xd888ff,
] as const;

export class FairyRealm3DView {
  private readonly root = new Group();
  private readonly vistaGroup = new Group();
  private readonly detailGroup = new Group();
  private readonly fairiesGroup = new Group();

  private builtWorldRadius = -1;
  private moteMat: MeshBasicMaterial | null = null;
  private readonly scenicTime = { value: 0 };

  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly instancedMeshes: InstancedMesh[] = [];

  private readonly actors: FairyActor[] = [];
  private readonly waterfallBands: WaterfallBandAnim[] = [];
  private readonly moteSeeds: MoteSeed[] = [];
  private readonly lanternSeeds: LanternSeed[] = [];

  private skinBodyInst: InstancedMesh | null = null;
  private wavingArmInst: InstancedMesh | null = null;
  private dressSkirtInst: InstancedMesh | null = null;
  private hairCrownInst: InstancedMesh | null = null;
  private faceFeaturesInst: InstancedMesh | null = null;
  private wingULInst: InstancedMesh | null = null;
  private wingURInst: InstancedMesh | null = null;
  private wingLLInst: InstancedMesh | null = null;
  private wingLRInst: InstancedMesh | null = null;
  private auraGlowInst: InstancedMesh | null = null;
  private lanternInst: InstancedMesh | null = null;
  private moteInst: InstancedMesh | null = null;

  constructor(
    private readonly scene: Scene,
    initialWorldRadius = 280,
  ) {
    this.root.name = 'fairyRealm3D';
    this.root.add(this.vistaGroup, this.detailGroup, this.fairiesGroup);
    this.scene.add(this.root);
    this.rebuildRealm(initialWorldRadius);
  }

  setTheme(theme: VisualTheme): void {
    if (this.moteMat) {
      this.moteMat.opacity =
        theme === 'crystal_garden' || theme === 'starlight_galaxy' ? 0.96 : 0.86;
    }
  }

  sync(state: GameState): void {
    const r = state.config.worldRadius;
    if (r !== this.builtWorldRadius) {
      this.rebuildRealm(r);
    }
  }

  draw(elapsed: number, _delta: number, state: GameState, cameraFocus: Vector3): void {
    if (state.castleInterior !== null) {
      this.root.visible = false;
      return;
    }

    const scale = this.builtWorldRadius / 280;
    const cx = FAIRY_REALM_CENTER.x * scale;
    const cz = FAIRY_REALM_CENTER.z * scale;
    const dist = Math.hypot(cameraFocus.x - cx, cameraFocus.z - cz);

    if (dist > VISTA_CULL_DIST) {
      this.root.visible = false;
      return;
    }
    this.root.visible = true;
    this.scenicTime.value = elapsed;

    if (dist > REALM_CULL_DIST) {
      this.detailGroup.visible = false;
      this.fairiesGroup.visible = false;
      return;
    }

    this.detailGroup.visible = true;
    this.fairiesGroup.visible = true;

    // 1. Animate cascading Rainbow Waterfall ribbons
    for (let i = 0; i < this.waterfallBands.length; i++) {
      const wb = this.waterfallBands[i]!;
      const pulse = 0.88 + 0.16 * Math.sin(elapsed * 4.6 + wb.phase);
      wb.mesh.scale.set(1, 0.96 + 0.06 * Math.sin(elapsed * 3.8 + wb.phase), pulse);
      wb.mesh.position.y = wb.baseY + Math.sin(elapsed * 5.2 + wb.phase) * 0.22;
    }

    // 2. Animate 28 Floating Blossom Lanterns
    if (this.lanternInst) {
      for (let i = 0; i < this.lanternSeeds.length; i++) {
        const ls = this.lanternSeeds[i]!;
        const bobY = ls.y + Math.sin(elapsed * 1.45 + ls.phase) * 0.55;
        const swayX = ls.x + Math.cos(elapsed * 0.85 + ls.phase) * 0.35;
        const swayZ = ls.z + Math.sin(elapsed * 0.92 + ls.phase) * 0.35;
        V3_POS.set(swayX, bobY, swayZ);
        EUL_A.set(0, elapsed * 0.6 + ls.phase, Math.sin(elapsed * 1.6 + ls.phase) * 0.08);
        QUAT_A.setFromEuler(EUL_A);
        V3_SCALE.setScalar(ls.scale);
        M4_A.compose(V3_POS, QUAT_A, V3_SCALE);
        this.lanternInst.setMatrixAt(i, M4_A);
      }
      this.lanternInst.instanceMatrix.needsUpdate = true;
    }

    // 3. Animate 90 Drifting Petal & Pixie Sparkle Motes
    if (this.moteInst) {
      for (let i = 0; i < this.moteSeeds.length; i++) {
        const ms = this.moteSeeds[i]!;
        const t = (elapsed * ms.speed + ms.phase) % 1;
        const a = ms.phase * Math.PI * 2 + elapsed * 0.75 + t * 2.8;
        const y = ms.minY + (i % 2 === 0 ? t : 1 - t) * ms.spanY;
        const s = ms.scale * (0.72 + 0.38 * Math.sin(elapsed * 4.2 + ms.phase * 6.0));
        V3_POS.set(ms.x + Math.cos(a) * ms.radius, y, ms.z + Math.sin(a) * ms.radius);
        EUL_A.set(elapsed * 2.1 + ms.phase, a * 1.6, 0);
        QUAT_A.setFromEuler(EUL_A);
        V3_SCALE.setScalar(s);
        M4_A.compose(V3_POS, QUAT_A, V3_SCALE);
        this.moteInst.setMatrixAt(i, M4_A);
      }
      this.moteInst.instanceMatrix.needsUpdate = true;
    }

    this.updateFairies(elapsed);
  }

  dispose(): void {
    this.clearRealm();
    this.scene.remove(this.root);
  }

  // ---------------------------------------------------------------------------
  // Realm Builder
  // ---------------------------------------------------------------------------

  private clearRealm(): void {
    this.vistaGroup.clear();
    this.detailGroup.clear();
    this.fairiesGroup.clear();
    for (const im of this.instancedMeshes) {
      im.dispose();
    }
    for (const g of this.geometries) {
      g.dispose();
    }
    for (const m of this.materials) {
      m.dispose();
    }
    this.instancedMeshes.length = 0;
    this.geometries.length = 0;
    this.materials.length = 0;
    this.actors.length = 0;
    this.waterfallBands.length = 0;
    this.moteSeeds.length = 0;
    this.lanternSeeds.length = 0;
    this.skinBodyInst = null;
    this.wavingArmInst = null;
    this.dressSkirtInst = null;
    this.hairCrownInst = null;
    this.faceFeaturesInst = null;
    this.wingULInst = null;
    this.wingURInst = null;
    this.wingLLInst = null;
    this.wingLRInst = null;
    this.auraGlowInst = null;
    this.lanternInst = null;
    this.moteInst = null;
    this.moteMat = null;
  }

  private rebuildRealm(worldRadius: number): void {
    this.clearRealm();
    this.builtWorldRadius = worldRadius;

    const rng = createSeededRng(0xfa179ea1);
    const scale = worldRadius / 280;
    const cx = FAIRY_REALM_CENTER.x * scale;
    const cz = FAIRY_REALM_CENTER.z * scale;
    const R = FAIRY_REALM_RADIUS * scale;

    const solidMat = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.36,
      metalness: 0.18,
    });
    const glowMat = new MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    });
    const groundTintMat = new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.36,
      side: DoubleSide,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.materials.push(solidMat, glowMat, groundTintMat);

    const vistaSolidParts: BufferGeometry[] = [];
    const vistaGlowParts: BufferGeometry[] = [];
    const detailSolidParts: BufferGeometry[] = [];
    const detailGlowParts: BufferGeometry[] = [];
    const groundParts: BufferGeometry[] = [];

    // 1. Soft Pink-Lilac Iridescent Ground Aura Rings (outside palace footprint r = 22.5..68)
    groundParts.push(
      bakePart(
        new RingGeometry(22.2 * scale, 42 * scale, 56),
        0xffaee8,
        0xdcb8ff,
        cx,
        -0.45,
        cz,
        -Math.PI / 2,
      ),
      bakePart(
        new RingGeometry(42 * scale, R - 2 * scale, 64),
        0xdcb8ff,
        0xffccf5,
        cx,
        -0.455,
        cz,
        -Math.PI / 2,
      ),
    );

    // 2. Sacred Moonstone Fairy Ring at (cx - 26, cz + 24) — 12 Runed Standing Moonstones!
    const ringX = cx - 26 * scale;
    const ringZ = cz + 24 * scale;
    const ringR = 10.2 * scale;
    groundParts.push(
      bakePart(
        new RingGeometry(ringR * 0.58, ringR * 1.06, 40),
        0x7ef8ff,
        0xff9cf5,
        ringX,
        -0.44,
        ringZ,
        -Math.PI / 2,
      ),
    );
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const mx = ringX + Math.cos(a) * ringR;
      const mz = ringZ + Math.sin(a) * ringR;
      const h = (3.8 + (i % 3) * 0.65) * scale;
      detailSolidParts.push(
        bakePart(
          new CylinderGeometry(0.55 * scale, 0.78 * scale, 0.5 * scale, 7),
          0xd8c8f0,
          0xffffff,
          mx,
          -0.25,
          mz,
        ),
        bakePart(
          new BoxGeometry(0.82 * scale, h, 0.54 * scale),
          0xc8b6ff,
          0xf8f0ff,
          mx,
          h * 0.5 - 0.2,
          mz,
          0,
          -a,
          0,
        ),
      );
      detailGlowParts.push(
        bakePart(
          new OctahedronGeometry(0.42 * scale, 0),
          i % 2 === 0 ? 0x72f6ff : 0xff9cf5,
          0xffffff,
          mx,
          h + 0.35 * scale,
          mz,
        ),
        // Mini glowing toadstool between standing moonstones
        bakePart(
          new SphereGeometry(0.38 * scale, 8, 6, 0, Math.PI * 2, 0, Math.PI * 0.55),
          RAINBOW_HEXES[i % RAINBOW_HEXES.length]!,
          0xffffff,
          ringX + Math.cos(a + Math.PI / 12) * (ringR * 0.92),
          0.12,
          ringZ + Math.sin(a + Math.PI / 12) * (ringR * 0.92),
        ),
      );
    }

    // 3. Three Towering Crystal Cliffs & 7-Hue Animated Rainbow Waterfalls at Realm Rim!
    const cliffAngles = [-Math.PI * 0.72, -Math.PI * 0.5, -Math.PI * 0.28] as const;
    const waterfallCenters: { x: number; z: number; yaw: number; height: number }[] = [];
    for (let ci = 0; ci < cliffAngles.length; ci++) {
      const ang = cliffAngles[ci]!;
      const distRim = R - 9.5 * scale;
      const wx = cx + Math.cos(ang) * distRim;
      const wz = cz + Math.sin(ang) * distRim;
      const yaw = Math.atan2(cx - wx, cz - wz);
      const cliffH = (ci === 1 ? 26 : 21) * scale;
      waterfallCenters.push({ x: wx, z: wz, yaw, height: cliffH });

      // Faceted rose-quartz & amethyst cliff spires
      for (let s = -2; s <= 2; s++) {
        const lat = s * 3.1 * scale;
        const ox = wx + Math.cos(yaw) * lat - Math.sin(yaw) * Math.abs(s) * 0.8;
        const oz = wz - Math.sin(yaw) * lat - Math.cos(yaw) * Math.abs(s) * 0.8;
        const sh = cliffH * (1.06 - Math.abs(s) * 0.14);
        vistaSolidParts.push(
          bakePart(
            new ConeGeometry((3.2 - Math.abs(s) * 0.28) * scale, sh, 6),
            0x9d6bd8,
            0xffccf2,
            ox,
            sh * 0.5 - 0.5,
            oz,
            0,
            yaw + s * 0.25,
            0,
          ),
        );
      }
      // Churning pearlescent rainbow splash pool at cliff foot
      const poolX = wx + Math.sin(yaw) * 3.2 * scale;
      const poolZ = wz + Math.cos(yaw) * 3.2 * scale;
      groundParts.push(
        bakePart(
          new RingGeometry(0.5, 6.8 * scale, 28),
          0x7ef8ff,
          0xffb8f6,
          poolX,
          -0.42,
          poolZ,
          -Math.PI / 2,
        ),
      );
      vistaGlowParts.push(
        bakePart(
          new TorusGeometry(4.8 * scale, 0.28 * scale, 6, 24),
          0xffffff,
          0x9efaff,
          poolX,
          -0.25,
          poolZ,
          Math.PI / 2,
        ),
      );

      // 7-band cascading animated Rainbow Waterfall curtain!
      const wfGroup = new Group();
      wfGroup.position.set(wx + Math.sin(yaw) * 1.9 * scale, 0, wz + Math.cos(yaw) * 1.9 * scale);
      wfGroup.rotation.y = yaw;
      this.vistaGroup.add(wfGroup);

      const bandGeo = new PlaneGeometry(0.82 * scale, cliffH * 0.88);
      this.geometries.push(bandGeo);
      for (let b = 0; b < RAINBOW_HEXES.length; b++) {
        const bandMat = new MeshBasicMaterial({
          color: RAINBOW_HEXES[b]!,
          transparent: true,
          opacity: 0.78,
          side: DoubleSide,
          blending: AdditiveBlending,
          depthWrite: false,
        });
        this.materials.push(bandMat);
        const bm = new Mesh(bandGeo, bandMat);
        const baseY = cliffH * 0.44 - 0.2;
        bm.position.set((b - 3) * 0.76 * scale, baseY, 0.25);
        bm.rotation.x = -0.14;
        wfGroup.add(bm);
        this.waterfallBands.push({ mesh: bm, baseY, phase: ci * 1.7 + b * 0.45 });
      }
    }

    // 4. Four Arched Rainbow/Crystal Bridges around the palace gardens (r = 31u)
    const bridgeAngles = [0.22, Math.PI * 0.78, -Math.PI * 0.85, -0.15] as const;
    for (let bi = 0; bi < bridgeAngles.length; bi++) {
      const ba = bridgeAngles[bi]!;
      const br = 31.5 * scale;
      const bx = cx + Math.cos(ba) * br;
      const bz = cz + Math.sin(ba) * br;
      const byaw = -ba + Math.PI * 0.5;
      detailSolidParts.push(
        bakePart(
          new TorusGeometry(4.2 * scale, 0.45 * scale, 8, 22, Math.PI * 0.72),
          0xffe6f7,
          0xffd166,
          bx,
          -0.6,
          bz,
          0,
          byaw,
          Math.PI * 0.14,
        ),
      );
      for (const side of [-1, 1] as const) {
        detailGlowParts.push(
          bakePart(
            new TorusGeometry(4.45 * scale, 0.1 * scale, 6, 22, Math.PI * 0.72),
            side < 0 ? 0xff7ac8 : 0x64f5ff,
            0xffe875,
            bx + Math.sin(byaw) * side * 1.3 * scale,
            0.35 * scale,
            bz + Math.cos(byaw) * side * 1.3 * scale,
            0,
            byaw,
            Math.PI * 0.14,
          ),
        );
      }
    }

    // 5. Giant Glowing Bell-Flowers, Crystal Star-Lilies & 4 Luminous Mushroom Rings (r = 24..60)
    const flowerAnchors: { x: number; z: number; h: number }[] = [];
    let flowerPlaced = 0;
    let attempts = 0;
    while (flowerPlaced < 36 && attempts < 400) {
      attempts++;
      const a = rng.next() * Math.PI * 2;
      const distR = (24.5 + rng.next() * 34) * scale;
      const fx = cx + Math.cos(a) * distR;
      const fz = cz + Math.sin(a) * distR;
      // Keep southern palace gate welcome corridor & Moonstone Ring clear!
      if (Math.abs(fx - cx) < 13 * scale && fz > cz + 14 * scale && fz < cz + 34 * scale) continue;
      if (Math.hypot(fx - ringX, fz - ringZ) < 13.5 * scale) continue;
      if (this.isScenicClearing((fx - cx) / scale, (fz - cz) / scale)) continue;

      const h = (4.2 + rng.next() * 3.4) * scale;
      const col = FAIRY_DRESS_PALETTE[flowerPlaced % FAIRY_DRESS_PALETTE.length]!;
      const tiltYaw = rng.next() * Math.PI * 2;
      const droopX = Math.cos(tiltYaw) * 0.95 * scale;
      const droopZ = Math.sin(tiltYaw) * 0.95 * scale;

      detailSolidParts.push(
        bakePart(
          new CylinderGeometry(0.11 * scale, 0.22 * scale, h, 7),
          0x2ec47a,
          0x7ef8b8,
          fx,
          h * 0.5 - 0.45,
          fz,
        ),
        bakePart(new ConeGeometry(0.95 * scale, 0.35 * scale, 7), 0x3bd686, 0x9ef8c8, fx, 0.05, fz),
      );
      detailGlowParts.push(
        // Drooping translucent bell-flower blossom + glowing inner stamen pearl!
        bakePart(
          new ConeGeometry(1.18 * scale, 1.65 * scale, 10),
          col,
          0xffffff,
          fx + droopX,
          h - 0.35 * scale,
          fz + droopZ,
          Math.PI + Math.sin(tiltYaw) * 0.28,
          0,
          -Math.cos(tiltYaw) * 0.28,
        ),
        bakePart(
          new SphereGeometry(0.32 * scale, 8, 8),
          0xffe875,
          0xffffff,
          fx + droopX,
          h - 1.05 * scale,
          fz + droopZ,
        ),
      );
      flowerAnchors.push({ x: fx + droopX, z: fz + droopZ, h });
      flowerPlaced++;
    }

    // 18 Giant Open Crystal Star-Lilies
    for (let li = 0; li < 18; li++) {
      const a = (li / 18) * Math.PI * 2 + 0.19;
      const lr = (26 + (li % 3) * 11.5) * scale;
      const lx = cx + Math.cos(a) * lr;
      const lz = cz + Math.sin(a) * lr;
      if (Math.hypot(lx - ringX, lz - ringZ) < 13 * scale) continue;
      if (Math.abs(lx - cx) < 12 * scale && lz > cz + 14 * scale && lz < cz + 30 * scale) continue;
      if (this.isScenicClearing((lx - cx) / scale, (lz - cz) / scale)) continue;
      const petalCol = FAIRY_DRESS_PALETTE[(li + 2) % FAIRY_DRESS_PALETTE.length]!;
      detailSolidParts.push(
        bakePart(
          new CylinderGeometry(1.65 * scale, 1.85 * scale, 0.14 * scale, 12),
          0x48d694,
          0x8ef8c4,
          lx,
          -0.38,
          lz,
        ),
      );
      for (let p = 0; p < 6; p++) {
        const pa = (p / 6) * Math.PI * 2;
        detailGlowParts.push(
          bakePart(
            new ConeGeometry(0.46 * scale, 1.45 * scale, 5),
            petalCol,
            0xffffff,
            lx + Math.cos(pa) * 0.72 * scale,
            0.05,
            lz + Math.sin(pa) * 0.72 * scale,
            Math.PI * 0.38,
            -pa + Math.PI * 0.5,
            0,
          ),
        );
      }
      detailGlowParts.push(
        bakePart(new SphereGeometry(0.36 * scale, 8, 8), 0xffe46b, 0xffffff, lx, 0.22, lz),
      );
    }

    // 4 Luminous Fairy Mushroom Rings
    const mushRingOffsets: readonly [number, number][] = [
      [26, 22],
      [38, -16],
      [-25, -28],
      [4, 44],
    ];
    for (let mr = 0; mr < mushRingOffsets.length; mr++) {
      const [ox, oz] = mushRingOffsets[mr]!;
      const mcx = cx + ox * scale;
      const mcz = cz + oz * scale;
      const mRad = 5.4 * scale;
      for (let k = 0; k < 9; k++) {
        const ka = (k / 9) * Math.PI * 2;
        const mx = mcx + Math.cos(ka) * mRad;
        const mz = mcz + Math.sin(ka) * mRad;
        const mh = (1.1 + (k % 3) * 0.45) * scale;
        const capCol = RAINBOW_HEXES[(mr * 2 + k) % RAINBOW_HEXES.length]!;
        detailSolidParts.push(
          bakePart(
            new CylinderGeometry(0.16 * scale, 0.24 * scale, mh, 7),
            0xfff5eb,
            0xffe6fa,
            mx,
            mh * 0.5 - 0.45,
            mz,
          ),
        );
        detailGlowParts.push(
          bakePart(
            new SphereGeometry(0.68 * scale, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.54),
            capCol,
            0xffffff,
            mx,
            mh - 0.42,
            mz,
          ),
        );
      }
    }

    this.buildArrivalGate(cx, cz, scale, vistaSolidParts, vistaGlowParts, detailSolidParts);
    this.buildLotusPond(cx, cz, scale, detailSolidParts, detailGlowParts);
    this.buildBlossomGrove(cx, cz, scale, vistaSolidParts, detailGlowParts);

    // Merge static realm batches for minimal draw calls
    if (groundParts.length > 0) {
      const gGeo = mergeParts(groundParts);
      this.geometries.push(gGeo);
      this.vistaGroup.add(new Mesh(gGeo, groundTintMat));
    }
    if (vistaSolidParts.length > 0) {
      const vsGeo = mergeParts(vistaSolidParts);
      this.geometries.push(vsGeo);
      const m = new Mesh(vsGeo, solidMat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.vistaGroup.add(m);
    }
    if (vistaGlowParts.length > 0) {
      const vgGeo = mergeParts(vistaGlowParts);
      this.geometries.push(vgGeo);
      this.vistaGroup.add(new Mesh(vgGeo, glowMat));
    }
    if (detailSolidParts.length > 0) {
      const dsGeo = mergeParts(detailSolidParts);
      this.geometries.push(dsGeo);
      const m = new Mesh(dsGeo, solidMat);
      m.castShadow = true;
      m.receiveShadow = true;
      this.detailGroup.add(m);
    }
    if (detailGlowParts.length > 0) {
      const dgGeo = mergeParts(detailGlowParts);
      this.geometries.push(dgGeo);
      this.detailGroup.add(new Mesh(dgGeo, glowMat));
    }

    // 6. Build 28 Floating Blossom Lanterns & 90 Drifting Petal/Sparkle Motes
    const lanternGeo = mergeParts([
      bakePart(new CylinderGeometry(0.28, 0.2, 0.52, 8), 0xffcf70, 0xfff4cc, 0, 0, 0),
      bakePart(new SphereGeometry(0.26, 8, 8), 0xff88e8, 0xffffff, 0, 0.02, 0),
      bakePart(new ConeGeometry(0.42, 0.25, 8), 0xff6ec7, 0xffe066, 0, 0.34, 0),
    ]);
    this.geometries.push(lanternGeo);
    this.lanternInst = new InstancedMesh(lanternGeo, glowMat, LANTERN_COUNT);
    this.lanternInst.instanceMatrix.setUsage(DynamicDrawUsage);
    this.lanternInst.frustumCulled = false;
    this.instancedMeshes.push(this.lanternInst);
    this.detailGroup.add(this.lanternInst);

    for (let i = 0; i < LANTERN_COUNT; i++) {
      const a = (i / LANTERN_COUNT) * Math.PI * 2 + rng.next() * 0.2;
      const lr = (22 + rng.next() * 38) * scale;
      this.lanternSeeds.push({
        x: cx + Math.cos(a) * lr,
        y: 3.4 + rng.next() * 7.5,
        z: cz + Math.sin(a) * lr,
        phase: rng.next() * Math.PI * 2,
        scale: (0.85 + rng.next() * 0.45) * scale,
      });
    }
    for (let i = 0; i < 6; i++) {
      const seed = this.lanternSeeds[i]!;
      const a = (i * Math.PI) / 3;
      this.lanternSeeds[i] = {
        ...seed,
        x: cx + (BLOSSOM_GROVE.x + Math.cos(a) * 6.8) * scale,
        y: (3.2 + (i % 3) * 0.8) * scale,
        z: cz + (BLOSSOM_GROVE.z + Math.sin(a) * 6.8) * scale,
      };
    }

    const moteGeo = new OctahedronGeometry(0.22, 0);
    const moteMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.88,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.moteMat = moteMat;
    this.geometries.push(moteGeo);
    this.materials.push(moteMat);
    this.moteInst = new InstancedMesh(moteGeo, moteMat, MOTE_COUNT);
    this.moteInst.instanceMatrix.setUsage(DynamicDrawUsage);
    this.moteInst.frustumCulled = false;
    for (let i = 0; i < MOTE_COUNT; i++) {
      COL_TMP.setHex(RAINBOW_HEXES[i % RAINBOW_HEXES.length]!);
      this.moteInst.setColorAt(i, COL_TMP);
      const a = rng.next() * Math.PI * 2;
      const mr = (12 + rng.next() * 52) * scale;
      this.moteSeeds.push({
        x: cx + Math.cos(a) * mr,
        z: cz + Math.sin(a) * mr,
        minY: 0.6,
        spanY: 12 + rng.next() * 12,
        radius: 1.2 + rng.next() * 3.4,
        speed: 0.08 + rng.next() * 0.09,
        phase: rng.next(),
        scale: 0.65 + rng.next() * 0.75,
      });
    }
    if (this.moteInst.instanceColor) this.moteInst.instanceColor.needsUpdate = true;
    this.instancedMeshes.push(this.moteInst);
    this.detailGroup.add(this.moteInst);

    this.buildFairyInstancedMeshes();
    this.seedFairyChoreography(
      cx,
      cz,
      ringX,
      ringZ,
      ringR,
      scale,
      flowerAnchors,
      waterfallCenters,
      rng,
    );
  }

  private isScenicClearing(x: number, z: number): boolean {
    const alongArrival = -(x * ARRIVAL_FORWARD_X + z * ARRIVAL_FORWARD_Z);
    const acrossArrival = x * ARRIVAL_FORWARD_Z - z * ARRIVAL_FORWARD_X;
    if (alongArrival > 29 && alongArrival < 64 && Math.abs(acrossArrival) < 2.85) return true;
    return SCENIC_CLEARINGS.some(
      (clearing) => Math.hypot(x - clearing.x, z - clearing.z) < clearing.clearance,
    );
  }

  private buildArrivalGate(
    cx: number,
    cz: number,
    scale: number,
    vista: BufferGeometry[],
    glow: BufferGeometry[],
    detail: BufferGeometry[],
  ): void {
    const x = cx + ARRIVAL_GATE.x * scale;
    const z = cz + ARRIVAL_GATE.z * scale;
    const yaw = ARRIVAL_YAW;
    const acrossX = ARRIVAL_FORWARD_Z;
    const acrossZ = -ARRIVAL_FORWARD_X;
    const width = 4.4 * scale;

    for (const side of [-1, 1]) {
      const px = x + side * width * acrossX;
      const pz = z + side * width * acrossZ;
      vista.push(
        bakePart(
          new CylinderGeometry(0.76, 1.0, 0.66, 8),
          0x8b70bb,
          0xffe5ef,
          px,
          -0.16,
          pz,
          0,
          yaw,
          0,
          scale,
          scale,
          scale,
        ),
        bakePart(
          new CylinderGeometry(0.42, 0.65, 4.4, 8),
          0xae8cca,
          0xffe9ed,
          px,
          2.0 * scale,
          pz,
          0,
          yaw,
          0,
          scale,
          scale,
          scale,
        ),
        bakePart(
          new CylinderGeometry(0.62, 0.45, 0.35, 8),
          0xd78c89,
          0xffe5a9,
          px,
          4.2 * scale,
          pz,
          0,
          yaw,
          0,
          scale,
          scale,
          scale,
        ),
      );
      glow.push(
        bakePart(new OctahedronGeometry(0.42 * scale), 0x9ae9dd, 0xfff0bc, px, 4.7 * scale, pz),
      );
      for (let bloom = 0; bloom < 7; bloom++) {
        const spiral = bloom * 0.88 + side;
        const bx = px + Math.cos(spiral) * 0.51 * scale;
        const bz = pz + Math.sin(spiral) * 0.51 * scale;
        const by = (0.62 + bloom * 0.47) * scale;
        detail.push(
          bakePart(
            new SphereGeometry(0.31 * scale, 7, 5),
            0x3b826a,
            0x8ac79f,
            bx,
            by - 0.13 * scale,
            bz,
            0,
            spiral,
            side * 0.42,
            0.7,
            1.26,
            0.44,
          ),
          bakePart(
            new IcosahedronGeometry(0.24 * scale),
            bloom % 2 ? 0xaa65a2 : 0xe579a8,
            0xffcfdb,
            bx,
            by + 0.09 * scale,
            bz,
          ),
        );
      }
    }

    vista.push(
      bakePart(
        new TorusGeometry(width, 0.25 * scale, 8, 36, Math.PI),
        0xc690c8,
        0xffecd8,
        x,
        4.0 * scale,
        z,
        0,
        yaw,
      ),
      bakePart(
        new TorusGeometry(width - 0.48 * scale, 0.1 * scale, 6, 36, Math.PI),
        0xac75a2,
        0xffddb2,
        x,
        3.92 * scale,
        z,
        0,
        yaw,
      ),
    );
    for (let petal = -2; petal <= 2; petal++) {
      const side = petal * 0.38 * scale;
      glow.push(
        bakePart(
          new OctahedronGeometry(0.55 * scale),
          petal % 2 === 0 ? 0xe8a2ee : 0x91e3e0,
          0xffedd0,
          x + side * acrossX,
          (9.0 - 0.24 * Math.abs(petal)) * scale,
          z + side * acrossZ,
          0,
          yaw,
          -petal * 0.43,
          0.72,
          1.39,
          0.46,
        ),
      );
    }

    for (let i = -6; i <= 7; i++) {
      const offset = i * 2.3 * scale;
      const sway = Math.sin(i * 0.54) * 0.52 * scale;
      detail.push(
        bakePart(
          new CylinderGeometry(1.52, 1.62, 0.22, 6),
          0xa782c3,
          i % 3 === 0 ? 0xddf7f6 : 0xffe5ef,
          x + offset * ARRIVAL_FORWARD_X + sway * acrossX,
          -0.32,
          z + offset * ARRIVAL_FORWARD_Z + sway * acrossZ,
          0,
          yaw + i * 0.12,
          0,
          scale,
          scale,
          scale * 0.76,
        ),
      );
    }
  }

  private buildLotusPond(
    cx: number,
    cz: number,
    scale: number,
    solid: BufferGeometry[],
    glow: BufferGeometry[],
  ): void {
    const x = cx + LOTUS_POND.x * scale;
    const z = cz + LOTUS_POND.z * scale;
    const rx = 10.7 * scale;
    const rz = 7.4 * scale;
    const waterGeometry = new CircleGeometry(1, 56);
    const waterMaterial = new ShaderMaterial({
      fog: true,
      uniforms: { ...UniformsUtils.clone(UniformsLib.fog), pondTime: this.scenicTime },
      vertexShader: `
        varying vec2 pondPos;
        #include <fog_pars_vertex>
        void main() {
          pondPos = position.xy;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform float pondTime;
        varying vec2 pondPos;
        #include <fog_pars_fragment>
        float ripple(vec2 p, vec2 center, float phase) {
          float r = length((p - center) * vec2(1.45, 1.0));
          float ring = abs(r - fract(pondTime * 0.24 + phase) * 0.62);
          return (1.0 - smoothstep(0.003, 0.026, ring)) * (1.0 - smoothstep(0.22, 0.62, r));
        }
        void main() {
          float r = length(pondPos);
          float flow = 0.5 + 0.5 * sin(16.0 * pondPos.y + 4.0 * sin(6.0 * pondPos.x - pondTime * 0.7));
          vec3 water = mix(vec3(0.026, 0.16, 0.27), vec3(0.18, 0.68, 0.57), smoothstep(0.0, 1.0, r));
          water += pow(flow, 7.0) * vec3(0.04, 0.12, 0.12);
          water += (ripple(pondPos, vec2(-0.26, 0.12), 0.2) + ripple(pondPos, vec2(0.39, -0.28), 0.72)) * vec3(0.18, 0.42, 0.38);
          water += smoothstep(0.91, 0.99, r) * vec3(0.08, 0.25, 0.18);
          gl_FragColor = vec4(water, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
    const surface = new Mesh(waterGeometry, waterMaterial);
    surface.name = 'fairyLotusPond';
    surface.position.set(x, -0.37, z);
    surface.rotation.x = -Math.PI / 2;
    surface.scale.set(rx, rz, 1);
    this.vistaGroup.add(surface);
    this.geometries.push(waterGeometry);
    this.materials.push(waterMaterial);

    solid.push(
      bakePart(
        new RingGeometry(0.97, 1.15, 56),
        0xa183bd,
        0xf0c9d9,
        x,
        -0.32,
        z,
        -Math.PI / 2,
        0,
        0,
        rx,
        rz,
        1,
      ),
    );
    for (let i = 0; i < 14; i++) {
      const a = (i * Math.PI * 2) / 14;
      const px = x + Math.cos(a) * rx * 1.04;
      const pz = z + Math.sin(a) * rz * 1.04;
      solid.push(
        bakePart(
          new IcosahedronGeometry(scale * (0.83 + 0.2 * Math.cos(i * 1.63)), 0),
          0x9278b8,
          0xfce2eb,
          px,
          -0.24,
          pz,
          0,
          i,
          0,
          1.5,
          0.55,
          0.92,
        ),
      );
    }

    const lilyOffsets = [
      [-0.62, 0.18],
      [-0.29, -0.12],
      [0.33, 0.22],
      [0.6, -0.18],
      [0.22, -0.65],
      [-0.54, 0.51],
    ] as const;
    for (let i = 0; i < lilyOffsets.length; i++) {
      const [ox, oz] = lilyOffsets[i]!;
      const px = x + ox * rx;
      const pz = z + oz * rz;
      solid.push(
        bakePart(
          new CylinderGeometry(
            0.92 * scale,
            0.88 * scale,
            0.08 * scale,
            12,
            1,
            false,
            0.2 * i,
            Math.PI * 1.8,
          ),
          0x18726d,
          0x79d99b,
          px,
          -0.28,
          pz,
        ),
      );
      for (let petal = 0; petal < 7; petal++) {
        const a = (petal * Math.PI * 2) / 7;
        solid.push(
          bakePart(
            new SphereGeometry(0.41 * scale, 8, 5),
            i % 2 ? 0xa354ba : 0xd5539b,
            0xffddeb,
            px + Math.sin(a) * 0.34 * scale,
            -0.08,
            pz + Math.cos(a) * 0.34 * scale,
            -0.23,
            a,
            0,
            0.56,
            0.42,
            1.25,
          ),
        );
      }
      glow.push(bakePart(new SphereGeometry(0.2 * scale, 7, 5), 0xf6a64f, 0xffedb0, px, 0.06, pz));
    }
  }

  private buildBlossomGrove(
    cx: number,
    cz: number,
    scale: number,
    solid: BufferGeometry[],
    glow: BufferGeometry[],
  ): void {
    const x = cx + BLOSSOM_GROVE.x * scale;
    const z = cz + BLOSSOM_GROVE.z * scale;
    const crowns = [
      { x: -4.8, y: 8.8, z: -0.6, size: 2.75, color: 0xc061a3 },
      { x: 3.4, y: 9.5, z: -1.4, size: 3.05, color: 0xd56ba1 },
      { x: 1.5, y: 8.3, z: 4.1, size: 2.64, color: 0xdd83aa },
      { x: -2.1, y: 11.5, z: -2.3, size: 3.1, color: 0xba6cc1 },
      { x: -0.5, y: 12.8, z: 0.5, size: 3.2, color: 0xde8cc0 },
    ];
    const origin = new Vector3(0, -0.4, 0);
    solid.push(
      bakePart(
        new CylinderGeometry(0.5 * scale, 1.18 * scale, 6.65 * scale, 9),
        0x65416a,
        0xb2767b,
        x,
        2.9 * scale,
        z,
        0,
        0,
        -0.1,
      ),
    );

    for (let i = 0; i < crowns.length; i++) {
      const crown = crowns[i]!;
      const branch = new QuadraticBezierCurve3(
        new Vector3(0.25, (i < 3 ? 3.1 : 5.8) * scale, 0),
        new Vector3(crown.x * 0.21, crown.y - 2.1, crown.z * 0.28).multiplyScalar(scale),
        new Vector3(crown.x, crown.y - 0.65, crown.z).multiplyScalar(scale),
      );
      solid.push(
        bakePart(
          new TubeGeometry(branch, 9, (i < 3 ? 0.3 : 0.42) * scale, 7),
          0x714775,
          0xa9758f,
          x,
          0,
          z,
        ),
      );
      for (let cluster = 0; cluster < 7; cluster++) {
        const a = (cluster * Math.PI * 2) / 7 + i;
        const offset = cluster === 0 ? 0 : crown.size * 0.63;
        const size =
          (cluster === 0 ? crown.size : crown.size * (0.54 + 0.13 * Math.sin(a * 2))) * scale;
        solid.push(
          bakePart(
            new IcosahedronGeometry(size, 1),
            crown.color,
            0xffd1df,
            x + (crown.x + Math.cos(a) * offset) * scale,
            (crown.y + Math.sin(a * 2) * 0.62) * scale,
            z + (crown.z + Math.sin(a) * offset) * scale,
            0.3,
            a,
            -0.2,
            1.12,
            0.78,
            1,
          ),
        );
      }
      const px = x + crown.x * scale;
      const pz = z + crown.z * scale;
      for (let accent = 0; accent < 11; accent++) {
        const a = accent * 2.39996 + i;
        const r = crown.size * (0.87 + 0.32 * Math.sin(accent * 1.6));
        solid.push(
          bakePart(
            new IcosahedronGeometry(0.45 * scale),
            0xd16dad,
            accent % 2 ? 0xffe2dc : 0xffbdda,
            px + Math.cos(a) * r * scale,
            (crown.y + Math.sin(accent * 1.83) * 1.46) * scale,
            pz + Math.sin(a) * r * scale,
            0,
            a,
            0,
            1.36,
            0.82,
            1.05,
          ),
        );
      }
      for (let strand = 0; strand < 3; strand++) {
        const a = (strand * Math.PI * 2) / 3 + i;
        const length = (1.37 + strand * 0.38) * scale;
        const sy = (crown.y - crown.size * 0.48) * scale;
        const sx = px + Math.cos(a) * crown.size * 0.77 * scale;
        const sz = pz + Math.sin(a) * crown.size * 0.77 * scale;
        solid.push(
          bakePart(
            new CylinderGeometry(0.035 * scale, 0.025 * scale, length, 5),
            0x92679c,
            0xc19aaf,
            sx,
            sy - length * 0.5,
            sz,
          ),
        );
        glow.push(
          bakePart(
            new OctahedronGeometry(0.23 * scale),
            0xed9f9f,
            0xffdda4,
            sx,
            sy - length,
            sz,
            0,
            a,
            0,
            0.72,
            1.4,
            0.72,
          ),
        );
      }
    }

    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      const root = new QuadraticBezierCurve3(
        origin,
        new Vector3(Math.cos(a) * 0.8, 0.75, Math.sin(a) * 0.8).multiplyScalar(scale),
        new Vector3(Math.cos(a) * 3.1, -0.48, Math.sin(a) * 3.1).multiplyScalar(scale),
      );
      solid.push(bakePart(new TubeGeometry(root, 8, 0.29 * scale, 6), 0x59375e, 0x906274, x, 0, z));
    }
  }

  private buildFairyInstancedMeshes(): void {
    // 1) Skin body: cute chibi head + neck + dainty legs + graceful left arm
    const skinGeo = mergeParts([
      bakePart(new SphereGeometry(0.27, 12, 10), 0xffe4d6, 0xfff0e6, 0, 1.56, 0.02),
      bakePart(new CylinderGeometry(0.045, 0.05, 0.16, 8), 0xffdfcf, 0xffe8dc, 0, 1.32, 0),
      // Trailing pixie legs
      bakePart(
        new CylinderGeometry(0.042, 0.028, 0.62, 7),
        0xffe2d2,
        0xffd5c2,
        -0.065,
        0.42,
        -0.04,
        0.16,
        0,
        -0.05,
      ),
      bakePart(
        new CylinderGeometry(0.042, 0.028, 0.62, 7),
        0xffe2d2,
        0xffd5c2,
        0.065,
        0.42,
        0.03,
        -0.1,
        0,
        0.05,
      ),
      // Graceful left arm
      bakePart(
        new CylinderGeometry(0.035, 0.028, 0.46, 7),
        0xffe4d6,
        0xffd8c8,
        -0.22,
        1.08,
        0.04,
        0.2,
        0,
        0.52,
      ),
    ]);

    // 2) Articulated Right Waving Arm (pivoted at shoulder local origin 0,0,0 -> placed at +0.16, 1.26, 0.02)
    const armGeo = mergeParts([
      bakePart(new CylinderGeometry(0.036, 0.028, 0.46, 7), 0xffe4d6, 0xfff0e6, 0, 0.22, 0),
      bakePart(new SphereGeometry(0.045, 8, 8), 0xfff0e6, 0xffffff, 0, 0.46, 0),
      // Tiny sparkling pixie star wand in courtier/fairy right hand!
      bakePart(new OctahedronGeometry(0.075, 0), 0xffe875, 0xffffff, 0, 0.56, 0.03),
    ]);

    // 3) Sweetheart Bodice + Flared Layered Petal Skirt (tinted per-instance!)
    const dressGeo = mergeParts([
      bakePart(new CylinderGeometry(0.115, 0.14, 0.38, 10), 0xffffff, 0xf8f8ff, 0, 1.1, 0),
      bakePart(new ConeGeometry(0.46, 0.56, 12), 0xf0f0ff, 0xffffff, 0, 0.76, 0),
      bakePart(
        new ConeGeometry(0.36, 0.42, 10),
        0xffffff,
        0xfff8ff,
        0,
        0.86,
        0,
        0,
        Math.PI / 10,
        0,
      ),
      bakePart(new TorusGeometry(0.138, 0.025, 6, 16), 0xffe885, 0xffffff, 0, 0.94, 0, Math.PI / 2),
    ]);

    // 4) Voluminous Fairy Hair + Top Bun + Side Locks + Golden Tiara Glint (tinted per-instance!)
    const hairGeo = mergeParts([
      bakePart(
        new SphereGeometry(0.285, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.62),
        0xffffff,
        0xfff8f0,
        0,
        1.59,
        -0.02,
        -0.18,
      ),
      bakePart(new SphereGeometry(0.145, 10, 8), 0xffffff, 0xfffaf2, 0, 1.9, -0.06),
      bakePart(
        new ConeGeometry(0.065, 0.32, 6),
        0xf5f5ff,
        0xffffff,
        -0.22,
        1.44,
        0.12,
        0.1,
        0,
        0.18,
      ),
      bakePart(
        new ConeGeometry(0.065, 0.32, 6),
        0xf5f5ff,
        0xffffff,
        0.22,
        1.44,
        0.12,
        0.1,
        0,
        -0.18,
      ),
      // Petite royal tiara crown
      bakePart(new ConeGeometry(0.095, 0.14, 5), 0xffe875, 0xffffff, 0, 1.86, 0.14, 0.22),
    ]);

    // 5) Cute Readable Chibi Face Features: Big Dark Eyes + White Catchlights + Rosy Blush + Sweet Smile!
    const faceGeo = mergeParts([
      // Left & right big expressive eyes
      bakePart(
        new SphereGeometry(0.056, 8, 8),
        0x1e2246,
        0x2b3a78,
        -0.095,
        1.56,
        0.255,
        0,
        0,
        0,
        0.9,
        1.12,
        0.45,
      ),
      bakePart(
        new SphereGeometry(0.056, 8, 8),
        0x1e2246,
        0x2b3a78,
        0.095,
        1.56,
        0.255,
        0,
        0,
        0,
        0.9,
        1.12,
        0.45,
      ),
      // Bright white eye catchlight sparkles
      bakePart(new SphereGeometry(0.022, 6, 6), 0xffffff, 0xffffff, -0.08, 1.585, 0.28),
      bakePart(new SphereGeometry(0.022, 6, 6), 0xffffff, 0xffffff, 0.11, 1.585, 0.28),
      // Rosy pink chibi blush cheeks
      bakePart(
        new SphereGeometry(0.048, 7, 6),
        0xff7aa8,
        0xff9ec7,
        -0.155,
        1.49,
        0.235,
        0,
        0,
        0,
        1.25,
        0.72,
        0.4,
      ),
      bakePart(
        new SphereGeometry(0.048, 7, 6),
        0xff7aa8,
        0xff9ec7,
        0.155,
        1.49,
        0.235,
        0,
        0,
        0,
        1.25,
        0.72,
        0.4,
      ),
      // Joyful smile arc
      bakePart(
        new TorusGeometry(0.045, 0.012, 5, 10, Math.PI),
        0xe64978,
        0xff6b9d,
        0,
        1.48,
        0.265,
        0,
        0,
        Math.PI,
      ),
    ]);

    // 6) Four Sculpted Iridescent Wings (Upper L/R, Lower L/R)
    const wingURGeo = createWingGeometry(0.91, 0.86, true);
    const wingULGeo = wingURGeo.clone();
    wingULGeo.scale(-1, 1, 1);
    wingULGeo.computeVertexNormals();
    const wingLRGeo = createWingGeometry(0.63, 0.62, false);
    const wingLLGeo = wingLRGeo.clone();
    wingLLGeo.scale(-1, 1, 1);
    wingLLGeo.computeVertexNormals();

    // 7) Soft Pixie Starlight Aura
    const auraGeo = new OctahedronGeometry(0.42, 1);

    this.geometries.push(
      skinGeo,
      armGeo,
      dressGeo,
      hairGeo,
      faceGeo,
      wingURGeo,
      wingULGeo,
      wingLRGeo,
      wingLLGeo,
      auraGeo,
    );

    const skinMat = new MeshStandardMaterial({
      vertexColors: true,
      emissive: 0xffbfa8,
      emissiveIntensity: 0.16,
      roughness: 0.55,
    });
    const dressMat = new MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x382040,
      emissiveIntensity: 0.28,
      roughness: 0.34,
      metalness: 0.08,
    });
    const hairMat = new MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      emissive: 0x3a2818,
      emissiveIntensity: 0.22,
      roughness: 0.38,
    });
    const faceMat = new MeshBasicMaterial({ vertexColors: true });
    const wingMat = new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0xd8b8ff,
      emissiveIntensity: 0.65,
      transparent: true,
      opacity: 0.68,
      roughness: 0.12,
      side: DoubleSide,
      depthWrite: false,
    });
    const auraMat = new MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.22,
      blending: AdditiveBlending,
      depthWrite: false,
    });
    this.materials.push(skinMat, dressMat, hairMat, faceMat, wingMat, auraMat);

    const makeInst = (geo: BufferGeometry, mat: Material, castShadow = false): InstancedMesh => {
      const im = new InstancedMesh(geo, mat, TOTAL_FAIRIES);
      im.instanceMatrix.setUsage(DynamicDrawUsage);
      im.frustumCulled = false;
      im.castShadow = castShadow;
      this.instancedMeshes.push(im);
      this.fairiesGroup.add(im);
      return im;
    };

    this.skinBodyInst = makeInst(skinGeo, skinMat, true);
    this.wavingArmInst = makeInst(armGeo, skinMat, false);
    this.dressSkirtInst = makeInst(dressGeo, dressMat, true);
    this.hairCrownInst = makeInst(hairGeo, hairMat, false);
    this.faceFeaturesInst = makeInst(faceGeo, faceMat, false);
    this.wingULInst = makeInst(wingULGeo, wingMat, false);
    this.wingURInst = makeInst(wingURGeo, wingMat, false);
    this.wingLLInst = makeInst(wingLLGeo, wingMat, false);
    this.wingLRInst = makeInst(wingLRGeo, wingMat, false);
    this.auraGlowInst = makeInst(auraGeo, auraMat, false);
  }

  private seedFairyChoreography(
    cx: number,
    cz: number,
    ringX: number,
    ringZ: number,
    ringR: number,
    scale: number,
    flowerAnchors: readonly { x: number; z: number; h: number }[],
    waterfallCenters: readonly { x: number; z: number; yaw: number; height: number }[],
    rng: SeededRng,
  ): void {
    // A. 16 Spire-Orbit Fairies (indices 0..15) circling the majestic Fairy Queen Palace towers!
    for (let i = 0; i < 16; i++) {
      const tier = i % 3;
      const dir = i % 2 === 0 ? 1 : -1;
      this.actors.push({
        role: 'spire_orbit',
        anchorX: cx,
        anchorZ: cz,
        radiusX: (10.5 + tier * 4.2 + rng.next() * 2.2) * scale,
        radiusZ: (10.5 + tier * 4.2 + rng.next() * 2.2) * scale,
        baseY: (7.5 + tier * 8.5 + rng.next() * 3.5) * scale,
        ampY: 1.85 * scale,
        speed: dir * (0.42 + rng.next() * 0.22),
        phase: (i / 16) * Math.PI * 2,
        scale: 1.08 + rng.next() * 0.18,
        dressHex: FAIRY_DRESS_PALETTE[i % FAIRY_DRESS_PALETTE.length]!,
        hairHex: FAIRY_HAIR_PALETTE[(i + 1) % FAIRY_HAIR_PALETTE.length]!,
        wingHex: FAIRY_WING_PALETTE[i % FAIRY_WING_PALETTE.length]!,
      });
    }

    // B. 12 Moonstone Fairy-Ring Circle-Dancing Fairies (indices 16..27)
    for (let i = 0; i < 12; i++) {
      this.actors.push({
        role: 'ring_dance',
        anchorX: ringX,
        anchorZ: ringZ,
        radiusX: ringR * 0.72,
        radiusZ: ringR * 0.72,
        baseY: 0.95,
        ampY: 0.52,
        speed: 0.78,
        phase: (i / 12) * Math.PI * 2,
        scale: 1.22,
        dressHex: FAIRY_DRESS_PALETTE[i % FAIRY_DRESS_PALETTE.length]!,
        hairHex: FAIRY_HAIR_PALETTE[(i + 2) % FAIRY_HAIR_PALETTE.length]!,
        wingHex: FAIRY_WING_PALETTE[(i + 1) % FAIRY_WING_PALETTE.length]!,
      });
    }

    // C. 12 Bell-Flower Hovering Fairies (indices 28..39)
    for (let i = 0; i < 12; i++) {
      const fl =
        flowerAnchors.length > 0
          ? flowerAnchors[(i * 3) % flowerAnchors.length]!
          : { x: cx + 28 * scale, z: cz + 12 * scale, h: 5 };
      this.actors.push({
        role: 'flower_hover',
        anchorX: fl.x,
        anchorZ: fl.z,
        radiusX: (2.1 + rng.next() * 1.4) * scale,
        radiusZ: (2.1 + rng.next() * 1.4) * scale,
        baseY: Math.max(2.2, fl.h - 0.8),
        ampY: 0.85,
        speed: (i % 2 === 0 ? 1 : -1) * (0.95 + rng.next() * 0.35),
        phase: rng.next() * Math.PI * 2,
        scale: 1.12 + rng.next() * 0.16,
        dressHex: FAIRY_DRESS_PALETTE[(i + 3) % FAIRY_DRESS_PALETTE.length]!,
        hairHex: FAIRY_HAIR_PALETTE[(i + 4) % FAIRY_HAIR_PALETTE.length]!,
        wingHex: FAIRY_WING_PALETTE[(i + 2) % FAIRY_WING_PALETTE.length]!,
      });
    }

    // D. 8 Waterfall Swooping Fairies (indices 40..47)
    for (let i = 0; i < 8; i++) {
      const wf = waterfallCenters[i % waterfallCenters.length] ?? {
        x: cx,
        z: cz - 58 * scale,
        yaw: 0,
        height: 24,
      };
      const fwdX = wf.x + Math.sin(wf.yaw) * 6.5 * scale;
      const fwdZ = wf.z + Math.cos(wf.yaw) * 6.5 * scale;
      this.actors.push({
        role: 'waterfall_swoop',
        anchorX: fwdX,
        anchorZ: fwdZ,
        radiusX: 7.5 * scale,
        radiusZ: 4.5 * scale,
        baseY: 6.5 * scale,
        ampY: 4.2 * scale,
        speed: 0.72 + (i % 3) * 0.16,
        phase: (i / 8) * Math.PI * 2,
        scale: 1.18,
        dressHex: FAIRY_DRESS_PALETTE[(i + 1) % FAIRY_DRESS_PALETTE.length]!,
        hairHex: FAIRY_HAIR_PALETTE[(i + 3) % FAIRY_HAIR_PALETTE.length]!,
        wingHex: FAIRY_WING_PALETTE[(i + 4) % FAIRY_WING_PALETTE.length]!,
      });
    }

    // E. Fairies skim above the pond and glide between the branches of the blossom tree.
    for (let i = 0; i < FAIRIES_PER_GARDEN * 2; i++) {
      const byPond = i < FAIRIES_PER_GARDEN;
      const clearing = byPond ? LOTUS_POND : BLOSSOM_GROVE;
      this.actors.push({
        role: 'garden_glide',
        anchorX: cx + clearing.x * scale,
        anchorZ: cz + clearing.z * scale,
        radiusX: (byPond ? 8.4 : 7.7) * scale,
        radiusZ: (byPond ? 5.8 : 7.7) * scale,
        baseY: (byPond ? 1.05 : 3.2 + (i % 3) * 0.79) * scale,
        ampY: (byPond ? 0.54 : 0.88) * scale,
        speed: byPond ? -0.42 : 0.32,
        phase: ((i % FAIRIES_PER_GARDEN) * Math.PI * 2) / FAIRIES_PER_GARDEN,
        scale: (1.22 + (i % 3) * 0.12) * scale,
        dressHex: FAIRY_DRESS_PALETTE[(i + 5) % FAIRY_DRESS_PALETTE.length]!,
        hairHex: FAIRY_HAIR_PALETTE[(i + 7) % FAIRY_HAIR_PALETTE.length]!,
        wingHex: FAIRY_WING_PALETTE[i % FAIRY_WING_PALETTE.length]!,
      });
    }

    // F. Royal court fairies welcome visitors at the palace gate.
    const courtierOffsetsX = [-10.2, -6.8, -3.6, 3.6, 6.8, 10.2] as const;
    const courtierOffsetsZ = [21.6, 19.8, 18.6, 18.6, 19.8, 21.6] as const;
    for (let i = 0; i < COURTIER_FAIRY_COUNT; i++) {
      this.actors.push({
        role: 'courtier',
        anchorX: cx + courtierOffsetsX[i]! * scale,
        anchorZ: cz + courtierOffsetsZ[i]! * scale,
        radiusX: 0.25,
        radiusZ: 0.2,
        baseY: 0.85,
        ampY: 0.26,
        speed: 1.6,
        phase: i * 0.85,
        scale: 1.74 + (i % 3) * 0.15,
        dressHex: FAIRY_DRESS_PALETTE[(i + 4) % FAIRY_DRESS_PALETTE.length]!,
        hairHex: FAIRY_HAIR_PALETTE[(i + 7) % FAIRY_HAIR_PALETTE.length]!,
        wingHex: FAIRY_WING_PALETTE[i % FAIRY_WING_PALETTE.length]!,
      });
    }

    // Assign per-instance colors once at build time!
    for (let i = 0; i < this.actors.length; i++) {
      const a = this.actors[i]!;
      COL_TMP.setHex(FAIRY_SKIN_TINTS[i % FAIRY_SKIN_TINTS.length]!);
      this.skinBodyInst?.setColorAt(i, COL_TMP);
      this.wavingArmInst?.setColorAt(i, COL_TMP);
      COL_TMP.setHex(a.dressHex);
      this.dressSkirtInst?.setColorAt(i, COL_TMP);
      this.auraGlowInst?.setColorAt(i, COL_TMP);
      COL_TMP.setHex(a.hairHex);
      this.hairCrownInst?.setColorAt(i, COL_TMP);
      COL_TMP.setHex(a.wingHex);
      this.wingULInst?.setColorAt(i, COL_TMP);
      this.wingURInst?.setColorAt(i, COL_TMP);
      this.wingLLInst?.setColorAt(i, COL_TMP);
      this.wingLRInst?.setColorAt(i, COL_TMP);
    }
    for (const im of [
      this.skinBodyInst,
      this.wavingArmInst,
      this.dressSkirtInst,
      this.hairCrownInst,
      this.wingULInst,
      this.wingURInst,
      this.wingLLInst,
      this.wingLRInst,
      this.auraGlowInst,
    ]) {
      if (im?.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }

  private updateFairies(elapsed: number): void {
    if (
      !this.skinBodyInst ||
      !this.wavingArmInst ||
      !this.dressSkirtInst ||
      !this.hairCrownInst ||
      !this.faceFeaturesInst ||
      !this.wingULInst ||
      !this.wingURInst ||
      !this.wingLLInst ||
      !this.wingLRInst ||
      !this.auraGlowInst
    ) {
      return;
    }

    for (let i = 0; i < this.actors.length; i++) {
      const f = this.actors[i]!;
      let px: number;
      let py: number;
      let pz: number;
      let yaw: number;
      let bank = 0;
      let pitch = 0.08;
      let waveAmp = 0.25;

      if (f.role === 'courtier') {
        // Larger royal courtier fairies hovering & waving warmly toward +Z camera!
        px = f.anchorX + Math.sin(elapsed * 1.2 + f.phase) * f.radiusX;
        pz = f.anchorZ + Math.cos(elapsed * 1.1 + f.phase) * f.radiusZ;
        py = f.baseY + Math.sin(elapsed * 2.4 + f.phase) * f.ampY;
        yaw = Math.sin(elapsed * 1.3 + f.phase) * 0.28;
        pitch = 0.03;
        waveAmp = 0.58;
      } else if (f.role === 'ring_dance') {
        // Circle-dancing hand-in-hand inside the Standing Moonstone Fairy Ring!
        const a = elapsed * f.speed + f.phase;
        px = f.anchorX + Math.cos(a) * f.radiusX;
        pz = f.anchorZ + Math.sin(a) * f.radiusZ;
        py = f.baseY + Math.abs(Math.sin(elapsed * 3.6 + f.phase)) * f.ampY;
        // Face slightly outward/forward toward camera & dance circle
        yaw =
          Math.atan2(-Math.sin(a), Math.cos(a)) * 0.55 + Math.sin(elapsed * 2.4 + f.phase) * 0.35;
        bank = Math.sin(elapsed * 3.6 + f.phase) * 0.14;
        pitch = 0.05;
        waveAmp = 0.42;
      } else if (f.role === 'waterfall_swoop') {
        // Figure-8 swooping across the cascading Rainbow Waterfalls!
        const a = elapsed * f.speed + f.phase;
        px = f.anchorX + Math.sin(a) * f.radiusX;
        pz = f.anchorZ + Math.sin(a * 2) * f.radiusZ;
        py = f.baseY + Math.cos(a) * f.ampY;
        const vx = Math.cos(a) * f.radiusX;
        const vz = Math.cos(a * 2) * 2 * f.radiusZ;
        yaw = Math.atan2(vx, vz);
        bank = -Math.sin(a) * 0.26;
        pitch = 0.16;
      } else {
        // Fairies circling the spires, flowers and gardens.
        const a = elapsed * f.speed + f.phase;
        px = f.anchorX + Math.cos(a) * f.radiusX;
        pz = f.anchorZ + Math.sin(a) * f.radiusZ;
        py = f.baseY + Math.sin(elapsed * 2.1 + f.phase * 2.0) * f.ampY;
        const dir = f.speed >= 0 ? 1 : -1;
        yaw = Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir);
        bank = -dir * 0.14;
        pitch = f.role === 'spire_orbit' ? 0.15 : 0.08;
      }

      V3_POS.set(px, py, pz);
      EUL_A.set(pitch, yaw, bank);
      QUAT_A.setFromEuler(EUL_A);
      V3_SCALE.setScalar(f.scale);
      M4_ROOT.compose(V3_POS, QUAT_A, V3_SCALE);

      this.skinBodyInst.setMatrixAt(i, M4_ROOT);
      this.dressSkirtInst.setMatrixAt(i, M4_ROOT);
      this.hairCrownInst.setMatrixAt(i, M4_ROOT);
      this.faceFeaturesInst.setMatrixAt(i, M4_ROOT);

      // Waving right arm in fairy local space (shoulder at +0.16, 1.26, 0.02)
      const waveAngle = -0.38 + Math.sin(elapsed * 6.2 + f.phase * 1.7) * waveAmp;
      V3_POS.set(0.16, 1.26, 0.04);
      EUL_A.set(0.18, 0, waveAngle);
      QUAT_A.setFromEuler(EUL_A);
      V3_SCALE.setScalar(1);
      M4_B.compose(V3_POS, QUAT_A, V3_SCALE);
      M4_A.multiplyMatrices(M4_ROOT, M4_B);
      this.wavingArmInst.setMatrixAt(i, M4_A);

      // 4 Fluttering Iridescent Butterfly-Fairy Wings (hinged at back y=1.18, z=-0.1)
      const foreFlap = Math.sin(elapsed * 13.4 + f.phase * 3.1) * 0.56;
      const hindFlap = Math.sin(elapsed * 13.4 - 0.55 + f.phase * 3.1) * 0.44;

      // Upper Left Wing
      V3_POS.set(-0.04, 1.2, -0.1);
      EUL_A.set(0.08, -0.45 - foreFlap, 0.08);
      QUAT_A.setFromEuler(EUL_A);
      M4_B.compose(V3_POS, QUAT_A, V3_SCALE);
      M4_A.multiplyMatrices(M4_ROOT, M4_B);
      this.wingULInst.setMatrixAt(i, M4_A);

      // Upper Right Wing
      V3_POS.set(0.04, 1.2, -0.1);
      EUL_A.set(0.08, 0.45 + foreFlap, -0.08);
      QUAT_A.setFromEuler(EUL_A);
      M4_B.compose(V3_POS, QUAT_A, V3_SCALE);
      M4_A.multiplyMatrices(M4_ROOT, M4_B);
      this.wingURInst.setMatrixAt(i, M4_A);

      // Lower Left Wing
      V3_POS.set(-0.04, 1.1, -0.11);
      EUL_A.set(0.05, -0.38 - hindFlap, 0.04);
      QUAT_A.setFromEuler(EUL_A);
      M4_B.compose(V3_POS, QUAT_A, V3_SCALE);
      M4_A.multiplyMatrices(M4_ROOT, M4_B);
      this.wingLLInst.setMatrixAt(i, M4_A);

      // Lower Right Wing
      V3_POS.set(0.04, 1.1, -0.11);
      EUL_A.set(0.05, 0.38 + hindFlap, -0.04);
      QUAT_A.setFromEuler(EUL_A);
      M4_B.compose(V3_POS, QUAT_A, V3_SCALE);
      M4_A.multiplyMatrices(M4_ROOT, M4_B);
      this.wingLRInst.setMatrixAt(i, M4_A);

      // Soft pulsing starlight aura centered on torso
      const auraPulse = 1.15 + 0.22 * Math.sin(elapsed * 3.8 + f.phase);
      V3_POS.set(0, 1.15, -0.05);
      EUL_A.set(0, elapsed * 1.4 + f.phase, 0);
      QUAT_A.setFromEuler(EUL_A);
      V3_SCALE.setScalar(auraPulse);
      M4_B.compose(V3_POS, QUAT_A, V3_SCALE);
      M4_A.multiplyMatrices(M4_ROOT, M4_B);
      this.auraGlowInst.setMatrixAt(i, M4_A);
    }

    this.skinBodyInst.instanceMatrix.needsUpdate = true;
    this.wavingArmInst.instanceMatrix.needsUpdate = true;
    this.dressSkirtInst.instanceMatrix.needsUpdate = true;
    this.hairCrownInst.instanceMatrix.needsUpdate = true;
    this.faceFeaturesInst.instanceMatrix.needsUpdate = true;
    this.wingULInst.instanceMatrix.needsUpdate = true;
    this.wingURInst.instanceMatrix.needsUpdate = true;
    this.wingLLInst.instanceMatrix.needsUpdate = true;
    this.wingLRInst.instanceMatrix.needsUpdate = true;
    this.auraGlowInst.instanceMatrix.needsUpdate = true;
  }
}
