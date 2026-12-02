import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  OctahedronGeometry,
  RingGeometry,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Quaternion,
  type Vector3,
} from 'three';
import type { GameState, StarTrailCollectible, Vec2 } from '../core/types';
import { buildNoelTrailItems } from './noelTrailItems3d';

const FLOOR_Y = -0.38;
const GOLD = 0xffd063;
const INK = 0x301642;
const CULL_DISTANCE = 66;
const GUIDE_COUNT = 8;
const SPARK_COUNT = 11;
const TAU = Math.PI * 2;

function buildStar(): ExtrudeGeometry {
  const shape = new Shape();
  for (let vertex = 0; vertex < 10; vertex++) {
    const angle = Math.PI / 2 + (vertex * TAU) / 10;
    const radius = vertex % 2 === 0 ? 1.25 : 0.57;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (vertex === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return new ExtrudeGeometry(shape, {
    depth: 0.18,
    bevelSize: 0.07,
    bevelThickness: 0.065,
    bevelSegments: 2,
  }).center();
}

function buildChevron(): ShapeGeometry {
  const shape = new Shape();
  shape.moveTo(-0.57, -0.29);
  shape.lineTo(0, 0.06);
  shape.lineTo(0.57, -0.29);
  shape.lineTo(0.57, 0.04);
  shape.lineTo(0, 0.44);
  shape.lineTo(-0.57, 0.04);
  shape.closePath();
  return new ShapeGeometry(shape).rotateX(Math.PI / 2);
}

function flatColor(color: number, opacity: number): MeshBasicMaterial {
  return new MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    toneMapped: false,
    side: DoubleSide,
  });
}

