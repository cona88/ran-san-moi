import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  IcosahedronGeometry,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  Points,
  RingGeometry,
  ShaderMaterial,
  Shape,
  SphereGeometry,
  TorusGeometry,
  UniformsLib,
  UniformsUtils,
  Vector2,
  type Group,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createRng, nextFloat } from '../core/rng';
import type { LandmarkKind } from '../core/types';

type FantasyVistaKind = Extract<
  LandmarkKind,
  'aurora_palace' | 'skywater_isles' | 'moonlit_mushrooms'
>;

interface VistaContext {
  readonly root: Group;
  readonly details: Group;
  readonly ground: BufferGeometry[];
  readonly geometries: BufferGeometry[];
  readonly materials: Material[];
  readonly animate: ((elapsed: number) => void)[];
}

const TAU = Math.PI * 2;
const IVORY = 0xfff3e4;

function seededRandom(seed: number): () => number {
  let rng = createRng(seed);
  return () => {
    const { value, next } = nextFloat(rng);
    rng = next;
    return value;
  };
}

/** Bake colors into the parts so many crystals, rocks and petals share a single mesh. */
function tint(raw: BufferGeometry, low: number, high: number = low): BufferGeometry {
  const geo = raw.index ? raw.toNonIndexed() : raw;
  if (geo !== raw) raw.dispose();
  geo.deleteAttribute('uv');
  geo.computeBoundingBox();
  const pos = geo.getAttribute('position');
  const min = geo.boundingBox!.min.y;
  const span = Math.max(0.001, geo.boundingBox!.max.y - min);
  const from = new Color(low);
  const to = new Color(high);
  const tmp = new Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    tmp
      .copy(from)
      .lerp(to, (pos.getY(i) - min) / span)
      .toArray(colors, i * 3);
  }
  geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return geo;
}

function attachBatch(ctx: VistaContext, parts: BufferGeometry[], mat: Material): void {
  const geo = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  const mesh = new Mesh(geo, mat);
  mesh.castShadow = mesh.receiveShadow = mat instanceof MeshStandardMaterial;
  ctx.geometries.push(geo);
  ctx.materials.push(mat);
  ctx.root.add(mesh);
}

function groundRing(inner: number, outer: number, x: number, z: number): RingGeometry {
  return new RingGeometry(inner, outer, 64).rotateX(-Math.PI / 2).translate(x, -0.385, z);
}

function glowMaterial(): MeshBasicMaterial {
  return new MeshBasicMaterial({ vertexColors: true, toneMapped: false });
}

type RibbonPoint = (u: number, v: number) => readonly [number, number, number];

