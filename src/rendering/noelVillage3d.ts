import {
  BoxGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Group,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

interface NoelVillageContext {
  readonly root: Group;
  readonly details: Group;
  readonly geometries: BufferGeometry[];
  readonly materials: Material[];
  readonly animate: ((elapsed: number) => void)[];
  readonly scale: number;
}

const SNOW = 0xe8f5ff;
const CREAM = 0xffe8c0;
const GOLD = 0xffbb4d;
const BERRY = 0xb73449;
const IRON = 0x243448;
const PINE = 0x245447;
const LANTERN = 0xffc568;
const BULBS = [0xffcd59, 0xff6e78, 0x86ffdb, 0x91c9ff] as const;
const TAU = Math.PI * 2;

function paint(raw: BufferGeometry, hex: number): BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  geo.deleteAttribute('uv');
  if (!geo.hasAttribute('color')) {
    const color = new Color(hex);
    const count = geo.getAttribute('position').count;
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) color.toArray(colors, i * 3);
    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  }
  return geo;
}

function attachBatch(
  ctx: NoelVillageContext,
  parent: Group,
  parts: BufferGeometry[],
  material: Material,
): void {
  const geometry = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  geometry.scale(ctx.scale, ctx.scale, ctx.scale).translate(0, (ctx.scale - 1) * 0.5, 0);
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = material instanceof MeshStandardMaterial;
  mesh.receiveShadow = mesh.castShadow;
  ctx.geometries.push(geometry);
  ctx.materials.push(material);
  parent.add(mesh);
}

