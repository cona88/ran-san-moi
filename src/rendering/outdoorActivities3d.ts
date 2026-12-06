import {
  BoxGeometry,
  CapsuleGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  OctahedronGeometry,
  RingGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type Material,
  type Vector3,
} from 'three';
import { CASTLE_ROYAL_SETS } from '../core/castleInterior';
import type {
  GameEvent,
  GameState,
  OutdoorActivityId,
  OutdoorActivitySite,
  ShelterKind,
  Vec2,
} from '../core/types';

const GROUND_Y = -0.39;
const WATER_Y = -0.16;
const VISIBILITY_RANGE_SQ = 72 ** 2;
const PLAYGROUND_VISIBILITY_RANGE_SQ = 98 ** 2;
const FOAM_COUNT = 18;
const SPRAY_COUNT = 48;
const TAU = Math.PI * 2;

function matte(color: number, emissiveIntensity = 0.13): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, emissive: color, emissiveIntensity, roughness: 0.5 });
}

function glow(color: number, opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color,
    opacity,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
  });
}

function part(
  parent: Group,
  geometry: BufferGeometry,
  material: Material,
  x = 0,
  y = 0,
  z = 0,
): Mesh {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function waterActivity(id: OutdoorActivityId): boolean {
  return id === 'swim' || id === 'surf';
}

function floorFor(id: OutdoorActivityId): number {
  return waterActivity(id) ? WATER_Y : GROUND_Y;
}

function distanceSquared(a: Vec2, b: Vec2): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

function buildSkiGear(): Group {
  const root = new Group();
  const red = matte(0xe72f58);
  const silver = matte(0xe1f5ff, 0.22);
  const blade = new CapsuleGeometry(0.13, 2.35, 4, 12).rotateX(Math.PI / 2).scale(1, 0.45, 1);
  const nose = new SphereGeometry(1, 10, 8).scale(0.13, 0.07, 0.34).rotateX(0.29);
  const binding = new BoxGeometry(0.23, 0.09, 0.56);
  for (const side of [-1, 1]) {
    const x = side * 0.46;
    part(root, blade, red, x, 0, -0.16);
    part(root, nose, red, x, 0.062, 1.08);
    part(root, binding, silver, x, 0.068, 0.08);
  }
  return root;
}

function buildSurfGear(): Group {
  const root = new Group();
  const deck = new SphereGeometry(1, 22, 12).scale(0.68, 0.105, 1.62);
  part(root, deck, matte(0xf7a84c), 0, 0, -0.12);
  const rail = part(root, deck, matte(0xf16465), 0, -0.043, -0.12);
  rail.scale.set(1.035, 0.62, 1.035);
  const grip = new CapsuleGeometry(0.14, 1.55, 5, 12).rotateX(Math.PI / 2).scale(1, 0.18, 1);
  part(root, grip, matte(0xfff7d1), 0, 0.096, -0.21);
  const fin = new ConeGeometry(0.27, 0.39, 3).rotateX(Math.PI).scale(0.33, 1, 1);
  part(root, fin, matte(0x35b8c4), 0, -0.21, -0.89);
  return root;
}

interface BuiltKartRig {
  readonly root: Group;
  readonly wheels: readonly Group[];
  readonly steeringWheel: Group;
  readonly wingL?: Group;
  readonly wingR?: Group;
}

function buildKartWheel(tireMat: Material, rimMat: Material, hubMat: Material): Group {
  const wheel = new Group();
  const tire = new CylinderGeometry(0.42, 0.42, 0.28, 18).rotateZ(Math.PI / 2);
  const rim = new CylinderGeometry(0.26, 0.26, 0.3, 14).rotateZ(Math.PI / 2);
  const hub = new SphereGeometry(0.13, 10, 8);
  part(wheel, tire, tireMat);
  part(wheel, rim, rimMat);
  part(wheel, hub, hubMat, 0.13, 0, 0);
  part(wheel, hub, hubMat, -0.13, 0, 0);
  return wheel;
}

function buildChickenKart(): BuiltKartRig {
  const root = new Group();
  const yellow = matte(0xffd23f, 0.19);
  const cream = matte(0xfff8de, 0.22);
  const combRed = matte(0xff4268, 0.24);
  const beakOrange = matte(0xff922b, 0.22);
  const pinkSeat = matte(0xff7eb6, 0.2);
  const gold = matte(0xffe066, 0.28);
  const darkEye = matte(0x231934, 0.05);
  const tireMat = matte(0x362c47, 0.06);

  // Plump golden chicken body tub
  const bodyGeo = new SphereGeometry(1, 22, 16).scale(1.12, 0.62, 1.78);
  part(root, bodyGeo, yellow, 0, 0.72, 0.12);
  const bellyGeo = new SphereGeometry(1, 18, 12).scale(0.98, 0.42, 1.56);
  part(root, bellyGeo, cream, 0, 0.56, 0.16);
  const rimBand = new TorusGeometry(1.06, 0.085, 8, 32).rotateX(Math.PI / 2).scale(0.95, 1.38, 1);
  part(root, rimBand, pinkSeat, 0, 0.96, -0.02);

  // Cozy royal cockpit seat & backrest
  part(root, new BoxGeometry(1.12, 0.2, 0.92), pinkSeat, 0, 0.64, -0.06);
  const backrest = part(
    root,
    new CapsuleGeometry(0.48, 0.44, 6, 12).rotateZ(Math.PI / 2),
    pinkSeat,
    0,
    1.18,
    -0.62,
  );
  backrest.scale.set(1, 1.05, 0.42);
  part(root, new SphereGeometry(0.18, 10, 8), gold, 0, 1.62, -0.64);

  // Cute Chicken Head Hood at the front (+Z)
  const head = new Group();
  head.position.set(0, 1.34, 1.58);
  part(head, new SphereGeometry(0.68, 18, 14).scale(1.04, 0.96, 0.98), yellow);
  // 3-lobed red comb (mào gà)
  part(head, new SphereGeometry(0.21, 10, 8).scale(0.62, 1.25, 0.95), combRed, 0, 0.68, 0.16);
  part(head, new SphereGeometry(0.24, 10, 8).scale(0.62, 1.38, 1.0), combRed, 0, 0.74, -0.08);
  part(head, new SphereGeometry(0.18, 10, 8).scale(0.58, 1.1, 0.9), combRed, 0, 0.63, -0.31);
  // Orange beak + red wattle
  part(head, new ConeGeometry(0.24, 0.46, 12).rotateX(Math.PI / 2), beakOrange, 0, -0.02, 0.76);
  part(
    head,
    new ConeGeometry(0.18, 0.32, 10).rotateX(Math.PI / 2 + 0.18),
    beakOrange,
    0,
    -0.14,
    0.66,
  );
  part(head, new SphereGeometry(0.12, 8, 7).scale(0.75, 1.25, 0.75), combRed, -0.09, -0.32, 0.56);
  part(head, new SphereGeometry(0.12, 8, 7).scale(0.75, 1.25, 0.75), combRed, 0.09, -0.32, 0.56);
  // Glossy eyes & rosy cheeks
  for (const side of [-1, 1]) {
    part(head, new SphereGeometry(0.115, 10, 8), darkEye, side * 0.44, 0.14, 0.48);
    part(head, new SphereGeometry(0.042, 8, 6), cream, side * 0.47, 0.18, 0.57);
    part(
      head,
      new SphereGeometry(0.13, 10, 8).scale(1.1, 0.72, 0.45),
      pinkSeat,
      side * 0.52,
      -0.05,
      0.46,
    );
  }
  root.add(head);

  // Flapping side wings
  const wingGeo = new SphereGeometry(1, 14, 10).scale(0.18, 0.42, 0.74);
  const wingTipGeo = new SphereGeometry(1, 10, 8).scale(0.13, 0.28, 0.48);
  const wingL = new Group();
  wingL.position.set(1.06, 0.92, 0.18);
  part(wingL, wingGeo, yellow, 0.1, 0, -0.08);
  part(wingL, wingTipGeo, cream, 0.16, -0.06, -0.44);
  const wingR = new Group();
  wingR.position.set(-1.06, 0.92, 0.18);
  part(wingR, wingGeo, yellow, -0.1, 0, -0.08);
  part(wingR, wingTipGeo, cream, -0.16, -0.06, -0.44);
  root.add(wingL, wingR);

  // Fluffy upturned tail feathers at the back (-Z)
  for (const [ox, oy, rotZ] of [
    [0, 1.26, 0],
    [-0.28, 1.18, 0.34],
    [0.28, 1.18, -0.34],
  ] as const) {
    const feather = part(
      root,
      new SphereGeometry(1, 10, 8).scale(0.18, 0.46, 0.24),
      ox === 0 ? gold : cream,
      ox,
      oy,
      -1.58,
    );
    feather.rotation.set(-0.48, 0, rotZ);
  }

  // Steering column & wheel right at the Princess's hands
  const column = part(root, new CylinderGeometry(0.055, 0.07, 0.68, 8), gold, 0, 1.14, 0.92);
  column.rotation.x = -0.45;
  const steeringWheel = new Group();
  steeringWheel.position.set(0, 1.38, 0.76);
  steeringWheel.rotation.x = 0.52;
  part(steeringWheel, new TorusGeometry(0.28, 0.045, 8, 22), pinkSeat);
  part(steeringWheel, new CylinderGeometry(0.08, 0.08, 0.05, 10).rotateX(Math.PI / 2), gold);
  root.add(steeringWheel);

  // 4 chubby spinning wheels
  const wheels: Group[] = [];
  for (const [wx, wz] of [
    [-1.08, 1.06],
    [1.08, 1.06],
    [-1.12, -0.92],
    [1.12, -0.92],
  ] as const) {
    const w = buildKartWheel(tireMat, cream, gold);
    w.position.set(wx, 0.42, wz);
    root.add(w);
    wheels.push(w);
  }

  return { root, wheels, steeringWheel, wingL, wingR };
}

function buildRoyalKart(): BuiltKartRig {
  const root = new Group();
  const rose = matte(0xff6fae, 0.2);
  const pearl = matte(0xfff5fa, 0.24);
  const gold = matte(0xffd966, 0.28);
  const aquaGlass = glow(0xb8f7ff, 0.52);
  const tireMat = matte(0x352946, 0.06);

  // Sleek fairytale convertible roadster chassis
  part(
    root,
    new CapsuleGeometry(0.62, 1.95, 8, 16).rotateX(Math.PI / 2).scale(1.58, 0.56, 1),
    rose,
    0,
    0.66,
    0.14,
  );
  part(
    root,
    new CapsuleGeometry(0.52, 1.72, 6, 14).rotateX(Math.PI / 2).scale(1.42, 0.36, 1),
    pearl,
    0,
    0.84,
    0.18,
  );
  // Gold front bumper & blossom hood crest
  part(
    root,
    new TorusGeometry(0.74, 0.075, 7, 24, Math.PI).rotateX(Math.PI / 2),
    gold,
    0,
    0.56,
    1.46,
  );
  part(root, new OctahedronGeometry(0.24), gold, 0, 1.05, 1.56);
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5;
    const petal = part(
      root,
      new SphereGeometry(1, 10, 8).scale(0.16, 0.06, 0.28),
      pearl,
      Math.cos(a) * 0.28,
      1.01,
      1.56 + Math.sin(a) * 0.28,
    );
    petal.rotation.y = -a;
  }
  // Crystal windshield & quilted seat
  const shield = part(root, new BoxGeometry(1.34, 0.42, 0.06), aquaGlass, 0, 1.18, 1.04);
  shield.rotation.x = -0.42;
  part(root, new BoxGeometry(1.14, 0.2, 0.92), pearl, 0, 0.64, -0.06);
  const backrest = part(
    root,
    new CapsuleGeometry(0.48, 0.46, 6, 12).rotateZ(Math.PI / 2),
    gold,
    0,
    1.18,
    -0.64,
  );
  backrest.scale.set(1, 1.04, 0.4);
  // Rear ribbon spoiler
  for (const side of [-1, 1]) {
    part(root, new CylinderGeometry(0.05, 0.06, 0.52, 8), gold, side * 0.58, 1.12, -1.42);
  }
  part(root, new BoxGeometry(1.56, 0.1, 0.38), rose, 0, 1.38, -1.46);

  const column = part(root, new CylinderGeometry(0.055, 0.07, 0.66, 8), gold, 0, 1.14, 0.9);
  column.rotation.x = -0.45;
  const steeringWheel = new Group();
  steeringWheel.position.set(0, 1.38, 0.75);
  steeringWheel.rotation.x = 0.52;
  part(steeringWheel, new TorusGeometry(0.28, 0.045, 8, 22), gold);
  part(steeringWheel, new SphereGeometry(0.09, 10, 8), rose);
  root.add(steeringWheel);

  const wheels: Group[] = [];
  for (const [wx, wz] of [
    [-1.08, 1.08],
    [1.08, 1.08],
    [-1.12, -0.94],
    [1.12, -0.94],
  ] as const) {
    const w = buildKartWheel(tireMat, pearl, rose);
    w.position.set(wx, 0.42, wz);
    root.add(w);
    wheels.push(w);
  }

  return { root, wheels, steeringWheel };
}

