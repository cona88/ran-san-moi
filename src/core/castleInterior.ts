/**
 * "Thế Giới Nội Thất Lâu Đài Xa Hoa" — Interactive Castle Interior World & Royal Wardrobe.
 *
 * Pure, deterministic, zero-RNG palace hall exploration, signature royal luxury sets
 * (outfits, makeup & crowns, signature weapons), pedestal auto-try-on, and exit portal.
 */
import { computeLeaderboard } from './bots';
import {
  CASTLE_OUTFIT_COLLECTIONS,
  CASTLE_OUTFIT_SILHOUETTES,
  CASTLE_OUTFITS_PER_PALACE,
  getCastleOutfitSpec,
  getCastleOutfits,
  getEquippedOutfitSpec,
  normalizeOutfitVariant,
} from './castleOutfits';
import { getCastleTreasure } from './castleTreasures';
import { buildStraightSpine, targetPlayerLength } from './movement';
import { appendEvents, applyXpAndScore, type EventDraft } from './quests';
import { getShelterEntrance, PRINCESS_PALACE_SHELTER_ID } from './shelter';
import { angleDiff, angleToDirection, clamp, normalizeAngle } from './systems/arena';
import type {
  CastleActivityState,
  CastleCosmeticSlot,
  CastleInteractionKind,
  CastleInteriorState,
  CastleInteriorZone,
  CastleRoyalSet,
  GameState,
  RoyalWardrobeState,
  ShelterHouse,
  ShelterKind,
  Vec2,
} from './types';

export const CASTLE_FIRST_VISIT_SCORE = 150;
export const CASTLE_FIRST_VISIT_XP = 10;
export const INTERIOR_WALK_SPEED = 0.42;
export const INTERIOR_DASH_SPEED = 0.72;
export const INTERIOR_TURN_RATE = 0.24;
export const PEDESTAL_AUTO_EQUIP_RADIUS = 2.8;
export const EXIT_GATE_RADIUS = 2.6;
export const FURNITURE_ZONE_RADIUS = 4.2;
export const ACTIVITY_ZONE_RADIUS = 3.0;

export const INTERIOR_BOUNDS = { halfW: 20, halfD: 23 } as const;

export const SIGNATURE_PALACE_KINDS: readonly ShelterKind[] = [
  'castle',
  'fairy',
  'mermaid',
  'candy',
  'blossom',
  'crystal',
  'starlight',
  'mushroom',
  'princess',
] as const;

export const SIGNATURE_PALACE_SHELTER_IDS: readonly string[] = [
  'shelter-castle-center',
  'shelter-fairy-palace',
  'shelter-mermaid-sw',
  'shelter-candy-ne',
  'shelter-blossom-nw',
  'shelter-crystal-east',
  'shelter-starlight-se',
  'shelter-mushroom-north',
  PRINCESS_PALACE_SHELTER_ID,
] as const;

export interface PrincessPalaceGuest {
  readonly id: string;
  readonly nameVi: string;
  readonly styleKind: ShelterKind;
  readonly pos: Vec2;
}

export const PRINCESS_PALACE_GUESTS = [
  { id: 'ruby', nameVi: 'Công chúa Hồng Ngọc', styleKind: 'princess', pos: { x: -4.1, z: 12.6 } },
  {
    id: 'starlight',
    nameVi: 'Công chúa Ánh Sao',
    styleKind: 'starlight',
    pos: { x: 4.1, z: 12.6 },
  },
  { id: 'pearl', nameVi: 'Công chúa Ngọc Trai', styleKind: 'mermaid', pos: { x: -6.7, z: 4.5 } },
  { id: 'blossom', nameVi: 'Công chúa Hoa Đào', styleKind: 'blossom', pos: { x: 6.7, z: 4.5 } },
  { id: 'frost', nameVi: 'Công chúa Tuyết Lam', styleKind: 'crystal', pos: { x: -6.2, z: -4.4 } },
  { id: 'emerald', nameVi: 'Công chúa Lục Bảo', styleKind: 'mushroom', pos: { x: 6.2, z: -4.4 } },
] as const satisfies readonly PrincessPalaceGuest[];

export const INTERIOR_SPOTS = {
  exitGate: { x: 0, z: 21.5 },
  outfitPedestal: { x: -9, z: -12.5 },
  makeupPedestal: { x: 0, z: -11 },
  weaponPedestal: { x: 9, z: -12.5 },
  throne: { x: 0, z: -19.5 },
  vanity: { x: -13.5, z: -5.5 },
  banquet: { x: 13.5, z: -5.5 },
  wardrobe: { x: -15.4, z: 3 },
  harp: { x: -13, z: 10.6 },
  chest: { x: 12.8, z: 11.2 },
  swing: { x: 15.6, z: 3 },
  spellbook: { x: -6.8, z: 9.8 },
  crystalBall: { x: 7.4, z: 10 },
  flowers: { x: -9.1, z: 15.2 },
  lantern: { x: 8.6, z: 15.2 },
} as const;

export const FAIRY_GUIDE_NAME_VI = 'Tiên Ánh Mai';
export const MERMAID_HOST_POSITION: Vec2 = { x: -3, z: -5 };
export const MERMAID_HOST_NAME_VI = 'Nàng Tiên Cá Ngọc Trai';
export const MERMAID_STORY_VI = [
  'Chào bé, mình là Ngọc Trai! Vịnh Tiên Cá Ngọc Bích là nhà của mình. Cung điện này được xây từ những vỏ sò khổng lồ.',
  'Mỗi tối mình thắp đèn vỏ sò để đàn cá con tìm đường về rạn san hô. Ra vịnh, bé thử tìm những chiếc đèn trên lối vào cung điện nhé!',
] as const;
export const FAIRY_TOUR_WELCOME = { x: -4.5, z: 12.55 } as const;
export const FAIRY_TOUR_STOPS: readonly Vec2[] = [
  { x: 0, z: 11 },
  { x: -3.5, z: 8 },
  { x: -8, z: 6 },
  { x: -13.4, z: 4 },
];
export const FAIRY_TOUR_ARRIVAL = { x: -11, z: 2 } as const;
const FAIRY_GUIDE_RADIUS = 6;
const FAIRY_TOUR_SPEED = 0.29;
const PRINCESS_GUEST_RADIUS = 2.8;
const MERMAID_HOST_RADIUS = 5.5;

export function canTalkToFairyGuide(interior: CastleInteriorState): boolean {
  return (
    interior.shelterKind === 'fairy' &&
    interior.nearZone === null &&
    Math.hypot(interior.pos.x - FAIRY_TOUR_WELCOME.x, interior.pos.z - FAIRY_TOUR_WELCOME.z) <=
      FAIRY_GUIDE_RADIUS
  );
}

export function canTalkToMermaidHost(interior: CastleInteriorState): boolean {
  return (
    interior.shelterKind === 'mermaid' &&
    interior.nearZone === null &&
    Math.hypot(
      interior.pos.x - MERMAID_HOST_POSITION.x,
      interior.pos.z - MERMAID_HOST_POSITION.z,
    ) <= MERMAID_HOST_RADIUS
  );
}

export function findNearbyPrincessGuest(
  interior: CastleInteriorState | null,
): PrincessPalaceGuest | null {
  if (interior?.shelterKind !== 'princess' || interior.nearZone !== null) return null;
  return (
    PRINCESS_PALACE_GUESTS.find(
      (guest) =>
        Math.hypot(interior.pos.x - guest.pos.x, interior.pos.z - guest.pos.z) <=
        PRINCESS_GUEST_RADIUS,
    ) ?? null
  );
}

export interface CastleActivitySpec {
  readonly kind: CastleInteractionKind;
  readonly zone: CastleInteriorZone;
  readonly anchor: Vec2;
  readonly facing: number;
  /** Performance ticks after approach; `0` = hold pose until she walks away or interacts again. */
  readonly durationTicks: number;
  /** Performance tick when reward / cosmetic / heart effect fires. */
  readonly effectTick: number;
  readonly points: number;
  readonly emoji: string;
  readonly labelVi: string;
  readonly busyVi: string;
  readonly startMessageVi: string;
  readonly completeMessageVi: string;
}

