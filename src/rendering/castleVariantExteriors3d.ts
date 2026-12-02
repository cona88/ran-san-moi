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
  Quaternion,
  Shape,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ShelterHouse } from '../core/types';

function stone(color: number, roughness = 0.68, metalness = 0.08): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness, metalness });
}

function glass(color: number, emissive: number, emissiveIntensity = 0.42): MeshStandardMaterial {
  return new MeshStandardMaterial({
    color,
    emissive,
    emissiveIntensity,
    metalness: 0.18,
    roughness: 0.2,
  });
}

function architecture(name: string) {
  const batches = new Map<MeshStandardMaterial, BufferGeometry[]>();

  function add(mat: MeshStandardMaterial, geometry: BufferGeometry, x = 0, y = 0, z = 0): void {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    if (flat !== geometry) geometry.dispose();
    flat.translate(x, y, z);
    const batch = batches.get(mat);
    if (batch) batch.push(flat);
    else batches.set(mat, [flat]);
  }

  function block(
    mat: MeshStandardMaterial,
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
  ): void {
    add(mat, new BoxGeometry(w, h, d), x, y, z);
  }

  function strut(
    mat: MeshStandardMaterial,
    width: number,
    depth: number,
    from: Vector3,
    to: Vector3,
  ): void {
    const direction = new Vector3().subVectors(to, from);
    const length = direction.length();
    const rotation = new Quaternion().setFromUnitVectors(
      new Vector3(0, 1, 0),
      direction.normalize(),
    );
    const center = new Vector3().addVectors(from, to).multiplyScalar(0.5);
    add(
      mat,
      new BoxGeometry(width, length, depth).applyQuaternion(rotation),
      center.x,
      center.y,
      center.z,
    );
  }

  function build(): Group {
    const group = new Group();
    group.name = name;
    for (const [mat, geometries] of batches) {
      const merged = mergeGeometries(geometries);
      for (const geometry of geometries) geometry.dispose();
      if (!merged) continue;
      const mesh = new Mesh(merged, mat);
      if (mat.emissive.getHex() !== 0) mesh.userData['noShadowCast'] = true;
      group.add(mesh);
    }
    return group;
  }

  return { add, block, strut, build };
}

function solidOutline(shape: Shape, depth: number): ExtrudeGeometry {
  return new ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 14 });
}

function entrance(
  halfWidth: number,
  stem: number,
  rise: number,
  depth: number,
  pointed = false,
): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(-halfWidth, 0);
  shape.lineTo(halfWidth, 0);
  shape.lineTo(halfWidth, stem);
  if (pointed) {
    shape.quadraticCurveTo(halfWidth, stem + rise * 0.62, 0, stem + rise);
    shape.quadraticCurveTo(-halfWidth, stem + rise * 0.62, -halfWidth, stem);
  } else {
    shape.bezierCurveTo(halfWidth, stem + rise, -halfWidth, stem + rise, -halfWidth, stem);
  }
  shape.closePath();
  return solidOutline(shape, depth);
}

function leaf(halfWidth: number, length: number): ExtrudeGeometry {
  const shape = new Shape();
  shape.moveTo(0, 0);
  shape.bezierCurveTo(halfWidth * 1.5, length * 0.3, halfWidth, length * 0.7, 0, length);
  shape.bezierCurveTo(-halfWidth, length * 0.7, -halfWidth * 1.5, length * 0.3, 0, 0);
  shape.closePath();
  return solidOutline(shape, 0.14);
}

