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
import type {
  GameEvent,
  GameState,
  OutdoorActivityId,
  OutdoorActivitySite,
  Vec2,
} from '../core/types';

const GROUND_Y = -0.39;
const WATER_Y = -0.16;
const VISIBILITY_RANGE_SQ = 72 ** 2;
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

function buildMarkerProp(site: OutdoorActivitySite, radius: number, start: boolean): Group {
  const prop = new Group();
  const color = matte(site.colorHex, 0.26);
  const pearl = matte(0xfff6ec, 0.27);
  const tone = new Color(site.colorHex).multiplyScalar(0.44).getHex();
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
  }
  if (start) prop.scale.multiplyScalar(0.88);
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
    this.root.add(this.sitesRoot, this.skis, this.surfboard, ...this.rings, this.foam, this.spray);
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
      !(event.kind === 'outdoor_progress' && (id === 'surf' || id === 'ski'))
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
      const nearby = distanceSquared(spec.start, player) < VISIBILITY_RANGE_SQ;
      visuals.start.root.visible = nearby && !active;
      if (visuals.start.root.visible) this.animateMarker(visuals.start, elapsed, true);
      visuals.directions.visible = current >= 0;
      for (let i = 0; i < visuals.gates.length; i++) {
        const marker = visuals.gates[i]!;
        const checkpoint = spec.checkpoints[i]!;
        marker.root.visible =
          i >= current && current >= 0 && distanceSquared(checkpoint, player) < VISIBILITY_RANGE_SQ;
        if (marker.root.visible) this.animateMarker(marker, elapsed, i === current);
      }
    }

    const id = active?.siteId;
    this.skis.visible = id === 'ski';
    this.surfboard.visible = id === 'surf';
    this.foam.visible = id === 'ski' || id === 'surf' || id === 'swim';
    for (const ring of this.rings) ring.visible = id === 'surf' || id === 'swim';
    if (this.foam.visible && id) this.drawRide(id, elapsed, player, state.heading, fairyCenterY);
    this.drawSpray(dt);
  }

  private rebuild(sites: readonly OutdoorActivitySite[]): void {
    this.release(this.sitesRoot);
    this.sitesRoot.clear();
    this.sites.clear();
    this.siteSpecs = sites;
    for (const site of sites) {
      const start = this.makeMarker(site, site.start, site.startRadius, true);
      const checkpoints = site.checkpoints;
      const gates = checkpoints.map((point, index) => {
        const marker = this.makeMarker(site, point, site.checkpointRadius, false);
        const previous = index === 0 ? site.start : checkpoints[index - 1]!;
        marker.root.rotation.y = Math.atan2(point.x - previous.x, point.z - previous.z);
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
  ): Marker {
    const root = new Group();
    root.position.set(point.x, floorFor(site.id), point.z);
    const ringGeo = new RingGeometry(0.95, 1, 42).rotateX(-Math.PI / 2);
    const ring = new Mesh(ringGeo, glow(site.colorHex, 0.74));
    const pulse = new Mesh(ringGeo, glow(0xfaffff, 0.55));
    const disc = new Mesh(
      new CircleGeometry(1, 32).rotateX(-Math.PI / 2),
      glow(site.colorHex, 0.078),
    );
    disc.scale.setScalar(radius);
    root.add(disc, ring, pulse, buildMarkerProp(site, radius, start));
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