export const CASTLE_ACTIVITY_KINDS: readonly CastleInteractionKind[] = [
  'sit_throne',
  'makeup',
  'change_outfit',
  'eat_cake',
  'play_harp',
  'open_chest',
  'swing',
  'read_spellbook',
  'gaze_crystal',
  'water_flowers',
  'release_lantern',
] as const;

export const CASTLE_ZONE_ACTIVITY: Partial<Record<CastleInteriorZone, CastleInteractionKind>> = {
  throne: 'sit_throne',
  vanity: 'makeup',
  wardrobe: 'change_outfit',
  banquet: 'eat_cake',
  harp: 'play_harp',
  chest: 'open_chest',
  swing: 'swing',
  spellbook: 'read_spellbook',
  crystal_ball: 'gaze_crystal',
  flowers: 'water_flowers',
  lantern: 'release_lantern',
};

export const CASTLE_ACTIVITIES: Readonly<Record<CastleInteractionKind, CastleActivitySpec>> = {
  sit_throne: {
    kind: 'sit_throne',
    zone: 'throne',
    anchor: { x: 0, z: -19.6 },
    facing: Math.PI / 2,
    durationTicks: 0,
    effectTick: 20,
    points: 40,
    emoji: '👑',
    labelVi: 'Ngồi Ngai Vàng',
    busyVi: 'Đang ngồi ngai vàng',
    startMessageVi: '👑 Bé ngồi lên Ngai Vàng Hoàng Gia!',
    completeMessageVi: '👑 Bé là Nữ Hoàng nhỏ xinh nhất vương quốc!',
  },
  makeup: {
    kind: 'makeup',
    zone: 'vanity',
    anchor: { x: -12.1, z: -3.7 },
    facing: Math.PI / 2 + 0.35,
    durationTicks: 70,
    effectTick: 56,
    points: 40,
    emoji: '💄',
    labelVi: 'Trang Điểm',
    busyVi: 'Đang trang điểm',
    startMessageVi: '💄 Bé ngồi trước Gương Thần trang điểm…',
    completeMessageVi: '💄 Trang điểm xong rồi — xinh lung linh!',
  },
  change_outfit: {
    kind: 'change_outfit',
    zone: 'wardrobe',
    anchor: { x: -15, z: 3 },
    facing: Math.PI / 2,
    durationTicks: 54,
    effectTick: 26,
    points: 40,
    emoji: '👗',
    labelVi: 'Thay Váy Mới',
    busyVi: 'Đang thay váy',
    startMessageVi: '👗 Bé mở Tủ Quần Áo Thần Kỳ…',
    completeMessageVi: '👗 Váy mới thật lộng lẫy!',
  },
  eat_cake: {
    kind: 'eat_cake',
    zone: 'banquet',
    anchor: { x: 13.5, z: -11.5 },
    facing: Math.PI / 2,
    durationTicks: 140,
    effectTick: 130,
    points: 60,
    emoji: '🎂',
    labelVi: 'Ăn Bánh Sinh Nhật',
    busyVi: 'Tiệc sinh nhật',
    startMessageVi: '🎂 Tiệc sinh nhật bắt đầu! Cùng hát mừng sinh nhật nào!',
    completeMessageVi: '🎂 Chúc mừng sinh nhật {name}! Bánh ngon quá — đầy tim rồi! 💖',
  },
  play_harp: {
    kind: 'play_harp',
    zone: 'harp',
    anchor: { x: -11.6, z: 10.0 },
    facing: Math.PI / 2 + 0.8,
    durationTicks: 90,
    effectTick: 86,
    points: 40,
    emoji: '🎵',
    labelVi: 'Đánh Đàn Hạc',
    busyVi: 'Đang đánh đàn',
    startMessageVi: '🎵 Bé ngồi đánh Đàn Hạc Vàng…',
    completeMessageVi: '🎵 Bản nhạc thật du dương!',
  },
  open_chest: {
    kind: 'open_chest',
    zone: 'chest',
    anchor: { x: 11.6, z: 11.8 },
    facing: -0.32,
    durationTicks: 56,
    effectTick: 24,
    points: 120,
    emoji: '💎',
    labelVi: 'Mở Rương Báu',
    busyVi: 'Đang mở rương',
    startMessageVi: '💎 Bé mở Rương Báu Hoàng Gia…',
    completeMessageVi: '💎 Rương báu đầy châu báu lấp lánh!',
  },
  swing: {
    kind: 'swing',
    zone: 'swing',
    anchor: { x: 15.6, z: 3 },
    facing: Math.PI / 2,
    durationTicks: 0,
    effectTick: 30,
    points: 30,
    emoji: '🌸',
    labelVi: 'Chơi Xích Đu',
    busyVi: 'Đang chơi xích đu',
    startMessageVi: '🌸 Bé ngồi Xích Đu Hoa đung đưa!',
    completeMessageVi: '🌸 Đu cao thật vui!',
  },
  read_spellbook: {
    kind: 'read_spellbook',
    zone: 'spellbook',
    anchor: { x: INTERIOR_SPOTS.spellbook.x + 2.2, z: INTERIOR_SPOTS.spellbook.z },
    facing: Math.PI,
    durationTicks: 72,
    effectTick: 64,
    points: 35,
    emoji: '📖',
    labelVi: 'Đọc Sách Phép',
    busyVi: 'Đang đọc sách phép',
    startMessageVi: '📖 Bé mở cuốn sách phép…',
    completeMessageVi: '📖 Trang sách vừa thả những chữ phép lấp lánh!',
  },
  gaze_crystal: {
    kind: 'gaze_crystal',
    zone: 'crystal_ball',
    anchor: { x: INTERIOR_SPOTS.crystalBall.x - 2.2, z: INTERIOR_SPOTS.crystalBall.z },
    facing: 0,
    durationTicks: 72,
    effectTick: 64,
    points: 35,
    emoji: '🔮',
    labelVi: 'Ngắm Quả Cầu Pha Lê',
    busyVi: 'Đang ngắm quả cầu pha lê',
    startMessageVi: '🔮 Bé đặt tay gần quả cầu pha lê…',
    completeMessageVi: '🔮 Những vì sao đã thức dậy trong quả cầu!',
  },
  water_flowers: {
    kind: 'water_flowers',
    zone: 'flowers',
    anchor: { x: INTERIOR_SPOTS.flowers.x + 2.2, z: INTERIOR_SPOTS.flowers.z },
    facing: Math.PI,
    durationTicks: 76,
    effectTick: 68,
    points: 35,
    emoji: '🌷',
    labelVi: 'Tưới Hoa',
    busyVi: 'Đang tưới hoa',
    startMessageVi: '🌷 Bé tưới nước cho những nụ hoa…',
    completeMessageVi: '🌷 Những nụ hoa đã nở rồi!',
  },
  release_lantern: {
    kind: 'release_lantern',
    zone: 'lantern',
    anchor: { x: INTERIOR_SPOTS.lantern.x - 2.2, z: INTERIOR_SPOTS.lantern.z },
    facing: 0,
    durationTicks: 82,
    effectTick: 74,
    points: 35,
    emoji: '🏮',
    labelVi: 'Thả Đèn Lồng',
    busyVi: 'Đang thả đèn lồng',
    startMessageVi: '🏮 Bé nâng chiếc đèn lồng…',
    completeMessageVi: '🏮 Đèn lồng mang điều ước của bé bay lên cao!',
  },
};

