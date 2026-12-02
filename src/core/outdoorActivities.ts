import { getRegionAt } from './adventure';
import { DEFAULT_CONFIG } from './config';
import { appendEvents, applyXpAndScore, type EventDraft } from './quests';
import { distanceSq } from './systems/arena';
import { distancePointToSegment } from './systems/collision';
import type {
  GameConfig,
  GameState,
  OutdoorActivitiesState,
  OutdoorActivityId,
  OutdoorActivityRun,
  OutdoorActivitySite,
  Vec2,
} from './types';

type Coordinates = readonly [x: number, z: number];

interface OutdoorDefinition extends Omit<
  OutdoorActivitySite,
  'start' | 'checkpoints' | 'durationTicks' | 'startRadius' | 'checkpointRadius'
> {
  readonly start: Coordinates;
  readonly checkpoints: readonly Coordinates[];
  readonly durationSeconds: number;
}

const ACTIVITY_DEFINITIONS: readonly OutdoorDefinition[] = [
  {
    id: 'royal',
    regionId: 'royal_citadel',
    nameVi: 'Gõ Chuông Hoàng Thành',
    icon: '🔔',
    descriptionVi: 'Đến từng chiếc chuông và gõ theo thứ tự để gọi pháo hoa ra sân thành.',
    colorHex: 0xffca58,
    start: [24, 24],
    checkpoints: [
      [36, 22],
      [44, 8],
      [35, -8],
    ],
    durationSeconds: 27,
    rewardScore: 140,
    actionLabelVi: 'Gõ chuông',
  },
  {
    id: 'ski',
    regionId: 'noel_village',
    nameVi: 'Trượt Tuyết Noel',
    icon: '⛷️',
    descriptionVi: 'Xuống dốc tuyết và lượn qua từng cặp cờ trên sườn đồi.',
    colorHex: 0x78dcff,
    start: [62, -250],
    checkpoints: [
      [69, -240],
      [59, -228],
      [68, -216],
      [63, -203],
      [53, -194],
    ],
    durationSeconds: 28,
    rewardScore: 260,
  },
  {
    id: 'snow_play',
    regionId: 'noel_village',
    nameVi: 'Tung Tuyết Noel',
    icon: '☃️',
    descriptionVi: 'Đến gần các ụ tuyết rồi tung tuyết trắng bắn tung tóe.',
    colorHex: 0xc3eaff,
    start: [11, -246],
    checkpoints: [
      [1, -238],
      [7, -223],
      [1, -209],
    ],
    durationSeconds: 28,
    rewardScore: 170,
    actionLabelVi: 'Tung tuyết',
  },
  {
    id: 'surf',
    regionId: 'mermaid_lagoon',
    nameVi: 'Trượt Ván Trên Sóng',
    icon: '🏄',
    descriptionVi: 'Giữ lái trên mặt vịnh và cưỡi sóng qua các phao màu.',
    colorHex: 0x38dfd2,
    start: [-146, 111],
    checkpoints: [
      [-134, 107],
      [-117, 115],
      [-107, 133],
      [-121, 147],
      [-137, 140],
    ],
    durationSeconds: 33,
    rewardScore: 260,
  },
  {
    id: 'swim',
    regionId: 'mermaid_lagoon',
    nameVi: 'Bơi Qua Vòng Ngọc Trai',
    icon: '🏊',
    descriptionVi: 'Quạt nước khi đến gần từng vòng ngọc trai để bơi xuyên qua vòng.',
    colorHex: 0x86dcff,
    start: [-145, 151],
    checkpoints: [
      [-151, 164],
      [-164, 173],
      [-183, 166],
      [-195, 151],
    ],
    durationSeconds: 38,
    rewardScore: 240,
    actionLabelVi: 'Quạt nước',
  },
  {
    id: 'mushroom',
    regionId: 'mushroom_woods',
    nameVi: 'Nhảy Qua Nấm',
    icon: '🍄',
    descriptionVi: 'Nhún trên các mũ nấm đàn hồi rồi đáp đúng vào mũ tiếp theo.',
    colorHex: 0xff8cc4,
    start: [25, -105],
    checkpoints: [
      [36, -113],
      [56, -105],
      [65, -124],
      [78, -133],
    ],
    durationSeconds: 30,
    rewardScore: 210,
    actionLabelVi: 'Nhún nấm',
  },
  {
    id: 'crystal',
    regionId: 'crystal_sanctum',
    nameVi: 'Thắp Pha Lê',
    icon: '💎',
    descriptionVi: 'Chạm phép vào từng trụ pha lê để đánh thức ánh sáng trong băng.',
    colorHex: 0x82edff,
    start: [16, 122],
    checkpoints: [
      [26, 135],
      [11, 147],
      [22, 166],
    ],
    durationSeconds: 30,
    rewardScore: 200,
    actionLabelVi: 'Thắp pha lê',
  },
  {
    id: 'candy',
    regionId: 'candy_highlands',
    nameVi: 'Đua Qua Đồi Kẹo',
    icon: '🍭',
    descriptionVi: 'Chạy nước rút qua những cổng bánh ngọt trước khi hết giờ.',
    colorHex: 0xff91cb,
    start: [119, -97],
    checkpoints: [
      [123, -115],
      [140, -125],
      [143, -144],
      [158, -156],
    ],
    durationSeconds: 19,
    rewardScore: 230,
  },
  {
    id: 'blossom',
    regionId: 'blossom_valley',
    nameVi: 'Hứng Cánh Anh Đào',
    icon: '🌸',
    descriptionVi: 'Đến từng đám cánh hoa và giơ giỏ hứng một trận mưa hoa.',
    colorHex: 0xff8fbd,
    start: [-96, -109],
    checkpoints: [
      [-108, -120],
      [-121, -106],
      [-132, -93],
    ],
    durationSeconds: 28,
    rewardScore: 190,
    actionLabelVi: 'Hứng cánh hoa',
  },
  {
    id: 'starlight',
    regionId: 'starlight_peaks',
    nameVi: 'Lượn Qua Sao Băng',
    icon: '🌠',
    descriptionVi: 'Lượn zíc zắc qua các vòng sao trên đỉnh núi.',
    colorHex: 0xbda3ff,
    start: [135, 102],
    checkpoints: [
      [151, 109],
      [170, 99],
      [184, 112],
      [199, 126],
    ],
    durationSeconds: 27,
    rewardScore: 245,
  },
  {
    id: 'fairy',
    regionId: 'fairy_realm',
    nameVi: 'Gom Đom Đóm Tiên',
    icon: '🧚',
    descriptionVi: 'Theo ánh đèn, đón từng đàn đom đóm vào lồng sáng và thả chúng ở điểm cuối.',
    colorHex: 0xedb6fa,
    start: [232, 195],
    checkpoints: [
      [244, 208],
      [238, 225],
      [226, 237],
      [210, 244],
    ],
    durationSeconds: 29,
    rewardScore: 210,
    actionLabelVi: 'Đón đom đóm',
  },
];

