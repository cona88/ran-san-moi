import { Group, Vector3, type Scene } from 'three';
import { describe, expect, it } from 'vitest';
import {
  CASTLE_ACTIVITIES,
  CASTLE_ACTIVITY_KINDS,
  castleActivityApproachT,
  castleActivityPerformTicks,
  createInitialState,
  DEFAULT_SHELTERS,
  detectInteriorZone,
  FAIRY_TOUR_STOPS,
  getCastleOutfits,
  getCastleTreasure,
  INTERIOR_BOUNDS,
  INTERIOR_SPOTS,
  reduce,
  type GameState,
} from '../../src/core';
import { CastleActivityProps3D } from '../../src/rendering/castleActivityProps3d';
import { PrincessFairy3DView } from '../../src/rendering/princess3d';

function startPlaying(opts?: Parameters<typeof createInitialState>[0]): GameState {
  const s = reduce(createInitialState({ seed: 19, ...opts }), { type: 'start' });
  return reduce(
    {
      ...s,
      bots: [],
      orbs: [],
      roamingMonsters: [],
      hazards: [],
      quest: null,
    },
    { type: 'tick' },
  );
}

describe('Interactive Castle Furniture & Birthday Activities', () => {
  it('detects all new activity zones, keeps {0, 5} null, and stays within INTERIOR_BOUNDS', () => {
    expect(detectInteriorZone(INTERIOR_SPOTS.wardrobe)).toBe('wardrobe');
    expect(detectInteriorZone(INTERIOR_SPOTS.harp)).toBe('harp');
    expect(detectInteriorZone(INTERIOR_SPOTS.chest)).toBe('chest');
    expect(detectInteriorZone(INTERIOR_SPOTS.swing)).toBe('swing');
    expect(detectInteriorZone({ x: 0, z: 5 })).toBeNull();

    for (const spot of Object.values(INTERIOR_SPOTS)) {
      expect(Math.abs(spot.x)).toBeLessThanOrEqual(INTERIOR_BOUNDS.halfW);
      expect(Math.abs(spot.z)).toBeLessThanOrEqual(INTERIOR_BOUNDS.halfD);
    }
    for (const kind of CASTLE_ACTIVITY_KINDS) {
      const a = CASTLE_ACTIVITIES[kind].anchor;
      expect(Math.abs(a.x)).toBeLessThanOrEqual(INTERIOR_BOUNDS.halfW);
      expect(Math.abs(a.z)).toBeLessThanOrEqual(INTERIOR_BOUNDS.halfD);
      expect(detectInteriorZone(a)).toBe(CASTLE_ACTIVITIES[kind].zone);
    }
  });

  it.each([
    ['read_spellbook', INTERIOR_SPOTS.spellbook],
    ['gaze_crystal', INTERIOR_SPOTS.crystalBall],
    ['water_flowers', INTERIOR_SPOTS.flowers],
    ['release_lantern', INTERIOR_SPOTS.lantern],
  ] as const)('starts %s from its nearby object and rewards it once per visit', (kind, spot) => {
    const spec = CASTLE_ACTIVITIES[kind];
    expect(detectInteriorZone(spot)).toBe(spec.zone);
    expect(detectInteriorZone(spec.anchor)).toBe(spec.zone);

    const entered = reduce(startPlaying(), {
      type: 'enter_castle',
      shelterId: 'shelter-castle-center',
    });
    let state: GameState = {
      ...entered,
      castleInterior: { ...entered.castleInterior!, pos: spec.anchor, nearZone: spec.zone },
    };

    for (const expectedPoints of [spec.points, 0]) {
      const scoreBefore = state.score;
      state = reduce(state, { type: 'castle_interact' });
      expect(state.castleInterior?.activity).toMatchObject({ kind, approachTicks: 0 });
      const completions: Array<number | undefined> = [];
      for (let tick = 0; tick < spec.durationTicks; tick++) {
        state = reduce(state, { type: 'tick' });
        for (const event of state.events) {
          if (event.kind === 'castle_activity_complete') completions.push(event.points);
        }
      }
      expect(completions).toEqual([expectedPoints || undefined]);
      expect(state.castleInterior?.activity).toBeNull();
      expect(state.castleInterior?.doneActivities).toEqual([kind]);
      expect(state.score).toBe(scoreBefore + expectedPoints);
    }
  });

  it('walks from a held activity to another object when explicitly selected', () => {
    const entered = reduce(startPlaying(), {
      type: 'enter_castle',
      shelterId: 'shelter-castle-center',
    });
    const swinging = reduce(entered, { type: 'castle_interact', activity: 'swing' });
    const reading = reduce(swinging, { type: 'castle_interact', activity: 'read_spellbook' });
    expect(reading.castleInterior?.activity?.kind).toBe('read_spellbook');
    expect(reading.castleInterior?.activity?.fromPos).toBe(swinging.castleInterior?.pos);
  });

  it('keeps nearby interactions tied to position when cancelling an approach', () => {
    const entered = reduce(startPlaying(), {
      type: 'enter_castle',
      shelterId: 'shelter-castle-center',
    });
    const approaching = reduce(entered, { type: 'castle_interact', activity: 'swing' });
    const moved = reduce(approaching, { type: 'tick' });
    const cancelled = reduce(moved, { type: 'castle_interact' });

    expect(cancelled.castleInterior?.activity).toBeNull();
    expect(cancelled.castleInterior?.nearZone).toBeNull();
    expect(reduce(cancelled, { type: 'castle_interact' })).toBe(cancelled);
  });

  it('follows Tiên Ánh Mai through every stop and tries on the fairy gown at the wardrobe', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-castle-center' });
    s = reduce(s, { type: 'enter_castle', shelterId: 'shelter-fairy-palace' });
    s = reduce(s, { type: 'equip_castle_item', slot: 'outfit', kind: 'fairy' });
    const rng = s.rng;
    s = reduce(s, { type: 'castle_interact' });

    const stopsVisited = new Set<number>();
    for (let i = 0; i < 100 && s.castleInterior?.fairyTour?.status === 'guiding'; i++) {
      stopsVisited.add(s.castleInterior.fairyTour.nextStop);
      s = reduce(s, { type: 'tick' });
    }
    expect([...stopsVisited]).toEqual(FAIRY_TOUR_STOPS.map((_, index) => index));
    expect(s.castleInterior?.pos).toEqual(FAIRY_TOUR_STOPS.at(-1));
    expect(s.castleInterior?.nearZone).toBe('wardrobe');
    expect(s.castleInterior?.fairyTour).toEqual({ status: 'arrived' });

    s = reduce(s, { type: 'castle_interact' });
    expect(s.castleInterior?.activity?.kind).toBe('change_outfit');
    for (let i = 0; i < 100 && s.castleInterior?.activity; i++) {
      s = reduce(s, { type: 'tick' });
    }
    expect(s.castleInterior?.activity).toBeNull();
    expect(s.castleInterior?.fairyTour).toEqual({ status: 'arrived', fitted: true });
    expect(s.wardrobe.equippedOutfit).toBe('fairy');
    expect(s.rng).toBe(rng);
  });

  it('lets the player interrupt and restart the guide, and clears it when switching palaces', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-fairy-palace' });
    s = reduce(s, { type: 'castle_interact' });
    s = reduce(s, { type: 'steer', angle: null });
    expect(s.castleInterior?.fairyTour?.status).toBe('guiding');
    s = reduce(s, { type: 'tick' });

    s = reduce(s, { type: 'castle_interact' });
    const stopped = s.castleInterior?.pos;
    s = reduce(s, { type: 'tick' });
    expect(s.castleInterior?.fairyTour).toBeNull();
    expect(s.castleInterior?.pos).toEqual(stopped);

    s = reduce(s, { type: 'castle_interact' });
    s = reduce(s, { type: 'steer', angle: 0 });
    expect(s.castleInterior?.fairyTour).toBeNull();
    expect(s.castleInterior?.targetHeading).toBe(0);

    s = reduce(s, { type: 'castle_interact' });
    expect(s.castleInterior?.fairyTour?.status).toBe('guiding');
    const usingHarp = reduce(s, { type: 'castle_interact', activity: 'play_harp' });
    expect(usingHarp.castleInterior?.fairyTour).toBeNull();
    expect(usingHarp.castleInterior?.activity?.kind).toBe('play_harp');

    s = reduce(s, { type: 'enter_castle', shelterId: 'shelter-castle-center' });
    expect(s.castleInterior?.fairyTour).toBeUndefined();
  });

  it('runs the full makeup flow at the vanity: approach, equip makeup, score +40, and finish', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-castle-center' });
    s = {
      ...s,
      castleInterior: {
        ...s.castleInterior!,
        pos: { x: INTERIOR_SPOTS.vanity.x, z: INTERIOR_SPOTS.vanity.z },
        nearZone: 'vanity',
      },
    };
    const scoreBefore = s.score;
    s = reduce(s, { type: 'castle_interact' });
    expect(s.castleInterior?.activity?.kind).toBe('makeup');
    expect(
      s.events.some((e) => e.kind === 'castle_activity_start' && e.activity === 'makeup'),
    ).toBe(true);

    const spec = CASTLE_ACTIVITIES.makeup;
    const approachTicks = s.castleInterior!.activity!.approachTicks;
    expect(approachTicks).toBeGreaterThan(0);

    for (let i = 0; i < approachTicks; i++) {
      s = reduce(s, { type: 'tick' });
    }
    expect(s.castleInterior?.pos.x).toBeCloseTo(spec.anchor.x, 5);
    expect(s.castleInterior?.pos.z).toBeCloseTo(spec.anchor.z, 5);
    expect(castleActivityApproachT(s.castleInterior!.activity!, 0)).toBe(1);
    expect(castleActivityPerformTicks(s.castleInterior!.activity!, 0)).toBe(0);

    let sawComplete = false;
    for (let i = 0; i < spec.effectTick; i++) {
      s = reduce(s, { type: 'tick' });
      if (s.events.some((e) => e.kind === 'castle_activity_complete' && e.activity === 'makeup')) {
        sawComplete = true;
      }
    }
    expect(sawComplete).toBe(true);
    expect(s.wardrobe.equippedMakeup).toBe('castle');
    expect(s.score).toBe(scoreBefore + spec.points);

    while (s.castleInterior?.activity !== null) {
      s = reduce(s, { type: 'tick' });
    }
    expect(s.castleInterior?.activity).toBeNull();
  });

  it('gives no repeat points and cycles makeup looks when multiple kinds are unlocked', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-mermaid-sw' });
    s = reduce(s, { type: 'enter_castle', shelterId: 'shelter-castle-center' });
    expect(s.wardrobe.unlockedKinds).toContain('mermaid');
    expect(s.wardrobe.unlockedKinds).toContain('castle');

    // Run makeup once -> equips 'castle', awards +40
    s = reduce(s, { type: 'castle_interact', activity: 'makeup' });
    const scoreStart = s.score;
    while (s.castleInterior?.activity !== null) {
      s = reduce(s, { type: 'tick' });
    }
    expect(s.wardrobe.equippedMakeup).toBe('castle');
    expect(s.score).toBe(scoreStart + CASTLE_ACTIVITIES.makeup.points);

    // Run makeup again -> cycles to 'mermaid', awards 0 extra points
    const scoreAfterFirst = s.score;
    s = reduce(s, { type: 'castle_interact', activity: 'makeup' });
    while (s.castleInterior?.activity !== null) {
      s = reduce(s, { type: 'tick' });
    }
    expect(s.wardrobe.equippedMakeup).toBe('mermaid');
    expect(s.score).toBe(scoreAfterFirst);
  });

  it('refills hearts on eat_cake and includes playerName in completion message', () => {
    let s = reduce(startPlaying({ playerName: 'Bông' }), {
      type: 'enter_castle',
      shelterId: 'shelter-castle-center',
    });
    s = reduce(s, { type: 'castle_interact', activity: 'eat_cake' });
    const effectAt =
      s.castleInterior!.activity!.approachTicks + CASTLE_ACTIVITIES.eat_cake.effectTick;
    for (let tick = 1; tick < effectAt; tick++) {
      s = reduce(s, { type: 'tick' });
    }
    // Injure the player just before the cake effect so passive healing cannot fill every heart.
    s = reduce({ ...s, hearts: 1 }, { type: 'tick' });

    expect(s.hearts).toBe(s.maxHearts);
    expect(s.events).toContainEqual(expect.objectContaining({ kind: 'heart_gained' }));
    expect(s.events).toContainEqual(
      expect.objectContaining({
        kind: 'castle_activity_complete',
        activity: 'eat_cake',
        messageVi: expect.stringContaining('Bông'),
      }),
    );
  });

  it('holds sit_throne indefinitely with single reward, stands up on re-interact or steer/turn', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-castle-center' });
    const baseScore = s.score;
    s = reduce(s, { type: 'castle_interact', activity: 'sit_throne' });
    const approach = s.castleInterior!.activity!.approachTicks;
    let completeCount = 0;
    for (let i = 0; i < approach + 220; i++) {
      s = reduce(s, { type: 'tick' });
      if (s.events.some((e) => e.kind === 'castle_activity_complete')) {
        completeCount += 1;
      }
    }
    expect(s.castleInterior?.activity?.kind).toBe('sit_throne');
    expect(completeCount).toBe(1);
    expect(s.score).toBe(baseScore + CASTLE_ACTIVITIES.sit_throne.points);

    // Interact again stands her up without extra reward
    const sStand = reduce(s, { type: 'castle_interact' });
    expect(sStand.castleInterior?.activity).toBeNull();
    expect(sStand.score).toBe(s.score);

    // Steer non-null or turn also cancels hold activity
    const sSteered = reduce(s, { type: 'steer', angle: 0 });
    expect(sSteered.castleInterior?.activity).toBeNull();
    const sTurned = reduce(s, { type: 'turn', direction: 'up' });
    expect(sTurned.castleInterior?.activity).toBeNull();
  });

  it('supports explicit open_chest from spawn, ignores concurrent timed interact, and keeps RNG untouched', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-castle-center' });
    const initialRng = s.rng;
    const scoreBefore = s.score;

    s = reduce(s, { type: 'castle_interact', activity: 'open_chest' });
    expect(s.castleInterior?.activity?.kind).toBe('open_chest');

    // Concurrent timed interact is ignored
    const sIgnored = reduce(s, { type: 'castle_interact', activity: 'eat_cake' });
    expect(sIgnored).toBe(s);

    while (s.castleInterior?.activity !== null) {
      s = reduce(s, { type: 'tick' });
    }
    expect(s.score).toBe(scoreBefore + CASTLE_ACTIVITIES.open_chest.points);
    expect(s.castleInterior?.doneActivities).toContain('open_chest');
    expect(s.rng).toEqual(initialRng);
  });

  it('gives all 13 palaces distinct treasures and adds each one only once per run', () => {
    const treasures = DEFAULT_SHELTERS.map(({ id, kind }) => getCastleTreasure(id, kind));
    expect(treasures).toHaveLength(13);
    expect(new Set(treasures.map((treasure) => treasure.nameVi)).size).toBe(13);
    expect(new Set(treasures.map((treasure) => treasure.model)).size).toBe(13);

    let state = startPlaying();
    const points = CASTLE_ACTIVITIES.open_chest.points;
    function openChest(shelterId: string, nameVi: string, expectedPoints: number): void {
      state = reduce(state, { type: 'enter_castle', shelterId });
      const before = state.score;
      state = reduce(state, { type: 'castle_interact', activity: 'open_chest' });
      expect(state.events[0]?.messageVi).toContain(nameVi);
      const completions = [];
      while (state.castleInterior?.activity) {
        state = reduce(state, { type: 'tick' });
        completions.push(
          ...state.events.filter((event) => event.kind === 'castle_activity_complete'),
        );
      }
      expect(completions).toEqual([
        expect.objectContaining({
          shelterId,
          activity: 'open_chest',
          messageVi: expect.stringContaining(nameVi),
        }),
      ]);
      expect(completions[0]?.points ?? 0).toBe(expectedPoints);
      expect(state.score).toBe(before + expectedPoints);
    }

    for (const shelter of DEFAULT_SHELTERS) {
      openChest(shelter.id, getCastleTreasure(shelter.id, shelter.kind).nameVi, points);
    }
    const collected = DEFAULT_SHELTERS.map(({ id }) => id);
    expect(state.wardrobe.collectedTreasureShelterIds).toEqual(collected);

    openChest('shelter-mushroom-north', 'Đèn Nấm Đom Đóm', 0);
    openChest('shelter-mushroom-north', 'Đèn Nấm Đom Đóm', 0);
    expect(state.wardrobe.collectedTreasureShelterIds).toEqual(collected);
    expect(reduce(state, { type: 'reset' }).wardrobe.collectedTreasureShelterIds).toEqual([]);
  });

  it('equips outfit on change_outfit, supports pedestal/exit interact, and clears on exit_castle', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-candy-ne' });
    s = reduce(s, { type: 'castle_interact', activity: 'change_outfit' });
    let equippedEvent = false;
    while (s.castleInterior?.activity !== null) {
      s = reduce(s, { type: 'tick' });
      if (s.events.some((e) => e.kind === 'castle_item_equipped' && e.cosmeticSlot === 'outfit')) {
        equippedEvent = true;
      }
    }
    expect(equippedEvent).toBe(true);
    expect(s.wardrobe.equippedOutfit).toBe('candy');

    // Pedestal interact via nearZone
    s = {
      ...s,
      castleInterior: {
        ...s.castleInterior!,
        nearZone: 'weapon',
      },
    };
    s = reduce(s, { type: 'castle_interact' });
    expect(s.wardrobe.equippedWeapon).toBe('candy');

    // Exit gate interact via nearZone
    s = {
      ...s,
      castleInterior: {
        ...s.castleInterior!,
        nearZone: 'exit',
      },
    };
    s = reduce(s, { type: 'castle_interact' });
    expect(s.castleInterior).toBeNull();
  });

  it('cycles through all 5 palace outfits on change_outfit and renders all 5 3D silhouettes & closet gowns', () => {
    let s = reduce(startPlaying(), { type: 'enter_castle', shelterId: 'shelter-mermaid-sw' });
    const seenVariants: number[] = [];
    for (let cycle = 0; cycle < 6; cycle++) {
      s = reduce(s, { type: 'castle_interact', activity: 'change_outfit' });
      while (s.castleInterior?.activity !== null) {
        s = reduce(s, { type: 'tick' });
      }
      expect(s.wardrobe.equippedOutfit).toBe('mermaid');
      seenVariants.push(s.wardrobe.equippedOutfitVariant ?? 0);
    }
    expect(seenVariants).toEqual([0, 1, 2, 3, 4, 0]);

    // Pedestal interact also cycles outfits inside the palace
    s = {
      ...s,
      castleInterior: {
        ...s.castleInterior!,
        nearZone: 'outfit',
      },
    };
    s = reduce(s, { type: 'castle_interact' });
    expect(s.wardrobe.equippedOutfitVariant).toBe(1);

    // 3D rendering verification across all 5 silhouettes & 5-gown closet
    const parent = new Group();
    const princessView = new PrincessFairy3DView(parent as unknown as Scene);
    const props = new CastleActivityProps3D();
    props.build('shelter-mermaid-sw', 'mermaid', {
      carpetHex: 0x00e5ff,
      carpetBorderHex: 0x9efaff,
      trimGoldHex: 0xffd700,
      wallLowerHex: 0x0e4d64,
      wallUpperHex: 0x1a759f,
      windowGlowHex: 0x7ef8ff,
    });
    for (const outfit of getCastleOutfits('mermaid')) {
      s = reduce(s, {
        type: 'equip_castle_item',
        slot: 'outfit',
        kind: 'mermaid',
        variant: outfit.variant,
      });
      princessView.draw(0.5 + outfit.variant * 0.1, 0.016, s, new Vector3(0, 0, 0), 1);
    }
    props.clear();
    princessView.dispose();
  });
});
