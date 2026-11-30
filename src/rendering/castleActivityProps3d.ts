import {
  AdditiveBlending,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  FrontSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NormalBlending,
  OctahedronGeometry,
  PlaneGeometry,
  PointLight,
  RingGeometry,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  TorusGeometry,
  type BufferGeometry,
  type Material,
  type Object3D,
} from 'three';
import {
  CASTLE_ACTIVITIES,
  CASTLE_ROYAL_SETS,
  INTERIOR_SPOTS,
  SIGNATURE_PALACE_KINDS,
  castleActivityPerformTicks,
} from '../core/castleInterior';
import type {
  CastleInteractionKind,
  CastleInteriorZone,
  GameState,
  ShelterKind,
} from '../core/types';
import {
  CAKE_BITE_SEC,
  CAKE_CANDLES_OUT,
  CAKE_CHAIR_POS,
  CAKE_CHAIR_SEAT_Y,
  CAKE_EAT_START,
  CAKE_POS,
  CHEST_POS,
  CHEST_YAW,
  HARP_POS,
  HARP_STOOL_POS,
  STOOL_TOP_Y,
  SWING_PIVOT_Y,
  SWING_POS,
  SWING_ROPE_LEN,
  WARDROBE_POS,
  swingAngle,
} from './castleActivityLayout';
import { CastleEnchantedProps3D } from './castleEnchantedProps3d';

export interface ActivityPropsPalette {
  readonly trimGoldHex: number;
  readonly carpetHex: number;
  readonly carpetBorderHex: number;
  readonly wallLowerHex: number;
  readonly wallUpperHex: number;
  readonly windowGlowHex: number;
}

interface HintMarker {
  readonly zone: CastleInteriorZone;
  readonly ringMesh: Mesh;
  readonly ringMat: MeshBasicMaterial;
  readonly sprite: Sprite | null;
  readonly spriteBaseY: number;
}

export class CastleActivityProps3D {
  readonly root = new Group();

  private readonly geometries: BufferGeometry[] = [];
  private readonly materials: Material[] = [];
  private readonly textures: CanvasTexture[] = [];
  private readonly lights: PointLight[] = [];

  // Cake & party
  private cakeTopGroup: Group | null = null;
  private readonly candleFlames: Mesh[] = [];
  private candleLight: PointLight | null = null;
  private readonly smokePuffs: Mesh[] = [];
  private readonly smokeMats: MeshBasicMaterial[] = [];
  private readonly balloons: { readonly group: Group; readonly baseY: number }[] = [];

  // Wardrobe
  private doorLeftPivot: Group | null = null;
  private doorRightPivot: Group | null = null;
  private wardrobeOpen = 0;
  private fittingRingMat: MeshBasicMaterial | null = null;
  private readonly fittingHearts: Mesh[] = [];

  // Harp
  private readonly harpStrings: Mesh[] = [];
  private harpStringMat: MeshBasicMaterial | null = null;
  private readonly musicNotes: { readonly group: Group; readonly phase: number }[] = [];

  // Chest
  private chestLidPivot: Group | null = null;
  private chestOpen = 0;
  private chestCoinsGroup: Group | null = null;
  private readonly chestGems: {
    readonly mesh: Mesh;
    readonly baseY: number;
    readonly phase: number;
  }[] = [];
  private chestLight: PointLight | null = null;

  // Swing
  private swingPivotGroup: Group | null = null;

  // Vanity & Throne aura
  private vanitySparklesGroup: Group | null = null;
  private readonly vanityOrbitGems: Mesh[] = [];
  private vanityGlowMat: MeshBasicMaterial | null = null;
  private throneAuraMat: MeshBasicMaterial | null = null;
  private throneAuraMesh: Mesh | null = null;

  // Zone hints
  private readonly hintMarkers: HintMarker[] = [];
  private readonly activityHitTargets: Object3D[] = [];
  private enchantedProps: CastleEnchantedProps3D | null = null;

  constructor() {
    this.root.name = 'castleActivityProps3D';
  }

  getActivityHitTargets(): Object3D[] {
    return this.activityHitTargets;
  }

  addInteractive(kind: CastleInteractionKind, ...objects: Object3D[]): void {
    for (const object of objects) {
      object.userData['castleActivity'] = kind;
      this.activityHitTargets.push(object);
      this.root.add(object);
    }
  }

  private trackGeo<T extends BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private stdMat(
    color: number,
    opts?: {
      emissive?: number;
      emissiveIntensity?: number;
      roughness?: number;
      metalness?: number;
      side?: typeof DoubleSide;
    },
  ): MeshStandardMaterial {
    return this.trackMat(
      new MeshStandardMaterial({
        color,
        emissive: opts?.emissive ?? 0x000000,
        emissiveIntensity: opts?.emissiveIntensity ?? 0.25,
        roughness: opts?.roughness ?? 0.35,
        metalness: opts?.metalness ?? 0.2,
        side: opts?.side ?? FrontSide,
        fog: false,
      }),
    );
  }

  private basicMat(
    color: number,
    opts?: {
      transparent?: boolean;
      opacity?: number;
      additive?: boolean;
      side?: typeof DoubleSide;
      depthWrite?: boolean;
    },
  ): MeshBasicMaterial {
    return this.trackMat(
      new MeshBasicMaterial({
        color,
        transparent: opts?.transparent ?? false,
        opacity: opts?.opacity ?? 1,
        blending: opts?.additive ? AdditiveBlending : NormalBlending,
        side: opts?.side ?? FrontSide,
        depthWrite: opts?.depthWrite ?? !opts?.transparent,
        fog: false,
      }),
    );
  }

