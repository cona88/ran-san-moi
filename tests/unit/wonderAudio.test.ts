import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Sfx, SoundEngine, VoiceHelper } from '../../src/audio';
import {
  createInitialState,
  DEFAULT_LANDMARKS,
  findLandmarkById,
  getLandmarkNarrationVi,
  type GameEvent,
  type GameState,
  type LandmarkKind,
} from '../../src/core';

const REAL_WORLD_WONDER_KINDS: readonly LandmarkKind[] = [
  'eiffel_tower',
  'great_pyramid',
  'great_wall',
  'taj_mahal',
  'roman_colosseum',
  'statue_of_liberty',
  'sydney_opera',
  'ha_long_bay',
];

const FANTASY_LANDMARK_KINDS: readonly LandmarkKind[] = [
  'world_tree',
  'rainbow_arch',
  'crystal_falls',
  'astral_observatory',
  'moon_shrine',
  'dragon_colosseum',
  'aurora_palace',
  'skywater_isles',
  'moonlit_mushrooms',
];

interface RecordedUtterance {
  text: string;
  lang: string;
  rate: number;
  pitch: number;
  voice: SpeechSynthesisVoice | null;
}

class MockSpeechSynthesisUtterance {
  text: string;
  lang = '';
  rate = 1;
  pitch = 1;
  voice: SpeechSynthesisVoice | null = null;

  constructor(text: string) {
    this.text = text;
  }
}

function createMockSpeechEnv(voices: readonly SpeechSynthesisVoice[] = []) {
  const spoken: RecordedUtterance[] = [];
  let cancelCount = 0;

  const speechSynthesis = {
    speak: vi.fn((utterance: MockSpeechSynthesisUtterance) => {
      spoken.push({
        text: utterance.text,
        lang: utterance.lang,
        rate: utterance.rate,
        pitch: utterance.pitch,
        voice: utterance.voice,
      });
    }),
    cancel: vi.fn(() => {
      cancelCount += 1;
    }),
    getVoices: vi.fn(() => [...voices]),
  };

  vi.stubGlobal('window', { speechSynthesis });
  vi.stubGlobal('SpeechSynthesisUtterance', MockSpeechSynthesisUtterance);

  return {
    spoken,
    speechSynthesis,
    getCancelCount: () => cancelCount,
  };
}

interface MockAudioParam {
  value: number;
  setValueAtTime: ReturnType<typeof vi.fn>;
  setTargetAtTime: ReturnType<typeof vi.fn>;
  linearRampToValueAtTime: ReturnType<typeof vi.fn>;
  exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  cancelScheduledValues: ReturnType<typeof vi.fn>;
}

