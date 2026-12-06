import {
  BufferAttribute,
  CatmullRomCurve3,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  LatheGeometry,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { getRegionAt } from '../core/adventure';
import { DEFAULT_CONFIG } from '../core/config';
import { createInitialStarTrails } from '../core/starTrails';
import { distancePointToSegment } from '../core/systems/collision';
import type {
  AdventureRegionId,
  OutdoorActivitySite,
  ShelterHouse,
  Vec2,
  WorldLandmark,
} from '../core/types';

const GOLD = 0xe7b962;
const IVORY = 0xffeec9;
const PEARL = 0xfff4ef;
const TAU = Math.PI * 2;
const GROUND = -0.49;

type GalleryRegion = Exclude<AdventureRegionId, 'noel_village'>;
type Path = readonly [start: Vec2, finish: Vec2];

const DECORATION_SITES: Readonly<Record<GalleryRegion, readonly (readonly [number, number])[]>> = {
  royal_citadel: [
    [-11, 27],
    [12, 29],
    [-25, 12],
    [-30, -13],
    [-15, -28],
    [16, -27],
    [29, -23],
  ],
  mushroom_woods: [
    [-18, -77],
    [20, -73],
    [3, -119],
    [18, -143],
    [-28, -164],
    [44, -149],
    [-20, -192],
  ],
  crystal_sanctum: [
    [-24, 77],
    [22, 81],
    [-26, 112],
    [34, 107],
    [39, 150],
    [-24, 176],
    [19, 195],
  ],
  mermaid_lagoon: [
    [-119, 68],
    [-147, 80],
    [-111, 96],
    [-174, 136],
    [-126, 173],
    [-219, 140],
    [-182, 196],
    [-121, 193],
  ],
  candy_highlands: [
    [64, -35],
    [66, -88],
    [109, -72],
    [157, -86],
    [162, -103],
    [188, -147],
    [198, -170],
  ],
  blossom_valley: [
    [-65, -37],
    [-104, -44],
    [-108, -80],
    [-152, -86],
    [-162, -118],
    [-168, -162],
    [-96, -161],
  ],
  starlight_peaks: [
    [67, 46],
    [111, 65],
    [117, 112],
    [120, 150],
    [161, 161],
    [166, 131],
    [90, 192],
  ],
  fairy_realm: [
    [187, 169],
    [220, 169],
    [178, 188],
    [175, 222],
    [181, 245],
    [250, 230],
    [252, 187],
    [219, 261],
  ],
};

interface DecorationSite extends Vec2 {
  readonly region: GalleryRegion;
  readonly yaw: number;
  readonly size: number;
}

function routeSegments(points: readonly Vec2[]): Path[] {
  return points.slice(1).map((point, index) => [points[index]!, point]);
}

export function getKingdomDecorationSites(
  worldRadius: number,
  shelters: readonly ShelterHouse[],
  landmarks: readonly WorldLandmark[],
  roads: readonly Path[],
  outdoorSites: readonly OutdoorActivitySite[],
): DecorationSite[] {
  const config = { ...DEFAULT_CONFIG, worldRadius };
  const scale = worldRadius / DEFAULT_CONFIG.worldRadius;
  const activityPaths = outdoorSites.flatMap((site) =>
    routeSegments([site.start, ...site.checkpoints]),
  );
  const trails = createInitialStarTrails(config, landmarks).routes.flatMap((route) =>
    routeSegments(route.checkpoints),
  );
  const protectedPaths = [...trails, ...activityPaths];
  const protectedCenters = [...shelters, ...landmarks];
  const sites: DecorationSite[] = [];
  for (const [region, points] of Object.entries(DECORATION_SITES) as [
    GalleryRegion,
    readonly (readonly [number, number])[],
  ][]) {
    for (const [index, [x, z]] of points.entries()) {
      const point = { x: x * scale, z: z * scale };
      if (getRegionAt(point, worldRadius).id !== region) continue;
      const size = Math.min(1.12, scale) * (index % 3 === 0 ? 1 : 0.74 + (index % 3) * 0.1);
      const edge = 3.4 * size;
      if (
        protectedCenters.some(
          (center) => Math.hypot(point.x - center.x, point.z - center.z) < center.radius + edge,
        )
      )
        continue;
      if (protectedPaths.some(([a, b]) => distancePointToSegment(point, a, b) < edge + 6.5))
        continue;
      if (roads.some(([a, b]) => distancePointToSegment(point, a, b) < edge + 2.7)) continue;
      const yaw = region === 'royal_citadel' ? Math.sign(x) * -0.23 : Math.sin(index * 2.42) * 0.5;
      sites.push({ ...point, region, size, yaw });
    }
  }
  return sites;
}

function starGeometry(radius: number, points: number): ExtrudeGeometry {
  const star = new Shape();
  for (let i = 0; i < points * 2; i++) {
    const angle = Math.PI / 2 + (i * Math.PI) / points;
    const r = i % 2 === 0 ? radius : radius * 0.46;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) star.moveTo(x, y);
    else star.lineTo(x, y);
  }
  star.closePath();
  return new ExtrudeGeometry(star, { depth: 0.06, bevelEnabled: false }).center();
}

