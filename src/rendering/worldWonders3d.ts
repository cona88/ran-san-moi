/**
 * 8 Iconic 3D Real-World Wonder Monuments for "Vương Quốc Rắn Phép Thuật 3D":
 * 1. Tháp Eiffel (Pháp)
 * 2. Đại Kim Tự Tháp Giza (Ai Cập)
 * 3. Vạn Lý Trường Thành (Trung Quốc)
 * 4. Đền Taj Mahal (Ấn Độ)
 * 5. Đấu Trường La Mã Colosseum (Ý)
 * 6. Tượng Nữ Thần Tự Do (Hoa Kỳ)
 * 7. Nhà Hát Con Sò Sydney (Úc)
 * 8. Vịnh Hạ Long (Việt Nam)
 *
 * Purely deterministic (zero `Math.random()`), non-indexed vertex-colored merged
 * `BufferGeometry` grounded firmly at `y = -0.5` with zero Z-fighting, zero per-frame
 * allocations, and complete GPU disposal via `worldGeos` / `worldMats`.
 */
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DodecahedronGeometry,
  DoubleSide,
  Euler,
  Float32BufferAttribute,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type CanvasTexture,
  type Group,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getBiomePropTextures } from './biomeProps3d';
import { applyPbrSurface, generateBoxUVs, type PbrSurfaceKind } from './pbrMaterials';

export type RealWorldWonderKind =
  | 'eiffel_tower'
  | 'great_pyramid'
  | 'great_wall'
  | 'taj_mahal'
  | 'roman_colosseum'
  | 'statue_of_liberty'
  | 'sydney_opera'
  | 'ha_long_bay';

export interface WonderBobItem {
  readonly mesh: Mesh;
  readonly baseY: number;
  readonly phase: number;
}

export interface WonderSpotlightItem {
  readonly mesh: Mesh;
  readonly speed: number;
  readonly phase: number;
}

export interface WonderSwayItem {
  readonly mesh: Mesh;
  readonly baseRotY: number;
  readonly swayAmp: number;
  readonly speed: number;
  readonly phase: number;
}

export interface WonderGlideItem {
  readonly mesh: Mesh;
  readonly baseX: number;
  readonly baseY: number;
  readonly baseZ: number;
  readonly ampX: number;
  readonly ampZ: number;
  readonly speed: number;
  readonly phase: number;
  readonly baseRotY: number;
  readonly rockAmp: number;
}

export interface WonderBuildContext {
  readonly root: Group;
  readonly staticParts: BufferGeometry[];
  readonly detailGroup: Group;
  readonly spinItems: Mesh[];
  readonly bobItems: WonderBobItem[];
  readonly pulseRings: Mesh[];
  readonly spotlightItems: WonderSpotlightItem[];
  readonly swayItems: WonderSwayItem[];
  readonly glideItems: WonderGlideItem[];
  readonly worldGeos: BufferGeometry[];
  readonly worldMats: Material[];
  readonly monumentMat: Material;
  readonly glowMat: Material;
}

const M4_SCRATCH = new Matrix4();
const POS_SCRATCH = new Vector3();
const SCALE_SCRATCH = new Vector3();
const EULER_SCRATCH = new Euler();
const QUAT_SCRATCH = new Quaternion();
const UP_AXIS = new Vector3(0, 1, 0);
const DIR_SCRATCH = new Vector3();
const COL_BOT = new Color();
const COL_TOP = new Color();
const COL_TMP = new Color();

/**
 * Convert any primitive BufferGeometry into a non-indexed geometry with `{ position, normal, color }`
 * attributes and optional vertical two-tone gradient, immediately disposing `rawGeo`.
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
 * Bake a tapered cylinder strut connecting two 3D points `(ax, ay, az)` -> `(bx, by, bz)`.
 * Ideal for crisp lattice trusses, X-braces, masts, and sculpted limbs.
 */
function bakeStrut(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  rBot: number,
  rTop: number,
  botHex: number,
  topHex: number = botHex,
  radialSegs = 6,
): BufferGeometry {
  const dx = bx - ax;
  const dy = by - ay;
  const dz = bz - az;
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) {
    return bakePart(new BoxGeometry(0.05, 0.05, 0.05), botHex, topHex, ax, ay, az);
  }

  const rawGeo = new CylinderGeometry(rTop, rBot, len, radialSegs);
  const geo = rawGeo.index ? rawGeo.toNonIndexed() : rawGeo.clone();
  rawGeo.dispose();

  for (const name of Object.keys(geo.attributes)) {
    if (name !== 'position' && name !== 'normal') {
      geo.deleteAttribute(name);
    }
  }

  const pos = geo.attributes['position']!;
  const halfLen = len * 0.5;
  COL_BOT.setHex(botHex);
  COL_TOP.setHex(topHex);
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const t = Math.max(0, Math.min(1, (pos.getY(i) + halfLen) / len));
    COL_TMP.copy(COL_BOT).lerp(COL_TOP, t);
    colors[i * 3] = COL_TMP.r;
    colors[i * 3 + 1] = COL_TMP.g;
    colors[i * 3 + 2] = COL_TMP.b;
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));

  DIR_SCRATCH.set(dx / len, dy / len, dz / len);
  if (DIR_SCRATCH.y < -0.9999) {
    QUAT_SCRATCH.setFromAxisAngle(new Vector3(1, 0, 0), Math.PI);
  } else {
    QUAT_SCRATCH.setFromUnitVectors(UP_AXIS, DIR_SCRATCH);
  }
  POS_SCRATCH.set((ax + bx) * 0.5, (ay + by) * 0.5, (az + bz) * 0.5);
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

interface WonderBucketOptions {
  readonly surface?: PbrSurfaceKind;
  readonly tileWorldSize?: number;
  readonly color?: number;
  readonly roughness: number;
  readonly metalness?: number;
  readonly bumpScale?: number;
  readonly normalScale?: number;
  readonly envMapIntensity?: number;
  readonly emissive?: number;
  readonly emissiveIntensity?: number;
  readonly castShadow?: boolean;
  readonly receiveShadow?: boolean;
  readonly doubleSide?: boolean;
  readonly transparent?: boolean;
  readonly opacity?: number;
}

/**
 * Keep `worldScenery3d.ts`'s `mergeParts(staticParts)` non-empty with a tiny buried footing
 * whenever all visible wonder geometry is placed in PBR material buckets on `ctx.root`.
 */
function ensureStaticAnchor(staticParts: BufferGeometry[]): void {
  if (staticParts.length === 0) {
    staticParts.push(bakePart(new BoxGeometry(0.02, 0.02, 0.02), 0x808080, 0x808080, 0, -0.49, 0));
  }
}

/**
 * Merge a list of vertex-colored parts into a single world-scale-UV PBR mesh, attach it to
 * `parent`, configure real-time sun shadows, and track both geometry and material in
 * `worldGeos` / `worldMats` for 100% leak-free disposal (never disposing shared singleton maps).
 */
function commitPbrBucket(
  parent: Group,
  parts: BufferGeometry[],
  opts: WonderBucketOptions,
  worldGeos: BufferGeometry[],
  worldMats: Material[],
): Mesh | null {
  if (parts.length === 0) return null;
  const geo = mergeParts(parts);
  if (opts.surface) {
    generateBoxUVs(geo, opts.tileWorldSize ?? 4);
  }
  const mat = new MeshStandardMaterial({
    vertexColors: true,
    ...(opts.color !== undefined ? { color: opts.color } : {}),
    roughness: opts.roughness,
    metalness: opts.metalness ?? 0.04,
    envMapIntensity: opts.envMapIntensity ?? 0.82,
    ...(opts.emissive !== undefined ? { emissive: opts.emissive } : {}),
    ...(opts.emissiveIntensity !== undefined ? { emissiveIntensity: opts.emissiveIntensity } : {}),
    ...(opts.doubleSide ? { side: DoubleSide } : {}),
    ...(opts.transparent ? { transparent: true, opacity: opts.opacity ?? 0.9 } : {}),
  });
  if (opts.surface) {
    applyPbrSurface(mat, opts.surface, {
      ...(opts.bumpScale !== undefined ? { bumpScale: opts.bumpScale } : {}),
      ...(opts.normalScale !== undefined ? { normalScale: opts.normalScale } : {}),
      ...(opts.envMapIntensity !== undefined ? { envMapIntensity: opts.envMapIntensity } : {}),
    });
  }
  worldGeos.push(geo);
  worldMats.push(mat);
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  parent.add(mesh);
  return mesh;
}

/**
 * Create a tracked HDR emissive material that sparkles cleanly through UnrealBloomPass
 * without ever disposing shared textures.
 */
function createHdrEmissiveMat(
  colorHex: number,
  emissiveHex: number,
  emissiveIntensity: number,
  worldMats: Material[],
  opts?: {
    readonly vertexColors?: boolean;
    readonly transparent?: boolean;
    readonly opacity?: number;
    readonly doubleSide?: boolean;
    readonly depthWrite?: boolean;
  },
): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({
    color: opts?.vertexColors ? 0xffffff : colorHex,
    vertexColors: opts?.vertexColors ?? false,
    emissive: emissiveHex,
    emissiveIntensity,
    roughness: 0.12,
    metalness: 0.08,
    ...(opts?.transparent ? { transparent: true, opacity: opts.opacity ?? 0.9 } : {}),
    ...(opts?.doubleSide ? { side: DoubleSide } : {}),
    ...(opts?.depthWrite === false ? { depthWrite: false } : {}),
  });
  worldMats.push(mat);
  return mat;
}

/**
 * Build a sculpted glowing floating water lotus / Vietnamese river lantern (đèn hoa đăng)
 * centered at its local origin so `glideItems` gently drifts & rocks it right on the water surface.
 */
function buildFloatingWaterLanternGeo(
  petalBotHex: number,
  petalTopHex: number,
  coreHex: number,
  scale = 1.0,
): BufferGeometry {
  const parts: BufferGeometry[] = [
    // Subtle dark-jade leaf base collar
    bakePart(
      new CylinderGeometry(0.46 * scale, 0.42 * scale, 0.06 * scale, 8),
      0x1d7042,
      0x34a862,
      0,
      0.03 * scale,
      0,
    ),
    // Glowing golden-amber candle heart
    bakePart(
      new OctahedronGeometry(0.22 * scale, 0),
      coreHex,
      0xfffef0,
      0,
      0.28 * scale,
      0,
    ),
  ];
  // 6 cupped glowing translucent lotus paper petals framing the candle core
  for (let p = 0; p < 6; p++) {
    const a = (p / 6) * Math.PI * 2;
    parts.push(
      bakePart(
        new SphereGeometry(0.22 * scale, 6, 5),
        petalBotHex,
        petalTopHex,
        Math.cos(a) * 0.28 * scale,
        0.18 * scale,
        Math.sin(a) * 0.28 * scale,
        Math.sin(a) * 0.42,
        -a,
        -Math.cos(a) * 0.42,
        0.52,
        1.15,
        0.9,
      ),
    );
  }
  return mergeParts(parts);
}

/**
 * Build a sculpted crimson-and-gold Chinese silk palace lantern centered at its local origin
 * (hanging cord at top, plump glowing lantern body, gilded rings & tassel below).
 */
function buildChineseLanternGeo(scale = 1.0): BufferGeometry {
  const parts: BufferGeometry[] = [
    // Hanging gold cord & top finial cap
    bakePart(
      new CylinderGeometry(0.03 * scale, 0.03 * scale, 0.42 * scale, 5),
      0xd99b26,
      0xffe98a,
      0,
      0.56 * scale,
      0,
    ),
    bakePart(
      new CylinderGeometry(0.22 * scale, 0.26 * scale, 0.1 * scale, 8),
      0xd99b26,
      0xfff0a0,
      0,
      0.34 * scale,
      0,
    ),
    // Plump glowing crimson-gold silk lantern belly
    bakePart(
      new SphereGeometry(0.36 * scale, 10, 8),
      0xe62020,
      0xffb830,
      0,
      0,
      0,
      0,
      0,
      0,
      1.05,
      0.92,
      1.05,
    ),
    // Bottom gold ring & silk tassel
    bakePart(
      new CylinderGeometry(0.24 * scale, 0.18 * scale, 0.1 * scale, 8),
      0xd99b26,
      0xfff0a0,
      0,
      -0.34 * scale,
      0,
    ),
    bakePart(
      new ConeGeometry(0.08 * scale, 0.42 * scale, 6),
      0xd61c24,
      0xffcf48,
      0,
      -0.58 * scale,
      0,
      Math.PI,
    ),
  ];
  return mergeParts(parts);
}

/**
 * Create a curved billowing spherical-lune shell-sail for the Sydney Opera House.
 * Sculpted with Utzon's sweeping arched sail profile, gleaming pearl-white ceramic tiles,
 * structural fan ribs, and solid double-walled edges so it reads unmistakably from 3/4 & side profile!
 */
function buildOperaShellPart(
  width: number,
  height: number,
  depth: number,
  dirSign: 1 | -1,
  tx: number,
  ty: number,
  tz: number,
  rotY = 0,
): BufferGeometry {
  const uSegs = 14;
  const vSegs = 12;
  const thickness = 0.28;

  const evalShell = (u: number, v: number, offset: number): [number, number, number] => {
    // u in [-1, 1] across vault breadth; v in [0, 1] from grounded heel (0) to billowing pointed sail apex (1)
    const belly = Math.sin(Math.pow(v, 0.72) * Math.PI * 0.78);
    const widthEnv = 0.22 + 0.92 * Math.sin((1 - v * 0.88) * Math.PI * 0.5) * (0.55 + 0.45 * belly);
    const x = u * width * 0.5 * widthEnv;
    const archCurve = Math.cos(u * Math.PI * 0.5);
    const rib = Math.sin(u * Math.PI * 5) * 0.045 * (1 - v * 0.6);

    // Full spherical vault rise: sides anchor onto podium while center ridge arcs dramatically upward
    const ridgeRise = Math.sin(v * Math.PI * 0.54);
    const y = Math.max(
      0,
      ridgeRise * height * (0.24 + 0.76 * Math.pow(archCurve, 0.75)) + offset * 0.4,
    );

    // Classic curved sail sweep: anchored at rear heel (-dirSign), billowing outward & forward to sharp overhanging tip (+dirSign)
    const heelZ = -dirSign * depth * 0.48 * Math.pow(1 - v, 1.35);
    const sweepZ = dirSign * depth * (0.62 * Math.pow(v, 1.15) + 0.28 * belly * archCurve);
    const z = heelZ + sweepZ + dirSign * (offset + rib);
    return [x, y, z];
  };

  const positions: number[] = [];
  const colors: number[] = [];

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    hexA: number,
    hexB: number,
    hexC: number,
  ): void => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    COL_TMP.setHex(hexA);
    colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
    COL_TMP.setHex(hexB);
    colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
    COL_TMP.setHex(hexC);
    colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
  };

  const colorAtV = (v: number, isOuter: boolean, isRib: boolean): number => {
    if (!isOuter) return v < 0.4 ? 0xc49f74 : 0xe4cca8;
    if (isRib) return v < 0.35 ? 0xdad0c2 : 0xebe3d7;
    return v < 0.2 ? 0xe4dcd0 : v < 0.58 ? 0xefe9df : 0xf7f2ea;
  };

  for (let iv = 0; iv < vSegs; iv++) {
    const v0 = iv / vSegs;
    const v1 = (iv + 1) / vSegs;
    for (let iu = 0; iu < uSegs; iu++) {
      const u0 = -1 + (2 * iu) / uSegs;
      const u1 = -1 + (2 * (iu + 1)) / uSegs;
      const isRib = iu % 2 === 0;

      // Outer gleaming pearl-white ceramic tile shell
      const o00 = evalShell(u0, v0, thickness * 0.5);
      const o10 = evalShell(u1, v0, thickness * 0.5);
      const o01 = evalShell(u0, v1, thickness * 0.5);
      const o11 = evalShell(u1, v1, thickness * 0.5);
      const c0 = colorAtV(v0, true, isRib);
      const c1 = colorAtV(v1, true, isRib);
      if (dirSign > 0) {
        pushTri(o00, o10, o11, c0, c0, c1);
        pushTri(o00, o11, o01, c0, c1, c1);
      } else {
        pushTri(o00, o11, o10, c0, c1, c0);
        pushTri(o00, o01, o11, c0, c1, c1);
      }

      // Inner warm-concrete vaulted ceiling
      const i00 = evalShell(u0, v0, -thickness * 0.5);
      const i10 = evalShell(u1, v0, -thickness * 0.5);
      const i01 = evalShell(u0, v1, -thickness * 0.5);
      const i11 = evalShell(u1, v1, -thickness * 0.5);
      const ic0 = colorAtV(v0, false, false);
      const ic1 = colorAtV(v1, false, false);
      if (dirSign > 0) {
        pushTri(i00, i11, i10, ic0, ic1, ic0);
        pushTri(i00, i01, i11, ic0, ic1, ic1);
      } else {
        pushTri(i00, i10, i11, ic0, ic0, ic1);
        pushTri(i00, i11, i01, ic0, ic1, ic1);
      }

      // Stitch left/right open shell rims with outward normals for both forward and rear shells
      if (iu === 0) {
        if (dirSign > 0) {
          pushTri(o00, o01, i01, 0xf2ede4, 0xffffff, 0xe2d8c5);
          pushTri(o00, i01, i00, 0xf2ede4, 0xe2d8c5, 0xd9cbb4);
        } else {
          pushTri(o00, i01, o01, 0xf2ede4, 0xe2d8c5, 0xffffff);
          pushTri(o00, i00, i01, 0xf2ede4, 0xd9cbb4, 0xe2d8c5);
        }
      }
      if (iu === uSegs - 1) {
        if (dirSign > 0) {
          pushTri(o10, i11, o11, 0xf2ede4, 0xe2d8c5, 0xffffff);
          pushTri(o10, i10, i11, 0xf2ede4, 0xd9cbb4, 0xe2d8c5);
        } else {
          pushTri(o10, o11, i11, 0xf2ede4, 0xffffff, 0xe2d8c5);
          pushTri(o10, i11, i10, 0xf2ede4, 0xe2d8c5, 0xd9cbb4);
        }
      }
    }
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  EULER_SCRATCH.set(0, rotY, 0);
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(tx, ty, tz);
  SCALE_SCRATCH.set(1, 1, 1);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
  geo.applyMatrix4(M4_SCRATCH);
  return geo;
}

/**
 * Create a recessed warm-gold sunlit glass vault window fitting cleanly inside an Opera shell mouth.
 */