function distanceSquared(a: Vec2, b: Vec2): number {
  return (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
}

function showCheckpointModel(
  models: Record<StarTrailCollectible['kind'], Object3D>,
  kind: StarTrailCollectible['kind'],
): void {
  models.star.visible = kind === 'star';
  models.candy_cane.visible = kind === 'candy_cane';
  models.bell.visible = kind === 'bell';
  models.gift_box.visible = kind === 'gift_box';
}

/** A beacon for the live checkpoint and a quieter preview of the next item. */
export class StarTrails3DView {
  private readonly root = new Group();
  private readonly beacon = new Group();
  private readonly preview = new Group();
  private readonly ornament = new Group();
  private readonly starGeo = buildStar();
  private readonly ringGeo = new RingGeometry(0.94, 1, 56).rotateX(-Math.PI / 2);
  private readonly discGeo = new CircleGeometry(1, 56).rotateX(-Math.PI / 2);
  private readonly orbitGeo = new TorusGeometry(1.61, 0.035, 5, 48);
  private readonly beamGeo = new CylinderGeometry(0.23, 0.62, 6.8, 20, 1, true).translate(
    0,
    3.4,
    0,
  );
  private readonly sparkGeo = new OctahedronGeometry(1);
  private readonly arrowGeo = buildChevron();
  private readonly faceMat = new MeshBasicMaterial({ color: GOLD, toneMapped: false });
  private readonly edgeMat = new MeshBasicMaterial({ color: INK, toneMapped: false });
  private readonly orbitMat = flatColor(0xffe3a1, 0.8);
  private readonly rimMat = flatColor(0xffffff, 0.9);
  private readonly pulseMat = flatColor(0xffffff, 0.55);
  private readonly discMat = flatColor(0xffffff, 0.12);
  private readonly previewMat = flatColor(0xffffff, 0.68);
  private readonly sparkMat = flatColor(0xffffff, 0.95);
  private readonly arrowMat = flatColor(0xffffff, 0.86);
  private readonly beamTint = { value: new Color() };
  private readonly beamTime = { value: 0 };
  private readonly beamMat = new ShaderMaterial({
    uniforms: {
      tint: this.beamTint,
      time: this.beamTime,
    },
    side: DoubleSide,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 tint;
      uniform float time;
      varying vec2 vUv;
      void main() {
        float fade = smoothstep(0.0, 0.13, vUv.y) * (1.0 - smoothstep(0.35, 1.0, vUv.y));
        float ribbon = 0.11 + 0.10 * pow(0.5 + 0.5 * sin(vUv.y * 34.0 - time * 4.2), 4.0);
        gl_FragColor = vec4(tint, fade * ribbon);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  private readonly nearOrbit = new Mesh(this.orbitGeo, this.orbitMat);
  private readonly farOrbit = new Mesh(this.orbitGeo, this.orbitMat);
  private readonly rim = new Mesh(this.ringGeo, this.rimMat);
  private readonly disc = new Mesh(this.discGeo, this.discMat);
  private readonly pulse = new Mesh(this.ringGeo, this.pulseMat);
  private readonly noelItems = buildNoelTrailItems();
  private readonly ornamentModels = { ...this.noelItems, star: new Group() };
  private readonly previewModels = {
    candy_cane: this.noelItems.candy_cane.clone(),
    bell: this.noelItems.bell.clone(),
    gift_box: this.noelItems.gift_box.clone(),
    star: new Mesh(this.starGeo, this.previewMat),
  };
  private readonly previewEmblem = new Group();
  private readonly sparks = new InstancedMesh(this.sparkGeo, this.sparkMat, SPARK_COUNT);
  private readonly guide = new InstancedMesh(this.arrowGeo, this.arrowMat, GUIDE_COUNT);
  private readonly transform = new Object3D();
  private readonly guideEdge = new Color(0x2d1750);
  private readonly guideLight = new Color();
  private readonly guideColor = new Color();

  constructor(parent: Object3D) {
    this.root.name = 'star-trails';

    const star = new Mesh(this.starGeo, [this.faceMat, this.edgeMat]);
    const silhouette = new Mesh(this.starGeo, this.edgeMat);
    silhouette.scale.setScalar(1.09);
    silhouette.position.z = -0.16;
    this.rim.position.y = FLOOR_Y;
    this.disc.position.y = FLOOR_Y - 0.01;
    const beam = new Mesh(this.beamGeo, this.beamMat);
    beam.position.y = FLOOR_Y;
    this.pulse.position.y = FLOOR_Y + 0.015;
    this.ornamentModels.star.add(silhouette, star);
    this.ornament.add(...Object.values(this.ornamentModels), this.nearOrbit, this.farOrbit);
    this.beacon.add(this.rim, this.disc, this.pulse, beam, this.ornament, this.sparks);

    this.previewEmblem.add(...Object.values(this.previewModels));
    this.previewEmblem.scale.setScalar(0.53);
    const previewRim = new Mesh(this.ringGeo, this.previewMat);
    previewRim.position.y = FLOOR_Y;
    previewRim.scale.setScalar(0.8);
    this.preview.add(previewRim, this.previewEmblem);

    for (const particles of [this.guide, this.sparks]) {
      particles.instanceMatrix.setUsage(DynamicDrawUsage);
      particles.frustumCulled = false;
    }
    this.root.visible = false;
    this.root.add(this.beacon, this.preview, this.guide);
    parent.add(this.root);
  }

  draw(elapsed: number, state: GameState, player: Vector3, cameraRotation: Quaternion): void {
    this.root.visible =
      (state.phase === 'playing' || state.phase === 'paused') && state.castleInterior === null;
    if (!this.root.visible) return;

    const { active, completedIds, routes } = state.starTrails;
    const activeRoute = active && routes.find((route) => route.id === active.routeId);
    let route = activeRoute || undefined;
    if (!active) {
      let nearestDistance = CULL_DISTANCE ** 2;
      for (const candidate of routes) {
        const entry = candidate.checkpoints[0];
        if (!entry || completedIds.includes(candidate.id)) continue;
        const distance = distanceSquared(entry, player);
        if (distance >= nearestDistance) continue;
        route = candidate;
        nearestDistance = distance;
      }
    }

    const index = active?.nextCheckpointIndex ?? 0;
    const target = route?.checkpoints[index];
    this.root.visible = route !== undefined && target !== undefined;
    if (!route || !target) return;

    const time = elapsed;
    const altitude = state.butterflyAltitude * 0.95;
    const distance = distanceSquared(target, player);
    this.beacon.visible = distance < CULL_DISTANCE ** 2;
    if (this.beacon.visible) {
      showCheckpointModel(this.ornamentModels, route.collectibles?.[index - 1]?.kind ?? 'star');
      const crestColor = active ? GOLD : route.colorHex;
      this.faceMat.color.setHex(crestColor);
      this.rimMat.color.setHex(route.colorHex).lerp(this.guideEdge, 0.36);
      this.pulseMat.color.setHex(crestColor);
      this.discMat.color.setHex(route.colorHex);
      this.orbitMat.color.setHex(active ? 0xffe19a : 0xfff4d1);
      this.sparkMat.color.setHex(crestColor);
      this.beamTint.value.setHex(route.colorHex);
      this.beamTime.value = time;

      this.beacon.position.set(target.x, 0, target.z);
      this.rim.scale.setScalar(route.checkpointRadius);
      this.disc.scale.setScalar(route.checkpointRadius);
      this.ornament.position.y = 2.4 + altitude + Math.sin(time * 3.3) * 0.26;
      this.ornament.quaternion.copy(cameraRotation);
      this.ornament.rotateY(Math.sin(time * 1.7) * 0.24);
      this.ornament.rotateZ(Math.sin(time * 2.15) * 0.09);
      this.ornament.scale.setScalar(active ? 1.06 : 0.98);
      this.nearOrbit.rotation.set(0.42, time * 0.95, 0.24);
      this.farOrbit.rotation.set(-0.53, -time * 0.74, -0.29);
      this.farOrbit.visible = !active;
      const pulse = (time * 0.82) % 1;
      this.pulse.scale.setScalar(route.checkpointRadius * (0.47 + pulse * 0.53));
      this.pulseMat.opacity = (1 - pulse) * 0.76;
      this.animateSparks(time);
    }

    this.guide.visible = active !== null && distance > route.checkpointRadius ** 2;
    if (this.guide.visible) {
      this.animateGuide(time, player, target, route.colorHex, altitude, route.checkpointRadius);
    }

    const following = active ? route.checkpoints[index + 1] : undefined;
    this.preview.visible = following !== undefined && distanceSquared(following, player) < 32 ** 2;
    if (following && this.preview.visible) {
      showCheckpointModel(this.previewModels, route.collectibles?.[index]?.kind ?? 'star');
      this.preview.position.set(following.x, 0, following.z);
      this.previewEmblem.position.y = 1.7 + altitude + Math.sin(time * 2.1 + 1.1) * 0.17;
      this.previewEmblem.quaternion.copy(cameraRotation);
      this.previewMat.color.setHex(route.colorHex);
    }
  }

  private animateSparks(time: number): void {
    for (let index = 0; index < SPARK_COUNT; index++) {
      const phase = (time * 0.49 + index / SPARK_COUNT) % 1;
      const angle = index * 2.39996 + time * (0.7 - (index % 2) * 1.4);
      const radius = 1 + (index % 4) * 0.42;
      const scale = Math.sin(phase * Math.PI) * (index % 3 === 0 ? 0.17 : 0.11);
      this.transform.position.set(Math.cos(angle) * radius, phase * 4.6, Math.sin(angle) * radius);
      this.transform.rotation.set(time + index, time * 2.6, 0);
      this.transform.scale.set(scale, scale * 1.6, scale);
      this.transform.updateMatrix();
      this.sparks.setMatrixAt(index, this.transform.matrix);
    }
    this.sparks.instanceMatrix.needsUpdate = true;
  }

  private animateGuide(
    time: number,
    player: Vector3,
    target: Vec2,
    color: number,
    lift: number,
    checkpointRadius: number,
  ): void {
    const dx = target.x - player.x;
    const dz = target.z - player.z;
    const distance = Math.hypot(dx, dz);
    const direction = Math.atan2(dx, dz);
    const spacing = 1.55;
    const start = 2.5;
    const end = Math.max(start, distance - checkpointRadius + 1);
    const flow = (time * 2.25) % spacing;
    this.guideLight.setHex(color).lerp(this.guideEdge, 0.36);
    this.guide.count = 0;
    for (let index = 0; index < GUIDE_COUNT; index++) {
      const along = start + flow + index * spacing;
      if (along > end) break;
      const progress = along / distance;
      const fade = Math.min(1, (along - start) / 0.8, (end - along) / 0.6);
      this.transform.position.set(
        player.x + dx * progress,
        FLOOR_Y + 0.29 + lift * (1 - progress),
        player.z + dz * progress,
      );
      this.transform.rotation.set(0, direction, 0);
      this.transform.scale.setScalar(0.45 + fade * 0.52);
      this.transform.updateMatrix();
      this.guide.setMatrixAt(index, this.transform.matrix);
      this.guideColor.copy(this.guideEdge).lerp(this.guideLight, fade);
      this.guide.setColorAt(index, this.guideColor);
      this.guide.count++;
    }
    this.guide.instanceMatrix.needsUpdate = true;
    if (this.guide.instanceColor) this.guide.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.sparks.dispose();
    this.guide.dispose();

    const itemGeometries = new Set<BufferGeometry>();
    const itemMaterials = new Set<Material>();
    for (const model of Object.values(this.noelItems)) {
      model.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        itemGeometries.add(node.geometry);
        itemMaterials.add(node.material);
      });
    }
    for (const geometry of itemGeometries) geometry.dispose();
    for (const material of itemMaterials) material.dispose();
    for (const geometry of [
      this.starGeo,
      this.ringGeo,
      this.discGeo,
      this.orbitGeo,
      this.beamGeo,
      this.sparkGeo,
      this.arrowGeo,
    ]) {
      geometry.dispose();
    }
    for (const material of [
      this.faceMat,
      this.edgeMat,
      this.orbitMat,
      this.rimMat,
      this.pulseMat,
      this.discMat,
      this.previewMat,
      this.sparkMat,
      this.arrowMat,
      this.beamMat,
    ]) {
      material.dispose();
    }
  }
}
