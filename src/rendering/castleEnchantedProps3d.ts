import {
  AdditiveBlending,
  BoxGeometry,
  CylinderGeometry,
  Group,
  IcosahedronGeometry,
  LatheGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  type BufferGeometry,
  type Material,
} from 'three';
import { CASTLE_ACTIVITIES, INTERIOR_SPOTS } from '../core/castleInterior';
import type { CastleInteractionKind } from '../core/types';
import {
  CRYSTAL_SPARKLE_START_SEC,
  FLOWER_BLOOM_START_SEC,
  LANTERN_LIFT_START_SEC,
  SPELLBOOK_PAGE_TURN_SEC,
} from './castleActivityLayout';

const TAU = Math.PI * 2;
const BOOK_REST_Y = 2.45;
const ORB_Y = 2.7;
const LANTERN_REST_Y = 2.17;
const LANTERN_END_SEC = CASTLE_ACTIVITIES.release_lantern.durationTicks * 0.05;

function ease(from: number, to: number, time: number): number {
  const t = Math.min(1, Math.max(0, (time - from) / (to - from)));
  return t * t * (3 - 2 * t);
}

type EnchantedActivity = 'read_spellbook' | 'gaze_crystal' | 'water_flowers' | 'release_lantern';

export class CastleEnchantedProps3D {
  readonly root = new Group();
  readonly hitTargets: Group[] = [];
  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly book = new Group();
  private readonly bookTurnPage = new Group();
  private readonly bookRunes = new Group();
  private readonly orbCore = new Group();
  private readonly orbStars = new Group();
  private readonly blossoms: Group[] = [];
  private readonly wateringCan = new Group();
  private readonly flowerDroplets = new Group();
  private readonly flowerSparks = new Group();
  private readonly lantern = new Group();
  private readonly lanternSparks = new Group();
  private readonly lanternPaper: MeshStandardMaterial;
  private readonly lanternFrame: MeshStandardMaterial;
  private readonly orbGlass: MeshStandardMaterial;
  private readonly lanternGlow: MeshBasicMaterial;
  private readonly flowerWater: MeshBasicMaterial;
  private lanternReturnAt = -Infinity;
  private lanternReleased = false;

  constructor(gold: MeshStandardMaterial) {
    this.root.name = 'castleEnchantedProps';
    this.lanternPaper = this.trackMaterial(
      new MeshStandardMaterial({
        color: 0xffd8a5,
        emissive: 0xff8c3e,
        emissiveIntensity: 0.47,
        transparent: true,
        roughness: 0.82,
        fog: false,
      }),
    );
    this.lanternFrame = this.trackMaterial(
      new MeshStandardMaterial({
        color: 0xbb5275,
        emissive: 0x702437,
        emissiveIntensity: 0.15,
        transparent: true,
        roughness: 0.5,
        metalness: 0.24,
        fog: false,
      }),
    );
    this.lanternGlow = this.glow(0xffdb87, 0.72);
    this.flowerWater = this.glow(0x85e8ff, 0.85);
    this.orbGlass = this.trackMaterial(
      new MeshStandardMaterial({
        color: 0x9ac9ff,
        emissive: 0x506dff,
        emissiveIntensity: 0.3,
        transparent: true,
        opacity: 0.48,
        depthWrite: false,
        roughness: 0.14,
        metalness: 0.2,
        fog: false,
      }),
    );

    const star = this.trackGeometry(new OctahedronGeometry(1));
    this.buildBook(gold, star);
    this.buildCrystal(gold, star);
    this.buildFlowers(gold, star);
    this.buildLantern(gold, star);
  }

  private trackGeometry<T extends BufferGeometry>(geometry: T): T {
    this.geometries.push(geometry);
    return geometry;
  }

  private trackMaterial<T extends Material>(material: T): T {
    this.materials.push(material);
    return material;
  }

  private color(color: number, metalness = 0.14): MeshStandardMaterial {
    return this.trackMaterial(
      new MeshStandardMaterial({ color, metalness, roughness: 0.43, fog: false }),
    );
  }

