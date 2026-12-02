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
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type Material,
  type Raycaster,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MERMAID_HOST_POSITION } from '../core/castleInterior';
import { PrincessFace3D } from './princessFace3d';

type Point = readonly [x: number, y: number, z: number];

const TAU = 2 * Math.PI;
const TAIL_TIP: Point = [1.36, 0.58, 0.66];
const PEARL = 0xfff4db;

function oval(center: Point, scale: Point, angle = 0): SphereGeometry {
  return new SphereGeometry(1, 20, 14)
    .scale(...scale)
    .rotateZ(angle)
    .translate(...center);
}

function strand(points: readonly Point[], radius: number, segments = 20): TubeGeometry {
  return new TubeGeometry(
    new CatmullRomCurve3(points.map((point) => new Vector3(...point))),
    segments,
    radius,
    7,
    false,
  );
}

function addSurface(parent: Group, parts: BufferGeometry[], material: Material): void {
  const geometry = mergeGeometries(parts)!;
  for (const part of parts) part.dispose();
  parent.add(new Mesh(geometry, material));
}

function coloredSurface(positions: number[], colors: number[], indices: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** The tapered, laterally curved body of the tail. */
function tailGeometry(): BufferGeometry {
  const spline = new CatmullRomCurve3(
    [[0, 2.32, -0.04], [0.04, 1.76, 0.04], [0.48, 1.12, 0.34], [0.94, 0.71, 0.57], TAIL_TIP].map(
      (point) => new Vector3(...point),
    ),
  );
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const teal = new Color(0x247a81);
  const turquoise = new Color(0x91f5cb);
  const tint = new Color();
  const forward = new Vector3(0, 0, 1);
  const center = new Vector3();
  const tangent = new Vector3();
  const across = new Vector3();
  const depth = new Vector3();
  const vertex = new Vector3();
  const rows = 58;
  const sides = 48;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    spline.getPoint(t, center);
    spline.getTangent(t, tangent);
    across.crossVectors(forward, tangent).normalize();
    depth.crossVectors(tangent, across).normalize();
    const radius = 0.36 * (1 - t) ** 0.95 + 0.095;
    for (let side = 0; side <= sides; side++) {
      const angle = (side / sides) * TAU;
      // Stagger the bright scalloped edges so the overlapping scales follow the bend.
      const band = t * 13;
      const scallop = Math.cos(angle * 9 + Math.floor(band) * Math.PI) * 0.2;
      const edge = (0.5 + 0.5 * Math.cos(TAU * (band + scallop))) ** 7;
      vertex
        .copy(center)
        .addScaledVector(across, Math.cos(angle) * (radius + edge * 0.008))
        .addScaledVector(depth, Math.sin(angle) * (radius * 0.76 + edge * 0.008));
      positions.push(vertex.x, vertex.y, vertex.z);
      tint.copy(teal).lerp(turquoise, 0.11 + t * 0.34 + Math.sin(angle) * 0.1 + edge * 0.31);
      colors.push(tint.r, tint.g, tint.b);
      if (row < rows && side < sides) {
        const a = row * (sides + 1) + side;
        const b = a + sides + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  return coloredSurface(positions, colors, indices);
}

/** Shallow ribbing and two overlapping lobes give the fin a translucent-shell silhouette. */
function finLobe(tip: Point, rootY: number): BufferGeometry {
  const [x, y, z] = tip;
  const span = Math.hypot(x, y);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const green = new Color(0x3ac8aa);
  const lavender = new Color(0xb7a7ef);
  const pearl = new Color(PEARL);
  const tint = new Color();
  const rows = 22;
  const strips = 20;
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const arc = Math.sin(t * Math.PI);
    const halfWidth = 0.025 * (1 - t) + 0.39 * arc ** 0.77;
    for (let strip = 0; strip <= strips; strip++) {
      const u = (strip / strips) * 2 - 1;
      const rib = arc * Math.cos(u * 5.25 * Math.PI) * 0.025;
      positions.push(
        x * t - (y / span) * halfWidth * u,
        y * t + rootY * (1 - t) + (x / span) * halfWidth * u,
        z * t + 0.2 * arc + rib - 0.075 * u ** 2 * arc,
      );
      tint
        .copy(green)
        .lerp(lavender, t * 0.67 + (0.5 + 0.5 * u) * 0.16)
        .lerp(pearl, Math.abs(u) ** 5 * 0.48 + t ** 4 * 0.28 + Math.max(0, rib) * 3.5);
      colors.push(tint.r, tint.g, tint.b);
      if (row < rows && strip < strips) {
        const a = row * (strips + 1) + strip;
        const b = a + strips + 1;
        indices.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
  }
  return coloredSurface(positions, colors, indices);
}

/** Nàng Tiên Cá Ngọc Trai, an original host floating above a palace floor medallion. */
export class MermaidHost3D {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly head = new Group();
  private readonly locks = new Group();
  private readonly fin = new Group();
  private readonly greetingArm = new Group();
  private readonly forearm = new Group();
  private readonly face: PrincessFace3D;
  private readonly hitTargets: Mesh[];
  private wasSpeaking = false;
  private greetingAt = -Infinity;

  constructor() {
    this.root.name = 'mermaidPalaceHost';
    this.root.position.set(MERMAID_HOST_POSITION.x, 0, MERMAID_HOST_POSITION.z);
    this.body.position.y = 0.4;
    this.root.add(this.body);

    const skin = new MeshStandardMaterial({
      color: 0xc18466,
      roughness: 0.74,
      emissive: 0x713528,
      emissiveIntensity: 0.17,
      fog: false,
    });
    const seaSilk = new MeshStandardMaterial({
      color: 0x68d9bc,
      roughness: 0.4,
      metalness: 0.17,
      fog: false,
    });
    const deepSilk = new MeshStandardMaterial({ color: 0x266181, roughness: 0.48, fog: false });
    const hair = new MeshStandardMaterial({ color: 0x382d59, roughness: 0.55, fog: false });
    const hairGlint = new MeshStandardMaterial({ color: 0x9877ad, roughness: 0.52, fog: false });
    const gold = new MeshStandardMaterial({
      color: 0xe0ac6e,
      metalness: 0.31,
      roughness: 0.31,
      fog: false,
    });
    const pearl = new MeshStandardMaterial({
      color: PEARL,
      roughness: 0.21,
      emissive: 0xf8c8b9,
      emissiveIntensity: 0.29,
      fog: false,
    });
    const scales = new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.37,
      metalness: 0.24,
      fog: false,
    });
    const finMat = new MeshStandardMaterial({
      vertexColors: true,
      side: DoubleSide,
      roughness: 0.42,
      metalness: 0.07,
      emissive: 0x778dbd,
      emissiveIntensity: 0.11,
      fog: false,
    });

    const tail = new Mesh(tailGeometry(), scales);
    tail.name = 'mermaidCurvedTail';
    this.fin.name = 'mermaidTailFin';
    this.fin.position.set(...TAIL_TIP);
    addSurface(
      this.fin,
      [finLobe([1.16, 0.84, 0.1], 0.03), finLobe([1.32, -0.32, 0.35], -0.05)],
      finMat,
    );
    this.body.add(tail, this.fin);
    addSurface(
      this.body,
      [
        oval([0, 2.71, -0.024], [0.421, 0.43, 0.231]),
        oval([0, 3.033, -0.03], [0.157, 0.22, 0.149]),
      ],
      skin,
    );
    addSurface(
      this.body,
      [oval([0, 2.54, 0], [0.406, 0.455, 0.258]), oval([0, 2.26, 0], [0.444, 0.22, 0.31])],
      deepSilk,
    );
    addSurface(
      this.body,
      [
        oval([-0.145, 2.628, 0.139], [0.225, 0.39, 0.145], -0.34),
        oval([0.145, 2.628, 0.139], [0.225, 0.39, 0.145], 0.34),
      ],
      seaSilk,
    );
    addSurface(
      this.body,
      [
        strand(
          [
            [-0.353, 2.85, 0.131],
            [-0.19, 2.69, 0.281],
            [0, 2.64, 0.295],
            [0.19, 2.69, 0.281],
            [0.353, 2.85, 0.131],
          ],
          0.026,
        ),
        new TorusGeometry(0.409, 0.026, 8, 44)
          .rotateX(Math.PI / 2)
          .scale(1.05, 1, 0.74)
          .translate(0, 2.314, 0),
      ],
      gold,
    );
    const necklace = Array.from({ length: 9 }, (_, i) => {
      const s = (i - 4) / 4;
      const r = 0.047 - 0.01 * Math.abs(s);
      return oval([s * 0.29, 2.776 + 0.11 * s * s, 0.276 - 0.137 * s * s], [r, r, r]);
    });
    necklace.push(oval([0, 2.681, 0.321], [0.065, 0.083, 0.04]));
    addSurface(this.body, necklace, pearl);

    this.buildArms(skin, pearl, gold);

    this.head.position.set(0, 3.412, -0.015);
    this.body.add(this.head);
    this.face = new PrincessFace3D(skin);
    this.face.setMakeup({ irisHex: 0x307678, blushHex: 0xe6a18c, lipHex: 0xad5767 });
    this.face.group.scale.setScalar(1.35);
    this.head.add(this.face.group, this.locks);
    addSurface(
      this.head,
      [
        oval([0, 0.012, -0.15], [0.343, 0.433, 0.213]),
        new SphereGeometry(1, 32, 20, 0, TAU, 0, Math.PI * 0.45)
          .scale(0.344, 0.428, 0.343)
          .translate(0, 0.018, -0.028),
        oval([-0.132, 0.293, 0.189], [0.224, 0.093, 0.13], 0.65),
        oval([0.17, 0.306, 0.188], [0.164, 0.083, 0.115], -0.79),
      ],
      hair,
    );
    addSurface(
      this.locks,
      [
        strand(
          [
            [-0.29, 0.24, -0.069],
            [-0.34, -0.028, 0.027],
            [-0.334, -0.29, 0.048],
            [-0.48, -0.506, 0.009],
            [-0.666, -0.61, -0.146],
          ],
          0.112,
        ),
        strand(
          [
            [0.27, 0.24, -0.128],
            [0.373, -0.034, -0.158],
            [0.403, -0.31, -0.104],
            [0.506, -0.537, -0.062],
            [0.706, -0.65, -0.2],
          ],
          0.13,
        ),
        strand(
          [
            [0.16, 0.05, -0.24],
            [0.247, -0.23, -0.29],
            [0.37, -0.51, -0.31],
            [0.564, -0.76, -0.256],
          ],
          0.142,
        ),
        oval([-0.657, -0.584, -0.15], [0.117, 0.069, 0.087], -0.32),
        oval([0.709, -0.648, -0.2], [0.13, 0.07, 0.099], -0.29),
      ],
      hair,
    );
    addSurface(
      this.locks,
      [
        strand(
          [
            [-0.337, 0.16, 0.019],
            [-0.368, -0.101, 0.122],
            [-0.405, -0.362, 0.107],
            [-0.55, -0.539, 0.067],
          ],
          0.019,
        ),
        strand(
          [
            [0.303, 0.135, -0.023],
            [0.4, -0.138, -0.027],
            [0.456, -0.386, 0.005],
            [0.624, -0.563, -0.037],
          ],
          0.021,
        ),
      ],
      hairGlint,
    );
    this.buildPearlComb(gold, pearl);

    addSurface(
      this.root,
      [
        new RingGeometry(1.718, 1.748, 56).rotateX(-Math.PI / 2).translate(0, 0.065, 0),
        new RingGeometry(1.882, 1.931, 56).rotateX(-Math.PI / 2).translate(0, 0.065, 0),
      ],
      new MeshBasicMaterial({
        color: 0x85ddcf,
        opacity: 0.81,
        transparent: true,
        depthWrite: false,
        fog: false,
      }),
    );
    const hidden = new MeshBasicMaterial({ visible: false });
    this.hitTargets = [
      new Mesh(new BoxGeometry(1.47, 2.43, 0.98).translate(0, 2.9, 0), hidden),
      new Mesh(new BoxGeometry(1.37, 1.65, 1.11).translate(0.32, 1.67, 0.18), hidden),
      new Mesh(new BoxGeometry(2.06, 1.22, 0.98).translate(1.67, 0.87, 0.65), hidden),
    ];
    this.body.add(...this.hitTargets);
    this.draw(0, false);
  }

  draw(elapsed: number, speaking: boolean): void {
    if (speaking && !this.wasSpeaking) this.greetingAt = elapsed;
    this.wasSpeaking = speaking;
    const phase = elapsed * 1.27;
    const greeting = Math.min(1, Math.max(0, (elapsed - this.greetingAt) / 1.5));
    const wave = Math.sin(greeting * Math.PI) ** 2;
    this.body.position.y = 0.4 + Math.sin(phase) * 0.11;
    this.body.rotation.y = Math.sin(phase * 0.53) * 0.07;
    this.body.rotation.z = Math.sin(phase * 0.67) * 0.022;
    this.fin.rotation.y = Math.sin(phase - 0.55) * 0.17;
    this.fin.rotation.z = Math.sin(phase - 0.94) * 0.067;
    this.head.rotation.x = Math.sin(phase * 0.67) * 0.031 + wave * 0.08;
    this.head.rotation.y = Math.sin(phase * 0.63) * 0.092;
    this.locks.rotation.z = Math.sin(phase - 0.8) * 0.054;
    this.greetingArm.rotation.z = 0.29 + wave * 1.0 + Math.sin(phase * 0.71) * 0.069;
    this.forearm.rotation.z = 0.26 + wave * (0.88 + 0.23 * Math.sin(greeting * TAU * 2));
    this.face.animate(elapsed, 0.58 + wave * 0.32, 0, Math.sin(phase * 0.63) * 0.21, 0.25);
  }

  resetGreeting(): void {
    this.wasSpeaking = false;
    this.greetingAt = -Infinity;
  }

  pick(raycaster: Raycaster): boolean {
    this.body.updateWorldMatrix(true, true);
    return raycaster.intersectObjects(this.hitTargets, false).length > 0;
  }

  dispose(): void {
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    this.root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      geometries.add(object.geometry);
      for (const material of [object.material].flat()) materials.add(material);
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }

  private buildArms(skin: Material, pearl: Material, gold: Material): void {
    addSurface(
      this.body,
      [
        oval([-0.421, 2.745, -0.013], [0.128, 0.21, 0.122], -0.25),
        oval([-0.521, 2.48, 0.034], [0.094, 0.18, 0.091], -0.44),
        oval([-0.591, 2.24, 0.14], [0.073, 0.147, 0.076], -0.24),
        oval([-0.611, 2.101, 0.197], [0.08, 0.104, 0.059], -0.03),
      ],
      skin,
    );
    this.greetingArm.position.set(0.369, 2.849, -0.014);
    this.forearm.position.set(0, -0.388, 0.05);
    this.greetingArm.add(this.forearm);
    this.body.add(this.greetingArm);
    addSurface(
      this.greetingArm,
      [
        oval([0, -0.077, 0], [0.129, 0.175, 0.112]),
        oval([0, -0.252, 0.023], [0.094, 0.199, 0.088]),
      ],
      skin,
    );
    addSurface(
      this.forearm,
      [
        oval([0, -0.125, 0.042], [0.079, 0.158, 0.077]),
        oval([0, -0.308, 0.076], [0.073, 0.105, 0.051]),
        oval([-0.055, -0.284, 0.094], [0.029, 0.051, 0.025], -0.45),
      ],
      skin,
    );
    addSurface(
      this.forearm,
      [new TorusGeometry(0.071, 0.017, 7, 20).rotateX(Math.PI / 2).translate(0, -0.239, 0.068)],
      gold,
    );
    addSurface(this.forearm, [oval([0, -0.231, 0.143], [0.033, 0.039, 0.03])], pearl);
  }

  private buildPearlComb(gold: Material, pearl: Material): void {
    const pearls: BufferGeometry[] = [];
    const spokes: BufferGeometry[] = [];
    for (let i = 0; i < 6; i++) {
      const x = -0.3 + i * 0.104;
      const y = 0.49 - 0.095 * ((i - 1.7) / 3) ** 2;
      const z = 0.17 - 0.46 * x ** 2;
      const r = 0.043 + 0.023 * Math.max(0, 1 - Math.abs(i - 1.5) / 2.5);
      spokes.push(
        strand(
          [
            [x - 0.028, y - 0.128, z + 0.033],
            [x - 0.014, y - 0.042, z + 0.008],
            [x, y, z],
          ],
          0.015,
          6,
        ),
      );
      pearls.push(oval([x, y, z], [r, r * 1.08, r]));
    }
    for (const side of [-1, 1]) {
      pearls.push(oval([side * 0.324, -0.145, 0.081], [0.056, 0.068, 0.052]));
    }
    addSurface(this.head, spokes, gold);
    addSurface(this.head, pearls, pearl);
  }
}
