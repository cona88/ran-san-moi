import {
  BoxGeometry,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  RingGeometry,
  SphereGeometry,
  SplineCurve,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Raycaster,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CASTLE_ROYAL_SETS, PRINCESS_PALACE_GUESTS } from '../core/castleInterior';
import type { CastleRoyalSet, ShelterKind } from '../core/types';
import { PrincessFace3D } from './princessFace3d';
import { createLeafPanelGeometry } from './princessOutfit3d';

const TAU = Math.PI * 2;
const WAIST_Y = 1.94;
const HEAD_Y = 3.15;
const GOLD = 0xffd996;
const PEARL = 0xfff5e7;

type Point = readonly [x: number, y: number, z: number];
type Hair = 'chignon' | 'waves' | 'side_braid' | 'buns' | 'side_sweep' | 'braids';
type Trim = 'roses' | 'stars' | 'pearls' | 'petals' | 'crystals' | 'leaves';

interface GuestLook {
  readonly skin: number;
  readonly hair: Hair;
  readonly trim: Trim;
  readonly profile: readonly number[];
  readonly height: number;
  readonly folds: number;
}

type GuestId = (typeof PRINCESS_PALACE_GUESTS)[number]['id'];

const LOOKS = {
  ruby: {
    skin: 0xefb998,
    hair: 'chignon',
    trim: 'roses',
    profile: [0.25, 0.57, 0.88, 1.01, 1.14],
    height: 1,
    folds: 9,
  },
  starlight: {
    skin: 0x89513e,
    hair: 'waves',
    trim: 'stars',
    profile: [0.25, 0.39, 0.63, 0.85, 1.08],
    height: 1.04,
    folds: 6,
  },
  pearl: {
    skin: 0xd89469,
    hair: 'side_braid',
    trim: 'pearls',
    profile: [0.25, 0.43, 0.41, 0.46, 0.92],
    height: 0.98,
    folds: 8,
  },
  blossom: {
    skin: 0xffd4b9,
    hair: 'buns',
    trim: 'petals',
    profile: [0.25, 0.69, 0.87, 0.99, 1.06],
    height: 0.98,
    folds: 10,
  },
  frost: {
    skin: 0xf5cfc2,
    hair: 'side_sweep',
    trim: 'crystals',
    profile: [0.25, 0.37, 0.56, 0.81, 1.05],
    height: 1.06,
    folds: 7,
  },
  emerald: {
    skin: 0xb87954,
    hair: 'braids',
    trim: 'leaves',
    profile: [0.25, 0.56, 0.65, 0.91, 0.97],
    height: 1.01,
    folds: 9,
  },
} as const satisfies Record<GuestId, GuestLook>;

/** Batch the silk, skin and detail meshes into a single geometry per moving part. */
class BakedParts {
  private readonly parts: BufferGeometry[] = [];
  private readonly lower = new Color();
  private readonly upper = new Color();
  private readonly tint = new Color();

  add(geo: BufferGeometry, lower: number | Color, upper = lower): void {
    const position = geo.getAttribute('position');
    const baseColors = geo.getAttribute('color');
    geo.computeBoundingBox();
    const min = geo.boundingBox!.min.y;
    const height = Math.max(geo.boundingBox!.max.y - min, 0.001);
    this.lower.set(lower);
    this.upper.set(upper);
    const colors = new Float32Array(position.count * 3);
    for (let i = 0; i < position.count; i++) {
      this.tint.copy(this.lower).lerp(this.upper, (position.getY(i) - min) / height);
      if (baseColors) {
        this.tint.r *= baseColors.getX(i);
        this.tint.g *= baseColors.getY(i);
        this.tint.b *= baseColors.getZ(i);
      }
      this.tint.toArray(colors, i * 3);
    }
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'color') geo.deleteAttribute(name);
    }
    geo.morphAttributes = {};
    geo.morphTargetsRelative = false;
    if (!geo.index) geo.setIndex(Array.from({ length: position.count }, (_, index) => index));
    this.parts.push(geo);
  }

  oval(center: Point, size: Point, lower: number, upper = lower, angle = 0): void {
    this.add(
      new SphereGeometry(1, 13, 9)
        .scale(...size)
        .rotateZ(angle)
        .translate(...center),
      lower,
      upper,
    );
  }

  strand(points: readonly Point[], radius: number, lower: number, upper = lower): void {
    const curve = new CatmullRomCurve3(points.map((point) => new Vector3(...point)));
    this.add(
      new TubeGeometry(curve, Math.min(24, points.length * 3), radius, 5, false),
      lower,
      upper,
    );
  }

  build(): BufferGeometry {
    const geo = mergeGeometries(this.parts)!;
    for (const part of this.parts) part.dispose();
    return geo;
  }
}