function buildMarkerProp(
  site: OutdoorActivitySite,
  radius: number,
  start: boolean,
  checkpointIndex = 0,
): Group {
  const prop = new Group();
  const color = matte(site.colorHex, 0.26);
  const pearl = matte(0xfff6ec, 0.27);
  const gold = matte(0xffdc6b, 0.3);
  const tone = new Color(site.colorHex).multiplyScalar(0.44).getHex();
  const styleKind: ShelterKind =
    site.checkpointStyles?.[checkpointIndex] ?? site.checkpointStyles?.[0] ?? 'princess';
  const royalSet = CASTLE_ROYAL_SETS[styleKind];
  switch (site.id) {
    case 'ski': {
      const rod = new CylinderGeometry(0.075, 0.11, 2.75, 8);
      const flag = new BoxGeometry(0.98, 0.69, 0.11);
      const cap = new SphereGeometry(0.14, 9, 7);
      for (const side of [-1, 1]) {
        const x = side * radius * 0.72;
        part(prop, rod, pearl, x, 1.38);
        const pennant = part(prop, flag, color, x + side * 0.39, 2.24, 0);
        pennant.rotation.y = side * 0.26;
        part(prop, cap, color, x, 2.79);
      }
      break;
    }
    case 'surf': {
      const float = new SphereGeometry(1, 16, 10).scale(0.54, 0.88, 0.54);
      const stripe = new TorusGeometry(0.49, 0.1, 6, 20).rotateX(Math.PI / 2);
      for (const side of [-1, 1]) {
        const x = side * radius * 0.7;
        part(prop, float, color, x, 0.58);
        part(prop, stripe, pearl, x, 0.58);
        part(prop, new CylinderGeometry(0.038, 0.052, 1.29, 8), pearl, x, 1.54);
        part(prop, new BoxGeometry(0.58, 0.41, 0.075), color, x + side * 0.26, 2.03);
      }
      break;
    }
    case 'swim': {
      const span = Math.max(1.35, radius * 0.49);
      part(prop, new TorusGeometry(span, 0.14, 8, 38), color, 0, span * 0.77);
      const beads = new SphereGeometry(0.22, 8, 6);
      for (let j = 0; j < 10; j++) {
        const angle = (j * TAU) / 10;
        part(prop, beads, pearl, Math.cos(angle) * span, Math.sin(angle) * span + span * 0.77);
      }
      break;
    }
    case 'snow_play': {
      const snow = matte(0xf1fbff);
      const drift = new SphereGeometry(1, 13, 9);
      part(prop, drift, snow, 0, 0.22).scale.set(1.46, 0.61, 0.98);
      part(prop, drift, pearl, -1.02, 0.14, 0.24).scale.set(0.79, 0.42, 0.71);
      part(prop, drift, snow, 0.88, 0.17, -0.16).scale.set(0.86, 0.49, 0.71);
      part(prop, new OctahedronGeometry(0.28), color, 0, 1.05);
      break;
    }
    case 'royal': {
      const bellGeo = new LatheGeometry(
        [
          [0.74, 0],
          [0.78, 0.1],
          [0.65, 0.23],
          [0.51, 0.47],
          [0.42, 0.72],
          [0.29, 0.94],
          [0.055, 1.0],
        ].map(([x, y]) => new Vector2(x, y)),
        22,
      );
      part(prop, bellGeo, color, 0, 1.03);
      part(prop, new SphereGeometry(0.19, 10, 7), color, 0, 0.93);
      part(prop, new TorusGeometry(0.2, 0.065, 6, 18), pearl, 0, 2.17);
      part(prop, new CylinderGeometry(0.67, 0.81, 0.38, 14), matte(tone), 0, 0.18);
      break;
    }
    case 'mushroom': {
      part(prop, new CylinderGeometry(0.42, 0.63, 1.28, 13), pearl, 0, 0.63);
      const cap = new SphereGeometry(1, 18, 9, 0, TAU, 0, Math.PI * 0.54);
      part(prop, cap, color, 0, 1.19).scale.set(1.55, 0.73, 1.55);
      const spot = new SphereGeometry(1, 8, 6);
      part(prop, spot, pearl, -0.42, 1.87, 0.16).scale.set(0.2, 0.042, 0.17);
      part(prop, spot, pearl, 0.23, 1.71, 0.83).scale.set(0.29, 0.07, 0.22);
      part(prop, spot, pearl, 0.79, 1.75, 0.16).scale.set(0.24, 0.058, 0.15);
      break;
    }
    case 'crystal': {
      const shard = new OctahedronGeometry(0.7);
      part(prop, shard, color, 0, 1.09).scale.set(1.12, 1.67, 1.1);
      for (const side of [-1, 1]) {
        const sprout = part(prop, shard, pearl, side * 0.65, 0.45, 0.19);
        sprout.scale.set(0.61, 0.73, 0.55);
        sprout.rotation.z = -side * 0.43;
      }
      break;
    }
    case 'blossom': {
      const petal = new SphereGeometry(1, 13, 8).scale(0.33, 0.59, 0.18);
      for (let j = 0; j < 5; j++) {
        const angle = (j * TAU) / 5;
        part(prop, petal, color, Math.sin(angle) * 0.6, 1.55 + Math.cos(angle) * 0.6).rotation.z =
          -angle;
      }
      part(prop, new SphereGeometry(0.25, 11, 8), pearl, 0, 1.55, 0.16);
      part(prop, new CylinderGeometry(0.078, 0.11, 1.3, 8), matte(0x68ac78), 0, 0.64);
      break;
    }
    case 'fairy': {
      const lantern = new OctahedronGeometry(0.72);
      part(prop, lantern, color, 0, 1.63).scale.set(0.84, 1.03, 0.84);
      part(prop, new TorusGeometry(0.67, 0.035, 5, 19).rotateX(Math.PI / 2), pearl, 0, 1.65);
      part(prop, new CylinderGeometry(0.15, 0.35, 0.59, 8), matte(tone), 0, 0.29);
      for (let j = 0; j < 3; j++) {
        const angle = (j * TAU) / 3;
        part(
          prop,
          new OctahedronGeometry(0.17),
          pearl,
          Math.cos(angle) * 0.92,
          1.55 + j * 0.22,
          Math.sin(angle) * 0.92,
        );
      }
      break;
    }
    case 'candy':
    case 'starlight': {
      const span = radius * 0.64;
      const arch = new TorusGeometry(span, 0.22, 8, 32, Math.PI);
      part(prop, arch, color, 0, 0.77);
      for (const side of [-1, 1]) {
        part(prop, new CylinderGeometry(0.21, 0.28, 0.79, 10), pearl, side * span, 0.39);
      }
      const accent =
        site.id === 'candy' ? new SphereGeometry(0.235, 8, 6) : new OctahedronGeometry(0.3);
      for (let j = 1; j < 8; j++) {
        const angle = (j * Math.PI) / 8;
        part(prop, accent, pearl, Math.cos(angle) * span, 0.77 + Math.sin(angle) * span);
      }
      break;
    }
    case 'chicken_kart': {
      const span = Math.max(2.3, radius * 0.62);
      const combRed = matte(0xff4268, 0.26);
      const chickYellow = matte(0xffd447, 0.24);
      const beakMat = matte(0xff922b, 0.24);
      if (start) {
        part(prop, new TorusGeometry(span, 0.22, 8, 32, Math.PI), chickYellow, 0, 0.9);
        for (const side of [-1, 1]) {
          part(prop, new CylinderGeometry(0.24, 0.3, 1.0, 12), pearl, side * span, 0.5);
          part(
            prop,
            new TorusGeometry(0.28, 0.06, 6, 16).rotateX(Math.PI / 2),
            combRed,
            side * span,
            0.92,
          );
        }
        // Cute golden chick mascot perched atop the starting arch!
        part(prop, new SphereGeometry(0.55, 14, 12), chickYellow, 0, span + 1.25);
        part(prop, new SphereGeometry(0.18, 8, 8).scale(0.65, 1.3, 1), combRed, 0, span + 1.84);
        part(
          prop,
          new ConeGeometry(0.18, 0.36, 10).rotateX(Math.PI / 2),
          beakMat,
          0,
          span + 1.22,
          0.58,
        );
        const parked = buildChickenKart().root;
        parked.scale.setScalar(0.76);
        parked.position.set(0, 0.02, 0);
        parked.rotation.y = 0.35;
        prop.add(parked);
      } else {
        const pole = new CylinderGeometry(0.09, 0.12, 2.85, 10);
        const banner = new BoxGeometry(1.05, 0.68, 0.1);
        for (const side of [-1, 1]) {
          const x = side * span;
          part(prop, pole, pearl, x, 1.42);
          const flag = part(prop, banner, side < 0 ? chickYellow : combRed, x + side * 0.44, 2.26);
          flag.rotation.y = side * 0.22;
          part(prop, new SphereGeometry(0.26, 12, 10), chickYellow, x, 2.98);
          part(prop, new SphereGeometry(0.1, 8, 6).scale(0.6, 1.2, 0.9), combRed, x, 3.26);
          part(prop, new ConeGeometry(0.09, 0.2, 8).rotateX(Math.PI / 2), beakMat, x, 2.96, 0.27);
        }
      }
      break;
    }
    case 'royal_kart': {
      const span = Math.max(2.3, radius * 0.62);
      const rose = matte(0xff6fae, 0.26);
      part(prop, new TorusGeometry(span, 0.21, 8, 34, Math.PI), rose, 0, 0.88);
      for (const side of [-1, 1]) {
        part(prop, new CylinderGeometry(0.23, 0.3, 0.96, 12), pearl, side * span, 0.48);
        part(prop, new OctahedronGeometry(0.26), gold, side * span, 1.05);
      }
      for (let j = 1; j < 8; j++) {
        const angle = (j * Math.PI) / 8;
        part(
          prop,
          new SphereGeometry(0.2, 10, 8),
          j % 2 === 0 ? pearl : gold,
          Math.cos(angle) * span,
          0.88 + Math.sin(angle) * span,
        );
      }
      if (start) {
        const parked = buildRoyalKart().root;
        parked.scale.setScalar(0.76);
        parked.position.set(0, 0.02, 0);
        parked.rotation.y = -0.3;
        prop.add(parked);
      }
      break;
    }
    case 'meadow_makeup': {
      const crownMat = matte(royalSet.crownHex, 0.3);
      const lipMat = matte(royalSet.lipHex, 0.28);
      const blushMat = matte(royalSet.blushHex, 0.26);
      const mirrorGlass = glow(0xdff9ff, 0.72);
      // Vanity podium & scalloped dressing table
      part(prop, new CylinderGeometry(1.75, 1.98, 0.24, 24), pearl, 0, 0.12);
      part(prop, new CylinderGeometry(1.18, 1.05, 0.18, 20), blushMat, 0, 1.08, -0.35);
      part(prop, new CylinderGeometry(0.18, 0.32, 0.92, 12), gold, 0, 0.56, -0.35);
      // Gilded oval magic mirror with glowing vanity bulbs
      const mirrorFrame = part(prop, new TorusGeometry(0.86, 0.1, 8, 28), gold, 0, 2.15, -0.45);
      mirrorFrame.scale.set(0.88, 1.16, 1);
      const glass = part(prop, new CircleGeometry(0.82, 24), mirrorGlass, 0, 2.15, -0.44);
      glass.scale.set(0.86, 1.14, 1);
      for (let j = 0; j < 8; j++) {
        const a = (j * TAU) / 8;
        part(
          prop,
          new SphereGeometry(0.085, 8, 6),
          pearl,
          Math.cos(a) * 0.78,
          2.15 + Math.sin(a) * 1.02,
          -0.37,
        );
      }
      // Crown topper on mirror
      part(prop, new OctahedronGeometry(0.24), crownMat, 0, 3.32, -0.44);
      // Giant cute 3D Lipstick on the right + Blush Compact on the left
      part(prop, new CylinderGeometry(0.24, 0.26, 0.68, 14), gold, 1.05, 0.56, 0.28);
      const tip = part(prop, new CylinderGeometry(0.18, 0.21, 0.52, 14), lipMat, 1.05, 1.1, 0.28);
      tip.rotation.z = -0.18;
      part(prop, new CylinderGeometry(0.42, 0.44, 0.14, 16), gold, -1.02, 0.3, 0.34);
      part(prop, new CylinderGeometry(0.34, 0.34, 0.06, 16), blushMat, -1.02, 0.39, 0.34);
      part(prop, new SphereGeometry(0.18, 10, 8).scale(1, 0.55, 1), pearl, -0.88, 0.48, 0.42);
      break;
    }
    case 'dress_up': {
      const gownPrimary = matte(royalSet.gownPrimaryHex, 0.24);
      const gownSecondary = matte(royalSet.gownSecondaryHex, 0.24);
      const gownTrim = matte(royalSet.gownGoldHex, 0.32);
      // Boutique circular runway podium & floral arch
      part(prop, new CylinderGeometry(1.78, 2.02, 0.26, 26), pearl, 0, 0.13);
      part(prop, new TorusGeometry(1.72, 0.065, 6, 28).rotateX(Math.PI / 2), gownTrim, 0, 0.27);
      part(prop, new TorusGeometry(1.65, 0.09, 8, 28, Math.PI), gownSecondary, 0, 1.15, -0.38);
      // 3D Sculpted Royal Ballgown on Gold Mannequin Stand
      part(prop, new CylinderGeometry(0.07, 0.1, 2.1, 10), gownTrim, 0, 1.25);
      const skirtGeo = new LatheGeometry(
        [
          new Vector2(0.96, 0),
          new Vector2(0.86, 0.28),
          new Vector2(0.62, 0.78),
          new Vector2(0.32, 1.24),
          new Vector2(0.22, 1.42),
        ],
        24,
      );
      part(prop, skirtGeo, gownPrimary, 0, 0.38);
      part(prop, new TorusGeometry(0.92, 0.07, 6, 24).rotateX(Math.PI / 2), gownTrim, 0, 0.42);
      part(prop, new CylinderGeometry(0.25, 0.21, 0.54, 14), gownSecondary, 0, 2.02);
      for (const side of [-1, 1]) {
        part(prop, new SphereGeometry(0.18, 10, 8), gownPrimary, side * 0.31, 2.18);
      }
      // Crown above mannequin
      part(prop, new TorusGeometry(0.22, 0.045, 6, 16).rotateX(Math.PI / 2), gownTrim, 0, 2.58);
      part(prop, new OctahedronGeometry(0.16), gownPrimary, 0, 2.74);
      break;
    }
    case 'fashion_runway': {
      const gownPrimary = matte(royalSet.gownPrimaryHex, 0.28);
      const crownMat = matte(royalSet.crownHex, 0.32);
      const span = Math.max(2.1, radius * 0.54);
      // Velvet pink-and-gold spotlight medallion + starlight runway arch
      part(prop, new CylinderGeometry(1.85, 2.05, 0.2, 28), gownPrimary, 0, 0.1);
      part(prop, new CylinderGeometry(1.42, 1.45, 0.06, 24), pearl, 0, 0.22);
      part(prop, new TorusGeometry(span, 0.14, 8, 32, Math.PI), crownMat, 0, 0.92);
      for (const side of [-1, 1]) {
        part(prop, new CylinderGeometry(0.18, 0.24, 0.96, 12), pearl, side * span, 0.48);
        part(prop, new OctahedronGeometry(0.28), gownPrimary, side * span, 1.18);
      }
      part(prop, new OctahedronGeometry(0.36), crownMat, 0, span + 1.05);
      for (let j = 1; j < 6; j++) {
        const a = (j * Math.PI) / 6;
        part(
          prop,
          new OctahedronGeometry(0.18),
          j % 2 === 0 ? pearl : gownPrimary,
          Math.cos(a) * span,
          0.92 + Math.sin(a) * span,
        );
      }
      break;
    }
  }
  if (start && !site.princessPlayground) prop.scale.multiplyScalar(0.88);
  return prop;
}

