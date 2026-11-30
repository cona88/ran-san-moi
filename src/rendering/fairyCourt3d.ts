import {
  AdditiveBlending,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  RingGeometry,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FAIRY_TOUR_ARRIVAL, FAIRY_TOUR_STOPS, FAIRY_TOUR_WELCOME } from '../core/castleInterior';
import type { CastleInteriorState } from '../core/types';

interface FairyPalette {
  readonly skin: number;
  readonly hair: number;
  readonly dress: number;
  readonly petal: number;
  readonly wings: number;
  readonly style: 'braids' | 'waves' | 'buns';
}

const COURT = [
  { x: 5.3, z: 8.2, radius: 0.98, height: 1.1, scale: 0.87 },
  { x: 10.8, z: 2.9, radius: 1.03, height: 1.5, scale: 0.78 },
  { x: 5.4, z: 0.3, radius: 1.25, height: 1.35, scale: 0.9 },
  { x: -7.3, z: 11.9, radius: 1.2, height: 0.6, scale: 0.85 },
  { x: 4.8, z: -6.8, radius: 1.28, height: 1.1, scale: 0.82 },
  { x: -6.0, z: -3.0, radius: 0.95, height: 1.05, scale: 0.9 },
] as const;

const PALETTES: readonly FairyPalette[] = [
  {
    skin: 0xf3bd91,
    hair: 0x712942,
    dress: 0xc53077,
    petal: 0xff8abf,
    wings: 0xf38dd1,
    style: 'waves',
  },
  {
    skin: 0x9d593d,
    hair: 0x242045,
    dress: 0x5542b9,
    petal: 0xc59cff,
    wings: 0xb6acfa,
    style: 'buns',
  },
  {
    skin: 0xffdac2,
    hair: 0x9a4a35,
    dress: 0x148d8e,
    petal: 0x84f4d6,
    wings: 0x73e3d8,
    style: 'braids',
  },
  {
    skin: 0xca896b,
    hair: 0x56303e,
    dress: 0xb85b2d,
    petal: 0xffce74,
    wings: 0xffcf99,
    style: 'waves',
  },
  {
    skin: 0xffc9b5,
    hair: 0x4e2d80,
    dress: 0x2d5bb7,
    petal: 0x7cd3ff,
    wings: 0x90cef6,
    style: 'buns',
  },
  {
    skin: 0xb77354,
    hair: 0x291e3d,
    dress: 0x416a56,
    petal: 0xc8ea85,
    wings: 0xd0f1a0,
    style: 'braids',
  },
];

const GUIDE: FairyPalette = {
  skin: 0xe7b18a,
  hair: 0x754025,
  dress: 0xb83e59,
  petal: 0xffaf93,
  wings: 0xffc976,
  style: 'braids',
};

const GOLD = 0xffd785;
const IVORY = 0xfff4da;
const DARK = 0x2b2038;

interface FairyPuppet {
  readonly root: Group;
  readonly leftWing: Mesh;
  readonly rightWing: Mesh;
  readonly wandArm?: Group;
}

class FairyMeshParts {
  private readonly parts: BufferGeometry[] = [];
  private readonly color = new Color();
  private readonly highlight = new Color();
  private readonly vertexColor = new Color();

  add(raw: BufferGeometry, lower: number, upper = lower): void {
    const geometry = raw.index ? raw.toNonIndexed() : raw;
    if (geometry !== raw) raw.dispose();
    geometry.deleteAttribute('uv');
    geometry.computeBoundingBox();
    const position = geometry.getAttribute('position');
    const min = geometry.boundingBox!.min.y;
    const height = Math.max(geometry.boundingBox!.max.y - min, 0.001);
    this.color.setHex(lower);
    this.highlight.setHex(upper);
    const colors = new Float32Array(position.count * 3);
    for (let index = 0; index < position.count; index++) {
      this.vertexColor.copy(this.color).lerp(this.highlight, (position.getY(index) - min) / height);
      this.vertexColor.toArray(colors, index * 3);
    }
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
    this.parts.push(geometry);
  }

  oval(
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
    depth: number,
    color: number,
    detail = color,
    rotation = 0,
  ): void {
    this.add(
      new SphereGeometry(1, 10, 7).scale(width, height, depth).rotateZ(rotation).translate(x, y, z),
      color,
      detail,
    );
  }

