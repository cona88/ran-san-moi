import { findLandmarkById, getLandmarkNarrationVi } from '../core/adventure';
import { getCastleTreasure } from '../core/castleTreasures';
import type { AgeProfile, BrainQuest, GameEvent, GameState, WorldLandmark } from '../core/types';

const SAME_WONDER_DISCOVERY_GUARD_MS = 2000;
const SAME_WONDER_VISIT_COOLDOWN_MS = 6000;

/**
 * Offline Vietnamese voice helper using the browser-native
 * `window.speechSynthesis` API — 100% offline, ZERO network requests.
 *
 * Gracefully degrades in headless/test environments where `speechSynthesis`
 * or `SpeechSynthesisUtterance` is unavailable.
 */
export class VoiceHelper {
  private enabled = true;
  private lastDodgeHintMs = -Infinity;
  private lastRegionVoiceMs = -Infinity;
  private lastLandmarkVoiceMs = -Infinity;
  private lastChapterVoiceMs = -Infinity;
  private lastCastleVoiceMs = -Infinity;
  private lastDressUpVoiceMs = -Infinity;
  private lastActivityVoiceMs = -Infinity;
  private readonly lastLandmarkSpokenAtMs = new Map<string, number>();

  /** Feature-check: is speech synthesis available at all? */
  private get supported(): boolean {
    return (
      typeof window !== 'undefined' &&
      'speechSynthesis' in window &&
      window.speechSynthesis != null &&
      typeof window.speechSynthesis.speak === 'function' &&
      typeof SpeechSynthesisUtterance !== 'undefined'
    );
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (!enabled) {
      this.cancel();
    }
  }

  /** Pick the best available Vietnamese (`vi-VN` / `vi`) voice without throwing. */
  private selectVietnameseVoice(): SpeechSynthesisVoice | null {
    try {
      const synth = window.speechSynthesis;
      if (!synth || typeof synth.getVoices !== 'function') return null;
      const voices = synth.getVoices();
      if (!Array.isArray(voices) || voices.length === 0) return null;

      let exactMatch: SpeechSynthesisVoice | null = null;
      let prefixMatch: SpeechSynthesisVoice | null = null;
      for (const voice of voices) {
        if (!voice || typeof voice.lang !== 'string') continue;
        const normalized = voice.lang.toLowerCase().replace('_', '-');
        if (normalized === 'vi-vn') {
          if (!exactMatch || voice.localService || voice.default) {
            exactMatch = voice;
            if (voice.localService) break;
          }
        } else if (normalized === 'vi' || normalized.startsWith('vi-')) {
          if (!prefixMatch || voice.localService || voice.default) {
            prefixMatch = voice;
          }
        }
      }
      return exactMatch ?? prefixMatch;
    } catch {
      return null;
    }
  }