export const CASTLE_ROYAL_SETS: Readonly<Record<ShelterKind, CastleRoyalSet>> = {
  castle: {
    kind: 'castle',
    themeTitleVi: '🏰 Hoàng Cung Ánh Vàng Hoàng Gia',
    interiorSubtitleVi: 'Đại Sảnh Đèn Chùm Pha Lê • Ngai Vàng Hồng Ngọc & Bàn Tiệc Hoàng Tộc',
    outfitNameVi: 'Đầm Hoàng Hậu Ánh Vàng',
    outfitEmoji: '👗',
    gownPrimaryHex: 0xe63963,
    gownSecondaryHex: 0xffd166,
    gownGoldHex: 0xffe066,
    makeupNameVi: 'Trang Điểm Kim Cương Đỏ & Vương Miện Vàng',
    makeupEmoji: '👑',
    hairHex: 0xf7c948,
    hairHighlightHex: 0xfff3b0,
    irisHex: 0xd90429,
    blushHex: 0xff758f,
    lipHex: 0xe63946,
    crownHex: 0xffd700,
    crownGemHex: 0xff2a55,
    weaponKind: 'royal_sword',
    weaponNameVi: 'Thánh Kiếm Ánh Sao',
    weaponEmoji: '⚔️',
    weaponPrimaryHex: 0xffd700,
    weaponAccentHex: 0xff4d6d,
  },
  fairy: {
    kind: 'fairy',
    themeTitleVi: '🧚‍♀️ Cung Điện Nữ Hoàng Tiên',
    interiorSubtitleVi: 'Vườn Tiên • Suối Cầu Vồng • Tủ Váy Hoa',
    outfitNameVi: 'Váy Nữ Hoàng Tiên Cầu Vồng',
    outfitEmoji: '🧚‍♀️',
    gownPrimaryHex: 0xff9cf5,
    gownSecondaryHex: 0xc8a2ff,
    gownGoldHex: 0xffe680,
    makeupNameVi: 'Nhũ Tiên Lấp Lánh & Vương Miện Hoa Tiên',
    makeupEmoji: '👑',
    hairHex: 0xffb3ec,
    hairHighlightHex: 0xfff5d6,
    irisHex: 0xd946ef,
    blushHex: 0xff85c0,
    lipHex: 0xf43f8e,
    crownHex: 0xffe066,
    crownGemHex: 0xff7ae6,
    weaponKind: 'fairy_queen_wand',
    weaponNameVi: 'Quyền Trượng Nữ Hoàng Tiên',
    weaponEmoji: '🪄',
    weaponPrimaryHex: 0xff9cf5,
    weaponAccentHex: 0xffe066,
  },
  mermaid: {
    kind: 'mermaid',
    themeTitleVi: '🧜‍♀️ Cung Điện Ngọc Trai Đại Dương',
    interiorSubtitleVi: 'Ngai Vỏ Sò Khổng Lồ • Đàn Cá & Sứa Phát Sáng Bơi Lội Lung Linh',
    outfitNameVi: 'Váy Ngọc Trai Tiên Cá',
    outfitEmoji: '🧜‍♀️',
    gownPrimaryHex: 0x38f6ff,
    gownSecondaryHex: 0xb388ff,
    gownGoldHex: 0x9efaff,
    makeupNameVi: 'Nhũ Mắt Đại Dương & Vương Miện Vỏ Sò',
    makeupEmoji: '🐚',
    hairHex: 0x48cae4,
    hairHighlightHex: 0xcaf0f8,
    irisHex: 0x00b4d8,
    blushHex: 0xff8fab,
    lipHex: 0xff5d8f,
    crownHex: 0x90e0ef,
    crownGemHex: 0xff80cc,
    weaponKind: 'ocean_trident',
    weaponNameVi: 'Đinh Ba Hải Vương Pha Lê',
    weaponEmoji: '🔱',
    weaponPrimaryHex: 0x00e5ff,
    weaponAccentHex: 0xff80cc,
  },
  candy: {
    kind: 'candy',
    themeTitleVi: '🍭 Lâu Đài Kẹo Ngọt Cầu Vồng',
    interiorSubtitleVi: 'Cột Kẹo Bạc Hà • Vòng Quay Bánh Macaron & Đài Phun Sô-Cô-La',
    outfitNameVi: 'Váy Kem Dâu Macaron',
    outfitEmoji: '🧁',
    gownPrimaryHex: 0xff75c3,
    gownSecondaryHex: 0x7ef8d8,
    gownGoldHex: 0xffe066,
    makeupNameVi: 'Má Hồng Kẹo Bông & Vương Miện Kẹo Ngọt',
    makeupEmoji: '🍬',
    hairHex: 0xff85c0,
    hairHighlightHex: 0xffe5f1,
    irisHex: 0xff477e,
    blushHex: 0xff70a6,
    lipHex: 0xff4d8d,
    crownHex: 0xff9ebb,
    crownGemHex: 0x7ef8ff,
    weaponKind: 'candy_scepter',
    weaponNameVi: 'Quyền Trượng Kẹo Mút Cầu Vồng',
    weaponEmoji: '🍭',
    weaponPrimaryHex: 0xff69b4,
    weaponAccentHex: 0x7ef8ff,
  },
  blossom: {
    kind: 'blossom',
    themeTitleVi: '🌸 Cung Điện Hoa Anh Đào Mùa Xuân',
    interiorSubtitleVi: 'Vườn Anh Đào Nở Rộ Trong Điện • Hồ Sen Ngọc & Cánh Hoa Bay',
    outfitNameVi: 'Áo Hoa Anh Đào Mùa Xuân',
    outfitEmoji: '🌸',
    gownPrimaryHex: 0xff9ec7,
    gownSecondaryHex: 0xffe3f1,
    gownGoldHex: 0xffd166,
    makeupNameVi: 'Phấn Hoa Anh Đào & Vòng Hoa Tiên Bướm',
    makeupEmoji: '🌺',
    hairHex: 0xffb3c6,
    hairHighlightHex: 0xfff0f5,
    irisHex: 0xe05780,
    blushHex: 0xff8fab,
    lipHex: 0xf25c78,
    crownHex: 0xffc2d1,
    crownGemHex: 0xffe066,
    weaponKind: 'sakura_staff',
    weaponNameVi: 'Trượng Hoa Anh Đào Nở Rộ',
    weaponEmoji: '🪄',
    weaponPrimaryHex: 0xff85c0,
    weaponAccentHex: 0xfff3b0,
  },
  crystal: {
    kind: 'crystal',
    themeTitleVi: '💎 Thánh Điện Nữ Hoàng Băng Pha Lê',
    interiorSubtitleVi: 'Cột Kim Cương Lấp Lánh • Sàn Gương Lam Ngọc & Đàn Hạc Băng Tinh',
    outfitNameVi: 'Lễ Phục Nữ Hoàng Băng Giá',
    outfitEmoji: '❄️',
    gownPrimaryHex: 0x72efdd,
    gownSecondaryHex: 0xdffcff,
    gownGoldHex: 0xb8f9ff,
    makeupNameVi: 'Nhũ Băng Tuyết & Vương Miện Bông Tuyết',
    makeupEmoji: '💎',
    hairHex: 0xcaf0f8,
    hairHighlightHex: 0xffffff,
    irisHex: 0x00bbf9,
    blushHex: 0xff99c8,
    lipHex: 0xe0569c,
    crownHex: 0xade8f4,
    crownGemHex: 0xffffff,
    weaponKind: 'crystal_bow',
    weaponNameVi: 'Cung Tên Băng Tinh Pha Lê',
    weaponEmoji: '🏹',
    weaponPrimaryHex: 0x56cfe1,
    weaponAccentHex: 0xffffff,
  },
  starlight: {
    kind: 'starlight',
    themeTitleVi: '⭐ Cung Điện Tinh Vân Ánh Sao',
    interiorSubtitleVi: 'Sàn Ngân Hà Đêm Huyền Diệu • Cột Hoàng Đạo & Mô Hình Tinh Cầu Vàng',
    outfitNameVi: 'Váy Dạ Hội Tinh Vân Tím',
    outfitEmoji: '🌌',
    gownPrimaryHex: 0x9d4edd,
    gownSecondaryHex: 0x5a189a,
    gownGoldHex: 0xffe066,
    makeupNameVi: 'Nhũ Sao Đêm & Vương Miện Trăng Khuyết',
    makeupEmoji: '🌙',
    hairHex: 0xc77dff,
    hairHighlightHex: 0xf3d9fa,
    irisHex: 0x7b2cbf,
    blushHex: 0xff85c0,
    lipHex: 0xd63384,
    crownHex: 0xffe066,
    crownGemHex: 0xc77dff,
    weaponKind: 'starlight_wand',
    weaponNameVi: 'Quyền Trượng Trăng Sao Ngân Hà',
    weaponEmoji: '🌟',
    weaponPrimaryHex: 0xc77dff,
    weaponAccentHex: 0xffe066,
  },
  mushroom: {
    kind: 'mushroom',
    themeTitleVi: '🍄 Cung Điện Tinh Linh Rừng Ngọc',
    interiorSubtitleVi: 'Cột Nấm Phát Quang Khổng Lồ • Đèn Đom Đóm & Suối Sương Mai',
    outfitNameVi: 'Váy Tinh Linh Ngọc Lục Bảo',
    outfitEmoji: '🧚‍♀️',
    gownPrimaryHex: 0x52b788,
    gownSecondaryHex: 0x95d5b2,
    gownGoldHex: 0xffd166,
    makeupNameVi: 'Phấn Tiên Rừng Xanh & Vương Miện Ngọc Rừng',
    makeupEmoji: '🍃',
    hairHex: 0xe9c46a,
    hairHighlightHex: 0xfefae0,
    irisHex: 0x2d6a4f,
    blushHex: 0xff8fab,
    lipHex: 0xe76f51,
    crownHex: 0xffd166,
    crownGemHex: 0x52b788,
    weaponKind: 'pixie_wand',
    weaponNameVi: 'Đũa Thần Bụi Tiên Cổ Thụ',
    weaponEmoji: '✨',
    weaponPrimaryHex: 0x7be856,
    weaponAccentHex: 0xffe066,
  },
  princess: {
    kind: 'princess',
    themeTitleVi: '👑 Cung Điện Công Chúa',
    interiorSubtitleVi: 'Sảnh Dạ Hội • Sáu Công Chúa & Tủ Váy Hoàng Gia',
    outfitNameVi: 'Váy Dạ Hội Hồng Ngọc',
    outfitEmoji: '👗',
    gownPrimaryHex: 0xc72c69,
    gownSecondaryHex: 0xf7a8c4,
    gownGoldHex: 0xffde9e,
    makeupNameVi: 'Phấn Hoa Hồng & Vương Miện Hồng Ngọc',
    makeupEmoji: '👑',
    hairHex: 0x642c3e,
    hairHighlightHex: 0xbc6e7d,
    irisHex: 0x994162,
    blushHex: 0xe77a9f,
    lipHex: 0xb93d63,
    crownHex: 0xffde9e,
    crownGemHex: 0xdf4b79,
    weaponKind: 'starlight_wand',
    weaponNameVi: 'Quyền Trượng Hồng Ngọc',
    weaponEmoji: '🪄',
    weaponPrimaryHex: 0xe65f8f,
    weaponAccentHex: 0xffde9e,
  },
};