/** An amber acorn lodge with a shingled cap and a leaf-roofed porch. */
export function createAcornLodge(shelter: ShelterHouse): Group {
  const { add, block, build } = architecture('acorn-lodge-exterior');
  const foundation = stone(0x7a6c56);
  const nut = stone(0xc8853d, 0.62);
  const cup = stone(0x694026);
  const shingles = [stone(0x9c542f), stone(0xc3683e), stone(0xab6334)];
  const green = stone(0x4f8a43);
  const lightGreen = stone(0x83a84d);
  const brass = stone(0xf4c469, 0.36, 0.58);
  const amberWindow = glass(0xffeca2, shelter.colorHex, 0.8);

  add(foundation, new CylinderGeometry(4.32, 4.6, 0.52, 14), 0, 0.4, 0);
  add(
    nut,
    new LatheGeometry(
      [
        new Vector2(0, 0.5),
        new Vector2(2.72, 0.52),
        new Vector2(3.34, 1.12),
        new Vector2(3.55, 2.46),
        new Vector2(3.48, 3.63),
        new Vector2(3.24, 4.68),
        new Vector2(0, 4.68),
      ],
      28,
    ),
  );
  add(
    cup,
    new LatheGeometry(
      [
        new Vector2(0, 4.39),
        new Vector2(3.31, 4.39),
        new Vector2(3.87, 4.65),
        new Vector2(3.71, 5.49),
        new Vector2(3.19, 6.22),
        new Vector2(2.36, 7.06),
        new Vector2(1.21, 7.61),
        new Vector2(0, 7.88),
      ],
      32,
    ),
  );

  for (const [row, ring] of [
    [0, 3.78],
    [1, 3.6],
    [2, 3.19],
    [3, 2.53],
    [4, 1.62],
  ] as const) {
    const count = 16 - row * 2;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + row * 0.21;
      const tile = new SphereGeometry(1, 8, 6)
        .scale(0.57, 0.48, 0.2)
        .rotateX(-0.15 - 0.09 * row)
        .rotateY(angle);
      add(
        shingles[(i + row) % shingles.length]!,
        tile,
        Math.sin(angle) * ring,
        4.82 + row * 0.64,
        Math.cos(angle) * ring,
      );
    }
  }
  add(cup, new CylinderGeometry(0.25, 0.39, 1.55, 9).rotateZ(-0.55), 0.38, 8.28, 0);

  add(brass, entrance(1.15, 1.97, 1.25, 0.28), 0, 0.65, 3.28);
  add(amberWindow, entrance(0.89, 1.8, 1.02, 0.27), 0, 0.68, 3.37);
  block(cup, 0.075, 2.47, 0.14, 0, 1.9, 3.66);
  for (const side of [-1, 1]) {
    const x = side * 1.97;
    const y = 2.58;
    add(brass, new TorusGeometry(0.62, 0.1, 8, 20).rotateY(side * 0.58), x, y, 2.93);
    add(
      amberWindow,
      new SphereGeometry(0.63, 14, 10).scale(1, 1, 0.24).rotateY(side * 0.58),
      x,
      y,
      2.9,
    );
    add(cup, new CylinderGeometry(0.14, 0.2, 2.88, 7), side * 1.43, 1.98, 4.66);
    add(
      green,
      leaf(1.01, 3.06)
        .rotateX(1.78)
        .rotateY(side * 0.24),
      side * 0.62,
      4.11,
      3.34,
    );
    add(
      lightGreen,
      new CylinderGeometry(0.045, 0.09, 2.22, 6).rotateX(1.78).rotateY(side * 0.24),
      side * 0.96,
      3.94,
      4.57,
    );
  }
  block(foundation, 3.35, 0.45, 2.01, 0, 0.5, 4.35);
  block(brass, 3.42, 0.16, 0.7, 0, 0.47, 5.7);
  return build();
}

/** Three offset mushroom turrets connected by an elevated timber gallery. */
export function createMushroomTowerCourt(shelter: ShelterHouse): Group {
  const { add, block, strut, build } = architecture('mushroom-tower-court-exterior');
  const stoneBase = stone(0x5f8375);
  const ivory = stone(0xffeacb, 0.76);
  const bark = stone(0x7e4d47);
  const roofs = [stone(shelter.colorHex, 0.46), stone(0xae83e7, 0.45), stone(0x74b58b, 0.47)];
  const trim = stone(0xf3ca83, 0.4, 0.35);
  const lantern = glass(0xffffd6, 0xdfff78, 0.86);

  add(stoneBase, new CylinderGeometry(6.85, 7.27, 0.5, 12), 0, 0.44, -0.35);
  const towers = [
    { x: 0, z: -2.7, height: 7.7, cap: 2.72, r: 1.73 },
    { x: -3.81, z: 0.32, height: 5.72, cap: 2.41, r: 1.51 },
    { x: 3.8, z: 1.02, height: 4.36, cap: 2.31, r: 1.5 },
  ];

  for (const [index, tower] of towers.entries()) {
    const { x, z, height, cap, r } = tower;
    const color = roofs[index]!;
    add(ivory, new CylinderGeometry(r * 0.85, r, height, 15), x, 0.45 + height / 2, z);
    add(bark, new CylinderGeometry(r + 0.13, r + 0.18, 0.5, 15), x, 0.7, z);
    add(trim, new CylinderGeometry(cap, cap * 0.98, 0.23, 22), x, height + 0.45, z);
    add(
      color,
      new SphereGeometry(cap, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2).scale(
        1,
        index === 0 ? 0.82 : 0.64,
        1,
      ),
      x,
      height + 0.52,
      z,
    );
    add(trim, new OctahedronGeometry(0.26), x, height + (index === 0 ? 3.02 : 2.21), z);

    for (const angle of [-0.6, 0.58, Math.PI, Math.PI / 2]) {
      const wx = x + Math.sin(angle) * r * 0.925;
      const wz = z + Math.cos(angle) * r * 0.925;
      for (const wy of [2.15, height - 0.72]) {
        add(bark, entrance(0.39, 0.4, 0.58, 0.2).rotateY(angle), wx, wy, wz);
        add(
          lantern,
          entrance(0.27, 0.32, 0.41, 0.23).rotateY(angle),
          wx + Math.sin(angle) * 0.03,
          wy + 0.055,
          wz + Math.cos(angle) * 0.03,
        );
      }
    }
  }

  const galleryY = 3.46;
  block(bark, 6.35, 0.42, 1.83, 0, galleryY, 1.38);
  for (const z of [0.5, 2.26]) {
    block(trim, 6.35, 0.13, 0.13, 0, galleryY + 0.91, z);
    for (let x = -2.85; x < 3.05; x += 0.66) {
      block(bark, 0.12, 0.7, 0.15, x, galleryY + 0.57, z);
    }
  }
  for (const side of [-1, 1]) {
    strut(
      bark,
      0.24,
      0.24,
      new Vector3(side * 2.03, 1.08, 1.65),
      new Vector3(side * 0.86, 3.28, 1.65),
    );
    add(lantern, new OctahedronGeometry(0.32), side * 1.58, 2.85, 2.11);
  }

  block(ivory, 2.85, 2.5, 1.72, 0, 1.95, -0.38);
  add(bark, entrance(1.31, 1.14, 0.93, 0.48), 0, 0.68, 0.42);
  add(lantern, entrance(1.07, 1.03, 0.77, 0.46), 0, 0.72, 0.55);
  for (let i = 0; i < 4; i++) {
    block(i % 2 === 0 ? trim : bark, 1.8, 0.11, 0.55, 0, 0.74, 1.53 + i * 0.58);
  }
  return build();
}