const START_RADIUS = 6.5;
const ACTION_RADIUS = 5.4;
const ACTION_COOLDOWN_TICKS = 6;

function onMap(
  [x, z]: Coordinates,
  regionId: OutdoorActivitySite['regionId'],
  scale: number,
): Vec2 {
  if (regionId === 'noel_village') return { x: x * scale, z: z * scale };
  if (scale >= 1) return { x, z };
  if (regionId === 'mermaid_lagoon') {
    // Keep the two courses in the rendered bay, even in the half-size arena.
    const blend = Math.min(1, (1 - scale) * 2);
    const compactScale = Math.min(1, scale * 2);
    return {
      x: x * (1 - blend) + (-113 + (x + 146) * 0.5) * compactScale * blend,
      z: z * (1 - blend) + (104 + (z - 111) * 0.5) * compactScale * blend,
    };
  }
  if (regionId === 'mushroom_woods') return { x: x * scale, z: -62 + (z + 62) * scale };
  if (regionId === 'crystal_sanctum') return { x: x * scale, z: 62 + (z - 62) * scale };
  if (regionId === 'fairy_realm') {
    const shift = Math.min(0, DEFAULT_CONFIG.worldRadius * scale - 250);
    return { x: x + shift, z: z + shift };
  }
  return { x: x * scale, z: z * scale };
}