/** Create an empty initial Royal Wardrobe state. */
export function createInitialWardrobe(): RoyalWardrobeState {
  return {
    equippedOutfit: null,
    equippedMakeup: null,
    equippedWeapon: null,
    unlockedKinds: [],
    visitedInteriorIds: [],
    collectedTreasureShelterIds: [],
  };
}

const INTERIOR_STATIONS = [
  ['outfit', INTERIOR_SPOTS.outfitPedestal, PEDESTAL_AUTO_EQUIP_RADIUS],
  ['makeup', INTERIOR_SPOTS.makeupPedestal, PEDESTAL_AUTO_EQUIP_RADIUS],
  ['weapon', INTERIOR_SPOTS.weaponPedestal, PEDESTAL_AUTO_EQUIP_RADIUS],
  ['exit', INTERIOR_SPOTS.exitGate, EXIT_GATE_RADIUS],
  ['throne', INTERIOR_SPOTS.throne, FURNITURE_ZONE_RADIUS],
  ['vanity', INTERIOR_SPOTS.vanity, FURNITURE_ZONE_RADIUS],
  ['banquet', INTERIOR_SPOTS.banquet, FURNITURE_ZONE_RADIUS],
  ['banquet', CASTLE_ACTIVITIES.eat_cake.anchor, ACTIVITY_ZONE_RADIUS],
  ['wardrobe', INTERIOR_SPOTS.wardrobe, ACTIVITY_ZONE_RADIUS],
  ['harp', INTERIOR_SPOTS.harp, ACTIVITY_ZONE_RADIUS],
  ['chest', INTERIOR_SPOTS.chest, ACTIVITY_ZONE_RADIUS],
  ['swing', INTERIOR_SPOTS.swing, ACTIVITY_ZONE_RADIUS],
  ['spellbook', INTERIOR_SPOTS.spellbook, ACTIVITY_ZONE_RADIUS],
  ['crystal_ball', INTERIOR_SPOTS.crystalBall, ACTIVITY_ZONE_RADIUS],
  ['flowers', INTERIOR_SPOTS.flowers, ACTIVITY_ZONE_RADIUS],
  ['lantern', INTERIOR_SPOTS.lantern, ACTIVITY_ZONE_RADIUS],
] as const satisfies readonly (readonly [CastleInteriorZone, Vec2, number])[];

/** Determine which interactive palace pedestal, furnishing, or portal `pos` is standing near. */
export function detectInteriorZone(pos: Vec2): CastleInteriorZone | null {
  for (const [zone, spot, radius] of INTERIOR_STATIONS) {
    if (Math.hypot(pos.x - spot.x, pos.z - spot.z) <= radius) return zone;
  }
  return null;
}

export interface EnterCastleOptions {
  readonly nearestAnywhere?: boolean;
  readonly preserveEvents?: boolean;
  readonly autoAdvanceVisited?: boolean;
}

/** Find the signature shelter ID of the next/previous distinct `ShelterKind` theme. */
export function getAdjacentSignatureShelterId(
  shelters: readonly ShelterHouse[],
  currentKind: ShelterKind,
  delta: -1 | 1,
): string | null {
  if (shelters.length === 0) return null;
  const curIdx = SIGNATURE_PALACE_KINDS.indexOf(currentKind);
  const startIdx = curIdx >= 0 ? curIdx : 0;
  for (let step = 1; step <= SIGNATURE_PALACE_KINDS.length; step++) {
    const idx =
      (startIdx + delta * step + SIGNATURE_PALACE_KINDS.length * 2) % SIGNATURE_PALACE_KINDS.length;
    const targetId = SIGNATURE_PALACE_SHELTER_IDS[idx];
    const targetKind = SIGNATURE_PALACE_KINDS[idx];
    const match =
      (targetId ? shelters.find((s) => s.id === targetId) : undefined) ??
      shelters.find((s) => s.kind === targetKind);
    if (match) return match.id;
  }
  return shelters[0]?.id ?? null;
}

function findNextSignatureShelter(state: GameState, currentNearest: ShelterHouse): ShelterHouse {
  const visited = state.wardrobe?.visitedInteriorIds ?? [];
  for (let i = 0; i < SIGNATURE_PALACE_SHELTER_IDS.length; i++) {
    const id = SIGNATURE_PALACE_SHELTER_IDS[i]!;
    if (!visited.includes(id)) {
      const candidate = state.shelters.find((s) => s.id === id);
      if (candidate) return candidate;
    }
  }
  const nextId = getAdjacentSignatureShelterId(state.shelters, currentNearest.kind, 1);
  return (nextId ? state.shelters.find((s) => s.id === nextId) : undefined) ?? currentNearest;
}