function makeStartBadge(site: OutdoorActivitySite): Group {
  const badge = new Group();
  const ink = matte(0x224158);
  const pale = matte(0xf8fdff, 0.28);
  const accent = matte(site.colorHex, 0.25);
  part(badge, new BoxGeometry(1.5, 0.86, 0.15), ink);
  part(badge, new BoxGeometry(1.33, 0.71, 0.075), accent, 0, 0, 0.08);
  part(badge, new ConeGeometry(0.28, 0.42, 3).rotateZ(-Math.PI / 2), pale, 0.08, 0, 0.16);
  part(badge, new BoxGeometry(0.09, 0.44, 0.04), pale, -0.37, 0, 0.15);
  return badge;
}

interface Marker {
  readonly root: Group;
  readonly ring: Mesh<RingGeometry, MeshBasicMaterial>;
  readonly pulse: Mesh<RingGeometry, MeshBasicMaterial>;
  readonly badge?: Group;
}

interface SiteVisual {
  readonly start: Marker;
  readonly gates: readonly Marker[];
  readonly directions: Group;
}

export class OutdoorActivities3DView {
  private readonly root = new Group();
  private readonly sitesRoot = new Group();
  private readonly sites = new Map<OutdoorActivityId, SiteVisual>();
  private siteSpecs: readonly OutdoorActivitySite[] | null = null;
  private readonly skis = buildSkiGear();
  private readonly surfboard = buildSurfGear();
  private readonly chickenKart = buildChickenKart();
  private readonly royalKart = buildRoyalKart();
  private readonly rings = [
    new Mesh(new RingGeometry(0.89, 1, 30).rotateX(-Math.PI / 2), glow(0xffffff, 0.44)),
    new Mesh(new RingGeometry(0.92, 1, 30).rotateX(-Math.PI / 2), glow(0xb9fbff, 0.39)),
  ];
  private readonly foam = new InstancedMesh(
    new SphereGeometry(1, 7, 5),
    glow(0xf5ffff, 0.58),
    FOAM_COUNT,
  );
  private readonly spray = new InstancedMesh(
    new SphereGeometry(1, 8, 6),
    glow(0xf2fbff, 0.86),
    SPRAY_COUNT,
  );
  private readonly scratch = new Object3D();
  private burstTime = 0;
  private burstX = 0;
  private burstZ = 0;
  private burstId: OutdoorActivityId | null = null;

