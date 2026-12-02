import { getRegionAt } from './adventure';
import { buildStraightSpine, targetPlayerLength } from './movement';
import { appendEvents } from './quests';
import { nextInt } from './rng';
import { getShelterEntrance } from './shelter';
import { nearestOrbPos } from './systems/food';
import type { GameState } from './types';

export function canRespawnAtCastle(state: GameState): boolean {
  return state.phase === 'gameover' && !state.won && state.hearts <= 0 && state.shelters.length > 0;
}

export function respawnAtCastle(state: GameState): GameState {
  if (!canRespawnAtCastle(state)) return state;

  const roll = nextInt(state.rng, state.shelters.length);
  const shelter = state.shelters[roll.value]!;
  const head = getShelterEntrance(shelter);
  const heading = Math.PI / 2;
  const snake = buildStraightSpine(
    head,
    heading,
    targetPlayerLength(state.level, state.config.initialLength),
  );
  const discoveredShelterIds = state.discoveredShelterIds.includes(shelter.id)
    ? state.discoveredShelterIds
    : [...state.discoveredShelterIds, shelter.id];

  return {
    ...state,
    phase: 'playing',
    rng: roll.next,
    hearts: state.maxHearts,
    invulnerableTicks: 60,
    snake,
    prevSnake: snake,
    heading,
    direction: 'down',
    targetHeading: null,
    queue: [],
    food: nearestOrbPos(state.orbs, head, state.bots),
    eatenByBotName: null,
    chompStreak: 0,
    chompStreakTicks: 0,
    combo: 0,
    isDashing: false,
    dashEnergy: 100,
    shieldTicks: 0,
    shootCooldownMs: 0,
    sprayActiveTicks: 0,
    playerSlowTicks: 0,
    projectiles: [],
    hostileProjectiles: [],
    inShelter: true,
    currentShelterId: shelter.id,
    discoveredShelterIds,
    currentLandmarkId: null,
    currentRegionId: getRegionAt(head, state.config.worldRadius).id,
    shelteredTicks: 0,
    shelterHealUsedId: null,
    lastExitedShelterId: null,
    castleInterior: null,
    butterflyStage: 'caterpillar',
    butterflyTicks: 0,
    butterflyAltitude: 0,
    butterflyLanding: false,
    butterflyHold: false,
    butterflyLandingFromHold: false,
    princessStage: 'snake',
    princessTicks: 0,
    princessMaxTicks: 0,
    princessAltitude: 0,
    princessTourShelterId: null,
    princessTourAngle: 0,
    princessTourLaps: 0,
    ...appendEvents([], state.eventSeq, [
      {
        kind: 'castle_respawn',
        cell: head,
        shelterId: shelter.id,
        shelterKind: shelter.kind,
        messageVi: `Bé đã hồi sinh tại ${shelter.nameVi} với đầy tim!`,
      },
    ]),
  };
}