function resolveTargetShelter(
  state: GameState,
  shelterId?: string,
  nearestAnywhere = false,
  autoAdvanceVisited = false,
): ShelterHouse | null {
  if (shelterId !== undefined) {
    return state.shelters.find((s) => s.id === shelterId) ?? null;
  }
  let nearest: ShelterHouse | null = null;
  if (state.inShelter && state.currentShelterId !== null) {
    nearest = state.shelters.find((s) => s.id === state.currentShelterId) ?? null;
  }
  if (!nearest) {
    const head = state.snake[0];
    if (!head) {
      nearest = nearestAnywhere ? (state.shelters[0] ?? null) : null;
    } else {
      let bestDist = Infinity;
      for (let i = 0; i < state.shelters.length; i++) {
        const s = state.shelters[i]!;
        const d = Math.hypot(head.x - s.x, head.z - s.z);
        if ((nearestAnywhere || d <= s.radius + 3) && d < bestDist) {
          bestDist = d;
          nearest = s;
        }
      }
    }
  }
  if (autoAdvanceVisited && nearest) {
    const visited = state.wardrobe?.visitedInteriorIds ?? [];
    const lastVisitedId = visited.length > 0 ? visited[visited.length - 1] : null;
    if (visited.includes(nearest.id) && nearest.id === lastVisitedId) {
      return findNextSignatureShelter(state, nearest);
    }
  }
  return nearest;
}

function itemLabelForSlot(slot: CastleCosmeticSlot, set: CastleRoyalSet, variant = 0): string {
  switch (slot) {
    case 'outfit': {
      const outfit = getCastleOutfitSpec(set.kind, variant);
      return `${outfit.emoji} ${outfit.nameVi}`;
    }
    case 'makeup':
      return `${set.makeupEmoji} ${set.makeupNameVi}`;
    case 'weapon':
      return `${set.weaponEmoji} ${set.weaponNameVi}`;
  }
}

function setWardrobeSlot(
  wardrobe: RoyalWardrobeState,
  slot: CastleCosmeticSlot,
  kind: ShelterKind | null,
  variant = 0,
): RoyalWardrobeState {
  switch (slot) {
    case 'outfit':
      if (kind === null) {
        const next: RoyalWardrobeState & { equippedOutfitVariant?: number } = {
          ...wardrobe,
          equippedOutfit: null,
        };
        delete next.equippedOutfitVariant;
        return next;
      }
      return {
        ...wardrobe,
        equippedOutfit: kind,
        equippedOutfitVariant: normalizeOutfitVariant(kind, variant),
      };
    case 'makeup':
      return { ...wardrobe, equippedMakeup: kind };
    case 'weapon':
      return { ...wardrobe, equippedWeapon: kind };
  }
}

export {
  CASTLE_OUTFIT_COLLECTIONS,
  CASTLE_OUTFIT_SILHOUETTES,
  CASTLE_OUTFITS_PER_PALACE,
  getCastleOutfitSpec,
  getCastleOutfits,
  getEquippedOutfitSpec,
  normalizeOutfitVariant,
};

function getWardrobeSlot(
  wardrobe: RoyalWardrobeState,
  slot: CastleCosmeticSlot,
): ShelterKind | null {
  switch (slot) {
    case 'outfit':
      return wardrobe.equippedOutfit;
    case 'makeup':
      return wardrobe.equippedMakeup;
    case 'weapon':
      return wardrobe.equippedWeapon;
  }
}

/** Enter the opulent 3D Castle Interior of `shelterId` (or the player's current/nearest shelter). */
export function enterCastle(
  state: GameState,
  shelterId?: string,
  options?: EnterCastleOptions,
): GameState {
  if (state.phase !== 'playing') {
    return state;
  }
  if (
    state.castleInterior !== null &&
    (shelterId === undefined || state.castleInterior.shelterId === shelterId)
  ) {
    return state;
  }
  const shelter = resolveTargetShelter(
    state,
    shelterId,
    options?.nearestAnywhere ?? false,
    options?.autoAdvanceVisited ?? false,
  );
  if (!shelter) return state;

  const prevWardrobe = state.wardrobe ?? createInitialWardrobe();
  const firstVisit = !prevWardrobe.visitedInteriorIds.includes(shelter.id);
  const visitedInteriorIds = firstVisit
    ? [...prevWardrobe.visitedInteriorIds, shelter.id]
    : prevWardrobe.visitedInteriorIds;
  const unlockedKinds = prevWardrobe.unlockedKinds.includes(shelter.kind)
    ? prevWardrobe.unlockedKinds
    : [...prevWardrobe.unlockedKinds, shelter.kind];
  const discoveredShelterIds = state.discoveredShelterIds.includes(shelter.id)
    ? state.discoveredShelterIds
    : [...state.discoveredShelterIds, shelter.id];

  const nextWardrobe: RoyalWardrobeState = {
    ...prevWardrobe,
    visitedInteriorIds,
    unlockedKinds,
  };

  const spawnPos: Vec2 = { x: 0, z: 16 };
  const castleInterior: CastleInteriorState = {
    shelterId: shelter.id,
    shelterKind: shelter.kind,
    shelterNameVi: shelter.nameVi,
    accentHex: shelter.colorHex,
    pos: spawnPos,
    prevPos: spawnPos,
    heading: -Math.PI / 2,
    targetHeading: null,
    isDashing: false,
    nearZone: null,
    ticksInside: 0,
  };

  const enterDraft: EventDraft = {
    kind: 'castle_enter_interior',
    shelterId: shelter.id,
    shelterKind: shelter.kind,
    ...(firstVisit ? { points: CASTLE_FIRST_VISIT_SCORE } : {}),
    cell: { x: shelter.x, z: shelter.z },
    messageVi: firstVisit
      ? `Chào mừng bé đến ${shelter.nameVi}! Mở khóa tủ đồ Hoàng Gia (+${CASTLE_FIRST_VISIT_SCORE}đ) ✨`
      : `Chào mừng bé trở lại ${shelter.nameVi}! ✨`,
  };

  const baseEvents = options?.preserveEvents ? state.events : [];
  const appended = appendEvents(baseEvents, state.eventSeq, [enterDraft]);
  let events = appended.events;
  let eventSeq = appended.eventSeq;
  let score = state.score;
  let best = state.best;
  let level = state.level;
  let xp = state.xp;
  let leaderboard = state.leaderboard;
  let playerRank = state.playerRank;
  let crownTarget = state.crownTarget;

  if (firstVisit) {
    const xpRes = applyXpAndScore({
      score,
      best,
      level,
      xp,
      gainXp: CASTLE_FIRST_VISIT_XP,
      points: CASTLE_FIRST_VISIT_SCORE,
      events,
      eventSeq,
      cell: { x: shelter.x, z: shelter.z },
    });
    score = xpRes.score;
    best = xpRes.best;
    level = xpRes.level;
    xp = xpRes.xp;
    events = xpRes.events;
    eventSeq = xpRes.eventSeq;

    if (level !== state.level) {
      const board = computeLeaderboard({
        playerName: state.playerName,
        playerLevel: level,
        bots: state.bots,
        activeBossId: state.activeBossId,
      });
      leaderboard = board.leaderboard;
      playerRank = board.playerRank;
      crownTarget = board.crownTarget;
    }
  }

  return {
    ...state,
    isDashing: false,
    targetHeading: null,
    castleInterior,
    lastExitedShelterId: null,
    wardrobe: nextWardrobe,
    discoveredShelterIds,
    score,
    best,
    level,
    xp,
    leaderboard,
    playerRank,
    crownTarget,
    events,
    eventSeq,
  };
}