class DecorationGeometry {
  private readonly solid: BufferGeometry[] = [];
  private readonly lights: BufferGeometry[] = [];
  private readonly color = new Color();

  add(geometry: BufferGeometry, hex: number, x = 0, y = 0, z = 0, glowing = false): void {
    geometry.deleteAttribute('uv');
    if (glowing) geometry.deleteAttribute('normal');
    geometry.translate(x, y, z);
    this.color.setHex(hex);
    const count = geometry.getAttribute('position').count;
    // All merged parts must be indexed. Extruded shapes already provide a triangle list.
    if (!geometry.index) {
      const indices = new Uint16Array(count);
      for (let i = 0; i < count; i++) indices[i] = i;
      geometry.setIndex(new BufferAttribute(indices, 1));
    }
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) this.color.toArray(colors, i * 3);
    geometry.setAttribute('color', new BufferAttribute(colors, 3));
    (glowing ? this.lights : this.solid).push(geometry);
  }

  tube(
    points: readonly (readonly [number, number, number])[],
    radius: number,
    hex: number,
    glowing = false,
  ): void {
    const curve = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
    this.add(
      new TubeGeometry(curve, Math.max(8, points.length * 3), radius, 5),
      hex,
      0,
      0,
      0,
      glowing,
    );
  }

  sphere(
    hex: number,
    x: number,
    y: number,
    z: number,
    sx: number,
    sy = sx,
    sz = sx,
    glowing = false,
  ): void {
    this.add(new SphereGeometry(1, 10, 8).scale(sx, sy, sz), hex, x, y, z, glowing);
  }

  band(hex: number, y: number, radius: number, width: number): void {
    this.add(new TorusGeometry(radius, width, 5, 32).rotateX(Math.PI / 2), hex, 0, y, 0);
  }

  build(): [BufferGeometry, BufferGeometry] {
    const solid = mergeGeometries(this.solid)!;
    const lights = mergeGeometries(this.lights)!;
    for (const geometry of this.solid) geometry.dispose();
    for (const geometry of this.lights) geometry.dispose();
    return [solid, lights];
  }
}

function royalFountain(g: DecorationGeometry): void {
  g.add(new CylinderGeometry(2.95, 3.22, 0.33, 30), 0xd6a574, 0, 0.16);
  g.add(new CylinderGeometry(2.74, 2.99, 0.39, 30), IVORY, 0, 0.4);
  g.add(new CylinderGeometry(2.51, 2.51, 0.04, 30), 0x4eb5d5, 0, 0.62);
  g.band(GOLD, 0.65, 2.65, 0.12);
  g.band(0x9be6f1, 0.65, 1.92, 0.045);
  g.band(0xbbeaf6, 0.65, 1.43, 0.04);
  g.add(new CylinderGeometry(0.46, 0.92, 1.54, 10), IVORY, 0, 1.3);
  g.add(
    new LatheGeometry(
      [
        new Vector2(0.31, 0),
        new Vector2(0.69, 0.15),
        new Vector2(1.03, 0.48),
        new Vector2(0.93, 0.52),
        new Vector2(0.31, 0.14),
      ],
      28,
    ),
    0xffdb97,
    0,
    1.97,
  );
  g.band(GOLD, 2.49, 0.98, 0.055);
  g.add(starGeometry(0.52, 5), GOLD, 0, 3.22, 0);
  g.sphere(0xe2fffa, 0, 2.7, 0, 0.19, 0.28, 0.19, true);
  for (let i = 0; i < 7; i++) {
    const dx = Math.cos((i * TAU) / 7);
    const dz = Math.sin((i * TAU) / 7);
    g.tube(
      [
        [dx * 0.78, 2.43, dz * 0.78],
        [dx * 1.2, 2.24, dz * 1.2],
        [dx * 1.69, 1.62, dz * 1.69],
        [dx * 1.85, 0.69, dz * 1.85],
      ],
      0.048,
      0xc1efff,
      true,
    );
    g.sphere(PEARL, dx * 2.63, 0.75, dz * 2.63, 0.094, 0.1, 0.094, true);
  }
}

