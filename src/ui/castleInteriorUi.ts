import {
  CASTLE_ACTIVITIES,
  CASTLE_ACTIVITY_KINDS,
  CASTLE_OUTFITS_PER_PALACE,
  CASTLE_ROYAL_SETS,
  CASTLE_ZONE_ACTIVITY,
  canTalkToFairyGuide,
  canTalkToMermaidHost,
  castleActivityPerformTicks,
  FAIRY_GUIDE_NAME_VI,
  findNearbyPrincessGuest,
  getCastleOutfitSpec,
  getCastleOutfits,
  getEquippedOutfitSpec,
  MERMAID_HOST_NAME_VI,
  MERMAID_STORY_VI,
  PRINCESS_PALACE_GUESTS,
  PRINCESS_PALACE_SHELTER_ID,
} from '../core';
import { getCastleTreasure } from '../core/castleTreasures';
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
  readonly swatchBtns?: readonly HTMLButtonElement[];
  readonly emojiEl: HTMLElement;
  readonly nameEl: HTMLElement;
  readonly originEl: HTMLElement;
  readonly equipBtn: HTMLButtonElement;
  selectedKind: ShelterKind | null;
  selectedVariant: number;
}

interface OutfitOption {
  readonly kind: ShelterKind | null;
  readonly variant: number;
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
  { kind: 'princess', shelterId: PRINCESS_PALACE_SHELTER_ID, emoji: '👑', shortVi: 'Công Chúa' },
];

const FAIRY_TOUR_LINES = [
  'Đi cùng mình qua Vườn Tiên nhé!',
  'Nhìn kìa, các bạn tiên đang khiêu vũ!',
  'Mình đi men theo Suối Cầu Vồng nào.',
  'Tủ Váy Hoa ở ngay phía trước rồi!',
] as const;

