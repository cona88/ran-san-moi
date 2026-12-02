import { DEFAULT_CONFIG } from './config';
import { appendEvents, applyXpAndScore } from './quests';
import { distancePointToSegment } from './systems/collision';
import { scatterLootOrbs } from './systems/food';
import type {
  GameConfig,
  GameEvent,
  GameState,
  StarTrailCollectible,
  StarTrailRoute,
  StarTrailsState,
  Vec2,
  WorldLandmark,
} from './types';

export const STAR_TRAIL_CHECKPOINT_RADIUS = 3.8;
const REWARD_GEM_COUNT = 5;
const REWARD_XP = 12;

interface StarTrailDefinition {
  readonly id: string;
  readonly landmarkId: string;
  readonly nameVi: string;
  readonly icon: string;
  readonly offsets: readonly (readonly [x: number, z: number])[];
  readonly collectibles?: readonly StarTrailCollectible[];
  readonly durationSeconds: number;
  readonly rewardScore: number;
}

const STAR_TRAIL_DEFINITIONS: readonly StarTrailDefinition[] = [
  {
    id: 'aurora',
    landmarkId: 'landmark-aurora-palace',
    nameVi: 'Dải Sao Cực Quang',
    icon: '🌌',
    offsets: [
      [-25, -8],
      [-23, 7],
      [-13, 22],
      [6, 25],
      [23, 16],
      [25, -2],
    ],
    durationSeconds: 30,
    rewardScore: 400,
  },
  {
    id: 'skywater',
    landmarkId: 'landmark-skywater-isles',
    nameVi: 'Dòng Sao Thác Ngược',
    icon: '💧',
    offsets: [
      [24, -12],
      [26, 4],
      [16, 18],
      [0, 28],
      [-18, 22],
      [-25, 7],
    ],
    durationSeconds: 32,
    rewardScore: 420,
  },
  {
    id: 'moonlit',
    landmarkId: 'landmark-moonlit-mushrooms',
    nameVi: 'Lối Sao Ánh Trăng',
    icon: '🍄',
    offsets: [
      [13, 25],
      [-4, 24],
      [-19, 14],
      [-22, -3],
      [-15, -18],
      [3, -23],
    ],
    durationSeconds: 28,
    rewardScore: 380,
  },
  {
    id: 'noel',
    landmarkId: 'landmark-noel-village',
    nameVi: 'Săn Quà Noel',
    icon: '🎁',
    offsets: [
      [0, 27],
      [-15, 23],
      [-24, 9],
      [-16, -4],
      [0, 5],
    ],
    collectibles: [
      { kind: 'candy_cane', nameVi: 'Kẹo Gậy', icon: '🍬' },
      { kind: 'bell', nameVi: 'Chuông Vàng', icon: '🔔' },
      { kind: 'gift_box', nameVi: 'Hộp Quà', icon: '🎁' },
      { kind: 'star', nameVi: 'Ngôi Sao Noel', icon: '🌟' },
    ],
    durationSeconds: 35,
    rewardScore: 500,
  },
];

/** Anchor each route to its vista, respecting the map's configured scale. */
export function createInitialStarTrails(
  config: GameConfig,
  landmarks: readonly WorldLandmark[],
): StarTrailsState {
  const routes: StarTrailRoute[] = [];
  const scale = Math.min(1, config.worldRadius / DEFAULT_CONFIG.worldRadius);
  for (const definition of STAR_TRAIL_DEFINITIONS) {
    const landmark = landmarks.find((candidate) => candidate.id === definition.landmarkId);
    if (landmark === undefined) continue;
    const { id, landmarkId, nameVi, icon, offsets, collectibles, durationSeconds, rewardScore } =
      definition;
    routes.push({
      id,
      landmarkId,
      nameVi,
      icon,
      colorHex: landmark.colorHex,
      checkpoints: offsets.map(([x, z]) => ({
        x: landmark.x + x * scale,
        z: landmark.z + z * scale,
      })),
      ...(collectibles ? { collectibles } : {}),
      checkpointRadius: STAR_TRAIL_CHECKPOINT_RADIUS * scale,
      durationTicks: Math.ceil((durationSeconds * 1000) / Math.max(1, config.baseTick)),
      rewardScore,
    });
  }
  return { routes, active: null, completedIds: [], retryBlockedId: null };
}

function touches(
  head: Vec2,
  checkpoint: Vec2 | undefined,
  radius: number,
  previousHead = head,
): boolean {
  return (
    checkpoint !== undefined && distancePointToSegment(checkpoint, previousHead, head) <= radius
  );
}

function trailEvent(
  state: GameState,
  draft: Omit<GameEvent, 'id'>,
): ReturnType<typeof appendEvents> {
  return appendEvents(state.events, state.eventSeq, [draft]);
}