  finish(): BufferGeometry {
    const geometry = mergeGeometries(this.parts)!;
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    return geometry;
  }
}

function starShape(radius: number): Shape {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (Math.PI * 2 * i) / 10;
    const size = i % 2 === 0 ? radius : radius * 0.43;
    const x = Math.cos(angle) * size;
    const y = Math.sin(angle) * size;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

function wingLobe(lower: boolean): Shape {
  const shape = new Shape();
  shape.moveTo(0, 0);
  if (lower) {
    shape.bezierCurveTo(0.5, -0.06, 1.17, -0.19, 1.03, -0.68);
    shape.bezierCurveTo(0.9, -1.04, 0.48, -1.1, 0.39, -0.83);
    shape.bezierCurveTo(0.2, -0.72, 0.22, -0.36, 0, 0);
  } else {
    shape.bezierCurveTo(0.15, 0.56, 0.77, 0.92, 1.52, 0.96);
    shape.bezierCurveTo(1.69, 0.71, 1.39, 0.64, 1.37, 0.43);
    shape.bezierCurveTo(1.32, 0.16, 1.06, 0.2, 0.95, 0.04);
    shape.bezierCurveTo(0.63, -0.17, 0.3, -0.06, 0, 0);
  }
  return shape;
}

function makeWings(palette: FairyPalette, wingMat: MeshBasicMaterial): readonly [Mesh, Mesh] {
  const parts = new FairyMeshParts();
  parts.add(new ShapeGeometry(wingLobe(false), 14), palette.wings, IVORY);
  parts.add(
    new ShapeGeometry(wingLobe(true), 14).translate(0, 0, 0.005),
    palette.petal,
    palette.wings,
  );
  parts.oval(0.65, 0.26, 0.025, 0.6, 0.026, 0.014, IVORY, IVORY, 0.39);
  parts.oval(0.45, -0.37, 0.025, 0.48, 0.027, 0.014, IVORY, IVORY, -0.63);
  parts.oval(1.23, 0.63, 0.025, 0.102, 0.061, 0.014, IVORY);
  parts.oval(1.08, 0.51, 0.025, 0.054, 0.032, 0.014, IVORY);
  parts.oval(0.82, -0.66, 0.025, 0.093, 0.05, 0.014, IVORY);
  const geometry = parts.finish();
  const leftWing = new Mesh(geometry, wingMat);
  const rightWing = new Mesh(geometry, wingMat);
  leftWing.scale.x = -1;
  leftWing.position.set(-0.25, 1.71, -0.22);
  rightWing.position.set(0.25, 1.71, -0.22);
  return [leftWing, rightWing];
}

function makeFairy(
  palette: FairyPalette,
  fairyMat: MeshStandardMaterial,
  wingMat: MeshBasicMaterial,
  guide = false,
): FairyPuppet {
  const { dress, hair, petal, skin } = palette;
  const body = new FairyMeshParts();
  const profile = [
    [0.49, 0.18],
    [0.6, 0.28],
    [0.6, 0.41],
    [0.48, 0.68],
    [0.34, 0.93],
    [0.24, 1.18],
    [0.22, 1.31],
    [0.31, 1.61],
    [0.29, 1.77],
  ];
  body.add(
    new LatheGeometry(
      profile.map(([x, y]) => new Vector2(x, y)),
      24,
    ),
    dress,
    petal,
  );
  for (let i = 0; i < 9; i++) {
    const angle = (i * Math.PI * 2) / 9;
    body.add(
      new SphereGeometry(1, 8, 6)
        .scale(0.17, 0.47, 0.09)
        .rotateX(-0.33)
        .translate(0, 0.76, 0.43)
        .rotateY(angle),
      dress,
      petal,
    );
  }
  body.add(new TorusGeometry(0.575, 0.026, 5, 22).rotateX(Math.PI / 2).translate(0, 0.3, 0), GOLD);
  body.add(new TorusGeometry(0.236, 0.037, 6, 16).rotateX(Math.PI / 2).translate(0, 1.29, 0), GOLD);
  body.oval(0, 1.52, 0.28, 0.094, 0.18, 0.066, petal, IVORY);
  body.oval(0, 1.79, 0.021, 0.225, 0.18, 0.177, skin);
  body.oval(0, 1.96, 0.0, 0.127, 0.21, 0.134, skin);

  for (const side of [-1, 1]) {
    body.oval(side * 0.15, 0.114, 0.109, 0.115, 0.102, 0.234, dress, petal);
    body.oval(side * 0.326, 1.68, 0.04, 0.162, 0.21, 0.136, dress, petal, side * 0.43);
    if (!guide || side === -1) {
      body.oval(side * 0.443, 1.394, 0.087, 0.084, 0.26, 0.088, skin, skin, side * 0.42);
      body.oval(side * 0.539, 1.173, 0.152, 0.092, 0.121, 0.076, skin);
    }
    body.oval(side * 0.361, 2.307, 0.024, 0.092, 0.139, 0.079, skin, skin, side * -0.43);
    body.oval(side * 0.397, 2.205, 0.083, 0.052, 0.068, 0.039, GOLD);
  }

  body.oval(
    0,
    2.375,
    0.037,
    0.374,
    0.425,
    0.332,
    skin,
    new Color(skin).lerp(new Color(IVORY), 0.33).getHex(),
  );
  body.oval(0, 2.375, -0.165, 0.43, 0.47, 0.29, hair);
  body.add(
    new SphereGeometry(1, 14, 9, 0, Math.PI * 2, 0, Math.PI * 0.45)
      .scale(0.435, 0.448, 0.387)
      .translate(0, 2.417, 0.007),
    hair,
  );
  body.oval(-0.192, 2.617, 0.265, 0.244, 0.109, 0.146, hair, hair, 0.34);
  body.oval(0.217, 2.645, 0.248, 0.214, 0.098, 0.133, hair, hair, -0.43);

  for (const side of [-1, 1]) {
    if (palette.style === 'buns') {
      body.oval(side * 0.366, 2.71, -0.1, 0.198, 0.209, 0.174, hair);
      body.oval(side * 0.345, 2.429, 0.11, 0.079, 0.153, 0.125, hair, hair, side * 0.23);
    } else if (palette.style === 'waves') {
      body.oval(side * 0.351, 2.294, -0.08, 0.149, 0.283, 0.19, hair, hair, side * 0.23);
      body.oval(side * 0.347, 1.99, -0.02, 0.139, 0.23, 0.134, hair, hair, side * -0.38);
    } else {
      for (let i = 0; i < 4; i++) {
        body.oval(
          side * (0.389 + i * 0.02),
          2.408 - i * 0.145,
          -0.023,
          0.114 - i * 0.009,
          0.126,
          0.115,
          hair,
          hair,
          side * (i % 2 === 0 ? 0.37 : -0.37),
        );
      }
      body.oval(side * 0.457, 1.901, -0.03, 0.077, 0.11, 0.083, petal);
    }

    body.oval(side * 0.145, 2.435, 0.329, 0.114, 0.113, 0.064, DARK);
    body.oval(side * 0.145, 2.426, 0.354, 0.095, 0.095, 0.051, 0xfff5ef);
    body.oval(side * 0.147, 2.419, 0.399, 0.064, 0.079, 0.023, dress, petal);
    body.oval(side * 0.148, 2.426, 0.416, 0.04, 0.049, 0.018, DARK);
    body.oval(side * 0.143 - 0.016, 2.458, 0.432, 0.023, 0.024, 0.01, 0xffffff);
    body.oval(side * 0.251, 2.306, 0.3, 0.086, 0.038, 0.033, 0xe47a88);
    body.oval(side * 0.15, 2.574, 0.347, 0.074, 0.021, 0.028, hair, hair, side * -0.13);
  }
  body.oval(0, 2.334, 0.366, 0.053, 0.062, 0.053, skin);
  body.add(
    new TorusGeometry(0.076, 0.018, 6, 11, Math.PI * 0.75)
      .rotateZ(Math.PI * 1.125)
      .translate(0, 2.306, 0.363),
    0xad365b,
  );

  for (let i = -2; i <= 2; i++) {
    const x = i * 0.131;
    const y = 2.841 - Math.abs(i) * 0.038;
    if (guide) {
      body.add(
        new OctahedronGeometry(0.109).scale(0.85, 1.5, 0.6).translate(x, y, 0.2),
        GOLD,
        IVORY,
      );
    } else {
      for (let j = 0; j < 4; j++) {
        const angle = (j * Math.PI) / 2;
        body.oval(
          x + Math.cos(angle) * 0.036,
          y + Math.sin(angle) * 0.04,
          0.21,
          0.047,
          0.055,
          0.038,
          petal,
          IVORY,
          angle,
        );
      }
      body.oval(x, y, 0.248, 0.036, 0.038, 0.033, GOLD);
    }
  }

  const root = new Group();
  const [leftWing, rightWing] = makeWings(palette, wingMat);
  root.add(new Mesh(body.finish(), fairyMat), leftWing, rightWing);
  if (!guide) return { root, leftWing, rightWing };

  const armParts = new FairyMeshParts();
  armParts.oval(0.116, -0.18, 0.076, 0.088, 0.266, 0.084, skin, skin, 0.5);
  armParts.oval(0.239, -0.349, 0.129, 0.084, 0.111, 0.077, skin);
  armParts.oval(0.322, -0.12, 0.147, 0.035, 0.417, 0.033, GOLD, IVORY, -0.26);
  armParts.add(new ShapeGeometry(starShape(0.23)).translate(0.434, 0.265, 0.156), GOLD, IVORY);
  armParts.oval(0.434, 0.265, 0.165, 0.1, 0.1, 0.059, 0xff958e, IVORY);
  const wandArm = new Group();
  wandArm.position.set(0.32, 1.654, 0.06);
  wandArm.add(new Mesh(armParts.finish(), fairyMat));
  root.add(wandArm);
  return { root, leftWing, rightWing, wandArm };
}

function animateWings(fairy: FairyPuppet, elapsed: number, phase: number): void {
  const flap = 0.19 + 0.64 * Math.sin(elapsed * 12.2 + phase);
  fairy.leftWing.rotation.y = -flap;
  fairy.rightWing.rotation.y = flap;
  fairy.leftWing.rotation.z = -0.13;
  fairy.rightWing.rotation.z = 0.13;
}

export class FairyCourt3D {
  readonly root = new Group();
  private readonly court: readonly FairyPuppet[];
  private readonly guide: FairyPuppet;
  private readonly trail: readonly Mesh[];
  private readonly trailRing: Mesh;
  private readonly trailMat: MeshBasicMaterial;
  private readonly materials: readonly Material[];

  constructor() {
    this.root.name = 'fairyCourt';
    const fairyMat = new MeshStandardMaterial({
      vertexColors: true,
      side: DoubleSide,
      roughness: 0.68,
      emissive: 0xffffff,
      emissiveIntensity: 0.08,
      fog: false,
    });
    const wingMat = new MeshBasicMaterial({
      vertexColors: true,
      side: DoubleSide,
      transparent: true,
      opacity: 0.83,
      depthWrite: false,
      fog: false,
    });
    this.trailMat = new MeshBasicMaterial({
      color: 0xffcb70,
      transparent: true,
      opacity: 0.76,
      blending: AdditiveBlending,
      side: DoubleSide,
      depthWrite: false,
      fog: false,
    });
    this.materials = [fairyMat, wingMat, this.trailMat];
    this.court = PALETTES.map((palette, i) => {
      const fairy = makeFairy(palette, fairyMat, wingMat);
      fairy.root.name = `fairyCourtGuest-${i + 1}`;
      fairy.root.scale.setScalar(COURT[i]!.scale);
      this.root.add(fairy.root);
      return fairy;
    });
    this.guide = makeFairy(GUIDE, fairyMat, wingMat, true);
    this.guide.root.name = 'fairyTourGuide';
    this.guide.root.scale.setScalar(1.19);
    this.root.add(this.guide.root);
    const fleckGeometry = new OctahedronGeometry(0.15);
    this.trail = Array.from({ length: 5 }, () => {
      const fleck = new Mesh(fleckGeometry, this.trailMat);
      this.root.add(fleck);
      return fleck;
    });
    this.trailRing = new Mesh(new RingGeometry(0.93, 0.99, 36), this.trailMat);
    this.trailRing.rotation.x = -Math.PI / 2;
    this.root.add(this.trailRing);
    this.resetGuide();
  }

  resetGuide(): void {
    this.guide.root.position.set(FAIRY_TOUR_WELCOME.x, 0.94, FAIRY_TOUR_WELCOME.z);
    this.guide.root.rotation.y = 0.55;
    this.trailRing.position.set(FAIRY_TOUR_WELCOME.x, 0.092, FAIRY_TOUR_WELCOME.z);
    for (const fleck of this.trail) fleck.visible = false;
  }

  draw(elapsed: number, delta: number, interior: CastleInteriorState, alpha: number): void {
    for (let i = 0; i < this.court.length; i++) {
      const fairy = this.court[i]!;
      const spot = COURT[i]!;
      const speed = i % 2 === 0 ? 0.63 : -0.5;
      const angle = elapsed * speed + i * 1.37;
      fairy.root.position.set(
        spot.x + Math.sin(angle) * spot.radius,
        spot.height + Math.sin(elapsed * 2.1 + i * 1.5) * 0.27,
        spot.z + Math.cos(angle) * spot.radius * 0.64,
      );
      fairy.root.rotation.y = Math.sin(angle) * 0.9 + (i % 2 === 0 ? 0.34 : -0.53);
      fairy.root.rotation.z = Math.sin(angle) * 0.1;
      animateWings(fairy, elapsed, i * 0.94);
    }

    const guide = this.guide.root;
    const tour = interior.fairyTour;
    const playerX = interior.prevPos.x + (interior.pos.x - interior.prevPos.x) * alpha;
    const playerZ = interior.prevPos.z + (interior.pos.z - interior.prevPos.z) * alpha;
    const guiding = tour?.status === 'guiding';
    const stop = guiding ? FAIRY_TOUR_STOPS[tour.nextStop] : undefined;
    let guideX: number = FAIRY_TOUR_WELCOME.x;
    let guideZ: number = FAIRY_TOUR_WELCOME.z;
    if (stop) {
      const dx = stop.x - playerX;
      const dz = stop.z - playerZ;
      const distance = Math.max(Math.hypot(dx, dz), 0.01);
      const lead = Math.min(3.0 / distance, 1);
      const side = 1.5 + (1.25 * Math.abs(dz)) / distance;
      guideX = Math.max(-14.2, playerX + dx * lead - side);
      guideZ = playerZ + dz * lead - 0.85;
    } else if (tour?.status === 'arrived') {
      guideX = FAIRY_TOUR_ARRIVAL.x;
      guideZ = FAIRY_TOUR_ARRIVAL.z;
    }

    const smooth = 1 - Math.exp(-8 * Math.min(delta, 0.1));
    guide.position.x += (guideX - guide.position.x) * smooth;
    guide.position.z += (guideZ - guide.position.z) * smooth;
    const height = (guiding ? 2.12 : 0.94) + Math.sin(elapsed * 2.65) * 0.23;
    guide.position.y += (height - guide.position.y) * smooth;
    const heading =
      Math.atan2(playerX - guide.position.x, playerZ - guide.position.z) +
      Math.sin(elapsed * 2.15) * (guiding ? 0.29 : 0.11);
    const turn = heading - guide.rotation.y;
    guide.rotation.y += Math.atan2(Math.sin(turn), Math.cos(turn)) * smooth;
    guide.rotation.z = Math.sin(elapsed * 2.2) * 0.042;
    animateWings(this.guide, elapsed, 0);
    if (this.guide.wandArm) {
      this.guide.wandArm.rotation.z = 0.35 + Math.sin(elapsed * 3.8) * 0.29;
    }

    this.trailRing.position.x = guide.position.x;
    this.trailRing.position.z = guide.position.z;
    this.trailRing.scale.setScalar(1.19 + Math.sin(elapsed * 3) * 0.18);
    this.trailMat.opacity = 0.67 + Math.sin(elapsed * 3) * 0.19;
    for (let i = 0; i < this.trail.length; i++) {
      const fleck = this.trail[i]!;
      fleck.visible = guiding;
      if (!guiding) continue;
      const step = ((elapsed * 1.27 + i / this.trail.length) % 1) * 0.78 + 0.12;
      fleck.position.set(
        playerX + (guide.position.x - playerX) * step + Math.sin(elapsed * 3 + i) * 0.22,
        0.31 + step * step * 0.89,
        playerZ + (guide.position.z - playerZ) * step,
      );
      fleck.rotation.y = elapsed * 2 + i;
      fleck.scale.setScalar(0.44 + step * 0.65);
    }
  }

  dispose(): void {
    const geometries = new Set<BufferGeometry>();
    this.root.traverse((child) => {
      if (child instanceof Mesh) geometries.add(child.geometry as BufferGeometry);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.root.removeFromParent();
  }
}
