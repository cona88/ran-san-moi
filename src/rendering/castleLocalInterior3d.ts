import {
  BoxGeometry,
  CircleGeometry,
  CubicBezierCurve3,
  CylinderGeometry,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';

export interface PalacePalette {
  readonly skyTopHex: number;
  readonly skyHorizonHex: number;
  readonly wallLowerHex: number;
  readonly wallUpperHex: number;
  readonly trimGoldHex: number;
  readonly floorTileAHex: string;
  readonly floorTileBHex: string;
  readonly floorGoldCss: string;
  readonly carpetHex: number;
  readonly carpetBorderHex: number;
  readonly columnLowerHex: number;
  readonly columnUpperHex: number;
  readonly windowGlowHex: number;
  readonly chandelierCrystalHex: number;
  readonly lightColorHex: number;
}

export interface LocalPalace {
  readonly architecture: 'grove' | 'oak' | 'conservatory' | 'ice' | 'snowflake' | 'prism';
  readonly palette: Partial<PalacePalette>;
  readonly columnZs: readonly number[];
  readonly carpetWidth: number;
}

export const LOCAL_PALACES: ReadonlyMap<string, LocalPalace> = new Map([
  [
    'shelter-mushroom-north',
    {
      architecture: 'grove',
      palette: { windowGlowHex: 0xff95c8, chandelierCrystalHex: 0xffc3db },
      columnZs: [-18, -10, -2, 6, 14],
      carpetWidth: 7.2,
    },
  ],
  [
    'shelter-mushroom-south',
    {
      architecture: 'oak',
      palette: {
        skyTopHex: 0x241d34,
        skyHorizonHex: 0x77483c,
        wallLowerHex: 0x75452f,
        wallUpperHex: 0xb07550,
        trimGoldHex: 0xeab971,
        floorTileAHex: '#452c26',
        floorTileBHex: '#674333',
        floorGoldCss: '#de9c5e',
        carpetHex: 0x8d4330,
        carpetBorderHex: 0xe9b36f,
        columnLowerHex: 0x59352a,
        columnUpperHex: 0xb1724f,
        windowGlowHex: 0xffb76e,
        chandelierCrystalHex: 0xffbd75,
        lightColorHex: 0xffd9a5,
      },
      columnZs: [-17, -6, 5, 16],
      carpetWidth: 8.2,
    },
  ],
  [
    'shelter-mushroom-nw',
    {
      architecture: 'conservatory',
      palette: {
        skyTopHex: 0x101e37,
        skyHorizonHex: 0x436a63,
        wallLowerHex: 0x395f4c,
        wallUpperHex: 0x92c29b,
        trimGoldHex: 0x97be8b,
        floorTileAHex: '#244945',
        floorTileBHex: '#375d5d',
        floorGoldCss: '#a7c876',
        carpetHex: 0x32766a,
        carpetBorderHex: 0xc1da93,
        columnLowerHex: 0x4e7e64,
        columnUpperHex: 0xb1d5aa,
        windowGlowHex: 0xc2ff96,
        chandelierCrystalHex: 0xe6fda2,
        lightColorHex: 0xe3ffd1,
      },
      columnZs: [-19, -12, 4, 14],
      carpetWidth: 5.6,
    },
  ],
  [
    'shelter-crystal-east',
    {
      architecture: 'ice',
      palette: {},
      columnZs: [-18, -9, 0, 9, 18],
      carpetWidth: 7.2,
    },
  ],
  [
    'shelter-crystal-west',
    {
      architecture: 'snowflake',
      palette: {
        skyTopHex: 0x20113c,
        skyHorizonHex: 0x57458c,
        wallLowerHex: 0x6b5c97,
        wallUpperHex: 0xb5abdf,
        trimGoldHex: 0xcdbfed,
        floorTileAHex: '#403565',
        floorTileBHex: '#4d4076',
        floorGoldCss: '#c8b8ff',
        carpetHex: 0x67468e,
        carpetBorderHex: 0xf2e7ff,
        columnLowerHex: 0x8b76bd,
        columnUpperHex: 0xf1e5ff,
        windowGlowHex: 0xb897ff,
        chandelierCrystalHex: 0xe9cbff,
        lightColorHex: 0xe8d6ff,
      },
      columnZs: [-20, -14, -5, 6, 15],
      carpetWidth: 6.2,
    },
  ],
  [
    'shelter-crystal-se',
    {
      architecture: 'prism',
      palette: {
        skyTopHex: 0x092939,
        skyHorizonHex: 0x316a62,
        wallLowerHex: 0x347367,
        wallUpperHex: 0x8cd6b5,
        trimGoldHex: 0xe3e2a1,
        floorTileAHex: '#194b4c',
        floorTileBHex: '#306c63',
        floorGoldCss: '#beda90',
        carpetHex: 0x3b8e73,
        carpetBorderHex: 0xe9edaa,
        columnLowerHex: 0x2b9183,
        columnUpperHex: 0xd3ffe3,
        windowGlowHex: 0x91ffce,
        chandelierCrystalHex: 0xddff92,
        lightColorHex: 0xc9ffe1,
      },
      columnZs: [-17, -7, 3, 13],
      carpetWidth: 8.8,
    },
  ],
]);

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
  sx?: number,
  sy?: number,
  sz?: number,
) => BufferGeometry;

