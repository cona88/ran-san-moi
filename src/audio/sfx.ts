import { findLandmarkById } from '../core/adventure';
import type {
  BotMagicKind,
  CastleInteractionKind,
  GameEvent,
  GameEventKind,
  GameState,
  LandmarkKind,
  SnakeForm,
} from '../core/types';

export type AudioContextCtor = typeof AudioContext;

/** Resolve the Web Audio `AudioContext` constructor safely across macOS Safari/Chrome and headless environments. */
export function getSafeAudioContextConstructor(): AudioContextCtor | null {
  if (typeof globalThis === 'undefined') return null;
  const g = globalThis as typeof globalThis & {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

/** Smoothly transition an `AudioParam` without audible clicks or pops. */
export function smoothSetGain(
  param: AudioParam,
  target: number,
  now: number,
  timeConstant = 0.03,
): void {
  const safeTarget = Number.isFinite(target) ? Math.max(0, target) : 0;
  if (typeof param.cancelScheduledValues === 'function') {
    param.cancelScheduledValues(now);
  }
  if (typeof param.setValueAtTime === 'function') {
    param.setValueAtTime(param.value, now);
  }
  if (typeof param.setTargetAtTime === 'function') {
    param.setTargetAtTime(safeTarget, now, timeConstant);
  } else {
    param.value = safeTarget;
  }
}

/** Disconnect every node, ignoring nodes that are already disconnected. */
export function disconnectAll(nodes: readonly (AudioNode | null)[]): void {
  for (const node of nodes) {
    if (!node) continue;
    try {
      node.disconnect();
    } catch {
      // Already disconnected
    }
  }
}

/** Convert a MIDI note number to frequency in Hz. */
export function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

interface ToneSpec {
  readonly delay?: number;
  readonly startHz: number;
  readonly endHz?: number;
  readonly duration: number;
  readonly attack?: number;
  readonly gain: number;
  readonly type?: OscillatorType;
  readonly overtoneRatio?: number;
  readonly overtoneGain?: number;
  readonly filterHz?: number;
  readonly endFilterHz?: number;
  readonly pitchMode?: 'exp' | 'linear';
  readonly pan?: number;
  readonly shimmer?: number;
  readonly detuneCents?: number;
}

const COMBO_PENTATONIC_SEMITONES: readonly number[] = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21];
const STAR_TRAIL_ASCENT_NOTES: readonly number[] = [72, 74, 76, 79];

// 14-note C major pentatonic scale (C5 -> G7) for ascending progressive bot chomp streaks
const CHOMP_PENTATONIC_SEMITONES: readonly number[] = [
  0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24, 26, 28, 31,
];

const CASTLE_MAGIC_START_NOTES = {
  read_spellbook: [293.66, 440, 587.33, 698.46],
  gaze_crystal: [659.25, 783.99, 987.77, 1318.51],
  water_flowers: [523.25, 783.99, 659.25, 1046.5],
  release_lantern: [392, 523.25, 659.25, 1046.5],
} as const;

const FANTASY_VISTA_NOTES = {
  aurora_palace: [66, 70, 73, 80],
  skywater_isles: [62, 69, 76, 74],
  moonlit_mushrooms: [69, 76, 72, 81],
  noel_village: [79, 74, 81, 84, 86],
} as const;

const MORPH_CHORDS: Record<SnakeForm, readonly number[]> = {
  dragon: [349.23, 440.0, 523.25, 659.25, 783.99], // Fmaj9 warm soaring
  phoenix: [392.0, 493.88, 587.33, 739.99, 987.77], // Bright icy shimmer
  unicorn: [392.0, 493.88, 587.33, 783.99, 1046.5], // Sparkling starlight harp
  spirit: [329.63, 392.0, 523.25, 587.33, 783.99], // Gentle woodland Cmaj9
};

/**
 * Synthesized magical sound effects via the Web Audio API — no external assets.
 *
 * Works standalone (backwards compatible with legacy `new Sfx(enabled)`) or
 * bound to a shared `AudioContext` and `sfxGain` managed by {@link SoundEngine}.
 */
export class Sfx {
  private context: AudioContext | null = null;
  private destination: AudioNode | null = null;
  private ownsContext = false;
  private enabled: boolean;
  private disposed = false;
  private noiseBuffer: AudioBuffer | null = null;
  private fxBusInput: GainNode | null = null;
  private fxBusContext: AudioContext | null = null;
  private fxBusDest: AudioNode | null = null;
  private readonly fxBusNodes: AudioNode[] = [];
  private readonly lastPlayedAt = new Map<GameEventKind, number>();
  private lastFanfareAt = -1;
  private lastAlertAt = -1;
  private lastWingWhooshTick = -999;
  private lastPursuitRoarTick = -999;
  private lastDeflectTick = -999;
  private lastRoamingMonsterStepTick = -999;
  private lastLandmarkVisitAt = -Infinity;
  private prevBlockedByShelter = false;

  constructor(enabled = true) {
    this.enabled = enabled;
  }

  /** Attach a shared `AudioContext` and target gain bus owned by `SoundEngine`. */
  attachOutput(context: AudioContext, destination: AudioNode): void {
    if (this.disposed) return;
    if (this.context !== context || this.destination !== destination) {
      this.teardownFxBus();
    }
    if (this.context !== context) {
      this.noiseBuffer = null;
      this.lastLandmarkVisitAt = -Infinity;
    }
    this.context = context;
    this.destination = destination;
    this.ownsContext = false;
  }

  /** Enable or mute sound effects. */
  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  /** Unlock audio safely from within a user gesture. */
  resume(): void {
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
  }

  /** Play the magical sound effect corresponding to a {@link GameEvent}. */
  playEvent(event: GameEvent, state: GameState): void {
    if (this.disposed || !this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;

    const baseOffset = this.computeCascadeOffset(event.kind, ctx.currentTime);
    const kind: GameEventKind = event.kind;

    switch (kind) {
      case 'eat_food':
        this.playEatFood(state.combo, baseOffset);
        return;
      case 'eat_bonus':
        this.playEatBonus(baseOffset);
        return;
      case 'shoot':
        this.playShoot(event.form ?? state.form, baseOffset);
        return;
      case 'morph':
        this.playMorph(event.form ?? state.form, baseOffset);
        return;
      case 'dash':
        this.playDash(baseOffset);
        return;
      case 'shield_activate':
        this.playShieldActivate(baseOffset);
        return;
      case 'shield_block':
        this.playShieldBlock(baseOffset);
        return;
      case 'hazard_hit':
        this.playHazardHit(baseOffset);
        return;
      case 'hazard_destroyed':
        this.playHazardDestroyed(baseOffset);
        return;
      case 'bot_hit':
        this.playBotHit(baseOffset);
        return;
      case 'bot_chomp':
        this.playBotChomp(Math.max(1, event.chompStreak ?? state.chompStreak), baseOffset);
        return;
      case 'bot_eaten':
        this.playBotEaten(baseOffset);
        return;
      case 'eaten_by_bot':
        this.playEatenByBot(baseOffset);
        return;
      case 'boss_spawn':
        this.playBossSpawn(baseOffset);
        return;
      case 'boss_defeated':
        this.playBossDefeated(baseOffset);
        return;
      case 'booster_activate':
        this.playBoosterActivate(baseOffset);
        return;
      case 'quest_spawn':
        this.playQuestSpawn(baseOffset);
        return;
      case 'quest_progress':
        this.playQuestProgress(state, baseOffset);
        return;
      case 'quest_complete':
        this.playQuestComplete(baseOffset);
        return;
      case 'quest_wrong':
        this.playQuestWrong(baseOffset);
        return;
      case 'heart_lost':
        this.playHeartLost(baseOffset);
        return;
      case 'heart_gained':
      case 'castle_respawn':
        this.playHeartGained(baseOffset);
        return;
      case 'level_up':
        this.playLevelUp(baseOffset);
        return;
      case 'gameover':
        this.playGameOver(state.won, baseOffset);
        return;
      case 'flower_bloom':
      case 'flower_charm':
        this.playFlowerBloom(baseOffset);
        return;
      case 'cocoon_start':
        this.playCocoonStart(baseOffset);
        return;
      case 'butterfly_emerge':
        this.playButterflyEmerge(baseOffset);
        return;
      case 'sky_thunder':
        this.playSkyThunder(baseOffset);
        return;
      case 'butterfly_land':
        this.playButterflyLand(baseOffset);
        return;
      case 'butterfly_frost':
        this.playButterflyFrost(baseOffset);
        return;
      case 'aoe_fire':
        this.playAoeFire(baseOffset);
        return;
      case 'aoe_water':
        this.playAoeWater(baseOffset);
        return;
      case 'aoe_arcane':
        this.playAoeArcane(baseOffset);
        return;
      case 'monster_warning':
        this.playMonsterWarning(baseOffset);
        this.playMonsterRoar(baseOffset + 0.16);
        return;
      case 'monster_strike':
        this.playMonsterStrike(baseOffset);
        return;
      case 'shelter_enter': {
        const currentShelter = state.shelters?.find((s) => s.id === state.currentShelterId);
        if (currentShelter?.kind === 'mermaid') {
          this.playMermaidPalaceEnter(baseOffset);
        } else {
          this.playShelterEnter(baseOffset);
        }
        return;
      }
      case 'shelter_exit':
        return;
      case 'shelter_discovered':
        this.playShelterDiscovered(baseOffset);
        return;
      case 'fairy_visit_start':
        this.playFairyVisitStart(baseOffset);
        return;
      case 'fairy_blessing':
        this.playFairyBlessing(baseOffset);
        return;
      case 'fairy_visit_end':
        this.playFairyVisitEnd(baseOffset);
        return;
      case 'princess_transform':
        this.playPrincessTransform(baseOffset);
        return;
      case 'princess_reveal':
        this.playPrincessReveal(baseOffset);
        return;
      case 'princess_return':
        this.playPrincessReturn(baseOffset);
        return;
      case 'princess_tour_start':
        this.playShelterEnter(baseOffset);
        return;
      case 'princess_tour_lap':
        this.playPrincessTourLap(baseOffset);
        return;
      case 'bot_shoot':
        this.playBotShoot(event.spell ?? 'bolt', baseOffset);
        return;
      case 'bot_spell_cast':
        this.playBotSpellCast(event.spell ?? 'arcane_homing', baseOffset);
        return;
      case 'player_hit_by_magic':
        this.playPlayerHitByMagic(event.spell ?? 'bolt', baseOffset);
        return;
      case 'region_discovered':
        this.playRegionDiscovered(baseOffset);
        return;
      case 'landmark_discovered': {
        const landmark = findLandmarkById(event.landmarkId, state.landmarks);
        if (landmark) {
          this.playWonderTheme(landmark.kind, true, baseOffset);
        } else {
          this.playLandmarkDiscovered(baseOffset);
        }
        return;
      }
      case 'landmark_visit': {
        const now = ctx.currentTime;
        if (now >= this.lastLandmarkVisitAt && now - this.lastLandmarkVisitAt < 2.5) {
          return;
        }
        this.lastLandmarkVisitAt = now + baseOffset;
        const landmark = findLandmarkById(event.landmarkId, state.landmarks);
        if (landmark) {
          this.playWonderTheme(landmark.kind, false, baseOffset);
        } else {
          this.playFantasyLandmarkVisit(baseOffset);
        }
        return;
      }
      case 'chapter_complete':
        this.playChapterComplete(baseOffset);
        return;
      case 'star_trail_start':
        this.playStarTrailChimes([57, 64, 69], baseOffset);
        return;
      case 'star_trail_progress': {
        const nextIndex = state.starTrails.active?.nextCheckpointIndex ?? 2;
        const note = STAR_TRAIL_ASCENT_NOTES[nextIndex - 2] ?? 72;
        this.playStarTrailChimes([note, note + 7], baseOffset, 0.22);
        return;
      }
      case 'star_trail_complete':
        this.playStarTrailChimes([69, 76, 81, 85, 88], baseOffset, 0.44);
        return;
      case 'star_trail_timeout':
      case 'outdoor_timeout':
        this.playStarTrailChimes([74, 72, 69], baseOffset, 0.26);
        return;
      case 'outdoor_start':
        this.playStarTrailChimes(
          event.outdoorActivityId === 'chicken_kart' || event.outdoorActivityId === 'royal_kart'
            ? [67, 71, 74, 79]
            : [60, 67, 74],
          baseOffset,
          0.26,
        );
        return;
      case 'outdoor_action':
        if (event.outdoorActivityId === 'snow_play' || event.outdoorActivityId === 'swim') {
          this.scheduleNoiseBurst(
            baseOffset,
            0.2,
            2000,
            750,
            0.042,
            'bandpass',
            0.012,
            1.2,
            0.2,
            0,
          );
        } else {
          this.playStarTrailChimes(
            event.outdoorActivityId === 'royal'
              ? [64, 76]
              : event.outdoorActivityId === 'meadow_makeup' ||
                  event.outdoorActivityId === 'dress_up' ||
                  event.outdoorActivityId === 'fashion_runway'
                ? [72, 76, 84]
                : [79],
            baseOffset,
          );
        }
        return;
      case 'outdoor_progress':
        this.playStarTrailChimes([72, 79], baseOffset, 0.17);
        return;
      case 'outdoor_complete':
        this.playStarTrailChimes([67, 72, 76, 79, 84], baseOffset, 0.44);
        return;
      case 'castle_enter_interior':
        this.playCastleEnterInterior(baseOffset);
        return;
      case 'castle_exit_interior':
        this.playCastleExitInterior(baseOffset);
        return;
      case 'castle_item_equipped':
        if (!state.events.some((e) => e.kind === 'castle_activity_complete')) {
          this.playCastleItemEquipped(baseOffset);
        }
        return;
      case 'castle_activity_start':
        if (event.activity) this.playCastleActivityStart(event.activity, baseOffset);
        return;
      case 'castle_activity_complete':
        if (event.activity) this.playCastleActivityComplete(event.activity, baseOffset);
        return;
      default: {
        const exhaustive: never = kind;
        return exhaustive;
      }
    }
  }

  /** Sweet rising bell-marimba blossom arpeggio (C5-E5-G5-B5-C6) + harmonic fairy dust. */
  private playFlowerBloom(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.14, 1600, 4400, 0.042, 'highpass', 0.015, 1.3, 0.32, -0.15);
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 146.83,
        endHz: 98.0,
        duration: 0.12,
        attack: 0.008,
        gain: 0.11,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0,
        startHz: 523.25,
        duration: 0.24,
        attack: 0.005,
        gain: 0.17,
        type: 'sine',
        overtoneRatio: 4,
        overtoneGain: 0.1,
        pan: -0.25,
        shimmer: 0.36,
      },
      {
        delay: 0.055,
        startHz: 659.25,
        duration: 0.22,
        attack: 0.005,
        gain: 0.16,
        type: 'sine',
        overtoneRatio: 3,
        overtoneGain: 0.09,
        pan: -0.08,
        shimmer: 0.38,
      },
      {
        delay: 0.11,
        startHz: 783.99,
        duration: 0.24,
        attack: 0.005,
        gain: 0.15,
        type: 'sine',
        overtoneRatio: 2.5,
        overtoneGain: 0.08,
        pan: 0.1,
        shimmer: 0.4,
      },
      {
        delay: 0.165,
        startHz: 987.77,
        duration: 0.26,
        attack: 0.005,
        gain: 0.12,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
        pan: 0.24,
        shimmer: 0.42,
      },
      {
        delay: 0.21,
        startHz: 1046.5,
        duration: 0.34,
        attack: 0.005,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.09,
        pan: 0,
        shimmer: 0.44,
      },
      {
        delay: 0.24,
        startHz: 1567.98,
        duration: 0.24,
        attack: 0.004,
        gain: 0.065,
        type: 'sine',
        pan: -0.32,
        shimmer: 0.45,
      },
      {
        delay: 0.27,
        startHz: 2093.0,
        duration: 0.26,
        attack: 0.004,
        gain: 0.055,
        type: 'sine',
        pan: 0.32,
        shimmer: 0.45,
      },
    ]);
  }

  /** Shimmering rising celesta cocoon swirl + silky harmonic shimmer. */
  private playCocoonStart(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.22, 1400, 4800, 0.048, 'bandpass', 0.025, 1.8, 0.36, 0);
    this.scheduleNoiseBurst(
      offset + 0.04,
      0.16,
      2200,
      4600,
      0.032,
      'highpass',
      0.02,
      1.1,
      0.38,
      0.2,
    );
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 146.83,
        endHz: 196.0,
        duration: 0.26,
        attack: 0.015,
        gain: 0.13,
        type: 'sine',
        shimmer: 0.06,
      },
      {
        delay: 0,
        startHz: 587.33,
        endHz: 880,
        duration: 0.36,
        attack: 0.01,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 3,
        overtoneGain: 0.11,
        pan: -0.28,
        shimmer: 0.38,
      },
      {
        delay: 0.075,
        startHz: 783.99,
        endHz: 1174.66,
        duration: 0.34,
        attack: 0.01,
        gain: 0.12,
        type: 'sine',
        overtoneRatio: 2.5,
        overtoneGain: 0.1,
        pan: 0.26,
        shimmer: 0.4,
      },
      {
        delay: 0.15,
        startHz: 1046.5,
        endHz: 1567.98,
        duration: 0.32,
        attack: 0.01,
        gain: 0.105,
        type: 'triangle',
        filterHz: 3200,
        pan: -0.14,
        shimmer: 0.42,
      },
      {
        delay: 0.2,
        startHz: 1760.0,
        endHz: 2349.32,
        duration: 0.28,
        attack: 0.008,
        gain: 0.065,
        type: 'sine',
        pan: 0.3,
        shimmer: 0.45,
      },
    ]);
  }

  /** Magical sweeping pink-ice harp & celesta glissando + wing-flutter + crystal star chimes. */
  private playButterflyEmerge(offset = 0): void {
    this.scheduleNoiseBurst(
      offset + 0.01,
      0.22,
      2000,
      5400,
      0.044,
      'bandpass',
      0.018,
      1.6,
      0.42,
      -0.22,
    );
    this.scheduleNoiseBurst(
      offset + 0.09,
      0.19,
      2800,
      5800,
      0.036,
      'highpass',
      0.015,
      1.2,
      0.46,
      0.22,
    );

    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 1975.53];
    const tones: ToneSpec[] = [
      {
        delay: 0,
        startHz: 130.81,
        endHz: 65.41,
        duration: 0.24,
        attack: 0.012,
        gain: 0.145,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0.03,
        startHz: 261.63,
        duration: 0.48,
        attack: 0.016,
        gain: 0.088,
        type: 'triangle',
        filterHz: 1500,
        pan: -0.18,
        shimmer: 0.28,
      },
      {
        delay: 0.045,
        startHz: 392.0,
        duration: 0.48,
        attack: 0.018,
        gain: 0.068,
        type: 'triangle',
        filterHz: 1650,
        pan: 0.18,
        shimmer: 0.32,
      },
      ...notes.map((hz, i) => ({
        delay: i * 0.04,
        startHz: hz,
        duration: 0.42,
        attack: 0.005,
        gain: i >= 5 ? 0.115 : 0.138,
        type: (i >= 5 ? 'sine' : 'triangle') as OscillatorType,
        filterHz: i >= 5 ? undefined : 3000,
        overtoneRatio: i >= 5 ? 2.75 : 2,
        overtoneGain: i >= 5 ? 0.085 : 0.11,
        pan: (i / (notes.length - 1)) * 0.76 - 0.38,
        shimmer: 0.46,
      })),
      // Shimmering crystal frost crown bells on top
      {
        delay: notes.length * 0.04 - 0.02,
        startHz: 2093.0,
        endHz: 2637.02,
        duration: 0.3,
        attack: 0.004,
        gain: 0.072,
        type: 'sine',
        overtoneRatio: 2.75,
        overtoneGain: 0.07,
        detuneCents: 4,
        pan: -0.26,
        shimmer: 0.52,
      },
      {
        delay: notes.length * 0.04 + 0.025,
        startHz: 2349.32,
        endHz: 3135.96,
        duration: 0.32,
        attack: 0.004,
        gain: 0.06,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.065,
        detuneCents: -4,
        pan: 0.28,
        shimmer: 0.54,
      },
    ];
    this.scheduleTones(offset, tones);
  }

  /** Dreamy falling ice crystal celesta/glockenspiel chimes + soft frosty stereo breeze. */
  private playButterflyFrost(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.17, 2600, 5200, 0.026, 'highpass', 0.016, 1.4, 0.42, -0.18);
    this.scheduleNoiseBurst(
      offset + 0.03,
      0.14,
      4200,
      2200,
      0.02,
      'bandpass',
      0.012,
      2.2,
      0.46,
      0.18,
    );

    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 2093.0,
        duration: 0.18,
        attack: 0.004,
        gain: 0.068,
        type: 'sine',
        overtoneRatio: 2.75,
        overtoneGain: 0.08,
        detuneCents: 4,
        pan: -0.3,
        shimmer: 0.48,
      },
      {
        delay: 0.035,
        startHz: 1567.98,
        duration: 0.2,
        attack: 0.004,
        gain: 0.064,
        type: 'sine',
        overtoneRatio: 2.75,
        overtoneGain: 0.075,
        detuneCents: -4,
        pan: 0.24,
        shimmer: 0.5,
      },
      {
        delay: 0.05,
        startHz: 2637.02,
        endHz: 1975.53,
        duration: 0.14,
        attack: 0.004,
        gain: 0.032,
        type: 'sine',
        pan: 0.32,
        shimmer: 0.54,
      },
      {
        delay: 0.07,
        startHz: 1318.51,
        duration: 0.22,
        attack: 0.004,
        gain: 0.058,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
        pan: -0.16,
        shimmer: 0.52,
      },
      {
        delay: 0.105,
        startHz: 987.77,
        duration: 0.25,
        attack: 0.005,
        gain: 0.052,
        type: 'triangle',
        filterHz: 3200,
        endFilterHz: 1500,
        pan: 0.26,
        shimmer: 0.52,
      },
    ]);
  }

  /** Crisp electric crystal crackle + heroic sub-bass thunder boom + fifth bell sparkle. */
  private playSkyThunder(offset = 0): void {
    // Crisp lightning snap + stereo electric sizzle + rolling warm lowpass thunder noise
    this.scheduleNoiseBurst(offset, 0.09, 2400, 5200, 0.055, 'highpass', 0.003, 1.4, 0.34, -0.25);
    this.scheduleNoiseBurst(
      offset + 0.015,
      0.14,
      900,
      3400,
      0.075,
      'bandpass',
      0.005,
      1.5,
      0.35,
      0.22,
    );
    this.scheduleNoiseBurst(offset + 0.05, 0.36, 520, 140, 0.088, 'lowpass', 0.015, 1.0, 0.18, 0);

    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 1567.98,
        endHz: 880,
        duration: 0.095,
        attack: 0.003,
        gain: 0.16,
        type: 'sawtooth',
        filterHz: 2500,
        endFilterHz: 1100,
        pan: -0.28,
        shimmer: 0.36,
      },
      {
        delay: 0.025,
        startHz: 2093.0,
        endHz: 1174.66,
        duration: 0.085,
        attack: 0.003,
        gain: 0.11,
        type: 'triangle',
        filterHz: 3200,
        pan: 0.28,
        shimmer: 0.38,
      },
      {
        delay: 0.04,
        startHz: 1046.5,
        endHz: 659.25,
        duration: 0.1,
        attack: 0.003,
        gain: 0.13,
        type: 'triangle',
        filterHz: 2400,
        shimmer: 0.32,
      },
      // Heroic deep-yet-warm sub-bass thunder punch
      {
        delay: 0.035,
        startHz: 120,
        endHz: 52,
        duration: 0.42,
        attack: 0.012,
        gain: 0.2,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
        shimmer: 0.04,
      },
      // Playful magical fifth/octave sky-sparkle chime on top
      {
        delay: 0.07,
        startHz: 783.99,
        duration: 0.24,
        attack: 0.005,
        gain: 0.085,
        type: 'sine',
        pan: -0.2,
        shimmer: 0.42,
      },
      {
        delay: 0.1,
        startHz: 1174.66,
        duration: 0.26,
        attack: 0.005,
        gain: 0.07,
        type: 'sine',
        pan: 0.2,
        shimmer: 0.45,
      },
    ]);
  }

  /** Soft bouncy landing thump + gentle descending harp chime + petal-puff breeze. */
  private playButterflyLand(offset = 0): void {
    this.scheduleNoiseBurst(offset + 0.03, 0.17, 1900, 780, 0.048, 'bandpass', 0.01, 1.3, 0.34, 0);
    const harp = [1046.5, 880, 783.99, 659.25, 523.25];
    this.scheduleTones(offset, [
      {
        delay: 0.02,
        startHz: 135,
        endHz: 62,
        duration: 0.12,
        attack: 0.006,
        gain: 0.14,
        type: 'sine',
        shimmer: 0,
      },
      ...harp.map((hz, i) => ({
        delay: i * 0.048,
        startHz: hz,
        duration: i === harp.length - 1 ? 0.28 : 0.16,
        attack: 0.005,
        gain: 0.12,
        type: 'sine' as const,
        overtoneRatio: i === harp.length - 1 ? 1.5 : 2,
        overtoneGain: 0.12,
        pan: 0.3 - i * 0.15,
        shimmer: 0.38,
      })),
    ]);
  }

  /** Exciting dragon fire nova: deep sub shockwave + blazing noise sweep + warm brass & ember sparkles. */
  private playAoeFire(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.36, 280, 2800, 0.105, 'bandpass', 0.022, 1.4, 0.28, -0.15);
    this.scheduleNoiseBurst(
      offset + 0.1,
      0.28,
      2000,
      560,
      0.068,
      'lowpass',
      0.015,
      1.0,
      0.22,
      0.15,
    );
    this.scheduleNoiseBurst(
      offset + 0.04,
      0.14,
      2600,
      4800,
      0.045,
      'highpass',
      0.005,
      1.2,
      0.35,
      0,
    );
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 135,
        endHz: 48,
        duration: 0.38,
        attack: 0.012,
        gain: 0.21,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0.01,
        startHz: 220,
        duration: 0.3,
        attack: 0.016,
        gain: 0.105,
        type: 'sawtooth',
        filterHz: 1350,
        endFilterHz: 620,
        pan: -0.18,
        shimmer: 0.2,
      },
      {
        delay: 0.02,
        startHz: 329.63,
        duration: 0.3,
        attack: 0.018,
        gain: 0.09,
        type: 'sawtooth',
        filterHz: 1550,
        endFilterHz: 750,
        pan: 0.18,
        shimmer: 0.24,
      },
      {
        delay: 0.035,
        startHz: 440,
        duration: 0.28,
        attack: 0.016,
        gain: 0.085,
        type: 'triangle',
        filterHz: 2000,
        shimmer: 0.28,
      },
      {
        delay: 0.05,
        startHz: 880,
        duration: 0.24,
        attack: 0.005,
        gain: 0.07,
        type: 'sine',
        pan: -0.28,
        shimmer: 0.4,
      },
      {
        delay: 0.085,
        startHz: 1318.51,
        duration: 0.24,
        attack: 0.005,
        gain: 0.055,
        type: 'sine',
        pan: 0.28,
        shimmer: 0.42,
      },
    ]);
  }

  /** Bubbly tidal wave splash + deep aqua sub-swell + sparkling fifth/octave cascade. */
  private playAoeWater(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.34, 480, 3400, 0.095, 'bandpass', 0.02, 2.0, 0.32, -0.18);
    this.scheduleNoiseBurst(
      offset + 0.12,
      0.28,
      2500,
      650,
      0.068,
      'lowpass',
      0.018,
      1.2,
      0.28,
      0.18,
    );
    const aqua = [523.25, 659.25, 783.99, 987.77, 1318.51, 1567.98];
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 145,
        endHz: 58,
        duration: 0.32,
        attack: 0.012,
        gain: 0.18,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0,
        startHz: 320,
        endHz: 840,
        duration: 0.12,
        attack: 0.005,
        gain: 0.12,
        type: 'sine',
        shimmer: 0.3,
      },
      ...aqua.map((hz, i) => ({
        delay: 0.028 + i * 0.04,
        startHz: hz,
        duration: 0.2,
        attack: 0.005,
        gain: i >= 4 ? 0.075 : 0.105,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.1,
        pan: (i % 2 === 0 ? -1 : 1) * 0.28,
        shimmer: 0.42,
      })),
    ]);
  }

  /** Mystical cosmic crystal chord + sub-pulse + twinkling starlight octave/fifth cascade. */
  private playAoeArcane(offset = 0): void {
    this.scheduleNoiseBurst(
      offset + 0.02,
      0.24,
      2200,
      5400,
      0.045,
      'highpass',
      0.015,
      1.4,
      0.44,
      0,
    );
    const chord = [293.66, 440, 587.33, 739.99];
    const sparkle = [1046.5, 1318.51, 1567.98, 1975.53, 2349.32];
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 146.83,
        endHz: 73.42,
        duration: 0.36,
        attack: 0.014,
        gain: 0.18,
        type: 'sine',
        shimmer: 0.04,
      },
      ...chord.map((hz, i) => ({
        delay: 0,
        startHz: hz,
        duration: 0.42,
        attack: 0.016,
        gain: 0.082,
        type: 'triangle' as const,
        filterHz: 2500,
        endFilterHz: 1100,
        pan: i % 2 === 0 ? -0.18 : 0.18,
        shimmer: 0.34,
      })),
      ...sparkle.map((hz, i) => ({
        delay: 0.032 + i * 0.044,
        startHz: hz,
        duration: 0.2,
        attack: 0.004,
        gain: 0.088,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.13,
        pan: (i / (sparkle.length - 1)) * 0.7 - 0.35,
        shimmer: 0.48,
      })),
    ]);
  }

  /** Urgent fantasy warning horn + herald alarm chimes for Monster Calamity. */
  playMonsterWarning(offset = 0): void {
    // Brassy alarm horn with resonant harmonics (D4 -> F#4 -> A4)
    this.scheduleNoiseBurst(offset, 0.28, 400, 2400, 0.08, 'bandpass', 0.02, 1.6, 0.3, -0.2);
    this.scheduleNoiseBurst(offset + 0.18, 0.24, 600, 2800, 0.07, 'bandpass', 0.02, 1.5, 0.35, 0.2);

    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 293.66, // D4
        endHz: 310.0,
        duration: 0.18,
        attack: 0.012,
        gain: 0.16,
        type: 'sawtooth',
        filterHz: 1800,
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: -0.2,
      },
      {
        delay: 0.16,
        startHz: 369.99, // F#4
        endHz: 390.0,
        duration: 0.18,
        attack: 0.012,
        gain: 0.17,
        type: 'sawtooth',
        filterHz: 2000,
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: 0,
      },
      {
        delay: 0.32,
        startHz: 440.0, // A4
        endHz: 466.16,
        duration: 0.25,
        attack: 0.015,
        gain: 0.18,
        type: 'sawtooth',
        filterHz: 2200,
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: 0.2,
        shimmer: 0.3,
      },
    ]);
  }

  /** Deep rumbling distant sky monster roar / colossal behemoth cry. */
  playMonsterRoar(offset = 0): void {
    // Rolling sub-rumble + sweeping filtered roar noise
    this.scheduleNoiseBurst(offset, 0.65, 180, 750, 0.12, 'lowpass', 0.06, 1.8, 0.25, -0.1);
    this.scheduleNoiseBurst(offset + 0.12, 0.55, 320, 140, 0.1, 'bandpass', 0.05, 1.6, 0.2, 0.15);

    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 82.41, // E2 low monster growl
        endHz: 55.0, // down to A1
        duration: 0.58,
        attack: 0.05,
        gain: 0.19,
        type: 'sawtooth',
        filterHz: 420,
        endFilterHz: 180,
        pan: -0.15,
      },
      {
        delay: 0.05,
        startHz: 123.47, // B2
        endHz: 73.42,
        duration: 0.52,
        attack: 0.06,
        gain: 0.14,
        type: 'triangle',
        filterHz: 500,
        endFilterHz: 200,
        pan: 0.15,
      },
    ]);
  }

  /** Sweet cozy shelter bell chime upon entering the mushroom/crystal sanctuary. */
  playShelterEnter(offset = 0): void {
    // Sparkling fairy dust shimmer
    this.scheduleNoiseBurst(offset, 0.22, 2200, 5600, 0.045, 'highpass', 0.01, 1.2, 0.45, 0);

    // Warm pentatonic glockenspiel / bell chime: G5, B5, D6, G6
    const bellNotes = [783.99, 987.77, 1174.66, 1567.98];
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 196.0,
        endHz: 98.0,
        duration: 0.18,
        attack: 0.008,
        gain: 0.12,
        type: 'sine',
        shimmer: 0,
      },
      ...bellNotes.map((hz, i) => ({
        delay: i * 0.055,
        startHz: hz,
        duration: i === bellNotes.length - 1 ? 0.45 : 0.28,
        attack: 0.003,
        gain: 0.13,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.15,
        pan: (i % 2 === 0 ? -1 : 1) * 0.18,
        shimmer: 0.38,
      })),
    ]);
  }

  /**
   * Sparkling magical discovery harp arpeggio when discovering a new palace / castle.
   */
  playShelterDiscovered(offset = 0): void {
    // 1) Sparkling fairy dust shimmer
    this.scheduleNoiseBurst(offset, 0.35, 3000, 8000, 0.05, 'highpass', 0.008, 1.3, 0.45, 0);

    // 2) Fast crystalline ascending harp arpeggio: C5 -> E5 -> G5 -> B5 -> C6 -> E6 -> G6 -> C7
    const harpNotes = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98, 2093.0];
    this.scheduleTones(offset, [
      // Warm resonant bass foundation
      {
        delay: 0,
        startHz: 130.81,
        endHz: 130.81,
        duration: 0.42,
        attack: 0.015,
        gain: 0.14,
        type: 'sine',
        shimmer: 0,
      },
      // Ascending crystalline arpeggio
      ...harpNotes.map((hz, i) => ({
        delay: i * 0.045,
        startHz: hz,
        duration: i >= harpNotes.length - 2 ? 0.65 : 0.35,
        attack: 0.003,
        gain: 0.12,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.22,
        pan: (i % 2 === 0 ? -1 : 1) * 0.22,
        shimmer: 0.45,
      })),
      // Harmonic resonance bell chime at peak
      {
        delay: harpNotes.length * 0.045,
        startHz: 1567.98,
        duration: 0.6,
        attack: 0.005,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 1.5,
        overtoneGain: 0.15,
        shimmer: 0.5,
      },
      {
        delay: harpNotes.length * 0.045,
        startHz: 2093.0,
        duration: 0.7,
        attack: 0.004,
        gain: 0.11,
        type: 'sine',
        pan: -0.15,
      },
    ]);
  }

  /** Royal palace chime + warm cascading harp glissando when stepping inside a Luxury Castle Interior. */
  playCastleEnterInterior(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.34, 2400, 7600, 0.045, 'highpass', 0.012, 1.25, 0.48, 0);
    const pad = [196.0, 293.66, 392.0];
    const harp = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
    this.scheduleTones(offset, [
      ...pad.map((hz, i) => ({
        delay: i * 0.02,
        startHz: hz,
        duration: 0.72,
        attack: 0.06,
        gain: 0.11,
        type: 'triangle' as const,
        filterHz: 1100 + i * 320,
        endFilterHz: 2400,
        pan: (i % 2 === 0 ? -1 : 1) * 0.22,
        shimmer: 0.36,
      })),
      ...harp.map((hz, i) => ({
        delay: 0.03 + i * 0.044,
        startHz: hz,
        duration: i >= harp.length - 2 ? 0.68 : 0.36,
        attack: 0.004,
        gain: 0.125,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.22,
        pan: -0.28 + (i / (harp.length - 1)) * 0.56,
        shimmer: 0.5,
      })),
    ]);
  }

  /** Gentle descending portal shimmer when exiting a Castle Interior back to the Kingdom. */
  playCastleExitInterior(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.22, 4600, 1800, 0.036, 'bandpass', 0.01, 1.3, 0.4, 0);
    const notes = [1174.66, 987.77, 783.99, 659.25, 523.25];
    this.scheduleTones(offset, [
      ...notes.map((hz, i) => ({
        delay: i * 0.04,
        startHz: hz,
        duration: i === notes.length - 1 ? 0.44 : 0.26,
        attack: 0.004,
        gain: 0.1,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.15,
        pan: (i % 2 === 0 ? 1 : -1) * 0.2,
        shimmer: 0.42,
      })),
    ]);
  }

  /** Sparkling royal dress-up celesta bell arpeggio when equipping a gown, crown/makeup, or signature weapon. */
  playCastleItemEquipped(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.2, 3400, 8800, 0.038, 'highpass', 0.006, 1.35, 0.46, 0);
    const bells = [659.25, 783.99, 987.77, 1318.51, 1567.98, 2093.0];
    this.scheduleTones(offset, [
      ...bells.map((hz, i) => ({
        delay: i * 0.036,
        startHz: hz,
        duration: i >= bells.length - 2 ? 0.52 : 0.28,
        attack: 0.003,
        gain: 0.115,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.24,
        pan: (i % 2 === 0 ? -1 : 1) * 0.24,
        shimmer: 0.52,
      })),
    ]);
  }

  /** Playful interactive castle activity sounds (Happy Birthday music box, harp, chest creak, etc.). */
  playCastleActivityStart(kind: CastleInteractionKind, offset = 0): void {
    switch (kind) {
      case 'eat_cake': {
        const beat = 0.26;
        const notes: ReadonlyArray<readonly [number, number]> = [
          [392.0, 0.75],
          [392.0, 0.25],
          [440.0, 1.0],
          [392.0, 1.0],
          [523.25, 1.0],
          [493.88, 2.0],
          [392.0, 0.75],
          [392.0, 0.25],
          [440.0, 1.0],
          [392.0, 1.0],
          [587.33, 1.0],
          [523.25, 2.0],
        ];
        let delay = 0.35;
        const specs = notes.map(([hz, beats], i) => {
          const spec = {
            delay,
            startHz: hz,
            duration: beats * beat * 0.92,
            attack: 0.005,
            gain: 0.1,
            type: 'sine' as const,
            overtoneRatio: 2,
            overtoneGain: 0.22,
            pan: (i % 2 === 0 ? -1 : 1) * 0.16,
            shimmer: 0.36,
          };
          delay += beats * beat;
          return spec;
        });
        this.scheduleTones(offset, [
          {
            delay: 0.35,
            startHz: 130.81,
            duration: 1.4,
            attack: 0.02,
            gain: 0.075,
            type: 'sine',
          },
          {
            delay: 1.9,
            startHz: 196.0,
            duration: 1.4,
            attack: 0.02,
            gain: 0.075,
            type: 'sine',
          },
          ...specs,
        ]);
        break;
      }
      case 'play_harp': {
        const arp = [261.63, 329.63, 392.0, 523.25, 659.25, 783.99, 1046.5, 783.99];
        const specs = [];
        for (let i = 0; i < 32; i++) {
          const hz = arp[i % arp.length]!;
          specs.push({
            delay: i * 0.12,
            startHz: hz,
            duration: 0.42,
            attack: 0.008,
            gain: 0.085,
            type: 'triangle' as const,
            overtoneRatio: 2,
            overtoneGain: 0.14,
            pan: ((i % 7) - 3) * 0.12,
            shimmer: 0.44,
          });
        }
        this.scheduleTones(offset, specs);
        break;
      }
      case 'open_chest': {
        this.scheduleNoiseBurst(offset + 0.1, 0.5, 420, 620, 0.055, 'lowpass', 0.04, 1.8, 0.1, 0);
        this.scheduleTones(offset + 0.12, [
          {
            delay: 0,
            startHz: 185,
            endHz: 245,
            duration: 0.45,
            attack: 0.03,
            gain: 0.07,
            type: 'triangle',
          },
        ]);
        break;
      }
      case 'makeup': {
        this.scheduleNoiseBurst(
          offset + 0.1,
          0.28,
          2200,
          5200,
          0.035,
          'bandpass',
          0.02,
          1.4,
          0.35,
          0,
        );
        this.scheduleTones(offset + 0.15, [
          {
            delay: 0,
            startHz: 880,
            duration: 0.25,
            attack: 0.005,
            gain: 0.09,
            type: 'sine',
            shimmer: 0.4,
          },
          {
            delay: 0.08,
            startHz: 1174.66,
            duration: 0.35,
            attack: 0.005,
            gain: 0.09,
            type: 'sine',
            shimmer: 0.4,
          },
        ]);
        break;
      }
      case 'change_outfit': {
        this.scheduleNoiseBurst(
          offset + 0.08,
          0.34,
          1400,
          6800,
          0.042,
          'highpass',
          0.015,
          1.2,
          0.45,
          0,
        );
        const gliss = [523.25, 659.25, 783.99, 1046.5, 1318.51];
        this.scheduleTones(
          offset + 0.12,
          gliss.map((hz, i) => ({
            delay: i * 0.06,
            startHz: hz,
            duration: 0.32,
            attack: 0.005,
            gain: 0.09,
            type: 'sine' as const,
            shimmer: 0.45,
          })),
        );
        break;
      }
      case 'sit_throne': {
        const notes = [392.0, 493.88, 587.33, 783.99];
        this.scheduleTones(
          offset + 0.08,
          notes.map((hz, i) => ({
            delay: i * 0.075,
            startHz: hz,
            duration: i === notes.length - 1 ? 0.55 : 0.24,
            attack: 0.008,
            gain: 0.1,
            type: 'triangle' as const,
            overtoneRatio: 2,
            overtoneGain: 0.2,
          })),
        );
        break;
      }
      case 'swing': {
        this.scheduleNoiseBurst(
          offset + 0.1,
          0.42,
          600,
          1800,
          0.032,
          'bandpass',
          0.05,
          1.1,
          0.3,
          0,
        );
        break;
      }
      case 'read_spellbook':
      case 'gaze_crystal':
      case 'water_flowers':
      case 'release_lantern': {
        this.scheduleTones(
          offset,
          CASTLE_MAGIC_START_NOTES[kind].map((hz, i) => ({
            delay: i * 0.085,
            startHz: hz,
            duration: 0.36,
            attack: 0.01,
            gain: 0.08,
            type: 'sine',
            shimmer: 0.42,
          })),
        );
        break;
      }
    }
  }

  /** Joyful completion chime / coin jingle / birthday popper for castle activities. */
  playCastleActivityComplete(kind: CastleInteractionKind, offset = 0): void {
    switch (kind) {
      case 'open_chest': {
        const coins = [1318.51, 1567.98, 2093.0, 2637.02];
        this.scheduleTones(
          offset,
          coins.map((hz, i) => ({
            delay: i * 0.045,
            startHz: hz,
            duration: i === coins.length - 1 ? 0.55 : 0.26,
            attack: 0.003,
            gain: 0.11,
            type: 'sine' as const,
            overtoneRatio: 2,
            overtoneGain: 0.3,
            pan: (i % 2 === 0 ? -1 : 1) * 0.25,
            shimmer: 0.55,
          })),
        );
        break;
      }
      case 'eat_cake': {
        this.scheduleNoiseBurst(offset, 0.22, 2600, 9000, 0.052, 'highpass', 0.004, 1.3, 0.5, 0);
        const cheer = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
        this.scheduleTones(
          offset + 0.04,
          cheer.map((hz, i) => ({
            delay: i * 0.04,
            startHz: hz,
            duration: i >= cheer.length - 2 ? 0.58 : 0.3,
            attack: 0.004,
            gain: 0.115,
            type: 'sine' as const,
            overtoneRatio: 2,
            overtoneGain: 0.25,
            shimmer: 0.5,
          })),
        );
        break;
      }
      default:
        this.playCastleItemEquipped(offset);
        break;
    }
  }

  /** Warm shimmering harp & chime flourish when entering an unvisited kingdom region. */
  playRegionDiscovered(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.24, 2400, 6200, 0.036, 'highpass', 0.012, 1.2, 0.4, 0);
    const notes = [392.0, 493.88, 587.33, 739.99, 987.77, 1174.66];
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 196.0,
        duration: 0.36,
        attack: 0.014,
        gain: 0.11,
        type: 'sine',
        shimmer: 0.2,
      },
      ...notes.map((hz, i) => ({
        delay: i * 0.048,
        startHz: hz,
        duration: i === notes.length - 1 ? 0.52 : 0.3,
        attack: 0.004,
        gain: 0.11,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.18,
        pan: (i % 2 === 0 ? -1 : 1) * 0.2,
        shimmer: 0.42,
      })),
    ]);
  }

  /** Grand orchestral swell + cascading crystalline harp glissando when discovering one of the 6 Colossal Wonders. */
  playLandmarkDiscovered(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.42, 2600, 8800, 0.052, 'highpass', 0.012, 1.3, 0.5, 0);
    const padChord = [130.81, 196.0, 261.63, 392.0, 523.25]; // C3-G3-C4-G4-C5 warm fifth/octave orchestral swell
    const harpGliss = [523.25, 659.25, 783.99, 987.77, 1046.5, 1318.51, 1567.98, 1975.53, 2093.0];
    this.scheduleTones(offset, [
      // Warm layered fifth/octave orchestral pad swell
      ...padChord.map((hz, i) => ({
        delay: i * 0.016,
        startHz: hz,
        duration: 0.92,
        attack: 0.09,
        gain: i < 2 ? 0.135 : 0.09,
        type: 'triangle' as const,
        filterHz: 780 + i * 240,
        endFilterHz: 2100 + i * 320,
        detuneCents: (i % 2 === 0 ? -1 : 1) * 5,
        pan: (i % 2 === 0 ? -1 : 1) * 0.28,
        shimmer: 0.36,
      })),
      // Shimmering cascading crystalline harp glissando
      ...harpGliss.map((hz, i) => ({
        delay: 0.03 + i * 0.04,
        startHz: hz,
        duration: i >= harpGliss.length - 2 ? 0.8 : 0.42,
        attack: 0.004,
        gain: 0.12,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.24,
        pan: -0.35 + (i / (harpGliss.length - 1)) * 0.7,
        shimmer: 0.52,
      })),
      // Radiant upper-fifth bell resonance at apex
      {
        delay: 0.03 + harpGliss.length * 0.04,
        startHz: 1567.98,
        duration: 0.78,
        attack: 0.005,
        gain: 0.13,
        type: 'sine',
        overtoneRatio: 1.5,
        overtoneGain: 0.2,
        shimmer: 0.56,
      },
    ]);
  }

  /**
   * Play a signature cultural Web Audio musical motif for any Real-World Wonder
   * or a magical fanfare for a fantasy landmark.
   *
   * 100% Web Audio API synthesis — zero external files, zero network requests.
   */
  playWonderTheme(kind: LandmarkKind, isFirstDiscovery: boolean, offset = 0): void {
    if (this.disposed || !this.enabled) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;

    switch (kind) {
      case 'eiffel_tower':
        this.playEiffelTowerTheme(isFirstDiscovery, offset);
        return;
      case 'great_pyramid':
        this.playGreatPyramidTheme(isFirstDiscovery, offset);
        return;
      case 'great_wall':
        this.playGreatWallTheme(isFirstDiscovery, offset);
        return;
      case 'taj_mahal':
        this.playTajMahalTheme(isFirstDiscovery, offset);
        return;
      case 'roman_colosseum':
        this.playRomanColosseumTheme(isFirstDiscovery, offset);
        return;
      case 'statue_of_liberty':
        this.playStatueOfLibertyTheme(isFirstDiscovery, offset);
        return;
      case 'sydney_opera':
        this.playSydneyOperaTheme(isFirstDiscovery, offset);
        return;
      case 'ha_long_bay':
        this.playHaLongBayTheme(isFirstDiscovery, offset);
        return;
      case 'aurora_palace':
      case 'skywater_isles':
      case 'moonlit_mushrooms':
      case 'noel_village':
        this.playFantasyVistaTheme(FANTASY_VISTA_NOTES[kind], isFirstDiscovery, offset);
        return;
      case 'world_tree':
      case 'rainbow_arch':
      case 'crystal_falls':
      case 'astral_observatory':
      case 'moon_shrine':
      case 'dragon_colosseum':
        if (isFirstDiscovery) {
          this.playLandmarkDiscovered(offset);
        } else {
          this.playFantasyLandmarkVisit(offset);
        }
        return;
      default: {
        const exhaustive: never = kind;
        return exhaustive;
      }
    }
  }

  private playFantasyVistaTheme(
    notes: readonly number[],
    firstVisit: boolean,
    offset: number,
  ): void {
    const gain = firstVisit ? 0.108 : 0.059;
    const root = notes[0]!;
    this.scheduleTones(offset, [
      {
        startHz: midiToHz(root - 12),
        duration: firstVisit ? 0.9 : 0.66,
        attack: 0.06,
        gain: gain * 0.6,
        type: 'triangle',
        filterHz: 1020,
        shimmer: 0.28,
      },
      ...notes.map((note, index) => ({
        delay: 0.04 + index * (firstVisit ? 0.095 : 0.067),
        startHz: midiToHz(note),
        duration: index === notes.length - 1 ? 0.64 : 0.39,
        attack: 0.007,
        gain,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.17,
        pan: -0.28 + (0.56 * index) / (notes.length - 1),
        shimmer: 0.55,
      })),
    ]);
  }

  /** Gentler crystalline harp shimmer when revisiting the original fantasy landmarks. */
  private playFantasyLandmarkVisit(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.24, 2800, 7200, 0.032, 'highpass', 0.012, 1.2, 0.44, 0);
    const notes = [523.25, 659.25, 783.99, 1046.5, 1567.98];
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 261.63,
        duration: 0.44,
        attack: 0.02,
        gain: 0.075,
        type: 'triangle',
        filterHz: 1400,
        shimmer: 0.3,
      },
      ...notes.map((hz, i) => ({
        delay: i * 0.052,
        startHz: hz,
        duration: i === notes.length - 1 ? 0.56 : 0.32,
        attack: 0.004,
        gain: 0.092,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: -0.26 + (i / (notes.length - 1)) * 0.52,
        shimmer: 0.48,
      })),
    ]);
  }

  /** Eiffel Tower (France): Romantic Parisian waltz bell & musette accordion major-7th arpeggio. */
  private playEiffelTowerTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.74;
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.32 : 0.2,
      2800,
      7800,
      0.034 * scale,
      'highpass',
      0.015,
      1.2,
      0.48,
      0,
    );

    // Classic 3/4 Parisian waltz bass + dual-detuned musette accordion chord (Fmaj7 -> Cmaj9)
    const tones: ToneSpec[] = [
      {
        delay: 0,
        startHz: 174.61, // F3 waltz beat 1
        duration: 0.42,
        attack: 0.014,
        gain: 0.11 * scale,
        type: 'triangle',
        filterHz: 920,
        pan: -0.18,
        shimmer: 0.22,
      },
      {
        delay: 0.16,
        startHz: 440.0, // A4 musette reed A
        duration: 0.46,
        attack: 0.025,
        gain: 0.072 * scale,
        type: 'triangle',
        filterHz: 2100,
        detuneCents: -7,
        pan: -0.22,
        shimmer: 0.36,
      },
      {
        delay: 0.16,
        startHz: 440.0, // A4 musette reed B (+7 cents French chorus)
        duration: 0.46,
        attack: 0.025,
        gain: 0.072 * scale,
        type: 'triangle',
        filterHz: 2100,
        detuneCents: 7,
        pan: 0.22,
        shimmer: 0.36,
      },
      {
        delay: 0.32,
        startHz: 523.25, // C5 musette shimmer
        duration: 0.46,
        attack: 0.02,
        gain: 0.068 * scale,
        type: 'triangle',
        filterHz: 2300,
        detuneCents: 6,
        pan: 0.12,
        shimmer: 0.4,
      },
    ];

    // Sparkling Parisian waltz bell arpeggio (C5-E5-A5-G5-B5-C6-[E6])
    const waltzBells = isFirstDiscovery
      ? [523.25, 659.25, 880.0, 783.99, 987.77, 1046.5, 1318.51]
      : [523.25, 659.25, 880.0, 987.77, 1046.5];
    for (let i = 0; i < waltzBells.length; i++) {
      const hz = waltzBells[i]!;
      tones.push({
        delay: 0.04 + i * 0.082,
        startHz: hz,
        duration: i >= waltzBells.length - 1 ? 0.64 : 0.34,
        attack: 0.004,
        gain: (i >= waltzBells.length - 1 ? 0.125 : 0.105) * scale,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.2,
        pan: -0.3 + (i / Math.max(1, waltzBells.length - 1)) * 0.6,
        shimmer: 0.5,
      });
    }

    this.scheduleTones(offset, tones);
  }

  /** Great Pyramid of Giza (Egypt): Mystical Egyptian D Hijaz plucked oud-harp + warm desert shimmer. */
  private playGreatPyramidTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.74;
    // Warm golden desert breeze shimmer
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.44 : 0.28,
      620,
      1550,
      0.044 * scale,
      'bandpass',
      0.045,
      1.6,
      0.38,
      0,
    );

    const tones: ToneSpec[] = [
      // Ancient temple drone: D3 + A3 perfect fifth
      {
        delay: 0,
        startHz: 146.83, // D3
        duration: isFirstDiscovery ? 0.96 : 0.66,
        attack: 0.05,
        gain: 0.12 * scale,
        type: 'triangle',
        filterHz: 780,
        endFilterHz: 1350,
        pan: -0.2,
        shimmer: 0.28,
      },
      {
        delay: 0.03,
        startHz: 220.0, // A3
        duration: isFirstDiscovery ? 0.9 : 0.62,
        attack: 0.06,
        gain: 0.088 * scale,
        type: 'triangle',
        filterHz: 960,
        endFilterHz: 1500,
        pan: 0.2,
        shimmer: 0.32,
      },
    ];

    // D Hijaz scale oud-harp plucks: D5 -> Eb5 -> F#5 -> G5 -> A5 -> F#5 -> D6
    const hijazNotes = isFirstDiscovery
      ? [587.33, 622.25, 739.99, 783.99, 880.0, 739.99, 1174.66]
      : [587.33, 622.25, 739.99, 880.0, 1174.66];
    for (let i = 0; i < hijazNotes.length; i++) {
      const hz = hijazNotes[i]!;
      const isLast = i === hijazNotes.length - 1;
      tones.push({
        delay: 0.04 + i * 0.085,
        startHz: hz,
        duration: isLast ? 0.66 : 0.3,
        attack: 0.003,
        gain: (isLast ? 0.125 : 0.115) * scale,
        type: 'triangle',
        filterHz: 2700,
        endFilterHz: 850,
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: (i % 2 === 0 ? -1 : 1) * 0.24,
        shimmer: 0.42,
      });
    }

    if (isFirstDiscovery) {
      // Golden capstone desert chime sparkle
      tones.push({
        delay: 0.56,
        startHz: 1760.0, // A6
        duration: 0.54,
        attack: 0.006,
        gain: 0.072 * scale,
        type: 'sine',
        overtoneRatio: 1.5,
        overtoneGain: 0.14,
        pan: 0.18,
        shimmer: 0.54,
      });
    }

    this.scheduleTones(offset, tones);
  }

  /** Great Wall (China): Majestic East Asian D-pentatonic guzheng sweep + deep resonant temple gong. */
  private playGreatWallTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.74;
    // Bronze gong air bloom
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.52 : 0.3,
      240,
      780,
      0.056 * scale,
      'bandpass',
      0.012,
      1.3,
      0.34,
      0,
    );

    const tones: ToneSpec[] = [
      // Deep resonant temple gong fundamental + bronze shimmer partials
      {
        delay: 0,
        startHz: 73.42, // D2 deep gong body
        endHz: 72.5,
        duration: isFirstDiscovery ? 1.15 : 0.76,
        attack: 0.015,
        gain: 0.155 * scale,
        type: 'sine',
        filterHz: 320,
        shimmer: 0.14,
      },
      {
        delay: 0.008,
        startHz: 110.0, // A2 warm bronze fifth
        duration: isFirstDiscovery ? 1.0 : 0.68,
        attack: 0.02,
        gain: 0.1 * scale,
        type: 'triangle',
        filterHz: 680,
        endFilterHz: 260,
        detuneCents: 9,
        pan: -0.16,
        shimmer: 0.28,
      },
      {
        delay: 0.014,
        startHz: 207.65, // Inharmonic gong shimmer partial
        duration: isFirstDiscovery ? 0.85 : 0.55,
        attack: 0.022,
        gain: 0.055 * scale,
        type: 'sine',
        detuneCents: -11,
        pan: 0.22,
        shimmer: 0.4,
      },
    ];

    // Sweeping pentatonic guzheng glissando (D4-E4-F#4-A4-B4-D5-E5-F#5-A5-D6)
    const guzheng = isFirstDiscovery
      ? [293.66, 329.63, 369.99, 440.0, 493.88, 587.33, 659.25, 739.99, 880.0, 1174.66]
      : [440.0, 493.88, 587.33, 739.99, 880.0, 1174.66];
    for (let i = 0; i < guzheng.length; i++) {
      const hz = guzheng[i]!;
      const isLast = i === guzheng.length - 1;
      tones.push({
        delay: 0.05 + i * 0.044,
        startHz: hz,
        duration: isLast ? 0.72 : 0.34,
        attack: 0.003,
        gain: (isLast ? 0.125 : 0.1) * scale,
        type: 'triangle',
        filterHz: 3200,
        endFilterHz: 1050,
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: -0.36 + (i / Math.max(1, guzheng.length - 1)) * 0.72,
        shimmer: 0.46,
      });
    }

    this.scheduleTones(offset, tones);
  }

  /** Taj Mahal (India): Ethereal sitar-like modal Kalyan drone + gliding meend + crystalline temple bells. */
  private playTajMahalTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.74;
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.36 : 0.22,
      3200,
      8600,
      0.028 * scale,
      'highpass',
      0.02,
      1.3,
      0.5,
      0,
    );

    const tones: ToneSpec[] = [
      // Ethereal tanpura / sitar modal drone (C3 + G3 + C4 with sympathetic shimmer)
      {
        delay: 0,
        startHz: 130.81, // Sa (C3)
        duration: isFirstDiscovery ? 1.05 : 0.72,
        attack: 0.06,
        gain: 0.105 * scale,
        type: 'triangle',
        filterHz: 950,
        pan: -0.22,
        shimmer: 0.32,
      },
      {
        delay: 0.02,
        startHz: 196.0, // Pa (G3)
        duration: isFirstDiscovery ? 1.0 : 0.68,
        attack: 0.07,
        gain: 0.075 * scale,
        type: 'sawtooth',
        filterHz: 1200,
        endFilterHz: 680,
        detuneCents: 6,
        pan: 0.22,
        shimmer: 0.38,
      },
      {
        delay: 0.04,
        startHz: 261.63, // Upper Sa (C4)
        duration: isFirstDiscovery ? 0.94 : 0.64,
        attack: 0.06,
        gain: 0.068 * scale,
        type: 'triangle',
        filterHz: 1550,
        detuneCents: -6,
        shimmer: 0.4,
      },
      // Sitar-like gliding meend melody (Raga Kalyan: G4->A4, B4->C5, F#5->G5, B5->C6)
      {
        delay: 0.06,
        startHz: 392.0,
        endHz: 440.0,
        duration: 0.26,
        attack: 0.006,
        gain: 0.1 * scale,
        type: 'sawtooth',
        filterHz: 2100,
        endFilterHz: 950,
        pan: -0.24,
        shimmer: 0.44,
      },
      {
        delay: 0.18,
        startHz: 493.88,
        endHz: 523.25,
        duration: 0.28,
        attack: 0.006,
        gain: 0.105 * scale,
        type: 'sawtooth',
        filterHz: 2250,
        endFilterHz: 1050,
        pan: 0.18,
        shimmer: 0.46,
      },
      {
        delay: 0.31,
        startHz: 739.99, // Tivra Ma (F#5 -> G5)
        endHz: 783.99,
        duration: 0.36,
        attack: 0.006,
        gain: 0.11 * scale,
        type: 'triangle',
        filterHz: 2600,
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: -0.14,
        shimmer: 0.5,
      },
      // Crystalline Indian temple bells (manjira / ghanta)
      {
        delay: 0.42,
        startHz: 1567.98, // G6
        duration: 0.62,
        attack: 0.003,
        gain: 0.095 * scale,
        type: 'sine',
        overtoneRatio: 2.75,
        overtoneGain: 0.18,
        pan: -0.28,
        shimmer: 0.56,
      },
      {
        delay: 0.5,
        startHz: 2093.0, // C7
        duration: 0.68,
        attack: 0.003,
        gain: 0.088 * scale,
        type: 'sine',
        overtoneRatio: 2.75,
        overtoneGain: 0.15,
        pan: 0.28,
        shimmer: 0.58,
      },
    ];

    if (isFirstDiscovery) {
      tones.push({
        delay: 0.44,
        startHz: 987.77,
        endHz: 1046.5,
        duration: 0.52,
        attack: 0.008,
        gain: 0.095 * scale,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.18,
        shimmer: 0.54,
      });
    }

    this.scheduleTones(offset, tones);
  }

  /** Roman Colosseum (Italy): Noble Roman brass fifths & triumphant classical fanfare chord. */
  private playRomanColosseumTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.72;
    const tones: ToneSpec[] = [
      // Noble brass fifth pedal (C3 + G3)
      {
        delay: 0,
        startHz: 130.81,
        duration: isFirstDiscovery ? 0.98 : 0.68,
        attack: 0.04,
        gain: 0.125 * scale,
        type: 'triangle',
        filterHz: 1050,
        endFilterHz: 2100,
        pan: -0.24,
        shimmer: 0.26,
      },
      {
        delay: 0.015,
        startHz: 196.0,
        duration: isFirstDiscovery ? 0.94 : 0.65,
        attack: 0.04,
        gain: 0.105 * scale,
        type: 'triangle',
        filterHz: 1200,
        endFilterHz: 2300,
        pan: 0.24,
        shimmer: 0.28,
      },
      // Triumphant Roman trumpet phrase: G4 -> C5 -> E5 -> heroic C-G-C chord
      {
        delay: 0,
        startHz: 392.0, // G4
        duration: 0.14,
        attack: 0.01,
        gain: 0.115 * scale,
        type: 'sawtooth',
        filterHz: 1450,
        endFilterHz: 2200,
        pan: -0.18,
        shimmer: 0.3,
      },
      {
        delay: 0.12,
        startHz: 523.25, // C5
        duration: 0.16,
        attack: 0.01,
        gain: 0.125 * scale,
        type: 'sawtooth',
        filterHz: 1650,
        endFilterHz: 2500,
        pan: 0.16,
        shimmer: 0.34,
      },
      {
        delay: 0.25,
        startHz: 659.25, // E5
        duration: 0.17,
        attack: 0.01,
        gain: 0.125 * scale,
        type: 'triangle',
        filterHz: 2600,
        overtoneRatio: 2,
        overtoneGain: 0.15,
        pan: -0.12,
        shimmer: 0.36,
      },
      // Triumphant classical brass chord cadence
      {
        delay: 0.38,
        startHz: 783.99, // G5
        duration: isFirstDiscovery ? 0.68 : 0.46,
        attack: 0.016,
        gain: 0.12 * scale,
        type: 'triangle',
        filterHz: 2800,
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: -0.22,
        shimmer: 0.42,
      },
      {
        delay: 0.39,
        startHz: 1046.5, // C6
        duration: isFirstDiscovery ? 0.72 : 0.48,
        attack: 0.016,
        gain: 0.115 * scale,
        type: 'sine',
        overtoneRatio: 1.5,
        overtoneGain: 0.14,
        pan: 0.22,
        shimmer: 0.46,
      },
    ];

    if (isFirstDiscovery) {
      // Ceremonial timpani roll punch on cadence
      tones.push({
        delay: 0.37,
        startHz: 130.81,
        endHz: 65.41,
        duration: 0.24,
        attack: 0.005,
        gain: 0.16,
        type: 'sine',
        shimmer: 0,
      });
    }

    this.scheduleTones(offset, tones);
  }

  /** Statue of Liberty (USA): Uplifting Eb-major orchestral brass swell + bright New York harbor bell chimes. */
  private playStatueOfLibertyTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.74;
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.38 : 0.22,
      2000,
      6800,
      0.036 * scale,
      'highpass',
      0.02,
      1.2,
      0.44,
      0,
    );

    const brassSwell = [155.56, 233.08, 311.13, 392.0]; // Eb3-Bb3-Eb4-G4 warm uplifting anthem pad
    const harborBells = isFirstDiscovery
      ? [932.33, 1244.51, 1567.98, 1864.66] // Bb5-Eb6-G6-Bb6
      : [932.33, 1244.51, 1567.98];

    const tones: ToneSpec[] = [
      ...brassSwell.map((hz, i) => ({
        delay: i * 0.022,
        startHz: hz,
        duration: isFirstDiscovery ? 0.94 : 0.64,
        attack: 0.085,
        gain: (i < 2 ? 0.11 : 0.088) * scale,
        type: 'triangle' as const,
        filterHz: 880 + i * 240,
        endFilterHz: 2400 + i * 320,
        detuneCents: (i % 2 === 0 ? -1 : 1) * 5,
        pan: (i % 2 === 0 ? -1 : 1) * 0.26,
        shimmer: 0.36,
      })),
      // Bright New York harbor bell chimes
      ...harborBells.map((hz, i) => ({
        delay: 0.14 + i * 0.105,
        startHz: hz,
        duration: i === harborBells.length - 1 ? 0.68 : 0.38,
        attack: 0.004,
        gain: (i === harborBells.length - 1 ? 0.125 : 0.108) * scale,
        type: 'sine' as const,
        overtoneRatio: 2.5,
        overtoneGain: 0.16,
        pan: -0.28 + (i / Math.max(1, harborBells.length - 1)) * 0.56,
        shimmer: 0.52,
      })),
    ];

    this.scheduleTones(offset, tones);
  }

  /** Sydney Opera House (Australia): Sweeping oceanic A-major symphony arpeggio + shimmering harbor chime. */
  private playSydneyOperaTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.74;
    // Ocean harbor breeze sweep
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.44 : 0.26,
      540,
      2200,
      0.044 * scale,
      'bandpass',
      0.04,
      1.4,
      0.42,
      0,
    );

    const strings = [220.0, 329.63, 440.0]; // A3-E4-A4 luminous symphonic strings
    const arpeggio = isFirstDiscovery
      ? [440.0, 554.37, 659.25, 880.0, 987.77, 1108.73, 1318.51, 1760.0]
      : [440.0, 659.25, 880.0, 1108.73, 1318.51];

    const tones: ToneSpec[] = [
      ...strings.map((hz, i) => ({
        delay: i * 0.018,
        startHz: hz,
        duration: isFirstDiscovery ? 0.92 : 0.62,
        attack: 0.07,
        gain: 0.092 * scale,
        type: 'triangle' as const,
        filterHz: 1100 + i * 280,
        endFilterHz: 2500,
        detuneCents: (i % 2 === 0 ? -1 : 1) * 4,
        pan: (i - 1) * 0.24,
        shimmer: 0.38,
      })),
      // Sweeping oceanic symphony harp/strings arpeggio
      ...arpeggio.map((hz, i) => ({
        delay: 0.04 + i * 0.056,
        startHz: hz,
        duration: i >= arpeggio.length - 1 ? 0.72 : 0.36,
        attack: 0.005,
        gain: (i >= arpeggio.length - 1 ? 0.12 : 0.105) * scale,
        type: (i >= arpeggio.length - 2 ? 'sine' : 'triangle') as OscillatorType,
        filterHz: i >= arpeggio.length - 2 ? undefined : 2800,
        overtoneRatio: 2,
        overtoneGain: 0.18,
        pan: -0.34 + (i / Math.max(1, arpeggio.length - 1)) * 0.68,
        shimmer: 0.5,
      })),
      // Sparkling Sydney Harbour apex chime
      {
        delay: 0.06 + arpeggio.length * 0.056,
        startHz: 1318.51,
        duration: 0.58,
        attack: 0.005,
        gain: 0.095 * scale,
        type: 'sine',
        overtoneRatio: 1.5,
        overtoneGain: 0.16,
        pan: 0.22,
        shimmer: 0.56,
      },
    ];

    this.scheduleTones(offset, tones);
  }

  /** Ha Long Bay (Vietnam): Poetic Vietnamese pentatonic đàn tranh & đàn bầu bending chime + emerald water sparkle. */
  private playHaLongBayTheme(isFirstDiscovery: boolean, offset = 0): void {
    const scale = isFirstDiscovery ? 1.0 : 0.76;
    // Gentle emerald bay water ripple shimmer
    this.scheduleNoiseBurst(
      offset,
      isFirstDiscovery ? 0.42 : 0.26,
      900,
      2750,
      0.038 * scale,
      'bandpass',
      0.03,
      1.5,
      0.46,
      0,
    );

    // Vietnamese pentatonic (G-A-C-D-E-G-C) đàn tranh zither cascade
    const danTranh = isFirstDiscovery
      ? [392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 1046.5]
      : [523.25, 587.33, 659.25, 783.99, 1046.5];

    const tones: ToneSpec[] = [
      // Calm emerald water drone (G3 + D4)
      {
        delay: 0,
        startHz: 196.0,
        duration: isFirstDiscovery ? 0.96 : 0.66,
        attack: 0.05,
        gain: 0.095 * scale,
        type: 'sine',
        pan: -0.2,
        shimmer: 0.3,
      },
      ...danTranh.map((hz, i) => ({
        delay: 0.03 + i * 0.058,
        startHz: hz,
        duration: i === danTranh.length - 1 ? 0.62 : 0.34,
        attack: 0.003,
        gain: 0.11 * scale,
        type: 'triangle' as const,
        filterHz: 3000,
        endFilterHz: 1100,
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: -0.32 + (i / Math.max(1, danTranh.length - 1)) * 0.64,
        shimmer: 0.46,
      })),
      // Signature đàn bầu expressive harmonic pitch bend (G5 -> A5, then C6 -> D6)
      {
        delay: isFirstDiscovery ? 0.26 : 0.18,
        startHz: 783.99,
        endHz: 880.0,
        duration: 0.44,
        attack: 0.018,
        gain: 0.12 * scale,
        type: 'sine',
        pitchMode: 'exp',
        overtoneRatio: 2,
        overtoneGain: 0.18,
        pan: -0.14,
        shimmer: 0.54,
      },
      {
        delay: isFirstDiscovery ? 0.46 : 0.34,
        startHz: 1046.5,
        endHz: 1174.66,
        duration: 0.58,
        attack: 0.02,
        gain: 0.115 * scale,
        type: 'sine',
        pitchMode: 'exp',
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: 0.16,
        shimmer: 0.56,
      },
    ];

    if (isFirstDiscovery) {
      // Sparkling emerald water droplet harmonics
      tones.push(
        {
          delay: 0.54,
          startHz: 1318.51, // E6
          duration: 0.48,
          attack: 0.004,
          gain: 0.075 * scale,
          type: 'sine',
          pan: -0.24,
          shimmer: 0.58,
        },
        {
          delay: 0.62,
          startHz: 1567.98, // G6
          duration: 0.56,
          attack: 0.004,
          gain: 0.072 * scale,
          type: 'sine',
          pan: 0.24,
          shimmer: 0.6,
        },
      );
    }

    this.scheduleTones(offset, tones);
  }

  /** Grand royal orchestral fifth/octave swell + heraldic brass cadence + cascading celesta harp glissando on completing an Adventure Chapter. */
  playChapterComplete(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.52, 3000, 9600, 0.056, 'highpass', 0.014, 1.25, 0.55, 0);
    const padSwell = [130.81, 196.0, 261.63, 392.0, 523.25, 783.99]; // Layered C/G fifth+octave grand pad
    const herald = [523.25, 659.25, 783.99, 1046.5];
    const crownGliss = [1046.5, 1318.51, 1567.98, 1975.53, 2093.0, 2637.02, 3135.96];
    this.scheduleTones(offset, [
      // Rich orchestral fifth/octave harmonic swell
      ...padSwell.map((hz, i) => ({
        delay: i * 0.018,
        startHz: hz,
        duration: 1.15,
        attack: 0.11,
        gain: i < 2 ? 0.14 : 0.085,
        type: 'triangle' as const,
        filterHz: 850 + i * 260,
        endFilterHz: 2600 + i * 360,
        detuneCents: (i % 2 === 0 ? -1 : 1) * 6,
        pan: (i % 2 === 0 ? -1 : 1) * 0.34,
        shimmer: 0.4,
      })),
      // Triumphant heraldic brass/horn phrase
      ...herald.map((hz, i) => ({
        delay: 0.06 + i * 0.075,
        startHz: hz,
        duration: i === herald.length - 1 ? 0.92 : 0.45,
        attack: 0.008,
        gain: 0.14,
        type: 'triangle' as const,
        filterHz: 3200,
        overtoneRatio: 2,
        overtoneGain: 0.22,
        pan: (i % 2 === 0 ? -1 : 1) * 0.22,
        shimmer: 0.48,
      })),
      // Shimmering cascading crystalline harp & celesta crown glissando
      ...crownGliss.map((hz, i) => ({
        delay: 0.26 + i * 0.036,
        startHz: hz,
        duration: i >= crownGliss.length - 2 ? 0.88 : 0.44,
        attack: 0.004,
        gain: 0.105,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.18,
        pan: -0.38 + (i / (crownGliss.length - 1)) * 0.76,
        shimmer: 0.58,
      })),
    ]);
  }

  /** Dreamy ascending fairy harp & celesta arpeggio when a Guardian Fairy visits. */
  playFairyVisitStart(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.28, 2800, 6800, 0.042, 'highpass', 0.012, 1.3, 0.45, 0);
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98];
    this.scheduleTones(offset, [
      ...notes.map((hz, i) => ({
        delay: i * 0.048,
        startHz: hz,
        duration: i >= notes.length - 1 ? 0.52 : 0.3,
        attack: 0.004,
        gain: 0.115,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.16,
        pan: (i / (notes.length - 1)) * 0.56 - 0.28,
        shimmer: 0.46,
      })),
    ]);
  }

  /** Sweet twinkling 3-note magic wand blessing chime. */
  playFairyBlessing(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.14, 3200, 6200, 0.028, 'highpass', 0.008, 1.2, 0.4, 0);
    const chime = [987.77, 1318.51, 1567.98];
    this.scheduleTones(offset, [
      ...chime.map((hz, i) => ({
        delay: i * 0.045,
        startHz: hz,
        duration: 0.24,
        attack: 0.004,
        gain: 0.095,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: (i - 1) * 0.22,
        shimmer: 0.44,
      })),
    ]);
  }

  /** Rising shimmering magical glissando + warm swelling chord while the snake transforms. */
  playPrincessTransform(offset = 0): void {
    this.scheduleNoiseBurst(offset, 1.2, 1200, 7600, 0.05, 'bandpass', 0.35, 1.6, 0.5, -0.2);
    this.scheduleNoiseBurst(offset + 0.2, 1.0, 2400, 8200, 0.036, 'highpass', 0.3, 1.2, 0.5, 0.2);
    const gliss = [
      392.0, 440.0, 523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98,
      1760.0,
    ];
    this.scheduleTones(offset, [
      // Warm swelling pad chord (C major add9)
      ...[261.63, 329.63, 392.0, 587.33].map((hz, i) => ({
        delay: 0,
        startHz: hz,
        duration: 1.5,
        attack: 0.55,
        gain: 0.06,
        type: 'triangle' as const,
        filterHz: 1800,
        pan: (i - 1.5) * 0.18,
        shimmer: 0.4,
      })),
      // Ascending sparkle glissando
      ...gliss.map((hz, i) => ({
        delay: 0.05 + i * 0.11,
        startHz: hz,
        duration: 0.32,
        attack: 0.004,
        gain: 0.085,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: Math.sin(i * 0.9) * 0.4,
        shimmer: 0.5,
      })),
    ]);
  }

  /** Glorious sparkling bell fanfare when the Fairy Princess is revealed. */
  playPrincessReveal(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.5, 3000, 9000, 0.06, 'highpass', 0.01, 1.3, 0.5, 0);
    const chord = [523.25, 659.25, 783.99, 1046.5];
    const bells = [1318.51, 1567.98, 2093.0, 2637.02, 3135.96];
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 130.81,
        endHz: 130.81,
        duration: 0.9,
        attack: 0.02,
        gain: 0.13,
        type: 'sine',
        shimmer: 0.1,
      },
      ...chord.map((hz, i) => ({
        delay: 0,
        startHz: hz,
        duration: 1.1,
        attack: 0.01,
        gain: 0.09,
        type: 'triangle' as const,
        filterHz: 3000,
        endFilterHz: 1600,
        pan: (i - 1.5) * 0.2,
        shimmer: 0.48,
      })),
      ...bells.map((hz, i) => ({
        delay: 0.12 + i * 0.07,
        startHz: hz,
        duration: 0.6,
        attack: 0.003,
        gain: 0.075,
        type: 'sine' as const,
        overtoneRatio: 2.75,
        overtoneGain: 0.12,
        pan: (i % 2 === 0 ? -1 : 1) * 0.3,
        shimmer: 0.55,
      })),
    ]);
  }

  /** Gentle descending harp & sparkle while the princess turns back into the snake. */
  playPrincessReturn(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.6, 6000, 1800, 0.035, 'bandpass', 0.05, 1.4, 0.45, 0);
    const notes = [1567.98, 1318.51, 1174.66, 987.77, 783.99, 659.25, 523.25];
    this.scheduleTones(offset, [
      ...notes.map((hz, i) => ({
        delay: i * 0.07,
        startHz: hz,
        duration: i === notes.length - 1 ? 0.5 : 0.26,
        attack: 0.005,
        gain: 0.085,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.1,
        pan: 0.3 - i * 0.1,
        shimmer: 0.44,
      })),
    ]);
  }

  /** Cheerful twinkle when the princess completes a sightseeing lap around a castle. */
  playPrincessTourLap(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.22, 3200, 7000, 0.04, 'highpass', 0.01, 1.2, 0.45, 0);
    const notes = [783.99, 987.77, 1174.66, 1567.98];
    this.scheduleTones(offset, [
      ...notes.map((hz, i) => ({
        delay: i * 0.06,
        startHz: hz,
        duration: i === notes.length - 1 ? 0.45 : 0.22,
        attack: 0.004,
        gain: 0.1,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: (i - 1.5) * 0.2,
        shimmer: 0.46,
      })),
    ]);
  }

  /** Soft descending lullaby harp glissando when a Guardian Fairy waves goodbye. */
  playFairyVisitEnd(offset = 0): void {
    const notes = [1318.51, 1174.66, 987.77, 783.99];
    this.scheduleTones(offset, [
      ...notes.map((hz, i) => ({
        delay: i * 0.06,
        startHz: hz,
        duration: i === notes.length - 1 ? 0.42 : 0.24,
        attack: 0.006,
        gain: 0.09,
        type: 'sine' as const,
        overtoneRatio: 2,
        overtoneGain: 0.1,
        pan: 0.24 - i * 0.16,
        shimmer: 0.42,
      })),
    ]);
  }

  /** Bubbly ocean chime when entering the Mermaid Palace. */
  playMermaidPalaceEnter(offset = 0): void {
    // 1) Rising bubbly water droplet chirps
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 420.0,
        endHz: 780.0,
        duration: 0.09,
        attack: 0.005,
        gain: 0.12,
        type: 'sine',
        pan: -0.18,
      },
      {
        delay: 0.045,
        startHz: 520.0,
        endHz: 960.0,
        duration: 0.08,
        attack: 0.004,
        gain: 0.13,
        type: 'sine',
        pan: 0.18,
      },
      {
        delay: 0.095,
        startHz: 650.0,
        endHz: 1200.0,
        duration: 0.07,
        attack: 0.003,
        gain: 0.14,
        type: 'sine',
        pan: -0.08,
      },
    ]);

    // 2) Gentle ocean wave splash shimmer
    this.scheduleNoiseBurst(offset + 0.02, 0.28, 900, 2800, 0.048, 'bandpass', 0.012, 1.4, 0.35, 0);

    // 3) Ethereal ocean crystal bell chime (Aquamarine sea chord): F5, A5, C6, E6, A6
    const oceanNotes = [698.46, 880.0, 1046.5, 1318.51, 1760.0];
    this.scheduleTones(offset + 0.08, [
      {
        delay: 0,
        startHz: 174.61,
        endHz: 174.61,
        duration: 0.35,
        attack: 0.02,
        gain: 0.12,
        type: 'sine',
      },
      ...oceanNotes.map((hz, i) => ({
        delay: i * 0.055,
        startHz: hz,
        duration: i === oceanNotes.length - 1 ? 0.55 : 0.32,
        attack: 0.004,
        gain: 0.12,
        type: 'sine' as const,
        overtoneRatio: 3,
        overtoneGain: 0.12,
        pan: (i % 2 === 0 ? -1 : 1) * 0.2,
        shimmer: 0.55,
      })),
    ]);
  }

  /** Slow gentle step / rumble when near a wandering roaming monster. */
  playRoamingMonsterStep(distance: number, offset = 0): void {
    const normDist = Math.max(0, Math.min(24, distance));
    const intensity = 1 - normDist / 24;
    const stepGain = Math.max(0.02, Math.min(0.12, intensity * 0.12));

    // Soft low ground rumble step
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 75.0,
        endHz: 42.0,
        duration: 0.24,
        attack: 0.014,
        gain: stepGain,
        type: 'triangle',
        filterHz: 200,
        endFilterHz: 80,
      },
    ]);

    // Earthy soft rustle
    this.scheduleNoiseBurst(offset, 0.16, 260, 90, stepGain * 0.45, 'lowpass', 0.018, 1.2, 0.15, 0);
  }

  /** Thunderous monster lightning strike boom with crackle and earth-shaking rumble. */
  playMonsterStrike(offset = 0): void {
    // Sharp high crackle + dense mid bandpass punch + rolling low bass boom
    this.scheduleNoiseBurst(offset, 0.12, 2800, 6000, 0.08, 'highpass', 0.002, 1.5, 0.4, -0.2);
    this.scheduleNoiseBurst(
      offset + 0.02,
      0.25,
      800,
      2200,
      0.12,
      'bandpass',
      0.006,
      1.8,
      0.35,
      0.2,
    );
    this.scheduleNoiseBurst(offset + 0.06, 0.55, 450, 90, 0.15, 'lowpass', 0.018, 1.2, 0.2, 0);

    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 2200.0,
        endHz: 440.0,
        duration: 0.1,
        attack: 0.002,
        gain: 0.18,
        type: 'sawtooth',
        filterHz: 3000,
        endFilterHz: 1200,
      },
      {
        delay: 0.02,
        startHz: 140.0,
        endHz: 38.0, // Sub-bass heavy impact
        duration: 0.48,
        attack: 0.005,
        gain: 0.24,
        type: 'sine',
        filterHz: 350,
        endFilterHz: 80,
      },
      {
        delay: 0.05,
        startHz: 98.0,
        endHz: 45.0,
        duration: 0.38,
        attack: 0.01,
        gain: 0.18,
        type: 'triangle',
        filterHz: 250,
      },
    ]);
  }

  /** Menacing low wing-whoosh of the monster flying right behind the player. */
  playMonsterWingWhoosh(distance?: number, offset = 0): void {
    const proximity =
      distance != null && Number.isFinite(distance)
        ? Math.max(0.35, Math.min(1.0, 1.0 - distance / 28))
        : 0.8;

    // Atmospheric rushing wind with downward pitch sweep
    this.scheduleNoiseBurst(
      offset,
      0.48,
      480 * proximity,
      110,
      0.15 * proximity,
      'lowpass',
      0.12,
      1.3,
      0.2,
      -0.1,
    );

    // Deep aerodynamic wing stroke pulse (88Hz -> 44Hz)
    this.scheduleTones(offset, [
      {
        delay: 0.04,
        startHz: 88.0,
        endHz: 44.0,
        duration: 0.42,
        attack: 0.08,
        gain: 0.18 * proximity,
        type: 'sine',
        filterHz: 220,
        endFilterHz: 80,
        pan: -0.05,
      },
    ]);
  }

  /** Menacing pursuit snarl / roar as the monster actively chases the player within 25 units. */
  playMonsterPursuitRoar(distance?: number, offset = 0): void {
    const proximity =
      distance != null && Number.isFinite(distance)
        ? Math.max(0.4, Math.min(1.0, 1.0 - distance / 28))
        : 0.85;

    // Aggressive snarling bandpass noise sweep
    this.scheduleNoiseBurst(
      offset,
      0.55,
      420,
      160,
      0.13 * proximity,
      'bandpass',
      0.04,
      2.0,
      0.25,
      0.1,
    );

    // Guttural dual sawtooth roar with pitch bend (104Hz -> 55Hz)
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 104.0,
        endHz: 55.0,
        duration: 0.52,
        attack: 0.03,
        gain: 0.2 * proximity,
        type: 'sawtooth',
        filterHz: 460,
        endFilterHz: 180,
        pan: -0.1,
      },
      {
        delay: 0.04,
        startHz: 146.83,
        endHz: 73.42,
        duration: 0.46,
        attack: 0.04,
        gain: 0.14 * proximity,
        type: 'sawtooth',
        filterHz: 520,
        endFilterHz: 220,
        pan: 0.12,
      },
    ]);
  }

  /** Impact/deflection sound when monster hits the shelter forcefield dome. */
  playMonsterShieldDeflect(offset = 0): void {
    // 1) Heavy concussive impact thud: sub-bass pulse
    this.scheduleNoiseBurst(offset, 0.18, 120, 480, 0.16, 'lowpass', 0.005, 1.4, 0.15, 0);

    // 2) Electric spark deflection sizzle ripples
    this.scheduleNoiseBurst(
      offset + 0.02,
      0.28,
      2200,
      5600,
      0.11,
      'highpass',
      0.008,
      1.8,
      0.45,
      0.15,
    );

    // 3) Resonant crystalline forcefield barrier tones (C6, G6, C7 shimmer)
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 180.0,
        endHz: 42.0, // Sub-impact boom
        duration: 0.32,
        attack: 0.003,
        gain: 0.22,
        type: 'sine',
        filterHz: 280,
      },
      {
        delay: 0.015,
        startHz: 1046.5, // C6 forcefield glass chime
        endHz: 1108.73,
        duration: 0.38,
        attack: 0.004,
        gain: 0.16,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: -0.18,
        shimmer: 0.42,
      },
      {
        delay: 0.045,
        startHz: 1567.98, // G6 harmonic deflection ring
        duration: 0.45,
        attack: 0.004,
        gain: 0.14,
        type: 'triangle',
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: 0.18,
        shimmer: 0.48,
      },
      {
        delay: 0.08,
        startHz: 2093.0, // C7 high crystal ripple
        duration: 0.5,
        attack: 0.005,
        gain: 0.1,
        type: 'sine',
        pan: 0,
        shimmer: 0.55,
      },
    ]);
  }

  /**
   * Update periodic audio effects driven by GameState:
   * - Menacing wing-whoosh & pursuit roar when monster is within 25 units.
   * - Impact/deflection sound when monster hits the shelter forcefield dome.
   * - Gentle step/rumble when near roaming monsters within 22 units.
   */
  updateState(state: GameState): void {
    if (this.disposed || !this.enabled) return;
    if (state.phase !== 'playing') {
      this.prevBlockedByShelter = false;
      return;
    }

    const currentTick = state.elapsedTicks;

    // 0) Gentle step / rumble for nearby roaming monsters within 22 units
    const roaming = state.roamingMonsters;
    if (roaming && roaming.length > 0 && state.snake[0] && !state.inShelter) {
      const head = state.snake[0];
      let nearestDist = 999;
      for (const rm of roaming) {
        const d = Math.hypot(rm.x - head.x, rm.z - head.z);
        if (d < nearestDist) {
          nearestDist = d;
        }
      }
      if (nearestDist <= 22) {
        if (currentTick - this.lastRoamingMonsterStepTick >= 28) {
          this.lastRoamingMonsterStepTick = currentTick;
          this.playRoamingMonsterStep(nearestDist);
        }
      }
    }

    const monster = state.monsterEvent;
    if (!monster || monster.phase === 'idle') {
      this.prevBlockedByShelter = false;
      return;
    }

    // 1) Forcefield Dome Deflection Sound
    const isBlocked = Boolean(monster.isBlockedByShelter);
    if (isBlocked) {
      if (!this.prevBlockedByShelter || currentTick - this.lastDeflectTick >= 40) {
        this.lastDeflectTick = currentTick;
        this.playMonsterShieldDeflect();
      }
    }
    this.prevBlockedByShelter = isBlocked;

    // 2) Active Chase Wing-Whoosh & Pursuit Roar within 25 units
    let dist = monster.distanceToPlayer;
    if ((dist == null || !Number.isFinite(dist)) && monster.monsterPos && state.snake[0]) {
      dist = Math.hypot(
        monster.monsterPos.x - state.snake[0].x,
        monster.monsterPos.z - state.snake[0].z,
      );
    }

    if (dist != null && Number.isFinite(dist) && dist <= 25 && !state.inShelter && !isBlocked) {
      // Periodic wing-whoosh every 24 ticks (~1.2s at 20Hz)
      if (currentTick - this.lastWingWhooshTick >= 24) {
        this.lastWingWhooshTick = currentTick;
        this.playMonsterWingWhoosh(dist);
      }

      // Periodic pursuit roar every 65 ticks (~3.25s at 20Hz)
      if (currentTick - this.lastPursuitRoarTick >= 65) {
        this.lastPursuitRoarTick = currentTick;
        this.playMonsterPursuitRoar(dist);
      }
    }
  }

  /** Release cached buffers and close owned context if created standalone. */
  dispose(): void {
    this.disposed = true;
    this.noiseBuffer = null;
    this.teardownFxBus();
    this.lastPlayedAt.clear();
    this.lastFanfareAt = -1;
    this.lastAlertAt = -1;
    this.lastWingWhooshTick = -999;
    this.lastPursuitRoarTick = -999;
    this.lastDeflectTick = -999;
    this.lastRoamingMonsterStepTick = -999;
    this.lastLandmarkVisitAt = -Infinity;
    this.prevBlockedByShelter = false;
    if (this.ownsContext && this.context && this.context.state !== 'closed') {
      void this.context.close().catch(() => {});
    }
    this.context = null;
    this.destination = null;
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || !this.enabled) return null;
    if (this.context && this.context.state !== 'closed') {
      return this.context;
    }
    const Ctor = getSafeAudioContextConstructor();
    if (!Ctor) return null;
    try {
      const ctx = new Ctor();
      this.context = ctx;
      this.destination = ctx.destination;
      this.ownsContext = true;
      return ctx;
    } catch {
      return null;
    }
  }

  /** Stagger simultaneous identical or overlapping fanfare events by a few ms so voices stay clear. */
  private computeCascadeOffset(kind: GameEventKind, now: number): number {
    let offset = 0;
    const prev = this.lastPlayedAt.get(kind);

    if (kind === 'bot_chomp') {
      // Keep rapid 50ms chomps ultra-crisp (<= 15ms micro-stagger) and never delay bot_eaten or level_up.
      if (prev !== undefined && now - prev < 0.015) {
        offset = Math.min(0.015, Math.max(0, prev + 0.012 - now));
      }
      this.lastPlayedAt.set(kind, now + offset);
      return Math.max(0, offset);
    }

    if (prev !== undefined && now - prev < 0.04) {
      offset = Math.min(0.11, prev + 0.045 - now);
    }

    if (
      kind === 'quest_complete' ||
      kind === 'bot_eaten' ||
      kind === 'booster_activate' ||
      kind === 'shelter_discovered' ||
      kind === 'landmark_discovered' ||
      kind === 'castle_enter_interior'
    ) {
      this.lastFanfareAt = Math.max(this.lastFanfareAt, now + offset);
    } else if (
      kind === 'boss_defeated' ||
      kind === 'chapter_complete' ||
      kind === 'star_trail_complete'
    ) {
      if (now - this.lastFanfareAt < 0.25) {
        offset = Math.max(offset, this.lastFanfareAt + 0.24 - now);
      }
      // Reserve space for the victory / royal chapter fanfare before follow-up level_up chime
      this.lastFanfareAt = Math.max(this.lastFanfareAt, now + offset + 0.22);
    } else if (
      (kind === 'level_up' || kind === 'heart_gained') &&
      now - this.lastFanfareAt < 0.25
    ) {
      offset = Math.max(offset, this.lastFanfareAt + 0.26 - now);
      if (kind === 'heart_gained') {
        this.lastFanfareAt = Math.max(this.lastFanfareAt, now + offset);
      }
    }

    if (kind === 'eaten_by_bot') {
      this.lastAlertAt = Math.max(this.lastAlertAt, now + offset);
    } else if ((kind === 'heart_lost' || kind === 'gameover') && now - this.lastAlertAt < 0.18) {
      offset = Math.max(offset, this.lastAlertAt + 0.18 - now);
    }

    this.lastPlayedAt.set(kind, now + offset);
    return Math.max(0, offset);
  }

  private playEatFood(combo: number, offset = 0): void {
    const idx = Math.min(COMBO_PENTATONIC_SEMITONES.length - 1, Math.max(0, combo - 1));
    const semitones = COMBO_PENTATONIC_SEMITONES[idx] ?? 0;
    const freq = 523.25 * 2 ** (semitones / 12);

    const tones: ToneSpec[] = [
      {
        startHz: 142 + idx * 6,
        endHz: 70,
        duration: 0.055,
        attack: 0.003,
        gain: 0.11,
        type: 'sine',
        shimmer: 0,
      },
      {
        startHz: freq,
        duration: 0.24,
        attack: 0.004,
        gain: 0.2,
        type: 'sine',
        overtoneRatio: 3,
        overtoneGain: 0.14,
        shimmer: 0.26,
      },
    ];

    if (combo >= 2) {
      tones.push({
        delay: 0.024,
        startHz: freq * 1.5,
        duration: 0.16,
        attack: 0.004,
        gain: 0.055,
        type: 'sine',
        pan: -0.2,
        shimmer: 0.34,
      });
    }

    if (combo >= 3) {
      tones.push({
        delay: 0.042,
        startHz: freq * 2,
        duration: 0.17,
        attack: 0.004,
        gain: 0.072,
        type: 'sine',
        pan: 0.22,
        shimmer: 0.38,
      });
      this.scheduleNoiseBurst(
        offset + 0.01,
        0.05,
        2800,
        5000,
        0.025,
        'highpass',
        0.004,
        1.2,
        0.32,
        0.18,
      );
    }

    this.scheduleTones(offset, tones);
  }

  private playEatBonus(offset = 0): void {
    this.scheduleNoiseBurst(
      offset + 0.02,
      0.12,
      2400,
      5000,
      0.036,
      'highpass',
      0.006,
      1.2,
      0.36,
      0,
    );
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 145,
        endHz: 68,
        duration: 0.09,
        attack: 0.004,
        gain: 0.13,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0,
        startHz: 587.33,
        duration: 0.26,
        attack: 0.005,
        gain: 0.165,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: -0.22,
        shimmer: 0.34,
      },
      {
        delay: 0.052,
        startHz: 783.99,
        duration: 0.28,
        attack: 0.005,
        gain: 0.175,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.14,
        pan: 0.06,
        shimmer: 0.36,
      },
      {
        delay: 0.105,
        startHz: 1174.66,
        duration: 0.36,
        attack: 0.005,
        gain: 0.18,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: 0.24,
        shimmer: 0.4,
      },
      {
        delay: 0.14,
        startHz: 1567.98,
        duration: 0.28,
        attack: 0.005,
        gain: 0.075,
        type: 'sine',
        pan: -0.18,
        shimmer: 0.44,
      },
    ]);
  }

  private playShoot(form: SnakeForm, offset = 0): void {
    switch (form) {
      case 'dragon':
        // Phun Lửa Rồng: sub-bass fire punch + roaring filtered flame noise + crackle sparks
        this.scheduleNoiseBurst(
          offset,
          0.22,
          220,
          1650,
          0.105,
          'bandpass',
          0.016,
          1.4,
          0.28,
          -0.14,
        );
        this.scheduleNoiseBurst(
          offset + 0.04,
          0.16,
          1850,
          520,
          0.058,
          'lowpass',
          0.014,
          1.0,
          0.22,
          0.14,
        );
        this.scheduleNoiseBurst(
          offset + 0.045,
          0.065,
          2400,
          4600,
          0.048,
          'highpass',
          0.004,
          1.3,
          0.32,
          0.22,
        );
        this.scheduleTones(offset, [
          {
            startHz: 155,
            endHz: 68,
            duration: 0.14,
            attack: 0.004,
            gain: 0.16,
            type: 'sine',
            shimmer: 0,
          },
          {
            startHz: 165,
            endHz: 92,
            duration: 0.17,
            attack: 0.01,
            gain: 0.088,
            type: 'sawtooth',
            filterHz: 1050,
            endFilterHz: 460,
            shimmer: 0.14,
          },
          {
            delay: 0.022,
            startHz: 1950,
            endHz: 920,
            duration: 0.044,
            attack: 0.003,
            gain: 0.052,
            type: 'triangle',
            filterHz: 3400,
            pan: -0.26,
            shimmer: 0.34,
          },
          {
            delay: 0.068,
            startHz: 2580,
            endHz: 1180,
            duration: 0.044,
            attack: 0.003,
            gain: 0.048,
            type: 'triangle',
            filterHz: 3600,
            pan: 0.28,
            shimmer: 0.36,
          },
          {
            delay: 0.11,
            startHz: 3100,
            endHz: 1480,
            duration: 0.04,
            attack: 0.003,
            gain: 0.036,
            type: 'sine',
            pan: -0.15,
            shimmer: 0.4,
          },
        ]);
        return;

      case 'phoenix':
        // Phun Băng Giá: arctic wind rush + crisp crystal sub-puff + shimmering ice chime triad
        this.scheduleNoiseBurst(
          offset,
          0.21,
          1900,
          5200,
          0.072,
          'highpass',
          0.015,
          1.2,
          0.38,
          -0.2,
        );
        this.scheduleNoiseBurst(
          offset + 0.03,
          0.15,
          3800,
          1650,
          0.048,
          'bandpass',
          0.01,
          2.2,
          0.4,
          0.2,
        );
        this.scheduleTones(offset, [
          {
            delay: 0,
            startHz: 240,
            endHz: 115,
            duration: 0.1,
            attack: 0.004,
            gain: 0.1,
            type: 'sine',
            shimmer: 0.04,
          },
          {
            delay: 0,
            startHz: 1318.51,
            duration: 0.16,
            attack: 0.003,
            gain: 0.09,
            type: 'sine',
            overtoneRatio: 2.75,
            overtoneGain: 0.095,
            pan: -0.28,
            shimmer: 0.42,
          },
          {
            delay: 0.03,
            startHz: 1661.22,
            duration: 0.16,
            attack: 0.003,
            gain: 0.08,
            type: 'sine',
            overtoneRatio: 2.75,
            overtoneGain: 0.085,
            pan: 0.16,
            shimmer: 0.42,
          },
          {
            delay: 0.06,
            startHz: 1975.53,
            duration: 0.18,
            attack: 0.003,
            gain: 0.074,
            type: 'sine',
            overtoneRatio: 2.5,
            overtoneGain: 0.08,
            pan: -0.14,
            shimmer: 0.44,
          },
          {
            delay: 0.088,
            startHz: 2637.02,
            duration: 0.18,
            attack: 0.003,
            gain: 0.048,
            type: 'sine',
            pan: 0.32,
            shimmer: 0.48,
          },
        ]);
        return;

      case 'unicorn':
        // Phun Nước Xoáy: aquatic sub-pulse + pressurized hydro-jet + bubbly water cascade
        this.scheduleNoiseBurst(
          offset,
          0.19,
          420,
          2850,
          0.094,
          'bandpass',
          0.014,
          2.3,
          0.34,
          -0.18,
        );
        this.scheduleNoiseBurst(
          offset + 0.04,
          0.15,
          2100,
          620,
          0.056,
          'bandpass',
          0.01,
          1.5,
          0.34,
          0.18,
        );
        this.scheduleTones(offset, [
          {
            delay: 0,
            startHz: 195,
            endHz: 88,
            duration: 0.11,
            attack: 0.004,
            gain: 0.12,
            type: 'sine',
            shimmer: 0.04,
          },
          {
            delay: 0.004,
            startHz: 320,
            endHz: 860,
            duration: 0.065,
            attack: 0.003,
            gain: 0.125,
            type: 'sine',
            pan: -0.3,
            shimmer: 0.34,
          },
          {
            delay: 0.042,
            startHz: 460,
            endHz: 1140,
            duration: 0.062,
            attack: 0.003,
            gain: 0.105,
            type: 'sine',
            pan: 0.3,
            shimmer: 0.36,
          },
          {
            delay: 0.08,
            startHz: 610,
            endHz: 1460,
            duration: 0.06,
            attack: 0.003,
            gain: 0.086,
            type: 'sine',
            pan: -0.2,
            shimmer: 0.38,
          },
          {
            delay: 0.116,
            startHz: 780,
            endHz: 1820,
            duration: 0.058,
            attack: 0.003,
            gain: 0.065,
            type: 'sine',
            pan: 0.24,
            shimmer: 0.42,
          },
          {
            delay: 0.095,
            startHz: 1174.66,
            duration: 0.15,
            attack: 0.004,
            gain: 0.052,
            type: 'sine',
            shimmer: 0.44,
          },
        ]);
        return;

      case 'spirit':
        // Phun Tơ Phép: buoyant bounce + airy silk whoosh + elastic pluck + fairy twinkle cascade
        this.scheduleNoiseBurst(
          offset,
          0.14,
          1400,
          4800,
          0.062,
          'bandpass',
          0.008,
          1.8,
          0.38,
          -0.22,
        );
        this.scheduleNoiseBurst(
          offset + 0.03,
          0.12,
          3400,
          1300,
          0.04,
          'highpass',
          0.006,
          1.2,
          0.4,
          0.22,
        );
        this.scheduleTones(offset, [
          {
            delay: 0,
            startHz: 220,
            endHz: 110,
            duration: 0.09,
            attack: 0.004,
            gain: 0.095,
            type: 'sine',
            shimmer: 0.04,
          },
          {
            delay: 0,
            startHz: 520,
            endHz: 1620,
            duration: 0.072,
            attack: 0.003,
            gain: 0.09,
            type: 'triangle',
            filterHz: 3200,
            pan: -0.25,
            shimmer: 0.38,
          },
          {
            delay: 0.025,
            startHz: 293.66,
            endHz: 440,
            duration: 0.13,
            attack: 0.003,
            gain: 0.14,
            type: 'triangle',
            filterHz: 2200,
            overtoneRatio: 2,
            overtoneGain: 0.12,
            shimmer: 0.35,
          },
          {
            delay: 0.05,
            startHz: 880,
            duration: 0.11,
            attack: 0.003,
            gain: 0.075,
            type: 'sine',
            pan: 0.22,
            shimmer: 0.44,
          },
          {
            delay: 0.076,
            startHz: 1174.66,
            duration: 0.12,
            attack: 0.003,
            gain: 0.062,
            type: 'sine',
            pan: -0.2,
            shimmer: 0.46,
          },
          {
            delay: 0.102,
            startHz: 1318.51,
            duration: 0.13,
            attack: 0.003,
            gain: 0.05,
            type: 'sine',
            pan: 0.28,
            shimmer: 0.48,
          },
        ]);
        return;
    }
  }

  private playMorph(form: SnakeForm, offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.2, 1200, 4200, 0.052, 'bandpass', 0.015, 1.5, 0.38, 0);
    const notes = MORPH_CHORDS[form];
    const topNote = notes[notes.length - 1] ?? 783.99;
    const tones: ToneSpec[] = [
      {
        delay: 0,
        startHz: 140,
        endHz: 70,
        duration: 0.18,
        attack: 0.008,
        gain: 0.15,
        type: 'sine',
        shimmer: 0.04,
      },
      ...notes.map((hz, i) => ({
        delay: i * 0.036,
        startHz: hz,
        duration: 0.36,
        attack: 0.006,
        gain: 0.135,
        type: 'triangle' as const,
        filterHz: 2500,
        overtoneRatio: 2,
        overtoneGain: 0.1,
        pan: (i / Math.max(1, notes.length - 1)) * 0.64 - 0.32,
        shimmer: 0.4,
      })),
      {
        delay: notes.length * 0.036,
        startHz: topNote * 1.5,
        duration: 0.26,
        attack: 0.005,
        gain: 0.06,
        type: 'sine',
        pan: -0.24,
        shimmer: 0.46,
      },
      {
        delay: notes.length * 0.036 + 0.03,
        startHz: topNote * 2,
        duration: 0.28,
        attack: 0.005,
        gain: 0.052,
        type: 'sine',
        pan: 0.24,
        shimmer: 0.48,
      },
    ];
    this.scheduleTones(offset, tones);
  }

  private playDash(offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.22, 380, 2200, 0.115, 'bandpass', 0.018, 1.4, 0.28, -0.15);
    this.scheduleNoiseBurst(
      offset + 0.02,
      0.15,
      1800,
      4400,
      0.046,
      'highpass',
      0.012,
      1.1,
      0.34,
      0.18,
    );
    this.scheduleTones(offset, [
      {
        startHz: 175,
        endHz: 75,
        duration: 0.11,
        attack: 0.004,
        gain: 0.14,
        type: 'sine',
        shimmer: 0,
      },
      {
        startHz: 392,
        endHz: 659.25,
        duration: 0.17,
        attack: 0.012,
        gain: 0.072,
        type: 'sine',
        pan: -0.18,
        shimmer: 0.32,
      },
      {
        delay: 0.025,
        startHz: 587.33,
        endHz: 987.77,
        duration: 0.16,
        attack: 0.01,
        gain: 0.058,
        type: 'triangle',
        filterHz: 2600,
        pan: 0.18,
        shimmer: 0.36,
      },
    ]);
  }

  private playShieldActivate(offset = 0): void {
    this.scheduleTones(offset, [
      {
        startHz: 392,
        endHz: 783.99,
        duration: 0.16,
        attack: 0.008,
        gain: 0.15,
        type: 'sine',
      },
      {
        delay: 0.04,
        startHz: 523.25,
        duration: 0.44,
        attack: 0.015,
        gain: 0.11,
        type: 'sine',
      },
      {
        delay: 0.07,
        startHz: 783.99,
        duration: 0.42,
        attack: 0.015,
        gain: 0.1,
        type: 'sine',
      },
      {
        delay: 0.1,
        startHz: 1174.66,
        duration: 0.38,
        attack: 0.015,
        gain: 0.07,
        type: 'sine',
      },
    ]);
  }

  private playShieldBlock(offset = 0): void {
    this.scheduleTones(offset, [
      {
        startHz: 440,
        endHz: 880,
        duration: 0.08,
        attack: 0.004,
        gain: 0.19,
        type: 'sine',
      },
      {
        delay: 0.06,
        startHz: 783.99,
        endHz: 587.33,
        duration: 0.085,
        attack: 0.004,
        gain: 0.15,
        type: 'sine',
      },
      {
        delay: 0.105,
        startHz: 1174.66,
        duration: 0.14,
        attack: 0.004,
        gain: 0.09,
        type: 'sine',
      },
    ]);
  }

  /** Enemy bolt: short, low "pew" — clearly darker than the player's bright sprays. */
  private playBotShoot(spell: BotMagicKind, offset = 0): void {
    const base = spell === 'frost_orb' ? 880 : spell === 'fire_spread' ? 330 : 520;
    this.scheduleTones(offset, [
      {
        startHz: base,
        endHz: base * 0.5,
        duration: 0.11,
        attack: 0.003,
        gain: 0.09,
        type: 'square',
        filterHz: 1800,
        endFilterHz: 500,
      },
    ]);
  }

  /** Spell release: rising whoosh + a spell-specific tail (fire crackle / ice chime / arcane wobble). */
  private playBotSpellCast(spell: BotMagicKind, offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.2, 500, 2600, 0.05, 'bandpass', 0.04, 1.2, 0.2, 0.1);
    if (spell === 'frost_orb') {
      this.scheduleTones(offset, [
        {
          startHz: 1568,
          duration: 0.2,
          attack: 0.004,
          gain: 0.07,
          type: 'sine',
          overtoneRatio: 2.5,
          overtoneGain: 0.06,
        },
        { delay: 0.07, startHz: 2093, duration: 0.2, attack: 0.004, gain: 0.05, type: 'sine' },
      ]);
    } else if (spell === 'fire_spread') {
      this.scheduleTones(offset, [
        {
          startHz: 196,
          endHz: 392,
          duration: 0.2,
          attack: 0.01,
          gain: 0.1,
          type: 'sawtooth',
          filterHz: 900,
        },
      ]);
    } else {
      this.scheduleTones(offset, [
        {
          startHz: 392,
          endHz: 784,
          duration: 0.24,
          attack: 0.01,
          gain: 0.08,
          type: 'triangle',
          shimmer: 0.4,
        },
        {
          delay: 0.1,
          startHz: 466,
          endHz: 349,
          duration: 0.2,
          attack: 0.01,
          gain: 0.06,
          type: 'sine',
        },
      ]);
    }
  }

  /** Ouch! Thump + descending zap, distinctive but not frightening. */
  private playPlayerHitByMagic(spell: BotMagicKind, offset = 0): void {
    this.scheduleNoiseBurst(offset, 0.16, 2400, 400, 0.08, 'lowpass', 0.004, 1.0, 0.1, 0);
    this.scheduleTones(offset, [
      { startHz: 150, endHz: 60, duration: 0.2, attack: 0.003, gain: 0.26, type: 'sine' },
      {
        startHz: spell === 'frost_orb' ? 1318 : 880,
        endHz: spell === 'frost_orb' ? 988 : 330,
        duration: 0.16,
        attack: 0.003,
        gain: 0.12,
        type: 'triangle',
        filterHz: 2600,
      },
    ]);
  }

  private playHazardHit(offset = 0): void {
    this.scheduleTones(offset, [
      {
        startHz: 739.99,
        endHz: 587.33,
        duration: 0.085,
        attack: 0.003,
        gain: 0.15,
        type: 'triangle',
        filterHz: 2200,
      },
      {
        startHz: 1174.66,
        duration: 0.09,
        attack: 0.003,
        gain: 0.09,
        type: 'sine',
      },
    ]);
  }

  private playHazardDestroyed(offset = 0): void {
    this.scheduleTones(offset, [
      { startHz: 1318.51, duration: 0.13, attack: 0.003, gain: 0.1, type: 'sine' },
      { delay: 0.028, startHz: 1661.22, duration: 0.13, attack: 0.003, gain: 0.1, type: 'sine' },
      { delay: 0.056, startHz: 2093.0, duration: 0.14, attack: 0.003, gain: 0.09, type: 'sine' },
      {
        delay: 0.05,
        startHz: 783.99,
        duration: 0.22,
        attack: 0.005,
        gain: 0.15,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.1,
      },
      {
        delay: 0.105,
        startHz: 1046.5,
        duration: 0.28,
        attack: 0.005,
        gain: 0.16,
        type: 'sine',
      },
    ]);
  }

  private playBotHit(offset = 0): void {
    // Crisp crystal armor clink (filtered triangle + gentle crystalline chime)
    this.scheduleTones(offset, [
      {
        startHz: 880.0,
        endHz: 622.25,
        duration: 0.08,
        attack: 0.003,
        gain: 0.14,
        type: 'triangle',
        filterHz: 2600,
      },
      {
        delay: 0.01,
        startHz: 1318.51,
        duration: 0.13,
        attack: 0.003,
        gain: 0.1,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.1,
      },
      {
        delay: 0.032,
        startHz: 1975.53,
        duration: 0.1,
        attack: 0.003,
        gain: 0.06,
        type: 'sine',
      },
    ]);
  }

  private playBotChomp(streak: number, offset = 0): void {
    // Cheerful cartoon segment bite: sub-bass punch + juicy pop + filtered crunch + sparkle dust + 14-note rising marimba + fifth/octave sparkles
    const safeStreak = Number.isFinite(streak) ? Math.max(1, Math.floor(streak)) : 1;
    const idx = Math.min(CHOMP_PENTATONIC_SEMITONES.length - 1, safeStreak - 1);
    const semitones = CHOMP_PENTATONIC_SEMITONES[idx] ?? 0;
    const noteHz = 523.25 * 2 ** (semitones / 12);

    const popStartHz = 255 + idx * 14;
    const popEndHz = popStartHz * 2.15;
    const snapStartHz = 440 + idx * 18;
    const snapEndHz = 290 + idx * 12;
    const sparkleGain = 0.036 + Math.min(0.018, idx * 0.0015);
    const stereoFlip = safeStreak % 2 === 0 ? 0.2 : -0.2;

    this.scheduleNoiseBurst(
      offset,
      0.048,
      2200 + idx * 120,
      4400 + idx * 80,
      sparkleGain,
      'bandpass',
      0.004,
      1.3,
      0.28,
      stereoFlip,
    );

    const marimbaGain = idx >= 10 ? 0.125 : idx >= 6 ? 0.14 : 0.155;
    const tones: ToneSpec[] = [
      {
        startHz: 155 + idx * 5,
        endHz: 68,
        duration: 0.058,
        attack: 0.003,
        gain: 0.15,
        type: 'sine',
        shimmer: 0,
      },
      {
        startHz: popStartHz,
        endHz: popEndHz,
        duration: 0.055,
        attack: 0.003,
        gain: 0.15,
        type: 'sine',
        shimmer: 0.16,
      },
      {
        startHz: snapStartHz,
        endHz: snapEndHz,
        duration: 0.052,
        attack: 0.003,
        gain: 0.092,
        type: 'triangle',
        filterHz: 1850,
        shimmer: 0.18,
      },
      {
        delay: 0.01,
        startHz: noteHz,
        duration: 0.145,
        attack: 0.003,
        gain: marimbaGain,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: idx >= 10 ? 0.035 : 0.095,
        pan: stereoFlip * 0.7,
        shimmer: 0.3,
      },
    ];

    if (safeStreak >= 2) {
      tones.push({
        delay: 0.02,
        startHz: noteHz * 1.5,
        duration: 0.115,
        attack: 0.003,
        gain: idx >= 10 ? 0.038 : 0.054,
        type: 'sine',
        filterHz: 4200,
        pan: -stereoFlip,
        shimmer: 0.34,
      });
    }

    if (safeStreak >= 4) {
      tones.push({
        delay: 0.028,
        startHz: noteHz * 2,
        duration: 0.13,
        attack: 0.003,
        gain: idx >= 10 ? 0.044 : 0.064,
        type: 'sine',
        filterHz: 4500,
        pan: stereoFlip,
        shimmer: 0.38,
      });
    }

    this.scheduleTones(offset, tones);
  }

  private playBotEaten(offset = 0): void {
    // Playful cartoon gulp/chomp + sub-bass victory thump + uplifting Cmaj9 power-up chord
    this.scheduleNoiseBurst(offset + 0.03, 0.16, 650, 3000, 0.058, 'bandpass', 0.01, 1.4, 0.34, 0);
    this.scheduleTones(offset, [
      {
        startHz: 145,
        endHz: 58,
        duration: 0.15,
        attack: 0.004,
        gain: 0.2,
        type: 'sine',
        shimmer: 0,
      },
      {
        startHz: 260,
        endHz: 580,
        duration: 0.068,
        attack: 0.003,
        gain: 0.18,
        type: 'sine',
        shimmer: 0.2,
      },
      {
        delay: 0.048,
        startHz: 523.25,
        endHz: 392.0,
        duration: 0.065,
        attack: 0.003,
        gain: 0.125,
        type: 'triangle',
        filterHz: 1650,
        shimmer: 0.24,
      },
      {
        delay: 0.095,
        startHz: 523.25,
        duration: 0.18,
        attack: 0.004,
        gain: 0.135,
        type: 'triangle',
        filterHz: 2400,
        pan: -0.24,
        shimmer: 0.36,
      },
      {
        delay: 0.13,
        startHz: 659.25,
        duration: 0.2,
        attack: 0.004,
        gain: 0.135,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.1,
        pan: -0.08,
        shimmer: 0.38,
      },
      {
        delay: 0.165,
        startHz: 783.99,
        duration: 0.22,
        attack: 0.004,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.1,
        pan: 0.12,
        shimmer: 0.4,
      },
      {
        delay: 0.2,
        startHz: 1046.5,
        duration: 0.3,
        attack: 0.005,
        gain: 0.16,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: 0.24,
        shimmer: 0.42,
      },
      {
        delay: 0.23,
        startHz: 1567.98,
        duration: 0.26,
        attack: 0.005,
        gain: 0.072,
        type: 'sine',
        pan: -0.2,
        shimmer: 0.45,
      },
    ]);
  }

  private playEatenByBot(offset = 0): void {
    // Gentle low warning alert — strictly warm sine & filtered triangle, never sawtooth
    this.scheduleTones(offset, [
      {
        startHz: 220.0,
        endHz: 130.81,
        duration: 0.16,
        attack: 0.008,
        gain: 0.18,
        type: 'sine',
      },
      {
        delay: 0.025,
        startHz: 329.63,
        endHz: 261.63,
        duration: 0.14,
        attack: 0.01,
        gain: 0.12,
        type: 'triangle',
        filterHz: 780,
      },
      {
        delay: 0.14,
        startHz: 261.63,
        endHz: 196.0,
        duration: 0.22,
        attack: 0.01,
        gain: 0.12,
        type: 'sine',
      },
    ]);
  }

  private playBossSpawn(offset = 0): void {
    // Fairytale royal herald fanfare announcing Boss Đại Vương Rồng
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 392.0,
        duration: 0.11,
        attack: 0.008,
        gain: 0.14,
        type: 'triangle',
        filterHz: 1900,
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
      {
        delay: 0.11,
        startHz: 523.25,
        duration: 0.11,
        attack: 0.008,
        gain: 0.15,
        type: 'triangle',
        filterHz: 2100,
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
      {
        delay: 0.22,
        startHz: 659.25,
        duration: 0.12,
        attack: 0.008,
        gain: 0.16,
        type: 'triangle',
        filterHz: 2300,
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
      {
        delay: 0.34,
        startHz: 783.99,
        duration: 0.44,
        attack: 0.01,
        gain: 0.17,
        type: 'triangle',
        filterHz: 2400,
        overtoneRatio: 2,
        overtoneGain: 0.14,
      },
      {
        delay: 0.34,
        startHz: 523.25,
        duration: 0.44,
        attack: 0.012,
        gain: 0.11,
        type: 'sine',
      },
      {
        delay: 0.39,
        startHz: 1046.5,
        duration: 0.35,
        attack: 0.01,
        gain: 0.09,
        type: 'sine',
      },
    ]);
  }

  private playBossDefeated(offset = 0): void {
    // Radiant sparkling 5-note victory fanfare (D5 -> F#5 -> A5 -> D6 -> F#6)
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 587.33,
        duration: 0.16,
        attack: 0.005,
        gain: 0.15,
        type: 'triangle',
        filterHz: 2600,
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
      {
        delay: 0.085,
        startHz: 739.99,
        duration: 0.16,
        attack: 0.005,
        gain: 0.16,
        type: 'triangle',
        filterHz: 2700,
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
      {
        delay: 0.17,
        startHz: 880.0,
        duration: 0.18,
        attack: 0.005,
        gain: 0.16,
        type: 'triangle',
        filterHz: 2800,
        overtoneRatio: 2,
        overtoneGain: 0.13,
      },
      {
        delay: 0.255,
        startHz: 1174.66,
        duration: 0.22,
        attack: 0.005,
        gain: 0.17,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
      {
        delay: 0.36,
        startHz: 1479.98,
        duration: 0.56,
        attack: 0.008,
        gain: 0.17,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.11,
      },
      {
        delay: 0.36,
        startHz: 587.33,
        duration: 0.54,
        attack: 0.012,
        gain: 0.1,
        type: 'sine',
      },
      {
        delay: 0.36,
        startHz: 880.0,
        duration: 0.54,
        attack: 0.012,
        gain: 0.09,
        type: 'sine',
      },
    ]);
  }

  private playBoosterActivate(offset = 0): void {
    // Crisp upward super-energy surge with sparkling chime lock-in
    this.scheduleNoiseBurst(offset, 0.19, 550, 2400, 0.075, 'bandpass');
    this.scheduleTones(offset, [
      {
        startHz: 392.0,
        endHz: 1174.66,
        duration: 0.21,
        attack: 0.008,
        gain: 0.15,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.1,
      },
      {
        delay: 0.145,
        startHz: 1174.66,
        duration: 0.22,
        attack: 0.005,
        gain: 0.13,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.09,
      },
      {
        delay: 0.185,
        startHz: 1567.98,
        duration: 0.22,
        attack: 0.005,
        gain: 0.09,
        type: 'sine',
      },
    ]);
  }

  private playStarTrailChimes(notes: readonly number[], offset: number, decay = 0.32): void {
    this.scheduleTones(
      offset,
      notes.map((note, index) => ({
        startHz: midiToHz(note),
        delay: 0.077 * index,
        duration: index === notes.length - 1 ? decay : 0.19,
        gain: index === 0 ? 0.079 : 0.096,
        attack: 0.007,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.19,
        pan: index % 2 === 0 ? -0.2 : 0.2,
        shimmer: 0.48,
      })),
    );
  }

  private playQuestSpawn(offset = 0): void {
    this.scheduleTones(offset, [
      {
        startHz: 659.25,
        duration: 0.28,
        attack: 0.006,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.14,
      },
      {
        delay: 0.09,
        startHz: 987.77,
        duration: 0.36,
        attack: 0.006,
        gain: 0.15,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
      },
    ]);
  }

  private playQuestProgress(state: GameState, offset = 0): void {
    // Sequence orbs increment nextSequenceIndex: collecting 1 -> next=2, collecting 2 -> next=3
    const completedStep = Math.max(1, Math.min(3, (state.quest?.nextSequenceIndex ?? 2) - 1));
    const stepPairs: readonly [number, number][] = [
      [523.25, 659.25], // 1: C5 -> E5
      [659.25, 783.99], // 2: E5 -> G5
      [783.99, 1046.5], // 3: G5 -> C6
    ];
    const pair = stepPairs[completedStep - 1] ?? [523.25, 659.25];
    this.scheduleNoiseBurst(
      offset + 0.02,
      0.09,
      2400,
      4800,
      0.032,
      'highpass',
      0.005,
      1.2,
      0.36,
      0,
    );
    this.scheduleTones(offset, [
      {
        startHz: 180,
        endHz: 86,
        duration: 0.075,
        attack: 0.004,
        gain: 0.11,
        type: 'sine',
        shimmer: 0,
      },
      {
        startHz: pair[0],
        duration: 0.22,
        attack: 0.004,
        gain: 0.16,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: -0.18,
        shimmer: 0.36,
      },
      {
        delay: 0.068,
        startHz: pair[1],
        duration: 0.3,
        attack: 0.004,
        gain: 0.18,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: 0.18,
        shimmer: 0.4,
      },
      {
        delay: 0.1,
        startHz: pair[1] * 1.5,
        duration: 0.24,
        attack: 0.004,
        gain: 0.065,
        type: 'sine',
        pan: -0.22,
        shimmer: 0.44,
      },
    ]);
  }

  private playQuestComplete(offset = 0): void {
    this.scheduleNoiseBurst(offset + 0.04, 0.18, 2200, 5200, 0.045, 'highpass', 0.008, 1.3, 0.4, 0);
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 130.81,
        endHz: 65.41,
        duration: 0.14,
        attack: 0.005,
        gain: 0.16,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0,
        startHz: 523.25,
        duration: 0.19,
        attack: 0.005,
        gain: 0.155,
        type: 'triangle',
        filterHz: 2800,
        pan: -0.26,
        shimmer: 0.38,
      },
      {
        delay: 0.07,
        startHz: 659.25,
        duration: 0.19,
        attack: 0.005,
        gain: 0.165,
        type: 'triangle',
        filterHz: 2800,
        pan: -0.08,
        shimmer: 0.4,
      },
      {
        delay: 0.14,
        startHz: 783.99,
        duration: 0.21,
        attack: 0.005,
        gain: 0.17,
        type: 'triangle',
        filterHz: 3000,
        pan: 0.12,
        shimmer: 0.42,
      },
      {
        delay: 0.215,
        startHz: 1046.5,
        duration: 0.5,
        attack: 0.006,
        gain: 0.18,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.12,
        pan: 0,
        shimmer: 0.45,
      },
      {
        delay: 0.23,
        startHz: 1318.51,
        duration: 0.46,
        attack: 0.008,
        gain: 0.115,
        type: 'sine',
        pan: -0.24,
        shimmer: 0.46,
      },
      {
        delay: 0.245,
        startHz: 1567.98,
        duration: 0.44,
        attack: 0.008,
        gain: 0.088,
        type: 'sine',
        pan: 0.26,
        shimmer: 0.48,
      },
    ]);
  }

  private playQuestWrong(offset = 0): void {
    // Soft, cheerful cartoon bubble "boing" — strictly sine waves, never harsh or scary
    this.scheduleTones(offset, [
      {
        startHz: 415.3,
        endHz: 329.63,
        duration: 0.095,
        attack: 0.006,
        gain: 0.17,
        type: 'sine',
      },
      {
        delay: 0.08,
        startHz: 329.63,
        endHz: 392.0,
        duration: 0.16,
        attack: 0.006,
        gain: 0.15,
        type: 'sine',
      },
    ]);
  }

  private playHeartLost(offset = 0): void {
    // Gentle sympathetic two-note dip
    this.scheduleTones(offset, [
      {
        startHz: 659.25,
        endHz: 523.25,
        duration: 0.14,
        attack: 0.01,
        gain: 0.15,
        type: 'sine',
      },
      {
        delay: 0.11,
        startHz: 523.25,
        endHz: 440.0,
        duration: 0.24,
        attack: 0.012,
        gain: 0.14,
        type: 'triangle',
        filterHz: 1100,
      },
    ]);
  }

  private playHeartGained(offset = 0): void {
    const notes = [349.23, 440.0, 523.25, 698.46, 880.0];
    this.scheduleTones(
      offset,
      notes.map((hz, i) => ({
        delay: i * 0.055,
        startHz: hz,
        duration: 0.36,
        attack: 0.008,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
      })),
    );
  }

  private playLevelUp(offset = 0): void {
    this.scheduleNoiseBurst(offset + 0.08, 0.22, 2000, 5000, 0.044, 'highpass', 0.01, 1.3, 0.42, 0);
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 523.25,
        duration: 0.16,
        attack: 0.005,
        gain: 0.145,
        type: 'sine',
        pan: -0.25,
        shimmer: 0.34,
      },
      {
        delay: 0.05,
        startHz: 587.33,
        duration: 0.16,
        attack: 0.005,
        gain: 0.145,
        type: 'sine',
        pan: -0.1,
        shimmer: 0.36,
      },
      {
        delay: 0.1,
        startHz: 659.25,
        duration: 0.18,
        attack: 0.005,
        gain: 0.155,
        type: 'sine',
        pan: 0.08,
        shimmer: 0.38,
      },
      {
        delay: 0.15,
        startHz: 783.99,
        duration: 0.22,
        attack: 0.005,
        gain: 0.165,
        type: 'sine',
        pan: 0.22,
        shimmer: 0.4,
      },
      {
        delay: 0.2,
        startHz: 130.81,
        endHz: 65.41,
        duration: 0.18,
        attack: 0.006,
        gain: 0.17,
        type: 'sine',
        shimmer: 0,
      },
      {
        delay: 0.21,
        startHz: 1046.5,
        duration: 0.54,
        attack: 0.008,
        gain: 0.175,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.1,
        shimmer: 0.44,
      },
      {
        delay: 0.23,
        startHz: 1318.51,
        duration: 0.48,
        attack: 0.01,
        gain: 0.115,
        type: 'sine',
        pan: -0.25,
        shimmer: 0.45,
      },
      {
        delay: 0.25,
        startHz: 1567.98,
        duration: 0.46,
        attack: 0.01,
        gain: 0.09,
        type: 'sine',
        pan: 0.25,
        shimmer: 0.46,
      },
      {
        delay: 0.275,
        startHz: 2093.0,
        duration: 0.36,
        attack: 0.008,
        gain: 0.055,
        type: 'sine',
        shimmer: 0.48,
      },
    ]);
  }

  private playGameOver(won: boolean, offset = 0): void {
    if (won) {
      const victory = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
      this.scheduleTones(
        offset,
        victory.map((hz, i) => ({
          delay: i * 0.08,
          startHz: hz,
          duration: i === victory.length - 1 ? 0.7 : 0.3,
          attack: 0.006,
          gain: 0.15,
          type: 'sine',
          overtoneRatio: 2,
          overtoneGain: 0.1,
        })),
      );
      return;
    }

    // Gentle encouraging music-box cadence inviting a new game
    this.scheduleTones(offset, [
      {
        delay: 0,
        startHz: 783.99,
        duration: 0.32,
        attack: 0.008,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
      },
      {
        delay: 0.14,
        startHz: 659.25,
        duration: 0.32,
        attack: 0.008,
        gain: 0.14,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
      },
      {
        delay: 0.28,
        startHz: 587.33,
        duration: 0.34,
        attack: 0.008,
        gain: 0.13,
        type: 'sine',
        overtoneRatio: 2,
        overtoneGain: 0.08,
      },
      { delay: 0.42, startHz: 523.25, duration: 0.62, attack: 0.01, gain: 0.15, type: 'sine' },
      {
        delay: 0.42,
        startHz: 392.0,
        duration: 0.62,
        attack: 0.015,
        gain: 0.1,
        type: 'triangle',
        filterHz: 1200,
      },
    ]);
  }

  private teardownFxBus(): void {
    disconnectAll(this.fxBusNodes);
    this.fxBusNodes.length = 0;
    this.fxBusInput = null;
    this.fxBusContext = null;
    this.fxBusDest = null;
  }

  /**
   * Lazily build a gentle stereo slapback echo + warm lowpass feedback bus.
   * Guarded cleanly so headless/mock `AudioContext` instances never throw.
   */
  private ensureFxBus(ctx: AudioContext, dest: AudioNode): GainNode | null {
    if (this.fxBusInput && this.fxBusContext === ctx && this.fxBusDest === dest) {
      return this.fxBusInput;
    }
    if (this.fxBusContext !== ctx || this.fxBusDest !== dest) {
      this.teardownFxBus();
    }
    if (typeof ctx.createDelay !== 'function' || typeof ctx.createGain !== 'function') {
      return null;
    }

    try {
      const now = ctx.currentTime;
      const input = ctx.createGain();
      const delayL = ctx.createDelay(0.5);
      const delayR = ctx.createDelay(0.5);
      const wetL = ctx.createGain();
      const wetR = ctx.createGain();
      const fbGain = ctx.createGain();

      input.gain.setValueAtTime(1, now);
      delayL.delayTime.setValueAtTime(0.072, now);
      delayR.delayTime.setValueAtTime(0.058, now);
      wetL.gain.setValueAtTime(0.24, now);
      wetR.gain.setValueAtTime(0.2, now);
      fbGain.gain.setValueAtTime(0.24, now);

      this.fxBusNodes.push(input, delayL, delayR, wetL, wetR, fbGain);

      let echoHead: AudioNode = input;
      if (typeof ctx.createBiquadFilter === 'function') {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(3100, now);
        lp.Q.setValueAtTime(0.7, now);
        input.connect(lp);
        echoHead = lp;
        this.fxBusNodes.push(lp);
      }

      echoHead.connect(delayL);
      delayL.connect(wetL);
      delayL.connect(delayR);
      delayR.connect(wetR);
      delayR.connect(fbGain);
      fbGain.connect(echoHead === input ? delayL : echoHead);

      if (typeof ctx.createStereoPanner === 'function') {
        const panL = ctx.createStereoPanner();
        const panR = ctx.createStereoPanner();
        panL.pan.setValueAtTime(-0.52, now);
        panR.pan.setValueAtTime(0.52, now);
        wetL.connect(panL);
        wetR.connect(panR);
        panL.connect(dest);
        panR.connect(dest);
        this.fxBusNodes.push(panL, panR);
      } else {
        wetL.connect(dest);
        wetR.connect(dest);
      }

      this.fxBusInput = input;
      this.fxBusContext = ctx;
      this.fxBusDest = dest;
      return input;
    } catch {
      this.teardownFxBus();
      return null;
    }
  }

  private scheduleTones(baseOffset: number, specs: readonly ToneSpec[]): void {
    const ctx = this.context;
    const dest = this.destination;
    if (!ctx || !dest || ctx.state === 'closed') return;

    const now = ctx.currentTime + baseOffset;
    for (const spec of specs) {
      this.playSingleTone(ctx, dest, now + (spec.delay ?? 0), spec);
    }
  }

  private playSingleTone(
    ctx: AudioContext,
    dest: AudioNode,
    startTime: number,
    spec: ToneSpec,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const cleanupNodes: AudioNode[] = [osc, gain];

    const attack = Math.max(0.003, spec.attack ?? 0.005);
    const endTime = Math.max(startTime + attack + 0.015, startTime + spec.duration);
    const startHz = Math.max(20, spec.startHz);
    const endHz = spec.endHz !== undefined ? Math.max(20, spec.endHz) : startHz;

    osc.type = spec.type ?? 'sine';
    osc.frequency.setValueAtTime(startHz, startTime);
    if (
      spec.detuneCents !== undefined &&
      'detune' in osc &&
      osc.detune &&
      typeof osc.detune.setValueAtTime === 'function'
    ) {
      osc.detune.setValueAtTime(spec.detuneCents, startTime);
    }
    if (endHz !== startHz) {
      if (
        spec.pitchMode === 'linear' &&
        typeof osc.frequency.linearRampToValueAtTime === 'function'
      ) {
        osc.frequency.linearRampToValueAtTime(endHz, endTime);
      } else if (typeof osc.frequency.exponentialRampToValueAtTime === 'function') {
        osc.frequency.exponentialRampToValueAtTime(endHz, endTime);
      }
    }

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0005, spec.gain), startTime + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    let tail: AudioNode = osc;
    if (spec.filterHz !== undefined && typeof ctx.createBiquadFilter === 'function') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(Math.max(40, spec.filterHz), startTime);
      if (
        spec.endFilterHz !== undefined &&
        typeof filter.frequency.exponentialRampToValueAtTime === 'function'
      ) {
        filter.frequency.exponentialRampToValueAtTime(Math.max(40, spec.endFilterHz), endTime);
      }
      tail.connect(filter);
      tail = filter;
      cleanupNodes.push(filter);
    }

    tail.connect(gain);

    let panner: StereoPannerNode | null = null;
    let outNode: AudioNode = gain;
    if (spec.pan !== undefined && spec.pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, spec.pan)), startTime);
      gain.connect(panner);
      outNode = panner;
      cleanupNodes.push(panner);
    }
    outNode.connect(dest);

    let sendGain: GainNode | null = null;
    const shimmerAmt = spec.shimmer ?? (startHz >= 220 ? 0.22 : 0);
    if (shimmerAmt > 0) {
      const fxBus = this.ensureFxBus(ctx, dest);
      if (fxBus) {
        sendGain = ctx.createGain();
        sendGain.gain.setValueAtTime(Math.min(0.65, Math.max(0, shimmerAmt)), startTime);
        outNode.connect(sendGain);
        sendGain.connect(fxBus);
        cleanupNodes.push(sendGain);
      }
    }

    osc.onended = () => disconnectAll(cleanupNodes);
    osc.start(startTime);
    osc.stop(endTime + 0.02);

    if (spec.overtoneRatio && spec.overtoneGain) {
      const overOsc = ctx.createOscillator();
      const overGain = ctx.createGain();
      const overEnd = startTime + Math.max(attack + 0.01, spec.duration * 0.7);
      overOsc.type = 'sine';
      overOsc.frequency.setValueAtTime(Math.max(20, startHz * spec.overtoneRatio), startTime);
      overGain.gain.setValueAtTime(0.0001, startTime);
      overGain.gain.exponentialRampToValueAtTime(
        Math.max(0.0005, spec.gain * spec.overtoneGain),
        startTime + attack,
      );
      overGain.gain.exponentialRampToValueAtTime(0.0001, overEnd);
      overOsc.connect(overGain);
      if (panner) {
        overGain.connect(panner);
      } else {
        overGain.connect(dest);
        if (sendGain) {
          overGain.connect(sendGain);
        }
      }
      overOsc.onended = () => disconnectAll([overOsc, overGain]);
      overOsc.start(startTime);
      overOsc.stop(overEnd + 0.02);
    }
  }

  private scheduleNoiseBurst(
    baseOffset: number,
    duration: number,
    startFilterHz: number,
    endFilterHz: number,
    peakGain: number,
    filterType: BiquadFilterType,
    attack = 0.03,
    q = 1.1,
    shimmer = 0.22,
    pan = 0,
  ): void {
    const ctx = this.context;
    const dest = this.destination;
    if (
      !ctx ||
      !dest ||
      ctx.state === 'closed' ||
      typeof ctx.createBuffer !== 'function' ||
      typeof ctx.createBufferSource !== 'function' ||
      typeof ctx.createBiquadFilter !== 'function'
    ) {
      return;
    }

    const buffer = this.ensureNoiseBuffer(ctx);
    if (!buffer) return;

    const startTime = ctx.currentTime + baseOffset;
    const safeDur = Math.max(0.04, duration);
    const endTime = startTime + safeDur;
    const safeAttack = Math.min(Math.max(0.003, attack), safeDur * 0.45);

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.Q.setValueAtTime(Math.max(0.1, q), startTime);
    filter.frequency.setValueAtTime(Math.max(40, startFilterHz), startTime);
    if (typeof filter.frequency.exponentialRampToValueAtTime === 'function') {
      filter.frequency.exponentialRampToValueAtTime(Math.max(40, endFilterHz), endTime);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0005, peakGain), startTime + safeAttack);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);

    const cleanupNodes: AudioNode[] = [src, filter, gain];
    src.connect(filter);
    filter.connect(gain);

    let outNode: AudioNode = gain;
    if (pan !== 0 && typeof ctx.createStereoPanner === 'function') {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), startTime);
      gain.connect(panner);
      outNode = panner;
      cleanupNodes.push(panner);
    }
    outNode.connect(dest);

    if (shimmer > 0) {
      const fxBus = this.ensureFxBus(ctx, dest);
      if (fxBus) {
        const sendGain = ctx.createGain();
        sendGain.gain.setValueAtTime(Math.min(0.6, Math.max(0, shimmer)), startTime);
        outNode.connect(sendGain);
        sendGain.connect(fxBus);
        cleanupNodes.push(sendGain);
      }
    }

    src.onended = () => disconnectAll(cleanupNodes);
    src.start(startTime);
    src.stop(endTime + 0.02);
  }

  private ensureNoiseBuffer(ctx: AudioContext): AudioBuffer | null {
    if (this.noiseBuffer) return this.noiseBuffer;
    try {
      const length = Math.max(1, Math.floor(ctx.sampleRate * 0.5));
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
      return buffer;
    } catch {
      return null;
    }
  }
}