function ribbonGeometry(surfaces: readonly RibbonPoint[]): BufferGeometry {
  const rows = 7;
  const cols = 44;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (const point of surfaces) {
    const start = positions.length / 3;
    for (let y = 0; y <= rows; y++) {
      const v = y / rows;
      for (let x = 0; x <= cols; x++) {
        const u = x / cols;
        positions.push(...point(u, v));
        uvs.push(u, v);
        if (x > 0 && y > 0) {
          const corner = start + y * (cols + 1) + x;
          const top = corner - (cols + 1);
          indices.push(top - 1, corner - 1, top, top, corner - 1, corner);
        }
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += 3;
  return geo;
}

const RIBBON_VERTEX = /* glsl */ `
  #include <fog_pars_vertex>
  uniform float uTime;
  uniform float uRipple;
  varying vec2 vCoord;
  void main() {
    vCoord = uv;
    vec3 p = position;
    p.z += sin(p.x * .17 + p.y * .13 + uTime * 1.15) * uRipple;
    vec4 mvPosition = modelViewMatrix * vec4(p, 1.);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

function attachRibbon(
  ctx: VistaContext,
  surfaces: readonly RibbonPoint[],
  ripple: number,
  shade: string,
): void {
  const geo = ribbonGeometry(surfaces);
  const time = { value: 0 };
  const mat = new ShaderMaterial({
    fog: true,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: { ...UniformsUtils.clone(UniformsLib.fog), uTime: time, uRipple: { value: ripple } },
    vertexShader: RIBBON_VERTEX,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime;
      varying vec2 vCoord;
      void main() {
        float u = vCoord.x;
        float v = vCoord.y;
        ${shade}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
  ctx.geometries.push(geo);
  ctx.materials.push(mat);
  ctx.details.add(new Mesh(geo, mat));
  ctx.animate.push((elapsed) => {
    time.value = elapsed;
  });
}

function attachMotes(
  ctx: VistaContext,
  count: number,
  seed: number,
  color: number,
  radius: number,
  height: number,
): void {
  const random = seededRandom(seed);
  const locations = new Float32Array(count * 3);
  const offsets = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const angle = random() * TAU;
    const r = Math.sqrt(random()) * radius;
    locations[i * 3] = r * Math.cos(angle);
    locations[i * 3 + 1] = 0.45 + random() * height;
    locations[i * 3 + 2] = r * Math.sin(angle);
    offsets[i] = random();
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(locations, 3));
  geo.setAttribute('offset', new Float32BufferAttribute(offsets, 1));
  geo.computeBoundingSphere();
  geo.boundingSphere!.radius += 2;

  const time = { value: 0 };
  const mat = new ShaderMaterial({
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    uniforms: { uTime: time, uColor: { value: new Color(color) } },
    vertexShader: /* glsl */ `
      attribute float offset;
      uniform float uTime;
      varying float vPulse;
      void main() {
        float phase = offset * 6.28318 + uTime * (.65 + offset);
        vec3 p = position + vec3(cos(phase) * 1.05, sin(phase * 1.2) * .6, sin(phase) * .85);
        vec4 mv = modelViewMatrix * vec4(p, 1.);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((220. + offset * 155.) / -mv.z, 1.4, 11.);
        vPulse = pow(.54 + .46 * sin(phase * 1.35), 1.3);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vPulse;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.;
        float halo = (1. - smoothstep(.08, 1., d)) * .45;
        float core = (1. - smoothstep(.025, .4, d)) * .66;
        gl_FragColor = vec4(uColor * 1.18, (halo + core) * vPulse);
        #include <colorspace_fragment>
      }
    `,
  });
  ctx.details.add(new Points(geo, mat));
  ctx.geometries.push(geo);
  ctx.materials.push(mat);
  ctx.animate.push((elapsed) => {
    time.value = elapsed;
  });
}

function buildAuroraPalace(ctx: VistaContext): void {
  const ice: BufferGeometry[] = [];
  const light: BufferGeometry[] = [];
  const random = seededRandom(113);

  // The façade faces +Z so its open procession stairs and split towers read from the default camera.
  ice.push(tint(new BoxGeometry(32, 0.48, 18).translate(0, -0.16, -3), 0x28446a, 0x82cdd8));
  ice.push(tint(new BoxGeometry(24, 1.5, 11).translate(0, 0.74, -6), 0x365487, 0xc4faf7));
  for (let i = 0; i < 5; i++) {
    ice.push(
      tint(
        new BoxGeometry(13 - i * 0.55, 0.2, 1.5).translate(0, 0.06 + i * 0.2, 9 - i * 1.02),
        0x69a5c8,
        0xe8fff8,
      ),
    );
    light.push(
      tint(
        new BoxGeometry(12.3 - i * 0.55, 0.039, 0.09).translate(
          0,
          0.171 + i * 0.2,
          9.65 - i * 1.02,
        ),
        0xa8fff5,
      ),
    );
  }
  ice.push(tint(new BoxGeometry(20.3, 5.4, 5.4).translate(0, 3.6, -9), 0x24467c, 0x94c8e9));
  ice.push(tint(new BoxGeometry(7.8, 10.7, 2.2).translate(0, 6.18, -6.9), 0x34528b, 0x86f5fa));
  ice.push(tint(new BoxGeometry(21, 0.24, 5.7).translate(0, 5.88, -9), 0x3e77ad, 0xc0f9fb));
  ice.push(
    tint(
      new ConeGeometry(6.25, 11.6, 4).rotateY(Math.PI / 4).translate(0, 16.9, -8.5),
      0x6f79ce,
      0xd1fff2,
    ),
  );
  for (const sign of [-1, 1]) {
    for (const [offset, z, height, width] of [
      [5.6, -6.2, 19.5, 2.05],
      [11.2, -8.3, 16.5, 2.65],
      [14.5, -2.8, 10.1, 1.7],
    ] as const) {
      const x = sign * offset;
      ice.push(
        tint(
          new CylinderGeometry(width * 0.64, width, height * 0.64, 6).translate(
            x,
            1 + height * 0.32,
            z,
          ),
          0x385d9a,
          0x96d8f0,
        ),
      );
      ice.push(
        tint(
          new ConeGeometry(width + 0.33, height * 0.42, 6).translate(x, 1 + height * 0.85, z),
          0x8764d8,
          0xd9fff5,
        ),
      );
      ice.push(
        tint(
          new CylinderGeometry(width + 0.2, width + 0.26, 0.24, 6).translate(
            x,
            1 + height * 0.64,
            z,
          ),
          0x4eb6cb,
          0xf4fffb,
        ),
      );
      light.push(
        tint(
          new BoxGeometry(0.27, height * 0.4, 0.34).translate(
            x,
            1 + height * 0.32,
            z + width * 0.67,
          ),
          0x8f76e5,
          0xbdfff1,
        ),
      );
      light.push(
        tint(
          new OctahedronGeometry(0.76).scale(0.56, 1.35, 0.56).translate(x, height * 1.08 + 1.4, z),
          0x8ae9ff,
          0xf5fff3,
        ),
      );
    }
    for (let i = 0; i < 3; i++) {
      const x = sign * (4.08 + i * 2.52);
      ice.push(
        tint(
          new OctahedronGeometry(1).scale(0.72, 1.34, 0.31).translate(x, 3.9, -6.15),
          0x32376f,
          0x8b8ad9,
        ),
      );
      light.push(
        tint(
          new OctahedronGeometry(1).scale(0.32, 0.89, 0.18).translate(x, 3.9, -5.9),
          0x80c6f8,
          0xdcfff4,
        ),
      );
    }
    for (let i = 0; i < 7; i++) {
      const h = 2.3 + random() * 4.3;
      ice.push(
        tint(
          new OctahedronGeometry(1)
            .scale(0.52 + random() * 0.8, h * 0.56, 0.7)
            .rotateZ(sign * (0.08 + random() * 0.28))
            .translate(sign * (13.7 + random() * 5), h * 0.3, 2.9 + random() * 7),
          0x5068bd,
          i % 2 ? 0xaaf9ff : 0xc198ff,
        ),
      );
    }
  }
  const arch = new Shape();
  arch.moveTo(-2.4, 1.1);
  arch.lineTo(2.4, 1.1);
  arch.lineTo(2.4, 6.7);
  arch.quadraticCurveTo(2.4, 8.6, 0, 10.05);
  arch.quadraticCurveTo(-2.4, 8.6, -2.4, 6.7);
  arch.closePath();
  ice.push(
    tint(
      new ExtrudeGeometry(arch, {
        depth: 0.18,
        bevelEnabled: true,
        bevelThickness: 0.24,
        bevelSize: 0.24,
        bevelSegments: 1,
        steps: 1,
      }).translate(0, 0, -5.7),
      0x14244c,
      0x573f87,
    ),
  );
  light.push(
    tint(
      new OctahedronGeometry(1.3).scale(0.65, 1.3, 0.3).translate(0, 7.5, -5.15),
      0x80e6ff,
      0xf3ffed,
    ),
  );
  for (const sign of [-1, 1]) {
    light.push(
      tint(new BoxGeometry(0.1, 5.0, 0.08).translate(sign * 1.83, 3.9, -5.43), 0x4c95d3, 0x82efec),
    );
  }

  attachBatch(
    ctx,
    ice,
    new MeshStandardMaterial({ vertexColors: true, metalness: 0.27, roughness: 0.3 }),
  );
  attachBatch(ctx, light, glowMaterial());
  ctx.ground.push(tint(groundRing(11.4, 11.62, 0, 9), 0x8dffe6));
  ctx.ground.push(tint(groundRing(12.0, 12.11, 0, 9), 0xad90ed));
  attachRibbon(
    ctx,
    [-1, 1].map((side) => (u, v) => {
      const x = (u - 0.5) * (53 + side * 6);
      const y =
        17.0 -
        side * 4.4 +
        9.0 * Math.sin(u * Math.PI) +
        2.15 * Math.sin(u * 10.1 + side) +
        v * (9 + Math.sin(u * 9) * 3.5);
      return [x, y, -13 - side * 7.0 + Math.sin(u * 8.05 + side) * 7.2];
    }),
    1.43,
    /* glsl */ `
    float curtain = .47 + .3 * sin(u * 58. + v * 3. + uTime * 1.5) + .12 * sin(u * 185. - uTime * .7);
    float base = smoothstep(0., .08, v);
    float fade = base * (1. - smoothstep(.12, 1., v));
    float ends = smoothstep(0., .15, u) * (1. - smoothstep(.84, 1., u));
    vec3 emerald = vec3(.035, 1., .52);
    vec3 violet = vec3(.43, .12, .91);
    vec3 color = mix(emerald, violet, clamp(v * .8 + .3 * sin(u * 12. - uTime * .64), 0., 1.));
    color += vec3(.18, .49, .35) * exp(-abs(v - .075) * 24.);
    gl_FragColor = vec4(color, fade * ends * (.45 + curtain * .62));
  `,
  );
  attachMotes(ctx, 74, 419, 0xb2fff2, 22, 18);
}

function buildSkywaterIsles(ctx: VistaContext): void {
  const stone: BufferGeometry[] = [];
  const pearls: BufferGeometry[] = [];
  const water: RibbonPoint[] = [];
  const random = seededRandom(814);
  const isles = [
    { x: 0, y: 24, z: -5, r: 8.8, depth: 9.2 },
    { x: -13.6, y: 15.2, z: 1, r: 5.25, depth: 6.1 },
    { x: 12.2, y: 18.7, z: -8.2, r: 5.9, depth: 7.4 },
  ];
  for (const { x, y, z, r, depth } of isles) {
    const ledges = [
      new Vector2(0.1, -depth),
      new Vector2(r * 0.42, -depth * 0.73),
      new Vector2(r * 0.67, -depth * 0.4),
      new Vector2(r * 0.85, -depth * 0.18),
      new Vector2(r, -0.12),
      new Vector2(r * 0.92, 0.43),
      new Vector2(0, 0.59),
    ];
    const cliff = new LatheGeometry(ledges, 11);
    const pos = cliff.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const angle = Math.atan2(pos.getZ(i), pos.getX(i));
      const amp = 1 + Math.sin(angle * 5 + x) * 0.1 + Math.cos(angle * 3 - y) * 0.115;
      pos.setXYZ(
        i,
        pos.getX(i) * amp,
        pos.getY(i) + Math.sin(angle * 4) * 0.28,
        pos.getZ(i) * amp * 0.83,
      );
    }
    cliff.computeVertexNormals();
    const color = new Color();
    const shadow = new Color(0x2e3c61);
    const ledge = new Color(0x93c4b5);
    const layers = tint(cliff.translate(x, y, z), 0x202c55, 0x75a1ae);
    const cliffVertices = layers.getAttribute('position');
    const cliffColors = layers.getAttribute('color');
    for (let i = 0; i < cliffVertices.count; i++) {
      const level = 1 + (cliffVertices.getY(i) - y) / depth;
      const seam = Math.sin(level * 21 + cliffVertices.getX(i) * 0.52);
      color.copy(shadow).lerp(ledge, Math.max(0, Math.min(1, level * 0.8 + seam * 0.23)));
      cliffColors.setXYZ(i, color.r, color.g, color.b);
    }
    stone.push(layers);
    stone.push(
      tint(
        new CylinderGeometry(r * 0.89, r * 0.98, 0.72, 11)
          .scale(1, 1, 0.83)
          .translate(x, y + 0.2, z),
        0x437471,
        0x95ce7a,
      ),
    );
    const poolX = x + (x === 0 ? 5.7 : x * 0.16);
    const poolZ = z + r * 0.61 + 4.0;
    for (let i = 0; i < 7; i++) {
      const a = (TAU * i) / 7;
      const length = 0.6 + 1.5 * random();
      stone.push(
        tint(
          new ConeGeometry(r * 0.18, length, 5)
            .rotateZ(Math.PI + Math.cos(a) * 0.16)
            .translate(x + r * 0.87 * Math.cos(a), y - length * 0.44, z + r * 0.75 * Math.sin(a)),
          0x376b64,
          0x74af7c,
        ),
      );
    }
    for (let i = 0; i < 5; i++) {
      const a = random() * TAU;
      const size = 0.35 + random() * 0.7;
      const tx = x + Math.cos(a) * (r * 0.32 + random() * r * 0.45);
      const tz = z + Math.sin(a) * r * 0.66;
      const treeHeight = 0.6 + size * 2.3;
      stone.push(
        tint(
          new CylinderGeometry(0.08 * size, 0.23 * size, treeHeight, 6)
            .rotateZ(Math.sin(a) * 0.15)
            .translate(tx, y + treeHeight * 0.39, tz),
          0x71615d,
          0xc5967d,
        ),
      );
      stone.push(
        tint(
          new IcosahedronGeometry(size * 1.48, 1)
            .scale(1.32, 0.8, 0.93)
            .translate(tx - size * 0.22, y + treeHeight, tz),
          0x247e85,
          0xa9edbb,
        ),
      );
      pearls.push(
        tint(
          new OctahedronGeometry(0.2 + size * 0.2).translate(tx + 0.5, y + 0.84, tz),
          0x61f1eb,
          IVORY,
        ),
      );
    }
    water.push((u, v) => {
      const curl = Math.sin(v * Math.PI * 1.45);
      const spread = (u - 0.5) * (1.4 + 3.5 * Math.pow(Math.abs(2 * v - 1), 3));
      return [
        poolX - Math.sign(x || 1) * curl * 3.45 + spread,
        0.1 + v * (y + 0.48),
        poolZ - Math.sin(v * Math.PI * 0.5) * 4.15 + 0.48 * Math.sin(v * 10 + u * 5),
      ];
    });
    ctx.ground.push(
      tint(
        new CircleGeometry(5.4, 38)
          .rotateX(-Math.PI / 2)
          .scale(1.25, 1, 0.84)
          .translate(poolX, -0.414, poolZ),
        0x2a8ba0,
      ),
    );
    pearls.push(tint(groundRing(2.3, 2.56, poolX, poolZ), 0x25c7dc));
    pearls.push(tint(groundRing(4.25, 4.38, poolX, poolZ), 0x80f9de));
    pearls.push(tint(groundRing(5.08, 5.14, poolX, poolZ), 0x67c7df));
  }
  for (let i = 0; i < 16; i++) {
    const a = i * TAU * 0.381966;
    const r = 6 + 11 * random();
    const size = 0.22 + 0.77 * random();
    stone.push(
      tint(
        new IcosahedronGeometry(size, 0)
          .scale(1.3, 1.42, 0.92)
          .rotateZ(a)
          .translate(Math.cos(a) * r, 1.1 + 9.7 * random(), Math.sin(a) * r - 4),
        0x354774,
        0x8d9fbd,
      ),
    );
  }
  attachBatch(ctx, stone, new MeshStandardMaterial({ vertexColors: true, roughness: 0.87 }));
  attachBatch(ctx, pearls, glowMaterial());
  attachRibbon(
    ctx,
    water,
    0.32,
    /* glsl */ `
    float cells = sin(u * 34. + sin(v * 12. + uTime) * 1.8);
    float rise = fract(v * 8.0 - uTime * 2.1 + u * 7.0);
    float foam = pow(.5 + .5 * cells, 12.) * smoothstep(.48, .8, rise) * (1. - smoothstep(.9, 1., rise));
    float edge = smoothstep(0., .28, u) * (1. - smoothstep(.72, 1., u));
    float endFade = smoothstep(0., .06, v) * (1. - smoothstep(.93, 1., v));
    vec3 body = mix(vec3(.025, .42, .64), vec3(.23, .92, 1.), edge);
    gl_FragColor = vec4(body + vec3(.46, .35, .23) * foam, edge * endFade * (.41 + .35 * foam));
  `,
  );
  attachMotes(ctx, 92, 1021, 0x83eaf7, 20, 23);
}

function buildMoonlitMushrooms(ctx: VistaContext): void {
  const caps: BufferGeometry[] = [];
  const glow: BufferGeometry[] = [];
  const random = seededRandom(671);
  const palette = [
    { dark: 0x442a7c, top: 0xbe70ec, gills: 0xffa6ec, spots: 0xffedff },
    { dark: 0x3c346e, top: 0x7e7aed, gills: 0xa4baff, spots: 0xcef8ff },
    { dark: 0x673564, top: 0xe965ac, gills: 0xffbfd4, spots: 0xfff0d6 },
  ];
  const grove = [
    [-12.2, -7.8, 10, 5.8],
    [10.7, -10.4, 13.5, 7],
    [-13.7, 2.1, 5.6, 3.7],
    [11.8, 4.4, 7.5, 4.1],
    [-6.8, -14.5, 14.7, 6.6],
    [16.0, -3.7, 4.1, 3.3],
    [4.3, -16.6, 7.2, 4.5],
    [-18.3, -1.4, 3.9, 2.3],
    [16.5, 8.2, 2.8, 1.8],
  ] as const;
  for (const [i, [x, z, h, r]] of grove.entries()) {
    const color = palette[i % palette.length]!;
    const stem = new LatheGeometry(
      [
        new Vector2(r * 0.22, 0),
        new Vector2(r * 0.24, h * 0.12),
        new Vector2(r * 0.145, h * 0.34),
        new Vector2(r * 0.13, h * 0.66),
        new Vector2(r * 0.2, h * 0.95),
        new Vector2(r * 0.32, h),
      ],
      12,
    );
    const dome = r * 0.55;
    const capProfile = [
      new Vector2(0.001, -0.08 * r),
      new Vector2(r * 0.57, -0.16 * r),
      new Vector2(r, -0.05 * r),
    ];
    for (let j = 0; j <= 7; j++) {
      const t = ((j / 7) * Math.PI) / 2;
      capProfile.push(new Vector2(r * Math.cos(t), dome * Math.sin(t)));
    }
    const upper = new LatheGeometry(capProfile, 24).translate(x, h, z);
    caps.push(tint(stem.translate(x, -0.25, z), 0x6a497c, 0xffcde8));
    caps.push(tint(upper, color.dark, color.top));
    glow.push(
      tint(
        new TorusGeometry(r * 0.992, r * 0.013, 5, 30)
          .rotateX(Math.PI / 2)
          .translate(x, h - 0.066 * r, z),
        color.gills,
      ),
    );
    for (let j = 0; j < 17; j++) {
      const a = (j * TAU) / 17;
      glow.push(
        tint(
          new BoxGeometry(r * 0.032, r * 0.014, r * 0.52)
            .rotateY(a)
            .translate(x + Math.sin(a) * r * 0.57, h - r * 0.177, z + Math.cos(a) * r * 0.57),
          color.gills,
        ),
      );
    }
    for (let j = 0; j < 18; j++) {
      const a = TAU * random();
      const d = 0.17 + 0.75 * Math.sqrt(random());
      const size = r * (0.027 + 0.041 * random());
      glow.push(
        tint(
          new SphereGeometry(size, 7, 5)
            .scale(1.1, 0.52, 1)
            .translate(
              x + r * d * Math.cos(a),
              h + Math.sqrt(1 - d * d) * dome + 0.014 * r,
              z + r * d * Math.sin(a),
            ),
          color.spots,
        ),
      );
    }
  }

  const moon = new Shape();
  moon.moveTo(1.62, -2.55);
  moon.bezierCurveTo(-2.7, -4.1, -4.1, 2.1, -0.1, 3.18);
  moon.bezierCurveTo(-1.86, 1.1, -0.5, -2.17, 1.62, -2.55);
  const crest = tint(
    new ExtrudeGeometry(moon, {
      depth: 0.36,
      bevelEnabled: true,
      bevelSegments: 1,
      bevelSize: 0.1,
      bevelThickness: 0.11,
      steps: 1,
    }),
    0xe9a2ff,
    0xffe9ca,
  );
  const mat = glowMaterial();
  const crestMesh = new Mesh(crest, mat);
  ctx.geometries.push(crest);
  ctx.materials.push(mat);
  ctx.details.add(crestMesh);
  ctx.animate.push((elapsed) => {
    crestMesh.position.set(0.48, 8.4 + Math.sin(elapsed * 1.1) * 0.48, -9.6);
    crestMesh.rotation.y = Math.sin(elapsed * 0.7) * 0.38;
  });

  // Keep the path from +Z open, with small luminous shelves only at its edges.
  for (let i = 0; i < 25; i++) {
    const sign = i % 2 ? 1 : -1;
    const x = sign * (4.2 + random() * 13.7);
    const z = -8.3 + random() * 25;
    const h = 0.34 + random() * 1.17;
    caps.push(
      tint(
        new CylinderGeometry(0.08, 0.19, h, 6).translate(x, h * 0.4 - 0.2, z),
        0x7e416c,
        0xe798bc,
      ),
    );
    caps.push(
      tint(
        new SphereGeometry(h * 0.61, 10, 6).scale(0.96, 0.38, 0.96).translate(x, h * 0.9 - 0.2, z),
        0x733a9a,
        i % 3 ? 0xc68ef7 : 0xf8a9d9,
      ),
    );
    glow.push(
      tint(
        new SphereGeometry(0.09 + h * 0.07, 7, 5)
          .scale(1, 0.66, 1)
          .translate(x, h * 1.11 - 0.12, z),
        0xffe0fa,
      ),
    );
  }
  const walkway = new RingGeometry(6.65, 6.81, 38, 1, 0.13, Math.PI * 1.72).rotateX(-Math.PI / 2);
  glow.push(tint(walkway.translate(0.3, -0.389, 2), 0xb9a1ff));
  attachBatch(ctx, caps, new MeshStandardMaterial({ vertexColors: true, roughness: 0.66 }));
  attachBatch(ctx, glow, glowMaterial());
  attachMotes(ctx, 148, 73, 0xf6bbff, 23, 12.5);
}

/** Landmarks keep their static silhouettes visible; world culling controls their moving details. */
export function populateFantasyVista(kind: FantasyVistaKind, ctx: VistaContext): void {
  switch (kind) {
    case 'aurora_palace':
      buildAuroraPalace(ctx);
      break;
    case 'skywater_isles':
      buildSkywaterIsles(ctx);
      break;
    case 'moonlit_mushrooms':
      buildMoonlitMushrooms(ctx);
      break;
  }
}