const BACK_WALL = -23.7;
const SIDES = [-1, 1] as const;
type Coordinates = readonly [number, number, number];

export function populateLocalPalace(
  architecture: LocalPalace['architecture'],
  parts: BufferGeometry[],
  glow: BufferGeometry[],
  bake: BakePart,
): void {
  const paint = (
    geometry: BufferGeometry,
    colors: readonly [number, number],
    position: Coordinates,
    rotation: Coordinates = [0, 0, 0],
    scale: Coordinates = [1, 1, 1],
  ) => bake(geometry, ...colors, ...position, ...rotation, ...scale);

  switch (architecture) {
    case 'grove':
      for (const side of SIDES) {
        for (const [x, z, size] of [
          [8.5, -4.3, 1.25],
          [11, -2.3, 0.82],
          [7, -1.9, 0.57],
        ] as const) {
          const height = 2.6 * size;
          parts.push(
            paint(
              new CylinderGeometry(0.38 * size, 0.59 * size, height, 10),
              [0xc38d71, 0xffe6c9],
              [side * x, height / 2, z],
            ),
            paint(
              new SphereGeometry(1.85 * size, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
              [0xc83678, 0xff9fc6],
              [side * x, height, z],
              undefined,
              [1, 0.65, 1],
            ),
          );
          for (let dot = 0; dot < 5; dot++) {
            const a = (dot * Math.PI * 2) / 5;
            glow.push(
              paint(
                new SphereGeometry(0.2 * size, 8, 6),
                [0xffb2cb, 0xfff1ba],
                [
                  side * x + Math.cos(a) * size * 1.25,
                  height + size * 0.89,
                  z + Math.sin(a) * size * 1.25,
                ],
              ),
            );
          }
        }
        for (const x of [8.5, 16]) {
          glow.push(
            paint(
              new CylinderGeometry(0.75, 0.75, 0.1, 16),
              [0xffa3bb, 0xffe2a2],
              [side * x, 5.4, BACK_WALL],
              [Math.PI / 2, 0, 0],
              [1, 1, 1.8],
            ),
            paint(
              new CircleGeometry(2.5, 24, 0, Math.PI),
              [0xe15e9b, 0xffc2d7],
              [side * x, 7.1, BACK_WALL],
            ),
          );
        }
      }
      return;
    case 'oak':
      for (const side of SIDES) {
        for (const z of [-17, -6, 5, 16]) {
          const rib = new CubicBezierCurve3(
            new Vector3(side * 19.4, 3, z),
            new Vector3(side * 19, 9.1, z),
            new Vector3(side * 13, 13, z),
            new Vector3(side * 8, 12.2, z),
          );
          parts.push(
            paint(new TubeGeometry(rib, 18, 0.46, 7, false), [0x663821, 0xd09360], [0, 0, 0]),
          );
        }
        const x = side * 11.1;
        parts.push(
          paint(new CylinderGeometry(0.085, 0.085, 5.9, 7), [0x754939, 0xe3a464], [x, 9.2, 3.3]),
          paint(
            new SphereGeometry(1.65, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2),
            [0x6a3827, 0xb78151],
            [x, 5.75, 3.3],
            undefined,
            [1, 0.56, 1],
          ),
        );
        glow.push(
          paint(
            new SphereGeometry(1.47, 16, 12),
            [0xe4923f, 0xffdb87],
            [x, 4.6, 3.3],
            undefined,
            [1, 1.25, 1],
          ),
        );
        for (const wx of [9, 16]) {
          glow.push(
            paint(
              new OctahedronGeometry(2.15),
              [0xd86c3b, 0xffda87],
              [side * wx, 8.1, BACK_WALL],
              undefined,
              [0.94, 1.6, 0.08],
            ),
          );
        }
      }
      return;
    case 'conservatory':
      for (const side of SIDES) {
        for (const z of [-17, -10, -3, 4, 11, 18]) {
          const x = side * 22.5;
          parts.push(
            paint(
              new BoxGeometry(0.16, 10.2, 0.16),
              [0x416d4e, 0xb0d08d],
              [x, 5.5, z],
              [0.47, 0, 0],
            ),
            paint(
              new BoxGeometry(0.16, 10.2, 0.16),
              [0x416d4e, 0xb0d08d],
              [x, 5.5, z],
              [-0.47, 0, 0],
            ),
          );
          for (const tilt of [-0.6, 0.6]) {
            parts.push(
              paint(
                new SphereGeometry(0.7, 10, 6),
                [0x306841, 0xb2d480],
                [x - side * 0.3, 4.1 + tilt * 1.2, z + tilt],
                [tilt, 0, 0],
                [0.19, 1.3, 0.62],
              ),
            );
          }
        }
        for (const [dx, y, z] of [
          [10.5, 5.4, 1.7],
          [13.9, 6.75, 4.9],
          [15.7, 5.4, 6.9],
        ] as const) {
          const x = side * dx;
          parts.push(
            paint(
              new CylinderGeometry(0.075, 0.075, 11.7 - y, 6),
              [0x527c54, 0xa6c78a],
              [x, (11.7 + y) / 2, z],
            ),
            paint(new CylinderGeometry(0.9, 0.73, 0.22, 12), [0x62895c, 0xc7e2ac], [x, y, z]),
            paint(
              new TorusGeometry(0.74, 0.1, 6, 16),
              [0x57806b, 0xabeab7],
              [x, y - 1.18, z],
              [Math.PI / 2, 0, 0],
            ),
          );
          glow.push(
            paint(
              new SphereGeometry(0.71, 13, 9),
              [0x78c879, 0xe5ff9b],
              [x, y - 0.61, z],
              undefined,
              [1, 0.93, 1],
            ),
          );
        }
      }
      return;
    case 'ice':
      for (const side of SIDES) {
        for (const [x, h] of [
          [7.2, 7.4],
          [11, 10.3],
          [15, 8],
          [19.2, 5.9],
        ] as const) {
          parts.push(
            paint(
              new CylinderGeometry(0.17, 1.1, h, 4),
              [0x2979b3, 0xbeefff],
              [side * x, h / 2, -21.9],
              [0, Math.PI / 4, 0],
            ),
          );
          glow.push(
            paint(
              new OctahedronGeometry(1.35),
              [0x57c8f9, 0xf3fcff],
              [side * x, h + 0.3, -21.9],
              undefined,
              [0.75, 1.4, 0.75],
            ),
          );
        }
        for (const [z, height] of [
          [6.5, 3.8],
          [9.8, 6.4],
          [13.2, 4.8],
        ] as const) {
          const x = side * 21.4;
          parts.push(
            paint(
              new CylinderGeometry(0.48, 0.93, height, 4),
              [0x246b97, 0x94d9f2],
              [x, height / 2, z],
              [0, Math.PI / 4, 0],
            ),
          );
          glow.push(
            paint(
              new OctahedronGeometry(0.78),
              [0x72dcff, 0xe8fcff],
              [x, height + 0.31, z],
              undefined,
              [0.7, 1.35, 0.7],
            ),
          );
        }
      }
      return;
    case 'snowflake': {
      const addRoseWindow = (x: number, y: number, z: number, radius: number, yaw: number) => {
        const place = (dx: number, dy: number, depth: number): Coordinates => [
          x + Math.cos(yaw) * dx + Math.sin(yaw) * depth,
          y + dy,
          z - Math.sin(yaw) * dx + Math.cos(yaw) * depth,
        ];
        glow.push(
          paint(new CircleGeometry(radius - 0.1, 36), [0x7154af, 0xba8cfa], [x, y, z], [0, yaw, 0]),
        );
        parts.push(
          paint(new TorusGeometry(radius, 0.16, 7, 36), [0x9c82d3, 0xe5dbfe], place(0, 0, 0.13), [
            0,
            yaw,
            0,
          ]),
        );
        for (let i = 0; i < 6; i++) {
          const a = (i * Math.PI) / 3;
          const dx = Math.sin(a);
          const dy = Math.cos(a);
          glow.push(
            paint(
              new BoxGeometry(0.15, 0.92 * radius, 0.2),
              [0xdab9fe, 0xf1e9ff],
              place(0.45 * radius * dx, 0.45 * radius * dy, 0.18),
              [0, yaw, -a],
            ),
          );
          for (const fork of SIDES) {
            glow.push(
              paint(
                new BoxGeometry(0.11, radius * 0.31, 0.18),
                [0xdab9fe, 0xf1e9ff],
                place(
                  radius * (0.67 * dx + fork * 0.12 * dy),
                  radius * (0.67 * dy - fork * 0.12 * dx),
                  0.18,
                ),
                [0, yaw, -a + fork * 0.8],
              ),
            );
          }
        }
      };
      addRoseWindow(0, 9.1, BACK_WALL, 4.25, 0);
      for (const side of SIDES) {
        addRoseWindow(side * 13.4, 7.7, BACK_WALL, 2.45, 0);
        for (const z of [-9.6, 1.2, 10.8]) {
          addRoseWindow(side * 22.7, 5.8, z, 2.35, (-side * Math.PI) / 2);
        }
      }
      return;
    }
    case 'prism':
      for (const side of SIDES) {
        for (const [x, y, z] of [
          [6.4, 6.3, -22.7],
          [11.2, 7.5, -21.6],
          [16.5, 5.9, -20],
          [19.7, 4.4, -10.4],
          [19.7, 5.2, 4.3],
        ] as const) {
          parts.push(
            paint(
              new OctahedronGeometry(2.1),
              [0x248270, 0x8fe5ac],
              [side * x, y, z],
              [0.12, Math.PI / 6, side * 0.27],
              [1.25, 2.02, 0.62],
            ),
          );
          glow.push(
            paint(
              new OctahedronGeometry(1.83),
              [0x37bb8c, 0xd6ff9e],
              [side * x - side * 0.36, y + 0.4, z + 0.78],
              [0.12, Math.PI / 6, side * 0.27],
              [1.1, 1.82, 0.36],
            ),
          );
        }
        parts.push(
          paint(
            new CylinderGeometry(1.42, 1.95, 0.58, 3),
            [0x256554, 0xa9bd7c],
            [side * 7.8, 0.29, -4.5],
          ),
        );
        glow.push(
          paint(
            new CylinderGeometry(0.85, 0.85, 2.8, 3),
            [0x33a889, 0xe5ff96],
            [side * 7.8, 2.75, -4.5],
            [0.16, side * 0.8, side * 0.35],
          ),
        );
      }
  }
}