  constructor(parent: Object3D) {
    this.root.name = 'outdoor-activities';
    this.root.visible = false;
    for (const particles of [this.foam, this.spray]) {
      particles.frustumCulled = false;
      particles.instanceMatrix.setUsage(DynamicDrawUsage);
      particles.visible = false;
    }
    this.root.add(
      this.sitesRoot,
      this.skis,
      this.surfboard,
      this.chickenKart.root,
      this.royalKart.root,
      ...this.rings,
      this.foam,
      this.spray,
    );
    parent.add(this.root);
  }

  onEvent(event: GameEvent, state: GameState): void {
    const id = event.outdoorActivityId;
    if (!id || !event.cell) return;
    if (event.kind === 'outdoor_timeout') {
      this.burstId = null;
      return;
    }
    if (
      event.kind !== 'outdoor_action' &&
      event.kind !== 'outdoor_complete' &&
      !(
        event.kind === 'outdoor_progress' &&
        (id === 'surf' ||
          id === 'ski' ||
          id === 'chicken_kart' ||
          id === 'royal_kart' ||
          id === 'meadow_makeup' ||
          id === 'dress_up' ||
          id === 'fashion_runway')
      )
    )
      return;
    this.burstId = id;
    this.burstX = event.cell.x;
    this.burstZ = event.cell.z;
    this.burstTime = 0;
    const tint = state.outdoorActivities.sites.find((site) => site.id === id)?.colorHex ?? 0xe7fbff;
    this.spray.material.color.setHex(id === 'snow_play' || id === 'ski' ? 0xf2fbff : tint);
  }

