import {
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CastleOutfitSilhouette } from '../core/types';

export interface BuiltRoyalGown {
  readonly group: Group;
  readonly sleeveL: Mesh;
  readonly sleeveR: Mesh;
  readonly gownMat: MeshPhysicalMaterial;
  readonly petticoatMat: MeshPhysicalMaterial;
  readonly trimMat: MeshStandardMaterial;
  readonly applySilhouette: (silhouette: CastleOutfitSilhouette) => void;
  readonly geometries: readonly BufferGeometry[];
  readonly materials: readonly Material[];
}

export interface BuiltFlowingHair {
  readonly group: Group;
  readonly locks: readonly Group[];
  readonly faceLocks: readonly Group[];
  readonly geometries: readonly BufferGeometry[];
}

/** A curved, tapered leaf with a raised midrib and shading along its folded edges. */
export function createLeafPanelGeometry(width: number, length: number): BufferGeometry {
  const rows = 18;
  const columns = 8;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = row / rows;
    const curve = Math.sin(t * Math.PI);
    const halfWidth = width * (0.001 + 0.13 * (1 - t) + curve ** 0.82 * (1 - t * 0.19));
    for (let column = 0; column <= columns; column++) {
      const across = (column / columns) * 2 - 1;
      const fold = (1 - Math.abs(across)) ** 2;
      const shade = 0.71 + fold * 0.22 + t * 0.07;
      positions.push(
        across * halfWidth + Math.sin(t * Math.PI * 1.35) * 0.015 * t,
        -length * t + 0.018 * across * curve,
        0.053 * t * t + 0.035 * fold * curve - 0.015 * across * across * curve,
      );
      colors.push(shade, shade + 0.045 * t, shade * (0.86 + 0.14 * fold));
      if (row < rows && column < columns) {
        const a = row * (columns + 1) + column;
        const b = a + columns + 1;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildLeafBodice(fabricMat: Material, trimMat: Material): Group {
  const profile = [
    new Vector2(0.128, 0.945),
    new Vector2(0.12, 0.977),
    new Vector2(0.106, 1.024),
    new Vector2(0.108, 1.086),
    new Vector2(0.119, 1.159),
    new Vector2(0.137, 1.236),
    new Vector2(0.138, 1.28),
    new Vector2(0.127, 1.313),
  ];
  const geometry = new LatheGeometry(profile, 36);
  const positions = geometry.getAttribute('position');
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i);
    const y = positions.getY(i);
    const z = positions.getZ(i);
    const angle = Math.atan2(x, z);
    const neckline = Math.max(0, (y - 1.24) / 0.073) ** 2;
    positions.setY(i, y - neckline * (0.035 * Math.exp(-7 * angle * angle)));
    positions.setZ(i, z * 0.85);
  }
  geometry.computeVertexNormals();
  const group = new Group();
  group.add(new Mesh(geometry, fabricMat));

  // Two gently curved seams follow the fitted waist and pointed neckline.
  for (const side of [-1, 1]) {
    const seam = new CatmullRomCurve3([
      new Vector3(side * 0.018, 0.978, 0.105),
      new Vector3(side * 0.037, 1.06, 0.089),
      new Vector3(side * 0.037, 1.16, 0.1),
      new Vector3(side * 0.061, 1.236, 0.11),
      new Vector3(side * 0.086, 1.294, 0.087),
    ]);
    group.add(new Mesh(new TubeGeometry(seam, 18, 0.0036, 5), trimMat));
  }
  return group;
}

/** Small sculpted flower for the hair clip and waist clasp. */
export function buildFairyBlossom(petalMat: Material, centerMat: Material): Group {
  const group = new Group();
  const geometry = new SphereGeometry(1, 10, 8);
  for (let i = 0; i < 5; i++) {
    const angle = (i / 5) * Math.PI * 2 + 0.22;
    const petal = new Mesh(geometry, petalMat);
    petal.scale.set(0.014, 0.022, 0.009);
    petal.position.set(Math.sin(angle) * 0.019, Math.cos(angle) * 0.019, 0.002);
    petal.rotation.z = -angle;
    group.add(petal);
  }
  const center = new Mesh(geometry, centerMat);
  center.scale.set(0.011, 0.011, 0.012);
  center.position.z = 0.009;
  group.add(center);
  return group;
}

/** A bowed translucent wing with a gradient membrane and branching veins. */
export function buildFairyWing(upper: boolean, membraneMat: Material, veinMat: Material): Group {
  const shape = new Shape();
  shape.moveTo(0, 0);
  if (upper) {
    shape.bezierCurveTo(0.17, 0.18, 0.34, 0.63, 0.58, 0.62);
    shape.bezierCurveTo(0.74, 0.63, 0.91, 0.67, 0.98, 0.77);
    shape.bezierCurveTo(1.06, 0.49, 0.99, 0.13, 0.77, -0.047);
    shape.bezierCurveTo(0.64, -0.14, 0.52, -0.175, 0.41, -0.152);
    shape.bezierCurveTo(0.24, -0.15, 0.087, -0.045, 0, 0);
  } else {
    shape.bezierCurveTo(0.22, 0.19, 0.42, 0.55, 0.64, 0.51);
    shape.bezierCurveTo(0.78, 0.48, 0.866, 0.26, 0.96, 0.18);
    shape.bezierCurveTo(1.02, 0.033, 0.91, -0.18, 0.73, -0.18);
    shape.bezierCurveTo(0.72, -0.42, 0.51, -0.469, 0.37, -0.37);
    shape.bezierCurveTo(0.2, -0.28, 0.082, -0.094, 0, 0);
  }

  const span = upper ? 1.24 : 0.88;
  const chord = upper ? 0.66 : 0.45;
  const center = new Vector2(0.49, upper ? 0.26 : 0.065);
  const perimeter = shape.getPoints(10).slice(0, -1);
  const surfaceZ = (x: number, y: number): number => Math.sin(x * Math.PI) * (0.064 - y * 0.018);
  const positions: number[] = [center.x * span, center.y * chord, surfaceZ(center.x, center.y)];
  const colors: number[] = [];
  const indices: number[] = [];
  const iceBlue = new Color(upper ? 0x70c5ff : 0x77e3f1);
  const violet = new Color(upper ? 0xc4b4f5 : 0xaab9fa);
  const frost = new Color(0xeffbff);
  const tint = new Color();
  const pushColor = (x: number, t: number): void => {
    tint.copy(iceBlue).lerp(violet, Math.max(0, (x - 0.33) / 0.67) * 0.92);
    tint.lerp(frost, t ** 5 * 0.43);
    colors.push(tint.r, tint.g, tint.b, 0.23 + 0.46 * t ** 3);
  };
  pushColor(center.x, 0);
  const rings = 6;
  for (let ring = 1; ring <= rings; ring++) {
    const t = ring / rings;
    for (let i = 0; i < perimeter.length; i++) {
      const edge = perimeter[i]!;
      const x = center.x + (edge.x - center.x) * t;
      const y = center.y + (edge.y - center.y) * t;
      positions.push(x * span, y * chord, surfaceZ(x, y));
      pushColor(x, t);
      const index = 1 + (ring - 1) * perimeter.length + i;
      const next = 1 + (ring - 1) * perimeter.length + ((i + 1) % perimeter.length);
      if (ring === 1) {
        indices.push(0, index, next);
      } else {
        indices.push(
          index - perimeter.length,
          index,
          next,
          next,
          next - perimeter.length,
          index - perimeter.length,
        );
      }
    }
  }
  const membrane = new BufferGeometry();
  membrane.setAttribute('position', new Float32BufferAttribute(positions, 3));
  membrane.setAttribute('color', new Float32BufferAttribute(colors, 4));
  membrane.setIndex(indices);

  const edge = new CatmullRomCurve3(
    perimeter.map(({ x, y }) => new Vector3(x * span, y * chord, surfaceZ(x, y))),
    true,
  );
  const traces = [new TubeGeometry(edge, 90, upper ? 0.0068 : 0.0062, 5, true)];
  const veins: [x: number, y: number][][] = upper
    ? [
        [
          [0.025, 0.012],
          [0.3, 0.123],
          [0.64, 0.33],
          [0.95, 0.679],
        ],
        [
          [0.22, 0.081],
          [0.34, 0.276],
          [0.47, 0.454],
          [0.65, 0.587],
        ],
        [
          [0.35, 0.15],
          [0.53, 0.079],
          [0.77, 0.112],
          [0.956, 0.261],
        ],
        [
          [0.53, 0.079],
          [0.601, 0.02],
          [0.619, -0.1],
        ],
      ]
    : [
        [
          [0.029, 0.01],
          [0.28, 0.11],
          [0.551, 0.053],
          [0.692, 0.093],
          [0.92, 0.128],
        ],
        [
          [0.28, 0.11],
          [0.442, 0.248],
          [0.58, 0.388],
          [0.66, 0.462],
        ],
        [
          [0.448, 0.073],
          [0.465, -0.077],
          [0.527, -0.238],
          [0.636, -0.332],
        ],
      ];
  for (const points of veins) {
    const vein = new CatmullRomCurve3(
      points.map(([x, y]) => new Vector3(x * span, y * chord, surfaceZ(x, y) + 0.006)),
    );
    traces.push(new TubeGeometry(vein, 18, 0.0037, 5));
  }
  const filigree = mergeGeometries(traces)!;
  for (const geometry of traces) geometry.dispose();
  const group = new Group();
  group.add(new Mesh(membrane, membraneMat), new Mesh(filigree, veinMat));
  return group;
}

function scallopLatheGeometry(
  profile: readonly (readonly [number, number])[],
  segments: number,
  lobeCount: number,
  amp: number,
  thresholdY: number,
  spanY: number,
): LatheGeometry {
  const pts = profile.map(([r, y]) => new Vector2(r, y));
  const geo = new LatheGeometry(pts, segments);
  const pos = geo.attributes['position'];
  if (pos) {
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y < thresholdY) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const angle = Math.atan2(z, x);
        const weight = Math.min(1, (thresholdY - y) / spanY);
        const factor = 1 + amp * Math.cos(lobeCount * angle) * weight;
        pos.setX(i, x * factor);
        pos.setZ(i, z * factor);
      }
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  }
  return geo;
}

