import {
  BoxGeometry,
  CubicBezierCurve3,
  CylinderGeometry,
  LatheGeometry,
  OctahedronGeometry,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
} from 'three';

type BakePart = (
  geometry: BufferGeometry,
  bottom: number,
  top: number,
  x: number,
  y: number,
  z: number,
  rx?: number,
  ry?: number,
  rz?: number,
) => BufferGeometry;

const GOLD = [0xad6327, 0xffdf86] as const;
const IVORY = [0xc2a388, 0xfff2d6] as const;
const VELVET = [0x770d35, 0xb32853] as const;
const PETAL_COLORS = [0xae2554, 0xe76d84, 0xffd4ac] as const;

function archPanel(width: number, height: number): ShapeGeometry {
  const radius = width / 2;
  const spring = height - radius;
  const shape = new Shape();
  shape.moveTo(-radius, 0);
  shape.lineTo(radius, 0);
  shape.lineTo(radius, spring);
  shape.absarc(0, spring, radius, 0, Math.PI, false);
  shape.closePath();
  return new ShapeGeometry(shape, 16);
}

function pennant(width: number, length: number): ShapeGeometry {
  const half = width * 0.5;
  const shape = new Shape();
  shape.moveTo(-half, 0);
  shape.lineTo(-half, -length + 0.75);
  shape.quadraticCurveTo(-half * 0.44, -length + 0.47, 0, -length);
  shape.quadraticCurveTo(half * 0.44, -length + 0.47, half, -length + 0.75);
  shape.lineTo(half, 0);
  shape.closePath();
  return new ShapeGeometry(shape, 10);
}

function crestRay(): ShapeGeometry {
  const shape = new Shape();
  shape.moveTo(-0.18, 0.45);
  shape.quadraticCurveTo(-0.22, 0.9, 0, 1.3);
  shape.quadraticCurveTo(0.22, 0.9, 0.18, 0.45);
  shape.closePath();
  return new ShapeGeometry(shape, 6);
}

