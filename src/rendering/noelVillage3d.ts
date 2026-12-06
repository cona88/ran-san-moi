import {
  BoxGeometry,
  CanvasTexture,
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
  PlaneGeometry,
  Shape,
  SRGBColorSpace,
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

function stripedCandyPost(): TubeGeometry {
  const curve = new CatmullRomCurve3([
    new Vector3(0, 0, 0),
    new Vector3(0, 1.1, 0),
    new Vector3(0, 2.15, 0),
    new Vector3(0.35, 2.58, 0),
    new Vector3(0.83, 2.47, 0),
    new Vector3(1, 2.03, 0),
  ]);
  const geometry = new TubeGeometry(curve, 56, 0.16, 9);
  const uv = geometry.getAttribute('uv');
  const colors = new Float32Array(uv.count * 3);
  const cream = new Color(0xfff4dc);
  const red = new Color(0xd02f46);
  const tint = new Color();
  for (let i = 0; i < uv.count; i++) {
    const stripe = Math.cos((uv.getX(i) * 5.2 + uv.getY(i)) * TAU);
    tint.copy(cream).lerp(red, Math.min(1, Math.max(0, stripe * 8 + 0.5)));
    tint.toArray(colors, i * 3);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geometry;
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
  const wreath = (x: number, y: number, z: number, s: number): void => {
    add(new TorusGeometry(0.47 * s, 0.13 * s, 7, 20).translate(x, y, z), PINE);
    for (let i = 0; i < 10; i++) {
      const angle = (i * TAU) / 10;
      const px = x + Math.cos(angle) * s * 0.48;
      const py = y + Math.sin(angle) * s * 0.48;
      add(new SphereGeometry(0.14 * s, 7, 5).translate(px, py, z + 0.075 * s), 0x3b815b);
      if (i % 2 === 0) bulb(0.075 * s, px, py, z + 0.17 * s, i % 4 === 0 ? 0xff8271 : GOLD);
    }
    for (const side of [-1, 1]) {
      add(
        new SphereGeometry(1, 8, 6)
          .scale(0.15 * s, 0.074 * s, 0.055 * s)
          .rotateZ(side * 0.34)
          .translate(x + side * 0.13 * s, y - 0.53 * s, z + 0.17 * s),
        BERRY,
      );
      box(
        0.085 * s,
        0.23 * s,
        0.04 * s,
        x + side * 0.075 * s,
        y - 0.66 * s,
        z + 0.16 * s,
        BERRY,
        side * 0.26,
      );
    }
  };

  const garland = (left: Vector3, right: Vector3, sag: number): void => {
    const points = Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      const point = left.clone().lerp(right, t);
      point.y -= Math.sin(Math.PI * t) * sag;
      return point;
    });
    const path = new CatmullRomCurve3(points);
    add(new TubeGeometry(path, 28, 0.055, 5), 0x423d34);
    for (let i = 1; i < 17; i++) {
      const point = path.getPoint(i / 17);
      const { x, y, z } = point;
      box(0.105, 0.12, 0.105, x, y - 0.084, z, IRON);
      bulb(0.145, x, y - 0.22, z, BULBS[i % BULBS.length]!);
    }
    for (const t of [0.18, 0.35, 0.65, 0.82]) {
      const { x, y, z } = path.getPoint(t);
      const flag = new Shape();
      flag.moveTo(-0.28, -0.01);
      flag.lineTo(0.28, -0.01);
      flag.lineTo(0.03, -0.64);
      flag.closePath();
      add(
        new ExtrudeGeometry(flag, { depth: 0.038, bevelEnabled: false }).translate(x, y - 0.06, z),
        t < 0.5 ? BERRY : 0x1e7658,
      );
    }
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
  const mosaicX = 3;
  const mosaicZ = 1;
  add(
    new TorusGeometry(2.8, 0.046, 4, 32).rotateX(-Math.PI / 2).translate(mosaicX, -0.401, mosaicZ),
    0xe9f5ff,
  );
  for (let i = 0; i < 6; i++) {
    const angle = (i * TAU) / 6;
    const axis = new Vector3(Math.sin(angle), 0, Math.cos(angle));
    const origin = new Vector3(mosaicX, -0.398, mosaicZ);
    const ray = new CatmullRomCurve3([origin, origin.clone().addScaledVector(axis, 2.42)]);
    add(new TubeGeometry(ray, 1, 0.058, 4), 0xe9f5ff);
    for (const side of [-1, 1]) {
      const fork = angle + side * 0.91;
      const branch = origin.clone().addScaledVector(axis, 1.55);
      const end = branch.clone().add(new Vector3(Math.sin(fork) * 0.64, 0, Math.cos(fork) * 0.64));
      add(new TubeGeometry(new CatmullRomCurve3([branch, end]), 1, 0.049, 4), 0xe9f5ff);
    }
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
    wreath(x, 2.85, front + 0.23, 0.87);

    for (const side of [-1, 1]) {
      const wx = x + side * width * 0.29;
      const wy = height * 0.51;
      box(1.68, 1.96, 0.16, wx, wy, front + 0.085, CREAM);
      lights.push(
        paint(new BoxGeometry(1.28, 1.53, 0.05).translate(wx, wy, front + 0.19), 0xffd291),
      );
      box(1.36, 0.09, 0.07, wx, wy, front + 0.23, 0x9a572f);
      box(0.095, 1.65, 0.07, wx, wy, front + 0.23, 0x9a572f);
      box(1.87, 0.25, 0.43, wx, wy - 0.97, front + 0.25, 0x815140);
      for (let i = -2; i <= 2; i++) {
        add(
          new SphereGeometry(1, 8, 6)
            .scale(0.28, 0.15, 0.22)
            .translate(wx + i * 0.32, wy - 0.82, front + 0.32),
          i % 2 ? 0x2f694d : 0x3a8257,
        );
        if (i % 2 !== 0) bulb(0.092, wx + i * 0.32, wy - 0.74, front + 0.5, 0xff776c);
      }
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

  // The red chalet is Santa's workshop. Its sign faces the approach to the plaza.
  const workshopFront = -11.2 + 8.1 * 0.5;
  box(5.3, 1.18, 0.27, 15.8, 4.43, workshopFront + 0.27, 0x58342b);
  box(5.05, 0.95, 0.12, 15.8, 4.43, workshopFront + 0.44, CREAM);
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 192;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = '#fff0cf';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#99333d';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = 'bold 104px sans-serif';
      context.fillText('XƯỞNG QUÀ NOEL', canvas.width / 2, canvas.height / 2, 980);
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      const material = new MeshBasicMaterial({ map: texture });
      material.addEventListener('dispose', () => texture.dispose());
      const geometry = new PlaneGeometry(4.87 * ctx.scale, 0.86 * ctx.scale);
      const sign = new Mesh(geometry, material);
      sign.position.set(
        15.8 * ctx.scale,
        4.43 * ctx.scale + (ctx.scale - 1) * 0.5,
        (workshopFront + 0.52) * ctx.scale,
      );
      ctx.geometries.push(geometry);
      ctx.materials.push(material);
      ctx.details.add(sign);
    }
  }

  // Santa welcomes visitors beside his workshop, clear of the gift trail.
  const santaX = 14.2;
  const santaZ = -4.25;
  const santaRed = 0xb7293e;
  const skin = 0xf4b99d;
  const beard = 0xfff8eb;
  for (const side of [-1, 1]) {
    add(
      new SphereGeometry(1, 10, 8)
        .scale(0.48, 0.3, 0.65)
        .translate(santaX + side * 0.48, -0.14, santaZ + 0.15),
      IRON,
    );
    add(
      new CylinderGeometry(0.29, 0.34, 1.05, 10).translate(santaX + side * 0.46, 0.43, santaZ),
      santaRed,
    );
    add(
      new CylinderGeometry(0.3, 0.34, 1.45, 10)
        .rotateZ(side * 0.5)
        .translate(santaX + side * 1.25, 1.87, santaZ),
      santaRed,
    );
    add(new SphereGeometry(0.31, 10, 8).translate(santaX + side * 1.6, 1.27, santaZ + 0.08), beard);
  }
  add(
    new SphereGeometry(1, 16, 12).scale(1.18, 1.3, 0.82).translate(santaX, 1.52, santaZ),
    santaRed,
  );
  box(2.08, 0.28, 0.16, santaX, 1.35, santaZ + 0.76, IRON);
  box(0.52, 0.38, 0.2, santaX, 1.35, santaZ + 0.87, GOLD);
  box(0.29, 0.19, 0.21, santaX, 1.35, santaZ + 0.98, IRON);
  add(new SphereGeometry(0.73, 14, 10).translate(santaX, 3.14, santaZ), skin);
  add(
    new SphereGeometry(1, 14, 10).scale(0.75, 0.81, 0.45).translate(santaX, 2.75, santaZ + 0.47),
    beard,
  );
  for (const side of [-1, 1]) {
    add(
      new SphereGeometry(1, 10, 8)
        .scale(0.4, 0.18, 0.2)
        .rotateZ(-side * 0.2)
        .translate(santaX + side * 0.3, 3.05, santaZ + 0.81),
      beard,
    );
    add(new SphereGeometry(0.075, 8, 6).translate(santaX + side * 0.26, 3.32, santaZ + 0.66), IRON);
  }
  add(new SphereGeometry(0.16, 10, 8).translate(santaX, 3.1, santaZ + 0.82), skin);
  add(new CylinderGeometry(0.7, 0.73, 0.22, 16).translate(santaX, 3.75, santaZ), beard);
  add(
    new ConeGeometry(0.68, 1.15, 16).rotateZ(-0.2).translate(santaX + 0.1, 4.34, santaZ),
    santaRed,
  );
  add(new SphereGeometry(0.22, 10, 8).translate(santaX + 0.22, 4.89, santaZ), beard);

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
  // A string of warm lights frames the side of the plaza and leaves the gift trail entrance open.
  const marketX = 16.4;
  const marketZ = 13.6;
  const beam = 0x704135;
  for (const dx of [-2.65, 2.65]) {
    for (const dz of [-1.45, 1.45]) {
      box(0.25, 4.02, 0.25, marketX + dx, 1.55, marketZ + dz, beam);
      box(0.4, 0.13, 0.4, marketX + dx, 3.51, marketZ + dz, GOLD);
    }
  }
  box(5.63, 0.28, 3.14, marketX, -0.32, marketZ, beam);
  box(5.55, 0.18, 3.12, marketX, 1.26, marketZ, CREAM);
  box(5.28, 1.54, 0.19, marketX, 0.52, marketZ + 1.22, PINE);
  box(5.23, 3.44, 0.18, marketX, 1.32, marketZ - 1.42, 0x895a46);
  for (let stripe = 0; stripe < 9; stripe++) {
    const x = marketX + (stripe - 4) * 0.65;
    const cloth = stripe % 2 === 0 ? BERRY : CREAM;
    add(new BoxGeometry(0.65, 0.13, 3.8).rotateX(0.18).translate(x, 3.65, marketZ), cloth);
    add(
      new SphereGeometry(1, 8, 6).scale(0.335, 0.21, 0.09).translate(x, 3.25, marketZ + 1.89),
      cloth,
    );
    if (stripe % 2 === 0) bulb(0.095, x, 3.13, marketZ + 1.68, LANTERN);
  }
  for (let i = -2; i <= 2; i++) {
    const x = marketX + i * 0.77;
    add(
      new CylinderGeometry(0.18, 0.22, 0.39, 9).translate(x, 1.56, marketZ + 0.73),
      i % 2 ? CREAM : 0x859ded,
    );
    add(new TorusGeometry(0.109, 0.037, 5, 12).translate(x + 0.2, 1.6, marketZ + 0.74), CREAM);
    add(
      new SphereGeometry(1, 7, 5).scale(0.17, 0.08, 0.17).translate(x, 1.76, marketZ + 0.73),
      SNOW,
    );
  }
  wreath(marketX, 2.44, marketZ + 1.36, 1.1);
  const garlandPostX = 10.9;
  const garlandPostZ = 18.2;
  add(new CylinderGeometry(0.125, 0.17, 4.95, 8).translate(garlandPostX, 2, garlandPostZ), beam);
  bulb(0.22, garlandPostX, 4.55, garlandPostZ, LANTERN);
  garland(
    new Vector3(garlandPostX, 4.4, garlandPostZ),
    new Vector3(marketX - 2.65, 3.44, marketZ + 1.45),
    0.39,
  );

  const parcels = [
    [-1.2, -4.9, 1.25, 0xc3284c],
    [0.35, -4.5, 0.9, 0x43977f],
    [5.75, -5.4, 1.5, 0xe9ad43],
    [7.5, -6.3, 1.05, 0x4b91bd],
    [9.15, -5.5, 0.78, 0xc3284c],
    [13.2, 17.2, 0.73, 0xe9ad43],
    [14.15, 17.5, 0.91, 0x43977f],
    [15.18, 17.1, 0.63, 0xb85da0],
    [10, 18, 0.8, 0xb73449],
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
  for (const [x, z, angle] of [
    [12.35, 15.3, -0.18],
    [19.15, 16.3, 2.94],
  ] as const) {
    add(stripedCandyPost().rotateY(angle).translate(x, -0.35, z), CREAM);
    const tip = new Vector3(1, 2.03, 0).applyAxisAngle(new Vector3(0, 1, 0), angle);
    add(new SphereGeometry(0.158, 9, 7).translate(x + tip.x, tip.y - 0.35, z + tip.z), CREAM);
    snowBank(x, z, 0.53, 0.19);
  }

  // The ski course follows the playable activity from its start to the final gate.
  // The low edge markings leave the middle of each gate open for the player.
  const skiRoute = new CatmullRomCurve3(
    [
      [28, -29],
      [35, -19],
      [25, -7],
      [34, 5],
      [29, 18],
      [19, 27],
    ].map(([x, z]) => new Vector3(x, -0.365, z)),
  );
  for (const side of [-1, 1]) {
    const edge: Vector3[] = [];
    for (let i = 0; i <= 64; i++) {
      const t = i / 64;
      const point = skiRoute.getPoint(t);
      const direction = skiRoute.getTangent(t);
      point.x += direction.z * side * 5.7;
      point.z -= direction.x * side * 5.7;
      edge.push(point);
    }
    add(new TubeGeometry(new CatmullRomCurve3(edge), 96, 0.075, 5), 0x9fcfe0);
  }

  // Festive overhead entry marks the starting area without blocking the gate.
  const skiStartX = 28;
  const skiStartZ = -30;
  for (const side of [-1, 1]) {
    const x = skiStartX + side * 6.1;
    add(new CylinderGeometry(0.2, 0.27, 5.6, 10).translate(x, 2.35, skiStartZ), BERRY);
    for (let stripe = 0; stripe < 4; stripe++) {
      add(
        new CylinderGeometry(0.215, 0.215, 0.32, 10).translate(x, 0.55 + stripe * 1.1, skiStartZ),
        CREAM,
      );
    }
    add(new SphereGeometry(0.34, 10, 8).translate(x, 5.2, skiStartZ), GOLD);
  }
  box(12.5, 0.36, 0.4, skiStartX, 4.85, skiStartZ, PINE);
  box(5.8, 1.35, 0.35, skiStartX, 4.85, skiStartZ + 0.03, 0x684638);
  box(5.48, 1.03, 0.12, skiStartX, 4.85, skiStartZ + 0.23, CREAM);
  for (let i = 0; i < 13; i++) {
    bulb(0.12, skiStartX - 5.7 + i * 0.95, 4.58, skiStartZ + 0.25, BULBS[i % BULBS.length]!);
  }
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 192;
    const context = canvas.getContext('2d');
    if (context) {
      context.fillStyle = '#fff0cf';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#a52b42';
      context.textAlign = 'center';
      context.textBaseline = 'middle';
      context.font = 'bold 100px sans-serif';
      context.fillText('KHU TRƯỢT TUYẾT', canvas.width / 2, canvas.height / 2, 985);
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      const material = new MeshBasicMaterial({ map: texture });
      material.addEventListener('dispose', () => texture.dispose());
      const geometry = new PlaneGeometry(5.3 * ctx.scale, 0.96 * ctx.scale);
      const sign = new Mesh(geometry, material);
      sign.position.set(
        skiStartX * ctx.scale,
        4.85 * ctx.scale + (ctx.scale - 1) * 0.5,
        (skiStartZ + 0.31) * ctx.scale,
      );
      ctx.geometries.push(geometry);
      ctx.materials.push(material);
      ctx.details.add(sign);
    }
  }

  // Rest and equipment corner beside the end of the run, outside the play lane.
  const restX = 38;
  const restZ = 24;
  snowBank(restX, restZ, 3.2, 0.28);
  for (const side of [-1, 1]) {
    box(0.22, 1.25, 0.22, restX + side * 1.65, 0.26, restZ, 0x704135);
  }
  box(3.75, 0.24, 0.95, restX, 0.86, restZ, 0x9c5d45);
  box(3.75, 0.2, 0.18, restX, 1.55, restZ - 0.4, 0x9c5d45);
  box(3.75, 0.12, 0.9, restX, 1.04, restZ, SNOW);
  for (const [offset, color, tilt] of [
    [-0.55, BERRY, -0.14],
    [0.05, 0x58a9c2, 0.08],
    [0.65, GOLD, 0.2],
  ] as const) {
    add(
      new BoxGeometry(0.4, 2.7, 0.15)
        .rotateZ(tilt)
        .translate(restX + 2.9 + offset, 1.05, restZ - 1.4),
      color,
    );
    add(
      new SphereGeometry(0.2, 8, 6).translate(
        restX + 2.9 + offset - tilt * 1.35,
        2.39,
        restZ - 1.4,
      ),
      color,
    );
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
  ctx.animate.push((elapsed) => {
    incandescent.color.setScalar(1.12 + Math.sin(elapsed * 1.46) * 0.07);
  });
  attachBatch(ctx, ctx.root, lights, incandescent);
}
