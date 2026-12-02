import {
  BufferGeometry,
  Color,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  MeshStandardMaterial,
  Object3D,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  type Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vec2 } from '../core/types';

const SCHOOL_SIZE = 6;
const SCHOOLS = [
  { x: -7.5, z: 29.5, rx: 2.6, rz: 4.3, speed: 0.56, phase: 1, color: 0xffa24f },
  { x: 8.2, z: 29.5, rx: 2.9, rz: 4.9, speed: -0.51, phase: 1.8, color: 0xfba5df },
];
const RAY_PATHS = [
  { x: -8.6, z: 40, rx: 2.5, rz: 4.1, speed: 0.39, phase: 0.9, color: 0x9ee8ea },
  { x: 10.5, z: 40, rx: 2.8, rz: 4.7, speed: -0.34, phase: 2.1, color: 0xd4c6ff },
];
const SWIM_PATHS = [...SCHOOLS, ...RAY_PATHS];
type WildlifeMesh = InstancedMesh<BufferGeometry, MeshStandardMaterial>;

function paint(geometry: BufferGeometry, pigment: Color | number): BufferGeometry {
  const color = pigment instanceof Color ? pigment : new Color(pigment);
  const positions = geometry.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  for (let i = 0; i < positions.count; i++) color.toArray(colors, i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
}

function mergeParts(parts: BufferGeometry[]): BufferGeometry {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return geometry;
}

function fishBody(): BufferGeometry {
  const body = new SphereGeometry(1, 16, 12).scale(0.28, 0.24, 0.71);
  const positions = body.getAttribute('position');
  const colors = new Float32Array(positions.count * 3);
  const amber = new Color(0xffd387);
  const pale = new Color(0xfff7e8);
  const border = new Color(0xba626a);
  const color = new Color();
  for (let i = 0; i < positions.count; i++) {
    const z = positions.getZ(i);
    const band = Math.min(Math.abs(z + 0.28), Math.abs(z - 0.19));
    color.copy(amber).lerp(pale, Math.max(0, -positions.getY(i) * 2.3));
    if (band < 0.06) color.copy(pale);
    else if (band < 0.135) color.lerp(border, 0.42);
    color.toArray(colors, i * 3);
  }
  body.setAttribute('color', new Float32BufferAttribute(colors, 3));

  const parts: BufferGeometry[] = [body];
  for (const sign of [-1, 1]) {
    parts.push(
      paint(
        new SphereGeometry(1, 8, 5).scale(0.044, 0.048, 0.05).translate(sign * 0.201, 0.104, 0.435),
        0x17233b,
      ),
      paint(
        new SphereGeometry(1, 8, 5)
          .scale(0.09, 0.038, 0.24)
          .rotateY(sign * 0.73)
          .translate(sign * 0.25, -0.04, -0.05),
        0xffe7bb,
      ),
    );
  }
  return mergeParts(parts);
}

function fishTail(): BufferGeometry {
  const tail = new Shape();
  tail.moveTo(0, 0.11);
  tail.quadraticCurveTo(0.16, -0.19, 0.37, -0.4);
  tail.quadraticCurveTo(0.37, -0.63, 0, -0.39);
  tail.quadraticCurveTo(-0.37, -0.63, -0.37, -0.4);
  tail.quadraticCurveTo(-0.16, -0.19, 0, 0.11);
  return paint(new ShapeGeometry(tail, 7).rotateX(-Math.PI / 3).rotateY(Math.PI), 0xffcc94);
}

function rayBody(): BufferGeometry {
  // A swept leading edge and a narrower trailing edge create the ray's diamond silhouette.
  const span = 10;
  const chords = 8;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const getSurface = (x: number, t: number): number =>
    0.14 * (1 - Math.abs(x)) ** 2 * Math.sin(Math.PI * t) + 0.04 * x * x;
  const getZ = (x: number, t: number): number => {
    const front = 0.82 - 1.34 * Math.abs(x) ** 1.45;
    const back = -1.03 + 0.51 * Math.abs(x) ** 1.3;
    return front + (back - front) * t;
  };
  for (let i = 0; i <= span; i++) {
    const x = (i / span) * 2 - 1;
    for (let j = 0; j <= chords; j++) {
      const t = j / chords;
      positions.push(x * 1.84, getSurface(x, t), getZ(x, t));
      uvs.push(i / span, t);
      if (i < span && j < chords) {
        const a = i * (chords + 1) + j;
        const b = a + chords + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const wings = new BufferGeometry();
  wings.setAttribute('position', new Float32BufferAttribute(positions, 3));
  wings.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  wings.setIndex(indices);
  wings.computeVertexNormals();
  const colors = new Float32Array(positions.length);
  const blue = new Color(0x485488);
  const edge = new Color(0xa4cdea);
  const tint = new Color();
  for (let i = 0; i < positions.length / 3; i++) {
    tint.copy(blue).lerp(edge, Math.max(0, Math.abs(positions[i * 3]!) / 1.84 - 0.48));
    tint.toArray(colors, i * 3);
  }
  wings.setAttribute('color', new Float32BufferAttribute(colors, 3));

  const parts = [wings];
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 8; i++) {
      const x = sign * (0.21 + 0.16 * (i % 4));
      const t = 0.27 + 0.39 * Math.floor(i / 4) + 0.055 * (i % 2);
      const size = 0.038 + 0.015 * ((i + 1) % 3);
      parts.push(
        paint(
          new SphereGeometry(1, 7, 4)
            .scale(size, 0.011, size)
            .translate(x * 1.84, getSurface(x, t) + 0.014, getZ(x, t)),
          0xe9f9e3,
        ),
      );
    }
  }
  parts.push(
    paint(
      new SphereGeometry(1, 10, 6)
        .scale(0.063, 0.038, 0.83)
        .rotateY(-0.08)
        .translate(0.055, 0.004, -1.62),
      0x4477a6,
    ),
  );
  return mergeParts(parts);
}

/** Small schools and spotted rays swimming between the open-water sides of the palace approach. */
export class LagoonWildlife3D {
  private readonly root = new Group();
  private readonly transform = new Object3D();
  private readonly time = { value: 0 };
  private fish: WildlifeMesh | null = null;
  private tails: WildlifeMesh | null = null;
  private rays: WildlifeMesh | null = null;
  private anchor: Vec2 | null = null;

  constructor(parent: Group) {
    this.root.name = 'mermaidLagoonWildlife';
    this.root.visible = false;
    parent.add(this.root);
  }

  place(anchor: Vec2 | undefined, hasWater: (x: number, z: number) => boolean): void {
    this.anchor =
      anchor &&
      SWIM_PATHS.every(
        ({ x, z, rx, rz }) =>
          hasWater(anchor.x + x - rx - 2, anchor.z + z - rz - 2) &&
          hasWater(anchor.x + x + rx + 2, anchor.z + z + rz + 2),
      )
        ? anchor
        : null;
    if (this.anchor) this.root.position.set(this.anchor.x, 0, this.anchor.z);
    else this.root.visible = false;
  }

  draw(elapsed: number, focus: Vector3): void {
    const { anchor } = this;
    this.root.visible = Boolean(anchor && Math.hypot(focus.x - anchor.x, focus.z - anchor.z) < 104);
    if (!this.root.visible) return;
    if (!this.fish) this.build();
    const fish = this.fish!;
    const tails = this.tails!;
    const rays = this.rays!;
    const pose = this.transform;
    this.time.value = elapsed;

    for (let school = 0; school < SCHOOLS.length; school++) {
      const route = SCHOOLS[school]!;
      for (let member = 0; member < SCHOOL_SIZE; member++) {
        const index = school * SCHOOL_SIZE + member;
        const size = 0.87 + ((member * 3) % 5) * 0.12;
        const offset = Math.floor(member / 2) * 0.53 + (member % 2) * 0.15;
        const phase = elapsed * route.speed + route.phase - offset * Math.sign(route.speed);
        const swim = elapsed * 7.2 + member * 0.71;
        const width = route.rx + (member % 2 === 0 ? 0.72 : -0.72);
        const x = route.x + Math.cos(phase) * width;
        const z = route.z + Math.sin(phase) * route.rz;
        const bank = Math.atan2(
          -Math.sin(phase) * width * route.speed,
          Math.cos(phase) * route.rz * route.speed,
        );
        const y = -0.39 + Math.sin(swim * 0.4) * 0.045;
        pose.position.set(x, y, z);
        pose.scale.setScalar(size);
        pose.rotation.set(0, bank, Math.sin(swim) * 0.12);
        pose.updateMatrix();
        fish.setMatrixAt(index, pose.matrix);

        pose.position.set(x - Math.sin(bank) * 0.63 * size, y, z - Math.cos(bank) * 0.63 * size);
        pose.rotation.y = bank + Math.sin(swim) * 0.42;
        pose.updateMatrix();
        tails.setMatrixAt(index, pose.matrix);
      }
    }
    fish.instanceMatrix.needsUpdate = true;
    tails.instanceMatrix.needsUpdate = true;

    for (let index = 0; index < RAY_PATHS.length; index++) {
      const route = RAY_PATHS[index]!;
      const phase = elapsed * route.speed + route.phase;
      const x = Math.cos(phase);
      const z = Math.sin(phase);
      pose.position.set(route.x + x * route.rx, -0.2, route.z + z * route.rz);
      pose.scale.setScalar(index === 0 ? 1.22 : 1.05);
      pose.rotation.set(
        0,
        Math.atan2(-z * route.rx * route.speed, x * route.rz * route.speed),
        x * 0.08,
      );
      pose.updateMatrix();
      rays.setMatrixAt(index, pose.matrix);
    }
    rays.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.fish, this.tails, this.rays]) {
      if (!mesh) continue;
      mesh.geometry.dispose();
      mesh.material.dispose();
      mesh.dispose();
    }
    this.root.removeFromParent();
    this.root.clear();
  }

  private build(): void {
    const makeMesh = (geometry: BufferGeometry, count: number) => {
      const material = new MeshStandardMaterial({
        side: DoubleSide,
        vertexColors: true,
        metalness: 0.08,
        roughness: 0.4,
        emissive: 0x4fa3b2,
        emissiveIntensity: 0.1,
      });
      const mesh = new InstancedMesh(geometry, material, count);
      mesh.frustumCulled = false;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      this.root.add(mesh);
      return mesh;
    };
    this.fish = makeMesh(fishBody(), SCHOOL_SIZE * SCHOOLS.length);
    this.tails = makeMesh(fishTail(), SCHOOL_SIZE * SCHOOLS.length);
    this.rays = makeMesh(rayBody(), RAY_PATHS.length);
    for (let i = 0; i < SCHOOLS.length; i++) {
      const color = new Color(SCHOOLS[i]!.color);
      for (let j = 0; j < SCHOOL_SIZE; j++) {
        this.fish.setColorAt(i * SCHOOL_SIZE + j, color);
        this.tails.setColorAt(i * SCHOOL_SIZE + j, color);
      }
    }
    for (let i = 0; i < RAY_PATHS.length; i++) {
      this.rays.setColorAt(i, new Color(RAY_PATHS[i]!.color));
    }
    const material = this.rays.material;
    const time = this.time;
    material.customProgramCacheKey = () => 'lagoon-ray-fin-v1';
    material.onBeforeCompile = (shader) => {
      shader.uniforms['lagoonSwimTime'] = time;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float lagoonSwimTime;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          float span = abs(position.x);
          transformed.y += span * span * sin(lagoonSwimTime * 2.9 + position.z * 2.2) * 0.055;
        `,
        );
    };
  }
}
