import { getRegionAt } from './adventure';
import { CASTLE_ROYAL_SETS } from './castleInterior';
import { DEFAULT_CONFIG } from './config';
import { PRINCESS_RETURN_TICKS, PRINCESS_TRANSFORM_TICKS } from './princess';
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
  RoyalWardrobeState,
  ShelterKind,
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
  {
    id: 'chicken_kart',
    regionId: 'royal_citadel',
    nameVi: 'Đua Xe Gà Công Chúa',
    icon: '🐔',
    descriptionVi: 'Bước vào sân cỏ trống để hóa Công Chúa, lái xe gà vàng vượt qua các cổng cờ!',
    colorHex: 0xffca3a,
    princessPlayground: 'chicken_kart',
    start: [-41, 16],
    checkpoints: [
      [-51, 9],
      [-54, -4],
      [-49, -15],
      [-42, -3],
    ],
    durationSeconds: 30,
    rewardScore: 250,
  },
  {
    id: 'royal_kart',
    regionId: 'crystal_sanctum',
    nameVi: 'Đua Xe Hoa Công Chúa',
    icon: '🏎️',
    descriptionVi: 'Đi vào đường đua trống để hóa Công Chúa lái xe hoa hồng qua các cổng pha lê!',
    colorHex: 0xff7eb6,
    princessPlayground: 'royal_kart',
    start: [-35, 126],
    checkpoints: [
      [-20, 132],
      [-35, 144],
      [-21, 155],
      [-36, 161],
    ],
    durationSeconds: 30,
    rewardScore: 260,
  },
  {
    id: 'meadow_makeup',
    regionId: 'candy_highlands',
    nameVi: 'Tiệm Trang Điểm Công Chúa',
    icon: '💄',
    descriptionVi:
      'Bước vào tiệm gương thần ngoài trời để hóa Công Chúa, tô phấn hồng và đội vương miện!',
    colorHex: 0xff70a6,
    princessPlayground: 'makeup',
    actionLabelVi: 'Trang điểm',
    checkpointStyles: ['candy', 'blossom', 'starlight', 'princess'],
    start: [148, -44],
    checkpoints: [
      [164, -46],
      [176, -56],
      [162, -66],
      [148, -58],
    ],
    durationSeconds: 34,
    rewardScore: 240,
  },
  {
    id: 'dress_up',
    regionId: 'blossom_valley',
    nameVi: 'Vườn Thay Quần Áo Công Chúa',
    icon: '👗',
    descriptionVi: 'Đi vào vườn thời trang trống để hóa Công Chúa và xoay vòng thử váy dạ hội mới!',
    colorHex: 0xff85c0,
    princessPlayground: 'dress_up',
    actionLabelVi: 'Thay váy',
    checkpointStyles: ['blossom', 'candy', 'mermaid', 'princess'],
    start: [-156, -44],
    checkpoints: [
      [-172, -46],
      [-182, -58],
      [-168, -68],
      [-154, -60],
    ],
    durationSeconds: 34,
    rewardScore: 250,
  },
  {
    id: 'fashion_runway',
    regionId: 'mushroom_woods',
    nameVi: 'Sàn Diễn Thời Trang Công Chúa',
    icon: '👠',
    descriptionVi:
      'Bước lên thảm hồng giữa bãi cỏ trống để hóa Công Chúa, diện váy vương miện và tạo dáng!',
    colorHex: 0xf497da,
    princessPlayground: 'runway',
    actionLabelVi: 'Tạo dáng',
    checkpointStyles: ['fairy', 'crystal', 'starlight', 'princess'],
    start: [-52, -168],
    checkpoints: [
      [-68, -174],
      [-76, -188],
      [-58, -194],
      [-46, -182],
    ],
    durationSeconds: 34,
    rewardScore: 260,
  },
];