export function buildRoyalGown(): BuiltRoyalGown {
  const group = new Group();
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];

  const gownMat = new MeshPhysicalMaterial({
    color: 0xe63963,
    emissive: 0x2b0a14,
    roughness: 0.45,
    metalness: 0.05,
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: new Color(0xffffff),
    side: DoubleSide,
  });
  const petticoatMat = new MeshPhysicalMaterial({
    color: 0xffd166,
    emissive: 0x30220a,
    roughness: 0.48,
    metalness: 0.04,
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: new Color(0xffffff),
    side: DoubleSide,
  });
  const trimMat = new MeshStandardMaterial({
    color: 0xffe066,
    emissive: 0xffd166,
    emissiveIntensity: 0.4,
    roughness: 0.25,
    metalness: 0.5,
  });
  materials.push(gownMat, petticoatMat, trimMat);

  const skirtProfile: readonly (readonly [number, number])[] = [
    [0.125, 0.02],
    [0.14, -0.04],
    [0.17, -0.12],
    [0.23, -0.24],
    [0.31, -0.38],
    [0.39, -0.52],
    [0.45, -0.64],
    [0.47, -0.7],
    [0.44, -0.72],
  ];
  const skirtGeo = scallopLatheGeometry(skirtProfile, 40, 14, 0.05, -0.55, 0.17);
  geometries.push(skirtGeo);
  const mainSkirtMesh = new Mesh(skirtGeo, gownMat);
  group.add(mainSkirtMesh);

  const petticoatProfile: readonly (readonly [number, number])[] = [
    [0.125 * 0.93, 0.02],
    [0.14 * 0.93, -0.04],
    [0.17 * 0.93, -0.12],
    [0.23 * 0.93, -0.24],
    [0.31 * 0.93, -0.38],
    [0.39 * 0.93, -0.52],
    [0.45 * 0.93, -0.64],
    [0.47 * 0.94, -0.73],
    [0.45 * 0.95, -0.78],
  ];
  const petticoatGeo = scallopLatheGeometry(petticoatProfile, 40, 18, 0.045, -0.58, 0.2);
  geometries.push(petticoatGeo);
  const petticoatMesh = new Mesh(petticoatGeo, petticoatMat);
  group.add(petticoatMesh);

  const hemGeo = new TorusGeometry(0.47, 0.018, 8, 40);
  const sashGeo = new TorusGeometry(0.135, 0.022, 8, 28);
  const bowLoopGeo = new SphereGeometry(0.068, 10, 8);
  const bowKnotGeo = new SphereGeometry(0.032, 8, 8);
  const sparkleGeo = new OctahedronGeometry(0.024, 0);
  const sleeveGeo = new SphereGeometry(0.06, 12, 10);
  geometries.push(hemGeo, sashGeo, bowLoopGeo, bowKnotGeo, sparkleGeo, sleeveGeo);

  const hem = new Mesh(hemGeo, trimMat);
  hem.rotation.x = Math.PI / 2;
  hem.position.y = -0.69;
  group.add(hem);

  const sash = new Mesh(sashGeo, trimMat);
  sash.rotation.x = Math.PI / 2;
  sash.position.y = 0;
  group.add(sash);

  const bowKnot = new Mesh(bowKnotGeo, trimMat);
  bowKnot.position.set(0, -0.02, -0.15);
  group.add(bowKnot);

  for (const side of [-1, 1] as const) {
    const loop = new Mesh(bowLoopGeo, petticoatMat);
    loop.scale.set(1.35, 0.78, 0.45);
    loop.position.set(side * 0.078, -0.02, -0.155);
    loop.rotation.z = side * 0.24;
    loop.rotation.y = -side * 0.28;
    group.add(loop);
  }

  for (let i = 0; i < 12; i++) {
    const angle = (i / 12) * Math.PI * 2 + 0.18;
    const tier = i % 3;
    const y = tier === 0 ? -0.26 : tier === 1 ? -0.44 : -0.58;
    const r = tier === 0 ? 0.245 : tier === 1 ? 0.345 : 0.425;
    const gem = new Mesh(sparkleGeo, trimMat);
    gem.position.set(Math.sin(angle) * r, y, Math.cos(angle) * r);
    gem.rotation.y = angle;
    gem.scale.set(0.9, 1.2, 0.65);
    group.add(gem);
  }

  // Silhouette 2: Peplum Bloom — 8 curved floral waist petals + waist blossom clasp
  const peplumGroup = new Group();
  const peplumPetalGeo = createLeafPanelGeometry(0.145, 0.28);
  geometries.push(peplumPetalGeo);
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI * 2) / 8;
    const pivot = new Group();
    pivot.rotation.y = angle;
    const petal = new Mesh(peplumPetalGeo, petticoatMat);
    petal.position.set(0, 0.01, 0.135);
    petal.rotation.x = -0.55;
    pivot.add(petal);
    peplumGroup.add(pivot);
  }
  const waistBlossom = buildFairyBlossom(trimMat, petticoatMat);
  waistBlossom.position.set(0, 0.0, 0.155);
  waistBlossom.scale.setScalar(1.35);
  peplumGroup.add(waistBlossom);
  peplumGroup.visible = false;
  group.add(peplumGroup);

  // Silhouette 3: Ruffle Tier — 3 cascading horizontal scalloped flounce tiers
  const ruffleGroup = new Group();
  const ruffleTiers: readonly [number, number, number][] = [
    [0.245, -0.2, 0.028],
    [0.345, -0.38, 0.032],
    [0.445, -0.56, 0.035],
  ];
  for (let i = 0; i < ruffleTiers.length; i++) {
    const [radius, y, tube] = ruffleTiers[i]!;
    const tierGeo = new TorusGeometry(radius, tube, 8, 36);
    geometries.push(tierGeo);
    const tierMesh = new Mesh(tierGeo, i % 2 === 0 ? petticoatMat : trimMat);
    tierMesh.rotation.x = Math.PI / 2;
    tierMesh.position.y = y;
    ruffleGroup.add(tierMesh);
  }
  ruffleGroup.visible = false;
  group.add(ruffleGroup);

  // Silhouette 4: Mermaid Flare — dramatic trumpet hem flare + pearl waist accent
  const mermaidGroup = new Group();
  const trumpetGeo = scallopLatheGeometry(
    [
      [0.22, -0.4],
      [0.29, -0.52],
      [0.42, -0.66],
      [0.54, -0.77],
      [0.5, -0.8],
    ],
    40,
    12,
    0.065,
    -0.5,
    0.28,
  );
  const waistGemGeo = new TorusGeometry(0.145, 0.025, 8, 28);
  geometries.push(trumpetGeo, waistGemGeo);
  mermaidGroup.add(new Mesh(trumpetGeo, petticoatMat));
  const waistBelt = new Mesh(waistGemGeo, trimMat);
  waistBelt.rotation.x = Math.PI / 2;
  waistBelt.position.y = -0.02;
  mermaidGroup.add(waistBelt);
  mermaidGroup.visible = false;
  group.add(mermaidGroup);

  // Silhouette 5: Cape Regal — sweeping royal court cape from shoulders + gold brooches
  const capeGroup = new Group();
  const capeProfile: readonly (readonly [number, number])[] = [
    [0.145, 0.34],
    [0.22, 0.16],
    [0.34, -0.14],
    [0.48, -0.48],
    [0.58, -0.74],
  ];
  const capeGeo = new LatheGeometry(
    capeProfile.map(([r, y]) => new Vector2(r, y)),
    24,
    Math.PI * 0.62,
    Math.PI * 0.76,
  );
  const broochGeo = new OctahedronGeometry(0.032, 0);
  geometries.push(capeGeo, broochGeo);
  capeGroup.add(new Mesh(capeGeo, petticoatMat));
  for (const side of [-1, 1] as const) {
    const brooch = new Mesh(broochGeo, trimMat);
    brooch.position.set(side * 0.125, 0.33, 0.045);
    capeGroup.add(brooch);
  }
  capeGroup.visible = false;
  group.add(capeGroup);

  const sleeveL = new Mesh(sleeveGeo, gownMat);
  sleeveL.scale.set(1.15, 0.9, 1.15);
  const sleeveR = new Mesh(sleeveGeo, gownMat);
  sleeveR.scale.set(1.15, 0.9, 1.15);

  const applySilhouette = (silhouette: CastleOutfitSilhouette): void => {
    peplumGroup.visible = silhouette === 'peplum_bloom';
    ruffleGroup.visible = silhouette === 'ruffle_tier';
    mermaidGroup.visible = silhouette === 'mermaid_flare';
    capeGroup.visible = silhouette === 'cape_regal';

    if (silhouette === 'mermaid_flare') {
      mainSkirtMesh.scale.set(0.76, 0.96, 0.76);
      petticoatMesh.scale.set(0.76, 0.96, 0.76);
      hem.scale.set(0.78, 0.78, 1);
      sleeveL.scale.set(0.95, 0.88, 0.95);
      sleeveR.scale.set(0.95, 0.88, 0.95);
    } else if (silhouette === 'ruffle_tier') {
      mainSkirtMesh.scale.set(1.06, 1.0, 1.06);
      petticoatMesh.scale.set(1.06, 1.0, 1.06);
      hem.scale.set(1.06, 1.06, 1);
      sleeveL.scale.set(1.32, 0.95, 1.32);
      sleeveR.scale.set(1.32, 0.95, 1.32);
    } else if (silhouette === 'peplum_bloom') {
      mainSkirtMesh.scale.set(0.96, 1.0, 0.96);
      petticoatMesh.scale.set(0.96, 1.0, 0.96);
      hem.scale.set(0.96, 0.96, 1);
      sleeveL.scale.set(1.34, 0.68, 1.34);
      sleeveR.scale.set(1.34, 0.68, 1.34);
    } else if (silhouette === 'cape_regal') {
      mainSkirtMesh.scale.set(1.02, 1.02, 1.02);
      petticoatMesh.scale.set(1.02, 1.02, 1.02);
      hem.scale.set(1.02, 1.02, 1);
      sleeveL.scale.set(1.18, 0.92, 1.18);
      sleeveR.scale.set(1.18, 0.92, 1.18);
    } else {
      mainSkirtMesh.scale.set(1, 1, 1);
      petticoatMesh.scale.set(1, 1, 1);
      hem.scale.set(1, 1, 1);
      sleeveL.scale.set(1.15, 0.9, 1.15);
      sleeveR.scale.set(1.15, 0.9, 1.15);
    }
  };

  return {
    group,
    sleeveL,
    sleeveR,
    gownMat,
    petticoatMat,
    trimMat,
    applySilhouette,
    geometries,
    materials,
  };
}