function mushroomLamps(g: DecorationGeometry): void {
  for (const [x, z, h, width, color] of [
    [-1.3, -0.25, 3.3, 1.28, 0xb33b80],
    [0.87, 0.31, 2.25, 0.88, 0x6845b3],
    [1.68, -0.72, 1.18, 0.55, 0xe45b9e],
  ] as const) {
    g.add(new CylinderGeometry(0.14 * h, 0.22 * h, h * 0.73, 10), 0xddbed1, x, h * 0.39, z);
    g.sphere(0xffbf7e, x, h * 0.76, z, width * 0.87, 0.18, width * 0.87, true);
    g.add(
      new LatheGeometry(
        [
          new Vector2(0, 0),
          new Vector2(width * 1.07, 0.035),
          new Vector2(width, 0.17),
          new Vector2(width * 0.76, width * 0.56),
          new Vector2(width * 0.33, width * 0.82),
          new Vector2(0, width * 0.87),
        ],
        18,
      ),
      color,
      x,
      h * 0.76,
      z,
    );
    for (let i = 0; i < 6; i++) {
      const angle = (i * TAU) / 6;
      g.sphere(
        0xffdcae,
        x + Math.cos(angle) * width * 0.78,
        h * 0.76 + width * 0.56,
        z + Math.sin(angle) * width * 0.78,
        width * 0.12,
      );
    }
  }
}

function crystalGallery(g: DecorationGeometry): void {
  g.add(new CylinderGeometry(2.02, 2.53, 0.29, 8), 0x607eab, 0, 0.14);
  g.add(new CylinderGeometry(1.78, 2.02, 0.21, 8), 0xbbeafa, 0, 0.36);
  g.band(PEARL, 0.44, 1.66, 0.043);
  const shards = [
    [0, 0, 4.9, 0.8, 0x75dcf1],
    [-1.15, -0.65, 3.15, 0.57, 0xa6a0f1],
    [1.09, -0.64, 3.48, 0.62, 0x71badc],
    [-0.76, 0.86, 2.08, 0.4, 0x8ea8e9],
    [0.78, 0.93, 2.42, 0.38, 0x85e8e2],
  ] as const;
  for (const [x, z, h, r, color] of shards) {
    const profile = [
      new Vector2(0, 0),
      new Vector2(r * 0.73, 0.13),
      new Vector2(r, h * 0.55),
      new Vector2(r * 0.79, h * 0.79),
      new Vector2(0, h),
    ];
    g.add(new LatheGeometry(profile, 6).rotateZ(x * -0.21).rotateX(z * 0.12), color, x, 0.42, z);
    g.add(new OctahedronGeometry(r * 0.31), 0xc9f8ff, x * 1.35, h + 0.48, z, true);
  }
}

function lagoonPearls(g: DecorationGeometry): void {
  g.add(new CylinderGeometry(2.4, 2.64, 0.29, 16), 0x63a9a8, 0, 0.14);
  g.add(new CylinderGeometry(2.16, 2.3, 0.17, 16), 0xa3e3d1, 0, 0.33);
  g.band(0xffcfb1, 0.43, 2.04, 0.075);
  for (let i = -3; i <= 3; i++) {
    const rib = new SphereGeometry(1, 12, 8).scale(0.4, 1.48, 0.28).rotateZ(-i * 0.19);
    g.add(rib, i % 2 ? 0xf8bdc3 : 0xffd8ba, i * 0.406, 1.78 - Math.abs(i) * 0.13, -0.38);
  }
  g.sphere(PEARL, 0, 1.44, 0.23, 0.68, 0.67, 0.68, true);
  g.sphere(0xffbbca, 0, 0.68, 0.16, 1.32, 0.28, 0.92);
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const x = side * (1.48 + i * 0.24);
      g.tube(
        [
          [x, 0.35, 0.45],
          [x + side * 0.1, 0.72, 0.43],
          [x + side * 0.35, 1.25 - i * 0.28, 0.33],
        ],
        0.081,
        i % 2 ? 0xed8fbe : 0xfe9a8b,
      );
    }
  }
}

