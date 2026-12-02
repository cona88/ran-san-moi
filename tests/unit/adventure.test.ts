import { describe, expect, it } from 'vitest';
import {
  ADVENTURE_REGIONS,
  CHAPTER_XP_REWARD,
  createInitialLandmarks,
  createInitialState,
  DEFAULT_LANDMARKS,
  DEFAULT_SHELTERS,
  FAIRY_PALACE_SHELTER_ID,
  FAIRY_REALM_CENTER,
  FAIRY_REALM_RADIUS,
  findLandmarkById,
  findNearestUndiscoveredWonder,
  getClimateAt,
  getClimateForRegion,
  getLandmarkNarrationVi,
  getRegionAt,
  LANDMARK_BUTTERFLY_CHARGE_BONUS,
  LANDMARK_DISCOVERY_SCORE,
  LANDMARK_DISCOVERY_XP,
  reduce,
  REGION_CLIMATES,
  stepAdventure,
  type AdventureRegionId,
  type BiomeClimateId,
  type GameState,
  type WorldLandmark,
} from '../../src/core';

function startPlaying(opts?: Parameters<typeof createInitialState>[0]): GameState {
  const s = reduce(createInitialState({ seed: 42, ...opts }), { type: 'start' });
  return {
    ...s,
    bots: [],
    orbs: [],
    roamingMonsters: [],
    hazards: [],
    quest: null,
  };
}