const START_RADIUS = 6.5;
const PRINCESS_PLAYGROUND_START_RADIUS = 7.4;
const ACTION_RADIUS = 5.4;
const ACTION_COOLDOWN_TICKS = 6;
const PLAYGROUND_POSE_TICKS = 36;
const PLAYGROUND_AUTO_DWELL_TICKS = 10;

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
      startRadius:
        (metadata.princessPlayground ? PRINCESS_PLAYGROUND_START_RADIUS : START_RADIUS) *
        radiusScale,
      checkpoints: checkpoints.map((pos) => onMap(pos, metadata.regionId, scale)),
      checkpointRadius: (metadata.actionLabelVi ? ACTION_RADIUS : 4.5) * radiusScale,
      durationTicks: Math.ceil((durationSeconds * 1000) / Math.max(1, config.baseTick)),
    };
    const playable = [site.start, ...site.checkpoints].every(
      (pos) =>
        Math.max(Math.abs(pos.x), Math.abs(pos.z)) < config.worldRadius - 1.5 &&
        getRegionAt(pos, config.worldRadius).id === site.regionId,
    );
    return playable ? [site] : [];
  });
  return { sites, active: null, completedIds: [], autoEntryBlockedId: null };
}

export function getActivePrincessPlaygroundSite(state: GameState): OutdoorActivitySite | null {
  const active = state.outdoorActivities?.active;
  if (!active) return null;
  const site = state.outdoorActivities.sites.find(({ id }) => id === active.siteId);
  return site?.princessPlayground ? site : null;
}

export function isOutdoorPrincessPlayground(state: GameState): boolean {
  return getActivePrincessPlaygroundSite(state) !== null;
}

function unlockWardrobeStyle(wardrobe: RoyalWardrobeState, kind: ShelterKind): RoyalWardrobeState {
  return wardrobe.unlockedKinds.includes(kind)
    ? wardrobe
    : { ...wardrobe, unlockedKinds: [...wardrobe.unlockedKinds, kind] };
}

function finishPlaygroundTransform(
  state: GameState,
  run: OutdoorActivityRun,
  siteId: OutdoorActivityId,
): GameState {
  const nextActivities: OutdoorActivitiesState = {
    ...state.outdoorActivities,
    active: null,
    autoEntryBlockedId: siteId,
  };
  if (run.transformedToPrincess && state.princessStage === 'princess') {
    return {
      ...state,
      outdoorActivities: nextActivities,
      princessStage: 'returning',
      princessTicks: PRINCESS_RETURN_TICKS,
      princessMaxTicks: PRINCESS_RETURN_TICKS,
      princessAltitude: 0.45,
      princessTourShelterId: null,
      princessTourAngle: 0,
    };
  }
  return { ...state, outdoorActivities: nextActivities };
}

function startOutdoorSite(state: GameState, site: OutdoorActivitySite): GameState {
  const activities = state.outdoorActivities;
  const isPlayground = Boolean(site.princessPlayground);
  const transformedToPrincess = isPlayground && (state.princessStage ?? 'snake') !== 'princess';
  let working = state;
  const drafts: EventDraft[] = [];

  if (isPlayground) {
    const defaultStyle: ShelterKind = site.checkpointStyles?.[0] ?? 'princess';
    let wardrobe = unlockWardrobeStyle(working.wardrobe, defaultStyle);
    if (wardrobe.equippedOutfit === null) {
      wardrobe = { ...wardrobe, equippedOutfit: defaultStyle };
    }
    if (wardrobe.equippedMakeup === null) {
      wardrobe = { ...wardrobe, equippedMakeup: defaultStyle };
    }
    working = {
      ...working,
      wardrobe,
      princessStage: 'princess',
      princessTicks: 0,
      princessMaxTicks: PRINCESS_TRANSFORM_TICKS,
      princessAltitude: 0,
      princessTourShelterId: null,
      princessTourAngle: 0,
      isDashing: false,
      sprayActiveTicks: 0,
      butterflyStage: 'caterpillar',
      butterflyTicks: 0,
      butterflyAltitude: 0,
      butterflyLanding: false,
      butterflyHold: false,
    };
    if (transformedToPrincess) {
      drafts.push({
        kind: 'princess_transform',
        cell: site.start,
        messageVi: `👸 Bé bước vào ${site.nameVi} và hóa thành Công Chúa xinh đẹp! ✨`,
      });
    }
  }

  drafts.push({
    kind: 'outdoor_start',
    outdoorActivityId: site.id,
    cell: site.start,
    messageVi: site.descriptionVi,
  });

  const ev = appendEvents(working.events, working.eventSeq, drafts);
  return {
    ...working,
    ...ev,
    outdoorActivities: {
      ...activities,
      autoEntryBlockedId: null,
      active: {
        siteId: site.id,
        nextCheckpointIndex: 0,
        ticksRemaining: site.durationTicks,
        transformedToPrincess,
        dwellTicks: 0,
      },
    },
  };
}