  speak(text: string, interrupt = true): void {
    if (!this.enabled || !this.supported || !text.trim()) return;
    try {
      if (interrupt && typeof window.speechSynthesis.cancel === 'function') {
        window.speechSynthesis.cancel();
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'vi-VN';
      const viVoice = this.selectVietnameseVoice();
      if (viVoice) {
        utterance.voice = viVoice;
      }
      utterance.rate = 0.96;
      utterance.pitch = 1.08;
      window.speechSynthesis.speak(utterance);
    } catch {
      // Silently ignore — never block or throw
    }
  }

  cancel(): void {
    if (!this.supported) return;
    try {
      if (typeof window.speechSynthesis.cancel === 'function') {
        window.speechSynthesis.cancel();
      }
    } catch {
      // Silently ignore
    }
  }

  /** React to game events to speak contextual Vietnamese audio. */
  onEvent(event: GameEvent, state: GameState): void {
    if (!this.enabled || !this.supported) return;

    switch (event.kind) {
      case 'quest_spawn':
        this.speak(state.quest?.speechVi ?? state.quest?.promptVi ?? '');
        break;
      case 'quest_progress':
        if (state.quest?.kind === 'word_spell' && event.messageVi) {
          this.speak(event.messageVi);
        }
        break;
      case 'quest_complete': {
        const reward = state.quest?.rewardIconVi;
        const praise = reward && reward.length < 20 ? `Giỏi quá! ${reward}` : 'Giỏi quá!';
        this.speak(praise);
        break;
      }
      case 'butterfly_emerge':
        this.speak('Hóa Bướm Tiên!');
        break;
      case 'sky_thunder':
        this.speak('Sấm Sét!');
        break;
      case 'butterfly_land':
        this.speak('Đáp xuống!');
        break;
      case 'butterfly_frost':
        // Intentionally silent in TTS — frost chimes emit continuously while flying
        break;
      case 'aoe_fire':
        this.speak('Phun Lửa!');
        break;
      case 'aoe_water':
        this.speak('Phun Nước!');
        break;
      case 'aoe_arcane':
        this.speak('Bùng Nổ Ma Thuật!');
        break;
      case 'fairy_visit_start':
        this.speak(event.messageVi ?? 'Nàng Tiên ghé thăm bảo vệ bé!');
        break;
      case 'shelter_discovered':
        this.speak('Khám phá lâu đài tuyệt đẹp!');
        break;
      case 'region_discovered': {
        const nowMs = Date.now();
        if (event.regionId === 'fairy_realm') {
          if (nowMs - this.lastRegionVoiceMs > 2500) {
            this.lastRegionVoiceMs = nowMs;
            this.speak('Chào mừng bé đến Vương Quốc Thần Tiên! Các chị tiên đang chờ bé đó!');
          }
        } else if (
          nowMs - this.lastRegionVoiceMs > 7500 &&
          nowMs - this.lastChapterVoiceMs > 3000
        ) {
          this.lastRegionVoiceMs = nowMs;
          this.speak('Khám phá vùng đất mới! Đẹp quá!');
        }
        break;
      }
      case 'landmark_discovered': {
        const nowMs = Date.now();
        const landmark = findLandmarkById(event.landmarkId, state.landmarks);
        const key = landmark?.id ?? event.landmarkId ?? '__landmark__';
        const prevMs = this.lastLandmarkSpokenAtMs.get(key) ?? -Infinity;
        if (nowMs - prevMs < SAME_WONDER_DISCOVERY_GUARD_MS) {
          break;
        }
        this.lastLandmarkSpokenAtMs.set(key, nowMs);
        this.lastLandmarkVoiceMs = nowMs;
        const narration = landmark
          ? getLandmarkNarrationVi(landmark, state.ageProfile)
          : 'Tuyệt vời! Khám phá kỳ quan khổng lồ!';
        this.speak(narration);
        break;
      }
      case 'landmark_visit': {
        const landmark = findLandmarkById(event.landmarkId, state.landmarks);
        if (!landmark) break;
        const nowMs = Date.now();
        const prevMs = this.lastLandmarkSpokenAtMs.get(landmark.id) ?? -Infinity;
        if (nowMs - prevMs < SAME_WONDER_VISIT_COOLDOWN_MS) {
          break;
        }
        this.lastLandmarkSpokenAtMs.set(landmark.id, nowMs);
        this.lastLandmarkVoiceMs = nowMs;
        this.speak(getLandmarkNarrationVi(landmark, state.ageProfile));
        break;
      }
      case 'chapter_complete': {
        const nowMs = Date.now();
        if (nowMs - this.lastChapterVoiceMs > 2000) {
          this.lastChapterVoiceMs = nowMs;
          this.lastRegionVoiceMs = nowMs;
          const ch = event.chapter ?? state.adventureChapter ?? 1;
          const justNarratedWonder = nowMs - this.lastLandmarkVoiceMs < 1500;
          this.speak(`Hoan hô! Hoàn thành chương ${ch} phiêu lưu!`, !justNarratedWonder);
        }
        break;
      }
      case 'castle_enter_interior': {
        const nowMs = Date.now();
        if (nowMs - this.lastCastleVoiceMs > 3000) {
          this.lastCastleVoiceMs = nowMs;
          this.speak(
            event.shelterKind === 'fairy'
              ? 'Chào mừng bé vào Cung Điện Nữ Hoàng Tiên lung linh!'
              : 'Chào mừng bé vào đại sảnh lâu đài hoàng gia!',
          );
        }
        break;
      }
      case 'castle_exit_interior': {
        const nowMs = Date.now();
        if (nowMs - this.lastCastleVoiceMs > 3000) {
          this.lastCastleVoiceMs = nowMs;
          this.speak('Tiếp tục phiêu lưu vương quốc nào!');
        }
        break;
      }
      case 'castle_respawn': {
        const shelter = state.shelters.find((candidate) => candidate.id === event.shelterId);
        const name = shelter?.nameVi.replace(/^\S+\s/u, '') ?? 'lâu đài';
        this.speak(`Bé đã hồi sinh tại ${name} với đầy tim!`);
        break;
      }
      case 'castle_item_equipped': {
        if (state.events.some((e) => e.kind === 'castle_activity_complete')) break;
        const nowMs = Date.now();
        if (nowMs - this.lastDressUpVoiceMs > 2400) {
          this.lastDressUpVoiceMs = nowMs;
          this.speak('Xinh lung linh quá!');
        }
        break;
      }
      case 'castle_activity_complete': {
        const nowMs = Date.now();
        if (nowMs - this.lastActivityVoiceMs > 2500 && event.activity) {
          this.lastActivityVoiceMs = nowMs;
          if (event.activity === 'open_chest' && event.shelterId && event.shelterKind) {
            const { nameVi } = getCastleTreasure(event.shelterId, event.shelterKind);
            this.speak(
              event.points
                ? `Bé đã tìm thấy ${nameVi}!`
                : `${nameVi} đã có trong bộ sưu tập của bé.`,
            );
            break;
          }
          const lineMap: Record<typeof event.activity, string> = {
            eat_cake: 'Chúc mừng sinh nhật bé! Bánh ngon quá!',
            makeup: 'Bé trang điểm xinh quá!',
            change_outfit: 'Váy mới đẹp lung linh!',
            sit_throne: 'Bé là nữ hoàng nhỏ xinh!',
            play_harp: 'Bản nhạc thật hay!',
            open_chest: 'Oa! Nhiều châu báu quá!',
            swing: 'Đu cao nào! Vui quá!',
            read_spellbook: 'Chữ phép bay ra khỏi sách kìa!',
            gaze_crystal: 'Những ngôi sao trong quả cầu đẹp quá!',
            water_flowers: 'Những nụ hoa đã nở rồi!',
            release_lantern: 'Đèn lồng mang điều ước của bé bay lên cao!',
          };
          this.speak(lineMap[event.activity]);
        }
        break;
      }
      case 'princess_reveal':
        this.speak('Biến hình! Tiên nữ xinh đẹp!');
        break;
      case 'princess_tour_start': {
        const shelter = state.shelters?.find((s) => s.id === event.shelterId);
        const name = shelter ? shelter.nameVi.replace(/^\S+\s/u, '') : 'lâu đài';
        this.speak(`Tham quan ${name}`);
        break;
      }
      case 'player_hit_by_magic': {
        // Encouraging, rate-limited so it never nags the player.
        const nowMs = Date.now();
        if (nowMs - this.lastDodgeHintMs > 9000) {
          this.lastDodgeHintMs = nowMs;
          this.speak(event.spell === 'frost_orb' ? 'Lạnh quá! Cố lên!' : 'Né đạn đi!');
        }
        break;
      }
      default:
        break;
    }
  }

  /** Speak the current quest prompt on demand (🔊 replay button). */
  speakQuest(quest: BrainQuest | null): void {
    if (!quest) return;
    this.speak(quest.speechVi ?? quest.promptVi);
  }

  /** Speak a World Wonder's Vietnamese educational knowledge immediately on demand (🔊 replay button). */
  speakLandmark(landmark: WorldLandmark | null, ageProfile: AgeProfile): void {
    if (!landmark) return;
    const nowMs = Date.now();
    this.lastLandmarkVoiceMs = nowMs;
    this.lastLandmarkSpokenAtMs.set(landmark.id, nowMs);
    this.speak(getLandmarkNarrationVi(landmark, ageProfile));
  }
}