  draw(
    elapsed: number,
    delta: number,
    state: GameState,
    player: Vector3,
    fairyCenterY?: number,
    rideAnchor?: { pos: Vector3; yaw: number; yawVel: number },
  ): void {
    this.root.visible =
      state.castleInterior === null && (state.phase === 'playing' || state.phase === 'paused');
    if (!this.root.visible) return;
    const { sites, active } = state.outdoorActivities;
    if (sites !== this.siteSpecs) this.rebuild(sites);
    const dt = state.phase === 'playing' ? Math.min(Math.max(delta, 0), 0.06) : 0;
    for (const spec of sites) {
      const visuals = this.sites.get(spec.id)!;
      const current = active?.siteId === spec.id ? active.nextCheckpointIndex : -1;
      const isPlayground = Boolean(spec.princessPlayground);
      const visRangeSq = isPlayground ? PLAYGROUND_VISIBILITY_RANGE_SQ : VISIBILITY_RANGE_SQ;
      const nearby = distanceSquared(spec.start, player) < visRangeSq;
      visuals.start.root.visible = nearby && !active;
      if (visuals.start.root.visible) this.animateMarker(visuals.start, elapsed, true);
      visuals.directions.visible = current >= 0 || (isPlayground && nearby && !active);
      for (let i = 0; i < visuals.gates.length; i++) {
        const marker = visuals.gates[i]!;
        const checkpoint = spec.checkpoints[i]!;
        const inRange = distanceSquared(checkpoint, player) < visRangeSq;
        // Show empty-land princess playground stations even before starting so empty clearings look alive!
        const showPreview = isPlayground && !active && inRange;
        marker.root.visible = (i >= current && current >= 0 && inRange) || showPreview;
        if (marker.root.visible) this.animateMarker(marker, elapsed, i === current);
      }
    }

    const id = active?.siteId;
    this.skis.visible = id === 'ski';
    this.surfboard.visible = id === 'surf';
    this.chickenKart.root.visible = id === 'chicken_kart';
    this.royalKart.root.visible = id === 'royal_kart';
    const isKart = id === 'chicken_kart' || id === 'royal_kart';
    this.foam.visible = id === 'ski' || id === 'surf' || id === 'swim' || isKart;
    for (const ring of this.rings) ring.visible = id === 'surf' || id === 'swim';
    if (isKart && id) {
      this.drawKartRide(id, elapsed, player, state.heading, rideAnchor);
    } else if (this.foam.visible && id) {
      this.drawRide(id, elapsed, player, state.heading, fairyCenterY);
    }
    this.drawSpray(dt);
  }