type HairPoint = readonly [x: number, y: number, z: number, width: number, depth: number];

/** A tapered lock and its optional surface highlight share the same cross-sections. */
function createHairLockGeometry(points: readonly HairPoint[], sheenAngle?: number): BufferGeometry {
  const path = new CatmullRomCurve3(points.map(([x, y, z]) => new Vector3(x, y, z)));
  const segments = 28;
  const sides = sheenAngle === undefined ? 14 : 8;
  const front = new Vector3(0, 0, 1);
  const across = new Vector3();
  const normal = new Vector3();
  const pos: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const center = path.getPoint(t);
    const tangent = path.getTangent(t);
    across.crossVectors(front, tangent).normalize();
    normal.crossVectors(tangent, across).normalize();

    const point = t * (points.length - 1);
    const a = Math.min(points.length - 2, Math.floor(point));
    const blend = point - a;
    const smoothBlend = blend * blend * (3 - 2 * blend);
    const from = points[a]!;
    const to = points[a + 1]!;
    let width = from[3] + (to[3] - from[3]) * smoothBlend;
    let depth = from[4] + (to[4] - from[4]) * smoothBlend;
    if (sheenAngle !== undefined) {
      center
        .addScaledVector(across, Math.cos(sheenAngle) * width)
        .addScaledVector(normal, Math.sin(sheenAngle) * (depth + 0.001));
      const taper = Math.max(0.001, Math.sin(t * Math.PI) ** 1.6);
      width *= taper * 0.13;
      depth *= taper * 0.11;
    }

    for (let j = 0; j < sides; j++) {
      const angle = (j / sides) * Math.PI * 2;
      const x = Math.cos(angle) * width;
      const z = Math.sin(angle) * depth;
      pos.push(
        center.x + across.x * x + normal.x * z,
        center.y + across.y * x + normal.y * z,
        center.z + across.z * x + normal.z * z,
      );

      if (i < segments) {
        const current = i * sides + j;
        const next = i * sides + ((j + 1) % sides);
        indices.push(current, next, current + sides, next, next + sides, current + sides);
      }
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Continuous scalp volume with a high front hairline and coverage through the nape. */
function createHairCapGeometry(): BufferGeometry {
  const rows = 22;
  const columns = 56;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row++) {
    const t = Math.max(0.0001, row / rows);
    for (let column = 0; column < columns; column++) {
      const angle = (column / columns) * Math.PI * 2;
      const front = Math.max(0, Math.cos(angle));
      const edge = 2.63 - 1.58 * front ** 0.8;
      const polar = t * edge;
      const side = Math.sin(angle + 0.16 * Math.sin(polar));
      const fullness = Math.sin(polar) * (1 + 0.019 * Math.cos(angle * 14 + Math.sin(polar) * 6));
      positions.push(
        side * fullness * 0.248 + 0.022 * Math.cos(polar) ** 2,
        Math.cos(polar) * 0.331 + 0.006,
        Math.cos(angle) * fullness * (0.258 - front * 0.006) - 0.014,
      );
      if (row < rows) {
        const a = row * columns + column;
        const b = row * columns + ((column + 1) % columns);
        indices.push(a, a + columns, b, b, a + columns, b + columns);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function buildFlowingHair(hairMat: Material, highlightMat: Material): BuiltFlowingHair {
  const group = new Group();
  const locks: Group[] = [];
  const geometries: BufferGeometry[] = [];
  const rigidSections = new Map<Group, { base: BufferGeometry[]; sheen: BufferGeometry[] }>();
  rigidSections.set(group, { base: [createHairCapGeometry()], sheen: [] });
  const addLock = (parent: Group, points: readonly HairPoint[], ...highlights: number[]): void => {
    let section = rigidSections.get(parent);
    if (!section) {
      section = { base: [], sheen: [] };
      rigidSections.set(parent, section);
    }
    section.base.push(createHairLockGeometry(points));
    for (const angle of highlights) {
      section.sheen.push(createHairLockGeometry(points, angle));
    }
  };

  // An off-center part and broad, curved sweep follow the forehead and leave both brows clear.
  addLock(
    group,
    [
      [0.09, 0.324, -0.065, 0.002, 0.003],
      [0.065, 0.308, 0.076, 0.031, 0.02],
      [-0.025, 0.278, 0.165, 0.051, 0.027],
      [-0.128, 0.232, 0.167, 0.058, 0.031],
      [-0.206, 0.172, 0.141, 0.047, 0.029],
      [-0.245, 0.073, 0.043, 0.002, 0.002],
    ],
    1.52,
  );
  addLock(
    group,
    [
      [0.096, 0.313, 0.02, 0.002, 0.001],
      [0.069, 0.272, 0.134, 0.041, 0.024],
      [-0.011, 0.234, 0.21, 0.051, 0.03],
      [-0.111, 0.193, 0.213, 0.047, 0.028],
      [-0.201, 0.128, 0.171, 0.033, 0.024],
      [-0.238, 0.042, 0.108, 0.001, 0.001],
    ],
    1.47,
    2.26,
  );
  addLock(
    group,
    [
      [0.104, 0.32, -0.018, 0.001, 0.001],
      [0.159, 0.272, 0.103, 0.035, 0.022],
      [0.214, 0.21, 0.152, 0.049, 0.023],
      [0.24, 0.129, 0.131, 0.04, 0.028],
      [0.252, 0.048, 0.062, 0.026, 0.021],
      [0.239, 0.012, -0.013, 0.002, 0.002],
    ],
    1.43,
  );

  const left = new Group();
  left.position.set(-0.227, 0.153, 0.123);
  addLock(
    left,
    [
      [0, 0, 0, 0.032, 0.018],
      [-0.026, -0.126, 0.031, 0.048, 0.03],
      [-0.045, -0.254, 0.047, 0.052, 0.032],
      [-0.122, -0.408, 0.04, 0.054, 0.031],
      [-0.122, -0.537, 0.063, 0.039, 0.025],
      [-0.059, -0.641, 0.096, 0.026, 0.016],
      [-0.019, -0.728, 0.062, 0.001, 0.001],
    ],
    1.35,
    2.16,
  );
  const right = new Group();
  right.position.set(0.225, 0.155, 0.115);
  addLock(
    right,
    [
      [0, 0, 0, 0.04, 0.018],
      [0.026, -0.132, -0.037, 0.028, 0.023],
      [0.05, -0.265, -0.063, 0.043, 0.027],
      [0.107, -0.398, -0.04, 0.05, 0.03],
      [0.087, -0.521, -0.002, 0.02, 0.02],
      [0.029, -0.59, 0.014, 0.001, 0.001],
    ],
    1.34,
  );
  group.add(left, right);

  // Larger overlapping waves fall from the nape to the waist, with staggered tips.
  const backLocks = [
    { x: -0.162, z: -0.164, length: 0.66, sweep: -0.138, curl: 0.066, width: 0.072 },
    { x: -0.091, z: -0.208, length: 0.78, sweep: -0.051, curl: 0.098, width: 0.083 },
    { x: 0.003, z: -0.22, length: 0.87, sweep: 0.016, curl: -0.06, width: 0.092 },
    { x: 0.101, z: -0.205, length: 0.8, sweep: 0.059, curl: -0.113, width: 0.086 },
    { x: 0.167, z: -0.151, length: 0.7, sweep: 0.147, curl: -0.061, width: 0.076 },
  ] as const;
  for (const { x, z, length, sweep, curl, width } of backLocks) {
    const pivot = new Group();
    pivot.position.set(x, -0.02, z);
    addLock(
      pivot,
      [
        [0, 0, 0, width * 0.72, 0.033],
        [sweep * 0.37, -length * 0.23, -0.058, width, 0.046],
        [sweep * 0.81, -length * 0.48, -0.104, width * 0.92, 0.043],
        [sweep * 0.93 + curl * 0.6, -length * 0.7, -0.161, width * 0.65, 0.035],
        [sweep + curl * 0.86, -length * 0.87, -0.14, width * 0.4, 0.02],
        [sweep + curl, -length, -0.175, 0.001, 0.001],
      ],
      4.28,
      5.3,
    );
    locks.push(pivot);
    group.add(pivot);
  }

  // Each animated group keeps its own pivot, with one draw per shared material.
  for (const [parent, section] of rigidSections) {
    const base = section.base.length === 1 ? section.base[0]! : mergeGeometries(section.base)!;
    const sheen = section.sheen.length === 1 ? section.sheen[0]! : mergeGeometries(section.sheen)!;
    geometries.push(base, sheen);
    parent.add(new Mesh(base, hairMat), new Mesh(sheen, highlightMat));
    if (section.base.length > 1) for (const geometry of section.base) geometry.dispose();
    if (section.sheen.length > 1) for (const geometry of section.sheen) geometry.dispose();
  }

  return { group, locks, faceLocks: [left, right], geometries };
}