function darken(hex: number, amount: number): number {
  return new Color(hex).multiplyScalar(amount).getHex();
}

function lighten(hex: number, amount: number): number {
  return new Color(hex).lerp(new Color(PEARL), amount).getHex();
}

function jewel(parts: BakedParts, point: Point, size: number, color: number, height = 1.3): void {
  parts.add(
    new OctahedronGeometry(size).scale(0.82, height, 0.63).translate(...point),
    color,
    lighten(color, 0.55),
  );
}

function rosette(
  parts: BakedParts,
  [x, y, z]: Point,
  size: number,
  color: number,
  center: number,
): void {
  for (let petal = 0; petal < 5; petal++) {
    const angle = (petal * TAU) / 5;
    parts.oval(
      [x + Math.sin(angle) * size * 0.41, y + Math.cos(angle) * size * 0.41, z],
      [size * 0.29, size * 0.48, size * 0.22],
      darken(color, 0.72),
      lighten(color, 0.3),
      -angle,
    );
  }
  parts.oval([x, y, z + size * 0.13], [size * 0.2, size * 0.2, size * 0.19], center, PEARL);
}

function star(parts: BakedParts, point: Point, size: number, color: number): void {
  parts.add(new OctahedronGeometry(size).scale(0.48, 1.36, 0.32).translate(...point), color, PEARL);
  parts.add(new OctahedronGeometry(size).scale(1.06, 0.38, 0.26).translate(...point), color, PEARL);
}

