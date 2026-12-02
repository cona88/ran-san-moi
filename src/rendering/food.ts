import {
  Color,
  DynamicDrawUsage,
  ExtrudeGeometry,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PointLight,
  Quaternion,
  Euler,
  Shape,
  Sphere,
  TorusGeometry,
  Vector3,
  type Scene,
} from 'three';
import type { GameState, VisualTheme, WorldOrb } from '../core/types';
import { THEMES } from './palette';
import { cellToWorld } from './world';

const MAX_WORLD_ORBS = 1500;
const ORB_CHUNK_SIZE = 56;

interface OrbChunk {
  readonly center: Vector3;
  readonly orbs: WorldOrb[];
  mesh?: InstancedMesh;
}

function createStarGeometry(outerR: number, innerR: number, points = 5): ExtrudeGeometry {
  const s = new Shape();
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const x = Math.cos(angle) * r;
    const y = Math.sin(angle) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();

  const geo = new ExtrudeGeometry(s, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 2,
  });
  geo.center();
  return geo;
}

/**
 * Spatially batched orbs can be culled independently by the view and shadow cameras.
 * The Rainbow Star-Crown bonus remains a separate animated mesh and light.
 */
export class FoodView {
  private readonly orbGeometry = new IcosahedronGeometry(0.24, 1);
  private readonly orbMaterial = new MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xffe08a,
    emissiveIntensity: 0.16,
    metalness: 0.18,
    roughness: 0.24,
  });
  private readonly orbChunks = new Map<string, OrbChunk>();

  private readonly starGeometry = createStarGeometry(0.42, 0.2, 5);
  private readonly crownRingGeometry = new TorusGeometry(0.46, 0.045, 8, 28);
  private readonly bonusGroup = new Group();
  private readonly bonusMaterial: MeshStandardMaterial;
  private readonly bonusRingMaterial: MeshStandardMaterial;
  private readonly bonusStar: Mesh<ExtrudeGeometry, MeshStandardMaterial>;
  private readonly bonusCrown: Mesh<TorusGeometry, MeshStandardMaterial>;
  private readonly bonusLight: PointLight;
  private bonusTicksLeft = 0;

  private lastOrbsRef: readonly WorldOrb[] | null = null;

  private readonly scratchMatrix = new Matrix4();
  private readonly scratchPos = new Vector3();
  private readonly scratchScale = new Vector3();
  private readonly scratchEuler = new Euler();
  private readonly scratchQuat = new Quaternion();
  private readonly scratchColor = new Color();

  constructor(
    private readonly scene: Scene,
    private readonly half: number,
  ) {
    const initial = THEMES.honeycomb_arena;

    this.bonusRingMaterial = new MeshStandardMaterial({
      color: 0xffffff,
      emissive: initial.bonusColor,
      emissiveIntensity: 0.55,
      metalness: 0.2,
      roughness: 0.25,
    });
    this.bonusMaterial = new MeshStandardMaterial({
      color: initial.bonusColor,
      emissive: initial.bonusColor,
      emissiveIntensity: 0.78,
      metalness: 0.3,
      roughness: 0.16,
    });
    this.bonusStar = new Mesh(this.starGeometry, this.bonusMaterial);
    this.bonusGroup.add(this.bonusStar);

    this.bonusCrown = new Mesh(this.crownRingGeometry, this.bonusRingMaterial);
    this.bonusCrown.rotation.x = Math.PI / 2;
    this.bonusCrown.position.y = -0.18;
    this.bonusGroup.add(this.bonusCrown);

    this.bonusLight = new PointLight(initial.bonusColor, 1.0, 5.5);
    this.bonusGroup.visible = false;
    this.bonusLight.visible = false;
    this.scene.add(this.bonusGroup);
    this.scene.add(this.bonusLight);
  }

  /** Adjust orb glow contrast subtly for light vs dark visual themes. */
  setTheme(theme: VisualTheme): void {
    const palette = THEMES[theme];
    const isBright = theme === 'honeycomb_arena' || theme === 'candy_island';
    this.orbMaterial.emissiveIntensity = isBright ? 0.15 : 0.42;
    this.bonusRingMaterial.emissive.setHex(palette.bonusColor);
  }

  /** Synchronize open-world `WorldOrb` instances & optional `bonusFood` from `state`. */
  sync(state: GameState): void {
    if (state.orbs !== this.lastOrbsRef) {
      this.lastOrbsRef = state.orbs;
      this.syncOrbs(state.orbs);
    }

    if (state.bonusFood) {
      const bw = cellToWorld(state.bonusFood.x, state.bonusFood.z, this.half, this.scratchPos);
      this.bonusGroup.position.set(bw.x, 0, bw.z);
      this.bonusLight.position.set(bw.x, 0.8, bw.z);
      this.bonusGroup.visible = true;
      this.bonusLight.visible = true;
      this.bonusTicksLeft = state.bonusTicks;
    } else {
      this.bonusGroup.visible = false;
      this.bonusLight.visible = false;
      this.bonusTicksLeft = 0;
    }
  }

  private syncOrbs(orbs: readonly WorldOrb[]): void {
    for (const chunk of this.orbChunks.values()) chunk.orbs.length = 0;
    if (orbs.length <= MAX_WORLD_ORBS) {
      for (const orb of orbs) this.addOrb(orb);
    } else {
      // Keep the existing cap and award visual priority to dropped loot.
      let count = 0;
      for (const loot of [true, false]) {
        for (const orb of orbs) {
          if (count === MAX_WORLD_ORBS) break;
          if (orb.isLoot !== loot) continue;
          this.addOrb(orb);
          count++;
        }
      }
    }

    for (const [key, chunk] of this.orbChunks) {
      const count = chunk.orbs.length;
      if (count === 0) {
        this.removeOrbMesh(chunk.mesh);
        this.orbChunks.delete(key);
        continue;
      }

      let mesh = chunk.mesh;
      if (!mesh || mesh.instanceMatrix.count < count) {
        this.removeOrbMesh(mesh);
        const capacity = Math.max(8, 2 ** Math.ceil(Math.log2(count)));
        mesh = new InstancedMesh(this.orbGeometry, this.orbMaterial, capacity);
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        // Bound the whole tile plus room for orb scale and bob, regardless of the current animation frame.
        mesh.boundingSphere = new Sphere(chunk.center, ORB_CHUNK_SIZE / Math.SQRT2 + 1);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        chunk.mesh = mesh;
      }
      mesh.count = count;
      for (let i = 0; i < count; i++) {
        this.scratchColor.setHex(chunk.orbs[i]!.colorHex);
        mesh.setColorAt(i, this.scratchColor);
      }
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  private addOrb(orb: WorldOrb): void {
    const x = Math.floor(orb.x / ORB_CHUNK_SIZE);
    const z = Math.floor(orb.z / ORB_CHUNK_SIZE);
    const key = `${x},${z}`;
    let chunk = this.orbChunks.get(key);
    if (!chunk) {
      chunk = {
        center: new Vector3((x + 0.5) * ORB_CHUNK_SIZE, 0, (z + 0.5) * ORB_CHUNK_SIZE),
        orbs: [],
      };
      this.orbChunks.set(key, chunk);
    }
    chunk.orbs.push(orb);
  }

  private removeOrbMesh(mesh: InstancedMesh | undefined): void {
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.dispose();
  }

  /** Animate instanced orbs and the bonus star between simulation ticks. */
  animate(elapsed: number, delta: number): void {
    for (const { orbs, mesh } of this.orbChunks.values()) {
      if (!mesh) continue;
      for (let i = 0; i < orbs.length; i++) {
        const { id, x, z, isLoot } = orbs[i]!;
        const phase = (id % 97) * 0.45;
        const y = isLoot
          ? -0.05 + Math.sin(elapsed * 4.5 + phase) * 0.11
          : -0.18 + Math.sin(elapsed * 3.1 + phase) * 0.06;
        const scale = isLoot
          ? 1.65 + Math.sin(elapsed * 7.2 + phase) * 0.22
          : 0.94 + Math.sin(elapsed * 4.2 + phase) * 0.09;
        this.scratchPos.set(x, y, z);
        this.scratchEuler.set(
          isLoot ? elapsed * 1.4 : 0,
          elapsed * (isLoot ? 2.8 : 1.5) + phase,
          0,
        );
        this.scratchQuat.setFromEuler(this.scratchEuler);
        this.scratchScale.setScalar(scale);
        this.scratchMatrix.compose(this.scratchPos, this.scratchQuat, this.scratchScale);
        mesh.setMatrixAt(i, this.scratchMatrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    if (this.bonusGroup.visible) {
      this.bonusStar.rotation.y += delta * 3.0;
      this.bonusCrown.rotation.z += delta * 2.4;
      const hue = (elapsed * 0.45) % 1;
      this.bonusMaterial.color.setHSL(hue, 0.9, 0.68);
      this.bonusMaterial.emissive.setHSL(hue, 0.9, 0.52);
      this.bonusLight.color.setHSL(hue, 0.9, 0.68);

      const urgentPulse = this.bonusTicksLeft > 0 && this.bonusTicksLeft <= 6;
      const pulseSpeed = urgentPulse ? 14 : 4.5;
      const pulseAmp = urgentPulse ? 0.2 : 0.11;
      this.bonusGroup.scale.setScalar(1 + Math.sin(elapsed * pulseSpeed) * pulseAmp);
      this.bonusGroup.position.y = 0.28 + Math.sin(elapsed * 3.6 + 1) * 0.13;
    }
  }

  dispose(): void {
    for (const chunk of this.orbChunks.values()) this.removeOrbMesh(chunk.mesh);
    this.orbChunks.clear();
    this.scene.remove(this.bonusGroup);
    this.scene.remove(this.bonusLight);

    this.orbGeometry.dispose();
    this.orbMaterial.dispose();
    this.starGeometry.dispose();
    this.crownRingGeometry.dispose();
    this.bonusMaterial.dispose();
    this.bonusRingMaterial.dispose();
  }
}
