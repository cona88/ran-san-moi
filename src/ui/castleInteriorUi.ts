import {
  CASTLE_ACTIVITIES,
  CASTLE_ACTIVITY_KINDS,
  CASTLE_ROYAL_SETS,
  CASTLE_ZONE_ACTIVITY,
  canTalkToFairyGuide,
  castleActivityPerformTicks,
  FAIRY_GUIDE_NAME_VI,
} from '../core';
import type {
  CastleCosmeticSlot,
  CastleInteractionKind,
  CastleInteriorZone,
  GameState,
  RoyalWardrobeState,
  ShelterKind,
} from '../core/types';
import { el } from './dom';
import type { GameUICallbacks } from './types';

interface SlotCardRefs {
  readonly slot: CastleCosmeticSlot;
  readonly cardEl: HTMLElement;
  readonly prevBtn: HTMLButtonElement;
  readonly nextBtn: HTMLButtonElement;
  readonly emojiEl: HTMLElement;
  readonly nameEl: HTMLElement;
  readonly originEl: HTMLElement;
  readonly equipBtn: HTMLButtonElement;
  selectedKind: ShelterKind | null;
}

const SLOT_META: Readonly<
  Record<
    CastleCosmeticSlot,
    {
      readonly headerVi: string;
      readonly defaultEmoji: string;
      readonly defaultNameVi: string;
    }
  >
> = {
  outfit: {
    headerVi: '👗 Bộ Trang Phục',
    defaultEmoji: '🐍',
    defaultNameVi: 'Trang Phục Mặc Định',
  },
  makeup: {
    headerVi: '💄 Trang Điểm & Vương Miện',
    defaultEmoji: '✨',
    defaultNameVi: 'Vẻ Đẹp Tự Nhiên Mặc Định',
  },
  weapon: {
    headerVi: '⚔️ Vũ Khí Đặc Trưng',
    defaultEmoji: '🌟',
    defaultNameVi: 'Tay Phép Mặc Định',
  },
};

const PALACE_QUICK_TABS: ReadonlyArray<{
  readonly kind: ShelterKind;
  readonly shelterId: string;
  readonly emoji: string;
  readonly shortVi: string;
}> = [
  { kind: 'castle', shelterId: 'shelter-castle-center', emoji: '🏰', shortVi: 'Vàng' },
  { kind: 'fairy', shelterId: 'shelter-fairy-palace', emoji: '🧚‍♀️', shortVi: 'Thần Tiên' },
  { kind: 'mermaid', shelterId: 'shelter-mermaid-sw', emoji: '🧜‍♀️', shortVi: 'Tiên Cá' },
  { kind: 'candy', shelterId: 'shelter-candy-ne', emoji: '🍭', shortVi: 'Kẹo' },
  { kind: 'blossom', shelterId: 'shelter-blossom-nw', emoji: '🌸', shortVi: 'Đào' },
  { kind: 'crystal', shelterId: 'shelter-crystal-east', emoji: '💎', shortVi: 'Pha Lê' },
  { kind: 'starlight', shelterId: 'shelter-starlight-se', emoji: '⭐', shortVi: 'Sao' },
  { kind: 'mushroom', shelterId: 'shelter-mushroom-north', emoji: '🍄', shortVi: 'Nấm' },
];

const FAIRY_TOUR_LINES = [
  'Đi cùng mình qua Vườn Tiên nhé!',
  'Nhìn kìa, các bạn tiên đang khiêu vũ!',
  'Mình đi men theo Suối Cầu Vồng nào.',
  'Tủ Váy Hoa ở ngay phía trước rồi!',
] as const;