/** Only the player's head can collect a checkpoint, including while flying. */
export function stepStarTrails(state: GameState, previousHead?: Vec2): GameState {
  const head = state.snake[0];
  if (state.phase !== 'playing' || state.castleInterior !== null || head === undefined)
    return state;

  const trails = state.starTrails;
  const active = trails.active;
  if (active === null) {
    const entry = trails.routes.find(
      (route) =>
        !trails.completedIds.includes(route.id) &&
        touches(head, route.checkpoints[0], route.checkpointRadius, previousHead),
    );
    if (entry === undefined || entry.id === trails.retryBlockedId) {
      if (
        trails.retryBlockedId === null ||
        (entry && touches(head, entry.checkpoints[0], entry.checkpointRadius))
      ) {
        return state;
      }
      return { ...state, starTrails: { ...trails, retryBlockedId: null } };
    }

    const firstItem = entry.collectibles?.[0];
    return {
      ...state,
      starTrails: {
        ...trails,
        active: { routeId: entry.id, nextCheckpointIndex: 1, ticksRemaining: entry.durationTicks },
        retryBlockedId: null,
      },
      ...trailEvent(state, {
        kind: 'star_trail_start',
        trailId: entry.id,
        cell: entry.checkpoints[0],
        messageVi: firstItem
          ? `Nhặt ${entry.checkpoints.length - 1} món Noel theo thứ tự. Đầu tiên là ${firstItem.icon} ${firstItem.nameVi}!`
          : `Theo thứ tự để chạm ${entry.checkpoints.length - 1} ngôi sao!`,
      }),
    };
  }

  const route = trails.routes.find((candidate) => candidate.id === active.routeId);
  const checkpoint = route?.checkpoints[active.nextCheckpointIndex];
  if (route === undefined || checkpoint === undefined) {
    return { ...state, starTrails: { ...trails, active: null } };
  }

  const touched = touches(head, checkpoint, route.checkpointRadius, previousHead);
  const nextCheckpointIndex = active.nextCheckpointIndex + 1;
  const item = route.collectibles?.[active.nextCheckpointIndex - 1];
  if (touched && nextCheckpointIndex === route.checkpoints.length) {
    const celebration = item
      ? `Đã nhặt ${item.icon} ${item.nameVi} và sưu tập đủ ${active.nextCheckpointIndex} món Noel!`
      : `Hoàn thành ${route.nameVi}!`;
    const event = trailEvent(state, {
      kind: 'star_trail_complete',
      trailId: route.id,
      cell: checkpoint,
      points: route.rewardScore,
      messageVi: `${celebration} +${route.rewardScore} điểm và ${REWARD_GEM_COUNT} ngọc thưởng.`,
    });
    const progress = applyXpAndScore({
      score: state.score,
      best: state.best,
      level: state.level,
      xp: state.xp,
      gainXp: REWARD_XP,
      points: route.rewardScore,
      cell: checkpoint,
      ...event,
    });
    const loot = scatterLootOrbs({
      orbs: state.orbs,
      rng: state.rng,
      config: state.config,
      spine: [head],
      count: REWARD_GEM_COUNT,
      value: 2,
    });
    return {
      ...state,
      ...progress,
      ...loot,
      starTrails: { ...trails, active: null, completedIds: [...trails.completedIds, route.id] },
    };
  }

  const ticksRemaining = active.ticksRemaining - 1;
  if (ticksRemaining <= 0) {
    const retryBlockedId = touches(head, route.checkpoints[0], route.checkpointRadius)
      ? route.id
      : null;
    return {
      ...state,
      starTrails: { ...trails, active: null, retryBlockedId },
      ...trailEvent(state, {
        kind: 'star_trail_timeout',
        trailId: route.id,
        cell: head,
        messageVi: route.collectibles
          ? 'Hết giờ săn quà! Quay lại cổng Noel để thử lại.'
          : 'Hết giờ! Quay lại cổng sao để thử lại.',
      }),
    };
  }

  return {
    ...state,
    starTrails: {
      ...trails,
      active: {
        ...active,
        ticksRemaining,
        nextCheckpointIndex: touched ? nextCheckpointIndex : active.nextCheckpointIndex,
      },
    },
    ...(touched
      ? trailEvent(state, {
          kind: 'star_trail_progress',
          trailId: route.id,
          cell: checkpoint,
          messageVi: item
            ? `Đã nhặt ${item.icon} ${item.nameVi} (${active.nextCheckpointIndex}/${route.checkpoints.length - 1}).`
            : `Đã chạm ${active.nextCheckpointIndex}/${route.checkpoints.length - 1} ngôi sao.`,
        })
      : {}),
  };
}