function applyPlaygroundStationStyle(
  state: GameState,
  site: OutdoorActivitySite,
  checkpointIndex: number,
  cell: Vec2,
): { state: GameState; poseKind?: 'makeup' | 'change_outfit' } {
  const styleKind = site.checkpointStyles?.[checkpointIndex];
  const playground = site.princessPlayground;
  if (!styleKind || !playground) return { state };

  const set = CASTLE_ROYAL_SETS[styleKind];
  let wardrobe = unlockWardrobeStyle(state.wardrobe, styleKind);
  let poseKind: 'makeup' | 'change_outfit' | undefined;
  let draft: EventDraft | undefined;

  if (playground === 'makeup') {
    wardrobe = { ...wardrobe, equippedMakeup: styleKind };
    poseKind = 'makeup';
    draft = {
      kind: 'castle_item_equipped',
      cell,
      cosmeticSlot: 'makeup',
      shelterKind: styleKind,
      messageVi: `💄 Trang điểm ${set.makeupNameVi}!`,
    };
  } else if (playground === 'dress_up') {
    wardrobe = { ...wardrobe, equippedOutfit: styleKind };
    poseKind = 'change_outfit';
    draft = {
      kind: 'castle_item_equipped',
      cell,
      cosmeticSlot: 'outfit',
      shelterKind: styleKind,
      messageVi: `👗 Bé thay ${set.outfitNameVi}!`,
    };
  } else if (playground === 'runway') {
    wardrobe = {
      ...wardrobe,
      equippedOutfit: styleKind,
      equippedMakeup: styleKind,
      equippedWeapon: styleKind,
    };
    poseKind = 'change_outfit';
    draft = {
      kind: 'castle_item_equipped',
      cell,
      cosmeticSlot: 'outfit',
      shelterKind: styleKind,
      messageVi: `👠 Trình diễn ${set.outfitNameVi} & ${set.makeupNameVi}!`,
    };
  }

  const nextState = { ...state, wardrobe };
  return {
    state: draft ? emit(nextState, draft) : nextState,
    poseKind,
  };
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
  const run = state.outdoorActivities.active;
  if (run === null) return state;
  return finishPlaygroundTransform(state, run, run.siteId);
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
  const styled = applyPlaygroundStationStyle(state, site, run.nextCheckpointIndex, cell);
  const working = styled.state;
  const next = run.nextCheckpointIndex + 1;
  if (next < site.checkpoints.length) {
    return emit(
      {
        ...working,
        outdoorActivities: {
          ...working.outdoorActivities,
          active: {
            ...run,
            nextCheckpointIndex: next,
            dwellTicks: 0,
            ...(styled.poseKind
              ? { poseKind: styled.poseKind, poseTicks: PLAYGROUND_POSE_TICKS }
              : {}),
          },
        },
      },
      { kind: 'outdoor_progress', outdoorActivityId: site.id, cell },
    );
  }

  const { completedIds } = working.outdoorActivities;
  const firstCompletion = !completedIds.includes(site.id);
  const points = firstCompletion ? site.rewardScore : 0;
  const reward = emit(working, {
    kind: 'outdoor_complete',
    outdoorActivityId: site.id,
    cell,
    points,
    messageVi: firstCompletion
      ? `Hoàn thành ${site.nameVi}! +${points} điểm.`
      : `Lại về đích ở ${site.nameVi}!`,
  });
  const finished = finishPlaygroundTransform(reward, run, site.id);
  return {
    ...finished,
    ...applyXpAndScore({
      score: working.score,
      best: working.best,
      level: working.level,
      xp: working.xp,
      gainXp: firstCompletion ? 4 : 0,
      points,
      cell,
      events: finished.events,
      eventSeq: finished.eventSeq,
    }),
    outdoorActivities: {
      ...finished.outdoorActivities,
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
    return startOutdoorSite(state, site);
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
  const head = state.snake[0];
  const run = state.outdoorActivities.active;
  if (run === null) {
    if (!head || state.phase !== 'playing' || state.castleInterior !== null) return state;
    const blockedId = state.outdoorActivities.autoEntryBlockedId ?? null;
    let working = state;
    if (blockedId !== null) {
      const blockedSite = working.outdoorActivities.sites.find(({ id }) => id === blockedId);
      if (
        !blockedSite ||
        distanceSq(head, blockedSite.start) > (blockedSite.startRadius + 1.2) ** 2
      ) {
        working = {
          ...working,
          outdoorActivities: { ...working.outdoorActivities, autoEntryBlockedId: null },
        };
      }
    }
    if (working.starTrails.active !== null) return working;
    const currentBlocked = working.outdoorActivities.autoEntryBlockedId ?? null;
    const autoSite = working.outdoorActivities.sites.find(
      (site) =>
        site.princessPlayground !== undefined &&
        site.id !== currentBlocked &&
        distancePointToSegment(site.start, previousHead ?? head, head) <= site.startRadius * 0.92,
    );
    return autoSite ? startOutdoorSite(working, autoSite) : working;
  }
  if (state.castleInterior !== null || state.phase === 'gameover')
    return cancelOutdoorActivity(state);
  if (state.phase !== 'playing') return state;

  const site = state.outdoorActivities.sites.find(({ id }) => id === run.siteId);
  const checkpoint = site?.checkpoints[run.nextCheckpointIndex];
  if (!site || !checkpoint || !head) return cancelOutdoorActivity(state);

  const inStationRadius = distanceSq(head, checkpoint) <= site.checkpointRadius ** 2;
  const dwellTicks = inStationRadius ? (run.dwellTicks ?? 0) + 1 : 0;
  const poseTicks = Math.max(0, (run.poseTicks ?? 0) - 1);
  const nextRun: OutdoorActivityRun = {
    ...run,
    ticksRemaining: run.ticksRemaining - 1,
    dwellTicks,
    ...(poseTicks > 0 && run.poseKind ? { poseKind: run.poseKind, poseTicks } : { poseTicks: 0 }),
  };
  const reachesTarget =
    (!site.actionLabelVi &&
      distancePointToSegment(checkpoint, previousHead ?? head, head) <= site.checkpointRadius) ||
    (Boolean(site.princessPlayground) &&
      Boolean(site.actionLabelVi) &&
      dwellTicks >= PLAYGROUND_AUTO_DWELL_TICKS);
  if (
    reachesTarget &&
    (nextRun.ticksRemaining > 0 || run.nextCheckpointIndex === site.checkpoints.length - 1)
  ) {
    const baseState = site.actionLabelVi
      ? emit(state, { kind: 'outdoor_action', outdoorActivityId: site.id, cell: checkpoint })
      : state;
    return advance(baseState, site, nextRun, checkpoint);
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
    case 'chicken_kart':
      return 1.18;
    case 'royal_kart':
      return 1.22;
    case 'surf':
      return 1.32;
    case 'swim':
      return state.elapsedTicks - (run.lastActionTick ?? -Infinity) < 8 ? 1.14 : 0.77;
    case 'candy':
      return 1.16;
    default:
      return site.actionLabelVi && distanceSq(head, target) <= (site.checkpointRadius * 1.7) ** 2
        ? site.princessPlayground
          ? 0.74
          : 0.61
        : 1;
  }
}
