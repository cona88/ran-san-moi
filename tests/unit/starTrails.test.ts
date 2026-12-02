import { describe, expect, it } from 'vitest';
import {
  createInitialState,
  DEFAULT_CONFIG,
  reduce,
  stepStarTrails,
  type GameState,
  type Vec2,
} from '../../src/core';

function playing(): GameState {
  const config = { ...DEFAULT_CONFIG, botCount: 0, orbTargetCount: 0 };
  return {
    ...reduce(createInitialState({ config, seed: 42 }), { type: 'start' }),
    roamingMonsters: [],
    quest: null,
  };
}

function touch(state: GameState, point: Vec2): GameState {
  return stepStarTrails({ ...state, snake: [point], events: [] });
}

describe('Star Trails', () => {
  it('anchors each trail to a scenic landmark and scales it with the map', () => {
    const full = playing();
    const compact = createInitialState({
      config: { ...full.config, worldRadius: 140, maxGrid: 280, baseTick: 100 },
    });
    expect(full.starTrails.routes.map((route) => route.id)).toEqual([
      'aurora',
      'skywater',
      'moonlit',
      'noel',
    ]);
    for (const [index, route] of full.starTrails.routes.entries()) {
      const scaled = compact.starTrails.routes[index]!;
      expect(route.checkpoints).toHaveLength(
        route.collectibles ? route.collectibles.length + 1 : 6,
      );
      expect(scaled.landmarkId).toBe(route.landmarkId);
      expect(scaled.checkpointRadius).toBe(route.checkpointRadius / 2);
      expect(scaled.durationTicks).toBe(route.durationTicks / 2);
      const landmark = full.landmarks.find((candidate) => candidate.id === route.landmarkId)!;
      const compactLandmark = compact.landmarks.find(
        (candidate) => candidate.id === route.landmarkId,
      )!;
      expect(scaled.checkpoints.at(-1)).toEqual({
        x: compactLandmark.x + (route.checkpoints.at(-1)!.x - landmark.x) / 2,
        z: compactLandmark.z + (route.checkpoints.at(-1)!.z - landmark.z) / 2,
      });
    }
  });

  it('names each Noel collectible, waits for pickup in order, and awards the full set once', () => {
    const initial = playing();
    const route = initial.starTrails.routes.find((candidate) => candidate.id === 'noel')!;
    let state = touch(initial, route.checkpoints[0]!);
    expect(state.events[0]?.messageVi).toContain('Kẹo Gậy');

    state = touch(state, route.checkpoints.at(-1)!);
    expect(state.events).toHaveLength(0);
    expect(state.starTrails.active?.nextCheckpointIndex).toBe(1);
    expect(state.score).toBe(initial.score);

    for (const [index, name] of ['Kẹo Gậy', 'Chuông Vàng', 'Hộp Quà', 'Ngôi Sao Noel'].entries()) {
      state = touch(state, route.checkpoints[index + 1]!);
      expect(state.events[0]?.messageVi).toContain(name);
    }
    expect(state.events[0]?.messageVi).toContain('5 ngọc');
    expect(state.score).toBe(initial.score + route.rewardScore);
    expect(state.orbs.filter((orb) => orb.isLoot)).toHaveLength(5);
    expect(state.starTrails.completedIds).toContain('noel');
    expect(touch(state, route.checkpoints[0]!).starTrails.active).toBeNull();
  });

  it('collects only the pending star and grants score and gems once, even while flying', () => {
    const initial = { ...playing(), butterflyStage: 'butterfly' as const, butterflyAltitude: 12 };
    const route = initial.starTrails.routes[0]!;
    let state = touch(initial, route.checkpoints[0]!);
    expect(state.events).toMatchObject([{ kind: 'star_trail_start', trailId: route.id }]);
    expect(state.starTrails.active?.ticksRemaining).toBe(route.durationTicks);

    state = touch(state, route.checkpoints[2]!);
    expect(state.events).toHaveLength(0);
    expect(state.starTrails.active?.nextCheckpointIndex).toBe(1);

    for (const checkpoint of route.checkpoints.slice(1, -1)) {
      state = touch(state, checkpoint);
      expect(state.events).toMatchObject([{ kind: 'star_trail_progress', trailId: route.id }]);
    }
    state = {
      ...state,
      starTrails: {
        ...state.starTrails,
        active: { ...state.starTrails.active!, ticksRemaining: 1 },
      },
    };
    const complete = touch(state, route.checkpoints.at(-1)!);
    expect(complete.events).toMatchObject([
      { kind: 'star_trail_complete', trailId: route.id, points: route.rewardScore },
    ]);
    expect(complete.score).toBe(route.rewardScore);
    expect(complete.best).toBe(route.rewardScore);
    expect(complete.xp).toBeGreaterThan(initial.xp);
    expect(complete.orbs.filter((orb) => orb.isLoot)).toHaveLength(5);
    expect(complete.starTrails.active).toBeNull();
    expect(complete.starTrails.completedIds).toEqual([route.id]);

    const revisited = touch(complete, route.checkpoints[0]!);
    expect(revisited.starTrails.active).toBeNull();
    expect(revisited.score).toBe(complete.score);
    const reset = reduce(revisited, { type: 'reset' });
    expect(reset.starTrails.completedIds).toEqual([]);
    expect(reset.best).toBe(route.rewardScore);
  });

  it('keeps the timer frozen on pause and rearms after leaving the gate on timeout', () => {
    const initial = playing();
    const route = initial.starTrails.routes[0]!;
    const entry = route.checkpoints[0]!;
    const started = touch(initial, entry);
    const paused = reduce(started, { type: 'pause' });
    expect(reduce(paused, { type: 'tick' })).toBe(paused);

    const expired = touch(
      {
        ...started,
        starTrails: {
          ...started.starTrails,
          active: { ...started.starTrails.active!, ticksRemaining: 1 },
        },
      },
      entry,
    );
    expect(expired.events).toMatchObject([{ kind: 'star_trail_timeout', trailId: route.id }]);
    expect(touch(expired, entry).starTrails.active).toBeNull();
    const left = reduce(
      {
        ...expired,
        snake: [{ x: entry.x + route.checkpointRadius - expired.config.baseSpeed / 2, z: entry.z }],
      },
      { type: 'tick' },
    );
    expect(left.starTrails.retryBlockedId).toBeNull();
    expect(touch(left, entry).starTrails.active?.ticksRemaining).toBe(route.durationTicks);
    expect(expired.score).toBe(initial.score);
  });

  it('collects the gate and pending star when the head grazes them between ticks', () => {
    const state = playing();
    const route = state.starTrails.routes[0]!;
    const speed = state.config.baseSpeed;
    const offset = Math.sqrt(route.checkpointRadius ** 2 - (speed / 4) ** 2);

    function graze(current: GameState, checkpoint: Vec2): GameState {
      return reduce(
        {
          ...current,
          snake: [{ x: checkpoint.x - speed / 2, z: checkpoint.z + offset }],
          heading: 0,
          targetHeading: null,
        },
        { type: 'tick' },
      );
    }

    const started = graze(state, route.checkpoints[0]!);
    expect(started.starTrails.active?.nextCheckpointIndex).toBe(1);
    const advanced = graze(started, route.checkpoints[1]!);
    expect(advanced.starTrails.active?.nextCheckpointIndex).toBe(2);
  });

  it('does not collect a gate on the other side of a world wrap', () => {
    const state = playing();
    const gate = state.starTrails.routes[0]!.checkpoints[0]!;
    const wrapped = reduce(
      {
        ...state,
        config: { ...state.config, wrapWalls: true },
        snake: [{ x: state.config.worldRadius - 0.85, z: gate.z }],
      },
      { type: 'tick' },
    );

    expect(wrapped.snake[0]!.x).toBeLessThan(0);
    expect(wrapped.starTrails.active).toBeNull();
  });

  it.each(['aurora', 'skywater', 'moonlit', 'noel'])(
    'can steer through %s from the starting area',
    (id) => {
      let state = playing();
      const route = state.starTrails.routes.find((candidate) => candidate.id === id)!;
      for (let tick = 0; tick < 900 && !state.starTrails.completedIds.includes(id); tick++) {
        const head = state.snake[0]!;
        const target = route.checkpoints[state.starTrails.active?.nextCheckpointIndex ?? 0]!;
        state = reduce(state, {
          type: 'steer',
          angle: Math.atan2(target.z - head.z, target.x - head.x),
        });
        state = reduce(state, { type: 'tick' });
        expect(state.events.some((event) => event.kind === 'star_trail_timeout')).toBe(false);
      }
      expect(state.starTrails.completedIds).toEqual([id]);
      expect(state.discoveredLandmarkIds).toContain(route.landmarkId);
    },
  );
});