/** Throne framing and side-aisle furnishings share the hall's solid and luminous batches. */
export function populateRoyalHallDecor(
  parts: BufferGeometry[],
  glow: BufferGeometry[],
  bake: BakePart,
): void {
  type ColorPair = readonly [bottom: number, top: number];
  type Position = readonly [x: number, y: number, z: number];
  type Rotation = readonly [x: number, y: number, z: number];
  const paint = (
    geometry: BufferGeometry,
    colors: ColorPair,
    pos: Position,
    rotation: Rotation = [0, 0, 0],
  ): void => {
    parts.push(bake(geometry, ...colors, ...pos, ...rotation));
  };

  // The recess sits against the back wall and leaves the throne and podium in front of it.
  paint(archPanel(10.3, 12.7), GOLD, [0, 0.65, -23.83]);
  paint(archPanel(9.8, 12.36), IVORY, [0, 0.67, -23.79]);
  paint(archPanel(9.08, 11.98), GOLD, [0, 0.69, -23.75]);
  paint(archPanel(8.74, 11.83), [0x402336, 0x792a47], [0, 0.71, -23.71]);
  for (const side of [-1, 1]) {
    const x = side * 4.61;
    paint(new BoxGeometry(0.62, 7.7, 0.46), IVORY, [x, 4.58, -23.5]);
    for (const y of [1.04, 8.4]) {
      paint(new BoxGeometry(0.89, 0.32, 0.58), GOLD, [x, y, -23.48]);
    }
  }

  const medallionY = 11.32;
  paint(
    new CylinderGeometry(1.02, 1.02, 0.16, 24),
    VELVET,
    [0, medallionY, -23.55],
    [Math.PI / 2, 0, 0],
  );
  paint(new TorusGeometry(0.84, 0.057, 6, 24), GOLD, [0, medallionY, -23.43]);
  for (let i = 0; i < 12; i++) {
    paint(crestRay(), GOLD, [0, medallionY, -23.39], [0, 0, (i * Math.PI) / 6]);
  }
  paint(new OctahedronGeometry(0.31), [0xbe254d, 0xff9ab3], [0, medallionY, -23.25]);

  // Gilded wall standards fit into the gaps between windows.
  for (const x of [-21.1, -12.0, 12.0, 21.1]) {
    const y = 12.1;
    paint(
      new CylinderGeometry(0.095, 0.095, 3.45, 10),
      GOLD,
      [x, y + 0.12, -23.49],
      [0, 0, Math.PI / 2],
    );
    paint(pennant(2.55, 5.7), GOLD, [x, y, -23.53]);
    paint(pennant(2.31, 5.48), VELVET, [x, y - 0.06, -23.49]);
    for (const side of [-1, 1]) {
      paint(new SphereGeometry(0.15, 8, 6), GOLD, [x + side * 1.73, y + 0.12, -23.49]);
      paint(new BoxGeometry(0.037, 4.25, 0.026), GOLD, [x + side * 0.94, y - 2.22, -23.45]);
    }
    paint(new TorusGeometry(0.51, 0.043, 5, 18), GOLD, [x, y - 2.42, -23.43]);
    paint(new OctahedronGeometry(0.29), [0xc9606d, 0xffe1b8], [x, y - 2.42, -23.34]);
    paint(new OctahedronGeometry(0.125), GOLD, [x, y - 4.38, -23.4]);
  }

  // Side aisle lights sit close to the column line, beyond the interactive stations.
  for (const side of [-1, 1]) {
    const columnX = side * 19.4;
    for (const z of [-19, -12, -5, 2, 9, 16]) {
      paint(new TorusGeometry(0.77, 0.055, 5, 16), GOLD, [columnX, 1.24, z], [Math.PI / 2, 0, 0]);
      paint(new TorusGeometry(0.68, 0.065, 5, 16), GOLD, [columnX, 10.38, z], [Math.PI / 2, 0, 0]);
      paint(new OctahedronGeometry(0.39).scale(0.42, 1.6, 1), GOLD, [
        columnX - side * 0.68,
        5.05,
        z,
      ]);
      paint(
        new OctahedronGeometry(0.22).scale(0.4, 1.6, 1),
        [0x741738, 0xee7894],
        [columnX - side * 0.85, 5.05, z],
      );
    }
    const x = side * 17.65;
    for (const z of [-11.4, 15.2]) {
      paint(new CylinderGeometry(0.6, 0.72, 0.19, 14), IVORY, [x, 0.095, z]);
      paint(new CylinderGeometry(0.42, 0.59, 0.26, 12), GOLD, [x, 0.29, z]);
      paint(new CylinderGeometry(0.14, 0.23, 2.59, 10), GOLD, [x, 1.66, z]);
      paint(new SphereGeometry(0.28, 10, 7), VELVET, [x, 2.85, z]);
      for (let candle = 0; candle < 3; candle++) {
        const angle = (candle * 2 * Math.PI) / 3 + Math.PI / 6;
        const dx = Math.cos(angle);
        const dz = Math.sin(angle);
        const arm = new CubicBezierCurve3(
          new Vector3(0, 0, 0),
          new Vector3(dx * 0.49, -0.34, dz * 0.49),
          new Vector3(dx * 0.86, -0.29, dz * 0.86),
          new Vector3(dx * 0.97, 0.43, dz * 0.97),
        );
        paint(new TubeGeometry(arm, 11, 0.07, 5), GOLD, [x, 2.85, z]);
        const cx = x + dx * 0.97;
        const cz = z + dz * 0.97;
        paint(new CylinderGeometry(0.23, 0.13, 0.17, 10), GOLD, [cx, 3.29, cz]);
        paint(new CylinderGeometry(0.084, 0.11, 0.43, 8), [0xe3a573, 0xfff4d4], [cx, 3.55, cz]);
        glow.push(
          bake(
            new OctahedronGeometry(0.16).scale(0.64, 1.5, 0.64),
            0xffae53,
            0xfff2b1,
            cx,
            3.95,
            cz,
          ),
        );
      }
    }

    const urnX = side * 12.65;
    const urnZ = -21.05;
    const profile = [
      [0, 0],
      [0.44, 0],
      [0.54, 0.11],
      [0.4, 0.27],
      [0.65, 0.44],
      [0.83, 0.78],
      [0.78, 1.12],
      [0.56, 1.39],
      [0.65, 1.56],
      [0.57, 1.66],
    ];
    paint(new CylinderGeometry(0.92, 1.04, 0.57, 12), IVORY, [urnX, 0.29, urnZ]);
    paint(
      new LatheGeometry(
        profile.map(([x, y]) => new Vector2(x, y)),
        16,
      ),
      [0x9f7e8e, 0xffefe2],
      [urnX, 0.56, urnZ],
    );
    paint(new TorusGeometry(0.61, 0.055, 6, 18), GOLD, [urnX, 2.18, urnZ], [Math.PI / 2, 0, 0]);
    for (let flower = 0; flower < 7; flower++) {
      const angle = (flower * 2 * Math.PI) / 7;
      const fx = urnX + Math.cos(angle) * (0.49 + (flower % 2) * 0.24);
      const fz = urnZ + Math.sin(angle) * (0.49 + (flower % 2) * 0.24);
      const fy = 2.47 + (flower % 3) * 0.26;
      paint(
        new SphereGeometry(0.34, 8, 5).scale(1.55, 0.37, 0.7),
        [0x214638, 0x79a658],
        [fx, fy - 0.24, fz],
        [0, -angle, 0],
      );
      paint(
        new SphereGeometry(0.27, 8, 6),
        [PETAL_COLORS[flower % PETAL_COLORS.length]!, 0xffdfba],
        [fx, fy, fz],
      );
    }
  }
}
