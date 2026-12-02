import {
  BoxGeometry,
  type BufferGeometry,
  CanvasTexture,
  Color,
  DoubleSide,
  EdgesGeometry,
  Float32BufferAttribute,
  GridHelper,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OctahedronGeometry,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
} from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { DEFAULT_LANDMARKS, getRegionAt } from '../core/adventure';
import { DEFAULT_SHELTERS } from '../core/shelter';
import type { AdventureRegionId, VisualTheme } from '../core/types';
import { THEMES, type ThemePalette } from './palette';
import { createTerrainTextureSet, type TerrainTextureSet } from './terrainTextures';

interface DisposableObj {
  geometry: { dispose(): void };
  material: { dispose(): void } | { dispose(): void }[];
}

interface BiomeSpec {
  readonly baseHex: number;
  readonly altHex: number;
  readonly detailHex: number;
}

interface BasinPatch {
  readonly x: number;
  readonly z: number;
  readonly rx: number;
  readonly rz: number;
  readonly rot: number;
}

const BIOME_ORDER: readonly AdventureRegionId[] = [
  'royal_citadel',
  'mushroom_woods',
  'blossom_valley',
  'crystal_sanctum',
  'mermaid_lagoon',
  'candy_highlands',
  'starlight_peaks',
  'fairy_realm',
  'noel_village',
];

const NOEL_BIOME: BiomeSpec = { baseHex: 0xe9f4ff, altHex: 0x9bb9d4, detailHex: 0xfff5e8 };

const ICE_POND_PATCHES: readonly BasinPatch[] = [
  { x: 122, z: -16, rx: 24, rz: 16, rot: 0.32 },
  { x: 198, z: 12, rx: 28, rz: 19, rot: -0.24 },
  { x: -126, z: -12, rx: 20, rz: 14, rot: -0.35 },
  { x: -194, z: 8, rx: 22, rz: 15, rot: 0.28 },
  { x: 24, z: 158, rx: 22, rz: 16, rot: 0.18 },
];

const SAKURA_DRIFT_PATCHES: readonly BasinPatch[] = [
  { x: -118, z: -128, rx: 32, rz: 24, rot: 0.4 },
  { x: -178, z: -86, rx: 34, rz: 26, rot: -0.28 },
  { x: -158, z: -172, rx: 30, rz: 22, rot: 0.18 },
];

const WOODLAND_MOSS_PATCHES: readonly BasinPatch[] = [
  { x: -28, z: -134, rx: 34, rz: 28, rot: -0.22 },
  { x: 34, z: -142, rx: 32, rz: 26, rot: 0.34 },
];