/** Exit the Castle Interior back into the outer shelter dome, preserving all equipped cosmetics. */
export function exitCastle(state: GameState): GameState {
  const ci = state.castleInterior;
  if (ci === null) return state;

  const shelter = state.shelters.find((s) => s.id === ci.shelterId);
  const exitHead: Vec2 = shelter ? getShelterEntrance(shelter) : (state.snake[0] ?? { x: 0, z: 6 });
  const exitHeading = Math.PI / 2;
  const targetLen = Math.max(
    state.snake.length,
    targetPlayerLength(state.level, state.config.initialLength),
  );
  const nextSnake = buildStraightSpine(exitHead, exitHeading, targetLen);
  const prevSnake = nextSnake.map((p) => ({ ...p }));

  const ev = appendEvents([], state.eventSeq, [
    {
      kind: 'castle_exit_interior',
      shelterId: ci.shelterId,
      shelterKind: ci.shelterKind,
      cell: exitHead,
      messageVi: `🚪 Rời khỏi ${ci.shelterNameVi} • Chúc bé phiêu lưu vui vẻ! ✨`,
    },
  ]);

  return {
    ...state,
    castleInterior: null,
    lastExitedShelterId: ci.shelterId,
    snake: nextSnake,
    prevSnake,
    heading: exitHeading,
    direction: angleToDirection(exitHeading),
    targetHeading: null,
    queue: [],
    isDashing: false,
    inShelter: shelter !== undefined,
    currentShelterId: shelter ? shelter.id : null,
    shelteredTicks: 0,
    invulnerableTicks: Math.max(state.invulnerableTicks, 30),
    events: ev.events,
    eventSeq: ev.eventSeq,
  };
}

/** Equip (or unequip with `null`) an unlocked royal outfit, makeup/crown, or signature weapon. */
export function equipCastleItem(
  state: GameState,
  slot: CastleCosmeticSlot,
  kind: ShelterKind | null,
  variant = 0,
): GameState {
  if (state.phase !== 'playing') return state;

  const prevWardrobe = state.wardrobe ?? createInitialWardrobe();
  const allowed =
    kind === null ||
    prevWardrobe.unlockedKinds.includes(kind) ||
    state.castleInterior?.shelterKind === kind;
  if (!allowed) return state;

  const unlockedKinds =
    kind !== null && !prevWardrobe.unlockedKinds.includes(kind)
      ? [...prevWardrobe.unlockedKinds, kind]
      : prevWardrobe.unlockedKinds;
  const normalizedVariant =
    kind !== null && slot === 'outfit' ? normalizeOutfitVariant(kind, variant) : 0;
  const updatedWardrobe = setWardrobeSlot(
    { ...prevWardrobe, unlockedKinds },
    slot,
    kind,
    normalizedVariant,
  );

  const label =
    kind === null
      ? 'Trang phục Tiên Mặc Định'
      : itemLabelForSlot(slot, CASTLE_ROYAL_SETS[kind], normalizedVariant);
  const ev = appendEvents([], state.eventSeq, [
    {
      kind: 'castle_item_equipped',
      cosmeticSlot: slot,
      ...(kind !== null ? { shelterKind: kind } : {}),
      ...(kind !== null && slot === 'outfit' ? { outfitVariant: normalizedVariant } : {}),
      cell: state.snake[0],
      messageVi: `✨ Đã trang bị: ${label}! 💖`,
    },
  ]);

  return {
    ...state,
    wardrobe: updatedWardrobe,
    events: ev.events,
    eventSeq: ev.eventSeq,
  };
}

/** Try on a guest's gown and crown together, then keep the style in the wardrobe. */
export function fitPrincessStyle(state: GameState, styleKind: ShelterKind): GameState {
  const interior = state.castleInterior;
  if (state.phase !== 'playing' || interior?.shelterKind !== 'princess') return state;

  const guest = PRINCESS_PALACE_GUESTS.find((item) => item.styleKind === styleKind);
  if (!guest) return state;

  const wardrobe = state.wardrobe;
  const cancelFitting =
    interior.activity?.kind === 'makeup' || interior.activity?.kind === 'change_outfit';
  if (
    !cancelFitting &&
    wardrobe.equippedOutfit === styleKind &&
    (wardrobe.equippedOutfitVariant ?? 0) === 0 &&
    wardrobe.equippedMakeup === styleKind
  ) {
    return state;
  }
  const unlockedKinds = wardrobe.unlockedKinds.includes(styleKind)
    ? wardrobe.unlockedKinds
    : [...wardrobe.unlockedKinds, styleKind];
  const event = appendEvents([], state.eventSeq, [
    {
      kind: 'castle_item_equipped',
      shelterKind: styleKind,
      cosmeticSlot: 'outfit',
      outfitVariant: 0,
      cell: interior.pos,
      messageVi: `✨ Đã mặc ${CASTLE_ROYAL_SETS[styleKind].outfitNameVi} cùng vương miện của ${guest.nameVi}!`,
    },
  ]);
  return {
    ...state,
    castleInterior: cancelFitting ? { ...interior, activity: null } : interior,
    wardrobe: {
      ...wardrobe,
      unlockedKinds,
      equippedOutfit: styleKind,
      equippedOutfitVariant: 0,
      equippedMakeup: styleKind,
    },
    ...event,
  };
}

/** Interpolated performance ticks since the fairy reached the activity anchor (negative during approach). */
export function castleActivityPerformTicks(activity: CastleActivityState, alpha = 0): number {
  return activity.ticks + alpha - activity.approachTicks;
}

/** Normalized [0..1] approach glide progress toward the activity anchor. */
export function castleActivityApproachT(activity: CastleActivityState, alpha = 0): number {
  if (activity.approachTicks === 0) return 1;
  return clamp((activity.ticks + alpha) / activity.approachTicks, 0, 1);
}

function nextPalaceOutfitChoice(
  wardrobe: RoyalWardrobeState,
  palaceKind: ShelterKind,
): { readonly kind: ShelterKind; readonly variant: number } {
  if (wardrobe.equippedOutfit !== palaceKind) {
    return { kind: palaceKind, variant: 0 };
  }
  const total = getCastleOutfits(palaceKind).length;
  return {
    kind: palaceKind,
    variant: ((wardrobe.equippedOutfitVariant ?? 0) + 1) % total,
  };
}

function nextCosmeticKindForSlot(
  wardrobe: RoyalWardrobeState,
  slot: 'outfit' | 'makeup',
  palaceKind: ShelterKind,
): ShelterKind {
  const candidates: ShelterKind[] = [palaceKind];
  for (const k of wardrobe.unlockedKinds) {
    if (k !== palaceKind && !candidates.includes(k)) {
      candidates.push(k);
    }
  }
  const current = getWardrobeSlot(wardrobe, slot);
  const idx = current !== null ? candidates.indexOf(current) : -1;
  if (idx < 0) return palaceKind;
  return candidates[(idx + 1) % candidates.length] ?? palaceKind;
}