function buildSkirt(parts: BakedParts, look: GuestLook, set: CastleRoyalSet): void {
  const spline = new SplineCurve(
    look.profile.map((radius, i) => new Vector2(i / (look.profile.length - 1), radius)),
  );
  const sample = new Vector2();
  const hemY = 0.075;
  const train = look.trim === 'stars' || look.trim === 'crystals' ? 0.35 : 0.16;
  const getSkirtPoint = (layer: number, angle: number, lift = 0): Point => {
    const pleat = Math.cos(angle * look.folds + layer * 1.8);
    const radius = spline.getPoint(layer, sample).y * (1 + pleat * layer * 0.052 + lift);
    const y = WAIST_Y + (hemY - WAIST_Y) * layer + Math.cos(angle) * 0.055 * layer ** 3;
    return [Math.sin(angle) * radius, y, Math.cos(angle) * radius * 0.87 - train * layer ** 2];
  };

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const sides = 72;
  const strips = 24;
  for (let row = 0; row <= strips; row++) {
    const layer = row / strips;
    for (let col = 0; col <= sides; col++) {
      const angle = (col * TAU) / sides;
      const luster =
        0.78 + 0.16 * Math.cos(angle * look.folds + layer * 1.8) + 0.04 * Math.sin(angle * 2);
      positions.push(...getSkirtPoint(layer, angle));
      colors.push(luster, luster, luster);
      if (row < strips && col < sides) {
        const a = row * (sides + 1) + col;
        const b = a + sides + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const silk = new BufferGeometry();
  silk.setAttribute('position', new Float32BufferAttribute(positions, 3));
  silk.setAttribute('color', new Float32BufferAttribute(colors, 3));
  silk.setIndex(indices);
  silk.computeVertexNormals();
  parts.add(silk, darken(set.gownPrimaryHex, 0.55), lighten(set.gownPrimaryHex, 0.12));

  const trimTiers = look.trim === 'roses' || look.trim === 'pearls' ? [0.72, 0.95] : [0.96];
  for (const tier of trimTiers) {
    const hem: Point[] = [];
    for (let i = 0; i <= sides; i++) {
      const angle = (i * TAU) / sides;
      hem.push(getSkirtPoint(tier - 0.045 * Math.cos(angle * look.folds), angle, 0.02));
    }
    const curve = new CatmullRomCurve3(
      hem.slice(0, -1).map((point) => new Vector3(...point)),
      true,
    );
    parts.add(
      new TubeGeometry(curve, 96, 0.014, 5, true),
      set.gownGoldHex,
      lighten(set.gownGoldHex, 0.45),
    );
  }

  for (let i = 0; i < look.folds; i++) {
    const angle = (i * TAU) / look.folds;
    if (look.trim === 'leaves' || look.trim === 'petals') {
      const [x, y, z] = getSkirtPoint(0.195, angle, 0.01);
      parts.add(
        createLeafPanelGeometry(0.185, 0.88 + (i % 2) * 0.19)
          .rotateX(-0.43)
          .rotateY(angle)
          .translate(x, y, z),
        set.gownPrimaryHex,
        set.gownSecondaryHex,
      );
    }
    const seam = [0.085, 0.23, 0.43, 0.66, 0.87].map((layer) =>
      getSkirtPoint(layer, angle + 0.13 * Math.sin(layer * Math.PI), 0.035),
    );
    parts.strand(seam, 0.009, darken(set.gownGoldHex, 0.72), set.gownGoldHex);
    for (const tier of [0.48, 0.78]) {
      const [x, y, z] = getSkirtPoint(tier, angle + 0.07, 0.044);
      const point: Point = [x, y, z];
      if (look.trim === 'roses' && Math.cos(angle) > -0.15) {
        rosette(parts, point, 0.13, set.gownSecondaryHex, set.gownGoldHex);
      } else if (look.trim === 'stars') {
        star(parts, point, tier > 0.6 ? 0.073 : 0.045, set.gownGoldHex);
      } else if (look.trim === 'pearls') {
        parts.oval(point, [0.039, 0.038, 0.037], set.gownSecondaryHex, PEARL);
      } else {
        jewel(parts, point, look.trim === 'crystals' ? 0.069 : 0.042, set.gownGoldHex, 1.65);
      }
    }
  }
}

function buildBodice(parts: BakedParts, look: GuestLook, set: CastleRoyalSet): void {
  const skinLight = lighten(look.skin, 0.12);
  parts.oval([0, 2.45, 0], [0.31, 0.46, 0.206], look.skin, skinLight);
  parts.oval([0, 2.86, -0.015], [0.113, 0.25, 0.1], look.skin, skinLight);
  parts.oval([0, 2.2, 0], [0.28, 0.38, 0.227], set.gownPrimaryHex, set.gownSecondaryHex);
  for (const side of [-1, 1]) {
    parts.add(
      createLeafPanelGeometry(0.107, 0.53)
        .rotateZ(side * 0.53)
        .translate(side * 0.14, 2.57, 0.209),
      set.gownPrimaryHex,
      set.gownSecondaryHex,
    );
    const neckline: Point[] = [
      [0, 2.39, 0.263],
      [side * 0.12, 2.52, 0.249],
      [side * 0.225, 2.56, 0.19],
      [side * 0.31, 2.62, 0.04],
    ];
    parts.strand(neckline, 0.014, set.gownGoldHex, PEARL);
  }

  parts.strand(
    [
      [-0.12, 2.79, 0.081],
      [-0.068, 2.695, 0.16],
      [0, 2.665, 0.18],
      [0.068, 2.695, 0.16],
      [0.12, 2.79, 0.081],
    ],
    0.012,
    set.crownHex,
    PEARL,
  );
  jewel(parts, [0, 2.635, 0.188], 0.05, set.crownGemHex);
  parts.add(
    new TorusGeometry(0.258, 0.034, 7, 40)
      .rotateX(Math.PI * 0.5)
      .scale(1.0, 1, 0.86)
      .translate(0, WAIST_Y + 0.015, 0),
    set.gownGoldHex,
    PEARL,
  );
  if (look.trim === 'roses' || look.trim === 'petals') {
    rosette(parts, [0, WAIST_Y + 0.02, 0.251], 0.155, set.gownSecondaryHex, set.gownGoldHex);
  } else {
    jewel(parts, [0, WAIST_Y + 0.035, 0.25], 0.11, set.crownGemHex);
  }
}

function buildArm(parts: BakedParts, look: GuestLook, set: CastleRoyalSet, side: number): void {
  const skinLight = lighten(look.skin, 0.12);
  const largeSleeve = look.trim === 'roses' || look.trim === 'petals';
  parts.oval(
    [side * 0.032, -0.08, 0.02],
    [largeSleeve ? 0.14 : 0.112, 0.18, 0.12],
    set.gownPrimaryHex,
    set.gownSecondaryHex,
    side * 0.31,
  );
  parts.oval([side * 0.13, -0.32, 0.029], [0.074, 0.199, 0.084], look.skin, skinLight, side * 0.36);
  parts.oval([side * 0.21, -0.55, 0.134], [0.058, 0.171, 0.066], look.skin, skinLight, side * 0.33);
  parts.oval(
    [side * 0.258, -0.719, 0.19],
    [0.069, 0.112, 0.049],
    look.skin,
    skinLight,
    side * 0.27,
  );
  parts.oval(
    [side * 0.219, -0.723, 0.215],
    [0.027, 0.057, 0.029],
    look.skin,
    skinLight,
    side * -0.33,
  );
  parts.oval([side * 0.228, -0.643, 0.16], [0.068, 0.03, 0.074], set.gownGoldHex, PEARL);
}

function buildHead(parts: BakedParts, look: GuestLook, set: CastleRoyalSet): void {
  const skin = new MeshStandardMaterial({ color: look.skin });
  const face = new PrincessFace3D(skin);
  face.setMakeup(set);
  face.animate(0, 0.65, 0, 0, 0);
  face.group.scale.setScalar(1.18);
  face.group.updateMatrixWorld(true);
  const sourceGeometries = new Set<BufferGeometry>();
  const sourceMaterials = new Set([skin]);
  const point = new Vector3();
  face.group.traverse((object) => {
    if (!(object instanceof Mesh)) return;
    const { material, geometry } = object as Mesh<BufferGeometry, MeshStandardMaterial>;
    sourceGeometries.add(geometry);
    sourceMaterials.add(material);
    if (!object.visible) return;
    const baked = geometry.clone();
    if (object.morphTargetInfluences) {
      const position = baked.getAttribute('position');
      for (let i = 0; i < position.count; i++) {
        object.getVertexPosition(i, point);
        position.setXYZ(i, point.x, point.y, point.z);
      }
    }
    parts.add(baked.applyMatrix4(object.matrixWorld), material.color);
  });
  for (const geometry of sourceGeometries) geometry.dispose();
  for (const material of sourceMaterials) material.dispose();

  const hair = set.hairHex;
  const hairShine = lighten(hair, look.hair === 'side_sweep' ? 0.61 : 0.29);
  const darkHair = darken(hair, 0.39);
  parts.oval([0, 0.015, -0.128], [0.293, 0.348, 0.177], darkHair, hair);
  parts.add(
    new SphereGeometry(1, 22, 16, 0, TAU, 0, Math.PI * 0.49)
      .scale(0.296, 0.353, 0.275)
      .translate(0, 0.02, -0.009),
    darkHair,
    hair,
  );
  parts.oval([-0.131, 0.216, 0.198], [0.189, 0.085, 0.105], hair, hairShine, 0.42);
  parts.oval([0.151, 0.209, 0.176], [0.154, 0.091, 0.088], darkHair, hairShine, -0.58);

  for (const side of [-1, 1]) {
    parts.oval([side * 0.251, 0.061, 0.017], [0.06, 0.178, 0.085], darkHair, hair, side * 0.26);
    if (look.hair === 'buns' || look.hair === 'chignon') {
      const bunX = look.hair === 'buns' ? side * 0.284 : side * 0.089;
      const bunY = look.hair === 'buns' ? 0.247 : 0.329;
      parts.oval([bunX, bunY, -0.171], [0.146, 0.144, 0.155], darkHair, hairShine, side * 0.27);
      parts.strand(
        [
          [bunX - 0.066, bunY - 0.04, -0.046],
          [bunX - 0.032, bunY + 0.071, -0.032],
          [bunX + 0.039, bunY + 0.102, -0.061],
        ],
        0.011,
        hair,
        hairShine,
      );
    } else if (look.hair === 'braids' || (look.hair === 'side_braid' && side === -1)) {
      for (let i = 0; i < 7; i++) {
        const shift = Math.sin(i * 0.43) * 0.065;
        parts.oval(
          [side * (0.259 + shift + (i % 2) * 0.023), -0.041 - i * 0.088, 0.001 + i * 0.022],
          [0.085 - i * 0.005, 0.084, 0.086 - i * 0.004],
          darkHair,
          hairShine,
          side * (i % 2 === 0 ? 0.45 : -0.48),
        );
      }
      parts.oval([side * 0.303, -0.6, 0.135], [0.053, 0.034, 0.06], set.gownGoldHex, PEARL);
    } else {
      const length = look.hair === 'waves' ? 0.82 : look.hair === 'side_sweep' ? 0.54 : 0.31;
      const lock: Point[] = [
        [side * 0.22, 0.145, -0.028],
        [side * 0.271, -0.086, -0.05],
        [side * 0.3, -length * 0.5, -0.071],
        [side * 0.36, -length * 0.79, -0.017],
        [side * 0.3, -length, 0.065],
      ];
      parts.strand(lock, 0.074, darkHair, hair);
      const glimmer: Point[] = lock
        .slice(1, -1)
        .map(([x, y, z]) => [x + side * 0.03, y, z + 0.061]);
      parts.strand(glimmer, 0.012, hair, hairShine);
    }
    jewel(parts, [side * 0.27, -0.095, 0.076], 0.047, set.crownGemHex);
  }

  const band: Point[] = [];
  for (let i = -6; i <= 6; i++) {
    const angle = i * 0.195;
    band.push([Math.sin(angle) * 0.263, 0.274 + Math.cos(angle) * 0.011, Math.cos(angle) * 0.22]);
  }
  parts.strand(band, 0.021, set.crownHex, GOLD);
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.09;
    const z = 0.232 - Math.abs(i) * 0.021;
    const y = 0.382 - Math.abs(i) * 0.031;
    parts.strand(
      [
        [x - 0.035, 0.278, z],
        [x, y, z + 0.011],
        [x + 0.032, 0.278, z],
      ],
      0.014,
      set.crownHex,
      PEARL,
    );
    if (look.trim === 'petals') rosette(parts, [x, y, z], 0.066, set.gownPrimaryHex, GOLD);
    else jewel(parts, [x, y, z], i === 0 ? 0.062 : 0.032, set.crownGemHex, 1.5);
  }
}

interface GuestModel {
  readonly kind: ShelterKind;
  readonly anchor: Group;
  readonly dancer: Group;
  readonly head: Group;
  readonly wavingArm: Group;
  readonly yaw: number;
  readonly hitTarget: Mesh;
}

/** Interactive princess models in the palace's dressing gallery. */
export class PrincessGuests3D {
  readonly root = new Group();
  private readonly guests: readonly GuestModel[];
  private readonly hitTargets: Mesh[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly fabricMat = new MeshStandardMaterial({
    vertexColors: true,
    fog: false,
    side: DoubleSide,
    roughness: 0.55,
    metalness: 0.04,
    emissive: 0xffefff,
    emissiveIntensity: 0.1,
  });
  private readonly proxyMat = new MeshBasicMaterial({ visible: false });
  private readonly selectionMat = new MeshBasicMaterial({
    transparent: true,
    opacity: 0.64,
    depthWrite: false,
    fog: false,
  });
  private readonly selection = new Mesh(
    new RingGeometry(1.39, 1.45, 56).rotateX(-Math.PI * 0.5),
    this.selectionMat,
  );
  private activeKind: ShelterKind | null = null;
  private reactionAt = -Infinity;

  constructor() {
    this.root.name = 'princessPalaceGuests';
    this.selection.visible = false;
    this.geometries.push(this.selection.geometry);
    this.root.add(this.selection);
    const proxyGeo = new BoxGeometry(1.9, 3.75, 1.55).translate(0, 1.87, 0);
    this.geometries.push(proxyGeo);

    this.guests = PRINCESS_PALACE_GUESTS.map((guest) => {
      const look = LOOKS[guest.id]!;
      const set = CASTLE_ROYAL_SETS[guest.styleKind];
      const anchor = new Group();
      anchor.name = `princess-guest-${guest.id}`;
      anchor.position.set(guest.pos.x, 0.035, guest.pos.z);
      const yaw = Math.sign(-guest.pos.x) * 0.28;
      anchor.rotation.y = yaw;
      const dancer = new Group();
      dancer.scale.setScalar(look.height);
      anchor.add(dancer);

      const gownParts = new BakedParts();
      buildSkirt(gownParts, look, set);
      buildBodice(gownParts, look, set);
      const leftArm = new BakedParts();
      buildArm(leftArm, look, set, -1);
      const left = this.mesh(leftArm);
      left.position.set(-0.293, 2.608, 0.021);
      dancer.add(this.mesh(gownParts), left);

      const head = new Group();
      const headParts = new BakedParts();
      buildHead(headParts, look, set);
      head.add(this.mesh(headParts));
      head.position.set(0, HEAD_Y, 0.015);
      dancer.add(head);

      const wavingArm = new Group();
      const armParts = new BakedParts();
      buildArm(armParts, look, set, 1);
      wavingArm.add(this.mesh(armParts));
      wavingArm.position.set(0.293, 2.608, 0.017);
      dancer.add(wavingArm);

      const hitTarget = new Mesh(proxyGeo, this.proxyMat);
      hitTarget.userData['princessStyle'] = guest.styleKind;
      hitTarget.scale.setScalar(look.height);
      anchor.add(hitTarget);
      this.hitTargets.push(hitTarget);
      this.root.add(anchor);
      return { kind: guest.styleKind, anchor, dancer, head, wavingArm, yaw, hitTarget };
    });
  }

  draw(elapsed: number, activeKind: ShelterKind | null = null): void {
    const focus = this.guests.find((guest) => guest.kind === activeKind);
    if (this.activeKind !== activeKind) {
      this.reactionAt = elapsed;
      this.activeKind = activeKind;
    }
    this.selection.visible = Boolean(focus);
    if (focus) {
      this.selection.position.set(focus.anchor.position.x, 0.045, focus.anchor.position.z);
      this.selectionMat.color.setHex(CASTLE_ROYAL_SETS[focus.kind].gownGoldHex);
      this.selectionMat.opacity = 0.57 + Math.sin(elapsed * 3.1) * 0.13;
    }
    const reaction = Math.min(1, Math.max(0, (elapsed - this.reactionAt) / 1.25));
    const curtsy = Math.sin(reaction * Math.PI) ** 2;
    for (let i = 0; i < this.guests.length; i++) {
      const guest = this.guests[i]!;
      const phase = elapsed * 0.93 + i * 1.14;
      const bow = guest === focus ? curtsy : 0;
      guest.anchor.rotation.y = guest.yaw + Math.sin(phase) * 0.09;
      guest.dancer.position.y = -0.11 * bow;
      guest.dancer.rotation.x = 0.16 * bow;
      guest.dancer.rotation.z = Math.sin(phase) * 0.023 + 0.08 * bow;
      guest.head.rotation.y = Math.sin(phase * 0.73 + 0.8) * 0.115;
      guest.head.rotation.x = 0.08 * bow + Math.sin(phase * 1.2) * 0.026;
      guest.wavingArm.rotation.z = 0.06 * Math.sin(phase * 1.32) + 0.72 * bow;
      guest.wavingArm.rotation.x = -0.23 * bow;
    }
  }

  pick(raycaster: Raycaster): ShelterKind | null {
    if (!this.root.visible) return null;
    this.root.updateWorldMatrix(true, true);
    const hit = raycaster.intersectObjects(this.hitTargets, false)[0];
    return (hit?.object.userData['princessStyle'] as ShelterKind | undefined) ?? null;
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const geometry of this.geometries) geometry.dispose();
    this.fabricMat.dispose();
    this.proxyMat.dispose();
    this.selectionMat.dispose();
    this.root.clear();
  }

  private mesh(parts: BakedParts): Mesh {
    const geometry = parts.build();
    this.geometries.push(geometry);
    return new Mesh(geometry, this.fabricMat);
  }
}