  private rebuild(sites: readonly OutdoorActivitySite[]): void {
    this.release(this.sitesRoot);
    this.sitesRoot.clear();
    this.sites.clear();
    this.siteSpecs = sites;
    for (const site of sites) {
      const start = this.makeMarker(site, site.start, site.startRadius, true, 0);
      const checkpoints = site.checkpoints;
      const gates = checkpoints.map((point, index) => {
        const marker = this.makeMarker(site, point, site.checkpointRadius, false, index);
        const previous = index === 0 ? site.start : checkpoints[index - 1]!;
        marker.root.rotation.y =
          site.id === 'meadow_makeup' || site.id === 'dress_up'
            ? 0
            : Math.atan2(point.x - previous.x, point.z - previous.z);
        return marker;
      });
      const directions = new Group();
      const cueGeo = new ConeGeometry(0.32, 0.92, 3).rotateX(Math.PI / 2);
      const cueMat = glow(site.colorHex, 0.5);
      let previous = site.start;
      for (const point of checkpoints) {
        const dx = point.x - previous.x;
        const dz = point.z - previous.z;
        const yaw = Math.atan2(dx, dz);
        for (const t of [0.36, 0.65]) {
          const cue = part(
            directions,
            cueGeo,
            cueMat,
            previous.x + dx * t,
            floorFor(site.id) + 0.11,
            previous.z + dz * t,
          );
          cue.rotation.y = yaw;
        }
        previous = point;
      }
      this.sitesRoot.add(start.root, ...gates.map(({ root }) => root), directions);
      this.sites.set(site.id, { start, gates, directions });
    }
  }

