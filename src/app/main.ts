import '../styles/style.css';
import '../styles/kingdomAtlas.css';
import '../styles/princessPalace.css';
import '../styles/outdoorActivities.css';

import type {
  AgeProfile,
  BoosterKind,
  BotSnake,
  BrainQuest,
  CastleCosmeticSlot,
  CastleInteractionKind,
  Difficulty,
  FairySkillKind,
  GameAction,
  GameMode,
  GameState,
  GuardianFairyKind,
  GuardianFairyState,
  Hazard,
  OutdoorActivityId,
  QuestKind,
  ShelterKind,
  SnakeForm,
  Vec2,
  VisualTheme,
} from '../core/types';
import {
  buildStraightSpine,
  clamp,
  computeLeaderboard,
  createInitialState,
  euclideanDistance,
  findLandmarkById,
  getAdjacentSignatureShelterId,
  MERMAID_STORY_VI,
  normalizeAngle,
  powerFormForSkin,
  PRINCESS_PALACE_GUESTS,
  reduce,
  SEGMENT_SPACING,
  targetBotSpineLength,
} from '../core';
import { GameRenderer } from '../rendering';
import { SoundEngine, VoiceHelper } from '../audio';
import {
  DualSenseManager,
  attachKeyboard,
  attachSwipe,
  createTouchControls,
  type ControlHandlers,
} from '../input';
import { GameUI, type GameUICallbacks } from '../ui';
import {
  DEFAULT_PLAYER_NAME,
  loadBest,
  loadNickname,
  loadOrCreateNickname,
  loadPlayerId,
  loadSettings,
  normalizePlayerName,
  saveBest,
  saveNickname,
  saveSettings,
  type Settings,
} from '../platform/storage';
import { AchievementTracker } from './achievementTracker';
import { recordDailyPlay } from '../platform/daily';
import { submitScore } from '../platform/leaderboard';
import {
  evaluateLeaderboardAchievements,
  evaluateStreakAchievements,
  loadUnlockedAchievements,
} from '../platform/achievements';
import { spawnQuest } from '../core/quests';
import { spawnGuardianFairyNow } from '../core/guardianFairy';
import { canRespawnAtCastle } from '../core/castleRespawn';

/** Fraction of a tick after which a fresh turn snaps forward for crisp steering. */
const STEP_AHEAD = 0.5;
/** Fixed sub-tick step (ms) for magical projectiles. */
const PROJECTILE_STEP_MS = 55;
/** Clamp frame delta (ms) when resuming from a backgrounded tab. */
const MAX_FRAME_DELTA_MS = 250;
/** Cap logic simulation steps per animation frame to prevent spiral-of-death stalls. */
const MAX_STEPS_PER_FRAME = 4;
const CASTLE_RESPAWN_DELAY_MS = 2000;

/** Public E2E/debug bridge exposed on `window.__snakeGame`. */
export interface SnakeGameTestHook {
  readonly getState: () => GameState;
  readonly placeEdibleBotAheadForTest: () => number;
  readonly placeFrostTargetsAheadForTest?: () => {
    readonly botId: number;
    readonly hazardId: number;
  } | null;
  readonly spawnQuestForTest: (kind?: QuestKind) => BrainQuest | null;
  readonly spawnGuardianFairyForTest?: (kind?: GuardianFairyKind) => GuardianFairyState | null;
  readonly teleportToLandmarkForTest?: (landmarkId?: string) => boolean;
  readonly setPanoramicForTest?: (enabled: boolean) => void;
  readonly enterCastleForTest?: (shelterId?: string) => boolean;
  readonly castleInteractForTest?: (activity?: CastleInteractionKind) => boolean;
}

declare global {
  interface Window {
    __snakeGame?: SnakeGameTestHook;
  }
}