  private glow(color: number, opacity: number): MeshBasicMaterial {
    return this.trackMaterial(
      new MeshBasicMaterial({
        color,
        opacity,
        transparent: true,
        blending: AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    );
  }

  private stand(kind: EnchantedActivity, spot: { x: number; z: number }): Group {
    const prop = new Group();
    prop.name = kind;
    prop.userData['castleActivity'] = kind;
    prop.position.set(spot.x, 0, spot.z);
    prop.rotation.y = spot.x < 0 ? Math.PI / 2 : -Math.PI / 2;
    this.root.add(prop);
    this.hitTargets.push(prop);
    return prop;
  }

  private effect(effect: Group, prop: Group): void {
    effect.position.copy(prop.position);
    effect.rotation.copy(prop.rotation);
    effect.visible = false;
    this.root.add(effect);
  }

  private mesh(
    parent: Group,
    geometry: BufferGeometry,
    material: Material,
    x: number,
    y: number,
    z: number,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.position.set(x, y, z);
    parent.add(mesh);
    return mesh;
  }

  private pedestal(
    parent: Group,
    stone: MeshStandardMaterial,
    gold: MeshStandardMaterial,
    height: number,
    width: number,
  ): void {
    const shape = [
      [0, 0],
      [1, 0],
      [1, 0.08],
      [0.92, 0.13],
      [0.61, 0.17],
      [0.46, 0.25],
      [0.34, 0.53],
      [0.43, 0.7],
      [0.62, 0.84],
      [0.88, 0.87],
      [0.94, 0.93],
      [0.94, 0.98],
      [0, 0.98],
    ].map(([r, y]) => new Vector2(r! * width, y! * height));
    this.mesh(parent, this.trackGeometry(new LatheGeometry(shape, 16)), stone, 0, 0, 0);
    for (const [radius, y] of [
      [0.95, 0.1],
      [0.92, 0.93],
    ]) {
      const band = this.trackGeometry(new TorusGeometry(width * radius!, 0.035, 5, 24));
      this.mesh(parent, band, gold, 0, height * y!, 0).rotation.x = Math.PI / 2;
    }
  }

  private buildBook(gold: MeshStandardMaterial, star: BufferGeometry): void {
    const stand = this.stand('read_spellbook', INTERIOR_SPOTS.spellbook);
    const violet = this.color(0x4d286b, 0.28);
    const binding = this.color(0x702685, 0.18);
    const parchment = this.color(0xffe3b4, 0.02);
    const gilding = this.color(0xd4a45f, 0.34);
    const ink = this.color(0x846491, 0);
    this.pedestal(stand, violet, gold, 1.88, 0.82);
    const support = this.trackGeometry(new BoxGeometry(1.64, 0.11, 1.2));
    this.mesh(stand, support, gold, 0, 1.89, 0).rotation.x = 0.1;
    this.book.position.y = BOOK_REST_Y;
    stand.add(this.book);

    const spine = this.trackGeometry(new CylinderGeometry(0.11, 0.11, 1.72, 12));
    this.mesh(this.book, spine, binding, 0, -0.03, 0).rotation.x = Math.PI / 2;
    const cover = this.trackGeometry(new BoxGeometry(1.24, 0.11, 1.74));
    const leaf = this.trackGeometry(new BoxGeometry(1.15, 0.115, 1.59));
    const paper = this.trackGeometry(new BoxGeometry(1.14, 0.025, 1.54));
    const rule = this.trackGeometry(new BoxGeometry(0.76, 0.012, 0.026));
    const bookmark = this.trackGeometry(new BoxGeometry(0.14, 0.025, 0.44));
    for (const side of [-1, 1]) {
      const half = new Group();
      half.rotation.z = side * 0.075;
      this.book.add(half);
      const x = side * 0.62;
      this.mesh(half, cover, binding, x, -0.065, 0);
      this.mesh(half, leaf, gilding, x, 0.017, 0);
      this.mesh(half, paper, parchment, x, 0.085, 0);
      const seal = this.mesh(half, star, gilding, x, 0.109, -0.37);
      seal.scale.set(0.12, 0.015, 0.13);
      for (let line = 0; line < 4; line++) {
        const stroke = this.mesh(half, rule, ink, x - line * 0.02, 0.105, -0.074 + line * 0.16);
        stroke.scale.x = 1 - (line % 3) * 0.13;
      }
    }
    this.mesh(this.book, bookmark, binding, -0.26, 0.11, 0.77).rotation.y = 0.12;
    this.bookTurnPage.position.y = 0.087;
    this.mesh(this.bookTurnPage, paper, parchment, 0.61, 0, 0);
    this.mesh(this.bookTurnPage, rule, ink, 0.61, 0.018, -0.08);
    this.mesh(this.bookTurnPage, rule, ink, 0.61, 0.018, 0.09).scale.x = 0.72;
    this.bookTurnPage.visible = false;
    this.book.add(this.bookTurnPage);

    this.effect(this.bookRunes, stand);
    const ring = this.trackGeometry(new TorusGeometry(0.145, 0.027, 5, 12));
    const runeMat = this.glow(0xe4b3ff, 0.9);
    for (let i = 0; i < 7; i++) {
      const mark = this.mesh(this.bookRunes, i % 3 === 0 ? ring : star, runeMat, 0, 0, 0);
      if (i % 3 !== 0) mark.scale.set(0.13, 0.21, 0.065);
    }
  }

  private buildCrystal(gold: MeshStandardMaterial, star: BufferGeometry): void {
    const stand = this.stand('gaze_crystal', INTERIOR_SPOTS.crystalBall);
    this.pedestal(stand, this.color(0x285580, 0.3), gold, 1.94, 0.9);
    const cup = this.trackGeometry(new TorusGeometry(0.59, 0.07, 7, 24));
    this.mesh(stand, cup, gold, 0, 2.05, 0).rotation.x = Math.PI / 2;
    const shell = this.trackGeometry(new SphereGeometry(0.79, 22, 14));
    this.mesh(stand, shell, this.orbGlass, 0, ORB_Y, 0);
    this.orbCore.position.y = ORB_Y;
    stand.add(this.orbCore);
    const core = this.trackGeometry(new IcosahedronGeometry(0.49, 1));
    this.mesh(this.orbCore, core, this.glow(0x8175f8, 0.56), 0, 0, 0).scale.y = 1.12;
    this.mesh(this.orbCore, star, this.glow(0xf9c8ff, 0.92), 0, 0, 0).scale.set(0.23, 0.5, 0.23);
    const orbit = this.trackGeometry(new TorusGeometry(0.58, 0.026, 5, 24));
    const tiltedRing = this.mesh(this.orbCore, orbit, this.glow(0x9aefff, 0.73), 0, 0, 0);
    tiltedRing.rotation.set(0.68, 0.54, -0.27);

    this.effect(this.orbStars, stand);
    const cyan = this.glow(0x83e7ff, 0.88);
    const lavender = this.glow(0xe7c1ff, 0.88);
    for (let i = 0; i < 9; i++) {
      this.mesh(this.orbStars, star, i % 3 === 0 ? lavender : cyan, 0, 0, 0);
    }
  }

  private buildFlowers(gold: MeshStandardMaterial, star: BufferGeometry): void {
    const stand = this.stand('water_flowers', INTERIOR_SPOTS.flowers);
    const planter = this.trackGeometry(new CylinderGeometry(1.22, 0.91, 0.94, 14));
    const soil = this.trackGeometry(new CylinderGeometry(1.13, 1.13, 0.08, 14));
    const rim = this.trackGeometry(new TorusGeometry(1.16, 0.072, 6, 28));
    this.mesh(stand, planter, this.color(0x55836e, 0.22), 0, 0.49, 0);
    this.mesh(stand, soil, this.color(0x423643), 0, 0.94, 0);
    this.mesh(stand, rim, gold, 0, 0.97, 0).rotation.x = Math.PI / 2;
    const bottomBand = this.mesh(stand, rim, gold, 0, 0.18, 0);
    bottomBand.rotation.x = Math.PI / 2;
    bottomBand.scale.set(0.83, 0.83, 0.83);
    const green = this.color(0x347a57);
    const leaf = this.trackGeometry(new SphereGeometry(1, 10, 6));
    const stalk = this.trackGeometry(new CylinderGeometry(0.035, 0.046, 1, 7));
    const petal = this.trackGeometry(new SphereGeometry(1, 12, 8));
    const colors = [this.color(0xf483af), this.color(0xbc82ee), this.color(0xffbe83)];
    const flowers = [
      [-0.64, -0.31, 0.78],
      [0.05, -0.47, 1.06],
      [0.65, -0.18, 0.84],
      [-0.36, 0.46, 0.66],
      [0.39, 0.48, 0.72],
    ] as const;
    for (let i = 0; i < flowers.length; i++) {
      const [x, z, height] = flowers[i]!;
      const stem = this.mesh(stand, stalk, green, x, 0.98 + height / 2, z);
      stem.scale.y = height;
      for (const side of [-1, 1]) {
        const blade = this.mesh(stand, leaf, green, x + side * 0.12, 1.1 + height * 0.3, z);
        blade.scale.set(0.25, 0.066, 0.13);
        blade.rotation.z = side * 0.46;
        blade.rotation.y = i * 0.7;
      }
      const blossom = new Group();
      blossom.position.set(x, 0.98 + height, z);
      blossom.rotation.y = i * 0.74;
      stand.add(blossom);
      this.blossoms.push(blossom);
      const heart = this.mesh(blossom, petal, gold, 0, 0.045, 0);
      heart.scale.set(0.115, 0.083, 0.115);
      for (let j = 0; j < 5; j++) {
        const a = (j / 5) * TAU;
        const p = this.mesh(
          blossom,
          petal,
          colors[i % colors.length]!,
          Math.sin(a) * 0.21,
          0,
          Math.cos(a) * 0.21,
        );
        p.scale.set(0.15, 0.079, 0.235);
        p.rotation.set(0.24, a, 0, 'YXZ');
      }
    }

    const tin = this.color(0x52b8aa, 0.3);
    const tinRim = this.trackGeometry(new TorusGeometry(0.19, 0.025, 6, 16));
    const tinBody = this.trackGeometry(new CylinderGeometry(0.19, 0.24, 0.32, 12));
    const spout = this.trackGeometry(new CylinderGeometry(0.046, 0.076, 0.36, 8));
    const spoutTip = this.trackGeometry(new CylinderGeometry(0.094, 0.054, 0.075, 10));
    this.wateringCan.position.set(0.69, 1.15, 0.3);
    stand.add(this.wateringCan);
    this.mesh(this.wateringCan, tinBody, tin, 0, 0, 0);
    this.mesh(this.wateringCan, tinRim, gold, 0, 0.17, 0).rotation.x = Math.PI / 2;
    this.mesh(this.wateringCan, tinRim, tin, 0, 0.02, 0.2).rotation.y = Math.PI / 2;
    this.mesh(this.wateringCan, spout, tin, 0, 0.035, -0.26).rotation.x = -1.23;
    this.mesh(this.wateringCan, spoutTip, gold, 0, 0.094, -0.45).rotation.x = -1.23;

    this.effect(this.flowerDroplets, stand);
    this.effect(this.flowerSparks, stand);
    const dew = this.trackGeometry(new SphereGeometry(0.105, 8, 6));
    const nectar = this.glow(0xffd3a9, 0.84);
    for (let i = 0; i < 8; i++) {
      this.mesh(this.flowerDroplets, dew, this.flowerWater, 0, 0, 0).scale.y = 1.9;
      this.mesh(this.flowerSparks, star, nectar, 0, 0, 0);
    }
  }

  private buildLantern(gold: MeshStandardMaterial, star: BufferGeometry): void {
    const stand = this.stand('release_lantern', INTERIOR_SPOTS.lantern);
    this.pedestal(stand, this.color(0x824a72, 0.22), gold, 1.66, 0.85);
    this.lantern.position.y = LANTERN_REST_Y;
    stand.add(this.lantern);
    const outline = [
      [0.41, -0.54],
      [0.42, -0.46],
      [0.54, -0.16],
      [0.55, 0.16],
      [0.46, 0.46],
      [0.33, 0.59],
    ].map(([r, y]) => new Vector2(r!, y!));
    const paper = this.trackGeometry(new LatheGeometry(outline, 12));
    this.mesh(this.lantern, paper, this.lanternPaper, 0, 0, 0);
    const rim = this.trackGeometry(new TorusGeometry(0.41, 0.038, 6, 18));
    this.mesh(this.lantern, rim, this.lanternFrame, 0, -0.53, 0).rotation.x = Math.PI / 2;
    const cap = this.mesh(this.lantern, rim, this.lanternFrame, 0, 0.58, 0);
    cap.rotation.x = Math.PI / 2;
    cap.scale.setScalar(0.82);
    const midBand = this.mesh(this.lantern, rim, this.lanternFrame, 0, 0.1, 0);
    midBand.rotation.x = Math.PI / 2;
    midBand.scale.setScalar(1.33);
    const ember = this.mesh(this.lantern, star, this.lanternGlow, 0, -0.19, 0);
    ember.scale.set(0.29, 0.54, 0.29);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU;
      const motif = this.mesh(
        this.lantern,
        star,
        this.lanternFrame,
        Math.cos(a) * 0.51,
        -0.12,
        Math.sin(a) * 0.51,
      );
      motif.scale.set(0.16, 0.22, 0.04);
      motif.rotation.y = Math.PI / 2 - a;
    }
    this.effect(this.lanternSparks, stand);
    for (let i = 0; i < 8; i++) {
      this.mesh(
        this.lanternSparks,
        star,
        this.glow(i % 2 === 0 ? 0xffda97 : 0xffa779, 0.84),
        0,
        0,
        0,
      );
    }
  }

  draw(elapsed: number, activity: CastleInteractionKind | undefined, time: number): void {
    this.drawBook(elapsed, activity === 'read_spellbook' ? time : -1);
    this.drawCrystal(elapsed, activity === 'gaze_crystal' ? time : -1);
    this.drawFlowers(elapsed, activity === 'water_flowers' ? time : -1);
    this.drawLantern(elapsed, activity === 'release_lantern' ? time : -1);
  }

  private drawBook(elapsed: number, time: number): void {
    const envelope = ease(0.12, 0.56, time) * (1 - ease(3.04, 3.55, time));
    this.book.position.y = BOOK_REST_Y + Math.sin(elapsed * 2) * 0.08 + envelope * 0.21;
    this.book.rotation.set(
      0.09 + Math.sin(elapsed * 1.7) * 0.025 - envelope * 0.09,
      0,
      Math.sin(elapsed * 1.3) * 0.03,
    );
    const turning = ease(SPELLBOOK_PAGE_TURN_SEC - 0.22, SPELLBOOK_PAGE_TURN_SEC + 0.28, time);
    this.bookTurnPage.visible = turning > 0 && turning < 1;
    this.bookTurnPage.rotation.z = turning * Math.PI;
    this.bookRunes.visible = envelope > 0.01;
    if (!this.bookRunes.visible) return;
    for (let i = 0; i < this.bookRunes.children.length; i++) {
      const rune = this.bookRunes.children[i]!;
      const angle = (i / 7) * TAU + time * 1.55;
      rune.position.set(
        Math.cos(angle) * (0.9 + envelope * 0.56),
        this.book.position.y + 0.55 + i * 0.21 * envelope,
        Math.sin(angle) * 0.65,
      );
      rune.rotation.y = angle;
    }
  }

  private drawCrystal(elapsed: number, time: number): void {
    const energy =
      ease(CRYSTAL_SPARKLE_START_SEC - 0.24, CRYSTAL_SPARKLE_START_SEC + 0.18, time) *
      (1 - ease(3, 3.55, time));
    this.orbCore.rotation.set(elapsed * 0.32, elapsed * 0.66 + energy * 0.4, 0);
    this.orbCore.scale.setScalar(1 + energy * 0.19);
    this.orbGlass.emissiveIntensity = 0.3 + energy * 0.44;
    this.orbStars.visible = energy > 0.01;
    if (!this.orbStars.visible) return;
    for (let i = 0; i < this.orbStars.children.length; i++) {
      const star = this.orbStars.children[i]!;
      const a = (i / 9) * TAU + time * (1.65 + (i % 2) * 0.22);
      const radius = 0.65 + (0.63 + (i % 3) * 0.15) * energy;
      star.position.set(
        Math.cos(a) * radius,
        ORB_Y + Math.sin(a * 1.3 + i) * 0.83 * energy,
        Math.sin(a) * radius,
      );
      star.rotation.set(a * 0.45, a, -a * 0.16);
      const size = (0.095 + 0.065 * (0.5 + 0.5 * Math.sin(time * 5.5 + i))) * energy;
      star.scale.set(size, size * 1.85, size);
    }
  }

  private drawFlowers(elapsed: number, time: number): void {
    for (let i = 0; i < this.blossoms.length; i++) {
      const delay = FLOWER_BLOOM_START_SEC + i * 0.09;
      const opening = ease(delay, delay + 0.65, time) * (1 - ease(3.15, 3.74, time));
      const blossom = this.blossoms[i]!;
      blossom.scale.set(0.66 + opening * 0.51, 1.04 - opening * 0.12, 0.66 + opening * 0.51);
      blossom.rotation.z = Math.sin(elapsed * 1.9 + i) * (0.06 + opening * 0.09);
    }
    const trickle = ease(0.62, 0.83, time) * (1 - ease(1.83, 2.11, time));
    const lifted = ease(0.2, 0.72, time) * (1 - ease(2.05, 2.58, time));
    this.wateringCan.position.set(0.69 * (1 - lifted), 1.15 + 1.72 * lifted, 0.3 + 1.26 * lifted);
    this.wateringCan.rotation.x = -0.13 * lifted - 0.43 * trickle;
    const sparkle =
      ease(FLOWER_BLOOM_START_SEC, FLOWER_BLOOM_START_SEC + 0.36, time) * (1 - ease(3, 3.72, time));
    this.flowerDroplets.visible = trickle > 0.01;
    this.flowerSparks.visible = sparkle > 0.01;
    this.flowerWater.opacity = trickle * 0.85;
    if (this.flowerDroplets.visible) {
      for (let i = 0; i < this.flowerDroplets.children.length; i++) {
        const t = (time * 1.75 + i / 8) % 1;
        const drop = this.flowerDroplets.children[i]!;
        drop.position.set(
          this.wateringCan.position.x + Math.sin(i * 2.4) * t * 0.8,
          this.wateringCan.position.y - 0.15 - 1.49 * t * t,
          this.wateringCan.position.z - 0.4 - 1.57 * t,
        );
        drop.rotation.x = -0.42;
      }
    }
    if (this.flowerSparks.visible) {
      for (let i = 0; i < this.flowerSparks.children.length; i++) {
        const a = i * 2.4 + time * 1.45;
        const t = (time * 0.83 + i / 8) % 1;
        const spark = this.flowerSparks.children[i]!;
        spark.position.set(Math.cos(a) * (0.67 + t * 0.44), 1.55 + t * 1.32, Math.sin(a) * 0.87);
        spark.scale.setScalar(sparkle * Math.sin(t * Math.PI) * 0.15);
        spark.rotation.y = a;
      }
    }
  }

  private drawLantern(elapsed: number, time: number): void {
    const flying = time >= LANTERN_LIFT_START_SEC;
    if (!flying && this.lanternReleased) this.lanternReturnAt = elapsed;
    this.lanternReleased = flying;
    const flight = ease(LANTERN_LIFT_START_SEC, LANTERN_END_SEC - 0.12, time);
    const fade = flying
      ? 1 - ease(LANTERN_END_SEC - 0.93, LANTERN_END_SEC - 0.08, time)
      : ease(0.05, 0.55, elapsed - this.lanternReturnAt);
    this.lantern.visible = fade > 0.01;
    this.lanternPaper.opacity = fade;
    this.lanternFrame.opacity = fade;
    this.lanternPaper.depthWrite = fade >= 0.99;
    this.lanternFrame.depthWrite = fade >= 0.99;
    this.lanternGlow.opacity = fade * (0.66 + 0.12 * Math.sin(elapsed * 10));
    this.lantern.position.set(-flight * 0.42, LANTERN_REST_Y + flight * 6.8, -flight * 0.55);
    this.lantern.rotation.set(
      flight * 0.12,
      flight * 1.6,
      Math.sin(elapsed * 2.7) * (0.018 + flight * 0.16),
    );
    const trail = ease(LANTERN_LIFT_START_SEC, LANTERN_LIFT_START_SEC + 0.32, time) * fade;
    this.lanternSparks.visible = trail > 0.01;
    if (!this.lanternSparks.visible) return;
    for (let i = 0; i < this.lanternSparks.children.length; i++) {
      const drift = (elapsed * 0.75 + i / 8) % 1;
      const angle = i * 2.4 + elapsed * 1.4;
      const mote = this.lanternSparks.children[i]!;
      mote.position.set(
        this.lantern.position.x + Math.sin(angle) * (0.24 + drift * 0.47),
        this.lantern.position.y - 0.38 - drift * 1.86,
        this.lantern.position.z + Math.cos(angle) * (0.24 + drift * 0.47),
      );
      mote.scale.setScalar(Math.sin(drift * Math.PI) * 0.16 * trail);
    }
  }

  dispose(): void {
    for (const geometry of this.geometries) geometry.dispose();
    for (const material of this.materials) material.dispose();
    this.root.clear();
  }
}
