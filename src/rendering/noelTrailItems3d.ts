import {
  BoxGeometry,
  Color,
  CurvePath,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  LineCurve3,
  Mesh,
  MeshStandardMaterial,
  QuadraticBezierCurve3,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';

function buildCandyCane(): Group {
  const path = new CurvePath<Vector3>();
  const bottom = new Vector3(-0.36, -0.98, 0);
  const shoulder = new Vector3(-0.36, 0.49, 0);
  const top = new Vector3(0.06, 0.94, 0);
  const rim = new Vector3(0.49, 0.49, 0);
  const tip = new Vector3(0.46, 0.27, 0);
  path.add(new LineCurve3(bottom, shoulder));
  path.add(new QuadraticBezierCurve3(shoulder, new Vector3(-0.36, 0.94, 0), top));
  path.add(new QuadraticBezierCurve3(top, new Vector3(0.59, 0.94, 0), rim));
  path.add(new LineCurve3(rim, tip));

  const radius = 0.145;
  const geometry = new TubeGeometry(path, 88, radius, 12);
  const uv = geometry.attributes.uv!;
  const cream = new Color(0xfff2db);
  const red = new Color(0xf52239);
  const stripe = new Color();
  const stripeAt = (u: number, v: number): Color => {
    const wave = Math.cos((u * 6.5 + v) * 2 * Math.PI);
    return stripe.copy(cream).lerp(red, Math.max(0, Math.min(1, (wave + 0.06) * 7)));
  };
  const colors = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) stripeAt(uv.getX(i), uv.getY(i)).toArray(colors, i * 3);
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));

  const group = new Group();
  group.add(
    new Mesh(
      geometry,
      new MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.28,
        emissive: 0xffc6b9,
        emissiveIntensity: 0.18,
      }),
    ),
  );
  const capGeometry = new SphereGeometry(radius, 12, 8);
  for (const [point, color] of [
    [bottom, cream],
    [tip, red],
  ] as const) {
    const cap = new Mesh(
      capGeometry,
      new MeshStandardMaterial({
        color,
        roughness: 0.28,
        emissive: color,
        emissiveIntensity: 0.13,
      }),
    );
    cap.position.copy(point);
    group.add(cap);
  }
  group.rotation.z = -0.28;
  group.scale.setScalar(1.17);
  return group;
}

function buildBell(): Group {
  const shell = new LatheGeometry(
    [
      new Vector2(0.06, -0.36),
      new Vector2(0.67, -0.51),
      new Vector2(0.76, -0.49),
      new Vector2(0.76, -0.4),
      new Vector2(0.66, -0.33),
      new Vector2(0.52, -0.2),
      new Vector2(0.44, 0.04),
      new Vector2(0.41, 0.29),
      new Vector2(0.33, 0.48),
      new Vector2(0.19, 0.56),
      new Vector2(0, 0.57),
    ],
    32,
  );
  const gold = new MeshStandardMaterial({
    color: 0xffb834,
    emissive: 0xb24e04,
    emissiveIntensity: 0.23,
    metalness: 0.48,
    roughness: 0.23,
  });
  const rim = new MeshStandardMaterial({
    color: 0xffe88b,
    emissive: 0xfcbf45,
    emissiveIntensity: 0.28,
    metalness: 0.25,
    roughness: 0.23,
  });
  const group = new Group();
  group.add(new Mesh(shell, gold));
  const lip = new Mesh(new TorusGeometry(0.72, 0.057, 8, 28), rim);
  lip.rotation.x = Math.PI / 2;
  lip.position.y = -0.46;
  const handle = new Mesh(new TorusGeometry(0.19, 0.055, 8, 16), rim);
  handle.position.y = 0.69;
  const clapper = new Mesh(new SphereGeometry(0.16, 12, 8), rim);
  clapper.position.y = -0.55;
  group.add(lip, handle, clapper);
  group.rotation.z = 0.22;
  group.scale.setScalar(1.3);
  return group;
}

function buildGiftBox(): Group {
  const paper = new MeshStandardMaterial({
    color: 0xde264c,
    emissive: 0x8a0827,
    emissiveIntensity: 0.29,
    roughness: 0.43,
  });
  const ribbon = new MeshStandardMaterial({
    color: 0xffd762,
    emissive: 0xc9750d,
    emissiveIntensity: 0.25,
    roughness: 0.29,
    metalness: 0.23,
  });
  const group = new Group();
  const box = new Mesh(new BoxGeometry(1.38, 1.19, 1.2), paper);
  box.position.y = -0.18;
  const lid = new Mesh(new BoxGeometry(1.51, 0.28, 1.33), paper);
  lid.position.y = 0.39;
  const xRibbon = new Mesh(new BoxGeometry(1.525, 1.312, 0.28), ribbon);
  xRibbon.position.y = -0.122;
  const zRibbon = new Mesh(new BoxGeometry(0.28, 1.312, 1.345), ribbon);
  zRibbon.position.y = -0.122;
  group.add(box, lid, xRibbon, zRibbon);

  const loopGeometry = new TorusGeometry(0.235, 0.062, 8, 20);
  for (const side of [-1, 1]) {
    const loop = new Mesh(loopGeometry, ribbon);
    loop.scale.set(1.27, 0.79, 0.85);
    loop.position.set(side * 0.23, 0.714, 0);
    loop.rotation.z = side * 0.45;
    group.add(loop);
  }
  const knot = new Mesh(new SphereGeometry(0.126, 10, 8), ribbon);
  knot.position.y = 0.62;
  group.add(knot);
  group.rotation.set(-0.18, -0.37, 0.11);
  group.scale.setScalar(1.24);
  return group;
}

export function buildNoelTrailItems(): Record<'candy_cane' | 'bell' | 'gift_box', Group> {
  return { candy_cane: buildCandyCane(), bell: buildBell(), gift_box: buildGiftBox() };
}