/** Start or toggle an interactive palace activity (`sit_throne`, `makeup`, `eat_cake`, etc.). */
export function castleInteract(state: GameState, activity?: CastleInteractionKind): GameState {
  if (state.phase !== 'playing') return state;
  const ci = state.castleInterior;
  if (ci === null) return state;

  if (activity === undefined && ci.mermaidStoryOpen) return setMermaidStory(state, false);

  const active = ci.activity ?? null;
  if (active !== null) {
    if (CASTLE_ACTIVITIES[active.kind].durationTicks > 0) return state;
    if (activity === undefined || activity === active.kind) {
      return {
        ...state,
        castleInterior: { ...ci, activity: null },
        events: [],
      };
    }
  }

  if (activity === undefined && ci.fairyTour?.status === 'guiding') {
    return { ...state, castleInterior: { ...ci, fairyTour: null }, events: [] };
  }
  if (activity === undefined && !ci.fairyTour && canTalkToFairyGuide(ci)) {
    return {
      ...state,
      castleInterior: {
        ...ci,
        targetHeading: null,
        walkTicks: 0,
        isDashing: false,
        fairyTour: { status: 'guiding', nextStop: 0 },
      },
      events: [],
    };
  }

  const waitingForFitting = ci.fairyTour?.status === 'arrived' && !ci.fairyTour.fitted;
  let targetKind = activity ?? (waitingForFitting ? 'change_outfit' : undefined);
  if (targetKind === undefined) {
    if (canTalkToMermaidHost(ci)) return setMermaidStory(state, true);
    const zone = ci.nearZone;
    if (zone === null) {
      const guest = findNearbyPrincessGuest(ci);
      return guest ? fitPrincessStyle(state, guest.styleKind) : state;
    }
    if (zone === 'outfit') {
      const next = nextPalaceOutfitChoice(state.wardrobe, ci.shelterKind);
      return equipCastleItem(state, 'outfit', next.kind, next.variant);
    }
    if (zone === 'makeup' || zone === 'weapon') {
      return equipCastleItem(state, zone, ci.shelterKind);
    }
    if (zone === 'exit') {
      return exitCastle(state);
    }
    targetKind = CASTLE_ZONE_ACTIVITY[zone];
    if (targetKind === undefined) return state;
  }

  const spec = CASTLE_ACTIVITIES[targetKind];
  const dist = Math.hypot(spec.anchor.x - ci.pos.x, spec.anchor.z - ci.pos.z);
  const approachTicks = dist < 0.05 ? 0 : clamp(Math.ceil(dist / 0.5), 3, 40);
  const nextActivity: CastleActivityState = {
    kind: targetKind,
    ticks: 0,
    approachTicks,
    fromPos: ci.pos,
  };
  const treasure =
    targetKind === 'open_chest' ? getCastleTreasure(ci.shelterId, ci.shelterKind) : null;

  const ev = appendEvents([], state.eventSeq, [
    {
      kind: 'castle_activity_start',
      activity: targetKind,
      shelterId: ci.shelterId,
      shelterKind: ci.shelterKind,
      cell: state.snake[0],
      messageVi: treasure
        ? `${treasure.emoji} Bé mở rương đựng ${treasure.nameVi}…`
        : spec.startMessageVi,
    },
  ]);
  const keepsFittingGuide = ci.fairyTour?.status === 'arrived' && targetKind === 'change_outfit';

  return {
    ...state,
    castleInterior: {
      ...ci,
      targetHeading: null,
      walkTicks: 0,
      isDashing: false,
      activity: nextActivity,
      ...(ci.fairyTour && !keepsFittingGuide ? { fairyTour: null } : {}),
    },
    events: ev.events,
    eventSeq: ev.eventSeq,
  };
}

/** Show or hide the mermaid's welcome while visiting her palace. */
export function setMermaidStory(state: GameState, open: boolean): GameState {
  const interior = state.castleInterior;
  if (
    state.phase !== 'playing' ||
    interior?.shelterKind !== 'mermaid' ||
    Boolean(interior.mermaidStoryOpen) === open
  ) {
    return state;
  }
  return {
    ...state,
    castleInterior: open
      ? { ...interior, mermaidStoryOpen: true, targetHeading: null, walkTicks: 0, isDashing: false }
      : { ...interior, mermaidStoryOpen: false },
    events: [],
  };
}

/** Update smooth 360° steering while strolling inside a Castle Interior. */
export function steerCastleInterior(state: GameState, angle: number | null): GameState {
  const ci = state.castleInterior;
  if (!ci) return state;
  if (angle === null || !Number.isFinite(angle)) {
    return ci.targetHeading === null && (ci.walkTicks ?? 0) === 0 && state.events.length === 0
      ? state
      : {
          ...state,
          castleInterior: { ...ci, targetHeading: null, walkTicks: 0 },
          events: [],
        };
  }
  const norm = normalizeAngle(angle);
  return {
    ...state,
    castleInterior: {
      ...ci,
      targetHeading: norm,
      walkTicks: 0,
      activity: null,
      ...(ci.fairyTour ? { fairyTour: null } : {}),
    },
    events: [],
  };
}

/** Nudge movement in a cardinal direction while inside a Castle Interior. */
export function turnCastleInterior(state: GameState, angle: number): GameState {
  const ci = state.castleInterior;
  if (!ci) return state;
  return {
    ...state,
    castleInterior: {
      ...ci,
      targetHeading: normalizeAngle(angle),
      walkTicks: 8,
      activity: null,
      ...(ci.fairyTour ? { fairyTour: null } : {}),
    },
    events: [],
  };
}

/** Toggle palace sprint/glide while inside a Castle Interior. */
export function dashCastleInterior(state: GameState, active: boolean): GameState {
  const ci = state.castleInterior;
  if (!ci) return state;
  if (ci.isDashing === active && state.events.length === 0) return state;
  return {
    ...state,
    castleInterior: { ...ci, isDashing: active },
    events: [],
  };
}

function stepCastleActivity(
  state: GameState,
  ci: CastleInteriorState,
  activity: CastleActivityState,
): GameState {
  const spec = CASTLE_ACTIVITIES[activity.kind];
  const ticks = activity.ticks + 1;
  const ticksInside = ci.ticksInside + 1;
  const prevPos = ci.pos;

  let nextPos = spec.anchor;
  let nextHeading = spec.facing;
  if (ticks < activity.approachTicks) {
    const u = ticks / activity.approachTicks;
    const smooth = u * u * (3 - 2 * u);
    nextPos = {
      x: activity.fromPos.x + (spec.anchor.x - activity.fromPos.x) * smooth,
      z: activity.fromPos.z + (spec.anchor.z - activity.fromPos.z) * smooth,
    };
    const dx = spec.anchor.x - activity.fromPos.x;
    const dz = spec.anchor.z - activity.fromPos.z;
    if (Math.hypot(dx, dz) > 1e-4) {
      nextHeading = Math.atan2(dz, dx);
    }
  }

  let wardrobe = state.wardrobe ?? createInitialWardrobe();
  let hearts = state.hearts;
  let score = state.score;
  let best = state.best;
  let level = state.level;
  let xp = state.xp;
  let leaderboard = state.leaderboard;
  let playerRank = state.playerRank;
  let crownTarget = state.crownTarget;
  let doneActivities = ci.doneActivities ?? [];
  let fairyTour = ci.fairyTour;
  const drafts: EventDraft[] = [];

  if (ticksInside % 20 === 0 && hearts < state.maxHearts) {
    hearts += 1;
    drafts.push({
      kind: 'heart_gained',
      cell: state.snake[0],
    });
  }

  const p = ticks - activity.approachTicks;
  let events = state.events;
  let eventSeq = state.eventSeq;
  let preAppended = false;

  if (p === spec.effectTick) {
    const firstDone = !doneActivities.includes(activity.kind);
    if (firstDone) {
      doneActivities = [...doneActivities, activity.kind];
    }
    const treasure =
      activity.kind === 'open_chest' ? getCastleTreasure(ci.shelterId, ci.shelterKind) : null;
    const collectedIds = wardrobe.collectedTreasureShelterIds ?? [];
    const earnsReward = treasure ? !collectedIds.includes(ci.shelterId) : firstDone;
    if (treasure && earnsReward) {
      wardrobe = { ...wardrobe, collectedTreasureShelterIds: [...collectedIds, ci.shelterId] };
    }

    if (earnsReward) {
      const baseEv = appendEvents([], eventSeq, drafts);
      drafts.length = 0;
      const xpRes = applyXpAndScore({
        score,
        best,
        level,
        xp,
        gainXp: 3,
        points: spec.points,
        events: baseEv.events,
        eventSeq: baseEv.eventSeq,
        cell: state.snake[0],
      });
      score = xpRes.score;
      best = xpRes.best;
      level = xpRes.level;
      xp = xpRes.xp;
      events = xpRes.events;
      eventSeq = xpRes.eventSeq;
      preAppended = true;

      if (level !== state.level) {
        const board = computeLeaderboard({
          playerName: state.playerName,
          playerLevel: level,
          bots: state.bots,
          activeBossId: state.activeBossId,
        });
        leaderboard = board.leaderboard;
        playerRank = board.playerRank;
        crownTarget = board.crownTarget;
      }
    }

    if (activity.kind === 'makeup' || activity.kind === 'change_outfit') {
      const slot: 'makeup' | 'outfit' = activity.kind === 'makeup' ? 'makeup' : 'outfit';
      const guidedFitting =
        slot === 'outfit' && fairyTour?.status === 'arrived' && !fairyTour.fitted;
      let nextKind: ShelterKind;
      let nextVariant = 0;
      if (slot === 'outfit') {
        if (guidedFitting) {
          nextKind = 'fairy';
          nextVariant = 0;
        } else {
          const choice = nextPalaceOutfitChoice(wardrobe, ci.shelterKind);
          nextKind = choice.kind;
          nextVariant = choice.variant;
        }
      } else {
        nextKind = nextCosmeticKindForSlot(wardrobe, 'makeup', ci.shelterKind);
      }
      if (guidedFitting) fairyTour = { status: 'arrived', fitted: true };
      const unlockedKinds = wardrobe.unlockedKinds.includes(nextKind)
        ? wardrobe.unlockedKinds
        : [...wardrobe.unlockedKinds, nextKind];
      wardrobe = setWardrobeSlot({ ...wardrobe, unlockedKinds }, slot, nextKind, nextVariant);
      const label = itemLabelForSlot(slot, CASTLE_ROYAL_SETS[nextKind], nextVariant);
      drafts.push({
        kind: 'castle_item_equipped',
        cosmeticSlot: slot,
        shelterKind: nextKind,
        ...(slot === 'outfit' ? { outfitVariant: nextVariant } : {}),
        cell: state.snake[0],
        messageVi: `✨ Đã trang bị: ${label}! 💖`,
      });
    } else if (activity.kind === 'eat_cake') {
      if (hearts < state.maxHearts) {
        hearts = state.maxHearts;
        drafts.push({
          kind: 'heart_gained',
          cell: state.snake[0],
        });
      }
    }

    const playerName = state.playerName.trim().length > 0 ? state.playerName.trim() : 'bé';
    const rawComplete = treasure
      ? earnsReward
        ? `Bé đã tìm thấy ${treasure.nameVi}!`
        : `${treasure.nameVi} đã có trong bộ sưu tập của bé.`
      : spec.completeMessageVi.replace('{name}', playerName);
    const completeMsg = earnsReward ? `${rawComplete} (+${spec.points}đ)` : rawComplete;
    drafts.push({
      kind: 'castle_activity_complete',
      activity: activity.kind,
      shelterId: ci.shelterId,
      shelterKind: ci.shelterKind,
      ...(earnsReward ? { points: spec.points } : {}),
      cell: state.snake[0],
      messageVi: completeMsg,
    });
  }

  const finalEv = appendEvents(preAppended ? events : [], eventSeq, drafts);
  const nextActivity: CastleActivityState | null =
    spec.durationTicks > 0 && p >= spec.durationTicks ? null : { ...activity, ticks };

  return {
    ...state,
    hearts,
    wardrobe,
    score,
    best,
    level,
    xp,
    leaderboard,
    playerRank,
    crownTarget,
    castleInterior: {
      ...ci,
      pos: nextPos,
      prevPos,
      heading: nextHeading,
      targetHeading: null,
      walkTicks: 0,
      nearZone: detectInteriorZone(nextPos),
      ticksInside,
      activity: nextActivity,
      doneActivities,
      fairyTour,
    },
    events: finalEv.events,
    eventSeq: finalEv.eventSeq,
  };
}