describe('Colossal Open-World Adventure (src/core/adventure.ts)', () => {
  describe('Initial state, reset, and origin stability', () => {
    it('initializes 18 landmarks, currentLandmarkId null, royal_citadel region, and chapter 0 at spawn', () => {
      const ready = createInitialState({ seed: 7 });
      expect(ready.landmarks).toHaveLength(18);
      expect(ready.discoveredLandmarkIds).toEqual([]);
      expect(ready.currentLandmarkId).toBeNull();
      expect(ready.discoveredShelterIds).toEqual(['shelter-castle-center']);
      expect(ready.visitedRegionIds).toEqual(['royal_citadel']);
      expect(ready.currentRegionId).toBe('royal_citadel');
      expect(ready.adventureChapter).toBe(0);

      // Ticking near (0, 0) with 1 discovered shelter (< 2) keeps chapter 0 and royal_citadel
      let playing = startPlaying({ seed: 7 });
      const rngBefore = playing.rng;
      playing = stepAdventure(playing);
      expect(playing.adventureChapter).toBe(0);
      expect(playing.currentLandmarkId).toBeNull();
      expect(playing.visitedRegionIds).toEqual(['royal_citadel']);
      expect(playing.currentRegionId).toBe('royal_citadel');
      expect(playing.rng).toEqual(rngBefore);
    });

    it('resets adventure progress and currentLandmarkId cleanly on reset action', () => {
      let s = startPlaying();
      s = {
        ...s,
        snake: [{ x: -82, z: -62 }],
        prevSnake: [{ x: -82, z: -62 }],
      };
      s = reduce(s, { type: 'tick' });
      expect(s.discoveredLandmarkIds).toContain('landmark-world-tree');
      expect(s.currentLandmarkId).toBe('landmark-world-tree');
      expect(s.adventureChapter).toBe(1);
      expect(s.visitedRegionIds.length).toBeGreaterThan(1);

      const reset = reduce(s, { type: 'reset' });
      expect(reset.discoveredLandmarkIds).toEqual([]);
      expect(reset.currentLandmarkId).toBeNull();
      expect(reset.discoveredShelterIds).toEqual(['shelter-castle-center']);
      expect(reset.visitedRegionIds).toEqual(['royal_citadel']);
      expect(reset.currentRegionId).toBe('royal_citadel');
      expect(reset.adventureChapter).toBe(0);
    });
  });

  describe('Landmarks geometry and worldRadius scaling', () => {
    it('places all 18 landmarks >= 80u from origin, >= 40u from every shelter, and >= 40u pairwise', () => {
      expect(DEFAULT_LANDMARKS).toHaveLength(18);
      const kinds = new Set(DEFAULT_LANDMARKS.map((lm) => lm.kind));
      expect(kinds).toEqual(
        new Set([
          'world_tree',
          'rainbow_arch',
          'crystal_falls',
          'astral_observatory',
          'moon_shrine',
          'dragon_colosseum',
          'eiffel_tower',
          'great_pyramid',
          'great_wall',
          'taj_mahal',
          'roman_colosseum',
          'statue_of_liberty',
          'sydney_opera',
          'ha_long_bay',
          'aurora_palace',
          'skywater_isles',
          'moonlit_mushrooms',
          'noel_village',
        ]),
      );

      for (let i = 0; i < DEFAULT_LANDMARKS.length; i++) {
        const lm = DEFAULT_LANDMARKS[i]!;
        const distFromOrigin = Math.hypot(lm.x, lm.z);
        expect(distFromOrigin).toBeGreaterThanOrEqual(80);
        for (const shelter of DEFAULT_SHELTERS) {
          const distToShelter = Math.hypot(lm.x - shelter.x, lm.z - shelter.z);
          expect(distToShelter).toBeGreaterThanOrEqual(40);
        }
        for (let j = i + 1; j < DEFAULT_LANDMARKS.length; j++) {
          const other = DEFAULT_LANDMARKS[j]!;
          const pairDist = Math.hypot(lm.x - other.x, lm.z - other.z);
          expect(pairDist).toBeGreaterThanOrEqual(40);
        }
      }
    });

    it('supplies Vietnamese narration for the 10 fantasy and 8 real-world landmarks', () => {
      const fantasy = DEFAULT_LANDMARKS.filter((landmark) => landmark.isRealWonder === false);
      const realWonders = DEFAULT_LANDMARKS.filter((landmark) => landmark.isRealWonder === true);

      expect(fantasy).toHaveLength(10);
      expect(realWonders).toHaveLength(8);

      for (const lm of fantasy) {
        expect(lm.isRealWonder).toBe(false);
        expect(lm.factShortVi?.length).toBeGreaterThan(10);
        expect(lm.voiceAge6Vi?.length).toBeGreaterThan(10);
        expect(lm.voiceAge9Vi?.length).toBeGreaterThan(10);
      }

      const expectedRealWonders = [
        {
          id: 'landmark-eiffel-tower',
          kind: 'eiffel_tower',
          countryVi: 'Pháp',
          continentVi: 'Châu Âu',
        },
        {
          id: 'landmark-great-pyramid',
          kind: 'great_pyramid',
          countryVi: 'Ai Cập',
          continentVi: 'Châu Phi',
        },
        {
          id: 'landmark-great-wall',
          kind: 'great_wall',
          countryVi: 'Trung Quốc',
          continentVi: 'Châu Á',
        },
        { id: 'landmark-taj-mahal', kind: 'taj_mahal', countryVi: 'Ấn Độ', continentVi: 'Châu Á' },
        {
          id: 'landmark-roman-colosseum',
          kind: 'roman_colosseum',
          countryVi: 'Ý',
          continentVi: 'Châu Âu',
        },
        {
          id: 'landmark-statue-of-liberty',
          kind: 'statue_of_liberty',
          countryVi: 'Hoa Kỳ',
          continentVi: 'Châu Mỹ',
        },
        {
          id: 'landmark-sydney-opera',
          kind: 'sydney_opera',
          countryVi: 'Úc',
          continentVi: 'Châu Đại Dương',
        },
        {
          id: 'landmark-ha-long-bay',
          kind: 'ha_long_bay',
          countryVi: 'Việt Nam',
          continentVi: 'Châu Á',
        },
      ];

      expect(
        realWonders.map((lm) => ({
          id: lm.id,
          kind: lm.kind,
          countryVi: lm.countryVi,
          continentVi: lm.continentVi,
        })),
      ).toEqual(expectedRealWonders);

      for (const lm of realWonders) {
        expect(lm.isRealWonder).toBe(true);
        expect(lm.countryVi?.length).toBeGreaterThan(0);
        expect(lm.continentVi?.length).toBeGreaterThan(0);
        expect(lm.factShortVi?.length).toBeGreaterThan(15);
        expect(lm.voiceAge6Vi?.length).toBeGreaterThan(15);
        expect(lm.voiceAge9Vi?.length).toBeGreaterThan(25);
        expect(lm.voiceAge6Vi).not.toBe(lm.voiceAge9Vi);
      }
    });

    it('scales landmark positions and radii proportionally in createInitialLandmarks', () => {
      const base = createInitialLandmarks(280);
      expect(base).toEqual(DEFAULT_LANDMARKS);
      expect(base[0]).not.toBe(DEFAULT_LANDMARKS[0]);

      const half = createInitialLandmarks(140);
      expect(half).toHaveLength(18);
      expect(half[0]!.x).toBe(-41);
      expect(half[0]!.z).toBe(-31);
      expect(half[0]!.radius).toBeGreaterThanOrEqual(8);
      expect(half[6]!.id).toBe('landmark-eiffel-tower');
      expect(half[6]!.x).toBe(64);

      const larger = createInitialLandmarks(420);
      expect(larger[0]!.x).toBe(-123);
      expect(larger[0]!.z).toBe(-93);
    });
  });

  describe('Landmark lookup and age-adapted Vietnamese narration helpers', () => {
    it('finds landmarks by id across default and custom arrays and handles missing ids cleanly', () => {
      const haLong = findLandmarkById('landmark-ha-long-bay');
      expect(haLong).not.toBeNull();
      expect(haLong!.kind).toBe('ha_long_bay');
      expect(haLong!.countryVi).toBe('Việt Nam');

      const scaled = createInitialLandmarks(140);
      const scaledEiffel = findLandmarkById('landmark-eiffel-tower', scaled);
      expect(scaledEiffel).not.toBeNull();
      expect(scaledEiffel!.x).toBe(64);

      expect(findLandmarkById(undefined)).toBeNull();
      expect(findLandmarkById('')).toBeNull();
      expect(findLandmarkById('landmark-does-not-exist')).toBeNull();
    });

    it('returns distinct age6 vs age9 narrations and gracefully falls back when optional fields are omitted', () => {
      const eiffel = findLandmarkById('landmark-eiffel-tower')!;
      const age6 = getLandmarkNarrationVi(eiffel, 'age6');
      const age9 = getLandmarkNarrationVi(eiffel, 'age9');
      expect(age6).toBe(eiffel.voiceAge6Vi);
      expect(age9).toBe(eiffel.voiceAge9Vi);
      expect(age6).not.toBe(age9);
      expect(age9).toContain('xăng-ti-mét');

      const haLong = findLandmarkById('landmark-ha-long-bay')!;
      expect(getLandmarkNarrationVi(haLong, 'age6')).toContain('Vịnh Hạ Long');
      expect(getLandmarkNarrationVi(haLong, 'age9')).toContain('UNESCO');

      const factOnly: WorldLandmark = {
        id: 'custom-fact',
        kind: 'world_tree',
        nameVi: 'Kỳ Quan Thử Nghiệm',
        icon: '✨',
        x: 100,
        z: 100,
        radius: 12,
        colorHex: 0xffffff,
        factShortVi: 'Sự thật ngắn gọn.',
      };
      expect(getLandmarkNarrationVi(factOnly, 'age6')).toBe('Sự thật ngắn gọn.');
      expect(getLandmarkNarrationVi(factOnly, 'age9')).toBe('Sự thật ngắn gọn.');

      const bare: WorldLandmark = {
        id: 'custom-bare',
        kind: 'world_tree',
        nameVi: 'Kỳ Quan Tối Giản',
        icon: '✨',
        x: 100,
        z: 100,
        radius: 12,
        colorHex: 0xffffff,
      };
      expect(getLandmarkNarrationVi(bare, 'age6')).toContain('Kỳ Quan Tối Giản');
      expect(getLandmarkNarrationVi(bare, 'age9')).toContain('Kỳ Quan Tối Giản');
    });
  });

  describe('Deterministic biome partitioning', () => {
    it('maps coordinates to the nine expected regions', () => {
      expect(Object.keys(ADVENTURE_REGIONS)).toHaveLength(9);
      expect(FAIRY_REALM_CENTER).toEqual({ x: 205, z: 205 });
      expect(FAIRY_REALM_RADIUS).toBe(70);
      expect(FAIRY_PALACE_SHELTER_ID).toBe('shelter-fairy-palace');

      expect(getRegionAt({ x: 0, z: 0 }).id).toBe('royal_citadel');
      expect(getRegionAt({ x: 40, z: 40 }).id).toBe('royal_citadel'); // hypot = 56.57 < 62

      expect(getRegionAt({ x: 205, z: 205 }).id).toBe('fairy_realm');
      expect(getRegionAt({ x: 205, z: 274 }).id).toBe('fairy_realm'); // dist = 69 < 70
      expect(getRegionAt({ x: 140, z: 140 }).id).toBe('starlight_peaks'); // dist = 91.9 >= 70

      expect(getRegionAt({ x: 0, z: -160 }).id).toBe('mushroom_woods');
      expect(getRegionAt({ x: 0, z: -92 }).id).toBe('mushroom_woods');
      expect(getRegionAt({ x: -120, z: -180 }).id).toBe('blossom_valley');
      expect(getRegionAt({ x: 180, z: -120 }).id).toBe('candy_highlands');
      expect(getRegionAt({ x: -180, z: 120 }).id).toBe('mermaid_lagoon');
      expect(getRegionAt({ x: 120, z: 180 }).id).toBe('starlight_peaks');
      expect(getRegionAt({ x: 160, z: 0 }).id).toBe('crystal_sanctum');
      expect(getRegionAt({ x: 0, z: 160 }).id).toBe('crystal_sanctum');
      expect(getRegionAt({ x: 34, z: -221 }).id).toBe('noel_village');
      expect(getRegionAt({ x: 34, z: -170 }).id).toBe('mushroom_woods');
    });

    it('discovers the Noel landmark and its region together on a smaller map', () => {
      const defaultGame = createInitialState();
      const state = startPlaying({
        config: { ...defaultGame.config, worldRadius: 140, maxGrid: 280 },
      });
      const landmark = findLandmarkById('landmark-noel-village', state.landmarks)!;
      expect(landmark.x).toBe(17);
      expect(landmark.z).toBe(Math.round(-221 / 2));
      expect(getClimateAt(landmark, state.config.worldRadius).id).toBe('winter_noel');

      const entered = stepAdventure({ ...state, snake: [{ x: landmark.x, z: landmark.z }] });
      expect(entered.currentRegionId).toBe('noel_village');
      expect(entered.currentLandmarkId).toBe(landmark.id);
      expect(entered.events).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ kind: 'region_discovered', regionId: 'noel_village' }),
          expect.objectContaining({ kind: 'landmark_discovered', landmarkId: landmark.id }),
        ]),
      );
    });

    it('discovers unvisited regions with region_discovered event, zero score/XP change, and zero RNG usage', () => {
      const s0 = startPlaying();
      const moved: GameState = {
        ...s0,
        snake: [{ x: 180, z: -120 }],
        events: [],
      };

      const s1 = stepAdventure(moved);
      expect(s1.currentRegionId).toBe('candy_highlands');
      expect(s1.visitedRegionIds).toEqual(['royal_citadel', 'candy_highlands']);
      expect(s1.score).toBe(moved.score);
      expect(s1.xp).toBe(moved.xp);
      expect(s1.level).toBe(moved.level);
      expect(s1.rng).toEqual(moved.rng);

      const ev = s1.events.find((e) => e.kind === 'region_discovered');
      expect(ev).toBeDefined();
      expect(ev!.regionId).toBe('candy_highlands');
      expect(ev!.messageVi).toContain('Đồi Kẹo Cầu Vồng');

      // Staying in the same region hits the zero-allocation fast path
      const cleanS1 = { ...s1, events: [] };
      const s2 = stepAdventure(cleanS1);
      expect(s2).toBe(cleanS1);

      // Returning to royal_citadel updates currentRegionId without re-emitting region_discovered
      const backHome = stepAdventure({ ...cleanS1, snake: [{ x: 0, z: 0 }] });
      expect(backHome.currentRegionId).toBe('royal_citadel');
      expect(backHome.visitedRegionIds).toEqual(['royal_citadel', 'candy_highlands']);
      expect(backHome.events).toHaveLength(0);
    });
  });

  describe('Colossal landmark discovery and rewards', () => {
    it('discovers a landmark on entry, refills dash, boosts butterflyCharge, awards +200 score & +12 XP, and never touches RNG', () => {
      const base = startPlaying();
      // Set adventureChapter: 1 and 2 shelters so we isolate pure landmark reward from chapter 1 bonus
      const before: GameState = {
        ...base,
        discoveredShelterIds: ['shelter-castle-center', 'shelter-crystal-east'],
        adventureChapter: 1,
        visitedRegionIds: ['royal_citadel', 'mushroom_woods'] as readonly AdventureRegionId[],
        currentRegionId: 'mushroom_woods',
        dashEnergy: 35,
        butterflyCharge: 60,
        xp: 0,
        score: 500,
        best: 500,
        snake: [{ x: -82, z: -62 }], // inside landmark-world-tree
        events: [],
      };

      const after = stepAdventure(before);
      expect(after.discoveredLandmarkIds).toEqual(['landmark-world-tree']);
      expect(after.score).toBe(500 + LANDMARK_DISCOVERY_SCORE);
      expect(after.best).toBe(700);
      expect(after.dashEnergy).toBe(100);
      expect(after.butterflyCharge).toBe(60 + LANDMARK_BUTTERFLY_CHARGE_BONUS);
      expect(after.rng).toEqual(before.rng);

      const lmEv = after.events.find((e) => e.kind === 'landmark_discovered');
      expect(lmEv).toBeDefined();
      expect(lmEv!.landmarkId).toBe('landmark-world-tree');
      expect(lmEv!.points).toBe(LANDMARK_DISCOVERY_SCORE);
      expect(lmEv!.messageVi).toContain('Đại Thụ Thế Giới');

      // Re-stepping inside the already-discovered landmark gives no duplicate reward or visit spam
      const afterClean = { ...after, events: [] };
      const repeat = stepAdventure(afterClean);
      expect(repeat).toBe(afterClean);
      expect(repeat.score).toBe(after.score);
      expect(repeat.events).toHaveLength(0);
    });

    it('emits landmark_visit once on revisit with zero score/XP/RNG change, does not spam inside, and re-fires after exiting', () => {
      const eiffel = findLandmarkById('landmark-eiffel-tower')!;
      const base = startPlaying();
      const firstEntry: GameState = {
        ...base,
        discoveredShelterIds: ['shelter-castle-center', 'shelter-crystal-east'],
        adventureChapter: 1,
        visitedRegionIds: ['royal_citadel', 'candy_highlands'] as readonly AdventureRegionId[],
        currentRegionId: 'candy_highlands',
        dashEnergy: 40,
        butterflyCharge: 50,
        score: 1000,
        best: 1000,
        xp: 2,
        snake: [{ x: eiffel.x, z: eiffel.z }],
        events: [],
      };

      // 1. First entry: emits landmark_discovered (NOT landmark_visit)
      const discovered = stepAdventure(firstEntry);
      expect(discovered.currentLandmarkId).toBe('landmark-eiffel-tower');
      expect(discovered.discoveredLandmarkIds).toContain('landmark-eiffel-tower');
      expect(discovered.events.filter((e) => e.kind === 'landmark_discovered')).toHaveLength(1);
      expect(discovered.events.find((e) => e.kind === 'landmark_discovered')?.messageVi).toContain(
        'Pháp',
      );
      expect(discovered.events.filter((e) => e.kind === 'landmark_visit')).toHaveLength(0);

      // 2. Staying inside hits zero-allocation fast path (no spam)
      const stayingClean = { ...discovered, events: [] };
      const stillInside = stepAdventure(stayingClean);
      expect(stillInside).toBe(stayingClean);
      expect(stillInside.events).toHaveLength(0);

      // 3. Exiting clears currentLandmarkId with zero events & zero score/XP/RNG change
      const outsidePos = { x: eiffel.x + eiffel.radius + 10, z: eiffel.z };
      const exited = stepAdventure({
        ...stayingClean,
        snake: [outsidePos],
      });
      expect(exited.currentLandmarkId).toBeNull();
      expect(exited.events).toHaveLength(0);
      expect(exited.score).toBe(discovered.score);
      expect(exited.xp).toBe(discovered.xp);
      expect(exited.rng).toEqual(discovered.rng);

      // 4. Re-entering emits landmark_visit once with zero score/XP/dash/butterfly/RNG change
      const beforeRevisit: GameState = {
        ...exited,
        dashEnergy: 30,
        butterflyCharge: 40,
        snake: [{ x: eiffel.x + 2, z: eiffel.z - 2 }],
        events: [],
      };
      const revisited = stepAdventure(beforeRevisit);
      expect(revisited.currentLandmarkId).toBe('landmark-eiffel-tower');
      expect(revisited.score).toBe(beforeRevisit.score);
      expect(revisited.xp).toBe(beforeRevisit.xp);
      expect(revisited.level).toBe(beforeRevisit.level);
      expect(revisited.dashEnergy).toBe(30);
      expect(revisited.butterflyCharge).toBe(40);
      expect(revisited.rng).toEqual(beforeRevisit.rng);

      const visitEvents = revisited.events.filter((e) => e.kind === 'landmark_visit');
      expect(visitEvents).toHaveLength(1);
      expect(visitEvents[0]!.landmarkId).toBe('landmark-eiffel-tower');
      expect(visitEvents[0]!.cell).toEqual({ x: eiffel.x + 2, z: eiffel.z - 2 });
      expect(visitEvents[0]!.messageVi).toContain('Tháp Eiffel');
      expect(visitEvents[0]!.messageVi).toContain('Pháp');
      expect(revisited.events.filter((e) => e.kind === 'landmark_discovered')).toHaveLength(0);

      // 5. Staying inside after revisit does NOT spam
      const revisitedClean = { ...revisited, events: [] };
      const stayAgain = stepAdventure(revisitedClean);
      expect(stayAgain).toBe(revisitedClean);
      expect(stayAgain.events).toHaveLength(0);

      // 6. Exiting and re-entering a second time fires landmark_visit again
      const exitedAgain = stepAdventure({ ...revisitedClean, snake: [outsidePos] });
      expect(exitedAgain.currentLandmarkId).toBeNull();
      const revisitedTwice = stepAdventure({
        ...exitedAgain,
        snake: [{ x: eiffel.x, z: eiffel.z }],
        events: [],
      });
      expect(revisitedTwice.currentLandmarkId).toBe('landmark-eiffel-tower');
      expect(revisitedTwice.events.filter((e) => e.kind === 'landmark_visit')).toHaveLength(1);
      expect(revisitedTwice.score).toBe(beforeRevisit.score);

      // 7. Fantasy landmark revisit also emits landmark_visit cleanly without country parentheses
      const worldTree = findLandmarkById('landmark-world-tree')!;
      const fantasyRevisit = stepAdventure({
        ...exitedAgain,
        discoveredLandmarkIds: ['landmark-world-tree'],
        visitedRegionIds: ['royal_citadel', 'mushroom_woods'],
        currentRegionId: 'mushroom_woods',
        currentLandmarkId: null,
        snake: [{ x: worldTree.x, z: worldTree.z }],
        events: [],
      });
      const fantasyEv = fantasyRevisit.events.find((e) => e.kind === 'landmark_visit');
      expect(fantasyEv).toBeDefined();
      expect(fantasyEv!.landmarkId).toBe('landmark-world-tree');
      expect(fantasyEv!.messageVi).toContain('Đại Thụ Thế Giới');
    });

    it('levels up and refreshes leaderboard when landmark XP crosses level threshold', () => {
      const base = startPlaying();
      const nearLevelUp: GameState = {
        ...base,
        discoveredShelterIds: ['shelter-castle-center', 'shelter-crystal-east'],
        adventureChapter: 1,
        level: 5,
        xp: 10, // threshold at level 5 is 8 + floor(5 * 1.4) = 15; +12 XP -> 22 >= 15 -> level 6
        snake: [{ x: 88, z: 68 }], // landmark-astral-observatory
        events: [],
      };
      const res = stepAdventure(nearLevelUp);
      expect(res.level).toBeGreaterThan(5);
      expect(res.xp).toBe(10 + LANDMARK_DISCOVERY_XP - 15);
      expect(res.events.some((e) => e.kind === 'level_up')).toBe(true);
      expect(res.leaderboard.find((e) => e.isPlayer)?.level).toBe(res.level);
    });
  });

  describe('4-Chapter wonder progression (thresholds 2, 5, 8, 12)', () => {
    it('advances chapters step-by-step and handles multi-chapter jumps cleanly', () => {
      const base = startPlaying();

      // Jump straight from chapter 0 to 5 total wonders (crosses Chapter 1 at 2 and Chapter 2 at 5)
      const fiveWonders: GameState = {
        ...base,
        discoveredShelterIds: [
          'shelter-castle-center',
          'shelter-mushroom-north',
          'shelter-crystal-east',
        ],
        discoveredLandmarkIds: ['landmark-world-tree', 'landmark-moon-shrine'],
        adventureChapter: 0,
        score: 0,
        xp: 0,
        events: [],
      };

      const afterJump = stepAdventure(fiveWonders);
      expect(afterJump.adventureChapter).toBe(2);
      // Chapter 1 (+250) + Chapter 2 (+400) = 650
      expect(afterJump.score).toBe(250 + 400);
      const chEvents = afterJump.events.filter((e) => e.kind === 'chapter_complete');
      expect(chEvents.map((e) => e.chapter)).toEqual([1, 2]);
      expect(chEvents[0]!.messageVi).toContain('Chương 1: Khởi Hành Thám Hiểm');
      expect(chEvents[1]!.messageVi).toContain('Chương 2: Dấu Chân Bốn Phương');

      // Advance from Chapter 2 to Chapter 4 at 12 wonders (crosses Chapter 3 at 8 and Chapter 4 at 12)
      const twelveWonders: GameState = {
        ...afterJump,
        discoveredShelterIds: DEFAULT_SHELTERS.slice(0, 8).map((s) => s.id),
        discoveredLandmarkIds: DEFAULT_LANDMARKS.slice(0, 4).map((l) => l.id),
        events: [],
      };
      const scoreBefore = twelveWonders.score;
      const afterAll = stepAdventure(twelveWonders);
      expect(afterAll.adventureChapter).toBe(4);
      expect(afterAll.score).toBe(scoreBefore + 600 + 1000);
      const chEvents2 = afterAll.events.filter((e) => e.kind === 'chapter_complete');
      expect(chEvents2.map((e) => e.chapter)).toEqual([3, 4]);
      expect(chEvents2[0]!.messageVi).toContain('Chương 3: Hiệp Sĩ Kỳ Quan');
      expect(chEvents2[1]!.messageVi).toContain('Chương 4: Huyền Thoại Vương Quốc');
      expect(CHAPTER_XP_REWARD).toBe(15);
    });
  });

  describe('Adventure Compass (findNearestUndiscoveredWonder)', () => {
    it('finds the nearest undiscovered landmark or shelter until all wonders are discovered', () => {
      const s = startPlaying();
      // At (0, -10), Moon Shrine (0, -92) is distance 82, closer than any outer shelter
      const fromCenter = findNearestUndiscoveredWonder({ x: 0, z: -10 }, s);
      expect(fromCenter).not.toBeNull();
      expect(fromCenter!.id).toBe('landmark-moon-shrine');
      expect(fromCenter!.isLandmark).toBe(true);
      expect(fromCenter!.icon).toBe('🌙');
      expect(fromCenter!.distance).toBeCloseTo(82, 5);

      // Near East Crystal Sanctuary (160, 0), that shelter is the closest undiscovered wonder
      const nearEast = findNearestUndiscoveredWonder({ x: 150, z: 0 }, s);
      expect(nearEast).not.toBeNull();
      expect(nearEast!.id).toBe('shelter-crystal-east');
      expect(nearEast!.isLandmark).toBe(false);
      expect(nearEast!.icon).toBe('💎');
      expect(nearEast!.distance).toBeCloseTo(10, 5);

      // All 13 shelters and 18 landmarks are discovered.
      const completed = findNearestUndiscoveredWonder(
        { x: 0, z: 0 },
        {
          shelters: s.shelters,
          discoveredShelterIds: s.shelters.map((sh) => sh.id),
          landmarks: s.landmarks,
          discoveredLandmarkIds: s.landmarks.map((lm) => lm.id),
        },
      );
      expect(s.shelters.length + s.landmarks.length).toBe(31);
      expect(completed).toBeNull();
    });

    it('greets the player with a joyful Vietnamese message on first entering fairy_realm', () => {
      const s0 = startPlaying();
      const enteredFairy = stepAdventure({
        ...s0,
        snake: [{ x: 205, z: 205 }],
        events: [],
      });
      expect(enteredFairy.currentRegionId).toBe('fairy_realm');
      expect(enteredFairy.visitedRegionIds).toContain('fairy_realm');
      const ev = enteredFairy.events.find((e) => e.kind === 'region_discovered');
      expect(ev?.regionId).toBe('fairy_realm');
      expect(ev?.messageVi).toContain('Vương Quốc Thần Tiên');
      expect(ev?.messageVi).toContain('Các chị tiên đang chờ bé đó');
    });
  });

  describe('Region climate model', () => {
    it('defines distinct climates with complete metadata for all nine kingdom regions', () => {
      const expectedClimates: Readonly<Record<AdventureRegionId, BiomeClimateId>> = {
        royal_citadel: 'temperate_sunny',
        fairy_realm: 'enchanted_twilight',
        mushroom_woods: 'misty_rainforest',
        blossom_valley: 'spring_blossom',
        crystal_sanctum: 'alpine_frost',
        mermaid_lagoon: 'tropical_lagoon',
        candy_highlands: 'golden_highlands',
        starlight_peaks: 'aurora_peaks',
        noel_village: 'winter_noel',
      };

      const regionIds = Object.keys(ADVENTURE_REGIONS) as AdventureRegionId[];
      expect(Object.keys(REGION_CLIMATES)).toHaveLength(9);

      const seenClimateIds = new Set<BiomeClimateId>();
      for (const regionId of regionIds) {
        const climate = getClimateForRegion(regionId);
        expect(climate).toBe(REGION_CLIMATES[regionId]);
        expect(climate.regionId).toBe(regionId);
        expect(climate.id).toBe(expectedClimates[regionId]);
        expect(climate.nameVi.length).toBeGreaterThan(0);
        expect(climate.weatherVi.length).toBeGreaterThan(0);
        expect(climate.icon.length).toBeGreaterThan(0);
        expect(Number.isFinite(climate.temperatureC)).toBe(true);
        expect(climate.accentHex).toBeGreaterThan(0);
        seenClimateIds.add(climate.id);
      }
      expect(seenClimateIds.size).toBe(9);

      // Cold alpine/aurora regions stay below 0°C while tropical lagoon is warmest
      expect(getClimateForRegion('crystal_sanctum').temperatureC).toBeLessThan(0);
      expect(getClimateForRegion('starlight_peaks').temperatureC).toBeLessThan(0);
      expect(getClimateForRegion('noel_village').temperatureC).toBeLessThan(0);
      expect(getClimateForRegion('mermaid_lagoon').temperatureC).toBeGreaterThan(
        getClimateForRegion('royal_citadel').temperatureC,
      );
    });

    it('maps world coordinates deterministically via getClimateAt consistent with getRegionAt', () => {
      const samples: Array<{
        pos: { x: number; z: number };
        regionId: AdventureRegionId;
        climateId: BiomeClimateId;
      }> = [
        { pos: { x: 0, z: 0 }, regionId: 'royal_citadel', climateId: 'temperate_sunny' },
        { pos: { x: 205, z: 205 }, regionId: 'fairy_realm', climateId: 'enchanted_twilight' },
        { pos: { x: 0, z: -160 }, regionId: 'mushroom_woods', climateId: 'misty_rainforest' },
        { pos: { x: -120, z: -180 }, regionId: 'blossom_valley', climateId: 'spring_blossom' },
        { pos: { x: 160, z: 0 }, regionId: 'crystal_sanctum', climateId: 'alpine_frost' },
        { pos: { x: -180, z: 120 }, regionId: 'mermaid_lagoon', climateId: 'tropical_lagoon' },
        { pos: { x: 180, z: -120 }, regionId: 'candy_highlands', climateId: 'golden_highlands' },
        { pos: { x: 120, z: 180 }, regionId: 'starlight_peaks', climateId: 'aurora_peaks' },
        { pos: { x: 34, z: -221 }, regionId: 'noel_village', climateId: 'winter_noel' },
      ];

      for (const sample of samples) {
        const region = getRegionAt(sample.pos);
        const climate = getClimateAt(sample.pos);
        expect(region.id).toBe(sample.regionId);
        expect(climate.regionId).toBe(region.id);
        expect(climate.id).toBe(sample.climateId);
        expect(climate).toEqual(getClimateForRegion(region.id));
      }
    });
  });
});