  private makeMarker(
    site: OutdoorActivitySite,
    point: Vec2,
    radius: number,
    start: boolean,
    checkpointIndex = 0,
  ): Marker {
    const root = new Group();
    root.position.set(point.x, floorFor(site.id), point.z);
    const ringGeo = new RingGeometry(0.95, 1, 42).rotateX(-Math.PI / 2);
    const ring = new Mesh(ringGeo, glow(site.colorHex, 0.74));
    const pulse = new Mesh(ringGeo, glow(0xfaffff, 0.55));
    const disc = new Mesh(
      new CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      glow(site.colorHex, site.princessPlayground ? 0.14 : 0.078),
    );
    disc.scale.setScalar(radius);
    root.add(disc, ring, pulse, buildMarkerProp(site, radius, start, checkpointIndex));
    ring.position.y = 0.055;
    ring.scale.setScalar(radius);
    pulse.position.y = 0.075;
    if (!start) return { root, ring, pulse };
    const badge = makeStartBadge(site);
    badge.position.y = 3.7;
    root.add(badge);
    return { root, ring, pulse, badge };
  }

  private animateMarker(marker: Marker, elapsed: number, focused: boolean): void {
    marker.ring.material.opacity = focused ? 0.9 : 0.31;
    marker.pulse.visible = focused;
    if (focused) {
      const phase = elapsed % 1;
      marker.pulse.scale.setScalar(marker.ring.scale.x * (0.52 + phase * 0.44));
      marker.pulse.material.opacity = (1 - phase) * 0.55;
    }
    if (marker.badge) marker.badge.position.y = 3.7 + Math.sin(elapsed * 3) * 0.17;
  }

