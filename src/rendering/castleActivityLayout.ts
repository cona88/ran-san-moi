import type { CastleInteractionKind, ShelterKind } from '../core/types';

export const FAIRY_SIT_HIP_MODEL_Y = 0.8;
export const THRONE_SEAT_Y = 2.53;
export const THRONE_SEAT_Y_MERMAID = 3.0;
export const STOOL_TOP_Y = 1.16;
export const CAKE_CHAIR_SEAT_Y = 1.6;

export const CAKE_POS = { x: 13.5, y: 2.08, z: -9.0 } as const;
export const CAKE_CHAIR_POS = { x: 13.5, z: -11.7 } as const;
export const WARDROBE_POS = { x: -17.6, z: 3 } as const;
export const HARP_POS = { x: -14, z: 11 } as const;
export const HARP_STOOL_POS = { x: -11.6, z: 10.0 } as const;
export const CHEST_POS = { x: 14, z: 11 } as const;
export const CHEST_YAW = -0.35;

export const SWING_POS = { x: 15.6, z: 3 } as const;
export const SWING_PIVOT_Y = 7.0;
export const SWING_ROPE_LEN = 5.4;
export const SWING_SEAT_TOP_REST = SWING_PIVOT_Y - SWING_ROPE_LEN + 0.09;

export const CAKE_SING_END = 3.0;
export const CAKE_CANDLES_OUT = 3.3;
export const CAKE_EAT_START = 3.6;
export const CAKE_BITE_SEC = 0.95;

export const SPELLBOOK_PAGE_TURN_SEC = 1.55;
export const CRYSTAL_SPARKLE_START_SEC = 0.6;
export const FLOWER_BLOOM_START_SEC = 1.3;
export const LANTERN_LIFT_START_SEC = 1.1;

/** Smooth pendulum swing angle (radians) during the swing activity. */
export function swingAngle(performSec: number): number {
  const ramp = Math.min(1, Math.max(0, performSec) / 1.5);
  return 0.48 * ramp * Math.sin((performSec * Math.PI * 2) / 2.4);
}

/** World Y of the seat surface for seated activities, or `null` for standing activities. */
export function seatTopYFor(kind: CastleInteractionKind, shelterKind: ShelterKind): number | null {
  switch (kind) {
    case 'sit_throne':
      return shelterKind === 'mermaid' ? THRONE_SEAT_Y_MERMAID : THRONE_SEAT_Y;
    case 'makeup':
    case 'play_harp':
      return STOOL_TOP_Y;
    case 'eat_cake':
      return CAKE_CHAIR_SEAT_Y;
    case 'swing':
      return SWING_SEAT_TOP_REST;
    case 'change_outfit':
    case 'open_chest':
    case 'read_spellbook':
    case 'gaze_crystal':
    case 'water_flowers':
    case 'release_lantern':
      return null;
  }
}