function zonePromptVi(zone: CastleInteriorZone | null): string {
  switch (zone) {
    case 'vanity':
      return '🪞 Bàn Trang Điểm • Bấm để trang điểm!';
    case 'throne':
      return '👑 Ngai Vàng Hoàng Gia • Bấm để ngồi!';
    case 'banquet':
      return '🎂 Tiệc Sinh Nhật • Bấm để ăn bánh!';
    case 'wardrobe':
      return '👗 Tủ Quần Áo Thần Kỳ • Bấm để thay váy!';
    case 'harp':
      return '🎵 Đàn Hạc Vàng • Bấm để đánh đàn!';
    case 'chest':
      return '💎 Rương Báu • Bấm để mở!';
    case 'swing':
      return '🌸 Xích Đu Hoa • Bấm để chơi đu!';
    case 'spellbook':
      return '📖 Sách Phép • Lật trang để gọi những chữ phép!';
    case 'crystal_ball':
      return '🔮 Quả Cầu Pha Lê • Đánh thức những vì sao!';
    case 'flowers':
      return '🌷 Chậu Hoa • Tưới nước cho hoa nở!';
    case 'lantern':
      return '🏮 Đèn Lồng Ước Nguyện • Gửi điều ước lên cao!';
    case 'outfit':
      return '👗 Bục Lễ Phục Hoàng Gia • Chạm để mặc thử ngay!';
    case 'makeup':
      return '💄 Bục Trang Điểm & Vương Miện • Tỏa sáng kiêu sa!';
    case 'weapon':
      return '⚔️ Bục Vũ Khí Đặc Trưng • Nhận bảo vật phép thuật!';
    case 'exit':
      return '🚪 Cổng Ánh Sáng • Bước qua hoặc bấm R / ○ để ra Vương Quốc!';
    default:
      return '✨ Chạm biểu tượng đồ vật để chơi • △ / E đổi cung điện • □ mặc cả bộ';
  }
}