  private drawKartRide(
    id: 'chicken_kart' | 'royal_kart',
    elapsed: number,
    player: Vector3,
    heading: number,
    rideAnchor?: { pos: Vector3; yaw: number; yawVel: number },
  ): void {
    const rig = id === 'chicken_kart' ? this.chickenKart : this.royalKart;
    const anchorPos = rideAnchor?.pos ?? player;
    const yaw = rideAnchor ? rideAnchor.yaw : Math.atan2(Math.cos(heading), Math.sin(heading));
    const yawVel = rideAnchor?.yawVel ?? 0;

    rig.root.position.set(anchorPos.x, GROUND_Y + Math.sin(elapsed * 16) * 0.018, anchorPos.z);
    rig.root.rotation.set(0, yaw, Math.max(-0.18, Math.min(0.18, -yawVel * 0.032)));

    const wheelSpin = elapsed * 13.5;
    for (const wheel of rig.wheels) {
      wheel.rotation.x = wheelSpin;
    }
    rig.steeringWheel.rotation.z = Math.max(-0.55, Math.min(0.55, -yawVel * 0.14));

    if (rig.wingL && rig.wingR) {
      const flap = Math.sin(elapsed * 14) * 0.28;
      rig.wingL.rotation.z = -0.15 - flap;
      rig.wingR.rotation.z = 0.15 + flap;
    }

    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    this.foam.material.color.setHex(id === 'chicken_kart' ? 0xffe47a : 0xffb3d9);
    for (let i = 0; i < FOAM_COUNT; i++) {
      const phase = (elapsed * 2.5 + i / FOAM_COUNT) % 1;
      const side = i % 2 === 0 ? 1 : -1;
      const cross = side * (0.72 + phase * 0.45);
      const back = 1.65 + phase * 2.9;
      const lift = Math.sin(phase * Math.PI) * 0.52;
      this.scratch.position.set(
        anchorPos.x - fx * back - fz * cross,
        GROUND_Y + 0.24 + lift,
        anchorPos.z - fz * back + fx * cross,
      );
      const size = 0.21 * (1 - phase * 0.78);
      this.scratch.scale.set(size, size * 0.85, size);
      this.scratch.updateMatrix();
      this.foam.setMatrixAt(i, this.scratch.matrix);
    }
    this.foam.instanceMatrix.needsUpdate = true;
  }

  private drawRide(
    id: OutdoorActivityId,
    elapsed: number,
    player: Vector3,
    heading: number,
    fairyCenterY?: number,
  ): void {
    const dx = Math.cos(heading);
    const dz = Math.sin(heading);
    const floor = floorFor(id);
    const footY = fairyCenterY === undefined ? player.y - 0.23 : fairyCenterY - 2.5;
    const boardY = Math.max(floor + 0.14, footY);
    const board = id === 'ski' ? this.skis : this.surfboard;
    if (board.visible) {
      board.position.set(player.x - dx * 0.27, boardY, player.z - dz * 0.27);
      board.rotation.set(0, Math.PI / 2 - heading, 0);
      board.rotateZ(Math.sin(elapsed * 7) * (id === 'ski' ? 0.13 : 0.2));
      board.rotateX(Math.sin(elapsed * 5.3) * 0.065);
    }

    this.foam.material.color.setHex(id === 'ski' ? 0xf4fbff : 0xb5f8ff);
    const swim = id === 'swim';
    for (let i = 0; i < FOAM_COUNT; i++) {
      const phase = (elapsed * (swim ? 1.43 : 2.34) + i / FOAM_COUNT) % 1;
      const side = i % 2 === 0 ? 1 : -1;
      const cross = side * (0.38 + phase * (swim ? 0.88 : 0.72));
      const back = 0.4 + phase * (swim ? 2.1 : 3.7);
      const scatterY = swim ? phase * 0.7 : Math.sin(phase * Math.PI) * 0.43;
      this.scratch.position.set(
        player.x - dx * back - dz * cross,
        (id === 'ski' ? boardY : floor + 0.18) + scatterY,
        player.z - dz * back + dx * cross,
      );
      const size = (swim ? 0.15 : 0.22) * (1 - phase * 0.83);
      this.scratch.scale.set(size, size * (swim ? 1.2 : 0.74), size);
      this.scratch.updateMatrix();
      this.foam.setMatrixAt(i, this.scratch.matrix);
    }
    this.foam.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i]!;
      if (!ring.visible) continue;
      const phase = (elapsed * 1.31 + i * 0.51) % 1;
      const back = (swim ? 0.22 : 0.88) + phase * 1.6;
      ring.position.set(player.x - dx * back, floor + 0.07 + i * 0.014, player.z - dz * back);
      ring.scale.setScalar(0.43 + phase * (swim ? 1.85 : 1.45));
      ring.material.opacity = (1 - phase) * 0.53;
    }
  }

  private drawSpray(delta: number): void {
    const id = this.burstId;
    this.spray.visible = id !== null;
    if (!id) return;
    this.burstTime += delta;
    const progress = this.burstTime / 0.95;
    if (progress >= 1) {
      this.burstId = null;
      this.spray.visible = false;
      return;
    }
    this.spray.material.opacity = Math.min(1, (1 - progress) * 2.8);
    for (let i = 0; i < SPRAY_COUNT; i++) {
      const angle = i * 2.39996;
      const reach = 0.4 + (1.6 + (i % 8) * 0.68) * progress;
      const height = Math.sin(progress * Math.PI) * (0.85 + (i % 7) * 0.36);
      this.scratch.position.set(
        this.burstX + Math.cos(angle) * reach,
        floorFor(id) + height + 0.29,
        this.burstZ + Math.sin(angle) * reach,
      );
      const size = (0.17 + (i % 7) * 0.047) * (1 - progress * 0.51);
      this.scratch.scale.set(size, size * 0.8, size);
      this.scratch.updateMatrix();
      this.spray.setMatrixAt(i, this.scratch.matrix);
    }
    this.spray.instanceMatrix.needsUpdate = true;
  }

  private release(root: Object3D): void {
    const geometries = new Set<BufferGeometry>();
    const materials = new Set<Material>();
    root.traverse((object) => {
      if (!(object instanceof Mesh)) return;
      geometries.add(object.geometry);
      if (Array.isArray(object.material))
        for (const material of object.material) materials.add(material);
      else materials.add(object.material);
      if (object instanceof InstancedMesh) object.dispose();
    });
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
  }

  dispose(): void {
    this.release(this.root);
    this.root.removeFromParent();
    this.sites.clear();
  }
}