/**
 * Advance ONLY the Castle Interior world by 1 tick while keeping outer-world timers,
 * bots, hostile projectiles, and monster events completely frozen (zero RNG usage).
 */
export function stepCastleInterior(state: GameState): GameState {
  const ci = state.castleInterior;
  if (ci === null) return state;
  if (ci.activity) return stepCastleActivity(state, ci, ci.activity);

  const ticksInside = ci.ticksInside + 1;
  let nextHeading = ci.heading;
  let nextPos = ci.pos;
  const prevPos = ci.pos;
  let nextTargetHeading = ci.targetHeading;
  let nextWalkTicks = ci.walkTicks ?? 0;
  let fairyTour = ci.fairyTour;

  if (fairyTour?.status === 'guiding') {
    const stop = FAIRY_TOUR_STOPS[fairyTour.nextStop]!;
    const dx = stop.x - ci.pos.x;
    const dz = stop.z - ci.pos.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0) nextHeading = Math.atan2(dz, dx);
    if (distance <= FAIRY_TOUR_SPEED) {
      nextPos = stop;
      const nextStop = fairyTour.nextStop + 1;
      fairyTour =
        nextStop === FAIRY_TOUR_STOPS.length
          ? { status: 'arrived' }
          : { status: 'guiding', nextStop };
    } else {
      const stride = FAIRY_TOUR_SPEED / distance;
      nextPos = { x: ci.pos.x + dx * stride, z: ci.pos.z + dz * stride };
    }
  } else if (nextTargetHeading !== null) {
    const diff = angleDiff(ci.heading, nextTargetHeading);
    nextHeading = normalizeAngle(ci.heading + clamp(diff, -INTERIOR_TURN_RATE, INTERIOR_TURN_RATE));
    const speed = ci.isDashing ? INTERIOR_DASH_SPEED : INTERIOR_WALK_SPEED;
    nextPos = {
      x: clamp(
        ci.pos.x + Math.cos(nextHeading) * speed,
        -INTERIOR_BOUNDS.halfW,
        INTERIOR_BOUNDS.halfW,
      ),
      z: clamp(
        ci.pos.z + Math.sin(nextHeading) * speed,
        -INTERIOR_BOUNDS.halfD,
        INTERIOR_BOUNDS.halfD,
      ),
    };
    if (nextWalkTicks > 0) {
      nextWalkTicks -= 1;
      if (nextWalkTicks === 0) {
        nextTargetHeading = null;
      }
    }
  }

  // Stepping onto the Exit Portal Archway after >= 20 ticks while walking toward +Z exits cleanly
  if (
    ticksInside >= 20 &&
    nextPos.z > prevPos.z &&
    Math.hypot(nextPos.x - INTERIOR_SPOTS.exitGate.x, nextPos.z - INTERIOR_SPOTS.exitGate.z) <=
      EXIT_GATE_RADIUS
  ) {
    return exitCastle({
      ...state,
      castleInterior: {
        ...ci,
        pos: nextPos,
        prevPos,
        heading: nextHeading,
        targetHeading: nextTargetHeading,
        walkTicks: nextWalkTicks,
        ticksInside,
      },
    });
  }

  const nearZone = detectInteriorZone(nextPos);
  const drafts: EventDraft[] = [];
  let wardrobe = state.wardrobe ?? createInitialWardrobe();
  let hearts = state.hearts;

  // Palace heart regeneration: +1 heart every 20 ticks inside up to maxHearts
  if (ticksInside % 20 === 0 && hearts < state.maxHearts) {
    hearts += 1;
    drafts.push({
      kind: 'heart_gained',
      cell: state.snake[0],
    });
  }

  // Pedestal auto-try-on when newly stepping onto outfit / makeup / weapon display
  if (
    (nearZone === 'outfit' || nearZone === 'makeup' || nearZone === 'weapon') &&
    ci.nearZone !== nearZone
  ) {
    if (getWardrobeSlot(wardrobe, nearZone) !== ci.shelterKind) {
      const unlockedKinds = wardrobe.unlockedKinds.includes(ci.shelterKind)
        ? wardrobe.unlockedKinds
        : [...wardrobe.unlockedKinds, ci.shelterKind];
      wardrobe = setWardrobeSlot({ ...wardrobe, unlockedKinds }, nearZone, ci.shelterKind);
      const label = itemLabelForSlot(nearZone, CASTLE_ROYAL_SETS[ci.shelterKind]);
      drafts.push({
        kind: 'castle_item_equipped',
        cosmeticSlot: nearZone,
        shelterKind: ci.shelterKind,
        cell: state.snake[0],
        messageVi: `✨ Đã mặc thử từ bục trưng bày: ${label}! 💖`,
      });
    }
  }

  const ev = appendEvents([], state.eventSeq, drafts);

  return {
    ...state,
    hearts,
    wardrobe,
    castleInterior: {
      ...ci,
      pos: nextPos,
      prevPos,
      heading: nextHeading,
      targetHeading: nextTargetHeading,
      walkTicks: nextWalkTicks,
      nearZone,
      ticksInside,
      fairyTour,
    },
    events: ev.events,
    eventSeq: ev.eventSeq,
  };
}