const LOCAL_HALL_SUBTITLES = new Map([
  ['shelter-mushroom-north', 'Rừng nấm hồng và đèn bào tử'],
  ['shelter-mushroom-south', 'Sảnh gỗ sồi với vòm gỗ và đèn hổ phách'],
  ['shelter-mushroom-nw', 'Nhà kính dây leo và đèn đom đóm'],
  ['shelter-crystal-east', 'Đại sảnh băng lam và dãy tháp tinh thể'],
  ['shelter-crystal-west', 'Sảnh băng tím với cửa kính bông tuyết'],
  ['shelter-crystal-se', 'Hành lang lăng kính và những cột ngọc lục bảo'],
]);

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
  variant = 0,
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
    case 'outfit': {
      const outfit = getCastleOutfitSpec(kind, variant);
      return {
        emoji: outfit.emoji,
        nameVi: outfit.nameVi,
        originVi: `Bộ ${outfit.variant + 1}/${CASTLE_OUTFITS_PER_PALACE} · ${set.themeTitleVi}`,
      };
    }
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
    readonly shelterId: string;
    readonly btnEl: HTMLButtonElement;
  }>;
  private readonly prevCastleBtnEl: HTMLButtonElement;
  private readonly nextCastleBtnEl: HTMLButtonElement;
  private readonly titleEl: HTMLElement;
  private readonly subtitleEl: HTMLElement;
  private readonly zonePromptEl: HTMLElement;
  private readonly interactBtnEl: HTMLButtonElement;
  private readonly interactLabelEl: HTMLElement;
  private readonly mermaidStoryBtn: HTMLButtonElement;
  private readonly mermaidStory: HTMLElement;
  private readonly activityChips: ReadonlyArray<{
    readonly kind: CastleInteractionKind;
    readonly btnEl: HTMLButtonElement;
  }>;
  private readonly boutiqueBarEl: HTMLElement;
  private readonly fashionDock: HTMLElement;
  private readonly princessHeader: HTMLElement;
  private readonly princessSelection: HTMLElement;
  private readonly princessVariantBtns: readonly HTMLButtonElement[];
  private readonly customizeBtn: HTMLButtonElement;
  private readonly princessStyles: HTMLElement;
  private readonly styleBtns: ReadonlyArray<{ kind: ShelterKind; button: HTMLButtonElement }>;
  private readonly slotCards: readonly SlotCardRefs[];

  private lastEnterKey = '';
  private lastInteriorKey = '';
  private activeShelterId: string | null = null;
  private activeShelterKind: ShelterKind = 'castle';
  private lastEquippedOutfitKey = '';
  private customizingPrincess = false;
  private currentWardrobe: RoyalWardrobeState | null = null;
  private browsableOptions: readonly (ShelterKind | null)[] = ['castle', null];
  private outfitOptions: readonly OutfitOption[] = [];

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
      return { shelterId: tab.shelterId, btnEl };
    });
    const palaceTabsEl = el(
      'nav',
      {
        id: 'castle-palace-tabs',
        className: 'castle-palace-tabs',
        ariaLabel: 'Chọn nhanh Lâu Đài Hoàng Gia',
      },
      ...this.palaceTabBtns.map((t) => t.btnEl),
    );

    this.titleEl = el('h2', { className: 'castle-header-title' });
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
    this.mermaidStoryBtn = el('button', {
      id: 'mermaid-story-btn',
      className: 'castle-interact-btn hidden',
      type: 'button',
      text: '🧜‍♀️ Gặp Nàng Tiên Cá',
    });
    const storyTitle = el('h3', { id: 'mermaid-story-title', text: MERMAID_HOST_NAME_VI });
    const closeStory = el('button', {
      className: 'mermaid-story-close',
      text: '✕',
      ariaLabel: 'Đóng lời chào',
      type: 'button',
    });
    closeStory.addEventListener('click', () => this.callbacks.onSetMermaidStory?.(false));
    const speakStory = el('button', {
      className: 'mermaid-story-speak',
      text: '🔊 Nghe Ngọc Trai kể',
      type: 'button',
    });
    speakStory.addEventListener('click', () => this.callbacks.onSpeakMermaidStory?.());
    this.mermaidStory = el(
      'section',
      { id: 'mermaid-story', className: 'mermaid-story hidden' },
      storyTitle,
      closeStory,
      ...MERMAID_STORY_VI.map((text) => el('p', { text })),
      speakStory,
    );
    this.mermaidStory.setAttribute('aria-labelledby', storyTitle.id);
    this.mermaidStory.tabIndex = -1;
    this.mermaidStory.addEventListener('keydown', (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      this.callbacks.onSetMermaidStory?.(false);
    });
    this.mermaidStoryBtn.setAttribute('aria-controls', this.mermaidStory.id);
    this.mermaidStoryBtn.addEventListener('click', () => {
      this.callbacks.onSetMermaidStory?.(
        this.mermaidStoryBtn.getAttribute('aria-expanded') !== 'true',
      );
    });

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
      this.mermaidStoryBtn,
    );

    const slots: readonly CastleCosmeticSlot[] = ['outfit', 'makeup', 'weapon'];
    this.slotCards = slots.map((slot) => this.buildSlotCard(slot));
    this.boutiqueBarEl = el(
      'div',
      { id: 'castle-boutique-bar', className: 'castle-boutique-bar' },
      ...this.slotCards.map((c) => c.cardEl),
    );
    this.princessSelection = el('span', { className: 'princess-style-current' });
    this.princessSelection.setAttribute('role', 'status');
    this.customizeBtn = el('button', { className: 'princess-style-customize', type: 'button' });
    this.customizeBtn.setAttribute('aria-controls', this.boutiqueBarEl.id);
    this.customizeBtn.addEventListener('click', () => {
      this.customizingPrincess = !this.customizingPrincess;
      const wardrobe = this.currentWardrobe;
      if (this.customizingPrincess && wardrobe) {
        for (const card of this.slotCards) {
          card.selectedKind = equippedForSlot(wardrobe, card.slot);
          card.selectedVariant = card.slot === 'outfit' ? (wardrobe.equippedOutfitVariant ?? 0) : 0;
        }
        this.renderBoutiqueCards(wardrobe);
      }
      this.showWardrobe(true);
    });
    this.princessVariantBtns = Array.from({ length: CASTLE_OUTFITS_PER_PALACE }, (_, variant) => {
      const btn = el('button', {
        className: 'princess-variant-dot',
        type: 'button',
      });
      btn.dataset['outfitVariant'] = String(variant);
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const kind = this.currentWardrobe?.equippedOutfit ?? 'princess';
        this.callbacks.onEquipCastleItem?.('outfit', kind, variant);
      });
      return btn;
    });
    const princessVariantRow = el(
      'div',
      { className: 'princess-variant-swatches', ariaLabel: 'Chọn 5 bộ váy theo phong cách' },
      ...this.princessVariantBtns,
    );
    this.princessHeader = el(
      'div',
      { className: 'princess-style-header hidden' },
      el(
        'div',
        { className: 'princess-style-info' },
        el('h2', { text: 'Phòng thử đồ' }),
        this.princessSelection,
        princessVariantRow,
      ),
      this.customizeBtn,
    );
    this.styleBtns = PRINCESS_PALACE_GUESTS.map((guest) => {
      const set = CASTLE_ROYAL_SETS[guest.styleKind];
      const swatch = el('span', { className: 'princess-style-swatch' });
      swatch.setAttribute('aria-hidden', 'true');
      const button = el(
        'button',
        {
          className: 'princess-style-chip',
          type: 'button',
          title: set.outfitNameVi,
          ariaLabel: `Thử phong cách ${guest.nameVi}`,
        },
        swatch,
        el('span', { text: guest.nameVi.replace(/^Công chúa\s+/u, '') }),
      );
      button.dataset.styleKind = guest.styleKind;
      button.style.setProperty('--look-color', hexToCss(set.gownPrimaryHex));
      button.style.setProperty('--look-accent', hexToCss(set.gownSecondaryHex));
      button.addEventListener('click', () => this.callbacks.onFitPrincessStyle?.(guest.styleKind));
      return { kind: guest.styleKind, button };
    });
    this.princessStyles = el(
      'div',
      { className: 'princess-style-grid hidden', ariaLabel: 'Phong cách của các công chúa' },
      ...this.styleBtns.map(({ button }) => button),
    );
    this.fashionDock = el(
      'div',
      { className: 'castle-fashion-dock' },
      this.princessHeader,
      this.princessStyles,
      this.boutiqueBarEl,
    );

    this.hudRootEl = el(
      'section',
      {
        id: 'castle-interior-hud',
        className: 'castle-interior-hud hidden',
        ariaLabel: 'Đại Sảnh Nội Thất Lâu Đài & Tủ Đồ Hoàng Gia',
      },
      this.headerEl,
      this.fashionDock,
      this.mermaidStory,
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
    this.currentWardrobe = wardrobe;
    const unlockedKey = wardrobe.unlockedKinds.join(',');
    const visitedCount = wardrobe.visitedInteriorIds.length;
    const totalShelters = state.shelters.length;
    const collectedIds = wardrobe.collectedTreasureShelterIds ?? [];
    const hasTreasure = collectedIds.includes(interior.shelterId);

    // When entering a palace, focus all 3 boutique cards on this palace's signature Royal Set.
    if (this.activeShelterId !== interior.shelterId) {
      this.activeShelterId = interior.shelterId;
      this.activeShelterKind = interior.shelterKind;
      this.customizingPrincess = false;
      for (const card of this.slotCards) {
        card.selectedKind = interior.shelterKind;
        card.selectedVariant =
          card.slot === 'outfit' && wardrobe.equippedOutfit === interior.shelterKind
            ? (wardrobe.equippedOutfitVariant ?? 0)
            : 0;
      }
      this.lastInteriorKey = '';
    }

    const equippedOutfitKey = `${wardrobe.equippedOutfit ?? 'null'}:${wardrobe.equippedOutfitVariant ?? 0}`;
    if (equippedOutfitKey !== this.lastEquippedOutfitKey) {
      this.lastEquippedOutfitKey = equippedOutfitKey;
      const outfitCard = this.slotCards[0];
      if (outfitCard && wardrobe.equippedOutfit !== null) {
        outfitCard.selectedKind = wardrobe.equippedOutfit;
        outfitCard.selectedVariant = wardrobe.equippedOutfitVariant ?? 0;
      }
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
    const nearbyPrincess =
      !activity && !interior.nearZone ? findNearbyPrincessGuest(interior) : null;
    const inMermaidPalace = interior.shelterKind === 'mermaid';
    const mermaidStoryOpen = inMermaidPalace && Boolean(interior.mermaidStoryOpen);
    const nearbyMermaid = !activity && canTalkToMermaidHost(interior);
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
      nearbyPrincess?.id ?? '',
      nearbyMermaid,
      mermaidStoryOpen,
      doneKey,
      hasTreasure,
      collectedIds.length,
      visitedCount,
      totalShelters,
      unlockedKey,
      wardrobe.equippedOutfit ?? 'null',
      wardrobe.equippedOutfitVariant ?? 0,
      wardrobe.equippedMakeup ?? 'null',
      wardrobe.equippedWeapon ?? 'null',
      ...this.slotCards.map((c) => `${c.selectedKind ?? 'null'}:${c.selectedVariant}`),
    ].join('|');

    if (interiorKey === this.lastInteriorKey) return;
    this.lastInteriorKey = interiorKey;

    this.hudRootEl.classList.remove('hidden');
    this.hudRootEl.style.setProperty('--palace-accent', hexToCss(interior.accentHex));
    this.hudRootEl.dataset.palaceKind = interior.shelterKind;

    const royalSet = CASTLE_ROYAL_SETS[interior.shelterKind];
    const title = interior.shelterNameVi || royalSet.themeTitleVi;
    if (this.titleEl.textContent !== title) this.titleEl.textContent = title;
    this.subtitleEl.textContent =
      LOCAL_HALL_SUBTITLES.get(interior.shelterId) ?? royalSet.interiorSubtitleVi;
    const treasure = getCastleTreasure(interior.shelterId, interior.shelterKind);
    const chestLabel = hasTreasure ? 'Mở lại rương' : 'Mở rương';
    const zone = actSpec?.zone ?? interior.nearZone;
    let prompt =
      zone === 'chest'
        ? `${treasure.emoji} ${treasure.nameVi} · ${hasTreasure ? 'Đã thu thập' : 'Trong rương báu'}`
        : zonePromptVi(zone);
    if (guidePrompt) {
      prompt = `${FAIRY_GUIDE_NAME_VI} · ${guidePrompt}`;
    } else if (interior.shelterKind === 'fairy' && interior.nearZone === null) {
      prompt = `🧚 ${FAIRY_GUIDE_NAME_VI} đang đợi ở lối vào.`;
    } else if (interior.shelterKind === 'princess' && interior.nearZone === null) {
      prompt = nearbyPrincess?.nameVi ?? '👗 Chạm vào công chúa để thử đồ • V / □ đổi bộ';
    } else if (nearbyMermaid) {
      prompt = `🧜‍♀️ ${MERMAID_HOST_NAME_VI} • Space / ✕ để trò chuyện`;
    }
    if (this.zonePromptEl.textContent !== prompt) this.zonePromptEl.textContent = prompt;
    this.zonePromptEl.classList.toggle('has-fairy-guide', Boolean(guidePrompt));
    this.collectorBadgeEl.textContent = `🏛️ ${visitedCount}/${totalShelters} đã thăm · 💎 ${collectedIds.length}/${totalShelters} bảo vật`;

    let actionLabel = '';
    const busy = Boolean(activity && !isHold);
    if (activity && actSpec) {
      const emoji = activity.kind === 'open_chest' ? treasure.emoji : actSpec.emoji;
      actionLabel = isHold ? '🙋 Đứng Dậy' : `${emoji} ${actSpec.busyVi}…`;
      if (isApproaching && !isHold) actionLabel = `${emoji} Đang di chuyển…`;
    } else if (guideAction) {
      actionLabel = guideAction;
    } else if (nearbyPrincess) {
      actionLabel = '👗 Thử phong cách';
    } else if (interior.nearZone === 'chest') {
      actionLabel = `${treasure.emoji} ${chestLabel} · ${treasure.nameVi}`;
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
      const isChest = chip.kind === 'open_chest';
      const isDone = isChest ? hasTreasure : doneActivities.includes(chip.kind);
      if (isChest) {
        const label = `${chestLabel} · ${treasure.nameVi}${hasTreasure ? ' · Đã thu thập' : ''}`;
        if (chip.btnEl.textContent !== treasure.emoji) chip.btnEl.textContent = treasure.emoji;
        chip.btnEl.title = label;
        chip.btnEl.setAttribute('aria-label', label);
      }
      chip.btnEl.classList.toggle('is-active', isAct);
      chip.btnEl.classList.toggle('is-done', isDone);
      chip.btnEl.setAttribute('aria-pressed', String(isAct));
      chip.btnEl.setAttribute('aria-disabled', String(busy));
    }

    this.mermaidStoryBtn.classList.toggle('hidden', !inMermaidPalace);
    this.mermaidStoryBtn.setAttribute('aria-expanded', String(mermaidStoryOpen));
    if (this.mermaidStory.classList.contains('hidden') === mermaidStoryOpen) {
      const hadFocus = this.mermaidStory.contains(document.activeElement);
      this.mermaidStory.classList.toggle('hidden', !mermaidStoryOpen);
      if (mermaidStoryOpen) this.mermaidStory.focus({ preventScroll: true });
      else if (hadFocus && inMermaidPalace) this.mermaidStoryBtn.focus({ preventScroll: true });
    }

    for (const tab of this.palaceTabBtns) {
      const isActive = tab.shelterId === interior.shelterId;
      const isVisited = wardrobe.visitedInteriorIds.includes(tab.shelterId);
      tab.btnEl.classList.toggle('is-active', isActive);
      tab.btnEl.classList.toggle('is-visited', isVisited);
      if (isActive) tab.btnEl.setAttribute('aria-current', 'location');
      else tab.btnEl.removeAttribute('aria-current');
    }

    const kinds: ShelterKind[] = [interior.shelterKind];
    for (const k of wardrobe.unlockedKinds) {
      if (!kinds.includes(k)) kinds.push(k);
    }
    this.browsableOptions = [...kinds, null];
    const outfitOpts: OutfitOption[] = [];
    for (const k of kinds) {
      const outfits = getCastleOutfits(k);
      for (let v = 0; v < outfits.length; v++) {
        outfitOpts.push({ kind: k, variant: v });
      }
    }
    outfitOpts.push({ kind: null, variant: 0 });
    this.outfitOptions = outfitOpts;

    const isPrincessPalace = interior.shelterKind === 'princess';
    this.showWardrobe(isPrincessPalace);
    if (isPrincessPalace) {
      const equippedSpec = getEquippedOutfitSpec(wardrobe);
      const selection = equippedSpec ? equippedSpec.nameVi : 'Chọn một phong cách để mặc thử';
      if (this.princessSelection.textContent !== selection) {
        this.princessSelection.textContent = selection;
      }
      const activeLookKind = wardrobe.equippedOutfit ?? 'princess';
      const activeLookOutfits = getCastleOutfits(activeLookKind);
      for (let v = 0; v < this.princessVariantBtns.length; v++) {
        const btn = this.princessVariantBtns[v]!;
        const spec = activeLookOutfits[v]!;
        const isCurrent =
          wardrobe.equippedOutfit === activeLookKind && (wardrobe.equippedOutfitVariant ?? 0) === v;
        btn.style.setProperty('--swatch-color', hexToCss(spec.primaryHex));
        btn.style.setProperty('--swatch-accent', hexToCss(spec.secondaryHex));
        btn.title = `${spec.emoji} ${spec.nameVi}`;
        btn.setAttribute('aria-label', `Bộ ${v + 1}: ${spec.nameVi}`);
        btn.setAttribute('aria-pressed', String(isCurrent));
      }
      for (const { kind, button } of this.styleBtns) {
        const isEquipped = wardrobe.equippedOutfit === kind && wardrobe.equippedMakeup === kind;
        button.setAttribute('aria-pressed', String(isEquipped));
      }
    }
    this.renderBoutiqueCards(wardrobe);
  }

  private showWardrobe(isPrincessPalace: boolean): void {
    this.fashionDock.classList.toggle('is-princess', isPrincessPalace);
    this.princessHeader.classList.toggle('hidden', !isPrincessPalace);
    this.princessStyles.classList.toggle('hidden', !isPrincessPalace || this.customizingPrincess);
    this.boutiqueBarEl.classList.toggle('hidden', isPrincessPalace && !this.customizingPrincess);
    this.customizeBtn.textContent = this.customizingPrincess ? '← Các công chúa' : 'Phối riêng';
    this.customizeBtn.setAttribute('aria-expanded', String(this.customizingPrincess));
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

    const swatchBtns =
      slot === 'outfit'
        ? Array.from({ length: CASTLE_OUTFITS_PER_PALACE }, (_, variant) => {
            const btn = el('button', {
              className: 'boutique-swatch-btn',
              type: 'button',
            });
            btn.dataset['outfitVariant'] = String(variant);
            return btn;
          })
        : undefined;
    const swatchRow = swatchBtns
      ? el(
          'div',
          { className: 'boutique-outfit-swatches', ariaLabel: 'Chọn 5 bộ váy của lâu đài' },
          ...swatchBtns,
        )
      : null;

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

    const cardEl = swatchRow
      ? el('div', { className: 'boutique-card' }, headRow, swatchRow, itemRow, equipBtn)
      : el('div', { className: 'boutique-card' }, headRow, itemRow, equipBtn);
    cardEl.dataset['slot'] = slot;

    const refs: SlotCardRefs = {
      slot,
      cardEl,
      prevBtn,
      nextBtn,
      ...(swatchBtns ? { swatchBtns } : {}),
      emojiEl,
      nameEl,
      originEl,
      equipBtn,
      selectedKind: 'castle',
      selectedVariant: 0,
    };

    if (swatchBtns) {
      for (let v = 0; v < swatchBtns.length; v++) {
        swatchBtns[v]!.addEventListener('click', (ev) => {
          ev.stopPropagation();
          const targetKind = refs.selectedKind ?? this.activeShelterKind;
          refs.selectedKind = targetKind;
          refs.selectedVariant = v;
          this.lastInteriorKey = '';
          this.callbacks.onEquipCastleItem?.('outfit', targetKind, v);
        });
      }
    }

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
      this.callbacks.onEquipCastleItem?.(slot, refs.selectedKind, refs.selectedVariant);
    });

    return refs;
  }

  private cycleSlot(refs: SlotCardRefs, delta: -1 | 1): void {
    if (refs.slot === 'outfit') {
      const opts = this.outfitOptions;
      if (opts.length <= 1) return;
      const idx = opts.findIndex(
        (opt) => opt.kind === refs.selectedKind && opt.variant === refs.selectedVariant,
      );
      const safeIdx = idx >= 0 ? idx : 0;
      const next = opts[(safeIdx + delta + opts.length) % opts.length]!;
      refs.selectedKind = next.kind;
      refs.selectedVariant = next.variant;
      this.lastInteriorKey = '';
      this.callbacks.onEquipCastleItem?.('outfit', next.kind, next.variant);
      return;
    }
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
    for (const refs of this.slotCards) {
      if (refs.slot === 'outfit') {
        const matched = this.outfitOptions.some(
          (opt) => opt.kind === refs.selectedKind && opt.variant === refs.selectedVariant,
        );
        if (!matched) {
          const fallback = this.outfitOptions[0];
          refs.selectedKind = fallback?.kind ?? null;
          refs.selectedVariant = fallback?.variant ?? 0;
        }
      } else if (!this.browsableOptions.includes(refs.selectedKind)) {
        refs.selectedKind = this.browsableOptions[0] ?? null;
      }
      const canCycle =
        refs.slot === 'outfit' ? this.outfitOptions.length > 1 : this.browsableOptions.length > 1;
      const visual = itemVisualForSlot(refs.slot, refs.selectedKind, refs.selectedVariant);
      const equippedKind = equippedForSlot(wardrobe, refs.slot);
      const equippedVariant = refs.slot === 'outfit' ? (wardrobe.equippedOutfitVariant ?? 0) : 0;
      const isEquipped =
        equippedKind === refs.selectedKind &&
        (refs.slot !== 'outfit' ||
          refs.selectedKind === null ||
          equippedVariant === refs.selectedVariant);

      if (refs.swatchBtns) {
        const swatchKind = refs.selectedKind ?? this.activeShelterKind;
        const outfits = getCastleOutfits(swatchKind);
        for (let v = 0; v < refs.swatchBtns.length; v++) {
          const btn = refs.swatchBtns[v]!;
          const spec = outfits[v]!;
          const isSwitchedOn =
            wardrobe.equippedOutfit === swatchKind && (wardrobe.equippedOutfitVariant ?? 0) === v;
          const isSelected = refs.selectedKind === swatchKind && refs.selectedVariant === v;
          btn.style.setProperty('--swatch-color', hexToCss(spec.primaryHex));
          btn.style.setProperty('--swatch-accent', hexToCss(spec.secondaryHex));
          btn.title = `${spec.emoji} ${spec.nameVi}`;
          btn.setAttribute('aria-label', `Bộ ${v + 1}: ${spec.nameVi}`);
          btn.setAttribute('aria-pressed', String(isSwitchedOn));
          btn.classList.toggle('is-selected', isSelected);
        }
      }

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