function buildOperaMouthGlassPart(
  width: number,
  height: number,
  depth: number,
  dirSign: 1 | -1,
  tx: number,
  ty: number,
  tz: number,
  rotY = 0,
): BufferGeometry {
  const segs = 10;
  const positions: number[] = [];
  const colors: number[] = [];
  const mouthZ = dirSign * depth * 0.24;
  const apexZ = dirSign * depth * 0.52;
  const centerY = 0.08;
  const centerZ = mouthZ * 0.55;

  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    hexA: number,
    hexB: number,
    hexC: number,
  ): void => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    COL_TMP.setHex(hexA);
    colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
    COL_TMP.setHex(hexB);
    colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
    COL_TMP.setHex(hexC);
    colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
  };

  for (let i = 0; i < segs; i++) {
    const a0 = -Math.PI * 0.5 + (i / segs) * Math.PI;
    const a1 = -Math.PI * 0.5 + ((i + 1) / segs) * Math.PI;
    const c0 = Math.cos(a0);
    const c1 = Math.cos(a1);
    const p0: [number, number, number] = [
      Math.sin(a0) * width * 0.44,
      Math.pow(c0, 0.78) * height * 0.84,
      mouthZ + c0 * (apexZ - mouthZ),
    ];
    const p1: [number, number, number] = [
      Math.sin(a1) * width * 0.44,
      Math.pow(c1, 0.78) * height * 0.84,
      mouthZ + c1 * (apexZ - mouthZ),
    ];
    const base: [number, number, number] = [0, centerY, centerZ];
    const hex0 = i % 2 === 0 ? 0xffb347 : 0xffc864;
    const hex1 = i % 2 === 0 ? 0xffdf8e : 0xfff2ba;
    // Double-sided glass triangle fan so warm bronze-gold interior gleams from both sides
    pushTri(base, p0, p1, 0xd98a2b, hex0, hex1);
    pushTri(base, p1, p0, 0xd98a2b, hex1, hex0);
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();

  EULER_SCRATCH.set(0, rotY, 0);
  QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
  POS_SCRATCH.set(tx, ty, tz);
  SCALE_SCRATCH.set(1, 1, 1);
  M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
  geo.applyMatrix4(M4_SCRATCH);
  return geo;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Build a cupped, alpha-tested botanical leaf-sprig or conifer-bough card with spherical
 * canopy outward+upward normals & radial interior AO shading (matching `biomeProps3d.ts`).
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
  aoCenterX = tx,
  aoCenterY = ty,
  aoCenterZ = tz,
  aoRadius = 2.6,
  pivotAtBottom = false,
): BufferGeometry {
  const raw = new PlaneGeometry(w, h, 2, 2);
  const pos = raw.attributes['position']!;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const nx = lx / Math.max(1e-4, w * 0.5);
    const ny = ly / Math.max(1e-4, h * 0.5);
    const arch = (1 - 0.55 * nx * nx - 0.45 * ny * ny) * cupDepth;
    pos.setXYZ(i, lx, pivotAtBottom ? ly + h * 0.5 : ly, arch);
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

  const invAoR = 1 / Math.max(0.45, aoRadius);
  for (let i = 0; i < gPos.count; i++) {
    const px = gPos.getX(i);
    const py = gPos.getY(i);
    const pz = gPos.getZ(i);

    const dx = px - aoCenterX;
    const dy = py - aoCenterY;
    const dz = pz - aoCenterZ;
    DIR_SCRATCH.set(dx, dy * 1.15 + aoRadius * 0.52, dz);
    if (DIR_SCRATCH.lengthSq() < 1e-5) {
      DIR_SCRATCH.set(0, 1, 0);
    } else {
      DIR_SCRATCH.normalize();
    }
    normals[i * 3] = DIR_SCRATCH.x;
    normals[i * 3 + 1] = DIR_SCRATCH.y;
    normals[i * 3 + 2] = DIR_SCRATCH.z;

    const dist = Math.hypot(dx, dy, dz) * invAoR;
    const hT = clamp01(0.5 + dy * invAoR * 0.55);
    const ao = 0.62 + 0.38 * clamp01(dist * 0.85 + 0.14);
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
 * Build a gracefully arched pinnate palm frond card extending outward along local `+Z`
 * with natural parabolic gravity arch & V-fold leaflet droop (paired with `palmFrondMap`).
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
): BufferGeometry {
  const raw = new PlaneGeometry(width, length, 2, 5);
  const pos = raw.attributes['position']!;
  const uv = raw.attributes['uv']!;

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const ly = pos.getY(i);
    const t = clamp01((ly + length * 0.5) / Math.max(1e-4, length));
    const sideFrac = Math.abs(lx) / Math.max(1e-4, width * 0.5);
    const archY = Math.sin(t * Math.PI * 0.72) * riseH - t * t * droopH;
    const leafletDroop = -sideFrac * width * 0.14 * (0.35 + 0.65 * Math.sin(t * Math.PI));
    pos.setXYZ(i, lx, archY + leafletDroop, t * length);
    uv.setY(i, t);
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

  const gPos = geo.attributes['position']!;
  const gNorm = geo.attributes['normal']!;
  const colors = new Float32Array(gPos.count * 3);
  COL_BOT.setHex(baseHex);
  COL_TOP.setHex(tipHex);

  for (let i = 0; i < gPos.count; i++) {
    DIR_SCRATCH.set(gNorm.getX(i), Math.abs(gNorm.getY(i)) + 0.65, gNorm.getZ(i)).normalize();
    gNorm.setXYZ(i, DIR_SCRATCH.x, DIR_SCRATCH.y, DIR_SCRATCH.z);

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

/**
 * Populate an organic multi-card broadleaf jungle clump (ring of outward-cupped sprigs +
 * sunlit upper crown card) so karst cliffs & bushes read as real foliage from every angle!
 */
function pushLeafClusterCards(
  cards: BufferGeometry[],
  cx: number,
  cy: number,
  cz: number,
  spreadXZ: number,
  spreadY: number,
  count: number,
  cardW: number,
  cardH: number,
  botHex: number,
  topHex: number,
  aoRadius: number,
  seedPhase: number,
): void {
  for (let i = 0; i < count; i++) {
    const frac = i / count;
    const a = frac * Math.PI * 2 + seedPhase;
    const radial = spreadXZ * (0.38 + 0.42 * ((i % 2) * 0.75 + 0.25));
    const lift = ((i % 3) - 1) * spreadY * 0.42;
    const tilt = -0.34 - (i % 2) * 0.34;
    const roll = ((i % 3) - 1) * 0.22;
    const wScale = 0.88 + (i % 3) * 0.11;
    cards.push(
      buildCurvedLeafCard(
        cardW * wScale,
        cardH * (0.9 + ((i + 1) % 2) * 0.16),
        0.34,
        cx + Math.cos(a) * radial,
        cy + lift,
        cz + Math.sin(a) * radial,
        tilt,
        -a + Math.PI * 0.5,
        roll,
        botHex,
        topHex,
        cx,
        cy - spreadY * 0.3,
        cz,
        aoRadius,
      ),
    );
  }
  // Sunlit upward crown cap sprig so high-angle camera views never see a hollow center
  cards.push(
    buildCurvedLeafCard(
      cardW * 1.06,
      cardH * 0.96,
      0.38,
      cx,
      cy + spreadY * 0.42,
      cz,
      -1.26,
      seedPhase * 1.7,
      0.14,
      botHex,
      topHex,
      cx,
      cy - spreadY * 0.2,
      cz,
      aoRadius,
    ),
  );
}

/**
 * Commit alpha-tested botanical foliage cards onto `parent` with real-time sun shadow casting
 * and receiving (`transparent: false, alphaTest: 0.42`), registering local geometry & material
 * in `worldGeos` / `worldMats` while never disposing shared singleton textures.
 */
function commitFoliageCards(
  parent: Group,
  cards: BufferGeometry[],
  tex: CanvasTexture | null,
  worldGeos: BufferGeometry[],
  worldMats: Material[],
  roughness = 0.78,
): Mesh | null {
  if (cards.length === 0) return null;
  const geo = mergeParts(cards);
  const mat = new MeshStandardMaterial({
    vertexColors: true,
    roughness,
    metalness: 0.02,
    envMapIntensity: 0.65,
    side: DoubleSide,
    ...(tex ? { map: tex, alphaTest: 0.42, transparent: false } : {}),
  });
  worldGeos.push(geo);
  worldMats.push(mat);
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

/** Build a realistic desert oasis date palm with curved bark trunk, dates & arched feathered palm fronds! */
function pushDesertPalm(
  trunkParts: BufferGeometry[],
  frondCards: BufferGeometry[],
  x: number,
  baseY: number,
  z: number,
  height: number,
  leanX: number,
  leanZ: number,
): void {
  const segs = 5;
  let px = x;
  let py = baseY;
  let pz = z;
  for (let s = 0; s < segs; s++) {
    const t1 = (s + 1) / segs;
    const nx = x + leanX * t1 * t1;
    const ny = baseY + height * t1;
    const nz = z + leanZ * t1 * t1;
    const rBot = 0.42 - s * 0.055;
    const rTop = 0.36 - s * 0.055;
    trunkParts.push(bakeStrut(px, py, pz, nx, ny, nz, rBot, rTop, 0x7c5432, 0xb08052, 7));
    px = nx;
    py = ny;
    pz = nz;
  }

  // Date/coconut clusters tucked naturally beneath the palm crown
  for (let c = 0; c < 3; c++) {
    const ca = (c / 3) * Math.PI * 2 + 0.4;
    trunkParts.push(
      bakePart(
        new SphereGeometry(0.24, 7, 6),
        0x523018,
        0x8a582e,
        px + Math.cos(ca) * 0.32,
        py - 0.25,
        pz + Math.sin(ca) * 0.32,
        0,
        0,
        0,
        1.0,
        1.15,
        1.0,
      ),
    );
  }

  // 9 gracefully arched feathered pinnate fronds (5 sweeping outer + 4 rising crown fronds)
  const scale = height / 6.2;
  for (let f = 0; f < 5; f++) {
    const a = (f / 5) * Math.PI * 2 + 0.18;
    frondCards.push(
      buildArchedFrondCard(
        1.65 * scale,
        3.55 * scale + (f % 2) * 0.25,
        1.1 * scale,
        1.55 * scale,
        px,
        py + 0.04,
        pz,
        a,
        0.04,
        (f % 2 === 0 ? 1 : -1) * 0.12,
        0xd8ecc0,
        0xffffff,
      ),
    );
  }
  for (let f = 0; f < 4; f++) {
    const a = (f / 4) * Math.PI * 2 + 0.65;
    frondCards.push(
      buildArchedFrondCard(
        1.45 * scale,
        2.85 * scale,
        1.55 * scale,
        0.88 * scale,
        px,
        py + 0.18,
        pz,
        a,
        -0.22,
        0,
        0xe6f6d0,
        0xffffff,
      ),
    );
  }
}

/** Build a lush mountain pine tree with bark trunk and layered feathery evergreen conifer bough cards! */
function pushMountainPine(
  trunkParts: BufferGeometry[],
  boughCards: BufferGeometry[],
  x: number,
  baseY: number,
  z: number,
  scale: number,
): void {
  trunkParts.push(
    bakePart(
      new CylinderGeometry(0.1 * scale, 0.28 * scale, 3.8 * scale, 7),
      0x5a3a22,
      0x805636,
      x,
      baseY + 1.9 * scale,
      z,
    ),
  );
  // 3 tapering tiers of feathery drooping evergreen conifer needle bough sprays
  const tiers: readonly { y: number; r: number; w: number; h: number; count: number }[] = [
    { y: 1.85, r: 0.32, w: 2.35, h: 2.15, count: 5 },
    { y: 2.95, r: 0.24, w: 1.9, h: 1.85, count: 4 },
    { y: 3.95, r: 0.14, w: 1.4, h: 1.55, count: 3 },
  ];
  for (let t = 0; t < tiers.length; t++) {
    const tier = tiers[t]!;
    for (let k = 0; k < tier.count; k++) {
      const a = (k / tier.count) * Math.PI * 2 + t * 0.72;
      const isUpper = t === tiers.length - 1;
      boughCards.push(
        buildCurvedLeafCard(
          tier.w * scale,
          tier.h * scale,
          isUpper ? 0.24 : -0.32,
          x + Math.cos(a) * tier.r * scale,
          baseY + tier.y * scale,
          z + Math.sin(a) * tier.r * scale,
          isUpper ? -0.42 : 1.92,
          -a + Math.PI * 0.5,
          0,
          0x8cbca8,
          0xe2f5e8,
          x,
          baseY + 2.8 * scale,
          z,
          2.2 * scale,
          !isUpper,
        ),
      );
    }
  }
}

/** Dispatch any of the 8 Real-World Wonder monument builders. */
export function populateRealWorldWonder(kind: RealWorldWonderKind, ctx: WonderBuildContext): void {
  switch (kind) {
    case 'eiffel_tower':
      populateEiffelTower(ctx);
      break;
    case 'great_pyramid':
      populateGreatPyramid(ctx);
      break;
    case 'great_wall':
      populateGreatWall(ctx);
      break;
    case 'taj_mahal':
      populateTajMahal(ctx);
      break;
    case 'roman_colosseum':
      populateRomanColosseum(ctx);
      break;
    case 'statue_of_liberty':
      populateStatueOfLiberty(ctx);
      break;
    case 'sydney_opera':
      populateSydneyOpera(ctx);
      break;
    case 'ha_long_bay':
      populateHaLongBay(ctx);
      break;
  }
}

// =============================================================================
// 1. 🗼 Tháp Eiffel (Pháp) — ~46.5u tall!
// =============================================================================
export function populateEiffelTower(ctx: WonderBuildContext): void {
  const {
    root,
    staticParts,
    detailGroup,
    spinItems,
    pulseRings,
    spotlightItems,
    worldGeos,
    worldMats,
  } = ctx;

  ensureStaticAnchor(staticParts);

  const stoneParts: BufferGeometry[] = [];
  const lawnParts: BufferGeometry[] = [];
  const flowerParts: BufferGeometry[] = [];
  const ironParts: BufferGeometry[] = [];
  const goldParts: BufferGeometry[] = [];
  const lampGlobeParts: BufferGeometry[] = [];
  const fairyStaticParts: BufferGeometry[] = [];

  // Grand Parisian Champ-de-Mars stone plaza plinth & gravel cross-avenues (grounded at y = -0.52)
  stoneParts.push(
    bakePart(new CylinderGeometry(13.2, 13.7, 0.56, 16), 0xd4c9b8, 0xf0e7d8, 0, -0.24, 0),
    // Cross-shaped Parisian cream gravel avenues (N-S & E-W)
    bakePart(new BoxGeometry(4.4, 0.14, 24.4), 0xe6dac4, 0xf7f0e0, 0, 0.08, 0),
    bakePart(new BoxGeometry(24.4, 0.14, 4.4), 0xe6dac4, 0xf7f0e0, 0, 0.08, 0),
  );

  // 4 manicured Champ-de-Mars emerald lawn quadrants + boxwood hedges, warm Parisian flowerbeds & lamp posts
  const parisFlowerHexes: readonly [number, number][] = [
    [0xff5e9c, 0xffa6d0],
    [0xff9e44, 0xffe484],
    [0xa864fd, 0xe0b8ff],
    [0xff6b8b, 0xffd1dc],
  ];
  let qIdx = 0;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const qx = sx * 6.5;
      const qz = sz * 6.5;
      const [flBot, flTop] = parisFlowerHexes[qIdx % parisFlowerHexes.length]!;
      qIdx++;
      lawnParts.push(
        bakePart(new BoxGeometry(7.2, 0.14, 7.2), 0x267a44, 0x4db868, qx, 0.09, qz),
        // Boxwood trim hedges framing the paths
        bakePart(new BoxGeometry(6.8, 0.52, 0.65), 0x1c6135, 0x3b9e56, qx, 0.36, sz * 3.1),
        bakePart(new BoxGeometry(0.65, 0.52, 6.8), 0x1c6135, 0x3b9e56, sx * 3.1, 0.36, qz),
      );
      // Warm glowing Champ-de-Mars Parisian flowerbed ribbons along each lawn border
      for (let b = 0; b < 5; b++) {
        const offset = 3.6 + b * 1.45;
        flowerParts.push(
          bakePart(
            new SphereGeometry(0.42, 7, 5),
            flBot,
            flTop,
            sx * offset,
            0.34,
            sz * 3.85,
            0,
            0,
            0,
            1.15,
            0.68,
            1.15,
          ),
          bakePart(
            new SphereGeometry(0.42, 7, 5),
            flBot,
            flTop,
            sx * 3.85,
            0.34,
            sz * offset,
            0,
            0,
            0,
            1.15,
            0.68,
            1.15,
          ),
        );
      }
      // Parisian ornate iron streetlamp at outer corner
      ironParts.push(
        bakePart(
          new CylinderGeometry(0.12, 0.24, 3.6, 6),
          0x363b42,
          0x5c6370,
          sx * 10.6,
          1.8,
          sz * 10.6,
        ),
      );
      lampGlobeParts.push(
        bakePart(new SphereGeometry(0.48, 8, 6), 0xffd566, 0xfffef0, sx * 10.6, 3.82, sz * 10.6),
      );
      // Limestone masonry pier footings under each Eiffel leg
      stoneParts.push(
        bakePart(new BoxGeometry(3.2, 1.5, 3.2), 0xd1c5b2, 0xf2ebdc, sx * 7.0, 0.72, sz * 7.0),
      );
    }
  }

  // Authentic exponential Eiffel curve control levels: [y, halfSpan, chordRadius]
  const levels: readonly (readonly [number, number, number])[] = [
    [1.3, 7.0, 0.64],
    [4.4, 5.75, 0.56],
    [7.8, 4.65, 0.48],
    [11.0, 3.85, 0.42], // 1st deck
    [14.8, 3.05, 0.36],
    [18.5, 2.45, 0.32],
    [22.2, 1.98, 0.28], // 2nd deck
    [26.5, 1.48, 0.24],
    [31.0, 1.12, 0.21],
    [35.5, 0.88, 0.18],
    [40.4, 0.72, 0.16], // 3rd summit deck
  ];

  // Warm Parisian Eiffel bronze wrought-iron tones tuned for PBR agedMetal map multiplication
  const bronzeDark = 0x573f30;
  const bronzeMid = 0x805e48;
  const bronzeLight = 0xa88063;
  const goldTrim = 0xe8b948;
  const goldBright = 0xfff0a3;

  // 4 sweeping curved iron lattice legs + horizontal tie beams + X-lattice cross-bracing
  for (let i = 0; i < levels.length - 1; i++) {
    const [y0, s0, r0] = levels[i]!;
    const [y1, s1, r1] = levels[i + 1]!;
    const botHex = i < 3 ? bronzeDark : i < 6 ? bronzeMid : 0x735442;
    const topHex = i < 3 ? bronzeMid : bronzeLight;

    // 4 main outer corner chords + inner parallel chord for lower legs (authentic boxy lattice pier!)
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        ironParts.push(
          bakeStrut(sx * s0, y0, sz * s0, sx * s1, y1, sz * s1, r0, r1, botHex, topHex, 6),
        );
        if (i < 6) {
          const inset0 = i < 3 ? 1.55 : 0.92;
          const inset1 = i < 2 ? 1.42 : 0.75;
          const ix0 = sx * Math.max(0.4, s0 - inset0);
          const iz0 = sz * Math.max(0.4, s0 - inset0);
          const ix1 = sx * Math.max(0.35, s1 - inset1);
          const iz1 = sz * Math.max(0.35, s1 - inset1);
          ironParts.push(
            bakeStrut(ix0, y0, iz0, ix1, y1, iz1, r0 * 0.62, r1 * 0.62, botHex, topHex, 5),
            // Diagonal lattice webbing inside each leg
            bakeStrut(sx * s0, y0, sz * s0, ix1, y1, iz1, 0.16, 0.14, bronzeMid, bronzeLight, 4),
            bakeStrut(ix0, y0, iz0, sx * s1, y1, sz * s1, 0.16, 0.14, bronzeMid, bronzeLight, 4),
          );
        }
      }
    }

    // Cross-bracing X-trusses on all 4 faces above the 1st deck (i >= 3)
    if (i >= 3) {
      const braceR = i < 6 ? 0.17 : 0.13;
      const corners: readonly (readonly [number, number])[] = [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
      for (let f = 0; f < 4; f++) {
        const [ax, az] = corners[f]!;
        const [bx, bz] = corners[(f + 1) % 4]!;
        ironParts.push(
          // Horizontal tie beam at top of bay
          bakeStrut(
            ax * s1,
            y1,
            az * s1,
            bx * s1,
            y1,
            bz * s1,
            braceR,
            braceR,
            bronzeMid,
            bronzeLight,
            5,
          ),
          // X diagonals
          bakeStrut(
            ax * s0,
            y0,
            az * s0,
            bx * s1,
            y1,
            bz * s1,
            braceR * 0.85,
            braceR * 0.85,
            bronzeDark,
            bronzeLight,
            4,
          ),
          bakeStrut(
            bx * s0,
            y0,
            bz * s0,
            ax * s1,
            y1,
            az * s1,
            braceR * 0.85,
            braceR * 0.85,
            bronzeDark,
            bronzeLight,
            4,
          ),
        );
      }
    }
  }

  // Iconic decorative semicircular wrought-iron arches spanning all 4 faces under the 1st deck!
  for (let f = 0; f < 4; f++) {
    const yaw = f * (Math.PI * 0.5);
    const cx = Math.sin(yaw) * 5.2;
    const cz = Math.cos(yaw) * 5.2;
    ironParts.push(
      bakePart(
        new TorusGeometry(4.8, 0.44, 7, 22, Math.PI),
        bronzeDark,
        bronzeLight,
        cx,
        2.8,
        cz,
        0,
        yaw,
        0,
        1.0,
        1.22,
        1.0,
      ),
    );
    goldParts.push(
      bakePart(
        new TorusGeometry(4.05, 0.22, 6, 18, Math.PI),
        goldTrim,
        goldBright,
        cx,
        2.9,
        cz,
        0,
        yaw,
        0,
        1.0,
        1.2,
        1.0,
      ),
    );
  }

  // 1st Observation Deck (y = 10.7..12.6) with Parisian pavilion windows & ornate golden railing
  ironParts.push(
    bakePart(new BoxGeometry(10.6, 0.85, 10.6), bronzeDark, bronzeMid, 0, 11.0, 0),
    bakePart(new BoxGeometry(9.0, 1.15, 9.0), 0x5c4334, 0xf2d48a, 0, 12.15, 0),
  );
  goldParts.push(
    bakePart(new BoxGeometry(11.1, 0.36, 11.1), goldTrim, goldBright, 0, 11.55, 0),
    bakePart(new BoxGeometry(10.8, 0.28, 10.8), goldTrim, goldBright, 0, 12.75, 0),
  );
  // 2nd Observation Deck (y = 21.8..23.5) with double gallery & golden railing
  ironParts.push(
    bakePart(new BoxGeometry(6.8, 0.72, 6.8), bronzeDark, bronzeMid, 0, 22.1, 0),
    bakePart(new BoxGeometry(5.2, 0.9, 5.2), 0x5c4334, 0xf5da95, 0, 23.08, 0),
  );
  goldParts.push(
    bakePart(new BoxGeometry(7.2, 0.3, 7.2), goldTrim, goldBright, 0, 22.58, 0),
    bakePart(new BoxGeometry(6.2, 0.24, 6.2), goldTrim, goldBright, 0, 23.58, 0),
  );

  // 3rd Summit Observation Deck, Golden Cupola & Radio Broadcast Spire reaching y = 46.5u!
  ironParts.push(
    bakePart(new CylinderGeometry(1.75, 1.4, 1.35, 12), bronzeMid, bronzeLight, 0, 40.9, 0),
    bakePart(new CylinderGeometry(0.14, 0.32, 4.2, 8), 0x8c7560, 0xfff0c8, 0, 44.4, 0),
  );
  goldParts.push(
    bakePart(new TorusGeometry(1.82, 0.16, 6, 20), goldTrim, goldBright, 0, 41.6, 0, Math.PI / 2),
    bakePart(new SphereGeometry(1.22, 12, 10), goldTrim, goldBright, 0, 42.3, 0),
    bakePart(new OctahedronGeometry(0.45, 0), 0xffd700, 0xffffff, 0, 46.6, 0),
  );

  // Hundreds of warm golden Parisian fairy-lights studding all 4 bronze lattice legs, arches & decks!
  for (let i = 0; i < levels.length - 1; i++) {
    const [y0, s0] = levels[i]!;
    const [y1, s1] = levels[i + 1]!;
    const subs = i < 6 ? 4 : 3;
    for (let k = 0; k < subs; k++) {
      const f = (k + 0.5) / subs;
      const ly = y0 + (y1 - y0) * f;
      const ls = s0 + (s1 - s0) * f + 0.28;
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          fairyStaticParts.push(
            bakePart(
              new OctahedronGeometry(0.22, 0),
              0xffd048,
              0xfffef0,
              sx * ls,
              ly,
              sz * ls,
            ),
          );
        }
      }
    }
  }
  // Golden fairy-light rim beads encircling the 1st & 2nd observation decks + all 4 base arches
  const deckFairySpecs: readonly (readonly [number, number, number])[] = [
    [11.55, 5.65, 9],
    [12.75, 5.45, 9],
    [22.58, 3.68, 7],
    [23.58, 3.18, 6],
  ];
  for (const [dy, halfSpan, count] of deckFairySpecs) {
    for (let k = 0; k < count; k++) {
      const t = (k / (count - 1)) * 2 - 1;
      const p = t * halfSpan;
      fairyStaticParts.push(
        bakePart(new OctahedronGeometry(0.2, 0), 0xffcf40, 0xfffbe0, p, dy, halfSpan),
        bakePart(new OctahedronGeometry(0.2, 0), 0xffcf40, 0xfffbe0, p, dy, -halfSpan),
        bakePart(new OctahedronGeometry(0.2, 0), 0xffcf40, 0xfffbe0, halfSpan, dy, p),
        bakePart(new OctahedronGeometry(0.2, 0), 0xffcf40, 0xfffbe0, -halfSpan, dy, p),
      );
    }
  }
  for (let f = 0; f < 4; f++) {
    const yaw = f * (Math.PI * 0.5);
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    for (let k = 1; k <= 7; k++) {
      const a = (k / 8) * Math.PI;
      const localX = Math.cos(a) * 4.4;
      const localY = 2.9 + Math.sin(a) * 5.2;
      const wx = sinY * 5.3 + cosY * localX;
      const wz = cosY * 5.3 - sinY * localX;
      fairyStaticParts.push(
        bakePart(new OctahedronGeometry(0.21, 0), 0xffd552, 0xfffef2, wx, localY, wz),
      );
    }
  }

  // Commit PBR material buckets with world-scale box UVs & real-time shadows
  commitPbrBucket(
    root,
    stoneParts,
    {
      surface: 'stoneMasonry',
      tileWorldSize: 4.5,
      roughness: 0.82,
      metalness: 0.04,
      bumpScale: 0.2,
      envMapIntensity: 0.76,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    lawnParts,
    {
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.65,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    flowerParts,
    {
      roughness: 0.42,
      metalness: 0.04,
      emissive: 0xff80a8,
      emissiveIntensity: 0.34,
      envMapIntensity: 0.82,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    ironParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 3.5,
      roughness: 0.42,
      metalness: 0.62,
      bumpScale: 0.16,
      envMapIntensity: 1.1,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    goldParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 2.5,
      roughness: 0.2,
      metalness: 0.86,
      bumpScale: 0.08,
      emissive: 0xffb830,
      emissiveIntensity: 0.18,
      envMapIntensity: 1.32,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    lampGlobeParts,
    {
      roughness: 0.12,
      metalness: 0.08,
      emissive: 0xffd460,
      emissiveIntensity: 1.56,
      envMapIntensity: 1.1,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    fairyStaticParts,
    {
      roughness: 0.1,
      metalness: 0.08,
      emissive: 0xffd252,
      emissiveIntensity: 1.56,
      envMapIntensity: 1.1,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );

  // Animated 1: Rotating warm golden Paris summit spotlight beacon + radiant golden lighthouse halo!
  const beamParts: BufferGeometry[] = [
    bakePart(
      new ConeGeometry(3.8, 26, 12, 1, true),
      0xffdf75,
      0xfffef0,
      13.0,
      -2.2,
      0,
      0,
      0,
      Math.PI * 0.44,
    ),
    bakePart(
      new ConeGeometry(3.8, 26, 12, 1, true),
      0xffdf75,
      0xfffef0,
      -13.0,
      -2.2,
      0,
      0,
      0,
      -Math.PI * 0.44,
    ),
  ];
  const spotlightGeo = mergeParts(beamParts);
  const spotlightMat = new MeshBasicMaterial({
    color: 0xffec99,
    transparent: true,
    opacity: 0.24,
    side: DoubleSide,
    depthWrite: false,
  });
  worldGeos.push(spotlightGeo);
  worldMats.push(spotlightMat);
  const spotlightMesh = new Mesh(spotlightGeo, spotlightMat);
  spotlightMesh.position.y = 42.7;
  detailGroup.add(spotlightMesh);
  spotlightItems.push({ mesh: spotlightMesh, speed: 0.72, phase: 0.4 });

  const summitHaloMat = createHdrEmissiveMat(0xfffef2, 0xffd54f, 1.78, worldMats);
  const summitHaloGeo = bakePart(
    new TorusGeometry(2.35, 0.16, 6, 28),
    0xffd54f,
    0xffffff,
    0,
    0,
    0,
    Math.PI * 0.42,
  );
  const summitCoreGeo = bakePart(new OctahedronGeometry(0.92, 0), 0xffe478, 0xffffff);
  worldGeos.push(summitHaloGeo, summitCoreGeo);
  const summitHalo = new Mesh(summitHaloGeo, summitHaloMat);
  summitHalo.position.y = 42.7;
  detailGroup.add(summitHalo);
  spinItems.push(summitHalo);

  const summitCore = new Mesh(summitCoreGeo, summitHaloMat);
  summitCore.position.y = 42.7;
  detailGroup.add(summitCore);
  pulseRings.push(summitCore);

  // Animated 2: 44 Twinkling Champagne-Gold Parisian Star-Glints shimmering up all 4 legs & decks!
  const fairyLightGeo = bakePart(new OctahedronGeometry(0.38, 0), 0xffd552, 0xffffff);
  const fairyGlintMat = createHdrEmissiveMat(0xfffef4, 0xffd860, 1.82, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(fairyLightGeo);
  const lightTiers: readonly (readonly [number, number])[] = [
    [3.8, 6.3],
    [7.2, 4.95],
    [11.6, 5.55],
    [15.2, 3.25],
    [19.0, 2.55],
    [22.6, 3.65],
    [26.5, 1.65],
    [30.5, 1.28],
    [34.5, 1.04],
    [38.2, 0.88],
    [41.4, 1.9],
  ];
  for (let t = 0; t < lightTiers.length; t++) {
    const [ly, lSpan] = lightTiers[t]!;
    for (let c = 0; c < 4; c++) {
      const a = (c / 4) * Math.PI * 2 + Math.PI * 0.25 + (t % 2) * 0.14;
      const m = new Mesh(fairyLightGeo, fairyGlintMat);
      m.position.set(Math.cos(a) * lSpan, ly, Math.sin(a) * lSpan);
      detailGroup.add(m);
      pulseRings.push(m);
    }
  }
}

// =============================================================================
// 2. 🔺 Đại Kim Tự Tháp Giza (Ai Cập) — ~34.5u tall!
// =============================================================================
export function populateGreatPyramid(ctx: WonderBuildContext): void {
  const {
    root,
    staticParts,
    detailGroup,
    spinItems,
    bobItems,
    pulseRings,
    worldGeos,
    worldMats,
  } = ctx;

  ensureStaticAnchor(staticParts);

  const sandstoneParts: BufferGeometry[] = [];
  const goldParts: BufferGeometry[] = [];
  const lapisParts: BufferGeometry[] = [];
  const palmTrunkParts: BufferGeometry[] = [];
  const palmFrondParts: BufferGeometry[] = [];

  // Warm Sahara golden sand apron + stone ceremonial causeway (grounded at y = -0.52)
  sandstoneParts.push(
    bakePart(new CylinderGeometry(13.2, 13.7, 0.56, 20), 0xd49a48, 0xf7d68e, 0, -0.24, 0),
    bakePart(new BoxGeometry(4.8, 0.16, 11.2), 0xc9ac78, 0xf2dbb0, 0, 0.08, 7.6),
  );

  // Monumental Great Pyramid of Giza (centered at (0, 0, -2.0), rotated 45° so flat faces align N/S/E/W)
  const pyZ = -2.0;
  // Smooth inner limestone core + 9 crisp stepped sandstone courses climbing to y = 28.8
  sandstoneParts.push(
    bakePart(new ConeGeometry(12.2, 29.0, 4), 0xcf9242, 0xf5dc9d, 0, 14.5, pyZ, 0, Math.PI / 4, 0),
  );
  const steps = 9;
  for (let s = 0; s < steps; s++) {
    const t0 = s / steps;
    const t1 = (s + 1) / steps;
    const tierH = 28.6 / steps;
    const w = 17.6 * (1 - t0 * 0.83);
    const botHex = s % 2 === 0 ? 0xd49646 : 0xdea352;
    const topHex = s % 2 === 0 ? 0xf2d594 : 0xfae2a8;
    sandstoneParts.push(
      bakePart(
        new BoxGeometry(w, tierH + 0.06, w),
        botHex,
        topHex,
        0,
        tierH * (s + 0.5) + 0.04,
        pyZ,
      ),
    );
    // Crisp sandstone bevel band
    if (s < steps - 1) {
      const ledgeW = 17.6 * (1 - t1 * 0.83) + 0.35;
      sandstoneParts.push(
        bakePart(
          new BoxGeometry(ledgeW, 0.24, ledgeW),
          0xbf8438,
          0xe8ca86,
          0,
          tierH * (s + 1) + 0.04,
          pyZ,
        ),
      );
    }
  }

  // Gleaming Golden Electrum Capstone (Pyramidion) soaring from y = 28.5 to y = 34.6!
  goldParts.push(
    bakePart(new ConeGeometry(2.85, 6.1, 4), 0xe09b1a, 0xfff7b2, 0, 31.55, pyZ, 0, Math.PI / 4, 0),
  );

  // Megalithic Pharaoh Portal Entrance on +Z face
  sandstoneParts.push(
    bakePart(new BoxGeometry(4.2, 3.6, 1.8), 0xc48c44, 0xf0d290, 0, 1.8, pyZ + 8.6),
    bakePart(new BoxGeometry(4.8, 0.65, 2.2), 0xdca550, 0xffeaab, 0, 3.85, pyZ + 8.65),
  );
  lapisParts.push(
    bakePart(new BoxGeometry(2.0, 2.5, 1.92), 0x2b1e14, 0x4a3320, 0, 1.25, pyZ + 8.66),
  );

  // Companion Smaller Queen's Pyramid at front-left (-8.0, 0, 5.2) — ~10.8u tall!
  const qx = -8.0;
  const qz = 5.2;
  sandstoneParts.push(
    bakePart(new ConeGeometry(4.6, 10.4, 4), 0xcf9246, 0xf5d99b, qx, 5.2, qz, 0, Math.PI / 4, 0),
    bakePart(new BoxGeometry(6.6, 1.6, 6.6), 0xc7893e, 0xe8c67e, qx, 0.8, qz),
    bakePart(new BoxGeometry(5.1, 1.6, 5.1), 0xd49648, 0xf2d998, qx, 2.4, qz),
    bakePart(new BoxGeometry(3.6, 1.5, 3.6), 0xdea354, 0xf7e0a6, qx, 3.95, qz),
  );
  goldParts.push(
    bakePart(new ConeGeometry(1.15, 2.3, 4), 0xe6a622, 0xfff5a8, qx, 9.65, qz, 0, Math.PI / 4, 0),
  );

  // Stylized Great Sphinx Guardian Statue facing +Z at (6.8, 0, 5.6)!
  const sx = 6.8;
  const sz = 5.6;
  sandstoneParts.push(
    // Stone plinth
    bakePart(new BoxGeometry(4.2, 0.6, 7.2), 0xc28e4b, 0xe8c482, sx, 0.3, sz),
    // Crouching lion body & haunches
    bakePart(new BoxGeometry(2.7, 2.1, 4.4), 0xd49b4e, 0xf2d99e, sx, 1.65, sz - 0.8),
    bakePart(
      new SphereGeometry(1.35, 10, 8),
      0xcf954a,
      0xf0d190,
      sx,
      1.75,
      sz - 2.4,
      0,
      0,
      0,
      1.05,
      0.9,
      1.0,
    ),
    // Two outstretched guardian lion forepaws reaching toward +Z
    bakePart(new BoxGeometry(0.82, 0.72, 2.8), 0xcf954a, 0xf2d99e, sx - 0.88, 0.96, sz + 2.0),
    bakePart(new BoxGeometry(0.82, 0.72, 2.8), 0xcf954a, 0xf2d99e, sx + 0.88, 0.96, sz + 2.0),
    // Proud chest & sculpted Pharaoh head
    bakePart(new CylinderGeometry(1.05, 1.25, 2.4, 8), 0xd9a155, 0xf7dda2, sx, 2.7, sz + 0.9),
    bakePart(
      new SphereGeometry(1.05, 10, 8),
      0xdea75a,
      0xfae5b4,
      sx,
      4.15,
      sz + 1.05,
      0,
      0,
      0,
      0.9,
      1.1,
      0.95,
    ),
  );
  // Iconic royal striped lapis-blue and gold Nemes headdress + uraeus cobra!
  lapisParts.push(
    bakePart(new BoxGeometry(2.9, 1.95, 1.55), 0x1d4e89, 0x3b82c4, sx, 4.0, sz + 0.65),
    bakePart(new BoxGeometry(0.32, 0.85, 0.32), 0x1d4e89, 0xffd147, sx, 3.05, sz + 1.85),
  );
  goldParts.push(
    bakePart(new BoxGeometry(3.05, 0.34, 1.65), 0xe8a825, 0xfff099, sx, 4.55, sz + 0.65),
    bakePart(new BoxGeometry(3.05, 0.3, 1.65), 0xe8a825, 0xfff099, sx, 3.85, sz + 0.65),
    bakePart(new ConeGeometry(0.28, 0.75, 5), 0xffc83d, 0xfff6b0, sx, 5.15, sz + 1.3),
  );

  // Twin Sandstone Obelisks flanking the front causeway with gilded tips & glowing turquoise-gold hieroglyph veins!
  const hieroGeo = bakePart(new BoxGeometry(1.16, 0.42, 1.16), 0x38f6ff, 0xffea75);
  const hieroMat = createHdrEmissiveMat(0xfffef4, 0x38f6ff, 1.62, worldMats, {
    vertexColors: true,
  });
  const hieroVeinParts: BufferGeometry[] = [];
  worldGeos.push(hieroGeo);
  for (const side of [-1, 1]) {
    const ox = side * 3.4;
    const oz = 9.8;
    sandstoneParts.push(
      bakePart(new BoxGeometry(2.1, 0.7, 2.1), 0xc28b44, 0xe8ca8a, ox, 0.35, oz),
      bakePart(
        new CylinderGeometry(0.55, 0.82, 6.8, 4),
        0xd49a4e,
        0xf7dc9e,
        ox,
        4.1,
        oz,
        0,
        Math.PI / 4,
        0,
      ),
    );
    goldParts.push(
      bakePart(
        new ConeGeometry(0.55, 1.35, 4),
        0xe6a117,
        0xfff6a8,
        ox,
        8.15,
        oz,
        0,
        Math.PI / 4,
        0,
      ),
    );
    // Vertical glowing turquoise-gold hieroglyph light veins etched up all 4 faces of both obelisks!
    for (let f = 0; f < 4; f++) {
      const a = (f * Math.PI) / 2;
      hieroVeinParts.push(
        bakePart(
          new BoxGeometry(0.14, 5.4, 0.08),
          0x24f2ff,
          0xffdf68,
          ox + Math.sin(a) * 0.56,
          4.1,
          oz + Math.cos(a) * 0.56,
          0,
          a,
          0,
        ),
      );
    }
    for (let b = 0; b < 3; b++) {
      const band = new Mesh(hieroGeo, hieroMat);
      band.position.set(ox, 2.4 + b * 1.9, oz);
      band.scale.setScalar(1 - b * 0.1);
      detailGroup.add(band);
      pulseRings.push(band);
    }
  }

  // 6 Warm Flickering Egyptian Bronze Braziers lining both sides of the ceremonial stone causeway!
  const brazierFlameGeo = bakePart(new ConeGeometry(0.46, 1.45, 6), 0xff6b00, 0xfff59d);
  const brazierFlameMat = createHdrEmissiveMat(0xfffef0, 0xffaa2b, 1.74, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(brazierFlameGeo);
  for (const side of [-1, 1]) {
    for (const bz of [4.2, 7.2, 11.4]) {
      const bx = side * 2.85;
      goldParts.push(
        bakePart(new CylinderGeometry(0.16, 0.26, 1.45, 6), 0x6e4a1e, 0xd49a38, bx, 0.72, bz),
        bakePart(new CylinderGeometry(0.62, 0.28, 0.48, 8), 0x8a5c22, 0xffe066, bx, 1.62, bz),
      );
      const flame = new Mesh(brazierFlameGeo, brazierFlameMat);
      flame.position.set(bx, 2.45, bz);
      detailGroup.add(flame);
      pulseRings.push(flame);
    }
  }

  // Desert Oasis Date Palm Accents
  pushDesertPalm(palmTrunkParts, palmFrondParts, -10.8, 0.0, -0.6, 6.6, -1.2, 0.8);
  pushDesertPalm(palmTrunkParts, palmFrondParts, 10.6, 0.0, -0.4, 6.2, 1.1, 0.7);
  pushDesertPalm(palmTrunkParts, palmFrondParts, -9.2, 0.0, 9.6, 5.2, -0.8, 1.0);

  // Commit PBR material buckets with chiseled Egyptian sandstone, gleaming electrum & oasis palms
  commitPbrBucket(
    root,
    sandstoneParts,
    {
      surface: 'sandstone',
      tileWorldSize: 4.2,
      roughness: 0.86,
      metalness: 0.02,
      bumpScale: 0.22,
      envMapIntensity: 0.74,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    goldParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 2.5,
      roughness: 0.18,
      metalness: 0.88,
      bumpScale: 0.08,
      emissive: 0xffc038,
      emissiveIntensity: 0.26,
      envMapIntensity: 1.4,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    hieroVeinParts,
    {
      roughness: 0.12,
      metalness: 0.1,
      emissive: 0x38f6ff,
      emissiveIntensity: 1.56,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    lapisParts,
    {
      surface: 'marble',
      tileWorldSize: 2.2,
      roughness: 0.34,
      metalness: 0.12,
      bumpScale: 0.08,
      envMapIntensity: 0.9,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    palmTrunkParts,
    {
      surface: 'bark',
      tileWorldSize: 2.2,
      roughness: 0.86,
      metalness: 0.02,
      bumpScale: 0.22,
      envMapIntensity: 0.65,
    },
    worldGeos,
    worldMats,
  );
  commitFoliageCards(
    root,
    palmFrondParts,
    getBiomePropTextures().palmFrondMap,
    worldGeos,
    worldMats,
    0.76,
  );

  // Animated Solar Ra Ring & Radiant Electrum Capstone Halo crowning the Great Pyramid apex!
  const sunRingGeo = bakePart(
    new TorusGeometry(3.8, 0.22, 6, 32),
    0xffb703,
    0xfff8b8,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const sunOrbGeo = bakePart(new OctahedronGeometry(1.22, 0), 0xffd700, 0xffffff);
  const solarMat = createHdrEmissiveMat(0xfffef4, 0xffd24c, 1.76, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(sunRingGeo, sunOrbGeo);

  const sunRing = new Mesh(sunRingGeo, solarMat);
  sunRing.position.set(0, 34.4, pyZ);
  detailGroup.add(sunRing);
  spinItems.push(sunRing);

  const sunOrb = new Mesh(sunOrbGeo, solarMat);
  sunOrb.position.set(0, 36.2, pyZ);
  detailGroup.add(sunOrb);
  bobItems.push({ mesh: sunOrb, baseY: 36.2, phase: 0.5 });
}

// =============================================================================
// 3. 🏯 Vạn Lý Trường Thành (Trung Quốc) — ~27u tall!
// =============================================================================
export function populateGreatWall(ctx: WonderBuildContext): void {
  const { root, staticParts, detailGroup, bobItems, pulseRings, swayItems, worldGeos, worldMats } =
    ctx;

  ensureStaticAnchor(staticParts);

  const rockParts: BufferGeometry[] = [];
  const stoneParts: BufferGeometry[] = [];
  const roofParts: BufferGeometry[] = [];
  const lacquerParts: BufferGeometry[] = [];
  const goldParts: BufferGeometry[] = [];
  const warmWinParts: BufferGeometry[] = [];
  const pineTrunkParts: BufferGeometry[] = [];
  const pineFoliageParts: BufferGeometry[] = [];
  const lanternEaveCoords: [number, number, number][] = [];

  // Stepped terraced jade-and-granite mountain base (grounded at y = -0.52)
  rockParts.push(
    bakePart(new CylinderGeometry(13.0, 13.7, 0.6, 18), 0x457850, 0x6cb575, 0, -0.22, 0),
    // 3 sweeping rocky mountain ridge mounds rising beneath the S-curving wall
    bakePart(
      new ConeGeometry(9.2, 8.6, 8),
      0x59665e,
      0x8ca385,
      0,
      3.8,
      -4.4,
      0,
      0.3,
      0,
      1.4,
      1.0,
      0.9,
    ),
    bakePart(
      new ConeGeometry(6.8, 5.8, 7),
      0x526159,
      0x82997c,
      -9.2,
      2.4,
      2.2,
      0,
      0.8,
      0,
      1.1,
      1.0,
      0.95,
    ),
    bakePart(
      new ConeGeometry(6.8, 5.8, 7),
      0x526159,
      0x82997c,
      9.2,
      2.4,
      2.2,
      0,
      -0.6,
      0,
      1.1,
      1.0,
      0.95,
    ),
  );
  // Front ceremonial stone stairway rising to the mountain pass
  stoneParts.push(
    bakePart(new BoxGeometry(4.2, 0.36, 5.5), 0x9c968c, 0xded6c8, 0, 0.14, 7.8),
    bakePart(new BoxGeometry(3.6, 0.52, 3.4), 0x948e84, 0xd6cebe, 0, 0.58, 5.6),
  );

  // S-curve path waypoints across the mountain ridge: [x, baseY, z]
  const wallPts: readonly (readonly [number, number, number])[] = [
    [-11.8, 2.4, 4.2],
    [-9.6, 3.4, 1.6],
    [-7.2, 4.5, -1.2],
    [-4.8, 5.8, -3.2],
    [-2.4, 6.8, -4.0],
    [0.0, 7.2, -4.2],
    [2.4, 6.8, -4.0],
    [4.8, 5.8, -3.2],
    [7.2, 4.5, -1.2],
    [9.6, 3.4, 1.6],
    [11.8, 2.4, 4.2],
  ];

  // Build sweeping granite wall segments + crenellated battlements along BOTH edges!
  for (let i = 0; i < wallPts.length - 1; i++) {
    const [ax, ay, az] = wallPts[i]!;
    const [bx, by, bz] = wallPts[i + 1]!;
    const mx = (ax + bx) * 0.5;
    const my = (ay + by) * 0.5;
    const mz = (az + bz) * 0.5;
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz) + 0.55;
    const yaw = -Math.atan2(dz, dx);
    const wallH = my + 3.2;

    // Battered stone fortress body reaching cleanly below ground (-0.5)
    stoneParts.push(
      bakePart(
        new BoxGeometry(segLen, wallH + 0.6, 3.1),
        0x7d7870,
        0xd4ccbc,
        mx,
        (wallH - 0.6) * 0.5,
        mz,
        0,
        yaw,
        0,
      ),
      // Top stone rampart walkway
      bakePart(
        new BoxGeometry(segLen + 0.1, 0.35, 2.7),
        0xaba498,
        0xe6dfd0,
        mx,
        wallH - 0.1,
        mz,
        0,
        yaw,
        0,
      ),
    );

    // Crenellated battlements (merlons) along both front & rear parapet rims!
    const ux = dx / Math.max(1e-4, Math.hypot(dx, dz));
    const uz = dz / Math.max(1e-4, Math.hypot(dx, dz));
    const nx = -uz;
    const nz = ux;
    for (let m = 0; m < 3; m++) {
      const f = (m + 0.5) / 3;
      const cx = ax + dx * f;
      const cz = az + dz * f;
      const cy = ay + (by - ay) * f + 3.55;
      for (const side of [-1.32, 1.32]) {
        stoneParts.push(
          bakePart(
            new BoxGeometry(0.66, 0.88, 0.42),
            0x878279,
            0xded7c8,
            cx + nx * side,
            cy,
            cz + nz * side,
            0,
            yaw,
            0,
          ),
        );
      }
    }
  }

  // Helper to construct authentic multi-story Chinese Watchtower with upturned crimson-gold pagoda roof!
  const buildWatchtower = (
    tx: number,
    baseY: number,
    tz: number,
    scale: number,
    isHero: boolean,
  ): void => {
    const bw = 4.6 * scale;
    const bh = 6.2 * scale;
    const towerTop = baseY + bh;

    // Solid granite fortress tower base (anchored down into ridge)
    stoneParts.push(
      bakePart(
        new BoxGeometry(bw, bh + baseY + 0.6, bw),
        0x7a756d,
        0xd6cdbc,
        tx,
        (towerTop - 0.6) * 0.5,
        tz,
      ),
      // Stone gallery cornice & crenellated crown
      bakePart(
        new BoxGeometry(bw + 0.6, 0.45 * scale, bw + 0.6),
        0x969084,
        0xe8e0d0,
        tx,
        towerTop,
        tz,
      ),
    );
    // Warm candlelit golden watchtower arched windows on front (+Z) & back (-Z)
    warmWinParts.push(
      bakePart(
        new BoxGeometry(bw * 0.24, bh * 0.34, bw + 0.16),
        0xffa230,
        0xfff2a8,
        tx - bw * 0.22,
        baseY + bh * 0.52,
        tz,
      ),
      bakePart(
        new BoxGeometry(bw * 0.24, bh * 0.34, bw + 0.16),
        0xffa230,
        0xfff2a8,
        tx + bw * 0.22,
        baseY + bh * 0.52,
        tz,
      ),
    );

    // Upper crimson-lacquered wooden pavilion story + golden pillars
    const pavW = bw * 0.84;
    const pavH = 3.2 * scale;
    const pavY = towerTop + pavH * 0.5 + 0.2 * scale;
    lacquerParts.push(
      bakePart(new BoxGeometry(pavW, pavH, pavW), 0xa31f24, 0xe03d34, tx, pavY, tz),
    );
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        goldParts.push(
          bakePart(
            new CylinderGeometry(0.16 * scale, 0.18 * scale, pavH + 0.2, 6),
            0xd99b26,
            0xffe480,
            tx + sx * pavW * 0.48,
            pavY,
            tz + sz * pavW * 0.48,
          ),
        );
      }
    }

    // Sweeping upturned crimson-and-gold tiered Chinese pagoda roof!
    const roof1Y = towerTop + pavH + 0.35 * scale;
    roofParts.push(
      // Wide lower upturned eave skirt
      bakePart(
        new ConeGeometry(bw * 0.98, 2.2 * scale, 4),
        0xb02229,
        0xeb4a40,
        tx,
        roof1Y + 0.9 * scale,
        tz,
        0,
        Math.PI / 4,
        0,
      ),
    );
    goldParts.push(
      // Golden eave trim collar
      bakePart(
        new BoxGeometry(bw * 1.38, 0.26 * scale, bw * 1.38),
        0xd4961e,
        0xffe780,
        tx,
        roof1Y - 0.05 * scale,
        tz,
      ),
    );

    // Upturned gilded corner pagoda ridge eaves sweeping outward and upward on all 4 corners!
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const ex = tx + sx * bw * 0.9;
        const ey = roof1Y + 0.72 * scale;
        const ez = tz + sz * bw * 0.9;
        goldParts.push(
          bakeStrut(
            tx + sx * bw * 0.56,
            roof1Y + 0.04 * scale,
            tz + sz * bw * 0.56,
            ex,
            ey,
            ez,
            0.26 * scale,
            0.12 * scale,
            0xe0a224,
            0xfff4a8,
            5,
          ),
        );
        // Hang a glowing crimson-gold Chinese silk palace lantern beneath every upturned watchtower eave!
        lanternEaveCoords.push([ex, ey - 0.85 * scale, ez]);
      }
    }

    if (isHero) {
      // Second upper imperial pagoda story + golden ridge crest soaring to y ~ 27u!
      const pav2Y = roof1Y + 2.6 * scale;
      const roof2Y = pav2Y + 1.45 * scale;
      lacquerParts.push(
        bakePart(
          new BoxGeometry(pavW * 0.74, 2.4 * scale, pavW * 0.74),
          0xa82026,
          0xe64236,
          tx,
          pav2Y,
          tz,
        ),
      );
      roofParts.push(
        bakePart(
          new ConeGeometry(bw * 0.76, 2.6 * scale, 4),
          0xbd262c,
          0xffd154,
          tx,
          roof2Y + 1.35 * scale,
          tz,
          0,
          Math.PI / 4,
          0,
        ),
      );
      goldParts.push(
        bakePart(
          new BoxGeometry(bw * 1.02, 0.24 * scale, bw * 1.02),
          0xd99c22,
          0xffec8a,
          tx,
          roof2Y,
          tz,
        ),
        bakePart(
          new OctahedronGeometry(0.68 * scale, 0),
          0xffc830,
          0xfff9c4,
          tx,
          roof2Y + 3.05 * scale,
          tz,
        ),
      );
    } else {
      goldParts.push(
        bakePart(
          new OctahedronGeometry(0.48 * scale, 0),
          0xffc830,
          0xfff6b8,
          tx,
          roof1Y + 2.35 * scale,
          tz,
        ),
      );
    }
  };

  // 3 Iconic Watchtowers along the winding ridge: West, Tall Central Hero, East
  buildWatchtower(-9.8, 3.6, 2.4, 0.88, false);
  buildWatchtower(0.0, 7.4, -4.2, 1.18, true);
  buildWatchtower(9.8, 3.6, 2.4, 0.88, false);

  // Mountain pines dotting the jade slopes
  pushMountainPine(pineTrunkParts, pineFoliageParts, -6.4, 0.1, 6.2, 1.15);
  pushMountainPine(pineTrunkParts, pineFoliageParts, 6.6, 0.1, 6.4, 1.1);
  pushMountainPine(pineTrunkParts, pineFoliageParts, -10.8, 0.1, -3.2, 1.0);
  pushMountainPine(pineTrunkParts, pineFoliageParts, 10.8, 0.1, -3.0, 1.05);
  pushMountainPine(pineTrunkParts, pineFoliageParts, 0.0, 0.2, 1.2, 0.92);

  // Animated 1: Roaring warm HDR beacon fire braziers + rising glowing fire embers flanking the hero tower!
  const flameGeo = bakePart(new ConeGeometry(0.88, 2.8, 7), 0xff4500, 0xfff8b0);
  const flameMat = createHdrEmissiveMat(0xfffef0, 0xff8c1a, 1.82, worldMats, {
    vertexColors: true,
  });
  const emberGeo = bakePart(new OctahedronGeometry(0.24, 0), 0xffb300, 0xfffef0);
  worldGeos.push(flameGeo, emberGeo);
  for (const side of [-4.2, 4.2]) {
    goldParts.push(
      bakePart(new CylinderGeometry(0.88, 0.52, 1.18, 8), 0x4f3c32, 0xd49b38, side, 10.6, -3.6),
    );
    const flame = new Mesh(flameGeo, flameMat);
    flame.position.set(side, 12.35, -3.6);
    detailGroup.add(flame);
    pulseRings.push(flame);

    for (let e = 0; e < 2; e++) {
      const ember = new Mesh(emberGeo, flameMat);
      const ey = 14.3 + e * 1.1;
      ember.position.set(side + (e === 0 ? -0.35 : 0.35), ey, -3.6);
      detailGroup.add(ember);
      bobItems.push({ mesh: ember, baseY: ey, phase: e * 1.7 + side });
    }
  }

  // Animated 1b: 16 Glowing Crimson-Gold Chinese Palace Lanterns draped along watchtower eaves & ramparts!
  const palaceLanternGeo = buildChineseLanternGeo(1.08);
  const palaceLanternMat = createHdrEmissiveMat(0xfff4e0, 0xff6b24, 1.58, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(palaceLanternGeo);
  // Add 4 rampart lanterns along the sweeping S-curve wall
  lanternEaveCoords.push([-6.0, 8.6, -2.0], [-2.8, 10.4, -3.5], [2.8, 10.4, -3.5], [6.0, 8.6, -2.0]);
  for (let i = 0; i < lanternEaveCoords.length; i++) {
    const [lx, ly, lz] = lanternEaveCoords[i]!;
    const lantern = new Mesh(palaceLanternGeo, palaceLanternMat);
    lantern.position.set(lx, ly, lz);
    detailGroup.add(lantern);
    swayItems.push({
      mesh: lantern,
      baseRotY: i * 0.5,
      swayAmp: 0.22,
      speed: 2.4 + (i % 3) * 0.3,
      phase: i * 0.85,
    });
  }

  // Animated 2: 6 Fluttering Crimson & Gold Imperial Silk Banners (sunlit PBR cloth!)
  const bannerGeo = bakePart(new PlaneGeometry(1.4, 2.4), 0xc41620, 0xffd154, 0.7, 0, 0);
  const bannerMat = new MeshStandardMaterial({
    vertexColors: true,
    emissive: 0x7a1a12,
    emissiveIntensity: 0.2,
    roughness: 0.52,
    metalness: 0.06,
    side: DoubleSide,
  });
  worldGeos.push(bannerGeo);
  worldMats.push(bannerMat);

  const flagPosts: readonly (readonly [number, number, number])[] = [
    [-3.1, 14.8, -1.6],
    [3.1, 14.8, -1.6],
    [-11.8, 9.2, 4.3],
    [11.8, 9.2, 4.3],
    [-7.2, 9.6, -1.0],
    [7.2, 9.6, -1.0],
  ];
  for (let i = 0; i < flagPosts.length; i++) {
    const [fx, fy, fz] = flagPosts[i]!;
    lacquerParts.push(
      bakePart(new CylinderGeometry(0.08, 0.1, 3.6, 5), 0x7a5130, 0xffcf54, fx, fy - 0.8, fz),
    );
    const flag = new Mesh(bannerGeo, bannerMat);
    flag.position.set(fx, fy + 0.1, fz);
    flag.castShadow = true;
    flag.receiveShadow = true;
    detailGroup.add(flag);
    swayItems.push({
      mesh: flag,
      baseRotY: 0.25,
      swayAmp: 0.34,
      speed: 3.8 + (i % 3) * 0.4,
      phase: i * 1.1,
    });
  }

  // Commit PBR material buckets for Great Wall masonry, pagoda roof tiles & granite mountain ridge
  commitPbrBucket(
    root,
    rockParts,
    {
      surface: 'rock',
      tileWorldSize: 5.0,
      roughness: 0.88,
      metalness: 0.03,
      bumpScale: 0.28,
      envMapIntensity: 0.68,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    stoneParts,
    {
      surface: 'stoneMasonry',
      tileWorldSize: 4.0,
      roughness: 0.84,
      metalness: 0.04,
      bumpScale: 0.22,
      envMapIntensity: 0.76,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    roofParts,
    {
      surface: 'roofSlate',
      tileWorldSize: 2.8,
      roughness: 0.42,
      metalness: 0.1,
      bumpScale: 0.18,
      envMapIntensity: 0.95,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    lacquerParts,
    {
      surface: 'bark',
      tileWorldSize: 2.6,
      roughness: 0.48,
      metalness: 0.08,
      bumpScale: 0.1,
      envMapIntensity: 0.85,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    goldParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 2.2,
      roughness: 0.22,
      metalness: 0.84,
      bumpScale: 0.08,
      emissive: 0xffb830,
      emissiveIntensity: 0.14,
      envMapIntensity: 1.28,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    warmWinParts,
    {
      roughness: 0.14,
      metalness: 0.06,
      emissive: 0xffb840,
      emissiveIntensity: 1.44,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    pineTrunkParts,
    {
      surface: 'bark',
      tileWorldSize: 2.2,
      roughness: 0.86,
      metalness: 0.02,
      bumpScale: 0.22,
      envMapIntensity: 0.65,
    },
    worldGeos,
    worldMats,
  );
  commitFoliageCards(
    root,
    pineFoliageParts,
    getBiomePropTextures().pineNeedleMap,
    worldGeos,
    worldMats,
    0.78,
  );
}

// =============================================================================
// 4. 🕌 Đền Taj Mahal (Ấn Độ) — ~36.5u tall!
// =============================================================================
export function populateTajMahal(ctx: WonderBuildContext): void {
  const {
    root,
    staticParts,
    detailGroup,
    bobItems,
    pulseRings,
    glideItems,
    worldGeos,
    worldMats,
  } = ctx;

  ensureStaticAnchor(staticParts);

  const marbleParts: BufferGeometry[] = [];
  const sandstoneParts: BufferGeometry[] = [];
  const goldParts: BufferGeometry[] = [];
  const iwanGlowParts: BufferGeometry[] = [];
  const lawnParts: BufferGeometry[] = [];
  const cypressCards: BufferGeometry[] = [];
  const trunkParts: BufferGeometry[] = [];

  // Symmetrical Mughal Charbagh garden courtyard plinth (grounded at y = -0.52)
  sandstoneParts.push(
    bakePart(new CylinderGeometry(13.2, 13.7, 0.56, 20), 0xc77d61, 0xf0e1ce, 0, -0.24, 0),
  );
  lawnParts.push(
    // Emerald lawn garden beds flanking the reflecting pool (+Z side)
    bakePart(new BoxGeometry(4.4, 0.14, 9.2), 0x227842, 0x4db868, -4.6, 0.09, 6.2),
    bakePart(new BoxGeometry(4.4, 0.14, 9.2), 0x227842, 0x4db868, 4.6, 0.09, 6.2),
  );
  marbleParts.push(
    // White marble promenades flanking the reflecting pool
    bakePart(new BoxGeometry(1.1, 0.16, 10.2), 0xede8de, 0xffffff, -1.85, 0.1, 6.4),
    bakePart(new BoxGeometry(1.1, 0.16, 10.2), 0xede8de, 0xffffff, 1.85, 0.1, 6.4),
    // Central marble lotus fountain platform inside the pool
    bakePart(new BoxGeometry(1.3, 0.28, 1.3), 0xf0ece3, 0xffffff, 0, 0.16, 6.6),
  );

  // Mirror-Reflective Turquoise Mughal Reflecting Pool (PBR waterNormal ripples & sky IBL!)
  const poolGeo = generateBoxUVs(new BoxGeometry(2.6, 0.24, 10.2), 4.0);
  const poolMat = applyPbrSurface(
    new MeshStandardMaterial({
      color: 0x1fc2d4,
      emissive: 0x0a4d5c,
      emissiveIntensity: 0.14,
      roughness: 0.08,
      metalness: 0.14,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 0.92,
    }),
    'waterNormal',
    { normalScale: 0.44, envMapIntensity: 1.4 },
  );
  worldGeos.push(poolGeo);
  worldMats.push(poolMat);
  const poolMesh = new Mesh(poolGeo, poolMat);
  poolMesh.position.set(0, 0.08, 6.4);
  poolMesh.castShadow = false;
  poolMesh.receiveShadow = true;
  root.add(poolMesh);

  // 8 Symmetrical slender emerald Mughal Cypress Trees (organic layered leafy cypress cards!)
  const cypressTiers: readonly { y: number; r: number; w: number; h: number; cards: number }[] = [
    { y: 1.45, r: 0.42, w: 1.15, h: 1.45, cards: 4 },
    { y: 2.4, r: 0.36, w: 1.05, h: 1.4, cards: 4 },
    { y: 3.3, r: 0.25, w: 0.86, h: 1.32, cards: 3 },
    { y: 4.15, r: 0.12, w: 0.64, h: 1.15, cards: 3 },
  ];
  for (const side of [-1, 1]) {
    for (let k = 0; k < 4; k++) {
      const cx = side * 3.45;
      const cz = 2.6 + k * 2.55;
      trunkParts.push(
        bakePart(new CylinderGeometry(0.06, 0.18, 4.0, 6), 0x5c3e26, 0x7d583a, cx, 2.05, cz),
      );
      for (let t = 0; t < cypressTiers.length; t++) {
        const tier = cypressTiers[t]!;
        for (let c = 0; c < tier.cards; c++) {
          const a = (c / tier.cards) * Math.PI * 2 + t * 0.78 + k * 0.5;
          cypressCards.push(
            buildCurvedLeafCard(
              tier.w,
              tier.h,
              0.2,
              cx + Math.cos(a) * tier.r,
              tier.y,
              cz + Math.sin(a) * tier.r,
              -0.22,
              -a + Math.PI * 0.5,
              0,
              0x164a2a,
              0x489e56,
              cx,
              2.65,
              cz,
              1.65,
            ),
          );
        }
      }
    }
  }

  // Raised White-Marble Terrace Plinth (at z = -3.8)
  const tz = -3.8;
  marbleParts.push(
    bakePart(new BoxGeometry(17.6, 2.5, 12.6), 0xebe5da, 0xffffff, 0, 1.25, tz),
    // Front marble ceremonial steps leading up to the terrace
    bakePart(new BoxGeometry(4.0, 0.85, 1.2), 0xede8dd, 0xffffff, 0, 0.42, tz + 6.9),
    bakePart(new BoxGeometry(3.6, 1.65, 0.9), 0xf0ece3, 0xffffff, 0, 0.85, tz + 6.5),
  );
  goldParts.push(bakePart(new BoxGeometry(18.0, 0.28, 13.0), 0xdcb45c, 0xfff3ba, 0, 2.56, tz));

  // White-Marble Main Mausoleum (chamfered octagonal-square body, y = 2.6..12.8)
  const baseY = 2.6;
  marbleParts.push(
    bakePart(new BoxGeometry(10.0, 10.0, 10.0), 0xf0ebe2, 0xffffff, 0, baseY + 5.0, tz),
  );
  goldParts.push(
    // Decorative roof balustrade & golden cornice
    bakePart(new BoxGeometry(10.5, 0.42, 10.5), 0xdcb255, 0xfff5c2, 0, baseY + 10.2, tz),
  );

  // Iconic Central Pishtaq Archways (Iwans) + Side Stacked Niches on all 4 faces!
  for (let f = 0; f < 4; f++) {
    const yaw = f * (Math.PI * 0.5);
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const px = fx * 5.05;
    const pz = tz + fz * 5.05;
    // Tall projecting pishtaq frame rising slightly above roofline
    marbleParts.push(
      bakePart(
        new BoxGeometry(4.8, 11.4, 0.52),
        0xf2eee6,
        0xffffff,
        px,
        baseY + 5.7,
        pz,
        0,
        yaw,
        0,
      ),
    );
    // Golden inlaid calligraphy border around the grand iwan
    goldParts.push(
      bakePart(
        new BoxGeometry(4.3, 0.24, 0.62),
        0xd4a03c,
        0xffea8a,
        px,
        baseY + 10.8,
        pz,
        0,
        yaw,
        0,
      ),
    );
    // Warm carved sandstone shadow surround framing each candlelit golden iwan archway for crisp contrast!
    sandstoneParts.push(
      bakePart(
        new BoxGeometry(3.45, 6.45, 0.58),
        0x7a563b,
        0xb88a58,
        px,
        baseY + 3.25,
        pz,
        0,
        yaw,
        0,
      ),
    );
    // Recessed warm candlelit golden-amber iwan archways & flanking stacked niches!
    iwanGlowParts.push(
      bakePart(new BoxGeometry(2.82, 5.85, 0.72), 0xe6881c, 0xffe48c, px, baseY + 3.15, pz, 0, yaw, 0),
      bakePart(
        new CylinderGeometry(1.42, 1.42, 0.74, 14),
        0xf09624,
        0xffec9e,
        px,
        baseY + 6.15,
        pz,
        Math.PI / 2,
        yaw,
        0,
      ),
      bakePart(
        new BoxGeometry(1.26, 2.48, 0.44),
        0xe08218,
        0xffdf82,
        px - fz * 3.55,
        baseY + 2.3,
        pz + fx * 3.55,
        0,
        yaw,
        0,
      ),
      bakePart(
        new BoxGeometry(1.26, 2.48, 0.44),
        0xe08218,
        0xffdf82,
        px + fz * 3.55,
        baseY + 2.3,
        pz - fx * 3.55,
        0,
        yaw,
        0,
      ),
      bakePart(
        new BoxGeometry(1.26, 2.48, 0.44),
        0xe08218,
        0xffdf82,
        px - fz * 3.55,
        baseY + 6.6,
        pz + fx * 3.55,
        0,
        yaw,
        0,
      ),
      bakePart(
        new BoxGeometry(1.26, 2.48, 0.44),
        0xe08218,
        0xffdf82,
        px + fz * 3.55,
        baseY + 6.6,
        pz - fx * 3.55,
        0,
        yaw,
        0,
      ),
    );
    // Hanging golden Mughal sanctuary lamp suspended inside each grand iwan arch!
    goldParts.push(
      bakePart(
        new CylinderGeometry(0.05, 0.05, 1.6, 5),
        0xd9a028,
        0xfff2a8,
        px + fx * 0.25,
        baseY + 6.6,
        pz + fz * 0.25,
      ),
    );
    iwanGlowParts.push(
      bakePart(
        new OctahedronGeometry(0.36, 0),
        0xffd248,
        0xffffff,
        px + fx * 0.25,
        baseY + 5.65,
        pz + fz * 0.25,
      ),
    );
  }

  // Grand Bulbous Lotus Onion Dome (true Mughal LatheGeometry!) soaring to y = 36.4u!
  const onionProfile: Vector2[] = [
    new Vector2(3.65, 0.0),
    new Vector2(3.7, 3.2), // cylindrical drum
    new Vector2(4.45, 5.4), // bulbous swell
    new Vector2(4.55, 7.6), // widest lotus belly
    new Vector2(3.85, 10.2),
    new Vector2(2.45, 12.6),
    new Vector2(1.05, 14.3),
    new Vector2(0.18, 15.6), // sharp lotus neck
  ];
  marbleParts.push(
    bakePart(new LatheGeometry(onionProfile, 24), 0xf0eae0, 0xffffff, 0, baseY + 10.3, tz),
  );
  // Golden lotus drum collar + gilded kalasha finial reaching y = 36.4u!
  goldParts.push(
    bakePart(
      new TorusGeometry(3.75, 0.22, 6, 28),
      0xd9a12b,
      0xfff0a3,
      0,
      baseY + 13.4,
      tz,
      Math.PI / 2,
    ),
    bakePart(new CylinderGeometry(0.16, 0.42, 4.8, 8), 0xd4961a, 0xfff5a8, 0, baseY + 27.6, tz),
    bakePart(new SphereGeometry(0.62, 10, 8), 0xe8ab20, 0xfff6b8, 0, baseY + 26.8, tz),
    bakePart(new SphereGeometry(0.42, 10, 8), 0xe8ab20, 0xfff6b8, 0, baseY + 28.5, tz),
    bakePart(new OctahedronGeometry(0.45, 0), 0xffd700, 0xffffff, 0, baseY + 30.6, tz),
  );

  // 4 Smaller Rooftop Chhatri Domes on the mausoleum corners
  const miniOnion: Vector2[] = [
    new Vector2(1.2, 0),
    new Vector2(1.48, 1.1),
    new Vector2(1.1, 2.3),
    new Vector2(0.15, 3.2),
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const cx = sx * 3.55;
      const cz = tz + sz * 3.55;
      marbleParts.push(
        bakePart(
          new CylinderGeometry(1.15, 1.25, 0.45, 8),
          0xede8dd,
          0xffffff,
          cx,
          baseY + 10.5,
          cz,
        ),
        bakePart(
          new CylinderGeometry(0.15, 0.16, 2.2, 6),
          0xf2ede3,
          0xffffff,
          cx - 0.85,
          baseY + 11.7,
          cz - 0.85,
        ),
        bakePart(
          new CylinderGeometry(0.15, 0.16, 2.2, 6),
          0xf2ede3,
          0xffffff,
          cx + 0.85,
          baseY + 11.7,
          cz - 0.85,
        ),
        bakePart(
          new CylinderGeometry(0.15, 0.16, 2.2, 6),
          0xf2ede3,
          0xffffff,
          cx - 0.85,
          baseY + 11.7,
          cz + 0.85,
        ),
        bakePart(
          new CylinderGeometry(0.15, 0.16, 2.2, 6),
          0xf2ede3,
          0xffffff,
          cx + 0.85,
          baseY + 11.7,
          cz + 0.85,
        ),
        bakePart(new LatheGeometry(miniOnion, 14), 0xf0ece3, 0xffffff, cx, baseY + 12.75, cz),
      );
      goldParts.push(
        bakePart(new ConeGeometry(0.18, 1.15, 6), 0xdfa322, 0xfff5a8, cx, baseY + 16.4, cz),
      );
    }
  }

  // 4 Slender Corner Minarets with 3 tiered marble balconies & domed cupolas!
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const mx = sx * 7.8;
      const mz = tz + sz * 5.4;
      marbleParts.push(
        bakePart(new CylinderGeometry(0.92, 1.18, 1.6, 8), 0xebe5da, 0xffffff, mx, baseY + 0.8, mz),
        bakePart(
          new CylinderGeometry(0.62, 0.92, 15.2, 12),
          0xf0ebe2,
          0xffffff,
          mx,
          baseY + 9.0,
          mz,
        ),
        // Open cupola + white dome
        bakePart(
          new CylinderGeometry(0.58, 0.62, 1.5, 8),
          0xf5f1ea,
          0xffffff,
          mx,
          baseY + 17.3,
          mz,
        ),
        bakePart(new SphereGeometry(0.72, 10, 8), 0xf2ede4, 0xffffff, mx, baseY + 18.4, mz),
      );
      // 3 projecting circular gilded viewing balconies + pinnacle
      goldParts.push(
        bakePart(
          new TorusGeometry(0.95, 0.18, 6, 18),
          0xdcb45c,
          0xfff6cc,
          mx,
          baseY + 5.8,
          mz,
          Math.PI / 2,
        ),
        bakePart(
          new TorusGeometry(0.86, 0.17, 6, 18),
          0xdcb45c,
          0xfff6cc,
          mx,
          baseY + 10.5,
          mz,
          Math.PI / 2,
        ),
        bakePart(
          new TorusGeometry(0.78, 0.16, 6, 18),
          0xdcb45c,
          0xfff6cc,
          mx,
          baseY + 15.2,
          mz,
          Math.PI / 2,
        ),
        bakePart(new ConeGeometry(0.14, 1.35, 6), 0xe0a320, 0xfff5a8, mx, baseY + 19.6, mz),
      );
    }
  }

  // Commit warm sunlit Makrana alabaster marble, gilded finials, candlelit iwans & cypresses
  commitPbrBucket(
    root,
    marbleParts,
    {
      surface: 'marble',
      tileWorldSize: 4.5,
      color: 0xf0e5d4,
      roughness: 0.28,
      metalness: 0.05,
      bumpScale: 0.12,
      emissive: 0xffe8c8,
      emissiveIntensity: 0.025,
      envMapIntensity: 0.92,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    iwanGlowParts,
    {
      roughness: 0.14,
      metalness: 0.06,
      emissive: 0xffa62e,
      emissiveIntensity: 1.46,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    sandstoneParts,
    {
      surface: 'sandstone',
      tileWorldSize: 4.5,
      roughness: 0.82,
      metalness: 0.04,
      bumpScale: 0.18,
      envMapIntensity: 0.74,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    goldParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 2.0,
      roughness: 0.16,
      metalness: 0.88,
      bumpScale: 0.06,
      emissive: 0xffc040,
      emissiveIntensity: 0.18,
      envMapIntensity: 1.4,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    trunkParts,
    {
      surface: 'bark',
      tileWorldSize: 2.0,
      roughness: 0.86,
      metalness: 0.02,
      bumpScale: 0.2,
      envMapIntensity: 0.65,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    lawnParts,
    {
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.65,
    },
    worldGeos,
    worldMats,
  );
  commitFoliageCards(
    root,
    cypressCards,
    getBiomePropTextures().broadleafLeafMap,
    worldGeos,
    worldMats,
    0.76,
  );

  // Animated reflecting pool water ripples + 8 floating glowing lotus lamps drifting on the Mughal pool!
  const rippleGeo = bakePart(
    new TorusGeometry(0.95, 0.08, 6, 20),
    0x7ef8ff,
    0xffffff,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const rippleMat = createHdrEmissiveMat(0xeaffff, 0x70f8ff, 1.42, worldMats, {
    vertexColors: true,
    transparent: true,
    opacity: 0.76,
    depthWrite: false,
  });
  const poolLotusGeo = buildFloatingWaterLanternGeo(0xff7cb8, 0xffe4f2, 0xffd248, 0.82);
  const poolLotusMat = createHdrEmissiveMat(0xfffef4, 0xffbe52, 1.58, worldMats, {
    vertexColors: true,
  });
  const skyLanternGeo = bakePart(new OctahedronGeometry(0.42, 0), 0xffcf48, 0xfffef0);
  worldGeos.push(rippleGeo, poolLotusGeo, skyLanternGeo);

  for (const rz of [3.8, 6.6, 9.4]) {
    const rip = new Mesh(rippleGeo, rippleMat);
    rip.position.set(0, 0.24, rz);
    detailGroup.add(rip);
    pulseRings.push(rip);
  }
  const poolLotusSpots: readonly [number, number][] = [
    [-0.68, 2.3],
    [0.64, 3.1],
    [-0.58, 4.4],
    [0.66, 5.2],
    [-0.62, 7.8],
    [0.62, 8.6],
    [-0.55, 9.8],
    [0.58, 10.6],
  ];
  for (let i = 0; i < poolLotusSpots.length; i++) {
    const [lx, lz] = poolLotusSpots[i]!;
    const lotus = new Mesh(poolLotusGeo, poolLotusMat);
    detailGroup.add(lotus);
    glideItems.push({
      mesh: lotus,
      baseX: lx,
      baseY: 0.22,
      baseZ: lz,
      ampX: 0.14,
      ampZ: 0.22,
      speed: 0.55 + (i % 3) * 0.14,
      phase: i * 1.15,
      baseRotY: i * 0.7,
      rockAmp: 0.05,
    });
  }
  for (let i = 0; i < 4; i++) {
    const lt = new Mesh(skyLanternGeo, poolLotusMat);
    const ly = 3.2 + (i % 2) * 0.6;
    lt.position.set((i % 2 === 0 ? -1 : 1) * 2.2, ly, 4.0 + Math.floor(i / 2) * 4.8);
    detailGroup.add(lt);
    bobItems.push({ mesh: lt, baseY: ly, phase: i * 1.4 });
  }
}

// =============================================================================
// 5. 🏛️ Đấu Trường La Mã Colosseum (Ý) — ~26u tall!
// =============================================================================
export function populateRomanColosseum(ctx: WonderBuildContext): void {
  const { root, staticParts, detailGroup, pulseRings, swayItems, worldGeos, worldMats } = ctx;

  ensureStaticAnchor(staticParts);

  const travertineParts: BufferGeometry[] = [];
  const sandParts: BufferGeometry[] = [];
  const recessParts: BufferGeometry[] = [];
  const galleryGlowParts: BufferGeometry[] = [];
  const metalParts: BufferGeometry[] = [];
  const archTorchCoords: [number, number, number][] = [];
  const atticPennantCoords: [number, number, number, number][] = [];

  const rx = 11.4;
  const rz = 9.2;

  // Warm travertine oval plaza plinth + sandy inner arena floor (grounded at y = -0.52)
  travertineParts.push(
    bakePart(new CylinderGeometry(13.0, 13.6, 0.56, 28), 0xc9b38f, 0xf0e1c7, 0, -0.24, 0),
  );
  sandParts.push(
    // Sandy ochre Roman arena floor
    bakePart(
      new CylinderGeometry(1.0, 1.0, 0.24, 24),
      0xdcb674,
      0xf7dca6,
      0,
      0.08,
      0,
      0,
      0,
      0,
      6.4,
      1.0,
      4.9,
    ),
  );

  // Subtle radiating subterranean Hypogeum stone walls inside the sandy arena floor
  for (let h = 0; h < 6; h++) {
    const a = (h / 6) * Math.PI;
    travertineParts.push(
      bakePart(new BoxGeometry(7.2, 0.34, 0.32), 0xab8f66, 0xd4ba92, 0, 0.24, 0, 0, a, 0),
    );
  }
  travertineParts.push(
    bakePart(
      new TorusGeometry(1.0, 0.08, 6, 24),
      0xab8f66,
      0xd9c098,
      0,
      0.28,
      0,
      Math.PI / 2,
      0,
      0,
      3.5,
      2.6,
      1.0,
    ),
  );

  // 3 stepped travertine inner amphitheater seating bowls (Cavea)
  for (let s = 0; s < 3; s++) {
    const scaleX = 7.4 + s * 1.15;
    const scaleZ = 5.8 + s * 0.95;
    const seatY = 1.4 + s * 2.2;
    travertineParts.push(
      bakePart(
        new TorusGeometry(1.0, 0.14, 6, 32),
        0xbfa175,
        0xebd8b4,
        0,
        seatY,
        0,
        Math.PI / 2,
        0,
        0,
        scaleX,
        scaleZ,
        1.5,
      ),
    );
  }

  // Authentic 24-bay Oval Travertine Colonnade (3 stacked arched tiers + iconic taller 4th Northern Facade!)
  const bays = 24;
  const tierH = 5.2;

  for (let i = 0; i < bays; i++) {
    const t0 = (i / bays) * Math.PI * 2;
    const t1 = ((i + 1) / bays) * Math.PI * 2;
    const tm = (t0 + t1) * 0.5;
    const sinM = Math.sin(tm);

    // Authentic Colosseum silhouette: Northern/back arc (sinM <= 0.15, -Z side!) has FULL 4 stories (25.8u tall!),
    // transitioning smoothly down to 2 dramatic stepped ruin tiers on the Southern (+Z) front so the arena is visible!
    const maxStories = sinM < -0.1 ? 4 : sinM < 0.32 ? 3 : 2;

    const x0 = Math.cos(t0) * rx;
    const z0 = Math.sin(t0) * rz;
    const x1 = Math.cos(t1) * rx;
    const z1 = Math.sin(t1) * rz;
    const mx = (x0 + x1) * 0.5;
    const mz = (z0 + z1) * 0.5;
    const bayW = Math.hypot(x1 - x0, z1 - z0);
    const tangentYaw = -Math.atan2(z1 - z0, x1 - x0);

    for (let st = 0; st < maxStories; st++) {
      const yBase = st * tierH;
      const wallBotHex = st === 0 ? 0xb39366 : st === 1 ? 0xc4a374 : st === 2 ? 0xd1b386 : 0xdcbf94;
      const wallTopHex = st === 0 ? 0xdec294 : st === 1 ? 0xebd1a4 : st === 2 ? 0xf5deb4 : 0xfae8c4;

      if (st < 3) {
        // Travertine pier at bay start + arched cornice spandrel + dark recessed Roman arch window!
        travertineParts.push(
          // Vertical travertine pier column
          bakePart(
            new BoxGeometry(0.92, tierH, 1.55),
            wallBotHex,
            wallTopHex,
            x0,
            yBase + tierH * 0.5,
            z0,
            0,
            tangentYaw,
            0,
          ),
          // Engaged classical half-column on outer face
          bakePart(
            new CylinderGeometry(0.32, 0.36, tierH - 0.5, 7),
            wallTopHex,
            0xfaebd0,
            x0 * 1.045,
            yBase + tierH * 0.5,
            z0 * 1.045,
          ),
          // Projecting horizontal travertine cornice slab crowning each tier
          bakePart(
            new BoxGeometry(bayW + 0.36, 0.85, 1.85),
            wallBotHex,
            0xf7e4c0,
            mx,
            yBase + tierH - 0.38,
            mz,
            0,
            tangentYaw,
            0,
          ),
          // Semicircular travertine arch brow framing top of window
          bakePart(
            new TorusGeometry(bayW * 0.33, 0.24, 6, 12, Math.PI),
            wallTopHex,
            0xfaead0,
            mx * 1.01,
            yBase + tierH * 0.56,
            mz * 1.01,
            0,
            tangentYaw,
            0,
          ),
        );
        // Deep shadowed arched opening recess + warm golden torchlight glowing softly from within every gallery bay!
        recessParts.push(
          bakePart(
            new BoxGeometry(bayW * 0.62, tierH * 0.68, 0.62),
            0x2b2019,
            0x4d3a2c,
            mx * 0.985,
            yBase + tierH * 0.38,
            mz * 0.985,
            0,
            tangentYaw,
            0,
          ),
        );
        galleryGlowParts.push(
          bakePart(
            new BoxGeometry(bayW * 0.44, tierH * 0.44, 0.72),
            0xff8c1a,
            0xffe484,
            mx * 0.975,
            yBase + tierH * 0.4,
            mz * 0.975,
            0,
            tangentYaw,
            0,
          ),
        );
        if ((i + st) % 3 === 0 && st < 2) {
          archTorchCoords.push([mx * 0.96, yBase + tierH * 0.46, mz * 0.96]);
        }
        if (st > 0) {
          // Classical stone balustrade parapet along the base of upper arcade galleries
          travertineParts.push(
            bakePart(
              new BoxGeometry(bayW + 0.12, 1.05, 1.56),
              wallBotHex,
              wallTopHex,
              mx,
              yBase + 0.52,
              mz,
              0,
              tangentYaw,
              0,
            ),
          );
        }
      } else {
        // Iconic 4th Attic Story on the Outer Northern Facade (reaching y = 25.8u!)
        const atticH = 6.2;
        const atticY = yBase + atticH * 0.5;
        travertineParts.push(
          bakePart(
            new BoxGeometry(bayW + 0.28, atticH, 1.42),
            wallBotHex,
            wallTopHex,
            mx,
            atticY,
            mz,
            0,
            tangentYaw,
            0,
          ),
          // Bold upper crowning entablature
          bakePart(
            new BoxGeometry(bayW + 0.42, 0.78, 1.88),
            0xc4a274,
            0xfaecd0,
            mx,
            yBase + atticH + 0.15,
            mz,
            0,
            tangentYaw,
            0,
          ),
        );
        recessParts.push(
          // Square attic clerestory window recess
          bakePart(
            new BoxGeometry(bayW * 0.38, 1.85, 1.5),
            0x2e221a,
            0x523e30,
            mx,
            atticY - 0.3,
            mz,
            0,
            tangentYaw,
            0,
          ),
        );
        metalParts.push(
          // Velarium mast corbel
          bakePart(
            new CylinderGeometry(0.12, 0.14, 3.4, 5),
            0x7a5432,
            0xd4a059,
            mx * 1.03,
            yBase + atticH + 1.9,
            mz * 1.03,
          ),
        );
        if (i % 2 === 0) {
          atticPennantCoords.push([mx * 1.03, yBase + atticH + 2.55, mz * 1.03, tangentYaw]);
        }
      }
    }
  }

  // Animated 1: Warm HDR Roman Torches ringing the +Z entrance plaza + flickering gallery arch torches!
  const torchFlameGeo = bakePart(new ConeGeometry(0.5, 1.75, 6), 0xff5200, 0xfff5a8);
  const archFlameGeo = bakePart(new OctahedronGeometry(0.32, 0), 0xff9800, 0xfffef0);
  const torchFlameMat = createHdrEmissiveMat(0xfffef0, 0xffa028, 1.74, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(torchFlameGeo, archFlameGeo);
  const torchAngles: readonly number[] = [0.22, 0.34, 0.44, 0.56, 0.66, 0.78];
  for (let i = 0; i < torchAngles.length; i++) {
    const a = torchAngles[i]! * Math.PI;
    const tx = Math.cos(a) * (rx + 1.8);
    const tz = Math.sin(a) * (rz + 1.8);
    metalParts.push(
      bakePart(new CylinderGeometry(0.18, 0.28, 3.0, 6), 0x5c4738, 0xab8254, tx, 1.5, tz),
      bakePart(new CylinderGeometry(0.55, 0.25, 0.55, 8), 0x4f3c2e, 0xdca33e, tx, 3.15, tz),
    );
    const flame = new Mesh(torchFlameGeo, torchFlameMat);
    flame.position.set(tx, 4.18, tz);
    detailGroup.add(flame);
    pulseRings.push(flame);
  }
  for (let i = 0; i < archTorchCoords.length; i++) {
    const [ax, ay, az] = archTorchCoords[i]!;
    const aFlame = new Mesh(archFlameGeo, torchFlameMat);
    aFlame.position.set(ax, ay, az);
    detailGroup.add(aFlame);
    pulseRings.push(aFlame);
  }

  // Animated 2: Fluttering crimson-gold Roman Imperial Standards & Attic Velarium Pennants!
  const stdGeo = bakePart(new PlaneGeometry(1.3, 2.2), 0xb81822, 0xffd54f, 0.65, 0, 0);
  const atticFlagGeo = bakePart(new PlaneGeometry(1.5, 0.85), 0xc41c28, 0xffe066, 0.75, 0, 0);
  const stdMat = new MeshStandardMaterial({
    vertexColors: true,
    emissive: 0x7c1814,
    emissiveIntensity: 0.22,
    roughness: 0.52,
    metalness: 0.08,
    side: DoubleSide,
  });
  worldGeos.push(stdGeo, atticFlagGeo);
  worldMats.push(stdMat);
  for (const side of [-2.8, 2.8]) {
    metalParts.push(
      bakePart(new CylinderGeometry(0.1, 0.12, 6.2, 6), 0x996c38, 0xffd75e, side, 3.1, rz + 2.2),
    );
    const flag = new Mesh(stdGeo, stdMat);
    flag.position.set(side, 4.8, rz + 2.2);
    flag.castShadow = true;
    flag.receiveShadow = true;
    detailGroup.add(flag);
    swayItems.push({
      mesh: flag,
      baseRotY: 0.15,
      swayAmp: 0.28,
      speed: 3.4,
      phase: side,
    });
  }
  for (let i = 0; i < atticPennantCoords.length; i++) {
    const [px, py, pz, baseYaw] = atticPennantCoords[i]!;
    const pennant = new Mesh(atticFlagGeo, stdMat);
    pennant.position.set(px, py, pz);
    detailGroup.add(pennant);
    swayItems.push({
      mesh: pennant,
      baseRotY: baseYaw,
      swayAmp: 0.34,
      speed: 3.8 + (i % 3) * 0.4,
      phase: i * 0.9,
    });
  }

  // Commit weathered travertine stone ashlar, shadowed arch recesses, glowing gallery bays & bronze hardware
  commitPbrBucket(
    root,
    travertineParts,
    {
      surface: 'stoneMasonry',
      tileWorldSize: 4.2,
      roughness: 0.82,
      metalness: 0.04,
      bumpScale: 0.24,
      envMapIntensity: 0.76,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    sandParts,
    {
      surface: 'sandstone',
      tileWorldSize: 5.0,
      roughness: 0.9,
      metalness: 0.02,
      bumpScale: 0.2,
      envMapIntensity: 0.66,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    recessParts,
    {
      surface: 'stoneMasonry',
      tileWorldSize: 3.5,
      roughness: 0.92,
      metalness: 0.02,
      bumpScale: 0.26,
      envMapIntensity: 0.48,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    galleryGlowParts,
    {
      roughness: 0.14,
      metalness: 0.05,
      emissive: 0xffa830,
      emissiveIntensity: 1.42,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    metalParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 2.2,
      roughness: 0.34,
      metalness: 0.72,
      bumpScale: 0.12,
      envMapIntensity: 1.12,
    },
    worldGeos,
    worldMats,
  );
}

// =============================================================================
// 6. 🗽 Tượng Nữ Thần Tự Do (Hoa Kỳ) — ~44.5u tall!
// =============================================================================
export function populateStatueOfLiberty(ctx: WonderBuildContext): void {
  const {
    root,
    staticParts,
    detailGroup,
    spinItems,
    bobItems,
    pulseRings,
    worldGeos,
    worldMats,
  } = ctx;

  ensureStaticAnchor(staticParts);

  const graniteParts: BufferGeometry[] = [];
  const lawnParts: BufferGeometry[] = [];
  const copperParts: BufferGeometry[] = [];
  const goldParts: BufferGeometry[] = [];

  // Shimmering New York Harbor translucent water ring (grounded at y = -0.52)
  const harborGeo = generateBoxUVs(new CylinderGeometry(13.4, 13.7, 0.42, 32), 6.0);
  const harborMat = applyPbrSurface(
    new MeshStandardMaterial({
      color: 0x1a82a8,
      emissive: 0x093b4f,
      emissiveIntensity: 0.12,
      roughness: 0.1,
      metalness: 0.14,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.92,
    }),
    'waterNormal',
    { normalScale: 0.52, envMapIntensity: 1.35 },
  );
  worldGeos.push(harborGeo);
  worldMats.push(harborMat);
  const harborMesh = new Mesh(harborGeo, harborMat);
  harborMesh.position.y = -0.29;
  harborMesh.castShadow = false;
  harborMesh.receiveShadow = true;
  root.add(harborMesh);

  // Iconic 11-pointed Star-Shaped Fort Wood Granite Island Plinth!
  graniteParts.push(
    bakePart(new CylinderGeometry(7.8, 8.6, 2.8, 11), 0x827a6f, 0xd1c7b8, 0, 0.9, 0),
  );
  lawnParts.push(
    // Emerald island lawn terrace crowning Fort Wood
    bakePart(new CylinderGeometry(7.5, 7.6, 0.28, 11), 0x2c7d4b, 0x57bd72, 0, 2.38, 0),
  );
  // 11 flat-topped triangular granite star-fortress bastions radiating outward!
  for (let k = 0; k < 11; k++) {
    const a = (k / 11) * Math.PI * 2;
    const bx = Math.cos(a) * 8.1;
    const bz = Math.sin(a) * 8.1;
    graniteParts.push(
      bakePart(
        new CylinderGeometry(2.25, 2.55, 2.75, 3),
        0x7d756a,
        0xd4cab8,
        bx,
        0.9,
        bz,
        0,
        Math.PI * 0.5 - a,
        0,
        1.0,
        1.0,
        1.45,
      ),
    );
  }

  // Tall Classical Granite Pedestal (y = 2.4..16.4)
  graniteParts.push(
    // Stepped granite base
    bakePart(new BoxGeometry(8.2, 2.4, 8.2), 0x9c9488, 0xdcd4c7, 0, 3.6, 0),
    bakePart(new BoxGeometry(7.0, 2.2, 7.0), 0xa8a094, 0xe6ded2, 0, 5.9, 0),
    // Main neoclassical granite shaft with recessed dark colonnade niches
    bakePart(new BoxGeometry(5.8, 7.2, 5.8), 0xb5ada1, 0xf0e9de, 0, 10.6, 0),
    // Projecting classical cornice + upper plinth
    bakePart(new BoxGeometry(6.6, 0.95, 6.6), 0xa69e92, 0xf5eee3, 0, 14.65, 0),
    bakePart(new BoxGeometry(5.0, 1.35, 5.0), 0xa8a094, 0xebe3d7, 0, 15.75, 0),
  );
  // Classical recessed arches & decorative shields on all 4 pedestal faces
  for (let f = 0; f < 4; f++) {
    const yaw = f * (Math.PI * 0.5);
    const px = Math.sin(yaw) * 2.95;
    const pz = Math.cos(yaw) * 2.95;
    graniteParts.push(
      bakePart(new BoxGeometry(3.6, 1.5, 0.32), 0x544e46, 0x82786c, px, 12.6, pz, 0, yaw, 0),
      bakePart(new BoxGeometry(2.2, 2.8, 0.3), 0x615a50, 0x8f8578, px, 9.2, pz, 0, yaw, 0),
    );
  }

  // Iconic Oxidized Sea-Green Verdigris Copper Lady Liberty (y = 16.4..44.5u!)
  const patinaDark = 0x459c87;
  const patinaMid = 0x67ccaf;
  const patinaLight = 0x9ef2d9;

  // Flowing draped classical robe (flared skirt + sculpted vertical robe folds + toga sash!)
  copperParts.push(
    bakePart(new CylinderGeometry(2.15, 3.15, 9.5, 14), patinaDark, patinaMid, 0, 21.1, 0),
    bakePart(new CylinderGeometry(1.75, 2.25, 6.2, 12), patinaMid, patinaLight, 0, 28.6, 0),
    // Diagonal draped classical palla toga fold across torso
    bakePart(
      new CylinderGeometry(1.9, 2.35, 7.6, 10),
      patinaDark,
      patinaLight,
      0.25,
      26.2,
      0.38,
      0.08,
      0,
      -0.36,
      0.92,
      1.0,
      0.65,
    ),
  );
  // Sculpted vertical robe drapery flutes around the skirt
  for (let d = 0; d < 8; d++) {
    const a = (d / 8) * Math.PI * 2;
    copperParts.push(
      bakePart(
        new CylinderGeometry(0.28, 0.52, 9.2, 6),
        patinaDark,
        patinaLight,
        Math.cos(a) * 2.35,
        21.0,
        Math.sin(a) * 2.35,
      ),
    );
  }

  // Shoulders, serene neck, sculpted head & hair bun
  copperParts.push(
    bakePart(
      new SphereGeometry(2.15, 12, 10),
      patinaMid,
      patinaLight,
      0,
      31.3,
      0,
      0,
      0,
      0,
      1.15,
      0.58,
      0.78,
    ),
    bakePart(new CylinderGeometry(0.62, 0.75, 1.35, 8), patinaMid, patinaLight, 0, 32.5, 0.1),
    bakePart(
      new SphereGeometry(1.38, 14, 12),
      patinaMid,
      patinaLight,
      0,
      34.1,
      0.15,
      0,
      0,
      0,
      0.92,
      1.12,
      0.98,
    ),
    // Classical nose ridge & back hair chignon
    bakePart(new ConeGeometry(0.22, 0.65, 4), patinaLight, 0xb8fae4, 0, 34.05, 1.48, Math.PI * 0.4),
    bakePart(new SphereGeometry(0.82, 10, 8), patinaDark, patinaMid, 0, 33.7, -1.05),
  );

  // Iconic 7-Spike Radiant Crown fanning unmistakably around Lady Liberty's head!
  copperParts.push(
    bakePart(
      new TorusGeometry(1.42, 0.24, 6, 18, Math.PI * 1.18),
      patinaDark,
      patinaLight,
      0,
      34.95,
      0.55,
      0.24,
      0,
      -0.09,
    ),
  );
  for (let sp = 0; sp < 7; sp++) {
    const t = sp / 6; // 0..1 across crown arc
    const angle = (t - 0.5) * Math.PI * 0.88; // -80 deg to +80 deg
    const dirX = Math.sin(angle);
    const dirY = Math.cos(angle);
    copperParts.push(
      bakeStrut(
        dirX * 1.35,
        35.0 + dirY * 0.85,
        0.55,
        dirX * 3.55,
        35.0 + dirY * 2.95,
        0.85,
        0.24,
        0.04,
        patinaMid,
        0xc2fce9,
        5,
      ),
    );
  }

  // Left arm cradling the Independence Tablet (Tabula Ansata) toward +Z!
  copperParts.push(
    bakeStrut(-1.9, 31.1, 0.1, -2.55, 28.4, 0.85, 0.56, 0.44, patinaDark, patinaLight, 7),
    bakeStrut(-2.55, 28.4, 0.85, -1.75, 28.1, 1.85, 0.44, 0.36, patinaMid, patinaLight, 7),
    // Tabula Ansata verdigris tablet
    bakePart(
      new BoxGeometry(1.75, 2.75, 0.42),
      patinaDark,
      patinaLight,
      -1.65,
      28.6,
      1.95,
      -0.18,
      0.34,
      0.16,
    ),
    bakePart(
      new BoxGeometry(1.32, 2.2, 0.48),
      0x58b099,
      0xc0fce8,
      -1.65,
      28.6,
      1.95,
      -0.18,
      0.34,
      0.16,
    ),
  );

  // Right arm raised triumphantly skyward holding the gleaming gilded Torch!
  copperParts.push(
    bakeStrut(1.85, 31.2, 0.1, 2.55, 35.4, 0.35, 0.62, 0.48, patinaDark, patinaLight, 8),
    bakeStrut(2.55, 35.4, 0.35, 2.9, 39.2, 0.45, 0.48, 0.38, patinaMid, patinaLight, 8),
  );
  // Gleaming gold torch handle, ornate gilded balcony gallery & flame cup (y = 38.6..41.2)
  goldParts.push(
    bakePart(new CylinderGeometry(0.42, 0.24, 2.4, 8), 0x8a6428, 0xe8b038, 2.95, 39.8, 0.45),
    bakePart(new CylinderGeometry(1.18, 0.72, 0.85, 10), 0xb8852b, 0xffe066, 2.95, 41.0, 0.45),
    bakePart(
      new TorusGeometry(1.22, 0.14, 6, 18),
      0xebb02c,
      0xfff5ad,
      2.95,
      41.45,
      0.45,
      Math.PI / 2,
    ),
  );

  // Commit granite island/pedestal, verdigris copper statue, gold torch & island lawn buckets
  commitPbrBucket(
    root,
    graniteParts,
    {
      surface: 'stoneMasonry',
      tileWorldSize: 4.2,
      roughness: 0.84,
      metalness: 0.04,
      bumpScale: 0.2,
      envMapIntensity: 0.76,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    lawnParts,
    {
      roughness: 0.82,
      metalness: 0.02,
      envMapIntensity: 0.65,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    copperParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 3.2,
      roughness: 0.48,
      metalness: 0.36,
      bumpScale: 0.14,
      envMapIntensity: 0.95,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    goldParts,
    {
      surface: 'agedMetal',
      tileWorldSize: 2.0,
      roughness: 0.16,
      metalness: 0.9,
      bumpScale: 0.08,
      emissive: 0xffc438,
      emissiveIntensity: 0.24,
      envMapIntensity: 1.42,
    },
    worldGeos,
    worldMats,
  );

  // Animated 1: Radiant Sparkling Golden Sunburst Beacon Flame held aloft reaching y = 44.8u!
  const sunburstParts: BufferGeometry[] = [
    bakePart(new TorusGeometry(1.75, 0.14, 6, 24), 0xffd040, 0xfffef0),
  ];
  for (let r = 0; r < 8; r++) {
    const a = (r / 8) * Math.PI * 2;
    sunburstParts.push(
      bakePart(
        new ConeGeometry(0.18, 1.55, 5),
        0xffc830,
        0xffffff,
        Math.cos(a) * 2.15,
        Math.sin(a) * 2.15,
        0,
        0,
        0,
        a - Math.PI / 2,
      ),
    );
  }
  const torchCoreGeo = bakePart(new ConeGeometry(0.84, 3.35, 8), 0xff8800, 0xfffef0);
  const torchHaloGeo = mergeParts(sunburstParts);
  const sunburstMat = createHdrEmissiveMat(0xfffef4, 0xffcc40, 1.84, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(torchCoreGeo, torchHaloGeo);

  const torchFlame = new Mesh(torchCoreGeo, sunburstMat);
  torchFlame.position.set(2.95, 43.05, 0.45);
  detailGroup.add(torchFlame);
  pulseRings.push(torchFlame);

  const torchHalo = new Mesh(torchHaloGeo, sunburstMat);
  torchHalo.position.set(2.95, 42.95, 0.45);
  detailGroup.add(torchHalo);
  spinItems.push(torchHalo);

  // Animated 1b: Gleaming Golden Crown Halo Shimmer & 7 Sparkling Crown Spike Stars!
  const crownGlowMat = createHdrEmissiveMat(0xfffef2, 0xffd860, 1.62, worldMats, {
    vertexColors: true,
  });
  const crownArcGeo = bakePart(
    new TorusGeometry(1.52, 0.12, 6, 20, Math.PI * 1.15),
    0xffd54f,
    0xffffff,
    0,
    0,
    0,
    0.24,
    0,
    -0.08,
  );
  const crownStarGeo = bakePart(new OctahedronGeometry(0.32, 0), 0xffe066, 0xffffff);
  worldGeos.push(crownArcGeo, crownStarGeo);
  const crownHaloMesh = new Mesh(crownArcGeo, crownGlowMat);
  crownHaloMesh.position.set(0, 35.15, 0.62);
  detailGroup.add(crownHaloMesh);

  for (let sp = 0; sp < 7; sp++) {
    const t = sp / 6;
    const angle = (t - 0.5) * Math.PI * 0.88;
    const starTip = new Mesh(crownStarGeo, crownGlowMat);
    starTip.position.set(Math.sin(angle) * 3.6, 35.05 + Math.cos(angle) * 3.0, 0.88);
    detailGroup.add(starTip);
    pulseRings.push(starTip);
  }

  // Animated 2: Sparkling Harbour Light Reflections, Water Ripples & Star Sparkles around Fort Wood!
  const harborShimmerMat = createHdrEmissiveMat(0xeaffff, 0x70f6ff, 1.44, worldMats, {
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const waveRingGeo = bakePart(
    new TorusGeometry(11.4, 0.16, 6, 36),
    0x70ecff,
    0xffffff,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const goldReflectGeo = bakePart(
    new TorusGeometry(9.6, 0.12, 6, 32),
    0xffd866,
    0xfff8cc,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const sparkGeo = bakePart(new OctahedronGeometry(0.45, 0), 0x8efae0, 0xfff8b8);
  worldGeos.push(waveRingGeo, goldReflectGeo, sparkGeo);

  const waveRing = new Mesh(waveRingGeo, harborShimmerMat);
  waveRing.position.y = -0.05;
  detailGroup.add(waveRing);
  pulseRings.push(waveRing);

  const goldReflect = new Mesh(goldReflectGeo, crownGlowMat);
  goldReflect.position.y = -0.04;
  detailGroup.add(goldReflect);
  pulseRings.push(goldReflect);

  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI * 0.25;
    const sp = new Mesh(sparkGeo, i < 4 ? harborShimmerMat : sunburstMat);
    const sy = i < 4 ? 16.8 + (i % 2) * 1.4 : 44.4 + (i - 4) * 0.9;
    const sr = i < 4 ? 4.5 : 1.5;
    sp.position.set(
      (i < 4 ? 0 : 2.95) + Math.cos(a) * sr,
      sy,
      (i < 4 ? 0 : 0.45) + Math.sin(a) * sr,
    );
    detailGroup.add(sp);
    bobItems.push({ mesh: sp, baseY: sy, phase: i * 1.35 });
  }
}

// =============================================================================
// 7. ⛵ Nhà Hát Con Sò Sydney (Úc) — ~25.5u tall!
// =============================================================================
export function populateSydneyOpera(ctx: WonderBuildContext): void {
  const {
    root,
    staticParts,
    detailGroup,
    bobItems,
    pulseRings,
    glideItems,
    worldGeos,
    worldMats,
  } = ctx;

  ensureStaticAnchor(staticParts);

  const podiumParts: BufferGeometry[] = [];

  // Shimmering Turquoise Sydney Harbour Water Basin (grounded at y = -0.52)
  const bayGeo = generateBoxUVs(new CylinderGeometry(13.5, 13.8, 0.42, 32), 6.0);
  const bayMat = applyPbrSurface(
    new MeshStandardMaterial({
      color: 0x1291b8,
      emissive: 0x07455c,
      emissiveIntensity: 0.12,
      roughness: 0.09,
      metalness: 0.14,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 0.92,
    }),
    'waterNormal',
    { normalScale: 0.52, envMapIntensity: 1.4 },
  );
  worldGeos.push(bayGeo);
  worldMats.push(bayMat);
  const bayMesh = new Mesh(bayGeo, bayMat);
  bayMesh.position.y = -0.29;
  bayMesh.castShadow = false;
  bayMesh.receiveShadow = true;
  root.add(bayMesh);

  // Stepped Bennelong Point Warm-Rose Granite Waterfront Podium (y = -0.45..3.0)
  podiumParts.push(
    bakePart(new BoxGeometry(20.6, 1.85, 13.0), 0xab9585, 0xe6d4c3, 0, 0.45, -1.5),
    bakePart(new BoxGeometry(18.6, 1.35, 10.6), 0xbaa493, 0xf2e3d4, 0, 2.05, -1.8),
    // Broad monumental Bennelong Point forecourt stairs descending to +Z harbour
    bakePart(new BoxGeometry(13.8, 0.62, 2.3), 0xc7b2a1, 0xf5e8dc, 0, 0.22, 5.7),
    bakePart(new BoxGeometry(12.8, 0.62, 1.8), 0xcfb9a8, 0xfaefe4, 0, 0.84, 4.8),
    bakePart(new BoxGeometry(11.8, 0.62, 1.4), 0xd6c2b2, 0xfcf4eb, 0, 1.46, 4.0),
    // Harbour quay wall promenade apron
    bakePart(new BoxGeometry(22.0, 0.5, 14.4), 0x968374, 0xd6c5b3, 0, -0.18, -1.2),
  );
  commitPbrBucket(
    root,
    podiumParts,
    {
      surface: 'stoneMasonry',
      tileWorldSize: 4.0,
      roughness: 0.78,
      metalness: 0.06,
      bumpScale: 0.18,
      envMapIntensity: 0.82,
    },
    worldGeos,
    worldMats,
  );

  const deckY = 2.68;
  // Orient the twin iconic shell-sail clusters in dramatic 3/4 harbour profile sweeping across X!
  const profileYawA = Math.PI * 0.42; // Sweeping gracefully toward +X / slight +Z
  const profileYawB = Math.PI * 0.46;

  // Gleaming pearl-white glazed ceramic chevron tiles on all billowing curved shells!
  const shellParts: BufferGeometry[] = [
    // GROUP A (Concert Hall — rear/center-left): 3 nested tall billowing sails sweeping right + 1 rear counter-sail left!
    buildOperaShellPart(8.2, 16.2, 9.6, 1, -2.4, deckY, -2.6, profileYawA),
    buildOperaShellPart(7.2, 13.0, 8.2, 1, 0.4, deckY, -2.1, profileYawA),
    buildOperaShellPart(6.0, 9.4, 6.8, 1, 2.9, deckY, -1.6, profileYawA),
    buildOperaShellPart(7.4, 12.6, 8.4, -1, -5.6, deckY, -3.2, profileYawA),

    // GROUP B (Joan Sutherland Theatre — foreground-right): 3 overlapping curved sails sweeping right + 1 counter-sail left!
    buildOperaShellPart(7.0, 13.4, 8.4, 1, 2.8, deckY, 1.3, profileYawB),
    buildOperaShellPart(6.0, 10.4, 7.2, 1, 5.2, deckY, 1.6, profileYawB),
    buildOperaShellPart(4.8, 7.4, 5.8, 1, 7.2, deckY, 1.9, profileYawB),
    buildOperaShellPart(6.2, 10.2, 7.2, -1, 0.0, deckY, 0.9, profileYawB),

    // GROUP C (Bennelong Restaurant — left waterfront): 2 charming opposing forecourt sails!
    buildOperaShellPart(4.6, 7.2, 5.4, 1, -6.2, deckY - 0.5, 2.8, Math.PI * 0.36),
    buildOperaShellPart(4.0, 5.6, 4.6, -1, -8.1, deckY - 0.5, 2.3, Math.PI * 0.36),
  ];
  commitPbrBucket(
    root,
    shellParts,
    {
      surface: 'ceramicTile',
      tileWorldSize: 2.4,
      color: 0xf2eae0,
      roughness: 0.26,
      metalness: 0.07,
      bumpScale: 0.14,
      envMapIntensity: 1.08,
      emissive: 0xfff0d8,
      emissiveIntensity: 0.02,
    },
    worldGeos,
    worldMats,
  );

  // Luminous Warm Golden Symphony Light glowing warmly from inside the curved glazed ceramic shells!
  const glassParts: BufferGeometry[] = [
    buildOperaMouthGlassPart(8.2, 16.2, 9.6, 1, -2.4, deckY, -2.6, profileYawA),
    buildOperaMouthGlassPart(7.2, 13.0, 8.2, 1, 0.4, deckY, -2.1, profileYawA),
    buildOperaMouthGlassPart(6.0, 9.4, 6.8, 1, 2.9, deckY, -1.6, profileYawA),
    buildOperaMouthGlassPart(7.4, 12.6, 8.4, -1, -5.6, deckY, -3.2, profileYawA),
    buildOperaMouthGlassPart(7.0, 13.4, 8.4, 1, 2.8, deckY, 1.3, profileYawB),
    buildOperaMouthGlassPart(6.0, 10.4, 7.2, 1, 5.2, deckY, 1.6, profileYawB),
    buildOperaMouthGlassPart(4.8, 7.4, 5.8, 1, 7.2, deckY, 1.9, profileYawB),
    buildOperaMouthGlassPart(6.2, 10.2, 7.2, -1, 0.0, deckY, 0.9, profileYawB),
    buildOperaMouthGlassPart(4.6, 7.2, 5.4, 1, -6.2, deckY - 0.5, 2.8, Math.PI * 0.36),
  ];
  commitPbrBucket(
    root,
    glassParts,
    {
      roughness: 0.12,
      metalness: 0.3,
      envMapIntensity: 1.35,
      emissive: 0xff9f24,
      emissiveIntensity: 1.34,
      doubleSide: true,
      transparent: true,
      opacity: 0.94,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );

  // Warm Symphony Foyer Chandelier Orbs gleaming inside the Opera Concert Hall & Theatre arches + promenade lamps!
  const symphonyGlowParts: BufferGeometry[] = [
    bakePart(new SphereGeometry(0.75, 8, 6), 0xffc848, 0xfffef0, -1.0, deckY + 2.8, -1.8),
    bakePart(new SphereGeometry(0.65, 8, 6), 0xffc848, 0xfffef0, 3.8, deckY + 2.4, 1.5),
    bakePart(new SphereGeometry(0.55, 8, 6), 0xffc848, 0xfffef0, -6.2, deckY + 1.6, 2.8),
  ];
  for (let i = 0; i < 6; i++) {
    const lx = -8.5 + i * 3.4;
    symphonyGlowParts.push(
      bakePart(new SphereGeometry(0.32, 7, 5), 0xffd258, 0xfffef4, lx, 1.9, 4.9),
    );
  }
  commitPbrBucket(
    root,
    symphonyGlowParts,
    {
      roughness: 0.1,
      metalness: 0.06,
      emissive: 0xffcc48,
      emissiveIntensity: 1.62,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );

  // Animated 1: Crisp white Sydney Harbour Sailboat with Sparkling Masthead & Bow Lanterns!
  const yachtParts: BufferGeometry[] = [
    bakePart(new BoxGeometry(1.1, 0.42, 2.8), 0x1d4e89, 0xffffff, 0, 0.18, 0),
    bakePart(
      new ConeGeometry(0.55, 0.9, 4),
      0xffffff,
      0xffffff,
      0,
      0.22,
      1.65,
      Math.PI / 2,
      Math.PI / 4,
      0,
    ),
    bakePart(new CylinderGeometry(0.05, 0.07, 3.4, 5), 0xd8dce0, 0xffffff, 0, 1.85, 0.1),
    // Tall crisp triangular white mainsail + jib sail
    bakePart(
      new ConeGeometry(0.95, 2.9, 3),
      0xf2f4f8,
      0xffffff,
      0,
      1.9,
      -0.45,
      -0.15,
      0,
      0,
      0.18,
      1.0,
      1.15,
    ),
    bakePart(
      new ConeGeometry(0.65, 2.2, 3),
      0xffe49e,
      0xffffff,
      0,
      1.65,
      0.75,
      0.2,
      0,
      0,
      0.15,
      1.0,
      0.9,
    ),
  ];
  const yachtGeo = mergeParts(yachtParts);
  const yachtMat = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.3,
    metalness: 0.08,
    envMapIntensity: 0.95,
  });
  const yachtLanternGeo = bakePart(new OctahedronGeometry(0.24, 0), 0xffd248, 0xfffef0);
  const yachtLanternMat = createHdrEmissiveMat(0xfffef4, 0xffd54f, 1.68, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(yachtGeo, yachtLanternGeo);
  worldMats.push(yachtMat);
  const yacht = new Mesh(yachtGeo, yachtMat);
  yacht.castShadow = true;
  yacht.receiveShadow = true;
  const mastLantern = new Mesh(yachtLanternGeo, yachtLanternMat);
  mastLantern.position.set(0, 3.65, 0.1);
  const bowLantern = new Mesh(yachtLanternGeo, yachtLanternMat);
  bowLantern.scale.setScalar(0.8);
  bowLantern.position.set(0, 0.65, 1.52);
  yacht.add(mastLantern, bowLantern);
  detailGroup.add(yacht);
  glideItems.push({
    mesh: yacht,
    baseX: 3.4,
    baseY: -0.04,
    baseZ: 9.8,
    ampX: 4.8,
    ampZ: 1.1,
    speed: 0.48,
    phase: 0.6,
    baseRotY: Math.PI * 0.5,
    rockAmp: 0.08,
  });

  // Animated 2: Shimmering Harbour Light Reflections (golden symphony reflection + turquoise ripples + pearl buoys!)
  const aquaShimmerMat = createHdrEmissiveMat(0xeaffff, 0x70f8ff, 1.44, worldMats, {
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const rippleGeo = bakePart(
    new TorusGeometry(11.8, 0.14, 6, 36),
    0x78f4ff,
    0xffffff,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const goldRefGeo = bakePart(new BoxGeometry(1.8, 0.04, 0.34), 0xffc848, 0xfff6c0);
  const pearlGeo = bakePart(new OctahedronGeometry(0.42, 0), 0xffe694, 0xffffff);
  worldGeos.push(rippleGeo, goldRefGeo, pearlGeo);

  const rip = new Mesh(rippleGeo, aquaShimmerMat);
  rip.position.y = -0.05;
  detailGroup.add(rip);
  pulseRings.push(rip);

  for (let i = 0; i < 6; i++) {
    const rx = -7.5 + i * 3.0;
    const rz = 6.9 + (i % 2) * 1.5;
    const refStreak = new Mesh(goldRefGeo, yachtLanternMat);
    refStreak.position.set(rx, -0.03, rz);
    detailGroup.add(refStreak);
    pulseRings.push(refStreak);
  }

  for (let i = 0; i < 4; i++) {
    const px = -7.2 + i * 4.8;
    const p = new Mesh(pearlGeo, yachtLanternMat);
    p.position.set(px, 0.85, 8.6);
    detailGroup.add(p);
    bobItems.push({ mesh: p, baseY: 0.85, phase: i * 1.3 });
  }
}

// =============================================================================
// 8. 🇻🇳 Vịnh Hạ Long (Việt Nam) — ~29.5u tall!
// =============================================================================
export function populateHaLongBay(ctx: WonderBuildContext): void {
  const {
    root,
    staticParts,
    detailGroup,
    bobItems,
    pulseRings,
    glideItems,
    worldGeos,
    worldMats,
  } = ctx;

  ensureStaticAnchor(staticParts);

  const sandParts: BufferGeometry[] = [];
  const rockParts: BufferGeometry[] = [];
  const foliageCards: BufferGeometry[] = [];

  // Sandy golden cove rim curving along the outer bay edge (grounded at y = -0.52)
  sandParts.push(
    bakePart(new CylinderGeometry(13.2, 13.7, 0.44, 28), 0xd4b074, 0xf7e5bc, 0, -0.28, 0),
  );

  // Reflective Emerald-Jade Ha Long Bay Water Basin!
  const bayGeo = generateBoxUVs(new CylinderGeometry(12.3, 12.6, 0.46, 32), 5.5);
  const bayMat = applyPbrSurface(
    new MeshStandardMaterial({
      color: 0x0f9a7d,
      emissive: 0x064237,
      emissiveIntensity: 0.12,
      roughness: 0.09,
      metalness: 0.14,
      envMapIntensity: 1.35,
      transparent: true,
      opacity: 0.9,
    }),
    'waterNormal',
    { normalScale: 0.5, envMapIntensity: 1.35 },
  );
  worldGeos.push(bayGeo);
  worldMats.push(bayMat);
  const bayMesh = new Mesh(bayGeo, bayMat);
  bayMesh.position.y = -0.22;
  bayMesh.castShadow = false;
  bayMesh.receiveShadow = true;
  root.add(bayMesh);

  const karstBase = 0x4b5953;
  const karstMid = 0x808c83;
  const karstLight = 0xc7cfc2;
  const jungleDark = 0x1b592c;
  const jungleMid = 0x2a7a3f;
  const jungleBright = 0x72c456;

  // HERO CENTERPIECE: Unmistakable Hòn Trống Mái (Kissing Rooster & Hen Karst Islets!)
  // Dramatic wave-carved narrow tidal waists supporting bold overhanging leaning limestone silhouettes!
  // 1) Hòn Trống (Rooster, left at x = -2.65 — proud high comb leaning right toward Hòn Mái!)
  rockParts.push(
    // Dark wave-eroded narrow limestone ankle emerging from emerald water
    bakePart(new CylinderGeometry(0.85, 1.38, 2.2, 7), karstBase, karstMid, -2.95, 0.95, 1.35),
    // Overhanging broad sculpted rooster back & tail flaring left + chest leaning right (rz = -0.3)
    bakePart(
      new DodecahedronGeometry(2.55, 0),
      karstMid,
      karstLight,
      -2.6,
      4.15,
      1.35,
      0.06,
      0.4,
      -0.3,
      1.18,
      1.32,
      0.78,
    ),
    // Tail ridge jutting outward-left
    bakePart(
      new ConeGeometry(1.45, 3.4, 6),
      karstMid,
      karstLight,
      -4.15,
      4.9,
      1.25,
      0,
      0.2,
      0.58,
      0.95,
      1.0,
      0.72,
    ),
    // Proud rooster neck, comb & pointed limestone beak reaching toward x = -0.35!
    bakePart(
      new DodecahedronGeometry(1.55, 0),
      karstMid,
      karstLight,
      -1.35,
      6.85,
      1.42,
      0,
      0.25,
      -0.46,
      1.12,
      1.08,
      0.74,
    ),
    bakePart(new ConeGeometry(0.68, 1.65, 5), karstLight, 0xd8dfd3, -0.42, 7.15, 1.45, 0, 0, -1.35),
  );
  // Organic botanical leafy cliff-crest scrub along Hòn Trống's upper ridge (preserves iconic rock silhouette!)
  pushLeafClusterCards(
    foliageCards,
    -2.55,
    7.45,
    1.35,
    1.05,
    0.42,
    5,
    1.95,
    1.6,
    jungleDark,
    jungleBright,
    2.2,
    0.35,
  );
  pushLeafClusterCards(
    foliageCards,
    -1.45,
    8.15,
    1.4,
    0.72,
    0.35,
    4,
    1.55,
    1.3,
    jungleMid,
    jungleBright,
    1.8,
    1.2,
  );

  // 2) Hòn Mái (Hen, right at x = +2.75 — graceful overhanging body leaning left to kiss the Rooster!)
  rockParts.push(
    // Wave-eroded narrow limestone ankle
    bakePart(new CylinderGeometry(0.8, 1.32, 2.1, 7), karstBase, karstMid, 3.0, 0.9, 1.45),
    // Overhanging sculpted hen torso flaring right and tilting left (rz = +0.32)
    bakePart(
      new DodecahedronGeometry(2.35, 0),
      karstMid,
      karstLight,
      2.6,
      3.85,
      1.45,
      -0.05,
      -0.45,
      0.32,
      1.15,
      1.22,
      0.78,
    ),
    // Hen tail ledge on right
    bakePart(
      new ConeGeometry(1.3, 3.0, 6),
      karstMid,
      karstLight,
      4.0,
      4.45,
      1.38,
      0,
      -0.3,
      -0.55,
      0.92,
      1.0,
      0.72,
    ),
    // Hen curved head & beak reaching tenderly toward x = +0.48 across the clear V-shaped sky gap!
    bakePart(
      new DodecahedronGeometry(1.35, 0),
      karstMid,
      karstLight,
      1.4,
      6.2,
      1.5,
      0,
      -0.25,
      0.48,
      1.08,
      1.0,
      0.72,
    ),
    bakePart(new ConeGeometry(0.58, 1.45, 5), karstLight, 0xd8dfd3, 0.52, 6.45, 1.52, 0, 0, 1.32),
  );
  // Organic botanical leafy cliff-crest scrub along Hòn Mái's ridge
  pushLeafClusterCards(
    foliageCards,
    2.65,
    6.7,
    1.45,
    0.98,
    0.4,
    5,
    1.85,
    1.5,
    jungleDark,
    jungleBright,
    2.1,
    2.05,
  );
  pushLeafClusterCards(
    foliageCards,
    1.55,
    7.35,
    1.5,
    0.68,
    0.32,
    4,
    1.45,
    1.22,
    jungleMid,
    jungleBright,
    1.7,
    0.85,
  );

  // Helper to sculpt craggy, multi-tiered tapered limestone karst mountains with lush botanical jungle clusters!
  const pushCraggyKarstIslet = (
    cx: number,
    cz: number,
    baseR: number,
    peakH: number,
    yaw: number,
    hasSeaCave: boolean,
  ): void => {
    if (hasSeaCave) {
      // Iconic Ha Long Bay natural limestone grotto sea-cave arch right at emerald waterline!
      rockParts.push(
        bakePart(
          new ConeGeometry(baseR * 0.55, 7.6, 6),
          karstBase,
          karstMid,
          cx - 2.35,
          3.4,
          cz,
          0,
          0.2,
          -0.1,
        ),
        bakePart(
          new ConeGeometry(baseR * 0.55, 7.6, 6),
          karstBase,
          karstMid,
          cx + 2.35,
          3.4,
          cz,
          0,
          -0.3,
          0.1,
        ),
        bakePart(
          new TorusGeometry(2.35, 1.15, 6, 14, Math.PI),
          karstBase,
          karstMid,
          cx,
          4.8,
          cz,
          0,
          0,
          0,
          1.05,
          0.95,
          1.35,
        ),
      );
    } else {
      // Broad craggy wave-cut rocky island skirt + faceted limestone foothills
      rockParts.push(
        bakePart(
          new ConeGeometry(baseR * 1.12, peakH * 0.45, 7),
          karstBase,
          karstMid,
          cx,
          peakH * 0.18,
          cz,
          0,
          yaw,
          0,
          1.22,
          1.0,
          0.92,
        ),
      );
    }

    // Main jagged tapered karst massif + 2 asymmetric cliff shoulder peaks + craggy strata ledges!
    const mainBaseY = hasSeaCave ? 4.8 : 0.2;
    const mainSpanH = peakH - mainBaseY;
    rockParts.push(
      bakePart(
        new ConeGeometry(baseR * 0.86, mainSpanH, 7),
        karstMid,
        karstLight,
        cx,
        mainBaseY + mainSpanH * 0.48,
        cz,
        0,
        yaw + 0.4,
        0.05,
        1.14,
        1.0,
        0.88,
      ),
      // Secondary jagged karst shoulder peak (gives authentic multi-crested Ha Long Bay skyline!)
      bakePart(
        new ConeGeometry(baseR * 0.66, peakH * 0.68, 6),
        karstBase,
        karstLight,
        cx - baseR * 0.62,
        peakH * 0.3,
        cz + 0.85,
        0.04,
        yaw + 1.1,
        0.12,
        1.08,
        1.0,
        0.9,
      ),
      bakePart(
        new ConeGeometry(baseR * 0.58, peakH * 0.58, 6),
        karstBase,
        karstLight,
        cx + baseR * 0.64,
        peakH * 0.26,
        cz + 0.65,
        -0.04,
        yaw - 0.8,
        -0.14,
        1.05,
        1.0,
        0.92,
      ),
      // Stepped faceted limestone crag outcrops breaking up any smooth silhouette
      bakePart(
        new DodecahedronGeometry(baseR * 0.48, 0),
        karstMid,
        karstLight,
        cx + baseR * 0.28,
        peakH * 0.52,
        cz + baseR * 0.32,
        0.2,
        yaw,
        -0.15,
        1.2,
        0.78,
        0.85,
      ),
      bakePart(
        new DodecahedronGeometry(baseR * 0.44, 0),
        karstBase,
        karstMid,
        cx - baseR * 0.32,
        peakH * 0.44,
        cz + baseR * 0.36,
        -0.15,
        yaw + 0.7,
        0.18,
        1.15,
        0.72,
        0.85,
      ),
    );

    // Organic multi-clump broadleaf jungle foliage draping summit crests & rocky cliff saddles
    const jungleClumps: readonly (readonly [number, number, number, number, number])[] = [
      [cx, peakH * 0.84, cz, baseR * 0.5, 6],
      [cx - baseR * 0.56, peakH * 0.58, cz + 0.82, baseR * 0.48, 5],
      [cx + baseR * 0.56, peakH * 0.5, cz + 0.68, baseR * 0.44, 5],
      [cx - baseR * 0.24, peakH * 0.68, cz + baseR * 0.36, baseR * 0.4, 4],
      [cx + baseR * 0.28, peakH * 0.64, cz + baseR * 0.32, baseR * 0.38, 4],
      [cx, peakH * 0.46, cz + baseR * 0.48, baseR * 0.44, 5],
      [cx - baseR * 0.42, peakH * 0.36, cz + baseR * 0.58, baseR * 0.36, 4],
    ];
    for (let d = 0; d < jungleClumps.length; d++) {
      const [dx, dy, dz, rad, count] = jungleClumps[d]!;
      const botHex = d % 2 === 0 ? jungleDark : jungleMid;
      const topHex = d % 3 === 0 ? jungleBright : 0x5ab552;
      pushLeafClusterCards(
        foliageCards,
        dx,
        dy,
        dz,
        rad * 0.92,
        rad * 0.42,
        count,
        rad * 1.65,
        rad * 1.42,
        botHex,
        topHex,
        rad * 1.6,
        yaw + d * 1.15,
      );
    }
  };

  // 3 Sculpted Multi-Peak Background Karst Islands forming a majestic Ha Long Bay amphitheater (14u..19.5u)!
  pushCraggyKarstIslet(-8.4, -4.4, 4.4, 15.8, 0.35, false);
  pushCraggyKarstIslet(0.2, -7.2, 5.1, 19.4, -0.2, true);
  pushCraggyKarstIslet(8.6, -3.8, 4.1, 14.2, 0.9, false);

  // Small foreground sea-stack limestone rock outcrop with organic leafy crown
  rockParts.push(
    bakePart(new ConeGeometry(1.7, 5.2, 6), karstBase, karstLight, -9.8, 2.2, 3.2, 0, 0.5, -0.14),
  );
  pushLeafClusterCards(
    foliageCards,
    -9.8,
    4.6,
    3.2,
    0.85,
    0.42,
    5,
    1.85,
    1.55,
    jungleDark,
    jungleBright,
    2.0,
    1.6,
  );

  // Commit deeply stratified coastal limestone karsts, cove sand & botanical leafy jungle canopy
  commitPbrBucket(
    root,
    sandParts,
    {
      surface: 'sandstone',
      tileWorldSize: 4.5,
      roughness: 0.88,
      metalness: 0.02,
      bumpScale: 0.16,
      envMapIntensity: 0.68,
    },
    worldGeos,
    worldMats,
  );
  commitPbrBucket(
    root,
    rockParts,
    {
      surface: 'rock',
      tileWorldSize: 4.2,
      roughness: 0.86,
      metalness: 0.03,
      bumpScale: 0.32,
      envMapIntensity: 0.72,
    },
    worldGeos,
    worldMats,
  );
  commitFoliageCards(
    root,
    foliageCards,
    getBiomePropTextures().broadleafLeafMap,
    worldGeos,
    worldMats,
    0.78,
  );

  // Animated 1: Charming Traditional Vietnamese Wooden Junk Boat (1.28× hero scale!)
  // Dark weathered teak hull & masts ('bark' PBR) + child natural woven amber-red dragon sails!
  const js = 1.28;
  const junkTimberParts: BufferGeometry[] = [
    // Curved dark-teak wooden hull + upturned prow & stern
    bakePart(new BoxGeometry(1.5 * js, 0.64 * js, 3.7 * js), 0x6b3b1c, 0xad6837, 0, 0.26 * js, 0),
    bakePart(
      new BoxGeometry(1.28 * js, 0.58 * js, 1.1 * js),
      0x7d4522,
      0xbd7540,
      0,
      0.58 * js,
      1.7 * js,
      -0.25,
      0,
      0,
    ),
    bakePart(
      new BoxGeometry(1.32 * js, 0.72 * js, 1.18 * js),
      0x7d4522,
      0xbd7540,
      0,
      0.7 * js,
      -1.65 * js,
      0.22,
      0,
      0,
    ),
    // Cozy warm-lit golden wooden cabin deckhouse
    bakePart(
      new BoxGeometry(1.08 * js, 0.74 * js, 1.38 * js),
      0x99582a,
      0xffe48e,
      0,
      0.88 * js,
      -0.55 * js,
    ),
    // Main & Fore wooden masts
    bakePart(
      new CylinderGeometry(0.06 * js, 0.095 * js, 4.5 * js, 6),
      0x6b3e1e,
      0x9c6134,
      0,
      2.5 * js,
      0.25 * js,
    ),
    bakePart(
      new CylinderGeometry(0.05 * js, 0.075 * js, 3.2 * js, 6),
      0x6b3e1e,
      0x9c6134,
      0,
      1.9 * js,
      1.4 * js,
      0.14,
      0,
      0,
    ),
  ];
  // Sculpted curved, wind-billowing ribbed crimson-gold Vietnamese bat-wing junk sails angled gracefully at 3/4!
  const buildCurvedJunkSail = (
    chordLen: number,
    sailH: number,
    belly: number,
    battens: number,
    tx: number,
    ty: number,
    tz: number,
    yaw: number,
  ): BufferGeometry => {
    const uSegs = 8;
    const vSegs = battens * 2;
    const positions: number[] = [];
    const colors: number[] = [];

    const evalSail = (u: number, v: number): [number, number, number] => {
      // u in [0, 1] from luff (leading mast edge) to curved leech; v in [0, 1] bottom to sweeping bat-wing peak
      const chordScale = 0.86 + 0.24 * Math.sin(v * Math.PI * 0.85) - 0.14 * v;
      const localZ = (0.32 - u) * chordLen * chordScale;
      // Authentic upward sweeping peak at the top-aft corner (high Vietnamese gaff peak!)
      const gaffLift = u * v * sailH * 0.22;
      const localY = (v - 0.5) * sailH + gaffLift;
      // Full wind-filled billowing curve + subtle horizontal batten scallops!
      const billow = Math.sin(u * Math.PI) * Math.sin(v * Math.PI * 0.92 + 0.12) * belly;
      const scallop = Math.abs(Math.sin(v * battens * Math.PI)) * belly * 0.18 * Math.sin(u * Math.PI);
      const localX = billow + scallop;
      return [localX, localY, localZ];
    };

    const pushTri = (
      a: [number, number, number],
      b: [number, number, number],
      c: [number, number, number],
      hexA: number,
      hexB: number,
      hexC: number,
    ): void => {
      positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
      COL_TMP.setHex(hexA);
      colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
      COL_TMP.setHex(hexB);
      colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
      COL_TMP.setHex(hexC);
      colors.push(COL_TMP.r, COL_TMP.g, COL_TMP.b);
    };

    const sailHex = (v: number): number =>
      v < 0.25 ? 0x9c1816 : v < 0.62 ? 0xd42c20 : v < 0.85 ? 0xeb5e24 : 0xffaa38;

    for (let iv = 0; iv < vSegs; iv++) {
      const v0 = iv / vSegs;
      const v1 = (iv + 1) / vSegs;
      const c0 = sailHex(v0);
      const c1 = sailHex(v1);
      for (let iu = 0; iu < uSegs; iu++) {
        const u0 = iu / uSegs;
        const u1 = (iu + 1) / uSegs;
        const p00 = evalSail(u0, v0);
        const p10 = evalSail(u1, v0);
        const p01 = evalSail(u0, v1);
        const p11 = evalSail(u1, v1);
        // Double-sided curved billowing fabric triangles
        pushTri(p00, p10, p11, c0, c0, c1);
        pushTri(p00, p11, p01, c0, c1, c1);
        pushTri(p00, p11, p10, c0, c1, c0);
        pushTri(p00, p01, p11, c0, c1, c1);
      }
    }

    const fabricGeo = new BufferGeometry();
    fabricGeo.setAttribute('position', new Float32BufferAttribute(positions, 3));
    fabricGeo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    fabricGeo.computeVertexNormals();

    const parts: BufferGeometry[] = [fabricGeo];
    // Curved golden bamboo sail batten ribs following the billowing sail contour!
    for (let b = 0; b <= battens; b++) {
      const v = b / battens;
      for (let iu = 0; iu < uSegs; iu += 2) {
        const a = evalSail(iu / uSegs, v);
        const pEnd = evalSail(Math.min(1, (iu + 2) / uSegs), v);
        parts.push(
          bakeStrut(
            a[0],
            a[1],
            a[2],
            pEnd[0],
            pEnd[1],
            pEnd[2],
            0.055 * js,
            0.05 * js,
            0xd49428,
            0xffe88c,
            5,
          ),
        );
      }
    }

    const merged = mergeParts(parts);
    EULER_SCRATCH.set(0, yaw, 0);
    QUAT_SCRATCH.setFromEuler(EULER_SCRATCH);
    POS_SCRATCH.set(tx, ty, tz);
    SCALE_SCRATCH.set(1, 1, 1);
    M4_SCRATCH.compose(POS_SCRATCH, QUAT_SCRATCH, SCALE_SCRATCH);
    merged.applyMatrix4(M4_SCRATCH);
    return merged;
  };

  const junkSailParts: BufferGeometry[] = [
    // Main hero curved ribbed crimson-gold bat-wing sail angled gracefully at 3/4 (~31°)
    buildCurvedJunkSail(2.75 * js, 3.35 * js, 0.72 * js, 5, 0, 2.85 * js, 0.25 * js, 0.54),
    // Companion curved ribbed fore-sail angled in harmony
    buildCurvedJunkSail(1.92 * js, 2.35 * js, 0.52 * js, 4, 0, 2.18 * js, 1.42 * js, 0.58),
  ];
  const junkTimberGeo = generateBoxUVs(mergeParts(junkTimberParts), 2.4);
  const junkTimberMat = applyPbrSurface(
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.75,
      metalness: 0.04,
      envMapIntensity: 0.72,
    }),
    'bark',
    { bumpScale: 0.2, envMapIntensity: 0.72 },
  );
  const junkSailGeo = mergeParts(junkSailParts);
  const junkSailMat = new MeshStandardMaterial({
    vertexColors: true,
    emissive: 0x7a1a10,
    emissiveIntensity: 0.16,
    roughness: 0.62,
    metalness: 0.05,
    envMapIntensity: 0.85,
  });
  worldGeos.push(junkTimberGeo, junkSailGeo);
  worldMats.push(junkTimberMat, junkSailMat);

  const junkBoat = new Mesh(junkTimberGeo, junkTimberMat);
  junkBoat.castShadow = true;
  junkBoat.receiveShadow = true;
  const junkSails = new Mesh(junkSailGeo, junkSailMat);
  junkSails.castShadow = true;
  junkSails.receiveShadow = true;
  junkBoat.add(junkSails);

  // Warm glowing Vietnamese red-gold lantern hanging at the junk boat prow & warm cabin glow!
  const boatLanternGeo = buildChineseLanternGeo(0.55);
  const boatLanternMat = createHdrEmissiveMat(0xfff5d8, 0xffaa28, 1.66, worldMats, {
    vertexColors: true,
  });
  const cabinGlowGeo = bakePart(
    new BoxGeometry(1.16 * js, 0.34 * js, 1.44 * js),
    0xffb838,
    0xfff6b8,
  );
  worldGeos.push(boatLanternGeo, cabinGlowGeo);
  const prowLantern = new Mesh(boatLanternGeo, boatLanternMat);
  prowLantern.position.set(0, 1.25 * js, 2.05 * js);
  const cabinGlow = new Mesh(cabinGlowGeo, boatLanternMat);
  cabinGlow.position.set(0, 0.88 * js, -0.55 * js);
  junkBoat.add(prowLantern, cabinGlow);

  detailGroup.add(junkBoat);
  glideItems.push({
    mesh: junkBoat,
    baseX: 0.4,
    baseY: 0.04,
    baseZ: 7.6,
    ampX: 5.2,
    ampZ: 1.25,
    speed: 0.4,
    phase: 0.2,
    baseRotY: Math.PI * 0.5,
    rockAmp: 0.075,
  });

  // Delicate Sunlit Waterfall Trickle glistening down the central limestone karst cliff into the jade cove!
  const waterfallParts: BufferGeometry[] = [
    // Upper cliff cascade ribbon hugging the central karst massif face (x = 0.2, z = -3.8..-4.2)
    bakePart(new BoxGeometry(0.95, 7.6, 0.22), 0x5ef6f0, 0xffffff, 0.2, 10.6, -4.45, -0.18, 0, 0),
    // Lower tumbling veil dropping over the sea-cave brow into the emerald cove
    bakePart(new BoxGeometry(1.15, 6.8, 0.24), 0x4ef2eb, 0xf2ffff, 0.2, 3.6, -3.55, -0.12, 0, 0),
    // Twin slender sparkling silver trickle threads flanking the main fall
    bakePart(new BoxGeometry(0.28, 8.2, 0.16), 0x8efcff, 0xffffff, -0.55, 6.4, -3.95, -0.16, 0, 0),
    bakePart(new BoxGeometry(0.28, 7.4, 0.16), 0x8efcff, 0xffffff, 0.95, 5.8, -3.92, -0.15, 0, 0),
  ];
  commitPbrBucket(
    root,
    waterfallParts,
    {
      roughness: 0.08,
      metalness: 0.1,
      emissive: 0x7ef8ff,
      emissiveIntensity: 0.92,
      transparent: true,
      opacity: 0.82,
      castShadow: false,
      receiveShadow: false,
    },
    worldGeos,
    worldMats,
  );
  // Glistening sunlit foam mist rings & cascading water droplets at the waterfall plunge pool!
  const waterfallMistMat = createHdrEmissiveMat(0xf0ffff, 0x8efaff, 1.5, worldMats, {
    vertexColors: true,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const plungeMistGeo = bakePart(
    new TorusGeometry(1.55, 0.18, 6, 22),
    0x9efcff,
    0xffffff,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const dropletGeo = bakePart(new OctahedronGeometry(0.26, 0), 0x8efaff, 0xffffff);
  worldGeos.push(plungeMistGeo, dropletGeo);
  const plungeMist = new Mesh(plungeMistGeo, waterfallMistMat);
  plungeMist.position.set(0.2, 0.14, -3.15);
  detailGroup.add(plungeMist);
  pulseRings.push(plungeMist);

  for (let d = 0; d < 4; d++) {
    const drop = new Mesh(dropletGeo, waterfallMistMat);
    const dy = 2.2 + d * 2.8;
    drop.position.set(0.2 + (d % 2 === 0 ? -0.35 : 0.35), dy, -3.45 - d * 0.25);
    detailGroup.add(drop);
    bobItems.push({ mesh: drop, baseY: dy, phase: d * 1.25 });
  }

  // Animated 2: Gentle concentric emerald bay ripples & 10 Floating Golden-Amber River Lanterns (đèn hoa đăng)!
  const innerRippleGeo = bakePart(
    new TorusGeometry(4.8, 0.11, 6, 32),
    0x6ef7d8,
    0xffffff,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const outerRippleGeo = bakePart(
    new TorusGeometry(9.6, 0.13, 6, 36),
    0x4ae6c4,
    0xd8fff4,
    0,
    0,
    0,
    Math.PI / 2,
  );
  const hoaDangGeo = buildFloatingWaterLanternGeo(0xff8c38, 0xffe484, 0xffcf40, 0.92);
  const hoaDangRoseGeo = buildFloatingWaterLanternGeo(0xff6b9d, 0xffd1e6, 0xffd54f, 0.88);
  const hoaDangMat = createHdrEmissiveMat(0xfffef4, 0xffb338, 1.64, worldMats, {
    vertexColors: true,
  });
  worldGeos.push(innerRippleGeo, outerRippleGeo, hoaDangGeo, hoaDangRoseGeo);

  const innerRip = new Mesh(innerRippleGeo, waterfallMistMat);
  innerRip.position.set(0, 0.06, 0.9);
  const outerRip = new Mesh(outerRippleGeo, waterfallMistMat);
  outerRip.position.set(0, 0.05, 0.4);
  detailGroup.add(innerRip, outerRip);
  pulseRings.push(innerRip, outerRip);

  // 10 Floating đèn hoa đăng glowing softly across the emerald jade cove around Hòn Trống Mái & the junk boat!
  const hoaDangCoords: readonly [number, number][] = [
    [-6.6, 5.2],
    [-4.2, 8.6],
    [-1.8, 9.8],
    [1.6, 10.2],
    [4.8, 9.0],
    [7.2, 5.8],
    [6.4, 2.2],
    [4.4, 4.6],
    [-5.8, 1.8],
    [-2.4, 4.8],
  ];
  for (let i = 0; i < hoaDangCoords.length; i++) {
    const [hx, hz] = hoaDangCoords[i]!;
    const lantern = new Mesh(i % 3 === 0 ? hoaDangRoseGeo : hoaDangGeo, hoaDangMat);
    detailGroup.add(lantern);
    glideItems.push({
      mesh: lantern,
      baseX: hx,
      baseY: 0.1,
      baseZ: hz,
      ampX: 0.22,
      ampZ: 0.18,
      speed: 0.46 + (i % 3) * 0.12,
      phase: i * 1.05,
      baseRotY: i * 0.65,
      rockAmp: 0.06,
    });
  }
}