function createMockAudioParam(initial = 0): MockAudioParam {
  return {
    value: initial,
    setValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
}

interface MockOscillator {
  type: OscillatorType;
  frequency: MockAudioParam;
  detune: MockAudioParam;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

interface MockBufferSource {
  buffer: AudioBuffer | null;
  loop: boolean;
  onended: (() => void) | null;
  connect: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}

function createMockAudioContext() {
  const oscillators: MockOscillator[] = [];
  const bufferSources: MockBufferSource[] = [];
  const disconnectSpies: ReturnType<typeof vi.fn>[] = [];

  const trackNode = <T extends Record<string, unknown>>(node: T) => {
    const disconnect = vi.fn();
    disconnectSpies.push(disconnect);
    return {
      ...node,
      connect: vi.fn(),
      disconnect,
    };
  };

  const ctx = {
    state: 'running' as AudioContextState,
    currentTime: 0,
    sampleRate: 44100,
    destination: trackNode({}) as unknown as AudioDestinationNode,
    resume: vi.fn(async () => {
      ctx.state = 'running';
    }),
    close: vi.fn(async () => {
      ctx.state = 'closed';
    }),
    createOscillator: vi.fn(() => {
      const osc: MockOscillator = {
        ...trackNode({}),
        type: 'sine',
        frequency: createMockAudioParam(440),
        detune: createMockAudioParam(0),
        onended: null,
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscillators.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => trackNode({ gain: createMockAudioParam(1) })),
    createBiquadFilter: vi.fn(() =>
      trackNode({
        type: 'lowpass' as BiquadFilterType,
        frequency: createMockAudioParam(1000),
        Q: createMockAudioParam(1),
      }),
    ),
    createStereoPanner: vi.fn(() => trackNode({ pan: createMockAudioParam(0) })),
    createDelay: vi.fn(() => trackNode({ delayTime: createMockAudioParam(0) })),
    createDynamicsCompressor: vi.fn(() =>
      trackNode({
        threshold: createMockAudioParam(-12),
        knee: createMockAudioParam(18),
        ratio: createMockAudioParam(3.5),
        attack: createMockAudioParam(0.005),
        release: createMockAudioParam(0.16),
      }),
    ),
    createBuffer: vi.fn((_channels: number, length: number, _sampleRate: number) => {
      const data = new Float32Array(length);
      return {
        length,
        getChannelData: vi.fn(() => data),
      };
    }),
    createBufferSource: vi.fn(() => {
      const src: MockBufferSource = {
        ...trackNode({}),
        buffer: null,
        loop: false,
        onended: null,
        start: vi.fn(),
        stop: vi.fn(),
      };
      bufferSources.push(src);
      return src;
    }),
  };

  return {
    ctx,
    oscillators,
    bufferSources,
    disconnectSpies,
  };
}

function makeState(ageProfile: 'age6' | 'age9' = 'age6'): GameState {
  return createInitialState({ seed: 7, ageProfile });
}

describe('Wonder Audio & Vietnamese Knowledge Voice', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('VoiceHelper — Vietnamese educational narration', () => {
    it('prioritizes Vietnamese vi-VN voices and uses warm child-friendly rate & pitch', () => {
      const enVoice = {
        lang: 'en-US',
        name: 'Samantha',
        localService: true,
        default: true,
      } as SpeechSynthesisVoice;
      const viLocalVoice = {
        lang: 'vi-VN',
        name: 'Linh',
        localService: true,
        default: false,
      } as SpeechSynthesisVoice;
      const { spoken } = createMockSpeechEnv([enVoice, viLocalVoice]);

      const voice = new VoiceHelper();
      voice.speak('Xin chào Việt Nam!');

      expect(spoken).toHaveLength(1);
      expect(spoken[0]?.lang).toBe('vi-VN');
      expect(spoken[0]?.voice).toBe(viLocalVoice);
      expect(spoken[0]?.rate).toBe(0.96);
      expect(spoken[0]?.pitch).toBe(1.08);
    });

    it('falls back to a generic vi voice when vi-VN is absent', () => {
      const viGeneric = {
        lang: 'vi',
        name: 'Vietnamese',
        localService: false,
        default: false,
      } as SpeechSynthesisVoice;
      const { spoken } = createMockSpeechEnv([viGeneric]);

      const voice = new VoiceHelper();
      voice.speak('Vịnh Hạ Long thật đẹp!');

      expect(spoken).toHaveLength(1);
      expect(spoken[0]?.voice).toBe(viGeneric);
    });

    it('speaks age-adapted Vietnamese educational narration for all 8 real-world wonders (age6 vs age9)', () => {
      const { spoken } = createMockSpeechEnv();
      const voice = new VoiceHelper();
      const realWonders = DEFAULT_LANDMARKS.filter((lm) => lm.isRealWonder);
      expect(realWonders).toHaveLength(8);

      const stateAge6 = makeState('age6');
      const stateAge9 = makeState('age9');

      for (let i = 0; i < realWonders.length; i++) {
        const lm = realWonders[i]!;
        const event: GameEvent = {
          id: i + 1,
          kind: 'landmark_discovered',
          landmarkId: lm.id,
        };

        // Discovering distinct wonders back-to-back ALWAYS speaks (never suppressed by another wonder!)
        voice.onEvent(event, stateAge6);
        const expectedAge6 = getLandmarkNarrationVi(lm, 'age6');
        expect(spoken[spoken.length - 1]?.text).toBe(expectedAge6);
        expect(spoken[spoken.length - 1]?.lang).toBe('vi-VN');

        // Advance > 2s so we can verify age9 narration for the same wonder
        vi.advanceTimersByTime(2500);
        voice.onEvent(event, stateAge9);
        const expectedAge9 = getLandmarkNarrationVi(lm, 'age9');
        expect(spoken[spoken.length - 1]?.text).toBe(expectedAge9);
        expect(expectedAge9).not.toBe(expectedAge6);
      }
    });

    it('guards against double-firing the exact same wonder discovery within 2s while allowing a new wonder immediately', () => {
      const { spoken } = createMockSpeechEnv();
      const voice = new VoiceHelper();
      const state = makeState('age6');

      const eiffelEvent: GameEvent = {
        id: 1,
        kind: 'landmark_discovered',
        landmarkId: 'landmark-eiffel-tower',
      };
      const haLongEvent: GameEvent = {
        id: 2,
        kind: 'landmark_discovered',
        landmarkId: 'landmark-ha-long-bay',
      };

      voice.onEvent(eiffelEvent, state);
      expect(spoken).toHaveLength(1);

      // Duplicate fire of exact same wonder within 2s is suppressed
      vi.advanceTimersByTime(500);
      voice.onEvent(eiffelEvent, state);
      expect(spoken).toHaveLength(1);

      // Different wonder discovered immediately still speaks!
      voice.onEvent(haLongEvent, state);
      expect(spoken).toHaveLength(2);
      const haLong = findLandmarkById('landmark-ha-long-bay', state.landmarks)!;
      expect(spoken[1]?.text).toBe(getLandmarkNarrationVi(haLong, 'age6'));
    });

    it('does not cancel wonder narration when chapter_complete fires in the same tick', () => {
      const { spoken, getCancelCount } = createMockSpeechEnv();
      const voice = new VoiceHelper();
      const state = makeState('age6');

      voice.onEvent(
        { id: 1, kind: 'landmark_discovered', landmarkId: 'landmark-eiffel-tower' },
        state,
      );
      const cancelsAfterDiscovery = getCancelCount();

      voice.onEvent({ id: 2, kind: 'chapter_complete', chapter: 1 }, state);
      // chapter_complete queues without cancelling the wonder narration
      expect(getCancelCount()).toBe(cancelsAfterDiscovery);
      expect(spoken).toHaveLength(2);
      const eiffel = findLandmarkById('landmark-eiffel-tower', state.landmarks)!;
      expect(spoken[0]?.text).toBe(getLandmarkNarrationVi(eiffel, 'age6'));
      expect(spoken[1]?.text).toContain('chương 1');
    });

    it('speaks knowledge facts on landmark_visit and respects 6s same-wonder rate limit while allowing different wonders immediately', () => {
      const { spoken } = createMockSpeechEnv();
      const voice = new VoiceHelper();
      const state = makeState('age9');

      const pyramid = findLandmarkById('landmark-great-pyramid', state.landmarks)!;
      const taj = findLandmarkById('landmark-taj-mahal', state.landmarks)!;

      voice.onEvent({ id: 1, kind: 'landmark_visit', landmarkId: pyramid.id }, state);
      expect(spoken).toHaveLength(1);
      expect(spoken[0]?.text).toBe(getLandmarkNarrationVi(pyramid, 'age9'));

      // Same wonder revisit within 6s is rate-limited
      vi.advanceTimersByTime(3000);
      voice.onEvent({ id: 2, kind: 'landmark_visit', landmarkId: pyramid.id }, state);
      expect(spoken).toHaveLength(1);

      // Visiting a DIFFERENT wonder speaks immediately
      voice.onEvent({ id: 3, kind: 'landmark_visit', landmarkId: taj.id }, state);
      expect(spoken).toHaveLength(2);
      expect(spoken[1]?.text).toBe(getLandmarkNarrationVi(taj, 'age9'));

      // After 6s from first pyramid visit, pyramid speaks again cleanly
      vi.advanceTimersByTime(3500);
      voice.onEvent({ id: 4, kind: 'landmark_visit', landmarkId: pyramid.id }, state);
      expect(spoken).toHaveLength(3);
      expect(spoken[2]?.text).toBe(getLandmarkNarrationVi(pyramid, 'age9'));
    });

    it('replays educational narration immediately on demand via speakLandmark()', () => {
      const { spoken } = createMockSpeechEnv();
      const voice = new VoiceHelper();
      const state = makeState('age6');
      const haLong = findLandmarkById('landmark-ha-long-bay', state.landmarks)!;

      // Trigger discovery, then immediately click Replay 🔊 — must speak immediately!
      voice.onEvent({ id: 1, kind: 'landmark_discovered', landmarkId: haLong.id }, state);
      expect(spoken).toHaveLength(1);

      voice.speakLandmark(haLong, 'age6');
      expect(spoken).toHaveLength(2);
      expect(spoken[1]?.text).toBe(getLandmarkNarrationVi(haLong, 'age6'));

      voice.speakLandmark(haLong, 'age9');
      expect(spoken).toHaveLength(3);
      expect(spoken[2]?.text).toBe(getLandmarkNarrationVi(haLong, 'age9'));

      // Null landmark and disabled state safely no-op
      voice.speakLandmark(null, 'age6');
      expect(spoken).toHaveLength(3);

      voice.setEnabled(false);
      voice.speakLandmark(haLong, 'age6');
      expect(spoken).toHaveLength(3);
    });

    it('degrades gracefully without throwing when speechSynthesis is unavailable', () => {
      vi.stubGlobal('window', undefined);
      vi.stubGlobal('SpeechSynthesisUtterance', undefined);

      const voice = new VoiceHelper();
      const state = makeState('age6');
      const eiffel = findLandmarkById('landmark-eiffel-tower', state.landmarks)!;

      expect(() =>
        voice.onEvent({ id: 1, kind: 'landmark_discovered', landmarkId: eiffel.id }, state),
      ).not.toThrow();
      expect(() =>
        voice.onEvent({ id: 2, kind: 'landmark_visit', landmarkId: eiffel.id }, state),
      ).not.toThrow();
      expect(() => voice.speakLandmark(eiffel, 'age9')).not.toThrow();
      expect(() => voice.cancel()).not.toThrow();
    });
  });

  describe('Sfx & SoundEngine — Cultural World Wonder motifs', () => {
    it('synthesizes musical motifs for all real-world wonders and fantasy landmarks', () => {
      const mock = createMockAudioContext();
      const sfx = new Sfx(true);
      sfx.attachOutput(
        mock.ctx as unknown as AudioContext,
        mock.ctx.destination as unknown as AudioNode,
      );

      for (const kind of [...REAL_WORLD_WONDER_KINDS, ...FANTASY_LANDMARK_KINDS]) {
        const beforeDiscovery = mock.oscillators.length;
        expect(() => sfx.playWonderTheme(kind, true, 0)).not.toThrow();
        expect(mock.oscillators.length).toBeGreaterThan(beforeDiscovery);

        const beforeVisit = mock.oscillators.length;
        expect(() => sfx.playWonderTheme(kind, false, 0)).not.toThrow();
        expect(mock.oscillators.length).toBeGreaterThan(beforeVisit);
      }

      // Verify every scheduled oscillator was started, stopped, and safely disconnects onended
      for (const osc of mock.oscillators) {
        expect(osc.start).toHaveBeenCalledTimes(1);
        expect(osc.stop).toHaveBeenCalledTimes(1);
        expect(() => osc.onended?.()).not.toThrow();
        expect(osc.disconnect).toHaveBeenCalled();
      }
      for (const src of mock.bufferSources) {
        expect(src.start).toHaveBeenCalledTimes(1);
        expect(src.stop).toHaveBeenCalledTimes(1);
        expect(() => src.onended?.()).not.toThrow();
        expect(src.disconnect).toHaveBeenCalled();
      }

      expect(() => sfx.dispose()).not.toThrow();

      // Disposed Sfx safely ignores further theme calls
      const countAfterDispose = mock.oscillators.length;
      sfx.playWonderTheme('eiffel_tower', true);
      expect(mock.oscillators.length).toBe(countAfterDispose);
    });

    it('plays wonder themes on landmark_discovered and rate-limits landmark_visit cleanly in Sfx.playEvent', () => {
      const mock = createMockAudioContext();
      const sfx = new Sfx(true);
      sfx.attachOutput(
        mock.ctx as unknown as AudioContext,
        mock.ctx.destination as unknown as AudioNode,
      );

      const state = makeState('age6');

      // Discovery for each of the 8 real-world wonders synthesizes tones
      for (const lm of DEFAULT_LANDMARKS.filter((w) => w.isRealWonder)) {
        const before = mock.oscillators.length;
        sfx.playEvent({ id: 1, kind: 'landmark_discovered', landmarkId: lm.id }, state);
        expect(mock.oscillators.length).toBeGreaterThan(before);
        mock.ctx.currentTime += 1.0;
      }

      // Unknown landmarkId falls back gracefully to default fanfare
      const beforeFallback = mock.oscillators.length;
      sfx.playEvent(
        { id: 99, kind: 'landmark_discovered', landmarkId: 'nonexistent-wonder' },
        state,
      );
      expect(mock.oscillators.length).toBeGreaterThan(beforeFallback);

      // First landmark_visit plays immediately
      mock.ctx.currentTime = 20.0;
      const beforeFirstVisit = mock.oscillators.length;
      sfx.playEvent({ id: 100, kind: 'landmark_visit', landmarkId: 'landmark-ha-long-bay' }, state);
      expect(mock.oscillators.length).toBeGreaterThan(beforeFirstVisit);

      // Second landmark_visit within 2.5s cooldown is gently suppressed
      mock.ctx.currentTime = 21.2;
      const beforeSuppressed = mock.oscillators.length;
      sfx.playEvent({ id: 101, kind: 'landmark_visit', landmarkId: 'landmark-ha-long-bay' }, state);
      expect(mock.oscillators.length).toBe(beforeSuppressed);

      // Once >= 2.5s has elapsed, landmark_visit plays cleanly again
      mock.ctx.currentTime = 23.0;
      const beforeSecondVisit = mock.oscillators.length;
      sfx.playEvent(
        { id: 102, kind: 'landmark_visit', landmarkId: 'landmark-sydney-opera' },
        state,
      );
      expect(mock.oscillators.length).toBeGreaterThan(beforeSecondVisit);

      sfx.dispose();
    });

    it('exposes SoundEngine.playWonderChime(kind) and disposes cleanly', () => {
      const mock = createMockAudioContext();
      const AudioContextMock = vi.fn(() => mock.ctx);
      vi.stubGlobal('AudioContext', AudioContextMock);

      const engine = new SoundEngine({ soundEnabled: true, musicEnabled: false });

      // Before unlock, playWonderChime does not synthesize audio
      engine.playWonderChime('eiffel_tower');
      expect(mock.oscillators.length).toBe(0);

      // After unlock, playWonderChime plays the wonder's cultural motif
      engine.unlock();
      engine.playWonderChime('ha_long_bay');
      expect(mock.oscillators.length).toBeGreaterThan(0);

      // Muted sound engine suppresses playWonderChime
      engine.setSoundEnabled(false);
      const countWhenMuted = mock.oscillators.length;
      engine.playWonderChime('great_wall');
      expect(mock.oscillators.length).toBe(countWhenMuted);

      // Disposal closes AudioContext and ignores further calls
      engine.setSoundEnabled(true);
      expect(() => engine.dispose()).not.toThrow();
      expect(mock.ctx.close).toHaveBeenCalledTimes(1);

      const countAfterDispose = mock.oscillators.length;
      engine.playWonderChime('taj_mahal');
      expect(mock.oscillators.length).toBe(countAfterDispose);
    });
  });
});
