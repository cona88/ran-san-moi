import type { ShelterKind } from './types';

export interface CastleTreasure {
  readonly nameVi: string;
  readonly emoji: string;
  readonly model:
    | 'signet'
    | 'butterfly'
    | 'pearl'
    | 'macaron'
    | 'blossom'
    | 'crystal'
    | 'crescent'
    | 'mushroom'
    | 'heart'
    | 'acorn'
    | 'firefly'
    | 'snowflake'
    | 'prism';
  readonly colorHex: number;
  readonly accentHex: number;
}

const TREASURES_BY_KIND: Readonly<Record<ShelterKind, CastleTreasure>> = {
  castle: {
    nameVi: 'Ấn Hồng Ngọc',
    emoji: '💍',
    model: 'signet',
    colorHex: 0xde2553,
    accentHex: 0xffd166,
  },
  fairy: {
    nameVi: 'Bướm Cầu Vồng',
    emoji: '🦋',
    model: 'butterfly',
    colorHex: 0xc581ff,
    accentHex: 0x7df6df,
  },
  mermaid: {
    nameVi: 'Ngọc Trai Vỏ Sò',
    emoji: '🐚',
    model: 'pearl',
    colorHex: 0xffe7f5,
    accentHex: 0x70e0e6,
  },
  candy: {
    nameVi: 'Bánh Macaron Cầu Vồng',
    emoji: '🍬',
    model: 'macaron',
    colorHex: 0xff80b9,
    accentHex: 0x7ef8d8,
  },
  blossom: {
    nameVi: 'Hoa Anh Đào Pha Lê',
    emoji: '🌸',
    model: 'blossom',
    colorHex: 0xff9ec7,
    accentHex: 0xffe6a3,
  },
  crystal: {
    nameVi: 'Tinh Thể Băng Lam',
    emoji: '💎',
    model: 'crystal',
    colorHex: 0x61dfff,
    accentHex: 0xe1fbff,
  },
  starlight: {
    nameVi: 'Trăng Khuyết Ánh Sao',
    emoji: '🌙',
    model: 'crescent',
    colorHex: 0xffdb7d,
    accentHex: 0xb388ff,
  },
  mushroom: {
    nameVi: 'Đèn Nấm Đom Đóm',
    emoji: '🍄',
    model: 'mushroom',
    colorHex: 0xff75ac,
    accentHex: 0xffe6a6,
  },
  princess: {
    nameVi: 'Trâm Trái Tim Hoàng Gia',
    emoji: '💖',
    model: 'heart',
    colorHex: 0xe75485,
    accentHex: 0xffde9e,
  },
};

const TREASURES_BY_SHELTER: ReadonlyMap<string, CastleTreasure> = new Map([
  [
    'shelter-mushroom-south',
    {
      nameVi: 'Hạt Sồi Hổ Phách',
      emoji: '🌰',
      model: 'acorn',
      colorHex: 0xe6a43b,
      accentHex: 0x9a532d,
    },
  ],
  [
    'shelter-mushroom-nw',
    {
      nameVi: 'Lọ Đom Đóm Vườn Tiên',
      emoji: '🫙',
      model: 'firefly',
      colorHex: 0xd9ff88,
      accentHex: 0x80c8a2,
    },
  ],
  [
    'shelter-crystal-west',
    {
      nameVi: 'Bông Tuyết Tím',
      emoji: '❄️',
      model: 'snowflake',
      colorHex: 0xb799ff,
      accentHex: 0xece3ff,
    },
  ],
  [
    'shelter-crystal-se',
    {
      nameVi: 'Lăng Kính Ngọc Lục',
      emoji: '🔷',
      model: 'prism',
      colorHex: 0x55e8a2,
      accentHex: 0xf6ffc4,
    },
  ],
]);

export function getCastleTreasure(shelterId: string, kind: ShelterKind): CastleTreasure {
  return TREASURES_BY_SHELTER.get(shelterId) ?? TREASURES_BY_KIND[kind];
}