export function createOutdoorActivities(config: GameConfig): OutdoorActivitiesState {
  const scale = config.worldRadius / DEFAULT_CONFIG.worldRadius;
  const radiusScale = Math.min(1, Math.max(0.55, scale));
  const sites = ACTIVITY_DEFINITIONS.flatMap((definition) => {
    const { start, checkpoints, durationSeconds, ...metadata } = definition;
    const site: OutdoorActivitySite = {
      ...metadata,
      start: onMap(start, metadata.regionId, scale),
      startRadius: START_RADIUS * radiusScale,
      checkpoints: checkpoints.map((pos) => onMap(pos, metadata.regionId, scale)),
      checkpointRadius: (metadata.actionLabelVi ? ACTION_RADIUS : 4.3) * radiusScale,
      durationTicks: Math.ceil((durationSeconds * 1000) / Math.max(1, config.baseTick)),
    };
    const playable = [site.start, ...site.checkpoints].every(
      (pos) =>
        Math.max(Math.abs(pos.x), Math.abs(pos.z)) < config.worldRadius - 1.5 &&
        getRegionAt(pos, config.worldRadius).id === site.regionId,
    );
    return playable ? [site] : [];
  });
  return { sites, active: null, completedIds: [] };
}

export function getNearbyOutdoorActivity(state: GameState): OutdoorActivitySite | null {
  const head = state.snake[0];
  if (
    !head ||
    state.phase !== 'playing' ||
    state.castleInterior !== null ||
    state.outdoorActivities.active !== null ||
    state.starTrails.active !== null
  )
    return null;

  let nearest: OutdoorActivitySite | null = null;
  let nearestDistance = Infinity;
  for (const site of state.outdoorActivities.sites) {
    const distance = distanceSq(head, site.start);
    if (distance > site.startRadius ** 2 || distance >= nearestDistance) continue;
    nearest = site;
    nearestDistance = distance;
  }
  return nearest;
}

export function cancelOutdoorActivity(state: GameState): GameState {
  if (state.outdoorActivities.active === null) return state;
  return { ...state, outdoorActivities: { ...state.outdoorActivities, active: null } };
}

function emit(state: GameState, draft: EventDraft): GameState {
  return { ...state, ...appendEvents(state.events, state.eventSeq, [draft]) };
}

function advance(
  state: GameState,
  site: OutdoorActivitySite,
  run: OutdoorActivityRun,
  cell: Vec2,
): GameState {
  const next = run.nextCheckpointIndex + 1;
  if (next < site.checkpoints.length) {
    return emit(
      {
        ...state,
        outdoorActivities: {
          ...state.outdoorActivities,
          active: { ...run, nextCheckpointIndex: next },
        },
      },
      { kind: 'outdoor_progress', outdoorActivityId: site.id, cell },
    );
  }

  const { completedIds } = state.outdoorActivities;
  const firstCompletion = !completedIds.includes(site.id);
  const points = firstCompletion ? site.rewardScore : 0;
  const reward = emit(state, {
    kind: 'outdoor_complete',
    outdoorActivityId: site.id,
    cell,
    points,
    messageVi: firstCompletion
      ? `Hoàn thành ${site.nameVi}! +${points} điểm.`
      : `Lại về đích ở ${site.nameVi}!`,
  });
  return {
    ...reward,
    ...applyXpAndScore({
      score: state.score,
      best: state.best,
      level: state.level,
      xp: state.xp,
      gainXp: firstCompletion ? 4 : 0,
      points,
      cell,
      events: reward.events,
      eventSeq: reward.eventSeq,
    }),
    outdoorActivities: {
      ...state.outdoorActivities,
      active: null,
      completedIds: firstCompletion ? [...completedIds, site.id] : completedIds,
    },
  };
}