  private makeTextTexture(
    width: number,
    height: number,
    drawFn: (ctx: CanvasRenderingContext2D) => void,
  ): CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    drawFn(ctx);
    const tex = new CanvasTexture(canvas);
    tex.colorSpace = SRGBColorSpace;
    this.textures.push(tex);
    return tex;
  }

  clear(): void {
    this.root.clear();
    this.enchantedProps?.dispose();
    this.enchantedProps = null;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    for (const l of this.lights) l.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.lights.length = 0;

    this.cakeTopGroup = null;
    this.candleFlames.length = 0;
    this.candleLight = null;
    this.smokePuffs.length = 0;
    this.smokeMats.length = 0;
    this.balloons.length = 0;
    this.doorLeftPivot = null;
    this.doorRightPivot = null;
    this.wardrobeOpen = 0;
    this.fittingRingMat = null;
    this.fittingHearts.length = 0;
    this.harpStrings.length = 0;
    this.harpStringMat = null;
    this.musicNotes.length = 0;
    this.chestLidPivot = null;
    this.chestOpen = 0;
    this.chestCoinsGroup = null;
    this.chestGems.length = 0;
    this.chestLight = null;
    this.swingPivotGroup = null;
    this.vanitySparklesGroup = null;
    this.vanityOrbitGems.length = 0;
    this.vanityGlowMat = null;
    this.throneAuraMat = null;
    this.throneAuraMesh = null;
    this.hintMarkers.length = 0;
    this.activityHitTargets.length = 0;
  }

  build(_kind: ShelterKind, pal: ActivityPropsPalette): void {
    this.clear();

    const goldMat = this.stdMat(pal.trimGoldHex, {
      emissive: pal.trimGoldHex,
      emissiveIntensity: 0.25,
      metalness: 0.55,
      roughness: 0.28,
    });
    const velvetMat = this.stdMat(pal.carpetHex, {
      emissive: pal.carpetHex,
      emissiveIntensity: 0.14,
      roughness: 0.6,
    });
    const creamMat = this.stdMat(0xfff6fb, { roughness: 0.35 });

    this.buildBirthdayCorner(pal, goldMat, velvetMat, creamMat);
    this.buildWardrobe(goldMat, creamMat);
    this.buildHarpAndStool(goldMat, velvetMat);
    this.buildTreasureChest(goldMat);
    this.buildSwing(pal, goldMat);
    this.buildVanityAndThroneAuras();
    this.enchantedProps = new CastleEnchantedProps3D(goldMat);
    this.root.add(this.enchantedProps.root);
    this.activityHitTargets.push(...this.enchantedProps.hitTargets);
    this.buildHintMarkers(pal);
  }

  private buildBirthdayCorner(
    pal: ActivityPropsPalette,
    goldMat: MeshStandardMaterial,
    velvetMat: MeshStandardMaterial,
    creamMat: MeshStandardMaterial,
  ): void {
    // 1. Head dining chair at CAKE_CHAIR_POS (seat top at CAKE_CHAIR_SEAT_Y = 1.6)
    const cx = CAKE_CHAIR_POS.x;
    const cz = CAKE_CHAIR_POS.z;
    const chairGroup = new Group();
    chairGroup.position.set(cx, 0, cz);

    const seatGeo = this.trackGeo(new BoxGeometry(2.3, 0.32, 2.0));
    const seat = new Mesh(seatGeo, goldMat);
    seat.position.set(0, CAKE_CHAIR_SEAT_Y - 0.16, 0);
    chairGroup.add(seat);

    const cushionGeo = this.trackGeo(new BoxGeometry(2.05, 0.14, 1.75));
    const cushion = new Mesh(cushionGeo, velvetMat);
    cushion.position.set(0, CAKE_CHAIR_SEAT_Y - 0.04, 0.04);
    chairGroup.add(cushion);

    const legGeo = this.trackGeo(new CylinderGeometry(0.11, 0.09, CAKE_CHAIR_SEAT_Y - 0.28, 10));
    for (const lx of [-0.95, 0.95]) {
      for (const lz of [-0.82, 0.82]) {
        const leg = new Mesh(legGeo, goldMat);
        leg.position.set(lx, (CAKE_CHAIR_SEAT_Y - 0.28) / 2, lz);
        chairGroup.add(leg);
      }
    }

    const backGeo = this.trackGeo(new BoxGeometry(2.3, 4.0, 0.35));
    const backPanel = new Mesh(backGeo, velvetMat);
    backPanel.position.set(0, CAKE_CHAIR_SEAT_Y + 2.0, -1.0);
    chairGroup.add(backPanel);

    const backFrameGeo = this.trackGeo(new BoxGeometry(2.5, 4.2, 0.25));
    const backFrame = new Mesh(backFrameGeo, goldMat);
    backFrame.position.set(0, CAKE_CHAIR_SEAT_Y + 2.0, -1.06);
    chairGroup.add(backFrame);

    const heartMat = this.stdMat(0xff5ca8, { emissive: 0xff5ca8, emissiveIntensity: 0.35 });
    const heartGeo = this.trackGeo(new OctahedronGeometry(0.45, 0));
    const heart = new Mesh(heartGeo, heartMat);
    heart.scale.set(1.2, 1.1, 0.5);
    heart.position.set(0, CAKE_CHAIR_SEAT_Y + 4.3, -1.0);
    chairGroup.add(heart);

    this.addInteractive('eat_cake', chairGroup);

    // 2. Birthday Cake at CAKE_POS
    const cakeRoot = new Group();
    cakeRoot.position.set(CAKE_POS.x, CAKE_POS.y, CAKE_POS.z);

    const pinkCakeMat = this.stdMat(0xff85c0, { emissive: 0xff5ca8, emissiveIntensity: 0.16 });
    const berryMat = this.stdMat(0xff2a55, { emissive: 0xff2a55, emissiveIntensity: 0.2 });

    const tier1Geo = this.trackGeo(new CylinderGeometry(0.85, 0.88, 0.6, 20));
    const tier1 = new Mesh(tier1Geo, pinkCakeMat);
    tier1.position.y = 0.3;
    cakeRoot.add(tier1);

    const dripGeo = this.trackGeo(new TorusGeometry(0.84, 0.08, 8, 24));
    const drip = new Mesh(dripGeo, creamMat);
    drip.rotation.x = Math.PI / 2;
    drip.position.y = 0.58;
    cakeRoot.add(drip);

    const berryGeo = this.trackGeo(new SphereGeometry(0.085, 8, 8));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const b = new Mesh(berryGeo, berryMat);
      b.position.set(Math.cos(a) * 0.72, 0.65, Math.sin(a) * 0.72);
      cakeRoot.add(b);
    }

    const cakeTop = new Group();
    cakeTop.position.y = 0.6;
    const tier2Geo = this.trackGeo(new CylinderGeometry(0.58, 0.6, 0.5, 20));
    const tier2 = new Mesh(tier2Geo, creamMat);
    tier2.position.y = 0.25;
    cakeTop.add(tier2);

    const candleHexes = [0xff4d6d, 0xffd166, 0x7ef8d8, 0x70d6ff, 0xc77dff] as const;
    const candleGeo = this.trackGeo(new CylinderGeometry(0.045, 0.045, 0.42, 10));
    const flameGeo = this.trackGeo(new ConeGeometry(0.06, 0.18, 8));
    const flameMat = this.basicMat(0xffe066, { transparent: true, opacity: 0.95, additive: true });
    const smokeGeo = this.trackGeo(new SphereGeometry(0.08, 8, 6));

    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2;
      const kx = Math.cos(a) * 0.32;
      const kz = Math.sin(a) * 0.32;
      const candle = new Mesh(candleGeo, this.stdMat(candleHexes[i]!));
      candle.position.set(kx, 0.71, kz);
      cakeTop.add(candle);

      const flame = new Mesh(flameGeo, flameMat);
      flame.position.set(kx, 0.99, kz);
      cakeTop.add(flame);
      this.candleFlames.push(flame);

      const sMat = this.basicMat(0xeef5ff, { transparent: true, opacity: 0, depthWrite: false });
      this.smokeMats.push(sMat);
      const puff = new Mesh(smokeGeo, sMat);
      puff.position.set(kx, 0.98, kz);
      puff.visible = false;
      cakeTop.add(puff);
      this.smokePuffs.push(puff);
    }

    const cLight = new PointLight(0xffcf66, 2.0, 6.0, 1.5);
    cLight.position.set(0, 1.35, 0);
    cakeTop.add(cLight);
    this.lights.push(cLight);
    this.candleLight = cLight;

    cakeRoot.add(cakeTop);
    this.cakeTopGroup = cakeTop;
    this.addInteractive('eat_cake', cakeRoot);

    // 3. 5 Glossy Balloons above the birthday corner
    const balloonHexes = [0xff5ca8, 0xffe066, 0x56f6ff, 0xc77dff, 0xff85a1] as const;
    const balloonGeo = this.trackGeo(new SphereGeometry(0.55, 16, 12));
    const knotGeo = this.trackGeo(new ConeGeometry(0.08, 0.12, 8));
    const stringGeo = this.trackGeo(new CylinderGeometry(0.012, 0.012, 1.7, 6));
    const stringMat = this.basicMat(0xfff6dd);

    for (let i = 0; i < 5; i++) {
      const bg = new Group();
      const bx = cx + (i - 2) * 1.15;
      const by = 6.2 + (i % 2) * 0.95;
      const bz = cz - 0.25 + ((i % 3) - 1) * 0.4;
      bg.position.set(bx, by, bz);

      const bMat = this.stdMat(balloonHexes[i]!, {
        emissive: balloonHexes[i]!,
        emissiveIntensity: 0.22,
        roughness: 0.18,
        metalness: 0.12,
      });
      const sphere = new Mesh(balloonGeo, bMat);
      sphere.scale.set(1, 1.2, 1);
      const knot = new Mesh(knotGeo, bMat);
      knot.position.y = -0.68;
      const str = new Mesh(stringGeo, stringMat);
      str.position.y = -1.52;
      bg.add(sphere, knot, str);
      this.root.add(bg);
      this.balloons.push({ group: bg, baseY: by });
    }

    // 4. Bunting of 9 triangle flags across x = 11.5..15.5
    const flagGeo = this.trackGeo(new ConeGeometry(0.24, 0.45, 3));
    for (let i = 0; i < 9; i++) {
      const t = i / 8;
      const fx = 11.5 + t * 4.0;
      const sag = Math.sin(t * Math.PI) * 0.35;
      const flag = new Mesh(
        flagGeo,
        this.stdMat(balloonHexes[i % balloonHexes.length]!, {
          emissive: pal.trimGoldHex,
          emissiveIntensity: 0.15,
        }),
      );
      flag.rotation.x = Math.PI;
      flag.position.set(fx, 6.45 - sag, -11.0);
      this.root.add(flag);
    }

    // 5. Birthday Banner via CanvasTexture
    const bannerTex = this.makeTextTexture(512, 96, (ctx) => {
      const grad = ctx.createLinearGradient(0, 0, 512, 0);
      grad.addColorStop(0, '#ff5ca8');
      grad.addColorStop(0.5, '#ffd166');
      grad.addColorStop(1, '#ff5ca8');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 512, 96);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6;
      ctx.strokeRect(6, 6, 500, 84);
      ctx.fillStyle = '#4a0e2e';
      ctx.font = 'bold 30px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('🎂 CHÚC MỪNG SINH NHẬT 🎂', 256, 48);
    });
    if (bannerTex) {
      const bannerMat = this.trackMat(
        new MeshBasicMaterial({ map: bannerTex, side: DoubleSide, fog: false }),
      );
      const banner = new Mesh(this.trackGeo(new PlaneGeometry(5.0, 0.9)), bannerMat);
      banner.position.set(cx, 7.6, -13.1);
      this.root.add(banner);
    }
  }

  private buildWardrobe(goldMat: MeshStandardMaterial, creamMat: MeshStandardMaterial): void {
    const wx = WARDROBE_POS.x;
    const wz = WARDROBE_POS.z;
    const wGroup = new Group();
    wGroup.position.set(wx, 0, wz);

    // Body (1.5 × 6.2 × 4.4)
    const backWall = new Mesh(this.trackGeo(new BoxGeometry(0.25, 6.2, 4.4)), creamMat);
    backWall.position.set(-0.62, 3.1, 0);
    const sideL = new Mesh(this.trackGeo(new BoxGeometry(1.5, 6.2, 0.22)), creamMat);
    sideL.position.set(0, 3.1, -2.09);
    const sideR = new Mesh(this.trackGeo(new BoxGeometry(1.5, 6.2, 0.22)), creamMat);
    sideR.position.set(0, 3.1, 2.09);
    const topCap = new Mesh(this.trackGeo(new BoxGeometry(1.65, 0.35, 4.65)), goldMat);
    topCap.position.set(0, 6.25, 0);
    const baseCap = new Mesh(this.trackGeo(new BoxGeometry(1.65, 0.35, 4.65)), goldMat);
    baseCap.position.set(0, 0.18, 0);

    // Dark-pink interior backing + hanging rod + 5 mini gowns
    const innerBackMat = this.stdMat(0x7a1c4b, { roughness: 0.7 });
    const innerBack = new Mesh(this.trackGeo(new BoxGeometry(0.08, 5.6, 4.0)), innerBackMat);
    innerBack.position.set(-0.46, 3.1, 0);
    const rod = new Mesh(this.trackGeo(new CylinderGeometry(0.05, 0.05, 3.9, 8)), goldMat);
    rod.rotation.x = Math.PI / 2;
    rod.position.set(0.08, 5.2, 0);

    // Gold crown pediment & heart
    const pediment = new Mesh(this.trackGeo(new OctahedronGeometry(0.45, 0)), goldMat);
    pediment.scale.set(0.6, 1.2, 1.2);
    pediment.position.set(0.5, 6.75, 0);
    const heart = new Mesh(
      this.trackGeo(new SphereGeometry(0.26, 10, 8)),
      this.stdMat(0xff5ca8, { emissive: 0xff5ca8, emissiveIntensity: 0.3 }),
    );
    heart.position.set(0.75, 6.3, 0);

    wGroup.add(backWall, sideL, sideR, topCap, baseCap, innerBack, rod, pediment, heart);

    const miniGownGeo = this.trackGeo(new ConeGeometry(0.32, 1.35, 12));
    const miniBodiceGeo = this.trackGeo(new SphereGeometry(0.16, 10, 8));
    for (let i = 0; i < 5; i++) {
      const k = SIGNATURE_PALACE_KINDS[i % SIGNATURE_PALACE_KINDS.length]!;
      const hex = CASTLE_ROYAL_SETS[k].gownPrimaryHex;
      const gMat = this.stdMat(hex, { emissive: hex, emissiveIntensity: 0.25 });
      const gz = -1.4 + i * 0.7;
      const skirt = new Mesh(miniGownGeo, gMat);
      skirt.position.set(0.08, 4.15, gz);
      const top = new Mesh(miniBodiceGeo, gMat);
      top.position.set(0.08, 4.88, gz);
      wGroup.add(skirt, top);
    }

    // Twin door pivots at front corners (world x = -16.85, z = 3 ± 2.2 -> local x = 0.75, z = ±2.2)
    const doorGeo = this.trackGeo(new BoxGeometry(0.12, 5.8, 2.15));
    const mirrorGeo = this.trackGeo(new CircleGeometry(0.55, 16));
    const mirrorMat = this.basicMat(0xb8f4ff, { side: DoubleSide });
    const knobGeo = this.trackGeo(new SphereGeometry(0.11, 10, 8));

    const buildDoor = (pivot: Group, zSign: -1 | 1): void => {
      pivot.position.set(0.75, 3.1, zSign * 2.2);
      const panel = new Mesh(doorGeo, creamMat);
      panel.position.set(0, 0, -zSign * 1.075);
      const mirror = new Mesh(mirrorGeo, mirrorMat);
      mirror.rotation.y = Math.PI / 2;
      mirror.position.set(0.08, 0.65, -zSign * 1.075);
      const knob = new Mesh(knobGeo, goldMat);
      knob.position.set(0.1, -0.1, -zSign * 1.92);
      pivot.add(panel, mirror, knob);
      wGroup.add(pivot);
    };

    const leftDoor = new Group();
    const rightDoor = new Group();
    buildDoor(leftDoor, -1);
    buildDoor(rightDoor, 1);
    this.doorLeftPivot = leftDoor;
    this.doorRightPivot = rightDoor;
    this.addInteractive('change_outfit', wGroup);

    // Fitting rug at anchor (-15, 3)
    const rugMat = this.stdMat(0xff85c0, { emissive: 0xff5ca8, emissiveIntensity: 0.16 });
    const rug = new Mesh(this.trackGeo(new CylinderGeometry(1.7, 1.7, 0.04, 28)), rugMat);
    rug.position.set(-15, 0.02, 3);
    this.root.add(rug);

    const fRingMat = this.basicMat(0xffe066, {
      transparent: true,
      opacity: 0.4,
      additive: true,
      side: DoubleSide,
      depthWrite: false,
    });
    this.fittingRingMat = fRingMat;
    const fRing = new Mesh(this.trackGeo(new RingGeometry(1.68, 1.92, 32)), fRingMat);
    fRing.rotation.x = -Math.PI / 2;
    fRing.position.set(-15, 0.05, 3);
    this.root.add(fRing);

    const heartGeo = this.trackGeo(new OctahedronGeometry(0.22, 0));
    const fhMat = this.basicMat(0xff7ac8, { transparent: true, opacity: 0.85, additive: true });
    for (let i = 0; i < 3; i++) {
      const h = new Mesh(heartGeo, fhMat);
      h.visible = false;
      this.root.add(h);
      this.fittingHearts.push(h);
    }
  }

  private buildHarpAndStool(goldMat: MeshStandardMaterial, velvetMat: MeshStandardMaterial): void {
    const hx = HARP_POS.x;
    const hz = HARP_POS.z;

    const base = new Mesh(this.trackGeo(new CylinderGeometry(1.3, 1.5, 0.45, 14)), goldMat);
    base.position.set(hx, 0.22, hz);
    const pillar = new Mesh(this.trackGeo(new CylinderGeometry(0.22, 0.3, 5.4, 10)), goldMat);
    pillar.position.set(hx - 0.8, 2.9, hz);
    const arch = new Mesh(
      this.trackGeo(new TorusGeometry(2.2, 0.22, 8, 24, Math.PI * 0.85)),
      goldMat,
    );
    arch.position.set(hx + 0.6, 3.4, hz);
    arch.rotation.z = Math.PI * 0.6;
    this.addInteractive('play_harp', base, pillar, arch);

    const strMat = this.basicMat(0xffe89e, {
      transparent: true,
      opacity: 0.72,
      additive: true,
    });
    this.harpStringMat = strMat;
    const strGeo = this.trackGeo(new CylinderGeometry(0.018, 0.018, 3.8, 6));
    for (let i = 0; i < 9; i++) {
      const s = new Mesh(strGeo, strMat);
      const ox = -0.5 + i * 0.22;
      const hScale = 1.05 - i * 0.065;
      s.scale.y = hScale;
      s.position.set(hx + ox, 0.45 + 1.9 * hScale, hz);
      this.addInteractive('play_harp', s);
      this.harpStrings.push(s);
    }

    // 6 floating music notes
    const noteHeadGeo = this.trackGeo(new SphereGeometry(0.16, 10, 8));
    const noteStemGeo = this.trackGeo(new CylinderGeometry(0.03, 0.03, 0.55, 6));
    const noteFlagGeo = this.trackGeo(new BoxGeometry(0.22, 0.08, 0.04));
    const noteMat = this.basicMat(0xffe066, { transparent: true, opacity: 0.9, additive: true });

    for (let i = 0; i < 6; i++) {
      const ng = new Group();
      const head = new Mesh(noteHeadGeo, noteMat);
      head.scale.set(1.2, 0.85, 0.8);
      const stem = new Mesh(noteStemGeo, noteMat);
      stem.position.set(0.13, 0.28, 0);
      const flag = new Mesh(noteFlagGeo, noteMat);
      flag.position.set(0.23, 0.5, 0);
      ng.add(head, stem, flag);
      ng.visible = false;
      this.root.add(ng);
      this.musicNotes.push({ group: ng, phase: i / 6 });
    }

    // Harp stool at HARP_STOOL_POS with top at STOOL_TOP_Y (1.16)
    const stoolBase = new Mesh(this.trackGeo(new CylinderGeometry(0.65, 0.85, 0.88, 14)), goldMat);
    stoolBase.position.set(HARP_STOOL_POS.x, 0.44, HARP_STOOL_POS.z);
    const stoolCushion = new Mesh(
      this.trackGeo(new CylinderGeometry(0.92, 0.85, 0.28, 16)),
      velvetMat,
    );
    stoolCushion.position.set(HARP_STOOL_POS.x, STOOL_TOP_Y - 0.14, HARP_STOOL_POS.z);
    this.addInteractive('play_harp', stoolBase, stoolCushion);
  }

  private buildTreasureChest(goldMat: MeshStandardMaterial): void {
    const chestGroup = new Group();
    chestGroup.position.set(CHEST_POS.x, 0, CHEST_POS.z);
    chestGroup.rotation.y = CHEST_YAW;

    const woodMat = this.stdMat(0x7c4722, { roughness: 0.55 });
    const lidWoodMat = this.stdMat(0x9c5a2b, { roughness: 0.5 });

    const body = new Mesh(this.trackGeo(new BoxGeometry(2.8, 1.45, 1.9)), woodMat);
    body.position.y = 0.725;
    chestGroup.add(body);

    const bandGeo = this.trackGeo(new BoxGeometry(0.22, 1.48, 1.96));
    for (const bx of [-1.05, 1.05]) {
      const band = new Mesh(bandGeo, goldMat);
      band.position.set(bx, 0.74, 0);
      chestGroup.add(band);
    }

    const lock = new Mesh(this.trackGeo(new BoxGeometry(0.42, 0.48, 0.16)), goldMat);
    lock.position.set(0, 1.15, 0.96);
    chestGroup.add(lock);

    const lidPivot = new Group();
    lidPivot.position.set(0, 1.45, -0.95);
    const lid = new Mesh(
      this.trackGeo(new CylinderGeometry(0.95, 0.95, 2.8, 16, 1, false, 0, Math.PI)),
      lidWoodMat,
    );
    lid.rotation.z = Math.PI / 2;
    lid.position.set(0, 0, 0.95);
    lidPivot.add(lid);
    chestGroup.add(lidPivot);
    this.chestLidPivot = lidPivot;

    const coinsGroup = new Group();
    const coinHeap = new Mesh(
      this.trackGeo(new SphereGeometry(0.95, 12, 8)),
      this.stdMat(0xffd700, { emissive: 0xffaa00, emissiveIntensity: 0.45, metalness: 0.7 }),
    );
    coinHeap.scale.set(1.22, 0.45, 0.78);
    coinHeap.position.set(0, 1.35, 0);
    coinsGroup.add(coinHeap);
    chestGroup.add(coinsGroup);
    this.chestCoinsGroup = coinsGroup;

    const gemHexes = [0xff4d6d, 0x56f6ff, 0xffe066, 0xc77dff, 0x7be856, 0xff85c0] as const;
    const gemGeo = this.trackGeo(new OctahedronGeometry(0.24, 0));
    for (let i = 0; i < 6; i++) {
      const gMat = this.basicMat(gemHexes[i]!);
      const gem = new Mesh(gemGeo, gMat);
      const gx = -0.85 + i * 0.34;
      const gz = (i % 2 === 0 ? -1 : 1) * 0.25;
      const baseY = 1.68;
      gem.position.set(gx, baseY, gz);
      chestGroup.add(gem);
      this.chestGems.push({ mesh: gem, baseY, phase: i * 1.1 });
    }

    const cLight = new PointLight(0xffd700, 0, 7.5, 1.4);
    cLight.position.set(0, 2.1, 0);
    chestGroup.add(cLight);
    this.lights.push(cLight);
    this.chestLight = cLight;

    this.addInteractive('open_chest', chestGroup);

    // Static small decorative chest nearby at (16.4, 12)
    const smallChest = new Mesh(this.trackGeo(new BoxGeometry(1.9, 1.05, 1.35)), woodMat);
    smallChest.position.set(16.4, 0.525, 12);
    smallChest.rotation.y = 0.4;
    const smallTrim = new Mesh(this.trackGeo(new BoxGeometry(1.96, 0.2, 1.4)), goldMat);
    smallTrim.position.set(16.4, 0.95, 12);
    smallTrim.rotation.y = 0.4;
    this.root.add(smallChest, smallTrim);
  }

  private buildSwing(pal: ActivityPropsPalette, goldMat: MeshStandardMaterial): void {
    const sx = SWING_POS.x;
    const sz = SWING_POS.z;

    const postGeo = this.trackGeo(new CylinderGeometry(0.16, 0.19, 7.2, 10));
    const postL = new Mesh(postGeo, goldMat);
    postL.position.set(sx - 2.1, 3.6, sz);
    const postR = new Mesh(postGeo, goldMat);
    postR.position.set(sx + 2.1, 3.6, sz);

    const topBar = new Mesh(this.trackGeo(new CylinderGeometry(0.15, 0.15, 4.6, 10)), goldMat);
    topBar.rotation.z = Math.PI / 2;
    topBar.position.set(sx, SWING_PIVOT_Y, sz);
    this.addInteractive('swing', postL, postR, topBar);

    const flowerHexes = [0xff85c0, 0xffffff, 0xffe066] as const;
    const flowerGeo = this.trackGeo(new SphereGeometry(0.18, 8, 8));
    for (let i = 0; i < 14; i++) {
      const t = i / 13;
      const fx = sx - 2.0 + t * 4.0;
      const fy = SWING_PIVOT_Y + 0.12 + Math.sin(t * Math.PI * 3) * 0.14;
      const fz = sz + Math.cos(i * 1.4) * 0.14;
      const fl = new Mesh(flowerGeo, this.stdMat(flowerHexes[i % 3]!, { emissive: 0xffb3de }));
      fl.position.set(fx, fy, fz);
      this.root.add(fl);
    }

    const swingGroup = new Group();
    swingGroup.position.set(sx, SWING_PIVOT_Y, sz);

    const ropeGeo = this.trackGeo(new CylinderGeometry(0.055, 0.055, SWING_ROPE_LEN, 8));
    const ropeMat = this.stdMat(pal.trimGoldHex, { emissive: 0xffe066, emissiveIntensity: 0.15 });
    for (const side of [-1, 1] as const) {
      const rope = new Mesh(ropeGeo, ropeMat);
      rope.position.set(side * 0.95, -SWING_ROPE_LEN / 2, 0);
      swingGroup.add(rope);

      for (let w = 0; w < 3; w++) {
        const wreath = new Mesh(flowerGeo, this.stdMat(flowerHexes[(w + (side > 0 ? 1 : 0)) % 3]!));
        wreath.position.set(side * 0.95, -1.5 - w * 1.3, 0.08);
        swingGroup.add(wreath);
      }
    }

    const seatBoard = new Mesh(
      this.trackGeo(new BoxGeometry(2.3, 0.18, 0.95)),
      this.stdMat(pal.carpetHex, { emissive: pal.carpetHex, emissiveIntensity: 0.2 }),
    );
    seatBoard.position.set(0, -SWING_ROPE_LEN, 0);
    swingGroup.add(seatBoard);

    this.addInteractive('swing', swingGroup);
    this.swingPivotGroup = swingGroup;
  }

  private buildVanityAndThroneAuras(): void {
    // Vanity sparkles orbiting (-14, 5.3, -6.3)
    const vGroup = new Group();
    vGroup.position.set(-14, 5.3, -6.3);
    const gemGeo = this.trackGeo(new OctahedronGeometry(0.22, 0));
    const sparkMat = this.basicMat(0xffe066, { transparent: true, opacity: 0.9, additive: true });
    for (let i = 0; i < 8; i++) {
      const m = new Mesh(gemGeo, sparkMat);
      vGroup.add(m);
      this.vanityOrbitGems.push(m);
    }

    const glowMat = this.basicMat(0xff9cf5, {
      transparent: true,
      opacity: 0,
      additive: true,
      side: DoubleSide,
      depthWrite: false,
    });
    this.vanityGlowMat = glowMat;
    const glowPlane = new Mesh(this.trackGeo(new PlaneGeometry(3.7, 5.6)), glowMat);
    glowPlane.position.set(0.15, 0, 0.45);
    glowPlane.rotation.y = 0.42;
    vGroup.add(glowPlane);

    vGroup.visible = false;
    this.root.add(vGroup);
    this.vanitySparklesGroup = vGroup;

    // Throne aura ring at (0, 1.12, -19.5)
    const tMat = this.basicMat(0xffd700, {
      transparent: true,
      opacity: 0,
      additive: true,
      side: DoubleSide,
      depthWrite: false,
    });
    this.throneAuraMat = tMat;
    const tRing = new Mesh(this.trackGeo(new RingGeometry(1.9, 2.5, 36)), tMat);
    tRing.rotation.x = -Math.PI / 2;
    tRing.position.set(0, 1.12, -19.5);
    tRing.visible = false;
    this.root.add(tRing);
    this.throneAuraMesh = tRing;
  }

  private buildHintMarkers(pal: ActivityPropsPalette): void {
    const specs: ReadonlyArray<{
      readonly kind: CastleInteractionKind;
      readonly spot: { readonly x: number; readonly z: number };
      readonly ringY: number;
      readonly spriteY: number;
    }> = [
      { kind: 'sit_throne', spot: INTERIOR_SPOTS.throne, ringY: 1.1, spriteY: 10.6 },
      { kind: 'makeup', spot: INTERIOR_SPOTS.vanity, ringY: 0.05, spriteY: 9.6 },
      { kind: 'change_outfit', spot: INTERIOR_SPOTS.wardrobe, ringY: 0.05, spriteY: 7.4 },
      { kind: 'eat_cake', spot: INTERIOR_SPOTS.banquet, ringY: 0.05, spriteY: 8.0 },
      { kind: 'play_harp', spot: INTERIOR_SPOTS.harp, ringY: 0.05, spriteY: 6.4 },
      { kind: 'open_chest', spot: INTERIOR_SPOTS.chest, ringY: 0.05, spriteY: 3.6 },
      { kind: 'swing', spot: INTERIOR_SPOTS.swing, ringY: 0.05, spriteY: 8.2 },
      { kind: 'read_spellbook', spot: INTERIOR_SPOTS.spellbook, ringY: 0.05, spriteY: 4.55 },
      { kind: 'gaze_crystal', spot: INTERIOR_SPOTS.crystalBall, ringY: 0.05, spriteY: 5.05 },
      { kind: 'water_flowers', spot: INTERIOR_SPOTS.flowers, ringY: 0.05, spriteY: 4.0 },
      { kind: 'release_lantern', spot: INTERIOR_SPOTS.lantern, ringY: 0.05, spriteY: 4.4 },
    ];

    const ringGeo = this.trackGeo(new RingGeometry(1.0, 1.25, 32));
    for (const item of specs) {
      const act = CASTLE_ACTIVITIES[item.kind];
      const rMat = this.basicMat(pal.windowGlowHex, {
        transparent: true,
        opacity: 0.34,
        additive: true,
        side: DoubleSide,
        depthWrite: false,
      });
      const rMesh = new Mesh(ringGeo, rMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(item.spot.x, item.ringY, item.spot.z);
      this.root.add(rMesh);

      let sprite: Sprite | null = null;
      const tex = this.makeTextTexture(128, 128, (ctx) => {
        ctx.clearRect(0, 0, 128, 128);
        ctx.beginPath();
        ctx.arc(64, 64, 52, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(32, 16, 56, 0.72)';
        ctx.fill();
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(255, 224, 102, 0.92)';
        ctx.stroke();
        ctx.font = '60px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(act.emoji, 64, 68);
      });
      if (tex) {
        const sMat = this.trackMat(
          new SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false }),
        );
        sprite = new Sprite(sMat);
        sprite.position.set(item.spot.x, item.spriteY, item.spot.z);
        sprite.scale.set(1.5, 1.5, 1);
        this.addInteractive(item.kind, sprite);
      }

      this.hintMarkers.push({
        zone: act.zone,
        ringMesh: rMesh,
        ringMat: rMat,
        sprite,
        spriteBaseY: item.spriteY,
      });
    }
  }

  draw(elapsed: number, state: GameState, alpha = 0): void {
    const ci = state.castleInterior;
    if (!ci) return;

    const activity = ci.activity ?? null;
    const perfSec = activity ? castleActivityPerformTicks(activity, alpha) * 0.05 : -1;
    const isPerforming = activity !== null && perfSec >= 0;
    this.enchantedProps?.draw(elapsed, activity?.kind, perfSec);

    // 1. Balloons gentle bob
    for (let i = 0; i < this.balloons.length; i++) {
      const b = this.balloons[i]!;
      b.group.position.y = b.baseY + Math.sin(elapsed * 1.3 + i * 1.1) * 0.15;
      b.group.rotation.z = Math.sin(elapsed * 0.9 + i) * 0.06;
    }

    // 2. Birthday Cake candles, smoke & eaten bites
    const eating = isPerforming && activity.kind === 'eat_cake';
    const flamesLit = !eating || perfSec < CAKE_CANDLES_OUT;
    for (let i = 0; i < this.candleFlames.length; i++) {
      const f = this.candleFlames[i]!;
      f.visible = flamesLit;
      if (flamesLit) {
        const flick = 0.85 + 0.25 * Math.sin(elapsed * 16 + i * 1.7);
        f.scale.set(1, flick, 1);
      }
    }
    if (this.candleLight) {
      this.candleLight.intensity = flamesLit ? 1.85 + 0.35 * Math.sin(elapsed * 14) : 0;
    }

    const smokeElapsed = eating ? perfSec - CAKE_CANDLES_OUT : -1;
    const showSmoke = smokeElapsed >= 0 && smokeElapsed < 1.2;
    for (let i = 0; i < this.smokePuffs.length; i++) {
      const puff = this.smokePuffs[i]!;
      const smat = this.smokeMats[i]!;
      puff.visible = showSmoke;
      if (showSmoke) {
        const t = smokeElapsed / 1.2;
        puff.position.y = 0.98 + t * 0.85;
        puff.scale.setScalar(0.8 + t * 1.4);
        smat.opacity = 0.65 * (1 - t);
      }
    }

    if (this.cakeTopGroup) {
      const bites =
        eating && perfSec >= CAKE_EAT_START
          ? Math.min(3, Math.max(0, Math.floor((perfSec - CAKE_EAT_START) / CAKE_BITE_SEC) + 1))
          : 0;
      this.cakeTopGroup.scale.y = 1 - 0.22 * bites;
    }

    // 3. Wardrobe doors & fitting hearts
    const changing = isPerforming && activity.kind === 'change_outfit';
    const targetWardrobe = changing && perfSec < 2.3 ? 1 : 0;
    this.wardrobeOpen += (targetWardrobe - this.wardrobeOpen) * 0.14;
    if (this.doorLeftPivot && this.doorRightPivot) {
      this.doorLeftPivot.rotation.y = this.wardrobeOpen * 1.7;
      this.doorRightPivot.rotation.y = -this.wardrobeOpen * 1.7;
    }
    if (this.fittingRingMat) {
      this.fittingRingMat.opacity = changing
        ? 0.72 + 0.22 * Math.sin(elapsed * 8)
        : 0.28 + 0.08 * Math.sin(elapsed * 2.4);
    }
    for (let i = 0; i < this.fittingHearts.length; i++) {
      const h = this.fittingHearts[i]!;
      h.visible = changing;
      if (changing) {
        const a = elapsed * 3.8 + (i * Math.PI * 2) / 3;
        h.position.set(
          -15 + Math.cos(a) * 1.65,
          1.6 + Math.sin(elapsed * 5 + i) * 0.45,
          3 + Math.sin(a) * 1.65,
        );
        h.rotation.y = a;
      }
    }

    // 4. Harp strings & floating music notes
    const playingHarp = isPerforming && activity.kind === 'play_harp';
    if (this.harpStringMat) {
      this.harpStringMat.opacity = playingHarp ? 0.95 : 0.62;
    }
    for (let i = 0; i < this.harpStrings.length; i++) {
      const st = this.harpStrings[i]!;
      st.position.z = HARP_POS.z + (playingHarp ? Math.sin(elapsed * 42 + i * 1.3) * 0.045 : 0);
    }
    for (let i = 0; i < this.musicNotes.length; i++) {
      const n = this.musicNotes[i]!;
      n.group.visible = playingHarp;
      if (playingHarp) {
        const t = (elapsed * 0.45 + n.phase) % 1;
        n.group.position.set(
          HARP_POS.x + Math.sin(t * Math.PI * 2 + i) * 0.65,
          3.0 + t * 5.0,
          HARP_POS.z + Math.cos(t * Math.PI * 2 + i) * 0.45,
        );
        n.group.rotation.y = elapsed * 1.8 + i;
      }
    }

    // 5. Treasure chest lid, coins & floating gems
    const doneChest = ci.doneActivities?.includes('open_chest') ?? false;
    const openingChest = isPerforming && activity.kind === 'open_chest' && perfSec >= 0.5;
    const targetChestOpen = openingChest || doneChest ? 1 : 0;
    this.chestOpen += (targetChestOpen - this.chestOpen) * 0.14;
    if (this.chestLidPivot) {
      this.chestLidPivot.rotation.x = -this.chestOpen * 1.95;
    }
    if (this.chestCoinsGroup) {
      this.chestCoinsGroup.position.y = this.chestOpen * 0.25;
    }
    for (let i = 0; i < this.chestGems.length; i++) {
      const g = this.chestGems[i]!;
      g.mesh.position.y =
        g.baseY + this.chestOpen * (0.45 + 0.18 * Math.sin(elapsed * 3.5 + g.phase));
      g.mesh.rotation.y = elapsed * 2.2 + g.phase;
    }
    if (this.chestLight) {
      this.chestLight.intensity = this.chestOpen * (2.2 + 0.4 * Math.sin(elapsed * 6));
    }

    // 6. Swing pendulum
    if (this.swingPivotGroup) {
      const swinging = isPerforming && activity.kind === 'swing';
      this.swingPivotGroup.rotation.x = swinging
        ? swingAngle(perfSec)
        : 0.03 * Math.sin(1.1 * elapsed);
    }

    // 7. Vanity sparkles & Throne aura
    const doingMakeup = isPerforming && activity.kind === 'makeup';
    if (this.vanitySparklesGroup) {
      this.vanitySparklesGroup.visible = doingMakeup;
      if (doingMakeup) {
        for (let i = 0; i < this.vanityOrbitGems.length; i++) {
          const gm = this.vanityOrbitGems[i]!;
          const a = elapsed * 2.4 + (i / this.vanityOrbitGems.length) * Math.PI * 2;
          gm.position.set(Math.cos(a) * 2.4, Math.sin(a * 1.5) * 1.4, Math.sin(a) * 0.8);
          gm.rotation.y = elapsed * 4 + i;
        }
        if (this.vanityGlowMat) {
          this.vanityGlowMat.opacity = 0.26 + 0.14 * Math.sin(elapsed * 6);
        }
      }
    }

    const sittingThrone = isPerforming && activity.kind === 'sit_throne';
    if (this.throneAuraMesh && this.throneAuraMat) {
      this.throneAuraMesh.visible = sittingThrone;
      if (sittingThrone) {
        this.throneAuraMat.opacity = 0.45 + 0.25 * Math.sin(elapsed * 4.5);
        this.throneAuraMesh.scale.setScalar(1 + 0.06 * Math.sin(elapsed * 4.5));
      }
    }

    // 8. Zone floor rings & floating emoji badges
    for (let i = 0; i < this.hintMarkers.length; i++) {
      const hm = this.hintMarkers[i]!;
      const isNear = ci.nearZone === hm.zone;
      hm.ringMat.opacity = isNear
        ? 0.88 + 0.1 * Math.sin(elapsed * 6)
        : 0.28 + 0.08 * Math.sin(elapsed * 2.5 + i);
      hm.ringMesh.scale.setScalar(isNear ? 1.15 : 1.0);
      if (hm.sprite) {
        hm.sprite.position.y = hm.spriteBaseY + Math.sin(elapsed * 2.2 + i * 0.9) * 0.25;
        const sc = isNear ? 1.95 : 1.5;
        hm.sprite.scale.set(sc, sc, 1);
      }
    }
  }

  dispose(): void {
    this.clear();
  }
}