/** A lavender ice cathedral with buttresses, a snowflake rose window and a pointed nave. */
export function createSnowflakeCathedral(shelter: ShelterHouse): Group {
  const { add, block, strut, build } = architecture('snowflake-cathedral-exterior');
  const plinth = stone(0x95a1c9);
  const masonry = stone(0xcbd6ef, 0.47, 0.18);
  const silver = stone(0xf6f1ff, 0.3, 0.56);
  const roof = stone(0x604698, 0.28, 0.28);
  const ice = glass(0xc8b9ff, shelter.colorHex, 0.62);
  const portal = glass(0x9180e8, 0xbba7fd, 0.48);

  block(plinth, 12.3, 0.5, 9.4, 0, 0.37, -0.45);
  block(silver, 11.58, 0.22, 8.8, 0, 0.7, -0.55);
  block(masonry, 6.2, 5.62, 7.35, 0, 3.51, -0.57);
  const gable = new Shape().moveTo(-3.33, 0).lineTo(3.33, 0).lineTo(0, 3.15).closePath();
  add(roof, solidOutline(gable, 7.72), 0, 6.29, -4.51);
  for (const z of [-4.55, -2.35, -0.1, 2.19, 3.24]) {
    for (const side of [-1, 1]) {
      strut(silver, 0.17, 0.26, new Vector3(side * 3.35, 6.27, z), new Vector3(0, 9.49, z));
    }
  }

  for (const side of [-1, 1]) {
    const x = side * 4.22;
    add(masonry, new CylinderGeometry(1.22, 1.39, 7.63, 8), x, 4.51, 2.47);
    add(silver, new CylinderGeometry(1.39, 1.35, 0.34, 8), x, 8.25, 2.47);
    add(roof, new ConeGeometry(1.39, 3.4, 8), x, 10.01, 2.47);
    add(ice, new OctahedronGeometry(0.4).scale(0.73, 1.42, 0.73), x, 12.02, 2.47);
    add(ice, entrance(0.4, 1.71, 0.93, 0.13, true), x, 4.46, 3.69);
    for (const z of [-3.02, 0.04]) {
      const buttressX = side * 4.47;
      block(plinth, 0.8, 2.4, 0.75, buttressX, 1.77, z);
      strut(silver, 0.39, 0.55, new Vector3(buttressX, 2.86, z), new Vector3(side * 3.05, 4.85, z));
      add(
        ice,
        entrance(0.34, 1.64, 0.83, 0.14, true).rotateY((side * Math.PI) / 2),
        side * 3.06,
        3.03,
        z - 0.55,
      );
    }
  }

  const front = 3.27;
  add(silver, entrance(1.59, 1.7, 1.49, 0.4, true), 0, 0.8, front);
  add(portal, entrance(1.32, 1.58, 1.31, 0.34, true), 0, 0.86, front + 0.18);
  block(silver, 0.075, 2.78, 0.13, 0, 2.31, front + 0.53);
  add(ice, new SphereGeometry(0.94, 20, 13).scale(1, 1, 0.15), 0, 5.34, front);
  add(silver, new TorusGeometry(0.92, 0.11, 8, 28), 0, 5.34, front + 0.15);
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2;
    add(
      silver,
      new BoxGeometry(0.072, 0.79, 0.08).rotateZ(-angle),
      Math.sin(angle) * 0.42,
      5.34 + Math.cos(angle) * 0.42,
      front + 0.19,
    );
    for (const side of [-1, 1]) {
      add(
        silver,
        new BoxGeometry(0.06, 0.27, 0.08).rotateZ(-angle + side * 0.81),
        Math.sin(angle) * 0.57 + Math.sin(angle - side * 0.81) * 0.11,
        5.34 + Math.cos(angle) * 0.57 + Math.cos(angle - side * 0.81) * 0.11,
        front + 0.19,
      );
    }
  }
  for (let i = 0; i < 3; i++) {
    block(plinth, 3.45 + i * 0.4, 0.65 - i * 0.12, 0.47, 0, 0.53 - i * 0.08, 4.3 + i * 0.46);
  }
  return build();
}