function equippedForSlot(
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

function itemVisualForSlot(
  slot: CastleCosmeticSlot,
  kind: ShelterKind | null,
): { readonly emoji: string; readonly nameVi: string; readonly originVi: string } {
  if (kind === null) {
    const def = SLOT_META[slot];
    return {
      emoji: def.defaultEmoji,
      nameVi: def.defaultNameVi,
      originVi: 'Phong cách Rắn Tiên nguyên bản',
    };
  }
  const set = CASTLE_ROYAL_SETS[kind];
  switch (slot) {
    case 'outfit':
      return {
        emoji: set.outfitEmoji,
        nameVi: set.outfitNameVi,
        originVi: set.themeTitleVi,
      };
    case 'makeup':
      return {
        emoji: set.makeupEmoji,
        nameVi: set.makeupNameVi,
        originVi: set.themeTitleVi,
      };
    case 'weapon':
      return {
        emoji: set.weaponEmoji,
        nameVi: set.weaponNameVi,
        originVi: set.themeTitleVi,
      };
  }
}

function hexToCss(hex: number): string {
  return `#${(hex & 0xffffff).toString(16).padStart(6, '0')}`;
}

/**
 * Outer-world `#enter-castle-btn` (shown when safe inside a shelter) and
 * luxury `#castle-interior-hud` (Top Palace Header + 3-slot Royal Boutique Wardrobe Bar).
 */
export class CastleInteriorUI {
  private readonly enterBtnEl: HTMLButtonElement;
  private readonly enterEmojiEl: HTMLElement;

  private readonly hudRootEl: HTMLElement;
  private readonly headerEl: HTMLElement;
  private readonly collectorBadgeEl: HTMLElement;
  private readonly exitBtnEl: HTMLButtonElement;
  private readonly palaceTabBtns: ReadonlyArray<{
    readonly kind: ShelterKind;
    readonly btnEl: HTMLButtonElement;
  }>;
  private readonly prevCastleBtnEl: HTMLButtonElement;
  private readonly nextCastleBtnEl: HTMLButtonElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly zonePromptEl: HTMLElement;
  private readonly interactBtnEl: HTMLButtonElement;
  private readonly interactLabelEl: HTMLElement;
  private readonly activityChips: ReadonlyArray<{
    readonly kind: CastleInteractionKind;
    readonly btnEl: HTMLButtonElement;
  }>;
  private readonly boutiqueBarEl: HTMLElement;
  private readonly slotCards: readonly SlotCardRefs[];

  private lastEnterKey = '';
  private lastInteriorKey = '';
  private activeShelterId: string | null = null;
  private browsableOptions: readonly (ShelterKind | null)[] = ['castle', null];

  constructor(
    parent: HTMLElement,
    private readonly callbacks: GameUICallbacks,
  ) {
    // 1. Outer-world Enter-Castle Button (#enter-castle-btn)
    this.enterEmojiEl = el('span', { className: 'enter-castle-emoji', text: '🏰' });
    const enterTextWrap = el(
      'span',
      { className: 'enter-castle-text' },
      el('span', { className: 'enter-castle-label', text: 'VÀO LÂU ĐÀI' }),
      el('span', { className: 'enter-castle-hint', text: 'Phím R • L1+Pad' }),
    );
    this.enterBtnEl = el(
      'button',
      {
        id: 'enter-castle-btn',
        className: 'enter-castle-btn hidden',
        type: 'button',
        title: 'Bước vào khám phá Nội Thất Lâu Đài & Tủ Đồ Hoàng Gia (Phím R hoặc L1+Touchpad)',
        ariaLabel: 'Vào khám phá Nội Thất Lâu Đài',
      },
      this.enterEmojiEl,
      enterTextWrap,
    );
    this.enterBtnEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onEnterCastle?.();
    });
    parent.appendChild(this.enterBtnEl);

    // 2. Palace Interior HUD (#castle-interior-hud)
    this.collectorBadgeEl = el('span', {
      className: 'castle-collector-badge',
      text: '🏛️ Đã thăm 1/12 Lâu Đài',
    });
    this.exitBtnEl = el('button', {
      id: 'exit-castle-btn',
      className: 'exit-castle-btn',
      type: 'button',
      text: '🚪 Ra Vương Quốc',
      title: 'Rời đại sảnh lâu đài quay ra Vương Quốc (Phím R hoặc nút ○)',
      ariaLabel: 'Rời lâu đài quay ra Vương Quốc',
    });
    this.exitBtnEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onExitCastle?.();
    });

    const topRow = el(
      'div',
      { className: 'castle-header-top-row' },
      this.collectorBadgeEl,
      this.exitBtnEl,
    );
    this.palaceTabBtns = PALACE_QUICK_TABS.map((tab) => {
      const btnEl = el('button', {
        className: 'castle-palace-tab',
        type: 'button',
        title: `Tham quan ${CASTLE_ROYAL_SETS[tab.kind].themeTitleVi}`,
        ariaLabel: `Tham quan ${CASTLE_ROYAL_SETS[tab.kind].themeTitleVi}`,
      });
      btnEl.dataset.palaceKind = tab.kind;
      btnEl.textContent = `${tab.emoji} ${tab.shortVi}`;
      btnEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.callbacks.onSelectCastle?.(tab.shelterId);
      });
      return { kind: tab.kind, btnEl };
    });
    const palaceTabsEl = el(
      'div',
      {
        id: 'castle-palace-tabs',
        className: 'castle-palace-tabs',
        ariaLabel: 'Chọn nhanh 8 Lâu Đài Hoàng Gia',
      },
      ...this.palaceTabBtns.map((t) => t.btnEl),
    );
    palaceTabsEl.setAttribute('role', 'tablist');

    this.titleEl = el('div', { className: 'castle-header-title', text: '' });
    this.prevCastleBtnEl = el('button', {
      id: 'prev-castle-btn',
      className: 'castle-switch-btn',
      type: 'button',
      text: '‹ Trước (Q)',
      title: 'Tham quan lâu đài trước (Phím Q)',
      ariaLabel: 'Tham quan lâu đài trước',
    });
    this.prevCastleBtnEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onSwitchCastle?.(-1);
    });
    this.nextCastleBtnEl = el('button', {
      id: 'next-castle-btn',
      className: 'castle-switch-btn',
      type: 'button',
      text: 'Tiếp (△/E) ›',
      title: 'Tham quan lâu đài tiếp theo (Phím E hoặc nút △ trên DualSense)',
      ariaLabel: 'Tham quan lâu đài tiếp theo',
    });
    this.nextCastleBtnEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onSwitchCastle?.(1);
    });
    const titleNavRow = el(
      'div',
      { className: 'castle-title-nav-row' },
      this.prevCastleBtnEl,
      this.titleEl,
      this.nextCastleBtnEl,
    );
    this.subtitleEl = el('div', { className: 'castle-header-subtitle', text: '' });
    this.zonePromptEl = el('div', { className: 'castle-zone-prompt', text: '' });
    this.zonePromptEl.setAttribute('role', 'status');

    this.interactLabelEl = el('span', { className: 'castle-interact-label', text: '' });
    this.interactBtnEl = el(
      'button',
      {
        id: 'castle-interact-btn',
        className: 'castle-interact-btn hidden',
        type: 'button',
      },
      this.interactLabelEl,
    );
    this.interactBtnEl.addEventListener('click', (ev) => {
      ev.stopPropagation();
      if (this.interactBtnEl.getAttribute('aria-disabled') !== 'true') {
        this.callbacks.onCastleInteract?.();
      }
    });

    this.activityChips = CASTLE_ACTIVITY_KINDS.map((kind) => {
      const spec = CASTLE_ACTIVITIES[kind];
      const btnEl = el('button', {
        className: 'castle-activity-chip',
        type: 'button',
        text: spec.emoji,
        title: spec.labelVi,
        ariaLabel: spec.labelVi,
      });
      btnEl.dataset['activity'] = kind;
      btnEl.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (btnEl.getAttribute('aria-disabled') !== 'true') {
          this.callbacks.onCastleInteract?.(kind);
        }
      });
      return { kind, btnEl };
    });
    const activityRowEl = el(
      'div',
      {
        id: 'castle-activity-row',
        className: 'castle-activity-row',
        ariaLabel: 'Hoạt động vui chơi trong lâu đài',
      },
      ...this.activityChips.map((c) => c.btnEl),
    );

    this.headerEl = el(
      'div',
      { id: 'castle-interior-header', className: 'castle-interior-header' },
      topRow,
      palaceTabsEl,
      titleNavRow,
      this.subtitleEl,
      this.zonePromptEl,
      this.interactBtnEl,
      activityRowEl,
    );

    const slots: readonly CastleCosmeticSlot[] = ['outfit', 'makeup', 'weapon'];
    this.slotCards = slots.map((slot) => this.buildSlotCard(slot));
    this.boutiqueBarEl = el(
      'div',
      { id: 'castle-boutique-bar', className: 'castle-boutique-bar' },
      ...this.slotCards.map((c) => c.cardEl),
    );

    this.hudRootEl = el(
      'section',
      {
        id: 'castle-interior-hud',
        className: 'castle-interior-hud hidden',
        ariaLabel: 'Đại Sảnh Nội Thất Lâu Đài & Tủ Đồ Hoàng Gia',
      },
      this.headerEl,
      this.boutiqueBarEl,
    );
    parent.appendChild(this.hudRootEl);
  }

  syncState(state: GameState): void {
    const interior = state.castleInterior ?? null;
    const canShowEnter =
      state.phase === 'playing' &&
      interior === null &&
      state.princessStage === 'princess' &&
      state.inShelter &&
      state.currentShelterId !== null;

    const enterKey = `${canShowEnter ? 1 : 0}|${state.currentShelterId ?? ''}`;
    if (enterKey !== this.lastEnterKey) {
      this.lastEnterKey = enterKey;
      this.enterBtnEl.classList.toggle('hidden', !canShowEnter);
      if (canShowEnter) {
        const shelter = state.shelters.find((s) => s.id === state.currentShelterId);
        const set = shelter ? CASTLE_ROYAL_SETS[shelter.kind] : null;
        this.enterEmojiEl.textContent = set ? set.outfitEmoji : '🏰';
      }
    }

    const showInterior = state.phase === 'playing' && interior !== null;
    if (!showInterior || !interior) {
      this.activeShelterId = null;
      if (this.lastInteriorKey !== 'hidden') {
        this.lastInteriorKey = 'hidden';
        this.hudRootEl.classList.add('hidden');
      }
      return;
    }

    const wardrobe = state.wardrobe;
    const unlockedKey = wardrobe.unlockedKinds.join(',');
    const visitedCount = wardrobe.visitedInteriorIds.length;
    const totalShelters = state.shelters.length;

    // When entering a palace, focus all 3 boutique cards on this palace's signature Royal Set.
    if (this.activeShelterId !== interior.shelterId) {
      this.activeShelterId = interior.shelterId;
      for (const card of this.slotCards) {
        card.selectedKind = interior.shelterKind;
      }
      this.lastInteriorKey = '';
    }

    const activity = interior.activity ?? null;
    const actSpec = activity ? CASTLE_ACTIVITIES[activity.kind] : null;
    const isHold = actSpec !== null && actSpec.durationTicks === 0;
    const isApproaching = activity !== null && castleActivityPerformTicks(activity) < 0;
    let progress = 0;
    if (activity && actSpec && actSpec.durationTicks > 0) {
      progress = Math.min(1, activity.ticks / (activity.approachTicks + actSpec.durationTicks));
    }
    const progressStep = Math.floor(progress * 20);
    const doneActivities = interior.doneActivities ?? [];
    const doneKey = doneActivities.join(',');
    const tour = interior.fairyTour;
    const guiding = tour?.status === 'guiding';
    let guidePrompt = '';
    let guideAction = '';
    if (guiding) {
      guidePrompt = FAIRY_TOUR_LINES[tour.nextStop] ?? '';
      guideAction = 'Dừng đi theo';
    } else if (tour?.status === 'arrived') {
      guidePrompt = tour.fitted
        ? 'Hẹn gặp lại ở Vườn Tiên nhé!'
        : 'Tủ Váy Hoa đây rồi. Thử váy cầu vồng nhé!';
      if (!tour.fitted) guideAction = '👗 Thử váy cầu vồng';
    } else if (!activity && canTalkToFairyGuide(interior)) {
      guidePrompt = 'Mình dẫn bạn đi ngắm vườn và thử váy nhé?';
      guideAction = `🧚 Đi cùng ${FAIRY_GUIDE_NAME_VI}`;
    }

    const interiorKey = [
      interior.shelterId,
      interior.shelterKind,
      interior.nearZone ?? 'none',
      activity?.kind ?? 'none',
      progressStep,
      isApproaching ? 1 : 0,
      isHold ? 1 : 0,
      guidePrompt,
      guideAction,
      doneKey,
      visitedCount,
      totalShelters,
      unlockedKey,
      wardrobe.equippedOutfit ?? 'null',
      wardrobe.equippedMakeup ?? 'null',
      wardrobe.equippedWeapon ?? 'null',
      ...this.slotCards.map((c) => c.selectedKind ?? 'null'),
    ].join('|');

    if (interiorKey === this.lastInteriorKey) return;
    this.lastInteriorKey = interiorKey;

    this.hudRootEl.classList.remove('hidden');
    this.hudRootEl.style.setProperty('--palace-accent', hexToCss(interior.accentHex));
    this.hudRootEl.dataset.palaceKind = interior.shelterKind;

    const royalSet = CASTLE_ROYAL_SETS[interior.shelterKind];
    this.titleEl.textContent = interior.shelterNameVi || royalSet.themeTitleVi;
    this.subtitleEl.textContent = royalSet.interiorSubtitleVi;
    let prompt = zonePromptVi(actSpec?.zone ?? interior.nearZone);
    if (guidePrompt) {
      prompt = `${FAIRY_GUIDE_NAME_VI} · ${guidePrompt}`;
    } else if (interior.shelterKind === 'fairy' && interior.nearZone === null) {
      prompt = `🧚 ${FAIRY_GUIDE_NAME_VI} đang đợi ở lối vào.`;
    }
    if (this.zonePromptEl.textContent !== prompt) this.zonePromptEl.textContent = prompt;
    this.zonePromptEl.classList.toggle('has-fairy-guide', Boolean(guidePrompt));
    this.collectorBadgeEl.textContent = `🏛️ Đã thăm ${visitedCount}/${totalShelters} Lâu Đài`;

    let actionLabel = '';
    const busy = Boolean(activity && !isHold);
    if (activity && actSpec) {
      actionLabel = isHold ? '🙋 Đứng Dậy' : `${actSpec.emoji} ${actSpec.busyVi}…`;
      if (isApproaching && !isHold) actionLabel = `${actSpec.emoji} Đang di chuyển…`;
    } else if (guideAction) {
      actionLabel = guideAction;
    } else {
      const zoneActKind = interior.nearZone ? CASTLE_ZONE_ACTIVITY[interior.nearZone] : undefined;
      if (zoneActKind) {
        const zoneSpec = CASTLE_ACTIVITIES[zoneActKind];
        actionLabel = `${zoneSpec.emoji} ${zoneSpec.labelVi}`;
      }
    }
    const actionText = actionLabel && !busy ? `${actionLabel} • Space / ✕` : actionLabel;
    if (this.interactLabelEl.textContent !== actionText)
      this.interactLabelEl.textContent = actionText;
    this.interactBtnEl.classList.toggle('hidden', !actionLabel);
    this.interactBtnEl.classList.toggle('has-fairy-guide', Boolean(guideAction && !activity));
    this.interactBtnEl.classList.toggle('is-busy', busy);
    this.interactBtnEl.setAttribute('aria-disabled', String(busy));
    if (busy) {
      this.interactBtnEl.style.setProperty('--progress', `${Math.round(progress * 100)}%`);
    } else {
      this.interactBtnEl.style.removeProperty('--progress');
    }

    for (const chip of this.activityChips) {
      const isAct = activity?.kind === chip.kind;
      const isDone = doneActivities.includes(chip.kind);
      chip.btnEl.classList.toggle('is-active', isAct);
      chip.btnEl.classList.toggle('is-done', isDone);
      chip.btnEl.setAttribute('aria-pressed', String(isAct));
      chip.btnEl.setAttribute('aria-disabled', String(busy));
    }

    for (const tab of this.palaceTabBtns) {
      const isActive = tab.kind === interior.shelterKind;
      const isVisited = wardrobe.unlockedKinds.includes(tab.kind);
      tab.btnEl.classList.toggle('is-active', isActive);
      tab.btnEl.classList.toggle('is-visited', isVisited);
      tab.btnEl.setAttribute('aria-selected', String(isActive));
    }

    const kinds: ShelterKind[] = [interior.shelterKind];
    for (const k of wardrobe.unlockedKinds) {
      if (!kinds.includes(k)) kinds.push(k);
    }
    this.browsableOptions = [...kinds, null];

    this.renderBoutiqueCards(wardrobe);
  }

  dispose(): void {
    this.enterBtnEl.remove();
    this.hudRootEl.remove();
  }

  private buildSlotCard(slot: CastleCosmeticSlot): SlotCardRefs {
    const meta = SLOT_META[slot];
    const slotLabel = el('span', { className: 'boutique-slot-label', text: meta.headerVi });

    const prevBtn = el('button', {
      className: 'boutique-cycle-btn prev',
      type: 'button',
      text: '‹',
      title: 'Xem bộ trước',
      ariaLabel: `${meta.headerVi} trước`,
    });
    const nextBtn = el('button', {
      className: 'boutique-cycle-btn next',
      type: 'button',
      text: '›',
      title: 'Xem bộ tiếp theo',
      ariaLabel: `${meta.headerVi} tiếp theo`,
    });
    const cycleGroup = el('div', { className: 'boutique-cycle-group' }, prevBtn, nextBtn);
    const headRow = el('div', { className: 'boutique-card-head' }, slotLabel, cycleGroup);

    const emojiEl = el('div', { className: 'boutique-item-emoji', text: meta.defaultEmoji });
    const nameEl = el('div', { className: 'boutique-item-name', text: meta.defaultNameVi });
    const originEl = el('div', { className: 'boutique-item-origin', text: '' });
    const infoCol = el('div', { className: 'boutique-item-info' }, nameEl, originEl);
    const itemRow = el('div', { className: 'boutique-item-row' }, emojiEl, infoCol);

    const equipBtn = el('button', {
      className: 'boutique-equip-btn',
      type: 'button',
      text: '✨ Mặc Ngay',
    });

    const cardEl = el('div', { className: 'boutique-card' }, headRow, itemRow, equipBtn);
    cardEl.dataset['slot'] = slot;

    const refs: SlotCardRefs = {
      slot,
      cardEl,
      prevBtn,
      nextBtn,
      emojiEl,
      nameEl,
      originEl,
      equipBtn,
      selectedKind: 'castle',
    };

    prevBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.cycleSlot(refs, -1);
    });
    nextBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.cycleSlot(refs, 1);
    });
    equipBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.callbacks.onEquipCastleItem?.(slot, refs.selectedKind);
    });

    return refs;
  }

  private cycleSlot(refs: SlotCardRefs, delta: -1 | 1): void {
    const opts = this.browsableOptions;
    if (opts.length <= 1) return;
    const idx = opts.indexOf(refs.selectedKind);
    const safeIdx = idx >= 0 ? idx : 0;
    const nextIdx = (safeIdx + delta + opts.length) % opts.length;
    refs.selectedKind = opts[nextIdx] ?? null;
    this.lastInteriorKey = '';
    this.callbacks.onEquipCastleItem?.(refs.slot, refs.selectedKind);
  }

  private renderBoutiqueCards(wardrobe: RoyalWardrobeState): void {
    const canCycle = this.browsableOptions.length > 1;
    for (const refs of this.slotCards) {
      if (!this.browsableOptions.includes(refs.selectedKind)) {
        refs.selectedKind = this.browsableOptions[0] ?? null;
      }
      const visual = itemVisualForSlot(refs.slot, refs.selectedKind);
      const equippedKind = equippedForSlot(wardrobe, refs.slot);
      const isEquipped = equippedKind === refs.selectedKind;

      refs.emojiEl.textContent = visual.emoji;
      refs.nameEl.textContent = visual.nameVi;
      refs.nameEl.title = visual.nameVi;
      refs.originEl.textContent = visual.originVi;
      refs.prevBtn.disabled = !canCycle;
      refs.nextBtn.disabled = !canCycle;

      refs.cardEl.classList.toggle('is-equipped', isEquipped && refs.selectedKind !== null);
      refs.equipBtn.classList.toggle('is-equipped', isEquipped);
      refs.equipBtn.textContent = isEquipped ? '💖 Đang Mặc ✨' : '✨ Mặc Ngay';
    }
  }
}