function bootstrap(): void {
  const appRoot = document.getElementById('app');
  const uiRoot = document.getElementById('ui');
  if (!appRoot || !uiRoot) {
    throw new Error('Missing #app or #ui mount point');
  }

  let currentSettings: Settings = loadSettings();
  const playerId = loadPlayerId();
  const savedNickname = loadNickname();
  const initialPlayerName =
    savedNickname ?? currentSettings.playerName?.trim() ?? loadOrCreateNickname();
  if (currentSettings.playerName !== initialPlayerName) {
    currentSettings = { ...currentSettings, playerName: initialPlayerName };
    saveSettings(currentSettings);
  }

  let state: GameState = createInitialState({
    mode: currentSettings.mode,
    difficulty: currentSettings.difficulty,
    playerName: initialPlayerName,
    best: loadBest(),
    seed: Date.now() >>> 0,
    ageProfile: currentSettings.ageProfile,
  });

  const renderer = new GameRenderer(appRoot, state.config);
  renderer.setTheme(currentSettings.theme);

  const sound = new SoundEngine({
    soundEnabled: currentSettings.sound,
    musicEnabled: currentSettings.music,
  });

  const voice = new VoiceHelper();
  voice.setEnabled(currentSettings.sound);

  let acc = 0;
  let projAcc = 0;
  let lastHandledEventId = 0;
  let atlasPausedGame = false;
  let castleRespawnAtMs: number | null = null;

  /** Simulation runs at fixed 50ms ticks (`config.baseTick`) alongside 55ms projectile steps. */
  const effectiveTickInterval = (): number => Math.max(45, state.tickInterval);

  const persistSelection = (
    mode: GameMode,
    difficulty: Difficulty,
    playerName?: string,
    ageProfile?: AgeProfile,
  ): string => {
    const cleanName = normalizePlayerName(playerName) ?? DEFAULT_PLAYER_NAME;
    const age = ageProfile ?? currentSettings.ageProfile;
    if (
      currentSettings.mode !== mode ||
      currentSettings.difficulty !== difficulty ||
      currentSettings.playerName !== cleanName ||
      currentSettings.ageProfile !== age
    ) {
      currentSettings = {
        ...currentSettings,
        mode,
        difficulty,
        playerName: cleanName,
        ageProfile: age,
      };
      saveSettings(currentSettings);
    }
    if (loadNickname() !== cleanName) {
      saveNickname(cleanName);
    }
    return cleanName;
  };

  const startFromSelection = (
    mode: GameMode,
    difficulty: Difficulty,
    playerName?: string,
    ageProfile?: AgeProfile,
  ): void => {
    const cleanName = persistSelection(
      mode,
      difficulty,
      playerName ?? ui.getSelectedPlayerName(),
      ageProfile,
    );
    const age = ageProfile ?? currentSettings.ageProfile;
    if (state.phase === 'paused') {
      dispatch({ type: 'reset', mode, difficulty, playerName: cleanName, ageProfile: age });
    }
    dispatch({ type: 'start', mode, difficulty, playerName: cleanName, ageProfile: age });
  };

  const restartFromSelection = (
    mode: GameMode,
    difficulty: Difficulty,
    playerName?: string,
    ageProfile?: AgeProfile,
  ): void => {
    const cleanName = persistSelection(
      mode,
      difficulty,
      playerName ?? ui.getSelectedPlayerName(),
      ageProfile,
    );
    const age = ageProfile ?? currentSettings.ageProfile;
    dispatch({ type: 'reset', mode, difficulty, playerName: cleanName, ageProfile: age });
    dispatch({ type: 'start', mode, difficulty, playerName: cleanName, ageProfile: age });
  };

  function interactInCastle(activity?: CastleInteractionKind): boolean {
    if (state.phase !== 'playing' || state.castleInterior === null) return false;
    sound.unlock();
    dispatch({ type: 'castle_interact', activity });
    return true;
  }

  function interactOutdoors(activityId?: OutdoorActivityId): boolean {
    const previous = state;
    dispatch({ type: 'outdoor_interact', activityId });
    if (state !== previous) return true;
    const activeId = state.outdoorActivities.active?.siteId;
    return (
      state.phase === 'playing' &&
      activeId !== undefined &&
      state.outdoorActivities.sites.some((site) => site.id === activeId && site.actionLabelVi)
    );
  }

  function cancelOutdoor(): void {
    dispatch({ type: 'outdoor_cancel' });
  }

  function pauseGame(): void {
    keyboard.release();
    const interior = state.castleInterior;
    if (state.targetHeading !== null || (interior && interior.targetHeading !== null)) {
      dispatch({ type: 'steer', angle: null });
    }
    if (state.isDashing || interior?.isDashing) dispatch({ type: 'dash', active: false });
    if (state.butterflyHold) dispatch({ type: 'set_butterfly_hold', active: false });
    dispatch({ type: 'pause' });
  }

  function fitPrincessStyle(kind: ShelterKind): void {
    sound.unlock();
    dispatch({ type: 'fit_princess_style', styleKind: kind });
  }

  function setMermaidStory(open: boolean): void {
    sound.unlock();
    dispatch({ type: 'set_mermaid_story', open });
  }

  // --- Controls (DualSense + Keyboard + Touch) -------------------------------
  const controls: ControlHandlers = {
    steer(angle) {
      if (angle !== null) sound.unlock();
      if (state.phase === 'playing') {
        dispatch({ type: 'steer', angle });
      }
    },
    turn(direction) {
      sound.unlock();
      if (state.phase !== 'playing') return;
      dispatch({ type: 'turn', direction });
      const stepTick = effectiveTickInterval();
      if (acc >= stepTick * STEP_AHEAD) acc = stepTick;
    },
    primary() {
      if (ui.closeAtlas()) return;
      if (interactInCastle()) return;
      sound.unlock();
      if (state.phase === 'ready') {
        startFromSelection(
          ui.getSelectedMode(),
          ui.getSelectedDifficulty(),
          ui.getSelectedPlayerName(),
          ui.getSelectedAgeProfile(),
        );
      } else if (state.phase === 'paused') {
        dispatch({ type: 'resume' });
      } else if (state.phase === 'gameover') {
        if (canRespawnAtCastle(state)) {
          dispatch({ type: 'respawn_at_castle' });
        } else {
          restartFromSelection(
            ui.getSelectedMode(),
            ui.getSelectedDifficulty(),
            ui.getSelectedPlayerName(),
            ui.getSelectedAgeProfile(),
          );
        }
      }
    },
    togglePause() {
      if (ui.closeAtlas()) return;
      sound.unlock();
      if (state.phase === 'playing') pauseGame();
      else if (state.phase === 'paused') dispatch({ type: 'resume' });
    },
    toggleAtlas() {
      if (ui.closeAtlas() || !ui.openAtlas(state)) return;
      atlasPausedGame = state.phase === 'playing';
      if (atlasPausedGame) pauseGame();
    },
    shoot() {
      if (state.phase !== 'playing' || state.castleInterior !== null) return false;
      sound.unlock();
      dispatch({ type: 'shoot' });
      ui.flashControlFeedback('shoot', state.form);
      return true;
    },
    morphNext() {
      sound.unlock();
      if (state.phase !== 'playing') return;
      if (state.castleInterior !== null) {
        switchCastle(1);
        return;
      }
      dispatch({ type: 'morph', delta: 1 });
      ui.flashControlFeedback('morph', state.form);
    },
    morphPrev() {
      sound.unlock();
      if (state.phase !== 'playing') return;
      if (state.castleInterior !== null) {
        switchCastle(-1);
        return;
      }
      dispatch({ type: 'morph', delta: -1 });
      ui.flashControlFeedback('morph', state.form);
    },
    morphTo(form: SnakeForm) {
      sound.unlock();
      if (state.phase !== 'playing') return;
      dispatch({ type: 'morph', form });
      ui.flashControlFeedback('morph', state.form);
    },
    setDash(active: boolean) {
      if (active) sound.unlock();
      if (state.phase !== 'playing') return;
      dispatch({ type: 'dash', active });
      if (active) ui.flashControlFeedback('dash');
    },
    shield() {
      sound.unlock();
      if (state.phase !== 'playing') return;
      dispatch({ type: 'shield' });
      ui.flashControlFeedback('shield');
    },
    activateBooster(booster: BoosterKind) {
      sound.unlock();
      if (state.phase === 'playing') {
        dispatch({ type: 'activate_booster', booster });
        ui.flashControlFeedback('booster', booster);
      }
    },
    castFairySkill(skill: FairySkillKind) {
      sound.unlock();
      if (state.phase !== 'playing') return;
      if (state.castleInterior !== null) {
        if (skill === 'flower') {
          const kind = state.castleInterior.shelterKind;
          if (kind === 'princess') {
            const guests = PRINCESS_PALACE_GUESTS;
            const current = guests.findIndex(
              (guest) => guest.styleKind === state.wardrobe.equippedOutfit,
            );
            const next = guests[(current + 1) % guests.length];
            if (next) fitPrincessStyle(next.styleKind);
            return;
          }
          const nextVariant =
            state.wardrobe.equippedOutfit === kind
              ? ((state.wardrobe.equippedOutfitVariant ?? 0) + 1) % 5
              : 0;
          dispatch({ type: 'equip_castle_item', slot: 'outfit', kind, variant: nextVariant });
          dispatch({ type: 'equip_castle_item', slot: 'makeup', kind });
          dispatch({ type: 'equip_castle_item', slot: 'weapon', kind });
        }
        return;
      }
      dispatch({ type: 'cast_fairy_skill', skill });
      ui.flashControlFeedback('skill', skill);
    },
    setButterflyHold(active: boolean) {
      if (active) sound.unlock();
      if (state.phase !== 'playing') return;
      dispatch({ type: 'set_butterfly_hold', active });
      if (active) ui.flashControlFeedback('skill', 'butterfly');
    },
    togglePrincess() {
      sound.unlock();
      if (state.phase !== 'playing') return;
      if (state.butterflyHold) {
        dispatch({ type: 'set_butterfly_hold', active: false });
      }
      dispatch({ type: 'toggle_princess' });
      ui.flashControlFeedback('princess');
    },
    toggleVista() {
      sound.unlock();
      togglePanoramicVista();
    },
    toggleCastleInterior() {
      sound.unlock();
      if (state.phase !== 'playing') return;
      if (state.castleInterior !== null) {
        dispatch({ type: 'exit_castle' });
      } else if (state.princessStage === 'princess' && state.inShelter) {
        dispatch({ type: 'enter_castle' });
      } else if (state.princessStage === 'snake') {
        controls.togglePrincess();
      }
    },
    castleInteract: interactInCastle,
    outdoorInteract: interactOutdoors,
    outdoorCancel: cancelOutdoor,
    cameraLook(nx: number, ny: number) {
      renderer.setCameraLook(nx, ny);
    },
  };

  const switchCastle = (delta: -1 | 1): void => {
    if (state.phase !== 'playing' || state.castleInterior === null) return;
    const nextId = getAdjacentSignatureShelterId(
      state.shelters,
      state.castleInterior.shelterKind,
      delta,
    );
    if (nextId) {
      dispatch({ type: 'enter_castle', shelterId: nextId });
    }
  };

  const togglePanoramicVista = (): boolean => {
    const active = renderer.togglePanoramicMode();
    ui.setPanoramicActive(active);
    if (active) {
      ui.showToast(
        '🔭 Toàn Cảnh Điện Ảnh!',
        'Mở rộng tầm nhìn chiêm ngưỡng Vương Quốc & Kỳ Quan ✨',
        '🔭',
      );
    } else {
      ui.showToast('🎮 Góc Nhìn Chiến Đấu', 'Quay về góc nhìn săn Bot linh hoạt!', '🎮');
    }
    return active;
  };

  const dualsense = new DualSenseManager(controls);
  dualsense.setVibrationEnabled(currentSettings.vibration);

  const uiCallbacks: GameUICallbacks = {
    onStartGame(mode, difficulty, playerName, ageProfile) {
      sound.unlock();
      startFromSelection(mode, difficulty, playerName, ageProfile);
    },
    onResumeGame() {
      sound.unlock();
      dispatch({ type: 'resume' });
    },
    onRespawnAtCastle() {
      sound.unlock();
      dispatch({ type: 'respawn_at_castle' });
    },
    onRestartGame() {
      sound.unlock();
      restartFromSelection(
        ui.getSelectedMode(),
        ui.getSelectedDifficulty(),
        ui.getSelectedPlayerName(),
        ui.getSelectedAgeProfile(),
      );
    },
    onTogglePause() {
      controls.togglePause();
    },
    onToggleAtlas() {
      controls.toggleAtlas?.();
    },
    onCloseAtlas() {
      if (atlasPausedGame && state.phase === 'paused') dispatch({ type: 'resume' });
      atlasPausedGame = false;
    },
    onSelectForm(form) {
      sound.unlock();
      dispatch({ type: 'morph', form });
      ui.flashControlFeedback('morph', state.form);
    },
    onActivateBooster(booster) {
      controls.activateBooster(booster);
    },
    onSelectTheme(theme: VisualTheme) {
      sound.unlock();
      currentSettings = { ...currentSettings, theme };
      saveSettings(currentSettings);
      renderer.setTheme(theme);
    },
    onToggleSound(enabled) {
      sound.unlock();
      currentSettings = { ...currentSettings, sound: enabled };
      saveSettings(currentSettings);
      sound.setSoundEnabled(enabled);
      voice.setEnabled(enabled);
    },
    onToggleMusic(enabled) {
      sound.unlock();
      currentSettings = { ...currentSettings, music: enabled };
      saveSettings(currentSettings);
      sound.setMusicEnabled(enabled);
    },
    onToggleVibration(enabled) {
      sound.unlock();
      currentSettings = { ...currentSettings, vibration: enabled };
      saveSettings(currentSettings);
      dualsense.setVibrationEnabled(enabled);
    },
    onConnectWebHid() {
      sound.unlock();
      return dualsense.connectWebHid(state.form);
    },
    onSelectAgeProfile(ageProfile: AgeProfile) {
      sound.unlock();
      currentSettings = { ...currentSettings, ageProfile };
      saveSettings(currentSettings);
      dispatch({ type: 'set_age_profile', ageProfile });
      ui.getOverlay().setAgeProfile(ageProfile);
    },
    onCastFairySkill(skill: FairySkillKind) {
      controls.castFairySkill(skill);
    },
    onButterflyHold(active: boolean) {
      controls.setButterflyHold(active);
    },
    onSpeakQuest() {
      voice.speakQuest(state.quest);
    },
    onSpeakLandmark(landmarkId: string) {
      sound.unlock();
      const lm = findLandmarkById(landmarkId, state.landmarks);
      if (!lm) return;
      sound.playWonderChime(lm.kind);
      voice.speakLandmark(lm, state.ageProfile);
    },
    onTogglePrincess() {
      controls.togglePrincess();
    },
    onToggleVista() {
      sound.unlock();
      return togglePanoramicVista();
    },
    onEnterCastle() {
      sound.unlock();
      if (state.phase === 'playing' && state.castleInterior === null && state.inShelter) {
        dispatch({ type: 'enter_castle' });
      }
    },
    onExitCastle() {
      sound.unlock();
      if (state.phase === 'playing' && state.castleInterior !== null) {
        dispatch({ type: 'exit_castle' });
      }
    },
    onSwitchCastle(delta: -1 | 1) {
      sound.unlock();
      switchCastle(delta);
    },
    onSelectCastle(shelterId: string) {
      sound.unlock();
      if (state.phase !== 'playing') return;
      dispatch({ type: 'enter_castle', shelterId });
    },
    onEquipCastleItem(slot: CastleCosmeticSlot, kind: ShelterKind | null, variant?: number) {
      sound.unlock();
      if (state.phase === 'playing') {
        dispatch({ type: 'equip_castle_item', slot, kind, variant });
      }
    },
    onFitPrincessStyle: fitPrincessStyle,
    onSetMermaidStory: setMermaidStory,
    onSpeakMermaidStory() {
      if (state.phase === 'playing' && state.castleInterior?.mermaidStoryOpen) {
        voice.speak(MERMAID_STORY_VI.join(' '));
      }
    },
    onCastleInteract: interactInCastle,
    onOutdoorInteract: interactOutdoors,
    onOutdoorCancel: cancelOutdoor,
  };

  const ui = new GameUI(uiRoot, uiCallbacks, currentSettings);
  const achievementTracker = new AchievementTracker((defs) => {
    for (const def of defs) {
      ui.showToast(`🏆 Danh hiệu: ${def.name}`, def.description, def.icon ?? '🏆');
    }
  });

  // --- Side-effecting reducer dispatch --------------------------------------
  function onStateChange(prev: GameState, next: GameState): void {
    const reachedGameOver = next.phase === 'gameover' && prev.phase !== 'gameover';
    const recovering = canRespawnAtCastle(next);
    if (!recovering) {
      castleRespawnAtMs = null;
    } else if (reachedGameOver) {
      keyboard.release();
      castleRespawnAtMs = performance.now() + CASTLE_RESPAWN_DELAY_MS;
    }
    if (
      prev.phase === 'playing' &&
      prev.castleInterior?.mermaidStoryOpen &&
      (!next.castleInterior?.mermaidStoryOpen || next.phase !== 'playing')
    ) {
      voice.cancel();
    }
    for (const ev of next.events) {
      if (ev.id <= lastHandledEventId) continue;
      lastHandledEventId = ev.id;
      sound.onEvent(ev, next);
      renderer.onEvent(ev, next);
      dualsense.onEvent(ev, next);
      voice.onEvent(ev, next);
      let screenPos = null;
      if (ev.cell) {
        const interior = next.castleInterior;
        if (interior) {
          const point = { x: 0, y: 0 };
          if (renderer.projectWorld(interior.pos.x, interior.pos.z, point)) screenPos = point;
        } else {
          screenPos = renderer.projectCell(ev.cell);
        }
      }
      ui.onEvent(ev, next, screenPos);
    }

    sound.updateMusicState(next);
    achievementTracker.onStateChange(prev, next);

    if (next.best > prev.best || reachedGameOver) {
      saveBest(next.best);
    }

    if (reachedGameOver && !recovering) {
      const nickname = next.playerName || loadOrCreateNickname();
      void submitScore('alltime', next.difficulty, next.score, {
        id: playerId,
        nickname,
      }).then(({ rank }) => {
        const unlocked = loadUnlockedAchievements();
        achievementTracker.applyUnlocks(evaluateLeaderboardAchievements(rank, unlocked));
      });

      const streak = recordDailyPlay();
      const unlocked = loadUnlockedAchievements();
      achievementTracker.applyUnlocks(evaluateStreakAchievements(streak.count, unlocked));
    }

    if (next.phase === 'playing' && (prev.phase === 'ready' || prev.phase === 'gameover')) {
      acc = 0;
      projAcc = 0;
    }

    ui.syncState(next);

    const needsFullSync =
      next.snake !== prev.snake ||
      next.bots !== prev.bots ||
      next.chompStreak !== prev.chompStreak ||
      next.orbs !== prev.orbs ||
      next.phase !== prev.phase ||
      next.form !== prev.form ||
      next.level !== prev.level ||
      next.playerName !== prev.playerName ||
      next.playerRank !== prev.playerRank ||
      next.arenaMargin !== prev.arenaMargin ||
      next.pendingShrink !== prev.pendingShrink ||
      next.config !== prev.config ||
      next.butterflyStage !== prev.butterflyStage ||
      next.princessStage !== prev.princessStage ||
      next.sprayActiveTicks !== prev.sprayActiveTicks ||
      next.discoveredLandmarkIds !== prev.discoveredLandmarkIds ||
      next.discoveredShelterIds !== prev.discoveredShelterIds ||
      next.castleInterior !== prev.castleInterior ||
      next.wardrobe !== prev.wardrobe;

    if (needsFullSync) {
      renderer.sync(next);
    } else if (
      next.projectiles !== prev.projectiles ||
      next.hostileProjectiles !== prev.hostileProjectiles ||
      next.hazards !== prev.hazards ||
      next.quest !== prev.quest ||
      next.food !== prev.food ||
      next.bonusFood !== prev.bonusFood ||
      next.gardenFlowers !== prev.gardenFlowers ||
      next.lightningBolts !== prev.lightningBolts ||
      next.aoeBlasts !== prev.aoeBlasts ||
      next.silkWebs !== prev.silkWebs ||
      next.frostZones !== prev.frostZones ||
      next.guardianFairy !== prev.guardianFairy
    ) {
      renderer.syncProjectiles(next);
    }
  }

  function dispatch(action: GameAction): void {
    const prev = state;
    state = reduce(state, action);
    if (state !== prev) onStateChange(prev, state);
  }

  // --- Attach input adapters & initial paint --------------------------------
  const keyboard = attachKeyboard(controls);
  const detachTouch = createTouchControls(uiRoot, controls);
  const detachSwipe = attachSwipe(appRoot, controls, (x, y) => {
    if (state.phase !== 'playing' || state.castleInterior === null) return;
    const pick = renderer.pickCastleInteraction(x, y);
    if (pick?.kind === 'style') fitPrincessStyle(pick.styleKind);
    if (pick?.kind === 'mermaid') setMermaidStory(true);
    if (pick?.kind === 'activity') interactInCastle(pick.activity);
  });

  const unlockAudioOnGesture = (): void => {
    sound.unlock();
  };
  window.addEventListener('pointerdown', unlockAudioOnGesture, { passive: true });
  window.addEventListener('keydown', unlockAudioOnGesture, { passive: true });

  function placeEdibleBotAheadForTest(): number {
    if (state.phase !== 'playing') return 0;
    const playerHead = state.snake[0];
    if (!playerHead) return 0;

    const botLevel = 3;
    const segmentCount = targetBotSpineLength(botLevel, false);
    const heading = normalizeAngle(state.heading);
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    const tailDist = 1.5;
    const headDist = tailDist + (segmentCount - 1) * SEGMENT_SPACING;
    const safeBound = Math.max(4, state.config.worldRadius - 2.5);
    const botHead: Vec2 = {
      x: clamp(playerHead.x + fx * headDist, -safeBound, safeBound),
      z: clamp(playerHead.z + fz * headDist, -safeBound, safeBound),
    };
    const spine = buildStraightSpine(botHead, heading, segmentCount);
    const prevSpine = spine.map((p) => ({ ...p }));
    const maxBotId = state.bots.reduce((max, b) => Math.max(max, b.id), 0);
    const testBot: BotSnake = {
      id: maxBotId + 1000,
      name: 'Bot Test Nhí',
      skin: 'gold_armor',
      isBoss: false,
      level: botLevel,
      maxLevel: botLevel,
      chompedTicks: 0,
      bittenSegments: 0,
      head: botHead,
      prevHead: { ...botHead },
      heading,
      spine,
      prevSpine,
      frozenTicks: 16,
      powerForm: powerFormForSkin('gold_armor'),
    };

    const farBots = state.bots.filter(
      (b) =>
        euclideanDistance(b.head, playerHead) >= 24 &&
        euclideanDistance(b.head, botHead) >= 24 &&
        b.spine.every(
          (seg) =>
            euclideanDistance(seg, playerHead) >= 22 && euclideanDistance(seg, botHead) >= 22,
        ),
    );
    const nextBots: readonly BotSnake[] = [testBot, ...farBots];
    const activeBossId =
      state.activeBossId !== null && nextBots.some((b) => b.id === state.activeBossId)
        ? state.activeBossId
        : null;
    const board = computeLeaderboard({
      playerName: state.playerName,
      playerLevel: state.level,
      bots: nextBots,
      activeBossId,
    });

    state = {
      ...state,
      targetHeading: null,
      bots: nextBots,
      activeBossId,
      hazards: state.hazards.filter(
        (h) =>
          euclideanDistance(h.cell, playerHead) >= 12 && euclideanDistance(h.cell, botHead) >= 12,
      ),
      orbs: state.orbs.filter(
        (o) => !spine.some((seg) => Math.hypot(o.x - seg.x, o.z - seg.z) < 2.0),
      ),
      chompStreak: 0,
      chompStreakTicks: 0,
      leaderboard: board.leaderboard,
      playerRank: board.playerRank,
      crownTarget: board.crownTarget,
      config: {
        ...state.config,
        botCount: Math.max(1, nextBots.length),
      },
    };
    renderer.sync(state);
    ui.syncState(state);
    return testBot.spine.length;
  }

  function placeFrostTargetsAheadForTest(): {
    readonly botId: number;
    readonly hazardId: number;
  } | null {
    if (state.phase !== 'playing') return null;
    const playerHead = state.snake[0];
    if (!playerHead) return null;

    const heading = normalizeAngle(state.heading);
    const fx = Math.cos(heading);
    const fz = Math.sin(heading);
    const px = -fz;
    const pz = fx;
    const safeBound = Math.max(4, state.config.worldRadius - 3);

    const botHead: Vec2 = {
      x: clamp(playerHead.x + px * 4.2 + fx * 1.4, -safeBound, safeBound),
      z: clamp(playerHead.z + pz * 4.2 + fz * 1.4, -safeBound, safeBound),
    };
    const botLevel = 3;
    const segmentCount = targetBotSpineLength(botLevel, false);
    const spine = buildStraightSpine(botHead, heading, segmentCount);
    const prevSpine = spine.map((p) => ({ ...p }));
    const botId = state.bots.reduce((max, b) => Math.max(max, b.id), 0) + 1001;
    const frostBot: BotSnake = {
      id: botId,
      name: 'Bot Băng Test',
      skin: 'gold_armor',
      isBoss: false,
      level: botLevel,
      maxLevel: botLevel,
      chompedTicks: 0,
      bittenSegments: 0,
      head: botHead,
      prevHead: { ...botHead },
      heading,
      spine,
      prevSpine,
      frozenTicks: 0,
      powerForm: powerFormForSkin('gold_armor'),
    };

    const hazardCell: Vec2 = {
      x: clamp(playerHead.x - px * 4.2 + fx * 1.4, -safeBound, safeBound),
      z: clamp(playerHead.z - pz * 4.2 + fz * 1.4, -safeBound, safeBound),
    };
    const hazardId = state.hazards.reduce((max, h) => Math.max(max, h.id), 0) + 1001;
    const frostHazard: Hazard = {
      id: hazardId,
      cell: hazardCell,
      prevCell: { ...hazardCell },
      kind: 'slime',
      hp: 2,
      maxHp: 2,
      frozenTicks: 0,
      warningTicks: 0,
    };

    const nextBots: readonly BotSnake[] = [frostBot, ...state.bots];
    const nextHazards: readonly Hazard[] = [frostHazard, ...state.hazards];
    const board = computeLeaderboard({
      playerName: state.playerName,
      playerLevel: state.level,
      bots: nextBots,
      activeBossId: state.activeBossId,
    });

    state = {
      ...state,
      bots: nextBots,
      hazards: nextHazards,
      leaderboard: board.leaderboard,
      playerRank: board.playerRank,
      crownTarget: board.crownTarget,
      config: {
        ...state.config,
        botCount: Math.max(1, nextBots.length),
      },
    };
    renderer.sync(state);
    ui.syncState(state);
    return { botId, hazardId };
  }

  function spawnQuestForTest(kind?: QuestKind): BrainQuest | null {
    if (state.phase !== 'playing') return null;
    const spawned = spawnQuest(state, state.rng, kind);
    if (!spawned.quest) return null;

    state = {
      ...state,
      quest: spawned.quest,
      rng: spawned.rng,
    };
    renderer.sync(state);
    ui.syncState(state);
    return spawned.quest;
  }

  function spawnGuardianFairyForTest(kind?: GuardianFairyKind): GuardianFairyState | null {
    if (state.phase !== 'playing') return null;
    const prev = state;
    const next = spawnGuardianFairyNow(prev, kind);
    if (next === prev) return null;
    state = next;
    onStateChange(prev, next);
    return state.guardianFairy;
  }

  function teleportToLandmarkForTest(landmarkId = 'landmark-world-tree'): boolean {
    if (state.phase !== 'playing') return false;
    const lm = findLandmarkById(landmarkId, state.landmarks);
    if (!lm) return false;

    const targetPos: Vec2 = { x: lm.x, z: lm.z };
    const heading = normalizeAngle(state.heading);
    const segCount = Math.max(3, state.snake.length);
    const nextSnake = buildStraightSpine(targetPos, heading, segCount);
    const nextPrevSnake = nextSnake.map((p) => ({ ...p }));

    const safeBots = state.bots.filter(
      (b) =>
        euclideanDistance(b.head, targetPos) >= 18 &&
        b.spine.every((seg) => euclideanDistance(seg, targetPos) >= 15),
    );
    const activeBossId =
      state.activeBossId !== null && safeBots.some((b) => b.id === state.activeBossId)
        ? state.activeBossId
        : null;
    const board = computeLeaderboard({
      playerName: state.playerName,
      playerLevel: state.level,
      bots: safeBots,
      activeBossId,
    });

    state = {
      ...state,
      snake: nextSnake,
      prevSnake: nextPrevSnake,
      inShelter: false,
      currentShelterId: null,
      currentLandmarkId: null,
      bots: safeBots,
      activeBossId,
      hazards: state.hazards.filter((h) => euclideanDistance(h.cell, targetPos) >= 15),
      hostileProjectiles: state.hostileProjectiles.filter(
        (p) => Math.hypot(p.x - targetPos.x, p.z - targetPos.z) >= 15,
      ),
      leaderboard: board.leaderboard,
      playerRank: board.playerRank,
      crownTarget: board.crownTarget,
      config: {
        ...state.config,
        botCount: Math.max(1, safeBots.length),
      },
    };

    dispatch({ type: 'tick' });
    renderer.sync(state);
    ui.syncState(state);
    return true;
  }

  function setPanoramicForTest(enabled: boolean): void {
    renderer.setPanoramicMode(enabled);
    ui.setPanoramicActive(enabled);
  }

  function enterCastleForTest(shelterId = 'shelter-castle-center'): boolean {
    if (state.phase !== 'playing') return false;
    dispatch({ type: 'enter_castle', shelterId });
    return state.castleInterior !== null;
  }

  function castleInteractForTest(activity?: CastleInteractionKind): boolean {
    if (state.phase !== 'playing' || state.castleInterior === null) return false;
    const prev = state;
    dispatch({ type: 'castle_interact', activity });
    return activity !== undefined
      ? state.castleInterior?.activity?.kind === activity
      : state !== prev;
  }

  window.__snakeGame = {
    getState: () => state,
    placeEdibleBotAheadForTest,
    placeFrostTargetsAheadForTest,
    spawnQuestForTest,
    spawnGuardianFairyForTest,
    teleportToLandmarkForTest,
    setPanoramicForTest,
    enterCastleForTest,
    castleInteractForTest,
  };

  renderer.sync(state);
  ui.syncState(state);
  sound.updateMusicState(state);

  // --- 60fps simulation & interpolated rendering loop -----------------------
  let lastFrame = performance.now();
  let rafId = 0;

  const projectWorld = (x: number, z: number, out: { x: number; y: number }): boolean =>
    renderer.projectWorld(x, z, out);

  function frame(now: number): void {
    rafId = requestAnimationFrame(frame);

    const dtMs = Math.min(Math.max(0, now - lastFrame), MAX_FRAME_DELTA_MS);
    lastFrame = now;

    const controllerStatus = dualsense.poll(dtMs, state);
    ui.syncController(controllerStatus);
    if (controllerStatus.pressedLabels.length > 0) {
      sound.unlock();
    }

    let alpha = 1;
    let projectileAlpha = 1;

    if (state.phase === 'playing') {
      acc += dtMs;
      let tickSteps = 0;
      while (state.phase === 'playing' && tickSteps < MAX_STEPS_PER_FRAME) {
        const stepTick = effectiveTickInterval();
        if (acc < stepTick) break;
        acc -= stepTick;
        tickSteps++;
        dispatch({ type: 'tick' });
      }
      if (tickSteps >= MAX_STEPS_PER_FRAME) {
        const capTick = effectiveTickInterval();
        if (acc >= capTick) acc %= capTick;
      }

      projAcc += dtMs;
      let projSteps = 0;
      while (
        state.phase === 'playing' &&
        projAcc >= PROJECTILE_STEP_MS &&
        projSteps < MAX_STEPS_PER_FRAME
      ) {
        projAcc -= PROJECTILE_STEP_MS;
        projSteps++;
        dispatch({ type: 'projectile_step', dtMs: PROJECTILE_STEP_MS });
      }
      if (projSteps >= MAX_STEPS_PER_FRAME && projAcc >= PROJECTILE_STEP_MS) {
        projAcc %= PROJECTILE_STEP_MS;
      }

      if (state.phase === 'playing') {
        alpha = Math.min(1, acc / effectiveTickInterval());
        projectileAlpha = Math.min(1, projAcc / PROJECTILE_STEP_MS);
      }
    } else if (castleRespawnAtMs !== null && now >= castleRespawnAtMs) {
      dispatch({ type: 'respawn_at_castle' });
    }

    renderer.draw(alpha, projectileAlpha, now / 1000, dtMs / 1000, state);
    ui.updateSurvivalThreats(state, projectWorld);
  }

  rafId = requestAnimationFrame(frame);

  // --- Viewport resize & lifecycle cleanup ----------------------------------
  const handleResize = (): void => renderer.resize();
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', handleResize);
  window.visualViewport?.addEventListener('resize', handleResize);

  const cleanup = (): void => {
    cancelAnimationFrame(rafId);
    delete window.__snakeGame;
    window.removeEventListener('pointerdown', unlockAudioOnGesture);
    window.removeEventListener('keydown', unlockAudioOnGesture);
    window.removeEventListener('resize', handleResize);
    window.removeEventListener('orientationchange', handleResize);
    window.visualViewport?.removeEventListener('resize', handleResize);
    keyboard.dispose();
    detachTouch();
    detachSwipe();
    dualsense.dispose();
    sound.dispose();
    voice.cancel();
    ui.dispose();
    renderer.dispose();
  };

  window.addEventListener('beforeunload', cleanup, { once: true });
}

bootstrap();