function createSeededRng(seed: number): { random: () => number } {
  let state = seed >>> 0;
  return {
    random: (): number => {
      state = (state + 0x6d2b79f5) >>> 0;
      let t = Math.imul(state ^ (state >>> 15), 1 | state);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (edge0 > edge1) {
    return 1 - smoothstep(edge1, edge0, x);
  }
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Lush Studio Ghibli / Genshin Impact fairytale vertex palettes calibrated for
 * our 4 painterly splat textures (`grassMap`, `sandLoamMap`, `snowIceMap`,
 * `stoneSlateMap`) under ACESFilmicToneMapping + PCFShadowMap real sun shadows.
 */
function getBiomePalette(theme: VisualTheme): Readonly<Record<AdventureRegionId, BiomeSpec>> {
  switch (theme) {
    case 'crystal_garden':
      return {
        royal_citadel: { baseHex: 0x42a87a, altHex: 0xc8bce8, detailHex: 0x64ca98 },
        mushroom_woods: { baseHex: 0x228e78, altHex: 0x1d6b68, detailHex: 0x44cca0 },
        blossom_valley: { baseHex: 0x4aa888, altHex: 0xe69cd2, detailHex: 0xd0b8e6 },
        crystal_sanctum: { baseHex: 0xb2dcff, altHex: 0x6c92c8, detailHex: 0xd4eeff },
        mermaid_lagoon: { baseHex: 0xd8c49e, altHex: 0x22cde2, detailHex: 0x6ce8f0 },
        candy_highlands: { baseHex: 0x6ebe82, altHex: 0xdcaab6, detailHex: 0x92d49a },
        starlight_peaks: { baseHex: 0x5466ac, altHex: 0x8690d6, detailHex: 0xc8dcff },
        fairy_realm: { baseHex: 0xb87ed8, altHex: 0xf09ce2, detailHex: 0xbcf6e8 },
        noel_village: NOEL_BIOME,
      };
    case 'starlight_galaxy':
      return {
        royal_citadel: { baseHex: 0x389680, altHex: 0xacbde4, detailHex: 0x58bc9c },
        mushroom_woods: { baseHex: 0x1c7e78, altHex: 0x185c68, detailHex: 0x3ec0a8 },
        blossom_valley: { baseHex: 0x429892, altHex: 0xcc8ed4, detailHex: 0xb0bce6 },
        crystal_sanctum: { baseHex: 0x9ecafa, altHex: 0x587cb8, detailHex: 0xc4e6ff },
        mermaid_lagoon: { baseHex: 0xc8b89a, altHex: 0x1cb8dc, detailHex: 0x5cd8f0 },
        candy_highlands: { baseHex: 0x5ea886, altHex: 0xc89cb6, detailHex: 0x7ec4a0 },
        starlight_peaks: { baseHex: 0x485ca8, altHex: 0x788cd4, detailHex: 0xbcd8ff },
        fairy_realm: { baseHex: 0xa46ec8, altHex: 0xe08cd8, detailHex: 0xaef0e4 },
        noel_village: NOEL_BIOME,
      };
    case 'candy_island':
      return {
        royal_citadel: { baseHex: 0x6ad67c, altHex: 0xfff0e4, detailHex: 0x9ce88c },
        mushroom_woods: { baseHex: 0x36ba8c, altHex: 0x2a947a, detailHex: 0x66e6b8 },
        blossom_valley: { baseHex: 0x72d884, altHex: 0xffc6e0, detailHex: 0xffe8f4 },
        crystal_sanctum: { baseHex: 0xf2faff, altHex: 0xb2d8fc, detailHex: 0xc8ecff },
        mermaid_lagoon: { baseHex: 0xffebc0, altHex: 0x36eaf4, detailHex: 0x8afaf0 },
        candy_highlands: { baseHex: 0xb0e27c, altHex: 0xffcba8, detailHex: 0x88e48e },
        starlight_peaks: { baseHex: 0x7a88cc, altHex: 0xb2a6ec, detailHex: 0xe4ecff },
        fairy_realm: { baseHex: 0xf4b6e6, altHex: 0xdcb6ff, detailHex: 0xc8fce8 },
        noel_village: NOEL_BIOME,
      };
    case 'honeycomb_arena':
    default:
      return {
        royal_citadel: { baseHex: 0x5ec968, altHex: 0xf4e4c4, detailHex: 0x8ee27a },
        mushroom_woods: { baseHex: 0x2da878, altHex: 0x208466, detailHex: 0x52d6a0 },
        blossom_valley: { baseHex: 0x66cf74, altHex: 0xff9ecc, detailHex: 0xfadce8 },
        crystal_sanctum: { baseHex: 0xeef8ff, altHex: 0x8ac4f4, detailHex: 0xbce8ff },
        mermaid_lagoon: { baseHex: 0xffdc92, altHex: 0x28e2f0, detailHex: 0x62ede8 },
        candy_highlands: { baseHex: 0x9ed96b, altHex: 0xf7be76, detailHex: 0x6ed878 },
        starlight_peaks: { baseHex: 0x6678b8, altHex: 0x8c96e0, detailHex: 0xdce8ff },
        fairy_realm: { baseHex: 0xeba4de, altHex: 0xd2a8fa, detailHex: 0xbef8e2 },
        noel_village: NOEL_BIOME,
      };
  }
}

function getDesertApronTintHex(theme: VisualTheme): number {
  switch (theme) {
    case 'crystal_garden':
      return 0xc6ab82;
    case 'starlight_galaxy':
      return 0xae9878;
    case 'candy_island':
      return 0xffe8b0;
    case 'honeycomb_arena':
    default:
      return 0xffdf94;
  }
}

function getStoneApronTintHex(theme: VisualTheme): number {
  switch (theme) {
    case 'crystal_garden':
      return 0xd4c8ea;
    case 'starlight_galaxy':
      return 0xb8c8e8;
    case 'candy_island':
      return 0xfff0ea;
    case 'honeycomb_arena':
    default:
      return 0xfff4dc;
  }
}

/**
 * The open-world arena floor with multi-biome splat-textured terrain, real-time
 * shadow reception, reflective water & glacial ice overlays, border crystal barriers
 * (or rainbow portal curtains in Cozy `wrapWalls` mode), and beacon pillars.
 */
export class Board {
  readonly group = new Group();

  private floor?: Mesh<PlaneGeometry, MeshStandardMaterial>;
  private terrainTextures?: TerrainTextureSet;
  private sunburstMosaic?: Mesh<PlaneGeometry, MeshStandardMaterial>;
  private sunburstTexture?: CanvasTexture;
  private lagoonMesh?: Mesh<BufferGeometry, MeshStandardMaterial>;
  private lagoonFoamMesh?: Mesh<BufferGeometry, MeshStandardMaterial>;
  private featureMeshes: Mesh[] = [];
  private grid?: GridHelper;
  private frame?: LineSegments<EdgesGeometry, LineBasicMaterial>;
  private previewFrame?: LineSegments<EdgesGeometry, LineBasicMaterial>;

  private wallMeshes: Mesh[] = [];
  private portalTexture?: CanvasTexture;
  private portalMaterials: MeshBasicMaterial[] = [];
  private railMaterials: MeshStandardMaterial[] = [];

  private currentSize = -1;
  private currentWrapWalls = false;
  private currentTheme: VisualTheme = 'honeycomb_arena';
  private previewSize = -1;
  private gameOver = false;

  private readonly colorA = new Color();
  private readonly colorB = new Color();
  private readonly waterOffsetA = new Vector2(0, 0);
  private readonly waterOffsetB = new Vector2(0, 0);
  private readonly sparkleTimeUniform = { value: 0 };

  private readonly warpNoiseA = new SimplexNoise(createSeededRng(104729));
  private readonly warpNoiseB = new SimplexNoise(createSeededRng(224737));
  private readonly detailNoise = new SimplexNoise(createSeededRng(350377));
  private readonly heightNoise = new SimplexNoise(createSeededRng(479909));

  /** Rebuild arena geometry & theme visuals at `size`×`size` (`2 * worldRadius`). */
  rebuild(size: number, wrapWalls: boolean, theme: VisualTheme): void {
    this.currentSize = size;
    this.currentWrapWalls = wrapWalls;
    this.currentTheme = theme;
    this.disposeMeshes();

    const palette = THEMES[theme];
    const isHoneycomb = theme === 'honeycomb_arena';
    const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';
    const floorSpan = isHoneycomb ? Math.max(size + 6, 118) : size + 4;

    this.terrainTextures = createTerrainTextureSet(theme);
    const textures = this.terrainTextures;

    const floorTintHex =
      theme === 'honeycomb_arena'
        ? 0xffffff
        : theme === 'candy_island'
          ? 0xfff6fa
          : theme === 'crystal_garden'
            ? 0xeee6ff
            : 0xdce8ff;

    const floorMat = this.createTerrainSplatMaterial(textures, floorTintHex, isDark);

    this.floor = new Mesh(this.createRegionalFloorGeometry(floorSpan, theme), floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.y = -0.5;
    this.floor.receiveShadow = true;
    this.group.add(this.floor);

    this.buildRegionalFeatureLayers(size, theme);

    this.sunburstTexture = this.createRoyalSunburstMosaicTexture(theme);
    const mosaicSpan = Math.min(58, Math.max(24, size * 0.45));
    const sunburstMat = new MeshStandardMaterial({
      color: isDark ? 0xd4e0f8 : 0xeae2d0,
      map: this.sunburstTexture,
      normalMap: textures.microNormalMap,
      normalScale: new Vector2(0.24, 0.24),
      transparent: true,
      opacity: isDark ? 0.9 : 0.96,
      roughness: 0.4,
      metalness: 0.24,
      envMapIntensity: isDark ? 1.05 : 0.9,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    });
    sunburstMat.customProgramCacheKey = () => 'sunburst-mosaic-fairytale-v3';
    sunburstMat.onBeforeCompile = (shader) => {
      shader.uniforms['uSparkleTime'] = this.sparkleTimeUniform;
      shader.uniforms['uMosaicSparkle'] = { value: isDark ? 0.78 : 0.96 };
      shader.uniforms['uMosaicMinLit'] = { value: isDark ? 0.45 : 0.2 };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vWorldPosMosaic;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vWorldPosMosaic = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uSparkleTime;
uniform float uMosaicSparkle;
uniform float uMosaicMinLit;
varying vec3 vWorldPosMosaic;

vec3 mosaicHash32( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
  p3 += dot( p3, p3.yxz + 33.33 );
  return fract( ( p3.xxy + p3.yzz ) * p3.zyx );
}`,
        )
        .replace(
          '#include <transmission_fragment>',
          `#include <transmission_fragment>
{
  // Gentle sunlit/moonlit sparkle dancing across gilded filigree & pearl-white marble inlays
  float goldMask = smoothstep( 0.06, 0.28, diffuseColor.r - diffuseColor.b ) *
                   smoothstep( 0.38, 0.76, diffuseColor.r );
  vec3 viewDirM = normalize( cameraPosition - vWorldPosMosaic );
  vec3 sunDirM = normalize( vec3( -0.541, 0.708, 0.458 ) );
  vec3 halfM = normalize( sunDirM + viewDirM );
  vec2 mCell = vWorldPosMosaic.xz * 2.1;
  vec3 mRnd = mosaicHash32( floor( mCell ) );
  vec2 mDiff = fract( mCell ) - ( 0.22 + mRnd.xy * 0.56 );
  float mPin = exp( -dot( mDiff, mDiff ) * 56.0 ) * step( 0.46, mRnd.z );
  vec3 mFacet = normalize( vec3( ( mRnd.x - 0.5 ) * 0.95, 1.0, ( mRnd.y - 0.5 ) * 0.95 ) );
  float mView = pow( max( dot( mFacet, halfM ), 0.0 ), 12.0 );
  float mTwinkle = pow( 0.5 + 0.5 * sin( uSparkleTime * ( 2.5 + mRnd.x * 3.0 ) + mRnd.y * 6.28318 ), 2.0 );
  float mCamFade = smoothstep( 115.0, 14.0, length( cameraPosition - vWorldPosMosaic ) );
  float mSunLit = clamp( dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) * 2.1 + uMosaicMinLit, uMosaicMinLit, 1.0 );
  float mGlint = mPin * ( 0.18 + 0.82 * mView ) * mTwinkle * mCamFade * mSunLit * uMosaicSparkle;
  vec3 mColor = mix( vec3( 1.0, 0.98, 0.92 ), vec3( 1.28, 1.06, 0.54 ), goldMask );
  totalEmissiveRadiance += mColor * mGlint * ( 0.28 + goldMask * 0.82 );
  // Subtle satin gold sheen on gilded filigree when catching sun angle
  float goldSweep = pow( max( dot( normalize( vec3( 0.0, 1.0, 0.0 ) ), halfM ), 0.0 ), 16.0 );
  totalEmissiveRadiance += vec3( 0.24, 0.18, 0.06 ) * goldMask * goldSweep * mSunLit * uMosaicSparkle;
}`,
        );
    };

    this.sunburstMosaic = new Mesh(new PlaneGeometry(mosaicSpan, mosaicSpan), sunburstMat);
    this.sunburstMosaic.rotation.x = -Math.PI / 2;
    this.sunburstMosaic.position.y = -0.489;
    this.sunburstMosaic.receiveShadow = true;
    this.group.add(this.sunburstMosaic);

    if (palette.gridOpacity > 0) {
      const divisions = Math.max(12, Math.min(Math.round(size / 2), 280));
      this.grid = new GridHelper(size, divisions, palette.gridCenter, palette.gridLine);
      const gridMat = this.grid.material as LineBasicMaterial;
      gridMat.transparent = true;
      gridMat.opacity = palette.gridOpacity * 0.45;
      gridMat.depthWrite = false;
      this.grid.position.y = -0.489;
      this.group.add(this.grid);
    }

    if (wrapWalls) {
      this.buildCozyRainbowPortals(size, palette);
    } else {
      this.buildSolidCrystalWalls(size, palette);
    }

    this.frame = new LineSegments(
      new EdgesGeometry(new BoxGeometry(size, wrapWalls ? 0.85 : 0.92, size)),
      new LineBasicMaterial({
        color: palette.framePrimary,
        transparent: true,
        opacity: wrapWalls ? 0.55 : 0.82,
      }),
    );
    this.frame.position.y = wrapWalls ? -0.08 : -0.04;
    this.group.add(this.frame);
  }

  /** Switch visual theme and rebuild the board cleanly if already sized. */
  setTheme(theme: VisualTheme): void {
    if (theme === this.currentTheme && this.currentSize > 0) return;
    this.currentTheme = theme;
    if (this.currentSize > 0) {
      const prevPreview = this.previewSize;
      this.rebuild(this.currentSize, this.currentWrapWalls, theme);
      if (prevPreview > 0) this.showShrinkPreview(prevPreview);
      if (this.gameOver) this.setGameOver(true);
    }
  }

  /** Set whether the arena shows the game-over tint. */
  setGameOver(isGameOver: boolean): void {
    this.gameOver = isGameOver;
    if (isGameOver) {
      const palette = THEMES[this.currentTheme];
      this.frame?.material.color.setHex(palette.frameGameOver);
      for (const mat of this.railMaterials) {
        mat.color.setHex(palette.frameGameOver);
        mat.emissive.setHex(palette.frameGameOver);
      }
    }
  }

  /** Slowly pulse frame rails, drive diamond-dew shimmer, animate dual-layer lagoon ripples/caustics, or flow portals at 60fps. */
  animate(elapsed: number): void {
    const palette = THEMES[this.currentTheme];
    this.sparkleTimeUniform.value = elapsed;

    if (this.terrainTextures && this.lagoonMesh) {
      this.terrainTextures.lagoonWaterMap.offset.set((elapsed * 0.022) % 1, (elapsed * 0.015) % 1);
      this.waterOffsetA.set((elapsed * 0.031) % 1, (elapsed * 0.021) % 1);
      this.waterOffsetB.set((-elapsed * 0.024) % 1, (elapsed * 0.018) % 1);
      const baseLagoonOpacity =
        this.currentTheme === 'crystal_garden' || this.currentTheme === 'starlight_galaxy'
          ? 0.82
          : 0.88;
      this.lagoonMesh.material.opacity = baseLagoonOpacity + 0.035 * Math.sin(elapsed * 1.4);
    }

    if (this.terrainTextures && this.lagoonFoamMesh) {
      this.terrainTextures.lagoonFoamMap.offset.set((-elapsed * 0.015) % 1, (elapsed * 0.012) % 1);
      this.lagoonFoamMesh.material.opacity = 0.64 + 0.14 * Math.sin(elapsed * 1.9 + 0.8);
    }

    if (!this.gameOver && this.frame) {
      if (this.currentWrapWalls) {
        this.frame.material.color.setHSL((elapsed * 0.12) % 1, 0.85, 0.74);
      } else {
        const blend = 0.5 + 0.5 * Math.sin(elapsed * 1.4);
        this.colorA.setHex(palette.framePrimary);
        this.colorB.setHex(palette.frameSecondary);
        this.frame.material.color.copy(this.colorA).lerp(this.colorB, blend);
      }
    }

    if (this.portalTexture) {
      this.portalTexture.offset.x = (elapsed * 0.16) % 1;
      const shimmer = 0.5 + 0.16 * Math.sin(elapsed * 2.8);
      for (const mat of this.portalMaterials) {
        mat.opacity = shimmer;
      }
    }

    if (!this.gameOver && this.railMaterials.length > 0) {
      const blend = 0.5 + 0.5 * Math.sin(elapsed * 1.4);
      this.colorA.setHex(palette.framePrimary);
      this.colorB.setHex(palette.frameSecondary);
      this.colorA.lerp(this.colorB, blend);
      const baseIntensity = this.currentTheme === 'honeycomb_arena' ? 0.35 : 0.55;
      for (const mat of this.railMaterials) {
        mat.emissive.copy(this.colorA);
        mat.emissiveIntensity = baseIntensity + 0.15 * Math.sin(elapsed * 2.5);
      }
    }

    if (this.previewFrame) {
      this.previewFrame.material.opacity = 0.25 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed * 8));
    }
  }

  /** Show a pulsing preview of the walls at their future (smaller) size. */
  showShrinkPreview(size: number): void {
    if (this.previewFrame && this.previewSize === size) return;
    this.hideShrinkPreview();
    this.previewFrame = new LineSegments(
      new EdgesGeometry(new BoxGeometry(size, 0.9, size)),
      new LineBasicMaterial({ color: 0xff85c8, transparent: true, opacity: 0 }),
    );
    this.previewFrame.position.y = -0.05;
    this.previewSize = size;
    this.group.add(this.previewFrame);
  }

  /** Remove the shrink-warning preview, if any. */
  hideShrinkPreview(): void {
    if (!this.previewFrame) return;
    this.group.remove(this.previewFrame);
    this.previewFrame.geometry.dispose();
    this.previewFrame.material.dispose();
    this.previewFrame = undefined;
    this.previewSize = -1;
  }

  dispose(): void {
    this.disposeMeshes();
  }

  /**
   * Build the lush fairytale multi-biome PBR splat-textured floor material via
   * `MeshStandardMaterial.onBeforeCompile`. Dual-scale rotated world-space UVs
   * eliminate tiling at every altitude, luminance-preserving splat harmony keeps
   * jewel-toned biome palettes vivid without washing out PCFShadowMap sun shadows,
   * and view-dependent micro-facets add shimmering diamond-dew & frost sparkles.
   */
  private createTerrainSplatMaterial(
    textures: TerrainTextureSet,
    floorTintHex: number,
    isDark: boolean,
  ): MeshStandardMaterial {
    const mat = new MeshStandardMaterial({
      color: floorTintHex,
      normalMap: textures.microNormalMap,
      normalScale: new Vector2(0.54, 0.54),
      roughness: 1.0,
      metalness: isDark ? 0.06 : 0.02,
      envMapIntensity: isDark ? 0.72 : 0.62,
      vertexColors: true,
    });

    mat.customProgramCacheKey = () => 'terrain-splat-fairytale-v4';
    mat.onBeforeCompile = (shader) => {
      shader.uniforms['uGrassMap'] = { value: textures.grassMap };
      shader.uniforms['uSandMap'] = { value: textures.sandLoamMap };
      shader.uniforms['uSnowMap'] = { value: textures.snowIceMap };
      shader.uniforms['uStoneMap'] = { value: textures.stoneSlateMap };
      shader.uniforms['uSparkleTime'] = this.sparkleTimeUniform;
      shader.uniforms['uSparkleStrength'] = { value: isDark ? 0.92 : 1.16 };
      shader.uniforms['uMinSparkleLit'] = { value: isDark ? 0.48 : 0.16 };
      shader.uniforms['uAlbedoGain'] = { value: isDark ? 0.96 : 0.74 };
      shader.uniforms['uChromaBoost'] = { value: isDark ? 1.06 : 1.22 };

      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
attribute vec4 aSplat;
varying vec4 vSplat;
varying vec3 vWorldPosTerrain;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vSplat = aSplat;
vWorldPosTerrain = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform sampler2D uGrassMap;
uniform sampler2D uSandMap;
uniform sampler2D uSnowMap;
uniform sampler2D uStoneMap;
uniform float uSparkleTime;
uniform float uSparkleStrength;
uniform float uMinSparkleLit;
uniform float uAlbedoGain;
uniform float uChromaBoost;
varying vec4 vSplat;
varying vec3 vWorldPosTerrain;

vec3 sampleDualScaleSplat( sampler2D tex, vec2 uv1, vec2 uv2, float macroMix ) {
  vec3 c1 = texture2D( tex, uv1 ).rgb;
  vec3 c2 = texture2D( tex, uv2 ).rgb;
  return mix( c1, c2, macroMix );
}

vec3 terrainHash32( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
  p3 += dot( p3, p3.yxz + 33.33 );
  return fract( ( p3.xxy + p3.yzz ) * p3.zyx );
}

float evalMicroSparkleLayer(
  vec2 worldXZ,
  float cellScale,
  vec3 halfVec,
  float timeVal,
  float densityThreshold
) {
  vec2 scaled = worldXZ * cellScale;
  vec2 cellId = floor( scaled );
  vec2 cellUv = fract( scaled );
  vec3 rnd = terrainHash32( cellId );
  if ( rnd.z < densityThreshold ) return 0.0;

  vec2 center = 0.22 + rnd.xy * 0.56;
  vec2 diff = cellUv - center;
  float pinPoint = exp( -dot( diff, diff ) * 68.0 );

  vec3 facetN = normalize( vec3( ( rnd.x - 0.5 ) * 1.15, 1.0, ( rnd.y - 0.5 ) * 1.15 ) );
  float viewAlign = pow( max( dot( facetN, halfVec ), 0.0 ), 14.0 );

  float twinkle = 0.5 + 0.5 * sin(
    timeVal * ( 2.3 + rnd.x * 3.5 ) + rnd.y * 6.2831853 + rnd.z * 12.56637
  );
  twinkle = pow( twinkle, 2.2 );

  return pinPoint * ( 0.14 + 0.86 * viewAlign ) * twinkle;
}`,
        )
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
vec2 terrainXZ = vec2( vWorldPosTerrain.x, -vWorldPosTerrain.z );
vec2 terrainUv1 = terrainXZ * 0.085;
mat2 terrainMacroRot = mat2( 0.80, -0.60, 0.60, 0.80 );
vec2 terrainUv2 = terrainMacroRot * ( terrainXZ * 0.023 ) + vec2( 0.37, 0.61 );

vec4 splatW = max( vSplat, vec4( 0.0 ) );
float splatSum = splatW.x + splatW.y + splatW.z + splatW.w;
splatW = splatSum > 0.0001 ? splatW / splatSum : vec4( 1.0, 0.0, 0.0, 0.0 );

float macroWave = 0.28 + 0.14 * sin( vWorldPosTerrain.x * 0.029 + vWorldPosTerrain.z * 0.023 );
vec3 grassCol = sampleDualScaleSplat( uGrassMap, terrainUv1, terrainUv2, macroWave );
vec3 sandCol = sampleDualScaleSplat( uSandMap, terrainUv1, terrainUv2, macroWave );
vec3 snowCol = sampleDualScaleSplat( uSnowMap, terrainUv1, terrainUv2, macroWave );
vec3 stoneCol = sampleDualScaleSplat( uStoneMap, terrainUv1 * 1.15, terrainUv2, 0.26 );

vec3 splatAlbedo =
  grassCol * splatW.x +
  sandCol * splatW.y +
  snowCol * splatW.z +
  stoneCol * splatW.w;

// Vibrancy-calibrated reflectance keeps Studio Ghibli jewel midtones rich & velvety
// while capping high-albedo snow/sand/ivory cleanly below bloom threshold (0.72)
// so real-time sun shadows stay crisp and never wash out.
vec3 vividTint = pow( max( diffuseColor.rgb, vec3( 0.0 ) ), vec3( uChromaBoost ) ) * uAlbedoGain;
float vividLuma = dot( vividTint, vec3( 0.299, 0.587, 0.114 ) );
float ceilingScale = vividLuma > 0.001
  ? ( vividLuma / ( 1.0 + max( 0.0, vividLuma - 0.28 ) * 1.48 ) ) / vividLuma
  : 1.0;
vec3 calibratedTint = vividTint * ceilingScale;

// Luminance-normalized painterly texture blend preserves pure biome hues (including
// pastel sakura rose drifts, emerald-teal moss & twilight lavender) alongside crisp
// grass blades, golden wildflowers, dune ripples, frost drifts & mossy limestone seams.
vec3 texMean =
  vec3( 0.16, 0.52, 0.11 ) * splatW.x +
  vec3( 0.82, 0.60, 0.29 ) * splatW.y +
  vec3( 0.70, 0.84, 0.96 ) * splatW.z +
  vec3( 0.64, 0.59, 0.45 ) * splatW.w;
float texLum = dot( splatAlbedo, vec3( 0.299, 0.587, 0.114 ) );
float meanLum = dot( texMean, vec3( 0.299, 0.587, 0.114 ) );
float detailRel = clamp( texLum / max( meanLum, 0.08 ), 0.46, 1.44 );
vec3 chromaDelta = splatAlbedo - texMean * detailRel;
vec3 painterlyTerrain = max( vec3( 0.0 ), calibratedTint * detailRel + chromaDelta * 0.42 );

float macroBreak = 0.94 + 0.12 * (
  0.5 + 0.5 * sin( vWorldPosTerrain.x * 0.017 - vWorldPosTerrain.z * 0.013 ) *
              cos( vWorldPosTerrain.x * 0.011 + vWorldPosTerrain.z * 0.019 )
);
diffuseColor.rgb = painterlyTerrain * macroBreak;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>
float splatRoughness =
  0.84 * splatW.x +
  0.80 * splatW.y +
  0.42 * splatW.z +
  0.62 * splatW.w;
float microLuma = dot( splatAlbedo, vec3( 0.299, 0.587, 0.114 ) );
float crystalGlint = splatW.z * smoothstep( 0.70, 0.95, microLuma ) * 0.22;
roughnessFactor = clamp( roughnessFactor * splatRoughness - crystalGlint + ( 0.5 - microLuma ) * 0.07, 0.22, 0.94 );`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#ifdef USE_NORMALMAP_TANGENTSPACE
  vec3 mn1 = texture2D( normalMap, terrainUv1 * 1.35 ).xyz * 2.0 - 1.0;
  vec3 mn2 = texture2D( normalMap, terrainUv2 * 1.25 ).xyz * 2.0 - 1.0;
  mat2 terrainMacroRotInv = mat2( 0.80, 0.60, -0.60, 0.80 );
  vec2 mn2xy = terrainMacroRotInv * mn2.xy;
  vec3 mapN = normalize( vec3( mn1.xy * 0.72 + mn2xy * 0.28, max( 0.25, mn1.z * mn2.z ) ) );
  float biomeRelief =
    0.82 * splatW.x +
    1.02 * splatW.y +
    0.52 * splatW.z +
    1.15 * splatW.w;
  mapN.xy *= normalScale * biomeRelief;
  normal = normalize( tbn * mapN );
#elif defined( USE_BUMPMAP )
  normal = perturbNormalArb( - vViewPosition, normal, dHdxy_fwd(), faceDirection );
#endif`,
        )
        .replace(
          '#include <transmission_fragment>',
          `#include <transmission_fragment>
{
  // View-dependent shimmering diamond-dew & frost micro-sparkles across snow, sand & sunlit meadows
  vec3 viewVecW = cameraPosition - vWorldPosTerrain;
  float camDistW = length( viewVecW );
  float nearFade = smoothstep( 98.0, 14.0, camDistW );
  float farFade = smoothstep( 175.0, 24.0, camDistW );
  if ( farFade > 0.002 ) {
    vec3 viewDirW = viewVecW / max( camDistW, 0.001 );
    vec3 sunDirW = normalize( vec3( -0.541, 0.708, 0.458 ) );
    vec3 halfVecW = normalize( sunDirW + viewDirW );

    float spNear = nearFade > 0.002
      ? evalMicroSparkleLayer( vWorldPosTerrain.xz, 1.65, halfVecW, uSparkleTime, 0.50 ) * nearFade
      : 0.0;
    float spMid = evalMicroSparkleLayer( vWorldPosTerrain.xz + vec2( 19.3, -11.7 ), 0.74, halfVecW, uSparkleTime * 0.85, 0.60 ) * farFade;
    float sparkleMask = spNear * 0.85 + spMid * 0.58;

    float biomeSparkleWeight =
      0.52 * splatW.x +
      0.78 * splatW.y +
      1.18 * splatW.z +
      0.34 * splatW.w;

    vec3 sparkleTint =
      vec3( 0.96, 1.08, 0.76 ) * splatW.x +
      vec3( 1.15, 0.98, 0.68 ) * splatW.y +
      vec3( 0.88, 0.98, 1.16 ) * splatW.z +
      vec3( 1.10, 1.02, 0.82 ) * splatW.w;

    // Naturally soften sparkles inside cast sun shadows while preserving moonlit night twinkle
    float sunLitFactor = clamp( dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) * 2.2 + uMinSparkleLit, uMinSparkleLit, 1.0 );
    totalEmissiveRadiance += sparkleTint * sparkleMask * biomeSparkleWeight * sunLitFactor * uSparkleStrength;
  }
}`,
        );
    };

    return mat;
  }

  private buildSolidCrystalWalls(size: number, palette: ThemePalette): void {
    const half = size / 2;
    const thickness = 0.42;
    const height = 0.68;
    const isWarm = palette.id === 'honeycomb_arena';

    const railMat = new MeshStandardMaterial({
      color: palette.framePrimary,
      emissive: palette.framePrimary,
      emissiveIntensity: isWarm ? 0.35 : 0.6,
      metalness: 0.22,
      roughness: 0.3,
      transparent: true,
      opacity: 0.88,
    });
    this.railMaterials.push(railMat);

    const railSpecs: readonly { w: number; d: number; x: number; z: number }[] = [
      { w: size + thickness * 2, d: thickness, x: 0, z: -half - thickness / 2 },
      { w: size + thickness * 2, d: thickness, x: 0, z: half + thickness / 2 },
      { w: thickness, d: size + thickness * 2, x: -half - thickness / 2, z: 0 },
      { w: thickness, d: size + thickness * 2, x: half + thickness / 2, z: 0 },
    ];

    for (const spec of railSpecs) {
      const rail = new Mesh(new BoxGeometry(spec.w, height, spec.d), railMat);
      rail.position.set(spec.x, -0.5 + height / 2, spec.z);
      this.group.add(rail);
      this.wallMeshes.push(rail);
    }

    const pillarMat = new MeshStandardMaterial({
      color: palette.pillarColor,
      emissive: palette.frameSecondary,
      emissiveIntensity: isWarm ? 0.38 : 0.65,
      metalness: 0.3,
      roughness: 0.22,
    });
    this.railMaterials.push(pillarMat);

    const pillarGeo = new OctahedronGeometry(0.55, 0);
    const offset = half + thickness / 2;
    const steps = Math.min(28, Math.max(6, Math.round(size / 20)));
    for (let i = 0; i <= steps; i++) {
      const t = -offset + (i / steps) * (offset * 2);
      const isCorner = i === 0 || i === steps;
      const scale = isCorner ? 1.35 : 0.85;
      const positions: readonly [number, number][] = isCorner
        ? [
            [t, -offset],
            [t, offset],
          ]
        : [
            [t, -offset],
            [t, offset],
            [-offset, t],
            [offset, t],
          ];
      for (const [px, pz] of positions) {
        const gem = new Mesh(pillarGeo, pillarMat);
        gem.scale.set(0.9 * scale, 1.5 * scale, 0.9 * scale);
        gem.position.set(px, 0.18, pz);
        this.group.add(gem);
        this.wallMeshes.push(gem);
      }
    }
  }

  private buildCozyRainbowPortals(size: number, palette: ThemePalette): void {
    const half = size / 2;
    const repeats = Math.max(1, Math.round(size / 14));
    this.portalTexture = this.createRainbowPortalTexture(repeats);
    const portalMat = new MeshBasicMaterial({
      map: this.portalTexture,
      transparent: true,
      opacity: 0.56,
      side: DoubleSide,
      depthWrite: false,
    });
    this.portalMaterials.push(portalMat);

    const curtainGeo = new PlaneGeometry(size, 0.88);
    const walls: readonly { x: number; z: number; ry: number }[] = [
      { x: 0, z: -half, ry: 0 },
      { x: 0, z: half, ry: Math.PI },
      { x: -half, z: 0, ry: Math.PI / 2 },
      { x: half, z: 0, ry: -Math.PI / 2 },
    ];
    for (const w of walls) {
      const curtain = new Mesh(curtainGeo, portalMat);
      curtain.position.set(w.x, -0.06, w.z);
      curtain.rotation.y = w.ry;
      this.group.add(curtain);
      this.wallMeshes.push(curtain);
    }

    const starMat = new MeshStandardMaterial({
      color: 0xffffff,
      emissive: palette.framePrimary,
      emissiveIntensity: 0.72,
      metalness: 0.15,
      roughness: 0.2,
    });
    this.railMaterials.push(starMat);
    const starGeo = new OctahedronGeometry(0.42, 0);
    const steps = Math.min(28, Math.max(6, Math.round(size / 20)));
    for (let i = 0; i <= steps; i++) {
      const t = -half + (i / steps) * size;
      const isCorner = i === 0 || i === steps;
      const coords: readonly [number, number][] = isCorner
        ? [
            [t, -half],
            [t, half],
          ]
        : [
            [t, -half],
            [t, half],
            [-half, t],
            [half, t],
          ];
      for (const [cx, cz] of coords) {
        const star = new Mesh(starGeo, starMat);
        star.position.set(cx, 0.12, cz);
        this.group.add(star);
        this.wallMeshes.push(star);
      }
    }
  }

  /**
   * Organic lagoon & harbour cove mask (`0..1`) spanning `mermaid_lagoon`
   * (`x < -34, 8 < z < 266`), seamlessly embracing both Mermaid Palace bay and
   * a sweeping Caribbean turquoise Sydney Opera Harbour cove around `(-88, 205)`
   * while keeping dry shelter/falls platforms clear.
   */
  private evaluateLagoonMask(wx: number, wz: number): number {
    if (wx > -34 || wz < 8 || wz > 266) return 0;

    // Lobe 1: Main Mermaid Lagoon bay around (-162, 128)
    const warpMain = this.warpNoiseA.noise(wx * 0.018, wz * 0.018) * 0.22;
    const dxMain = (wx + 162) / 86;
    const dzMain = (wz - 128) / 84;
    let mainMask = 1 - smoothstep(0.62, 1.0, Math.hypot(dxMain, dzMain) + warpMain);
    mainMask *= (1 - smoothstep(-76, -60, wx)) * smoothstep(10, 26, wz);

    // Lobe 2: Sweeping Sydney Opera House harbour cove around (-92, 206)
    const warpHarbour = this.warpNoiseB.noise(wx * 0.022 + 11.4, wz * 0.022 - 7.8) * 0.18;
    const dxHarbour = (wx + 92) / 52;
    const dzHarbour = (wz - 206) / 50;
    let harbourMask = 1 - smoothstep(0.64, 1.0, Math.hypot(dxHarbour, dzHarbour) + warpHarbour);
    // Keep eastern shore gracefully west of crystal_sanctum snowline (x = -40) and south edge inside wall
    harbourMask *= (1 - smoothstep(-50, -38, wx)) * (1 - smoothstep(248, 264, wz));

    // Lobe 3: Organic connecting coastal channel bridging Mermaid Lagoon & Sydney Harbour
    const dxChannel = (wx + 132) / 46;
    const dzChannel = (wz - 178) / 38;
    let channelMask = 1 - smoothstep(0.62, 1.0, Math.hypot(dxChannel, dzChannel) + warpMain * 0.75);
    channelMask *= (1 - smoothstep(-64, -50, wx)) * (1 - smoothstep(248, 264, wz));

    let mask = Math.max(mainMask, harbourMask, channelMask);
    if (mask <= 0.001) return 0;

    // Clear shelter-mermaid-sw (-180, 120) inner platform & crystal-falls (-88, 68)
    const dShelter = Math.hypot(wx + 180, wz - 120);
    const dFalls = Math.hypot(wx + 88, wz - 68);
    mask *= smoothstep(14.5, 21.0, dShelter);
    mask *= smoothstep(13.5, 19.0, dFalls);
    return clamp01(mask);
  }

  /** Organic mask (`0..1`) for any elliptical rotated basin patch. */
  private evaluateBasinMask(wx: number, wz: number, patch: BasinPatch): number {
    const dx = wx - patch.x;
    const dz = wz - patch.z;
    const c = Math.cos(patch.rot);
    const s = Math.sin(patch.rot);
    const lx = (dx * c - dz * s) / patch.rx;
    const lz = (dx * s + dz * c) / patch.rz;
    const warp = this.warpNoiseB.noise(wx * 0.042, wz * 0.042) * 0.24;
    const dist = Math.hypot(lx, lz) + warp;
    return clamp01(1 - smoothstep(0.64, 1.0, dist));
  }

  private evaluateIcePondMask(wx: number, wz: number): number {
    let best = 0;
    for (let i = 0; i < ICE_POND_PATCHES.length; i++) {
      const m = this.evaluateBasinMask(wx, wz, ICE_POND_PATCHES[i]!);
      if (m > best) best = m;
    }
    return best;
  }

  /**
   * Snake-safe micro-topography (`±0.075u`) smoothly flattened to `0` at `(0,0)`,
   * shelters, landmarks, and cardinal avenues, plus gentle recessed basins under
   * flat lagoon water / glacier ice ponds so overlays never clip.
   */
  private evaluateTerrainHeight(wx: number, wz: number): number {
    const r = Math.hypot(wx, wz);
    let flatFactor = smoothstep(24, 35, r);

    for (let i = 0; i < DEFAULT_SHELTERS.length; i++) {
      const s = DEFAULT_SHELTERS[i]!;
      const d = Math.hypot(wx - s.x, wz - s.z);
      flatFactor = Math.min(flatFactor, smoothstep(s.radius + 3, s.radius + 11, d));
    }

    for (let i = 0; i < DEFAULT_LANDMARKS.length; i++) {
      const lm = DEFAULT_LANDMARKS[i]!;
      const d = Math.hypot(wx - lm.x, wz - lm.z);
      flatFactor = Math.min(flatFactor, smoothstep(lm.radius + 3, lm.radius + 11, d));
    }

    const cardinalDist = Math.min(Math.abs(wx), Math.abs(wz));
    flatFactor = Math.min(flatFactor, smoothstep(5.5, 13.0, cardinalDist));

    const lagoonMask = this.evaluateLagoonMask(wx, wz);
    const iceMask = this.evaluateIcePondMask(wx, wz);
    const basinMask = Math.max(lagoonMask, iceMask);
    flatFactor *= 1 - smoothstep(0.05, 0.45, basinMask);

    const raw =
      this.heightNoise.noise(wx * 0.024, wz * 0.024) * 0.055 +
      this.heightNoise.noise(wx * 0.065 + 17.1, wz * 0.065 - 9.4) * 0.02;

    return raw * flatFactor - basinMask * 0.024;
  }

  /**
   * 168×168 subdivided floor plane with domain-warped `SimplexNoise` aligned with
   * `getRegionAt(pos)`, normalized 4-channel `aSplat` weights (`grass`, `sand/loam`,
   * `snow/ice`, `stone/slate`), calibrated lifelike vertex tints, and micro-topography.
   */
  private createRegionalFloorGeometry(floorSpan: number, theme: VisualTheme): PlaneGeometry {
    const geo = new PlaneGeometry(floorSpan, floorSpan, 168, 168);
    const posAttr = geo.attributes['position'];
    if (!posAttr) return geo;

    const biomePalette = getBiomePalette(theme);
    const worldRadius = this.currentSize / 2;
    const count = posAttr.count;
    const colors = new Float32Array(count * 3);
    const splats = new Float32Array(count * 4);

    const regionBaseColors: Record<AdventureRegionId, Color> = {
      royal_citadel: new Color(biomePalette.royal_citadel.baseHex),
      mushroom_woods: new Color(biomePalette.mushroom_woods.baseHex),
      blossom_valley: new Color(biomePalette.blossom_valley.baseHex),
      crystal_sanctum: new Color(biomePalette.crystal_sanctum.baseHex),
      mermaid_lagoon: new Color(biomePalette.mermaid_lagoon.baseHex),
      candy_highlands: new Color(biomePalette.candy_highlands.baseHex),
      starlight_peaks: new Color(biomePalette.starlight_peaks.baseHex),
      fairy_realm: new Color(biomePalette.fairy_realm.baseHex),
      noel_village: new Color(biomePalette.noel_village.baseHex),
    };
    const regionAltColors: Record<AdventureRegionId, Color> = {
      royal_citadel: new Color(biomePalette.royal_citadel.altHex),
      mushroom_woods: new Color(biomePalette.mushroom_woods.altHex),
      blossom_valley: new Color(biomePalette.blossom_valley.altHex),
      crystal_sanctum: new Color(biomePalette.crystal_sanctum.altHex),
      mermaid_lagoon: new Color(biomePalette.mermaid_lagoon.altHex),
      candy_highlands: new Color(biomePalette.candy_highlands.altHex),
      starlight_peaks: new Color(biomePalette.starlight_peaks.altHex),
      fairy_realm: new Color(biomePalette.fairy_realm.altHex),
      noel_village: new Color(biomePalette.noel_village.altHex),
    };
    const regionDetailColors: Record<AdventureRegionId, Color> = {
      royal_citadel: new Color(biomePalette.royal_citadel.detailHex),
      mushroom_woods: new Color(biomePalette.mushroom_woods.detailHex),
      blossom_valley: new Color(biomePalette.blossom_valley.detailHex),
      crystal_sanctum: new Color(biomePalette.crystal_sanctum.detailHex),
      mermaid_lagoon: new Color(biomePalette.mermaid_lagoon.detailHex),
      candy_highlands: new Color(biomePalette.candy_highlands.detailHex),
      starlight_peaks: new Color(biomePalette.starlight_peaks.detailHex),
      fairy_realm: new Color(biomePalette.fairy_realm.detailHex),
      noel_village: new Color(biomePalette.noel_village.detailHex),
    };

    const desertTint = new Color(getDesertApronTintHex(theme));
    const stoneApronTint = new Color(getStoneApronTintHex(theme));

    const kernel: readonly { ox: number; oz: number; w: number }[] = [
      { ox: 0, oz: 0, w: 2.0 },
      { ox: 15, oz: 0, w: 1.0 },
      { ox: -15, oz: 0, w: 1.0 },
      { ox: 0, oz: 15, w: 1.0 },
      { ox: 0, oz: -15, w: 1.0 },
      { ox: 11, oz: 11, w: 0.75 },
      { ox: -11, oz: 11, w: 0.75 },
      { ox: 11, oz: -11, w: 0.75 },
      { ox: -11, oz: -11, w: 0.75 },
    ];

    const weights: Record<AdventureRegionId, number> = {
      royal_citadel: 0,
      mushroom_woods: 0,
      blossom_valley: 0,
      crystal_sanctum: 0,
      mermaid_lagoon: 0,
      candy_highlands: 0,
      starlight_peaks: 0,
      fairy_realm: 0,
      noel_village: 0,
    };

    const samplePos = { x: 0, z: 0 };
    const accum = new Color();
    const regionCol = new Color();

    for (let i = 0; i < count; i++) {
      // PlaneGeometry rotated by -PI/2 around X maps local (x, y, z) -> world (x, z, -y)
      const wx = posAttr.getX(i);
      const wz = -posAttr.getY(i);
      const r = Math.hypot(wx, wz);

      // Elevation displacement along local +Z (= world +Y)
      const elevation = this.evaluateTerrainHeight(wx, wz);
      posAttr.setZ(i, elevation);

      // Domain-warped geography coordinates (fade warp near origin courtyard)
      const warpFade = smoothstep(18, 48, r);
      const sx =
        wx +
        (this.warpNoiseA.noise(wx * 0.012, wz * 0.012) * 18 +
          this.warpNoiseB.noise(wx * 0.032, wz * 0.032) * 6.5) *
          warpFade;
      const sz =
        wz +
        (this.warpNoiseA.noise(wx * 0.012 + 37.3, wz * 0.012 - 19.1) * 18 +
          this.warpNoiseB.noise(wx * 0.032 - 11.7, wz * 0.032 + 23.9) * 6.5) *
          warpFade;

      for (const id of BIOME_ORDER) weights[id] = 0;
      let totalW = 0;

      for (let k = 0; k < kernel.length; k++) {
        const kp = kernel[k]!;
        samplePos.x = sx + kp.ox;
        samplePos.z = sz + kp.oz;
        const reg = getRegionAt(samplePos, worldRadius);
        weights[reg.id] += kp.w;
        totalW += kp.w;
      }

      const nCoarse = 0.5 + 0.5 * this.detailNoise.noise(wx * 0.022 + 5.2, wz * 0.022 - 8.4);
      const nFine = 0.5 + 0.5 * this.warpNoiseB.noise(wx * 0.068 - 14.1, wz * 0.068 + 11.7);
      const nRidge = Math.abs(this.detailNoise.noise(wx * 0.045 + 21.3, wz * 0.045 + 3.7));

      accum.setRGB(0, 0, 0);
      let sGrass = 0;
      let sSand = 0;
      let sSnow = 0;
      let sStone = 0;
      const invW = 1 / totalW;

      for (const id of BIOME_ORDER) {
        const w = weights[id] * invW;
        if (w <= 1e-4) continue;

        regionCol.copy(regionBaseColors[id]);
        const alt = regionAltColors[id];
        const detail = regionDetailColors[id];

        let rg = 0;
        let rs = 0;
        let rn = 0;
        let rt = 0;

        if (id === 'royal_citadel') {
          const courtyardMask = 1 - smoothstep(21, 31, r + (nCoarse - 0.5) * 4.5);
          regionCol.lerp(detail, smoothstep(0.32, 0.78, nFine) * 0.52);
          regionCol.lerp(alt, courtyardMask * 0.94);
          rt = 0.05 + courtyardMask * 0.91;
          rg = Math.max(0, 1 - rt);
        } else if (id === 'mermaid_lagoon') {
          const lagoonDeep = this.evaluateLagoonMask(wx, wz);
          const inlandGrass =
            (1 - smoothstep(0.0, 0.18, lagoonDeep)) * smoothstep(0.56, 0.88, nCoarse) * 0.24;
          regionCol.lerp(detail, smoothstep(0.04, 0.45, lagoonDeep) * 0.72);
          regionCol.lerp(alt, smoothstep(0.2, 0.78, lagoonDeep) * 0.92);
          rg = inlandGrass;
          rs = 1 - inlandGrass;
        } else if (id === 'blossom_valley') {
          const petalPatch = smoothstep(0.5, 0.68, nCoarse);
          const pathBand = 1 - smoothstep(0.0, 0.1, Math.abs(nRidge - 0.18));
          regionCol.lerp(alt, petalPatch * 0.92);
          regionCol.lerp(detail, pathBand * 0.36);
          rt = pathBand * 0.24;
          rs = 0.04 * (1 - rt);
          rg = Math.max(0, 1 - rt - rs);
        } else if (id === 'crystal_sanctum') {
          const iceRidge =
            smoothstep(0.58, 0.86, nCoarse) * 0.55 + (1 - smoothstep(0.0, 0.15, nRidge)) * 0.45;
          const iceVein = smoothstep(0.48, 0.84, nFine);
          regionCol.lerp(detail, iceVein * 0.62);
          regionCol.lerp(alt, clamp01(iceRidge) * 0.68);
          rt = clamp01(iceRidge) * 0.34;
          rn = 1 - rt;
        } else if (id === 'noel_village') {
          const packedSnow = smoothstep(0.38, 0.72, nCoarse);
          regionCol.lerp(alt, packedSnow * 0.28);
          regionCol.lerp(detail, nFine * 0.28);
          rt = 0.06 + packedSnow * 0.15;
          rn = 1 - rt;
        } else if (id === 'mushroom_woods') {
          const deepMoss =
            smoothstep(0.46, 0.82, nCoarse) * 0.68 + (1 - smoothstep(0.0, 0.14, nRidge)) * 0.32;
          const fairyGlade = smoothstep(0.5, 0.84, nFine);
          regionCol.lerp(alt, clamp01(deepMoss) * 0.58);
          regionCol.lerp(detail, fairyGlade * 0.58);
          rs = clamp01(deepMoss) * 0.18;
          rt = 0.04;
          rg = Math.max(0, 1 - rs - rt);
        } else if (id === 'candy_highlands') {
          const honeyHill = smoothstep(0.5, 0.82, nCoarse);
          const clover = smoothstep(0.44, 0.82, nFine);
          regionCol.lerp(detail, clover * 0.52);
          regionCol.lerp(alt, honeyHill * 0.62);
          rs = 0.08 + honeyHill * 0.24;
          rt = (1 - smoothstep(0.0, 0.12, nRidge)) * 0.1;
          rg = Math.max(0, 1 - rs - rt);
        } else if (id === 'fairy_realm') {
          // Soft pink-lilac enchanted fairy glade with pearlescent mint-crystal veins
          const petalSwirl = smoothstep(0.42, 0.78, nCoarse);
          const pixieVein = 1 - smoothstep(0.0, 0.14, nRidge);
          regionCol.lerp(alt, petalSwirl * 0.74);
          regionCol.lerp(detail, pixieVein * 0.58);
          rn = 0.24 + pixieVein * 0.34;
          rg = 0.56;
          rt = Math.max(0.08, 1 - rn - rg);
        } else {
          // starlight_peaks: enchanting twilight sapphire-lavender alpine meadow + silver-frosted quartz veins
          const heather = smoothstep(0.38, 0.74, nCoarse);
          const quartzVein = 1 - smoothstep(0.0, 0.13, nRidge);
          regionCol.lerp(alt, heather * 0.65);
          regionCol.lerp(detail, quartzVein * 0.68);
          rn = 0.2 + quartzVein * 0.36 + heather * 0.08;
          rg = 0.34 + heather * 0.34;
          rt = Math.max(0.12, 1 - rn - rg);
        }

        accum.r += regionCol.r * w;
        accum.g += regionCol.g * w;
        accum.b += regionCol.b * w;
        sGrass += rg * w;
        sSand += rs * w;
        sSnow += rn * w;
        sStone += rt * w;
      }

      // Local Feature 1: Royal Castle stone plaza around (0, 0) (r < 24) + cardinal stone walkways
      const royalPlaza = 1 - smoothstep(20, 27, r + (nFine - 0.5) * 3.0);
      if (royalPlaza > 0.001) {
        const blend = royalPlaza * 0.94;
        sGrass *= 1 - blend;
        sSand *= 1 - blend;
        sSnow *= 1 - blend;
        sStone = sStone * (1 - blend) + blend;
        accum.lerp(stoneApronTint, royalPlaza * 0.72);
      }

      // Local Feature 2: Subtle natural stone aprons around DEFAULT_SHELTERS
      for (let sIdx = 1; sIdx < DEFAULT_SHELTERS.length; sIdx++) {
        const shelter = DEFAULT_SHELTERS[sIdx]!;
        const dShelter = Math.hypot(wx - shelter.x, wz - shelter.z);
        if (dShelter > shelter.radius + 9) continue;
        const apron =
          1 -
          smoothstep(shelter.radius - 1.5, shelter.radius + 7.5, dShelter + (nFine - 0.5) * 2.8);
        if (apron <= 0.001) continue;
        if (shelter.kind === 'mermaid') {
          const b = apron * 0.65;
          sGrass *= 1 - b;
          sSnow *= 1 - b;
          sSand = sSand * (1 - b) + b * 0.48;
          sStone = sStone * (1 - b) + b * 0.52;
        } else if (shelter.kind === 'mushroom') {
          const b = apron * 0.68;
          sSnow *= 1 - b;
          sGrass = sGrass * (1 - b) + b * 0.22;
          sSand = sSand * (1 - b) + b * 0.28;
          sStone = sStone * (1 - b) + b * 0.5;
        } else if (shelter.kind === 'crystal') {
          const b = apron * 0.72;
          sGrass *= 1 - b;
          sSand *= 1 - b;
          sSnow = sSnow * (1 - b) + b * 0.34;
          sStone = sStone * (1 - b) + b * 0.66;
        } else {
          const b = apron * 0.78;
          sGrass *= 1 - b;
          sSand *= 1 - b;
          sSnow *= 1 - b;
          sStone = sStone * (1 - b) + b;
          accum.lerp(stoneApronTint, apron * 0.38);
        }
      }

      // Local Feature 3: Great Pyramid desert sand apron around (215, -55) (r < 34)
      const dPyramid = Math.hypot(wx - 215, wz + 55);
      if (dPyramid < 44) {
        const desertMask = 1 - smoothstep(24, 40, dPyramid + (nCoarse - 0.5) * 6.5);
        if (desertMask > 0.001) {
          const b = clamp01(desertMask * 1.15);
          sGrass *= 1 - b;
          sSnow *= 1 - b;
          sStone *= 1 - b;
          sSand = sSand * (1 - b) + b;
          accum.lerp(desertTint, desertMask * 0.88);
        }
      }

      // Local Feature 4: Subtle architectural ground aprons around key Real-World Wonders
      const dColosseum = Math.hypot(wx - 212, wz - 82);
      if (dColosseum < 28) {
        const colMask = 1 - smoothstep(14, 26, dColosseum + (nFine - 0.5) * 3.0);
        if (colMask > 0.001) {
          const innerSand = 1 - smoothstep(6, 12, dColosseum);
          const b = colMask * 0.85;
          sGrass *= 1 - b;
          sSnow *= 1 - b;
          sSand = sSand * (1 - b) + b * (0.24 + innerSand * 0.52);
          sStone = sStone * (1 - b) + b * (0.76 - innerSand * 0.52);
          accum.lerp(stoneApronTint, colMask * 0.62);
        }
      }

      const dTaj = Math.hypot(wx + 215, wz + 80);
      if (dTaj < 26) {
        const tajMask = 1 - smoothstep(13, 24, dTaj + (nFine - 0.5) * 2.5);
        if (tajMask > 0.001) {
          const b = tajMask * 0.72;
          sSand *= 1 - b;
          sSnow *= 1 - b;
          sGrass = sGrass * (1 - b) + b * 0.35;
          sStone = sStone * (1 - b) + b * 0.65;
          accum.lerp(stoneApronTint, tajMask * 0.45);
        }
      }

      const dWall = Math.hypot(wx + 62, wz + 218);
      if (dWall < 26) {
        const wallMask = 1 - smoothstep(13, 24, dWall + (nFine - 0.5) * 3.0);
        if (wallMask > 0.001) {
          const b = wallMask * 0.72;
          sGrass *= 1 - b;
          sSand *= 1 - b;
          sSnow *= 1 - b;
          sStone = sStone * (1 - b) + b;
        }
      }

      const dHaLong = Math.hypot(wx - 65, wz - 218);
      if (dHaLong < 28) {
        const bayMask = 1 - smoothstep(14, 26, dHaLong + (nFine - 0.5) * 3.0);
        if (bayMask > 0.001) {
          const b = bayMask * 0.78;
          sGrass *= 1 - b;
          sSnow *= 1 - b;
          sSand = sSand * (1 - b) + b * 0.62;
          sStone = sStone * (1 - b) + b * 0.38;
        }
      }

      // Normalize aSplat cleanly so x + y + z + w === 1.0
      const splatTotal = sGrass + sSand + sSnow + sStone;
      if (splatTotal > 1e-5) {
        const invS = 1 / splatTotal;
        splats[i * 4] = sGrass * invS;
        splats[i * 4 + 1] = sSand * invS;
        splats[i * 4 + 2] = sSnow * invS;
        splats[i * 4 + 3] = sStone * invS;
      } else {
        splats[i * 4] = 1;
        splats[i * 4 + 1] = 0;
        splats[i * 4 + 2] = 0;
        splats[i * 4 + 3] = 0;
      }

      // Subtle micro-relief shading so slopes & basins read naturally
      const reliefShade = 1 + elevation * 0.52 + (nFine - 0.5) * 0.04;
      colors[i * 3] = clamp01(accum.r * reliefShade);
      colors[i * 3 + 1] = clamp01(accum.g * reliefShade);
      colors[i * 3 + 2] = clamp01(accum.b * reliefShade);
    }

    geo.setAttribute('color', new Float32BufferAttribute(colors, 3));
    geo.setAttribute('aSplat', new Float32BufferAttribute(splats, 4));
    geo.computeVertexNormals();
    return geo;
  }

  /**
   * Non-clipping regional ground feature layers (`Y = -0.494..-0.489`) with
   * `polygonOffset: true`, `depthWrite: false`, and full real-time shadow reception.
   */
  private buildRegionalFeatureLayers(size: number, theme: VisualTheme): void {
    const textures = this.terrainTextures;
    if (!textures) return;
    const half = size / 2;
    if (half < 95) return;

    const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';

    // 0. Gleaming sunlit white-gold limestone courtyard border ring around Central Royal Citadel (0, 0)
    textures.courtyardStoneMap.repeat.set(7, 7);
    const courtyardRadius = 36;
    const courtyardGeo = this.createMaskedOverlayGeometry(
      courtyardRadius * 2,
      courtyardRadius * 2,
      28,
      0,
      0,
      false,
      (wx, wz, out) => {
        const r = Math.hypot(wx, wz);
        const innerFade = smoothstep(14, 19, r);
        const outerFade = 1 - smoothstep(23, courtyardRadius, r);
        out.set(1, 1, 1, innerFade * outerFade * 0.64);
      },
    );
    const courtyardMesh = new Mesh(
      courtyardGeo,
      new MeshStandardMaterial({
        color: isDark ? 0xc8d4f0 : 0xdcd4c4,
        map: textures.courtyardStoneMap,
        normalMap: textures.microNormalMap,
        normalScale: new Vector2(0.28, 0.28),
        transparent: true,
        opacity: isDark ? 0.64 : 0.74,
        roughness: 0.62,
        metalness: 0.1,
        envMapIntensity: 0.78,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        depthWrite: false,
      }),
    );
    courtyardMesh.rotation.x = -Math.PI / 2;
    courtyardMesh.position.y = -0.494;
    courtyardMesh.receiveShadow = true;
    this.group.add(courtyardMesh);
    this.featureMeshes.push(courtyardMesh);

    // 1. Crystal-clear luminous Caribbean turquoise lagoon & Sydney Opera harbour cove (mermaid_lagoon)
    const minX = Math.max(-half + 3, -252);
    const maxX = -34;
    const minZ = 10;
    const maxZ = Math.min(half - 3, 266);
    if (maxX - minX > 20 && maxZ - minZ > 20) {
      const spanX = maxX - minX;
      const spanZ = maxZ - minZ;
      const cx = (minX + maxX) * 0.5;
      const cz = (minZ + maxZ) * 0.5;

      textures.lagoonWaterMap.repeat.set(7, 7);
      textures.waterNormalMap.repeat.set(10.5, 10.5);
      const waterGeo = this.createMaskedOverlayGeometry(
        spanX,
        spanZ,
        68,
        cx,
        cz,
        false,
        (wx, wz, out) => {
          const mask = this.evaluateLagoonMask(wx, wz);
          if (mask <= 0.002) {
            out.set(1, 1, 1, 0);
            return;
          }
          const shore = smoothstep(0.02, 0.24, mask);
          const deep = smoothstep(0.28, 0.92, mask);
          // Shallow translucent crystal aqua -> luminous Caribbean turquoise -> jewel sapphire-teal depths
          const r = 0.72 * (1 - shore) + (isDark ? 0.08 : 0.06) * shore * (1 - deep * 0.48);
          const g = 0.94 * (1 - shore) + (isDark ? 0.74 : 0.78) * shore * (1 - deep * 0.28);
          const b = 0.96 * (1 - shore) + (isDark ? 0.92 : 0.9) * shore * (1 - deep * 0.1);
          const alpha = smoothstep(0.01, 0.16, mask) * (0.8 + deep * 0.2);
          out.set(r, g, b, alpha);
        },
      );

      const lagoonMat = new MeshStandardMaterial({
        map: textures.lagoonWaterMap,
        normalMap: textures.waterNormalMap,
        normalScale: new Vector2(0.56, 0.56),
        transparent: true,
        opacity: isDark ? 0.82 : 0.88,
        roughness: 0.09,
        metalness: 0.14,
        envMapIntensity: isDark ? 1.35 : 1.25,
        vertexColors: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
        depthWrite: false,
      });
      lagoonMat.customProgramCacheKey = () => 'lagoon-water-fairytale-v4';
      lagoonMat.onBeforeCompile = (shader) => {
        shader.uniforms['uWaterOffsetA'] = { value: this.waterOffsetA };
        shader.uniforms['uWaterOffsetB'] = { value: this.waterOffsetB };
        shader.uniforms['uSparkleTime'] = this.sparkleTimeUniform;
        shader.uniforms['uLagoonGlow'] = { value: isDark ? 0.92 : 0.95 };
        shader.uniforms['uLagoonMinLit'] = { value: isDark ? 0.48 : 0.22 };
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
varying vec3 vWorldPosLagoon;`,
          )
          .replace(
            '#include <worldpos_vertex>',
            `#include <worldpos_vertex>
vWorldPosLagoon = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
          );
        shader.fragmentShader = shader.fragmentShader
          .replace(
            '#include <common>',
            `#include <common>
uniform vec2 uWaterOffsetA;
uniform vec2 uWaterOffsetB;
uniform float uSparkleTime;
uniform float uLagoonGlow;
uniform float uLagoonMinLit;
varying vec3 vWorldPosLagoon;`,
          )
          .replace(
            '#include <normal_fragment_maps>',
            `#ifdef USE_NORMALMAP_TANGENTSPACE
  vec2 wUvA = vNormalMapUv + uWaterOffsetA;
  vec2 wUvB = mat2( 0.80, -0.60, 0.60, 0.80 ) * ( vNormalMapUv * 1.37 ) + uWaterOffsetB;
  vec3 wN1 = texture2D( normalMap, wUvA ).xyz * 2.0 - 1.0;
  vec3 wN2 = texture2D( normalMap, wUvB ).xyz * 2.0 - 1.0;
  vec2 wN2Rot = mat2( 0.80, 0.60, -0.60, 0.80 ) * wN2.xy;
  vec3 mapN = normalize( vec3( ( wN1.xy + wN2Rot ) * 0.58, max( 0.2, wN1.z * wN2.z ) ) );
  mapN.xy *= normalScale;
  normal = normalize( tbn * mapN );
#endif`,
          )
          .replace(
            '#include <transmission_fragment>',
            `#include <transmission_fragment>
{
  // Animated sunlit/moonlit Caribbean turquoise caustics & view-dependent diamond water glints
  vec2 lwXZ = vWorldPosLagoon.xz * 0.24;
  float caustA = sin( lwXZ.x * 2.3 + lwXZ.y * 1.1 + uSparkleTime * 1.45 );
  float caustB = cos( lwXZ.y * 2.5 - lwXZ.x * 1.3 - uSparkleTime * 1.18 );
  float caustWeb = pow( max( 0.0, 1.0 - abs( caustA + caustB ) * 0.62 ), 3.2 );

  vec3 viewDirL = normalize( cameraPosition - vWorldPosLagoon );
  vec3 sunDirL = normalize( vec3( -0.541, 0.708, 0.458 ) );
  vec3 halfDirL = normalize( sunDirL + viewDirL );
  vec3 worldWaveN = normalize( vec3(
    sin( lwXZ.x * 4.2 + uSparkleTime * 2.2 ) * 0.22 + cos( lwXZ.y * 5.1 - uSparkleTime * 1.8 ) * 0.16,
    1.0,
    cos( lwXZ.y * 4.5 - uSparkleTime * 2.0 ) * 0.22 + sin( lwXZ.x * 4.8 + uSparkleTime * 1.6 ) * 0.16
  ) );
  float diamondGlint = pow( max( dot( worldWaveN, halfDirL ), 0.0 ), 44.0 );
  float fresnelL = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.2 );
  float distFadeL = smoothstep( 185.0, 18.0, length( cameraPosition - vWorldPosLagoon ) );
  float sunLitL = clamp( dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) * 2.1 + uLagoonMinLit, uLagoonMinLit, 1.0 );

  vec3 crystalCausticCol = vec3( 0.08, 0.62, 0.72 ) * caustWeb * 0.20 + vec3( 0.18, 0.68, 0.82 ) * fresnelL * 0.18;
  vec3 sunGlintCol = vec3( 1.24, 1.30, 1.34 ) * diamondGlint * 0.96 * distFadeL;
  totalEmissiveRadiance += ( crystalCausticCol + sunGlintCol ) * sunLitL * uLagoonGlow;
}`,
          );
      };

      this.lagoonMesh = new Mesh(waterGeo, lagoonMat);
      this.lagoonMesh.rotation.x = -Math.PI / 2;
      this.lagoonMesh.position.set(cx, -0.492, cz);
      this.lagoonMesh.receiveShadow = true;
      this.group.add(this.lagoonMesh);
      this.featureMeshes.push(this.lagoonMesh);

      textures.lagoonFoamMap.repeat.set(6, 6);
      const foamGeo = this.createMaskedOverlayGeometry(
        spanX,
        spanZ,
        54,
        cx,
        cz,
        false,
        (wx, wz, out) => {
          const mask = this.evaluateLagoonMask(wx, wz);
          const shoreBand = smoothstep(0.01, 0.12, mask) * (1 - smoothstep(0.14, 0.42, mask));
          out.set(0.84, 0.94, 0.96, shoreBand * 0.92);
        },
      );

      this.lagoonFoamMesh = new Mesh(
        foamGeo,
        new MeshStandardMaterial({
          map: textures.lagoonFoamMap,
          transparent: true,
          opacity: 0.64,
          roughness: 0.44,
          metalness: 0.04,
          vertexColors: true,
          polygonOffset: true,
          polygonOffsetFactor: -2,
          polygonOffsetUnits: -2,
          depthWrite: false,
        }),
      );
      this.lagoonFoamMesh.rotation.x = -Math.PI / 2;
      this.lagoonFoamMesh.position.set(cx, -0.491, cz);
      this.lagoonFoamMesh.receiveShadow = true;
      this.group.add(this.lagoonFoamMesh);
      this.featureMeshes.push(this.lagoonFoamMesh);
    }

    // 2. Jewel-like mirror-reflective frosted glacial ice sheets in crystal_sanctum
    textures.iceSheetMap.repeat.set(2.5, 2.5);
    const iceMat = new MeshStandardMaterial({
      color: isDark ? 0x9ecbf6 : 0xb2dff6,
      map: textures.iceSheetMap,
      normalMap: textures.waterNormalMap,
      normalScale: new Vector2(0.11, 0.11),
      transparent: true,
      opacity: isDark ? 0.86 : 0.91,
      roughness: 0.11,
      metalness: 0.14,
      envMapIntensity: isDark ? 1.25 : 1.08,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      depthWrite: false,
    });
    iceMat.customProgramCacheKey = () => 'glacial-ice-fairytale-v4';
    iceMat.onBeforeCompile = (shader) => {
      shader.uniforms['uSparkleTime'] = this.sparkleTimeUniform;
      shader.uniforms['uIceSparkle'] = { value: isDark ? 0.92 : 1.04 };
      shader.uniforms['uIceMinLit'] = { value: isDark ? 0.48 : 0.22 };
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
varying vec3 vWorldPosIce;`,
        )
        .replace(
          '#include <worldpos_vertex>',
          `#include <worldpos_vertex>
vWorldPosIce = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
uniform float uSparkleTime;
uniform float uIceSparkle;
uniform float uIceMinLit;
varying vec3 vWorldPosIce;

vec3 iceHash32( vec2 p ) {
  vec3 p3 = fract( vec3( p.xyx ) * vec3( 0.1031, 0.1030, 0.0973 ) );
  p3 += dot( p3, p3.yxz + 33.33 );
  return fract( ( p3.xxy + p3.yzz ) * p3.zyx );
}`,
        )
        .replace(
          '#include <transmission_fragment>',
          `#include <transmission_fragment>
{
  // Crystal mirror Fresnel prism sheen & dancing frost-diamond glints
  vec3 viewVecI = cameraPosition - vWorldPosIce;
  float distI = length( viewVecI );
  vec3 viewDirI = viewVecI / max( distI, 0.001 );
  vec3 sunDirI = normalize( vec3( -0.541, 0.708, 0.458 ) );
  vec3 halfDirI = normalize( sunDirI + viewDirI );

  vec2 iCell = vWorldPosIce.xz * 1.45;
  vec3 iRnd = iceHash32( floor( iCell ) );
  vec2 iDiff = fract( iCell ) - ( 0.2 + iRnd.xy * 0.6 );
  float iPin = exp( -dot( iDiff, iDiff ) * 62.0 ) * step( 0.42, iRnd.z );
  vec3 iFacet = normalize( vec3( ( iRnd.x - 0.5 ) * 1.05, 1.0, ( iRnd.y - 0.5 ) * 1.05 ) );
  float iView = pow( max( dot( iFacet, halfDirI ), 0.0 ), 12.0 );
  float iTwinkle = pow( 0.5 + 0.5 * sin( uSparkleTime * ( 2.6 + iRnd.x * 3.4 ) + iRnd.y * 6.28318 ), 2.0 );
  float iFade = smoothstep( 160.0, 18.0, distI );
  float iFresnel = pow( 1.0 - saturate( dot( normal, normalize( vViewPosition ) ) ), 3.0 );
  float iSunLit = clamp( dot( reflectedLight.directDiffuse, vec3( 0.333 ) ) * 2.0 + uIceMinLit, uIceMinLit, 1.0 );

  vec3 frostPrism = vec3( 0.18, 0.52, 0.82 ) * iFresnel * 0.18;
  vec3 frostSparkle = vec3( 0.98, 1.12, 1.28 ) * iPin * ( 0.18 + 0.82 * iView ) * iTwinkle * iFade * 0.98;
  totalEmissiveRadiance += ( frostPrism + frostSparkle ) * iSunLit * uIceSparkle;
}`,
        );
    };
    for (const patch of ICE_POND_PATCHES) {
      if (Math.abs(patch.x) + patch.rx > half - 4 || Math.abs(patch.z) + patch.rz > half - 4) {
        continue;
      }
      const span = Math.max(patch.rx, patch.rz) * 2.4;
      const iceGeo = this.createMaskedOverlayGeometry(
        span,
        span,
        24,
        patch.x,
        patch.z,
        false,
        (wx, wz, out) => {
          const m = this.evaluateBasinMask(wx, wz, patch);
          const tint = isDark ? 0.84 : 0.9;
          out.set(tint * 0.84, tint * 0.95, tint, smoothstep(0.02, 0.26, m));
        },
      );
      const iceMesh = new Mesh(iceGeo, iceMat);
      iceMesh.rotation.x = -Math.PI / 2;
      iceMesh.position.set(patch.x, -0.491, patch.z);
      iceMesh.receiveShadow = true;
      this.group.add(iceMesh);
      this.featureMeshes.push(iceMesh);
    }

    // 3. Soft fallen sakura petal drifts across blossom_valley (contoured to terrainHeight)
    textures.sakuraPetalMap.repeat.set(3, 3);
    const sakuraMat = new MeshStandardMaterial({
      map: textures.sakuraPetalMap,
      transparent: true,
      opacity: isDark ? 0.8 : 0.92,
      roughness: 0.82,
      metalness: 0.02,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      depthWrite: false,
    });
    for (const patch of SAKURA_DRIFT_PATCHES) {
      if (Math.abs(patch.x) + patch.rx > half - 4 || Math.abs(patch.z) + patch.rz > half - 4) {
        continue;
      }
      const span = Math.max(patch.rx, patch.rz) * 2.4;
      const petalGeo = this.createMaskedOverlayGeometry(
        span,
        span,
        24,
        patch.x,
        patch.z,
        true,
        (wx, wz, out) => {
          const m = this.evaluateBasinMask(wx, wz, patch);
          const tint = isDark ? 0.9 : 1.0;
          out.set(tint, tint * 0.94, tint * 0.97, smoothstep(0.04, 0.34, m));
        },
      );
      const petalMesh = new Mesh(petalGeo, sakuraMat);
      petalMesh.rotation.x = -Math.PI / 2;
      petalMesh.position.set(patch.x, -0.49, patch.z);
      petalMesh.receiveShadow = true;
      this.group.add(petalMesh);
      this.featureMeshes.push(petalMesh);
    }

    // 4. Enchanted mossy woodland glade overlay in mushroom_woods (contoured to terrainHeight)
    textures.woodlandMossMap.repeat.set(3, 3);
    const mossMat = new MeshStandardMaterial({
      map: textures.woodlandMossMap,
      transparent: true,
      opacity: isDark ? 0.72 : 0.82,
      roughness: 0.88,
      metalness: 0.02,
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
      depthWrite: false,
    });
    for (const patch of WOODLAND_MOSS_PATCHES) {
      if (Math.abs(patch.x) + patch.rx > half - 4 || Math.abs(patch.z) + patch.rz > half - 4) {
        continue;
      }
      const span = Math.max(patch.rx, patch.rz) * 2.4;
      const mossGeo = this.createMaskedOverlayGeometry(
        span,
        span,
        22,
        patch.x,
        patch.z,
        true,
        (wx, wz, out) => {
          const m = this.evaluateBasinMask(wx, wz, patch);
          out.set(1, 1, 1, smoothstep(0.05, 0.34, m));
        },
      );
      const mossMesh = new Mesh(mossGeo, mossMat);
      mossMesh.rotation.x = -Math.PI / 2;
      mossMesh.position.set(patch.x, -0.493, patch.z);
      mossMesh.receiveShadow = true;
      this.group.add(mossMesh);
      this.featureMeshes.push(mossMesh);
    }
  }

  /** Build a subdivided overlay plane with RGBA vertex colors and optional terrain contouring. */
  private createMaskedOverlayGeometry(
    width: number,
    height: number,
    segments: number,
    centerX: number,
    centerZ: number,
    followTerrain: boolean,
    evalRgba: (
      wx: number,
      wz: number,
      out: { set(r: number, g: number, b: number, a: number): void },
    ) => void,
  ): PlaneGeometry {
    const geo = new PlaneGeometry(width, height, segments, segments);
    const posAttr = geo.attributes['position'];
    if (!posAttr) return geo;

    const count = posAttr.count;
    const rgba = new Float32Array(count * 4);
    let cr = 1;
    let cg = 1;
    let cb = 1;
    let ca = 1;
    const out = {
      set: (r: number, g: number, b: number, a: number): void => {
        cr = r;
        cg = g;
        cb = b;
        ca = a;
      },
    };

    for (let i = 0; i < count; i++) {
      const wx = centerX + posAttr.getX(i);
      const wz = centerZ - posAttr.getY(i);
      if (followTerrain) {
        posAttr.setZ(i, this.evaluateTerrainHeight(wx, wz));
      }
      evalRgba(wx, wz, out);
      rgba[i * 4] = cr;
      rgba[i * 4 + 1] = cg;
      rgba[i * 4 + 2] = cb;
      rgba[i * 4 + 3] = ca;
    }

    geo.setAttribute('color', new Float32BufferAttribute(rgba, 4));
    if (followTerrain) {
      geo.computeVertexNormals();
    }
    return geo;
  }

  /**
   * Procedural 1024×1024 Gleaming Sunlit White-Gold Marble & Radiant Gilded
   * Filigree Royal Sunburst Compass Mosaic centered around `(0, 0)`.
   */
  private createRoyalSunburstMosaicTexture(theme: VisualTheme): CanvasTexture {
    if (typeof document === 'undefined') {
      const texture = new CanvasTexture();
      texture.colorSpace = SRGBColorSpace;
      return texture;
    }

    const dim = 1024;
    const cx = dim / 2;
    const cy = dim / 2;
    const canvas = document.createElement('canvas');
    canvas.width = dim;
    canvas.height = dim;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      const isDark = theme === 'crystal_garden' || theme === 'starlight_galaxy';
      const isCandy = theme === 'candy_island';
      const rng = createSeededRng(6143);

      const marblePearl = isDark
        ? 'rgba(142, 162, 210, 0.86)'
        : isCandy
          ? 'rgba(244, 232, 230, 0.94)'
          : 'rgba(242, 235, 218, 0.95)';
      const marbleChampagne = isDark
        ? 'rgba(114, 132, 180, 0.82)'
        : isCandy
          ? 'rgba(228, 210, 212, 0.90)'
          : 'rgba(224, 210, 184, 0.91)';
      const stoneEdgeLight = isDark ? 'rgba(208, 228, 255, 0.34)' : 'rgba(255, 252, 240, 0.60)';
      const carvedMortar = isDark ? 'rgba(40, 52, 86, 0.78)' : 'rgba(122, 98, 62, 0.72)';
      const goldBright = isDark ? 'rgba(255, 218, 108, 0.96)' : 'rgba(255, 206, 76, 0.98)';
      const goldRich = isDark ? 'rgba(196, 146, 48, 0.95)' : 'rgba(196, 134, 28, 0.96)';
      const goldHighlight = isDark ? 'rgba(255, 244, 196, 0.78)' : 'rgba(255, 244, 196, 0.86)';
      const filigreeAccent =
        theme === 'starlight_galaxy'
          ? 'rgba(128, 206, 255, 0.84)'
          : theme === 'crystal_garden'
            ? 'rgba(232, 162, 230, 0.84)'
            : theme === 'candy_island'
              ? 'rgba(248, 172, 198, 0.86)'
              : 'rgba(238, 192, 92, 0.86)';
      const jewelColors = isDark
        ? ['#7ce8ff', '#ff9ae0', '#ffe478', '#8affd4']
        : ['#48d8ff', '#ff7eb8', '#ffd84d', '#58e69a'];

      // Radial gleaming white-gold marble ashlar rings (inner r=185 .. outer r=480)
      const ringBands: readonly [number, number, number][] = [
        [185, 245, 24],
        [245, 345, 32],
        [345, 448, 40],
        [448, 480, 48],
      ];

      for (let b = 0; b < ringBands.length; b++) {
        const [rIn, rOut, segs] = ringBands[b]!;
        const step = (Math.PI * 2) / segs;
        const rotOffset = (b % 2) * (step * 0.5);

        for (let s = 0; s < segs; s++) {
          const a0 = s * step + rotOffset + 0.004;
          const a1 = (s + 1) * step + rotOffset - 0.004;
          ctx.beginPath();
          ctx.arc(cx, cy, rOut - 2, a0, a1);
          ctx.arc(cx, cy, rIn + 2, a1, a0, true);
          ctx.closePath();

          ctx.fillStyle = (s + b) % 2 === 0 ? marblePearl : marbleChampagne;
          ctx.fill();
          ctx.strokeStyle = carvedMortar;
          ctx.lineWidth = 2.0;
          ctx.stroke();

          // Luminous polished marble bevel catchlight
          ctx.beginPath();
          ctx.arc(cx, cy, rOut - 4.2, a0 + 0.006, a1 - 0.006);
          ctx.strokeStyle = stoneEdgeLight;
          ctx.lineWidth = 1.4;
          ctx.stroke();
        }
      }

      // Delicate warm gold-veined white marble striations & mineral shimmer across stone rings
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 480, 0, Math.PI * 2);
      ctx.arc(cx, cy, 185, 0, Math.PI * 2, true);
      ctx.clip();
      ctx.lineCap = 'round';
      for (let v = 0; v < 48; v++) {
        const a0 = rng.random() * Math.PI * 2;
        const r0 = 190 + rng.random() * 270;
        const span = 0.25 + rng.random() * 0.45;
        const r1 = Math.max(190, Math.min(474, r0 + (rng.random() - 0.5) * 60));
        ctx.strokeStyle = isDark ? 'rgba(218, 232, 255, 0.14)' : 'rgba(228, 198, 134, 0.22)';
        ctx.lineWidth = 1.0 + rng.random() * 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a0) * r0, cy + Math.sin(a0) * r0);
        ctx.quadraticCurveTo(
          cx + Math.cos(a0 + span * 0.5) * ((r0 + r1) * 0.5 + (rng.random() - 0.5) * 28),
          cy + Math.sin(a0 + span * 0.5) * ((r0 + r1) * 0.5 + (rng.random() - 0.5) * 28),
          cx + Math.cos(a0 + span) * r1,
          cy + Math.sin(a0 + span) * r1,
        );
        ctx.stroke();
      }
      for (let i = 0; i < 1100; i++) {
        const a = rng.random() * Math.PI * 2;
        const rad = 186 + rng.random() * 292;
        const sx = cx + Math.cos(a) * rad;
        const sy = cy + Math.sin(a) * rad;
        const size = 1.1 + rng.random() * 2.0;
        ctx.fillStyle =
          i % 2 === 0
            ? isDark
              ? 'rgba(232, 244, 255, 0.18)'
              : 'rgba(255, 252, 238, 0.34)'
            : isDark
              ? 'rgba(182, 198, 240, 0.14)'
              : 'rgba(224, 196, 136, 0.22)';
        ctx.fillRect(sx, sy, size, size * 0.75);
      }
      ctx.restore();

      // Ornate 16-lobe gilded filigree petal scrollwork wreath inside the central ring
      for (let i = 0; i < 16; i++) {
        const a0 = (i / 16) * Math.PI * 2;
        const aMid = ((i + 0.5) / 16) * Math.PI * 2;
        const a1 = ((i + 1) / 16) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a0) * 246, cy + Math.sin(a0) * 246);
        ctx.quadraticCurveTo(
          cx + Math.cos(aMid) * 336,
          cy + Math.sin(aMid) * 336,
          cx + Math.cos(a1) * 246,
          cy + Math.sin(a1) * 246,
        );
        ctx.strokeStyle = goldRich;
        ctx.lineWidth = 4.2;
        ctx.stroke();
        ctx.strokeStyle = goldBright;
        ctx.lineWidth = 2.0;
        ctx.stroke();
      }

      // 16 Radiant Gilded Gold Compass Sunburst Rays with beveled sunlit facets
      for (let i = 0; i < 16; i++) {
        const angle = (i / 16) * Math.PI * 2;
        const isMajor = i % 2 === 0;
        const rInner = 192;
        const rOuter = isMajor ? 470 : 412;
        const halfSpread = isMajor ? 0.064 : 0.034;

        const tipX = cx + Math.cos(angle) * rOuter;
        const tipY = cy + Math.sin(angle) * rOuter;
        const midX = cx + Math.cos(angle) * rInner;
        const midY = cy + Math.sin(angle) * rInner;
        const leftX = cx + Math.cos(angle - halfSpread) * rInner;
        const leftY = cy + Math.sin(angle - halfSpread) * rInner;
        const rightX = cx + Math.cos(angle + halfSpread) * rInner;
        const rightY = cy + Math.sin(angle + halfSpread) * rInner;

        // Sunlit gilded left facet
        ctx.beginPath();
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(midX, midY);
        ctx.closePath();
        ctx.fillStyle = isMajor ? goldBright : filigreeAccent;
        ctx.fill();

        // Rich burnished gold right facet
        ctx.beginPath();
        ctx.moveTo(midX, midY);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(rightX, rightY);
        ctx.closePath();
        ctx.fillStyle = isMajor ? goldRich : carvedMortar;
        ctx.fill();

        // Gleaming spine highlight down the center of each major ray
        if (isMajor) {
          ctx.beginPath();
          ctx.moveTo(midX, midY);
          ctx.lineTo(tipX, tipY);
          ctx.strokeStyle = goldHighlight;
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }

        // Crisp stone-groove outline
        ctx.beginPath();
        ctx.moveTo(leftX, leftY);
        ctx.lineTo(tipX, tipY);
        ctx.lineTo(rightX, rightY);
        ctx.closePath();
        ctx.strokeStyle = carvedMortar;
        ctx.lineWidth = isMajor ? 2.2 : 1.5;
        ctx.stroke();
      }

      // Concentric radiant gilded filigree bands
      const rings: readonly { r: number; w: number; stroke: string }[] = [
        { r: 235, w: 9, stroke: carvedMortar },
        { r: 235, w: 5.5, stroke: goldBright },
        { r: 245, w: 2.4, stroke: goldRich },
        { r: 345, w: 11, stroke: carvedMortar },
        { r: 345, w: 6.5, stroke: goldBright },
        { r: 345, w: 2.0, stroke: goldHighlight },
        { r: 362, w: 2.8, stroke: filigreeAccent },
        { r: 448, w: 9, stroke: carvedMortar },
        { r: 448, w: 5.2, stroke: goldBright },
        { r: 477, w: 3.2, stroke: goldRich },
      ];
      for (const ring of rings) {
        ctx.beginPath();
        ctx.arc(cx, cy, ring.r, 0, Math.PI * 2);
        ctx.strokeStyle = ring.stroke;
        ctx.lineWidth = ring.w;
        ctx.stroke();
      }

      // 32 gilded compass degree ticks
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        const r0 = i % 4 === 0 ? 350 : 356;
        const r1 = i % 4 === 0 ? 442 : 392;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.strokeStyle = i % 4 === 0 ? goldBright : goldRich;
        ctx.lineWidth = i % 4 === 0 ? 3.0 : 1.6;
        ctx.stroke();
      }

      // 8 Jewelled Gilded Filigree Compass Medallions
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const mx = cx + Math.cos(a) * 448;
        const my = cy + Math.sin(a) * 448;
        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(a + Math.PI / 4);
        ctx.fillStyle = goldBright;
        ctx.strokeStyle = carvedMortar;
        ctx.lineWidth = 2.8;
        ctx.fillRect(-13, -13, 26, 26);
        ctx.strokeRect(-13, -13, 26, 26);
        // Inner luminous fairytale gemstone inlay
        ctx.fillStyle = jewelColors[i % jewelColors.length]!;
        ctx.fillRect(-6.5, -6.5, 13, 13);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fillRect(-5, -5, 4.5, 4.5);
        ctx.restore();
      }

      // Smooth outer edge feather into the surrounding courtyard flagstones
      ctx.globalCompositeOperation = 'destination-in';
      const maskGrad = ctx.createRadialGradient(cx, cy, 456, cx, cy, 496);
      maskGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      maskGrad.addColorStop(0.75, 'rgba(255, 255, 255, 0.85)');
      maskGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = maskGrad;
      ctx.fillRect(0, 0, dim, dim);
      ctx.globalCompositeOperation = 'source-over';
    }

    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    texture.needsUpdate = true;
    return texture;
  }

  private createRainbowPortalTexture(repeats: number): CanvasTexture {
    if (typeof document === 'undefined') {
      const texture = new CanvasTexture();
      texture.colorSpace = SRGBColorSpace;
      texture.wrapS = RepeatWrapping;
      texture.repeat.set(repeats, 1);
      return texture;
    }

    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');

    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 256, 0);
      grad.addColorStop(0.0, '#ff85d0');
      grad.addColorStop(0.17, '#ffb685');
      grad.addColorStop(0.34, '#fff08a');
      grad.addColorStop(0.51, '#85ffd4');
      grad.addColorStop(0.68, '#80d8ff');
      grad.addColorStop(0.85, '#c799ff');
      grad.addColorStop(1.0, '#ff85d0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 64);

      ctx.globalCompositeOperation = 'destination-in';
      const alphaGrad = ctx.createLinearGradient(0, 0, 0, 64);
      alphaGrad.addColorStop(0, 'rgba(255,255,255,0.05)');
      alphaGrad.addColorStop(0.45, 'rgba(255,255,255,0.65)');
      alphaGrad.addColorStop(1, 'rgba(255,255,255,0.95)');
      ctx.fillStyle = alphaGrad;
      ctx.fillRect(0, 0, 256, 64);
    }

    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.repeat.set(repeats, 1);
    texture.needsUpdate = true;
    return texture;
  }

  private disposeMeshes(): void {
    this.hideShrinkPreview();

    const disposables: DisposableObj[] = [];
    if (this.floor) disposables.push(this.floor);
    if (this.sunburstMosaic) disposables.push(this.sunburstMosaic);
    if (this.grid) disposables.push(this.grid);
    if (this.frame) disposables.push(this.frame);
    for (const m of this.featureMeshes) disposables.push(m);
    for (const m of this.wallMeshes) disposables.push(m);

    const disposedGeos = new Set<{ dispose(): void }>();
    const disposedMats = new Set<{ dispose(): void }>();

    for (const obj of disposables) {
      this.group.remove(obj as unknown as Mesh);
      if (!disposedGeos.has(obj.geometry)) {
        obj.geometry.dispose();
        disposedGeos.add(obj.geometry);
      }
      if (Array.isArray(obj.material)) {
        for (const mat of obj.material) {
          if (!disposedMats.has(mat)) {
            mat.dispose();
            disposedMats.add(mat);
          }
        }
      } else if (!disposedMats.has(obj.material)) {
        obj.material.dispose();
        disposedMats.add(obj.material);
      }
    }

    this.terrainTextures?.dispose();
    this.terrainTextures = undefined;
    this.sunburstTexture?.dispose();
    this.sunburstTexture = undefined;
    this.portalTexture?.dispose();
    this.portalTexture = undefined;

    this.floor = undefined;
    this.sunburstMosaic = undefined;
    this.lagoonMesh = undefined;
    this.lagoonFoamMesh = undefined;
    this.featureMeshes = [];
    this.grid = undefined;
    this.frame = undefined;
    this.wallMeshes = [];
    this.portalMaterials = [];
    this.railMaterials = [];
  }
}