export function interactOutdoorActivity(state: GameState, siteId?: OutdoorActivityId): GameState {
  const head = state.snake[0];
  if (!head || state.phase !== 'playing' || state.castleInterior !== null) return state;

  const activities = state.outdoorActivities;
  const run = activities.active;
  if (run === null) {
    const site = getNearbyOutdoorActivity(state);
    if (!site || (siteId !== undefined && site.id !== siteId)) return state;
    return emit(
      {
        ...state,
        outdoorActivities: {
          ...activities,
          active: { siteId: site.id, nextCheckpointIndex: 0, ticksRemaining: site.durationTicks },
        },
      },
      {
        kind: 'outdoor_start',
        outdoorActivityId: site.id,
        cell: site.start,
        messageVi: site.descriptionVi,
      },
    );
  }
  if (siteId !== undefined && siteId !== run.siteId) return state;
  const site = activities.sites.find(({ id }) => id === run.siteId);
  const checkpoint = site?.checkpoints[run.nextCheckpointIndex];
  if (!site?.actionLabelVi || !checkpoint) return state;
  if (state.elapsedTicks - (run.lastActionTick ?? -Infinity) < ACTION_COOLDOWN_TICKS) return state;

  const nextRun = { ...run, lastActionTick: state.elapsedTicks };
  if (distanceSq(head, checkpoint) > site.checkpointRadius ** 2) {
    const canSplash =
      site.id === 'snow_play' || (site.id === 'swim' && distanceSq(head, checkpoint) <= 18 ** 2);
    if (!canSplash || getRegionAt(head, state.config.worldRadius).id !== site.regionId)
      return state;
    return emit(
      { ...state, outdoorActivities: { ...activities, active: nextRun } },
      { kind: 'outdoor_action', outdoorActivityId: site.id, cell: head },
    );
  }

  return advance(
    emit(state, { kind: 'outdoor_action', outdoorActivityId: site.id, cell: checkpoint }),
    site,
    nextRun,
    checkpoint,
  );
}

export function stepOutdoorActivities(state: GameState, previousHead?: Vec2): GameState {
  const run = state.outdoorActivities.active;
  if (run === null) return state;
  if (state.castleInterior !== null || state.phase === 'gameover')
    return cancelOutdoorActivity(state);
  if (state.phase !== 'playing') return state;

  const site = state.outdoorActivities.sites.find(({ id }) => id === run.siteId);
  const checkpoint = site?.checkpoints[run.nextCheckpointIndex];
  const head = state.snake[0];
  if (!site || !checkpoint || !head) return cancelOutdoorActivity(state);

  const nextRun = { ...run, ticksRemaining: run.ticksRemaining - 1 };
  const reachesTarget =
    !site.actionLabelVi &&
    distancePointToSegment(checkpoint, previousHead ?? head, head) <= site.checkpointRadius;
  if (
    reachesTarget &&
    (nextRun.ticksRemaining > 0 || run.nextCheckpointIndex === site.checkpoints.length - 1)
  ) {
    return advance(state, site, nextRun, checkpoint);
  }
  if (nextRun.ticksRemaining <= 0) {
    return emit(cancelOutdoorActivity(state), {
      kind: 'outdoor_timeout',
      outdoorActivityId: site.id,
      cell: head,
      messageVi: 'Hết giờ rồi! Quay lại điểm xuất phát để thử lại.',
    });
  }
  return { ...state, outdoorActivities: { ...state.outdoorActivities, active: nextRun } };
}

export function outdoorSpeedMultiplier(state: GameState): number {
  const run = state.outdoorActivities.active;
  const head = state.snake[0];
  if (!run || !head) return 1;
  const site = state.outdoorActivities.sites.find(({ id }) => id === run.siteId);
  const target = site?.checkpoints[run.nextCheckpointIndex];
  if (!site || !target || distanceSq(head, target) > 27 ** 2) return 1;

  switch (site.id) {
    case 'ski':
      return 1.44;
    case 'surf':
      return 1.32;
    case 'swim':
      return state.elapsedTicks - (run.lastActionTick ?? -Infinity) < 8 ? 1.14 : 0.77;
    case 'candy':
      return 1.16;
    default:
      return site.actionLabelVi && distanceSq(head, target) <= (site.checkpointRadius * 1.7) ** 2
        ? 0.61
        : 1;
  }
}
