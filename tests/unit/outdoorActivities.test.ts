import { Group, Vector3, type Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { getRegionAt } from '../../src/core/adventure';
import { DEFAULT_CONFIG } from '../../src/core/config';
import { createInitialState, reduce } from '../../src/core/game';
import {
  createOutdoorActivities,
  getNearbyOutdoorActivity,
  outdoorSpeedMultiplier,
} from '../../src/core/outdoorActivities';
import type { GameState, OutdoorActivityId, Vec2 } from '../../src/core/types';
import { OutdoorActivities3DView } from '../../src/rendering/outdoorActivities3d';
import { PrincessFairy3DView } from '../../src/rendering/princess3d';

function playing(): GameState {
  const config = { ...DEFAULT_CONFIG, botCount: 0, orbTargetCount: 0 };
  return {
    ...reduce(createInitialState({ config, seed: 88 }), { type: 'start', mode: 'cozy' }),
    roamingMonsters: [],
    quest: null,
  };
}

function at(state: GameState, point: Vec2, settleTicks = 0): GameState {
  return {
    ...state,
    snake: [point],
    prevSnake: [point],
    elapsedTicks: state.elapsedTicks + settleTicks,
  };
}

function siteById(state: GameState, id: OutdoorActivityId) {
  return state.outdoorActivities.sites.find((site) => site.id === id)!;
}

describe('Outdoor activities', () => {
  it('places 16 playable sites in all nine regions and keeps compact routes in their region', () => {
    const sites = createOutdoorActivities(DEFAULT_CONFIG).sites;
    expect(sites).toHaveLength(16);
    expect(new Set(sites.map(({ regionId }) => regionId)).size).toBe(9);
    for (const worldRadius of [140, DEFAULT_CONFIG.worldRadius]) {
      const sized = createOutdoorActivities({ ...DEFAULT_CONFIG, worldRadius }).sites;
      expect(sized.map(({ id }) => id)).toEqual(
        expect.arrayContaining([
          'ski',
          'snow_play',
          'surf',
          'swim',
          'chicken_kart',
          'royal_kart',
          'meadow_makeup',
          'dress_up',
          'fashion_runway',
        ]),
      );
      for (const site of sized) {
        for (const point of [site.start, ...site.checkpoints]) {
          expect(getRegionAt(point, worldRadius).id).toBe(site.regionId);
          expect(Math.max(Math.abs(point.x), Math.abs(point.z))).toBeLessThan(worldRadius - 1);
        }
        for (const [index, point] of site.checkpoints.entries()) {
          const previous = index ? site.checkpoints[index - 1]! : site.start;
          expect(Math.hypot(point.x - previous.x, point.z - previous.z)).toBeGreaterThan(
            site.checkpointRadius,
          );
        }
      }
    }
  });

  it('can steer the full ski slalom using normal movement and returns to normal speed on finish', () => {
    let state = playing();
    const ski = siteById(state, 'ski');
    state = at(state, ski.start);
    expect(getNearbyOutdoorActivity(state)?.id).toBe('ski');
    state = reduce(state, { type: 'outdoor_interact', activityId: 'ski' });
    expect(outdoorSpeedMultiplier(state)).toBeGreaterThan(1);

    for (let tick = 0; tick < 380 && state.outdoorActivities.active; tick++) {
      const head = state.snake[0]!;
      const item = ski.checkpoints[state.outdoorActivities.active.nextCheckpointIndex]!;
      const angle = Math.atan2(item.z - head.z, item.x - head.x);
      state = reduce(reduce(state, { type: 'steer', angle }), { type: 'tick' });
      expect(state.events.some(({ kind }) => kind === 'outdoor_timeout')).toBe(false);
    }
    expect(state.outdoorActivities.completedIds).toEqual(['ski']);
    expect(state.events).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'outdoor_complete', points: ski.rewardScore }),
      ]),
    );
    expect(outdoorSpeedMultiplier(state)).toBe(1);
  });

  it('can finish every site using only normal steering and activity controls', () => {
    const initial = playing();
    for (const site of initial.outdoorActivities.sites) {
      let state = reduce(at(initial, site.start), {
        type: 'outdoor_interact',
        activityId: site.id,
      });
      for (let tick = 0; tick < site.durationTicks && state.outdoorActivities.active; tick++) {
        const target = site.checkpoints[state.outdoorActivities.active.nextCheckpointIndex]!;
        const head = state.snake[0]!;
        if (
          site.actionLabelVi &&
          Math.hypot(target.x - head.x, target.z - head.z) <= site.checkpointRadius
        ) {
          state = reduce(state, { type: 'outdoor_interact' });
          if (!state.outdoorActivities.active) break;
        }
        const nextTarget = site.checkpoints[state.outdoorActivities.active.nextCheckpointIndex]!;
        const angle = Math.atan2(nextTarget.z - head.z, nextTarget.x - head.x);
        state = reduce(reduce(state, { type: 'steer', angle }), { type: 'tick' });
      }
      expect(state.outdoorActivities.completedIds, site.nameVi).toEqual([site.id]);
    }
  });

  it('splashes loose snow, advances only at its target, and grants a prize only once per round', () => {
    let state = playing();
    const snow = siteById(state, 'snow_play');
    state = reduce(at(state, snow.start), { type: 'outdoor_interact', activityId: snow.id });
    state = reduce(state, { type: 'outdoor_interact' });
    expect(state.events.at(-1)?.kind).toBe('outdoor_action');
    expect(state.outdoorActivities.active?.nextCheckpointIndex).toBe(0);
    expect(reduce(state, { type: 'outdoor_interact' })).toBe(state);

    const score = state.score;
    for (const checkpoint of snow.checkpoints) {
      state = reduce(at(state, checkpoint, 6), { type: 'outdoor_interact' });
    }
    expect(state.outdoorActivities.completedIds).toEqual([snow.id]);
    expect(state.score).toBe(score + snow.rewardScore);
    state = reduce(at(state, snow.start), { type: 'outdoor_interact', activityId: snow.id });
    for (const checkpoint of snow.checkpoints) {
      state = reduce(at(state, checkpoint, 6), { type: 'outdoor_interact' });
    }
    expect(state.score).toBe(score + snow.rewardScore);
    expect(state.outdoorActivities.completedIds).toEqual([snow.id]);
  });

  it('preserves the active run during pause, ends on timeout or manual cancellation, and blocks another trail', () => {
    const initial = playing();
    const swim = siteById(initial, 'swim');
    const near = at(initial, swim.start);
    const withTrail = {
      ...near,
      starTrails: {
        ...near.starTrails,
        active: { routeId: 'noel', nextCheckpointIndex: 1, ticksRemaining: 10 },
      },
    };
    expect(getNearbyOutdoorActivity(withTrail)).toBeNull();
    expect(reduce(withTrail, { type: 'outdoor_interact' })).toBe(withTrail);
    expect(reduce(near, { type: 'outdoor_interact', activityId: 'surf' })).toBe(near);

    const started = reduce(near, { type: 'outdoor_interact', activityId: swim.id });
    expect(outdoorSpeedMultiplier(started)).toBeLessThan(1);
    const stroked = reduce(started, { type: 'outdoor_interact' });
    expect(stroked.events.at(-1)?.kind).toBe('outdoor_action');
    expect(outdoorSpeedMultiplier(stroked)).toBeGreaterThan(1);
    const paused = reduce(started, { type: 'pause' });
    expect(reduce(paused, { type: 'tick' }).outdoorActivities.active).toBe(
      started.outdoorActivities.active,
    );
    expect(reduce(started, { type: 'outdoor_cancel' }).outdoorActivities.active).toBeNull();

    const expiring = {
      ...started,
      outdoorActivities: {
        ...started.outdoorActivities,
        active: { ...started.outdoorActivities.active!, ticksRemaining: 1 },
      },
    };
    const expired = reduce(expiring, { type: 'tick' });
    expect(expired.outdoorActivities.active).toBeNull();
    expect(expired.events).toEqual(
      expect.arrayContaining([expect.objectContaining({ kind: 'outdoor_timeout' })]),
    );
    expect(expired.outdoorActivities.completedIds).toEqual([]);
  });

  it('auto-transforms into a princess on entering empty-land playgrounds and races Chicken Kart without entering a castle', () => {
    let state = playing();
    const kart = siteById(state, 'chicken_kart');
    expect(state.princessStage).toBe('snake');

    // Step from just outside into the Chicken Kart start zone — no button press needed!
    state = at(state, { x: kart.start.x + 1.5, z: kart.start.z });
    state = reduce(state, { type: 'tick' });

    expect(state.outdoorActivities.active?.siteId).toBe('chicken_kart');
    expect(state.princessStage).toBe('princess');
    expect(state.princessAltitude).toBe(0);
    expect(state.castleInterior).toBeNull();
    expect(state.wardrobe.equippedOutfit).not.toBeNull();

    for (let tick = 0; tick < kart.durationTicks && state.outdoorActivities.active; tick++) {
      const head = state.snake[0]!;
      const cp = kart.checkpoints[state.outdoorActivities.active.nextCheckpointIndex]!;
      const angle = Math.atan2(cp.z - head.z, cp.x - head.x);
      state = reduce(reduce(state, { type: 'steer', angle }), { type: 'tick' });
      expect(state.castleInterior).toBeNull();
    }

    expect(state.outdoorActivities.completedIds).toContain('chicken_kart');
    expect(state.princessStage).toBe('returning');
    expect(state.outdoorActivities.autoEntryBlockedId).toBe('chicken_kart');

    // Staying on the finish spot does not re-trigger infinitely until she leaves and re-enters
    const blockedTick = reduce(at(state, kart.start), { type: 'tick' });
    expect(blockedTick.outdoorActivities.active).toBeNull();
    const walkedOut = reduce(
      at(blockedTick, { x: kart.start.x + kart.startRadius + 5, z: kart.start.z }),
      { type: 'tick' },
    );
    expect(walkedOut.outdoorActivities.autoEntryBlockedId).toBeNull();
  });

  it('equips real 3D dresses and makeup at outdoor Dress-Up, Makeup, and Runway stations (both button and hands-free dwell)', () => {
    // 1. Dress-Up via action button
    let dressState = playing();
    const dressUp = siteById(dressState, 'dress_up');
    dressState = reduce(at(dressState, dressUp.start), { type: 'tick' });
    expect(dressState.outdoorActivities.active?.siteId).toBe('dress_up');
    expect(dressState.princessStage).toBe('princess');

    const seenOutfits: string[] = [];
    for (const cp of dressUp.checkpoints) {
      dressState = reduce(at(dressState, cp, 6), { type: 'outdoor_interact' });
      if (dressState.wardrobe.equippedOutfit) {
        seenOutfits.push(dressState.wardrobe.equippedOutfit);
      }
    }
    expect(dressState.outdoorActivities.completedIds).toContain('dress_up');
    expect(seenOutfits).toEqual(['blossom', 'candy', 'mermaid', 'princess']);

    // 2. Meadow Makeup via hands-free dwell (no button press needed for young kids!)
    let makeupState = playing();
    const makeup = siteById(makeupState, 'meadow_makeup');
    makeupState = reduce(at(makeupState, makeup.start), { type: 'tick' });
    expect(makeupState.outdoorActivities.active?.siteId).toBe('meadow_makeup');

    const firstMirror = makeup.checkpoints[0]!;
    makeupState = at(makeupState, firstMirror);
    for (let i = 0; i < 10; i++) {
      makeupState = reduce(reduce(makeupState, { type: 'steer', angle: null }), { type: 'tick' });
      makeupState = at(makeupState, firstMirror);
    }
    expect(makeupState.outdoorActivities.active?.nextCheckpointIndex).toBe(1);
    expect(makeupState.wardrobe.equippedMakeup).toBe('candy');
    expect(makeupState.outdoorActivities.active?.poseKind).toBe('makeup');
  });

  it('renders 3D Chicken Kart, boutique props, and grounded princess poses cleanly', () => {
    const parent = new Group();
    const outdoorView = new OutdoorActivities3DView(parent);
    const princessView = new PrincessFairy3DView(parent as unknown as Scene);

    let state = playing();
    const kart = siteById(state, 'chicken_kart');
    const playerPos = new Vector3(kart.start.x, 0, kart.start.z);

    // Preview mode before entering
    outdoorView.draw(0.5, 0.016, state, playerPos);

    // Enter Chicken Kart and draw seated princess + spinning kart
    state = reduce(at(state, kart.start), { type: 'tick' });
    princessView.draw(1.0, 0.016, state, playerPos, 1);
    const ride = princessView.getSmoothedRideAnchor(new Vector3());
    expect(ride.visible).toBe(true);
    outdoorView.draw(1.0, 0.016, state, playerPos, 1.2, {
      pos: playerPos,
      yaw: ride.yaw,
      yawVel: ride.yawVel,
    });

    outdoorView.dispose();
    princessView.dispose();
  });
});