function candyDisplay(g: DecorationGeometry): void {
  g.add(new CylinderGeometry(2.28, 2.52, 0.38, 18), 0xcc6c9f, 0, 0.19);
  g.band(0xffbfea, 0.39, 2.19, 0.095);
  for (const [x, z, h, r, color] of [
    [-1.15, -0.16, 3.94, 0.98, 0xf17eaa],
    [0.87, -0.4, 3.04, 0.78, 0x81dbbb],
    [1.31, 0.63, 1.96, 0.58, 0xf5af70],
  ] as const) {
    g.add(new CylinderGeometry(0.075, 0.115, h - 0.38, 8), IVORY, x, h * 0.5, z);
    g.sphere(color, x, h, z, r, r, r * 0.31);
    const spiral = Array.from({ length: 34 }, (_, i) => {
      const t = i / 33;
      const angle = t * TAU * 2.4;
      const rr = r * t * 0.88;
      return [
        x + Math.cos(angle) * rr,
        h + Math.sin(angle) * rr,
        z + r * 0.31 * Math.sqrt(1 - (rr / r) ** 2) + 0.013,
      ] as const;
    });
    g.tube(spiral, 0.048, IVORY, true);
  }
  for (const [x, z, color] of [
    [-1.65, 0.94, 0xd27bf5],
    [-0.42, 1.2, 0xf8a3bb],
    [0.52, 1.21, 0xf5b06a],
  ] as const) {
    g.sphere(color, x, 0.62, z, 0.44, 0.16, 0.42);
    g.sphere(IVORY, x, 0.64, z, 0.42, 0.046, 0.4);
    g.sphere(color, x, 0.76, z, 0.43, 0.125, 0.41);
  }
}

function blossomLanterns(g: DecorationGeometry): void {
  for (const [x, z, h] of [
    [-1.4, 0, 2.85],
    [1.39, -0.2, 2.12],
  ] as const) {
    g.add(new CylinderGeometry(0.63, 0.82, 0.25, 8), 0xcc9b9d, x, 0.13, z);
    g.add(new CylinderGeometry(0.19, 0.24, h * 0.75, 8), 0xd2abb1, x, h * 0.42, z);
    g.add(new CylinderGeometry(0.43, 0.31, 0.18, 6), 0xc78293, x, h * 0.78, z);
    g.add(new CylinderGeometry(0.38, 0.38, h * 0.17, 6), 0xffd5b9, x, h * 0.9, z, true);
    for (let i = 0; i < 6; i++) {
      const angle = (i * TAU) / 6;
      g.add(
        new CylinderGeometry(0.025, 0.028, h * 0.19, 5),
        0xb36580,
        x + Math.cos(angle) * 0.38,
        h * 0.9,
        z + Math.sin(angle) * 0.38,
      );
    }
    g.add(new CylinderGeometry(0.1, 0.66, 0.34, 6), 0xbe7184, x, h + 0.14, z);
    g.sphere(0xff9fc2, x, h + 0.34, z, 0.11);
  }
  g.tube(
    [
      [-2.06, 0.3, 0.68],
      [-1.67, 0.82, 0.95],
      [-0.7, 1.22, 0.97],
      [0, 1.8, 0.85],
    ],
    0.085,
    0x906078,
  );
  for (let i = 0; i < 9; i++) {
    const x = -1.74 + i * 0.224;
    const y = 0.73 + i * 0.118;
    g.sphere(i % 2 ? 0xf59fbc : 0xffc1d5, x, y + 0.1, 0.98, 0.26, 0.22, 0.18);
    g.sphere(0xffdda4, x, y + 0.14, 1.13, 0.045, 0.045, 0.045, true);
  }
}

function starObservatory(g: DecorationGeometry): void {
  g.add(new CylinderGeometry(2.12, 2.57, 0.43, 12), 0x544c91, 0, 0.23);
  g.band(GOLD, 0.47, 2.03, 0.072);
  g.add(new CylinderGeometry(0.44, 1.02, 1.43, 10), 0x8382cb, 0, 1.1);
  g.add(new CylinderGeometry(0.56, 0.41, 0.19, 10), GOLD, 0, 1.87);
  g.add(new TorusGeometry(1.52, 0.064, 6, 40).rotateY(0.14), GOLD, 0, 3.13, 0);
  g.add(new TorusGeometry(1.37, 0.054, 6, 36).rotateX(0.63).rotateY(-0.73), 0xc8a4ff, 0, 3.13, 0);
  g.add(new TorusGeometry(1.19, 0.052, 6, 36).rotateX(1.12).rotateY(0.62), 0x99d7f4, 0, 3.13, 0);
  g.add(starGeometry(0.65, 5), 0xffd882, 0, 3.16, 0, true);
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    g.add(
      new OctahedronGeometry(0.125),
      0xc8b7ff,
      Math.cos(a) * 2.04,
      0.61,
      Math.sin(a) * 2.04,
      true,
    );
  }
}

