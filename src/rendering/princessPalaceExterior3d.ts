import {
  BoxGeometry,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Rose-gold rotunda and symmetrical galleries, batched by surface material. */
export function createPrincessPalaceExterior(): Group {
  const palace = new Group();
  palace.name = 'princess-palace-exterior';
  const ivory = new MeshStandardMaterial({ color: 0xffe8d8, roughness: 0.58 });
  const stone = new MeshStandardMaterial({ color: 0xdca8a8, roughness: 0.83 });
  const copper = new MeshStandardMaterial({ color: 0xca5077, metalness: 0.43, roughness: 0.33 });
  const gold = new MeshStandardMaterial({ color: 0xfad78b, metalness: 0.58, roughness: 0.36 });
  const glass = new MeshStandardMaterial({
    color: 0x754279,
    emissive: 0xef8bbd,
    emissiveIntensity: 0.37,
    metalness: 0.25,
    roughness: 0.22,
  });
  const jade = new MeshStandardMaterial({ color: 0x367b6e, roughness: 0.9 });
  const blossom = new MeshStandardMaterial({ color: 0xec7899, roughness: 0.64 });
  const batches = new Map<MeshStandardMaterial, BufferGeometry[]>();

  function add(
    material: MeshStandardMaterial,
    raw: BufferGeometry,
    x: number,
    y: number,
    z: number,
  ): void {
    const geometry = raw.index ? raw.toNonIndexed() : raw;
    if (geometry !== raw) raw.dispose();
    geometry.translate(x, y, z);
    const batch = batches.get(material) ?? [];
    batch.push(geometry);
    batches.set(material, batch);
  }

  function block(
    material: MeshStandardMaterial,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
  ): void {
    add(material, new BoxGeometry(w, h, d), x, y, z);
  }

  function arch(
    material: MeshStandardMaterial,
    halfWidth: number,
    stem: number,
    depth: number,
    x: number,
    y: number,
    z: number,
  ): void {
    const outline = new Shape();
    outline.moveTo(-halfWidth, 0);
    outline.lineTo(halfWidth, 0);
    outline.lineTo(halfWidth, stem);
    outline.absarc(0, stem, halfWidth, 0, Math.PI, false);
    outline.closePath();
    add(
      material,
      new ExtrudeGeometry(outline, { depth, bevelEnabled: false, curveSegments: 12 }),
      x,
      y,
      z,
    );
  }

  function onionDome(radius: number, height: number, x: number, y: number, z: number): void {
    const profile = [
      new Vector2(radius * 0.84, 0),
      new Vector2(radius, height * 0.2),
      new Vector2(radius * 0.93, height * 0.43),
      new Vector2(radius * 0.72, height * 0.64),
      new Vector2(radius * 0.39, height * 0.82),
      new Vector2(radius * 0.13, height * 0.93),
      new Vector2(0, height),
    ];
    add(copper, new LatheGeometry(profile, 32), x, y, z);
    add(gold, new TorusGeometry(radius * 0.86, 0.11, 6, 36).rotateX(Math.PI / 2), x, y + 0.12, z);
    add(
      gold,
      new OctahedronGeometry(radius * 0.17).scale(0.68, 1.65, 0.68),
      x,
      y + height + radius * 0.18,
      z,
    );
  }

  block(stone, 22, 0.46, 14.6, 0, 0.23, 0);
  block(ivory, 21.3, 0.36, 13.8, 0, 0.64, 0);
  block(stone, 5.4, 0.25, 0.62, 0, 0.13, 8.38);
  block(ivory, 5.15, 0.38, 0.7, 0, 0.26, 7.81);
  block(stone, 4.95, 0.56, 0.65, 0, 0.36, 7.28);
  block(stone, 17.5, 4.35, 8.2, 0, 2.96, 0.4);
  block(ivory, 17.8, 0.54, 8.45, 0, 5.17, 0.4);
  block(copper, 17.1, 0.62, 7.95, 0, 5.65, 0.4);
  block(ivory, 6.4, 6.42, 10.25, 0, 4.03, 0.55);
  block(gold, 6.53, 0.24, 10.4, 0, 7.17, 0.55);
  add(ivory, new CylinderGeometry(3.2, 3.2, 1.18, 32), 0, 7.8, 0.5);
  onionDome(3.8, 3.85, 0, 8.42, 0.5);

  arch(gold, 2.07, 2.14, 0.35, 0, 0.82, 5.67);
  arch(glass, 1.8, 2.04, 0.36, 0, 0.82, 5.8);
  block(gold, 0.07, 3.43, 0.075, 0, 2.55, 6.19);
  add(gold, new TorusGeometry(0.77, 0.13, 8, 28), 0, 5.96, 5.74);
  add(glass, new SphereGeometry(0.68, 16, 10).scale(1, 1, 0.2), 0, 5.96, 5.73);
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    add(
      gold,
      new OctahedronGeometry(0.23).scale(1, 1, 0.34).rotateZ(angle),
      Math.cos(angle) * 0.39,
      5.96 + Math.sin(angle) * 0.39,
      5.9,
    );
  }

  for (const side of [-1, 1]) {
    const towerX = side * 8.9;
    add(ivory, new CylinderGeometry(1.7, 1.92, 5.95, 24), towerX, 3.75, 3.85);
    add(stone, new CylinderGeometry(2.01, 2.17, 0.34, 24), towerX, 0.93, 3.85);
    add(gold, new CylinderGeometry(1.85, 1.85, 0.23, 24), towerX, 6.63, 3.85);
    onionDome(2.02, 2.95, towerX, 6.73, 3.85);
    arch(gold, 0.54, 0.81, 0.24, towerX, 3.12, 5.53);
    arch(glass, 0.41, 0.75, 0.25, towerX, 3.17, 5.59);
    const rearX = side * 5.55;
    add(ivory, new CylinderGeometry(1.25, 1.42, 6.82, 20), rearX, 3.8, -3.12);
    add(copper, new ConeGeometry(1.47, 2.5, 20), rearX, 8.34, -3.12);
    add(gold, new OctahedronGeometry(0.29), rearX, 9.66, -3.12);

    for (let bay = 0; bay < 2; bay++) {
      const x = side * (4.35 + bay * 2.05);
      arch(gold, 0.73, 1.05, 0.12, x, 2.05, 4.56);
      arch(glass, 0.57, 0.98, 0.13, x, 2.11, 4.62);
      block(ivory, 1.53, 0.14, 0.32, x, 2.04, 4.65);
      const pillarX = x - side;
      add(ivory, new CylinderGeometry(0.22, 0.27, 3.85, 12), pillarX, 2.92, 4.7);
      add(gold, new CylinderGeometry(0.36, 0.29, 0.19, 12), pillarX, 4.85, 4.7);
    }

    block(stone, 2.55, 0.22, 4.45, side * 4.05, 0.25, 7.6);
    for (let bed = 0; bed < 4; bed++) {
      const x = side * (3.5 + (bed % 2) * 1.03);
      const z = 6.34 + Math.floor(bed / 2) * 2.16;
      add(jade, new SphereGeometry(0.66, 12, 8).scale(1, 0.7, 1.1), x, 0.58, z);
      for (let petal = 0; petal < 5; petal++) {
        const angle = (petal * Math.PI * 2) / 5;
        const dx = Math.cos(angle) * 0.22;
        const dz = Math.sin(angle) * 0.22;
        add(blossom, new SphereGeometry(0.16, 8, 6).scale(1.08, 0.72, 1), x + dx, 0.98, z + dz);
      }
      add(gold, new SphereGeometry(0.125, 8, 6), x, 1.02, z);
    }
  }

  for (const [material, parts] of batches) {
    const geometry = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    if (!geometry) continue;
    const mesh = new Mesh(geometry, material);
    if (material === glass || material === blossom) mesh.userData['noShadowCast'] = true;
    palace.add(mesh);
  }
  return palace;
}