/** An asymmetrical jade prism pair joined by a suspended glass bridge. */
export function createPrismTwinTowers(shelter: ShelterHouse): Group {
  const { add, block, strut, build } = architecture('prism-twin-towers-exterior');
  const plinth = stone(0x49766e);
  const dark = stone(0x153f48, 0.33, 0.23);
  const jade = glass(0x308e79, shelter.colorHex, 0.3);
  const glassPanel = glass(0x94edbd, 0x81f6cc, 0.55);
  const gold = stone(0xffdb9c, 0.28, 0.58);

  add(plinth, new CylinderGeometry(7.0, 7.46, 0.54, 8).rotateY(Math.PI / 8), 0, 0.4, 0);
  add(dark, new CylinderGeometry(6.38, 6.64, 0.26, 8).rotateY(Math.PI / 8), 0, 0.77, 0);
  const towers = [
    { x: -3.6, z: -0.85, h: 9.8, cap: 3.86, normal: 0.16 },
    { x: 3.46, z: 0.31, h: 7.36, cap: 2.64, normal: -0.12 },
  ];
  const angle = Math.PI / 3;
  for (const { x, z, h, cap, normal } of towers) {
    add(dark, new CylinderGeometry(2.21, 2.55, h, 3).rotateY(angle), x, 0.86 + h / 2, z);
    add(dark, new CylinderGeometry(2.56, 2.77, 0.7, 3).rotateY(angle), x, 1.09, z);
    add(
      jade,
      new ConeGeometry(2.31, cap, 3).rotateY(angle).rotateZ(normal),
      x + normal * 1.1,
      0.84 + h + cap / 2,
      z,
    );
    add(gold, new CylinderGeometry(2.36, 2.36, 0.18, 3).rotateY(angle), x, h + 0.87, z);

    for (const y of [2.5, h * 0.56, h * 0.8]) {
      add(glassPanel, new OctahedronGeometry(0.75).scale(0.84, 1.72, 0.15), x, y + 0.44, z + 1.28);
    }
    for (const a of [angle, angle + (2 * Math.PI) / 3, angle + (4 * Math.PI) / 3]) {
      strut(
        gold,
        0.09,
        0.09,
        new Vector3(x + Math.sin(a) * 2.5, 1.44, z + Math.cos(a) * 2.5),
        new Vector3(x + Math.sin(a) * 2.26, h + 0.85, z + Math.cos(a) * 2.26),
      );
    }
  }

  block(gold, 6.18, 0.3, 1.75, 0, 5.5, -0.09);
  block(jade, 5.81, 0.18, 1.52, 0, 6.95, -0.09);
  for (const z of [-0.87, 0.69]) {
    block(glassPanel, 5.65, 1.08, 0.12, 0, 6.17, z);
    block(gold, 5.8, 0.12, 0.18, 0, 6.73, z);
    for (const x of [-2.1, -1.06, 0, 1.06, 2.1]) {
      strut(gold, 0.08, 0.13, new Vector3(x - 0.43, 5.69, z), new Vector3(x + 0.24, 6.72, z));
    }
  }

  for (const side of [-1, 1]) {
    const x = side * 1.43;
    add(dark, new CylinderGeometry(0.3, 0.51, 2.82, 4).rotateY(Math.PI / 4), x, 2.26, 2.87);
    add(glassPanel, new OctahedronGeometry(0.43).scale(0.83, 1.64, 0.83), x, 3.88, 2.87);
  }
  for (let i = 0; i < 4; i++) {
    block(
      i % 2 === 0 ? plinth : gold,
      2.84 + i * 0.26,
      0.21,
      0.85,
      0,
      0.88 - i * 0.11,
      3.19 + i * 0.82,
    );
  }
  return build();
}