function fairyFlower(g: DecorationGeometry): void {
  g.add(new CylinderGeometry(2.17, 2.46, 0.4, 12), 0x647aad, 0, 0.2);
  g.band(0xf0bbef, 0.44, 2.05, 0.075);
  g.tube(
    [
      [0, 0.2, 0],
      [-0.27, 1.41, 0],
      [0.15, 2.6, 0.05],
      [0, 3.57, 0.12],
    ],
    0.105,
    0x72c9ab,
  );
  for (let i = 0; i < 7; i++) {
    const a = (i * TAU) / 7;
    const x = Math.cos(a);
    const y = Math.sin(a);
    const petal = new SphereGeometry(1, 12, 9).scale(0.33, 0.93, 0.23).rotateZ(a - Math.PI / 2);
    g.add(petal, i % 2 ? 0xd18eeb : 0xf391cf, x * 0.79, 3.63 + y * 0.79, 0.03);
    g.sphere(0xf9ccfc, x * 1.39, 3.63 + y * 1.39, 0.17, 0.07, 0.1, 0.07, true);
  }
  g.sphere(0xffe5b4, 0, 3.65, 0.26, 0.41, 0.41, 0.25, true);
  for (const side of [-1, 1]) {
    g.add(
      new SphereGeometry(1, 10, 8).scale(0.26, 0.9, 0.1).rotateZ(-side * 0.95),
      0x6dcfb7,
      side * 0.79,
      1.43,
      0.1,
    );
    g.add(
      new OctahedronGeometry(0.33).scale(0.77, 1.8, 0.77),
      0xa7f5ed,
      side * 1.55,
      0.99,
      0.74,
      true,
    );
  }
}

const BUILD_DECORATION: Readonly<Record<GalleryRegion, (geometry: DecorationGeometry) => void>> = {
  royal_citadel: royalFountain,
  mushroom_woods: mushroomLamps,
  crystal_sanctum: crystalGallery,
  mermaid_lagoon: lagoonPearls,
  candy_highlands: candyDisplay,
  blossom_valley: blossomLanterns,
  starlight_peaks: starObservatory,
  fairy_realm: fairyFlower,
};

export function buildKingdomDecorations(
  parent: Group,
  sites: readonly DecorationSite[],
  geometries: BufferGeometry[],
  materials: Material[],
  instances: InstancedMesh[],
): void {
  if (sites.length === 0) return;
  const solidMaterial = new MeshStandardMaterial({
    vertexColors: true,
    metalness: 0.19,
    roughness: 0.47,
  });
  const lightMaterial = new MeshBasicMaterial({ vertexColors: true });
  materials.push(solidMaterial, lightMaterial);
  const sitesByRegion = new Map<GalleryRegion, DecorationSite[]>();
  for (const site of sites) {
    const regionSites = sitesByRegion.get(site.region);
    if (regionSites) regionSites.push(site);
    else sitesByRegion.set(site.region, [site]);
  }
  const group = new Group();
  group.name = 'Kingdom regional decorations';
  const transform = new Object3D();
  for (const [region, displays] of sitesByRegion) {
    const builder = new DecorationGeometry();
    BUILD_DECORATION[region](builder);
    const [solid, lights] = builder.build();
    const structures = new InstancedMesh(solid, solidMaterial, displays.length);
    const glowing = new InstancedMesh(lights, lightMaterial, displays.length);
    structures.name = `${region} ornaments`;
    structures.receiveShadow = true;
    for (const [index, site] of displays.entries()) {
      transform.position.set(site.x, GROUND, site.z);
      transform.rotation.y = site.yaw;
      transform.scale.setScalar(site.size);
      transform.updateMatrix();
      structures.setMatrixAt(index, transform.matrix);
      glowing.setMatrixAt(index, transform.matrix);
    }
    group.add(structures, glowing);
    geometries.push(solid, lights);
    instances.push(structures, glowing);
  }
  parent.add(group);
}