/** A tapered bough with scalloped branch ends and irregular patches of snow. */
function spruceCrown(radius: number, height: number, phase: number): LatheGeometry {
  const profile = [
    [0, 0.05],
    [0.72, 0],
    [0.99, 0.1],
    [1, 0.16],
    [0.93, 0.23],
    [0.83, 0.28],
    [0.74, 0.34],
    [0.58, 0.48],
    [0.43, 0.64],
    [0.28, 0.8],
    [0.13, 0.94],
    [0, 1.04],
  ];
  const geo = new LatheGeometry(
    profile.map(([r, y]) => new Vector2(r, y)),
    40,
  );
  const pos = geo.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const shade = new Color();
  const pineShadow = new Color(0x113e38);
  const pineTip = new Color(0x358964);
  const snow = new Color(SNOW);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const angle = Math.atan2(x, z);
    const lobes = Math.cos(angle * 7 + phase);
    const edge = 1 - Math.min(1, y);
    const taper = 1 + lobes * edge * 0.13;
    pos.setXYZ(i, x * radius * taper, height * (y + 0.07 * lobes * edge), z * radius * taper);
    const snowLine = 0.23 + 0.045 * lobes + 0.08 * Math.sin(angle * 3 - phase);
    shade.copy(pineShadow).lerp(pineTip, Math.min(1, y + 0.22 + lobes * 0.1));
    shade.lerp(snow, Math.max(0, Math.min(1, (y - snowLine) * 3)) * (0.5 + lobes * 0.36));
    shade.toArray(colors, i * 3);
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function starGeometry(): ExtrudeGeometry {
  const shape = new Shape();
  for (let i = 0; i < 10; i++) {
    const angle = Math.PI / 2 + (i * TAU) / 10;
    const radius = i % 2 === 0 ? 2 : 0.9;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new ExtrudeGeometry(shape, {
    depth: 0.32,
    bevelThickness: 0.12,
    bevelSize: 0.12,
    bevelSegments: 2,
  }).center();
}

/** The Christmas tree and workshop roofs frame open lanes through the village plaza. */
export function populateNoelVillage(ctx: NoelVillageContext): void {
  const solid: BufferGeometry[] = [];
  const ornaments: BufferGeometry[] = [];
  const lights: BufferGeometry[] = [];
  const add = (geo: BufferGeometry, hex: number): void => {
    solid.push(paint(geo, hex));
  };
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    hex: number,
    roll = 0,
  ): void => add(new BoxGeometry(w, h, d).rotateZ(roll).translate(x, y, z), hex);
  const bulb = (r: number, x: number, y: number, z: number, hex: number): void => {
    lights.push(paint(new SphereGeometry(r, 8, 6).translate(x, y, z), hex));
  };
  const snowBank = (x: number, z: number, radius: number, height: number): void => {
    add(
      new SphereGeometry(1, 12, 8).scale(radius, height, radius * 0.71).translate(x, -0.5, z),
      SNOW,
    );
  };

  // Slate pavers within the snowy village make the warm colors easier to see.
  add(
    new CircleGeometry(1, 64)
      .rotateX(-Math.PI / 2)
      .scale(13.5, 1, 16)
      .translate(3, -0.433, 0),
    0x8eaab7,
  );
  add(
    new TorusGeometry(1, 0.018, 5, 64)
      .rotateX(Math.PI / 2)
      .scale(13.1, 1, 15.55)
      .translate(3, -0.435, 0),
    0xe4fafb,
  );
  for (let i = 0; i < 11; i++) {
    const angle = (i * TAU) / 11;
    const x = 3 + Math.cos(angle) * 11.8;
    const z = Math.sin(angle) * 14;
    add(
      new CylinderGeometry(0.72, 0.8, 0.055, 6).translate(x, -0.417, z),
      i % 2 ? 0xbbcdd4 : 0xa6becc,
    );
  }

  const treeX = 3;
  const treeZ = -10;
  add(new CylinderGeometry(0.65, 0.88, 5.5, 10).translate(treeX, 2.2, treeZ), 0x694234);
  add(new CylinderGeometry(2.5, 2.65, 0.8, 24).translate(treeX, 0, treeZ), 0x476476);
  add(new CylinderGeometry(2.55, 2.58, 0.18, 24).translate(treeX, 0.48, treeZ), SNOW);
  const tiers = [
    { y: 2.55, r: 7.4, h: 7.2, n: 27 },
    { y: 6.15, r: 6.2, h: 6.8, n: 23 },
    { y: 9.55, r: 5, h: 6.3, n: 19 },
    { y: 12.55, r: 3.8, h: 5.65, n: 16 },
    { y: 15.55, r: 2.65, h: 4.8, n: 13 },
    { y: 18.15, r: 1.65, h: 4.4, n: 9 },
  ];
  tiers.forEach(({ y, r, h, n }, tier) => {
    const phase = tier * 1.74;
    add(spruceCrown(r, h, phase).translate(treeX, y, treeZ), PINE);
    const swag: Vector3[] = [];
    for (let i = 0; i <= n; i++) {
      const angle = phase + (i * TAU) / n;
      const lobes = Math.cos(angle * 7 + phase);
      const reach = r * (1.04 + 0.1 * lobes);
      const x = treeX + Math.sin(angle) * reach;
      const z = treeZ + Math.cos(angle) * reach;
      const yLight = y + (0.145 + 0.06 * lobes) * h + 0.2 * Math.sin(angle * 4 - phase);
      swag.push(new Vector3(x, yLight, z));
      if (i === n) continue;
      bulb(0.125 + 0.015 * (i % 3), x, yLight, z, BULBS[(i + tier) % BULBS.length]!);
      if (i % 3 === 1) {
        const hex = [0xc71945, 0xe8b348, 0x69bfd5][(i + tier) % 3]!;
        ornaments.push(
          paint(
            new SphereGeometry(0.4 + (5 - tier) * 0.035, 10, 8).translate(x, yLight - 0.44, z),
            hex,
          ),
        );
      }
    }
    add(new TubeGeometry(new CatmullRomCurve3(swag), n * 2, 0.058, 4), GOLD);
  });

  const star = new Mesh(
    starGeometry().scale(ctx.scale, ctx.scale, ctx.scale),
    new MeshBasicMaterial({ color: 0xffdb78, toneMapped: false }),
  );
  star.position.set(treeX * ctx.scale, 24.25 * ctx.scale - 0.5, treeZ * ctx.scale);
  ctx.geometries.push(star.geometry);
  ctx.materials.push(star.material);
  ctx.details.add(star);
  ctx.animate.push((elapsed) => {
    star.rotation.y = Math.sin(elapsed * 0.68) * 0.36;
    star.material.color.setHex(0xffdb78).multiplyScalar(0.95 + 0.22 * Math.sin(elapsed * 2.1));
  });

  const chalet = (x: number, z: number, width: number, depth: number, color: number): void => {
    const height = width * 0.57;
    const rise = width * 0.54;
    const front = z + depth * 0.5;
    const eave = width * 0.58;
    const slope = Math.hypot(eave, rise);
    const pitch = Math.atan2(rise, eave);
    const roofZ = depth + 1.2;
    box(width + 0.6, 0.53, depth + 0.6, x, -0.18, z, 0x8696a0);
    box(width, height, depth, x, height * 0.5, z, color);
    for (let tier = 1; tier < height / 0.51; tier++) {
      const y = tier * 0.51;
      box(width * 1.02, 0.064, depth + 0.075, x, y, z, 0x50313d);
    }
    const gable = new Shape();
    gable.moveTo(-width * 0.5, height - 0.12);
    gable.lineTo(width * 0.5, height - 0.12);
    gable.lineTo(0, height + rise - 0.24);
    gable.closePath();
    add(
      new ExtrudeGeometry(gable, { depth, bevelEnabled: false }).translate(x, 0, z - depth * 0.5),
      color,
    );
    for (const side of [-1, 1]) {
      const bx = x + side * eave * 0.5;
      const by = height + rise * 0.5;
      const roll = -side * pitch;
      box(slope + 0.22, 0.35, roofZ, bx, by, z, IRON, roll);
      box(slope + 0.16, 0.3, roofZ + 0.12, bx, by + 0.31, z, SNOW, roll);
      box(slope + 0.22, 0.21, 0.15, bx, by - 0.12, z + roofZ * 0.5 + 0.08, CREAM, roll);
      for (let i = 0; i < 9; i++) {
        const t = (i + 0.55) / 9;
        bulb(
          0.115,
          x + side * eave * t,
          height + rise * (1 - t) - 0.38,
          z + roofZ * 0.5 + 0.18,
          BULBS[(i + (side === 1 ? 1 : 0)) % BULBS.length]!,
        );
      }
    }
    box(1.18, 2.3, 1.08, x + width * 0.28, height + rise * 0.71, z - depth * 0.2, 0x814b51);
    box(1.45, 0.25, 1.35, x + width * 0.28, height + rise * 0.71 + 1.18, z - depth * 0.2, SNOW);
    box(1.62, 2.48, 0.24, x, 1.22, front + 0.06, CREAM);
    box(1.33, 2.23, 0.28, x, 1.12, front + 0.17, 0x4a303a);
    bulb(0.084, x + 0.46, 1.07, front + 0.33, GOLD);
    box(2.3, 0.15, 0.78, x, -0.25, front + 0.52, CREAM);
    add(new TorusGeometry(0.44, 0.16, 7, 18).translate(x, 2.72, front + 0.2), 0x287047);
    bulb(0.11, x, 2.35, front + 0.37, 0xff6b5c);

    for (const side of [-1, 1]) {
      const wx = x + side * width * 0.29;
      const wy = height * 0.51;
      box(1.68, 1.96, 0.16, wx, wy, front + 0.085, CREAM);
      lights.push(
        paint(new BoxGeometry(1.28, 1.53, 0.05).translate(wx, wy, front + 0.19), 0xffd291),
      );
      box(1.36, 0.09, 0.07, wx, wy, front + 0.23, 0x9a572f);
      box(0.095, 1.65, 0.07, wx, wy, front + 0.23, 0x9a572f);
      box(1.87, 0.16, 0.37, wx, wy - 0.95, front + 0.19, CREAM);
    }
    lights.push(
      paint(
        new CircleGeometry(0.56, 16).translate(x, height + rise * 0.36, front + 0.08),
        0xffd291,
      ),
    );
    add(
      new TorusGeometry(0.59, 0.12, 8, 22).translate(x, height + rise * 0.36, front + 0.11),
      CREAM,
    );
  };
  chalet(15.8, -11.2, 9.6, 8.1, 0xa44d44);
  chalet(-14.5, -17.2, 7.8, 6.3, 0x497c6f);
  chalet(21.4, 4.5, 7, 6, 0xa95765);

  // Evergreen silhouettes close the back of the scene without blocking the approach.
  const firs = [
    [-23, -19, 0.77],
    [-18, -28, 0.62],
    [-6, -27, 0.9],
    [7, -29, 0.72],
    [17, -26, 0.85],
    [25, -20, 0.64],
    [27, -6, 0.48],
  ] as const;
  firs.forEach(([x, z, s], i) => {
    snowBank(x, z, s * 3, s * 0.7);
    add(new CylinderGeometry(0.28 * s, 0.38 * s, 2.9 * s, 7).translate(x, 0.9 * s, z), 0x62453a);
    for (let tier = 0; tier < 3; tier++) {
      add(
        spruceCrown(s * (3.35 - tier * 0.81), s * (4.4 - tier * 0.32), i + tier).translate(
          x,
          s * (0.9 + tier * 2.1),
          z,
        ),
        PINE,
      );
    }
  });
  snowBank(-12, -9, 2.4, 0.65);
  snowBank(21, 12, 3.15, 0.64);
  snowBank(10, 19, 2.15, 0.47);

  // A cheerful snowman and two wrought-metal lanterns welcome visitors from the south.
  const snowX = 12.4;
  const snowZ = 10.2;
  (
    [
      [1.38, 0.82],
      [1.05, 2.29],
      [0.78, 3.53],
    ] as const
  ).forEach(([r, y]) => {
    add(new SphereGeometry(r, 14, 10).translate(snowX, y, snowZ), SNOW);
  });
  add(
    new TorusGeometry(0.68, 0.16, 8, 24).rotateX(Math.PI / 2).translate(snowX, 2.99, snowZ),
    BERRY,
  );
  box(0.45, 1.05, 0.13, snowX + 0.35, 2.55, snowZ + 0.76, BERRY, 0.25);
  add(new CylinderGeometry(0.52, 0.58, 0.61, 18).translate(snowX, 4.39, snowZ), IRON);
  add(new CylinderGeometry(0.52, 0.54, 0.16, 18).translate(snowX, 4.13, snowZ), BERRY);
  add(new CylinderGeometry(0.79, 0.79, 0.095, 18).translate(snowX, 4.05, snowZ), IRON);
  for (const side of [-1, 1]) {
    add(new SphereGeometry(0.105, 8, 6).translate(snowX + side * 0.27, 3.65, snowZ + 0.72), IRON);
  }
  add(
    new ConeGeometry(0.17, 0.65, 9).rotateX(Math.PI / 2).translate(snowX, 3.43, snowZ + 0.96),
    0xf78132,
  );
  for (let i = 0; i < 3; i++) {
    add(new SphereGeometry(0.1, 8, 6).translate(snowX, 1.79 + i * 0.33, snowZ + 1), IRON);
  }

  for (const [x, z] of [
    [-6.2, 17.5],
    [6.2, 17.5],
    [10.1, -1],
    [-7, -6],
  ] as const) {
    add(new CylinderGeometry(0.15, 0.29, 3.65, 9).translate(x, 1.37, z), IRON);
    box(0.73, 0.08, 0.73, x, 3.1, z, 0x8f623c);
    lights.push(paint(new BoxGeometry(0.44, 0.58, 0.44).translate(x, 3.4, z), LANTERN));
    add(new ConeGeometry(0.57, 0.37, 4).rotateY(Math.PI / 4).translate(x, 3.86, z), IRON);
    add(new ConeGeometry(0.54, 0.34, 4).rotateY(Math.PI / 4).translate(x, 3.94, z), SNOW);
  }

  const parcels = [
    [-1.2, -4.9, 1.25, 0xc3284c],
    [0.35, -4.5, 0.9, 0x43977f],
    [5.75, -5.4, 1.5, 0xe9ad43],
    [7.5, -6.3, 1.05, 0x4b91bd],
  ] as const;
  for (const [x, z, s, hex] of parcels) {
    box(s, s * 0.76, s, x, -0.45 + s * 0.38, z, hex);
    box(s * 1.04, s * 0.12, s * 1.04, x, -0.45 + s * 0.73, z, hex);
    const ribbon = hex === 0xe9ad43 ? BERRY : CREAM;
    box(s * 0.14, s * 0.78, s * 1.07, x, -0.45 + s * 0.39, z, ribbon);
    box(s * 1.08, s * 0.06, s * 0.14, x, -0.45 + s * 0.81, z, ribbon);
    for (const side of [-1, 1]) {
      add(
        new TorusGeometry(s * 0.135, s * 0.029, 6, 13)
          .scale(1, 0.68, 1)
          .rotateZ(side * 0.48)
          .translate(x + side * s * 0.12, -0.45 + s * 0.92, z),
        ribbon,
      );
    }
  }

  attachBatch(
    ctx,
    ctx.root,
    solid,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.79 }),
  );
  attachBatch(
    ctx,
    ctx.details,
    ornaments,
    new MeshStandardMaterial({ vertexColors: true, roughness: 0.23, metalness: 0.24 }),
  );
  const incandescent = new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
  incandescent.color.multiplyScalar(1.18);
  attachBatch(ctx, ctx.root, lights, incandescent);
}
