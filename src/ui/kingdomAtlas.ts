import { ADVENTURE_REGIONS, getRegionAt } from '../core/adventure';
import { MERMAID_HOST_NAME_VI } from '../core/castleInterior';
import { getCastleTreasure, type CastleTreasure } from '../core/castleTreasures';
import type { GameState, OutdoorActivitySite, StarTrailRoute, Vec2 } from '../core/types';
import { el } from './dom';

const LAYERS = [
  { id: 'trails', label: 'Đường Sao', icon: '⭐' },
  { id: 'landmarks', label: 'Kỳ quan', icon: '💎' },
  { id: 'shelters', label: 'Nơi trú ẩn', icon: '🏰' },
  { id: 'activities', label: 'Trò chơi', icon: '🎯' },
] as const;

type AtlasLayer = (typeof LAYERS)[number]['id'];

interface Destination extends Vec2 {
  readonly id: string;
  readonly name: string;
  readonly icon: string;
  readonly colorHex: number;
  readonly radius: number;
  readonly visited: boolean;
  readonly description: string;
  readonly location?: string;
  readonly route?: StarTrailRoute;
  readonly treasure?: CastleTreasure;
  readonly activity?: OutdoorActivitySite;
}

function cssColor(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

function secondsFor(ticks: number, tickMs: number): number {
  return Math.ceil((ticks * tickMs) / 1000);
}

function mapPercent(coordinate: number, worldRadius: number): number {
  return 50 + (coordinate / worldRadius) * 46;
}

function markerPosition(element: HTMLElement, pos: Vec2, radius: number): void {
  element.style.left = `${mapPercent(pos.x, radius)}%`;
  element.style.top = `${mapPercent(pos.z, radius)}%`;
}

function landmarkName(name: string, icon: string): string {
  return name.startsWith(icon) ? name.slice(icon.length).trim() : name;
}

function getDestinations(state: GameState, layer: AtlasLayer): Destination[] {
  switch (layer) {
    case 'trails':
      return state.starTrails.routes.flatMap((route) => {
        const entry = route.checkpoints[0];
        if (!entry) return [];
        const landmark = state.landmarks.find((item) => item.id === route.landmarkId);
        const place = landmark ? landmarkName(landmark.nameVi, landmark.icon) : 'Vương quốc';
        const items = route.collectibles?.map(({ nameVi }) => nameVi);
        return [
          {
            ...entry,
            id: route.id,
            name: route.nameVi,
            icon: route.icon,
            colorHex: route.colorHex,
            radius: route.checkpointRadius,
            visited: state.starTrails.completedIds.includes(route.id),
            description: items ? `Ghé ${place} để nhặt ${items.join(', ')}.` : place,
            route,
          },
        ];
      });
    case 'landmarks':
      return state.landmarks.map((landmark) => ({
        ...landmark,
        name: landmarkName(landmark.nameVi, landmark.icon),
        visited: state.discoveredLandmarkIds.includes(landmark.id),
        description: landmark.factShortVi ?? '',
      }));
    case 'activities':
      return state.outdoorActivities.sites.map((activity) => {
        const region = ADVENTURE_REGIONS[activity.regionId];
        return {
          ...activity.start,
          id: activity.id,
          name: activity.nameVi,
          icon: activity.icon,
          colorHex: activity.colorHex,
          radius: activity.startRadius,
          visited: state.outdoorActivities.completedIds.includes(activity.id),
          location: landmarkName(region.nameVi, region.icon),
          description: activity.descriptionVi,
          activity,
        };
      });
    case 'shelters':
      return state.shelters.map((shelter) => {
        const icon = shelter.nameVi.split(' ')[0] ?? '🏰';
        const lagoon = ADVENTURE_REGIONS.mermaid_lagoon;
        const location =
          shelter.kind === 'mermaid' ? landmarkName(lagoon.nameVi, lagoon.icon) : undefined;
        return {
          ...shelter,
          name: landmarkName(shelter.nameVi, icon),
          icon,
          visited: state.discoveredShelterIds.includes(shelter.id),
          location,
          treasure: getCastleTreasure(shelter.id, shelter.kind),
          description: location
            ? `Vào cung điện để gặp ${MERMAID_HOST_NAME_VI} và nghe nàng kể về ${location}.`
            : 'Dừng chân trong vòng bảo vệ để hồi tim.',
        };
      });
  }
}

function paintTerrain(canvas: HTMLCanvasElement, radius: number): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const terrain = ctx.createImageData(size, size);
  const data = terrain.data;
  const contourStep = radius / 6;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const x = ((column / size - 0.5) * radius) / 0.46;
      const z = ((row / size - 0.5) * radius) / 0.46;
      const offset = 4 * (row * size + column);
      const inBounds = Math.max(Math.abs(x), Math.abs(z)) < radius;
      const color = inBounds ? getRegionAt({ x, z }, radius).colorHex : 0x527d96;
      const hill =
        Math.sin(x * 0.053 + Math.cos(z * 0.077) * 0.55) + Math.cos(z * 0.051 - x * 0.018);
      const contour = Math.abs(Math.sin(hill * 7)) < 0.16 ? 5 : 0;
      const grid = Math.min(Math.abs(x % contourStep), Math.abs(z % contourStep)) < 0.8 ? 5 : 0;
      const tint = (inBounds ? 0.24 : 0.13) + 0.035 * hill;
      data[offset] = 16 + ((color >> 16) & 255) * tint + contour + grid;
      data[offset + 1] = 21 + ((color >> 8) & 255) * tint + contour + grid;
      data[offset + 2] = 42 + (color & 255) * tint + contour + grid;
      data[offset + 3] = 255;
    }
  }
  ctx.putImageData(terrain, 0, 0);
  ctx.strokeStyle = 'rgba(218, 231, 255, 0.28)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(size * 0.04, size * 0.04, size * 0.92, size * 0.92);
}

/** In-game exploration map and the compact navigation strip shown while moving. */
export class KingdomAtlas {
  private readonly dialog: HTMLDialogElement;
  private readonly hud: HTMLElement;
  private readonly openButton: HTMLButtonElement;
  private readonly closeButton: HTMLButtonElement;
  private readonly guide: HTMLElement;
  private readonly guideArrow: HTMLElement;
  private readonly guideTitle: HTMLElement;
  private readonly guideStatus: HTMLElement;
  private readonly terrain = el('canvas', { className: 'atlas-terrain' });
  private readonly track = el('div', { className: 'atlas-track' });
  private readonly markers = el('div', { className: 'atlas-markers' });
  private readonly player = el('span', { className: 'atlas-player', title: 'Vị trí của bé' });
  private readonly filters = new Map<AtlasLayer, HTMLButtonElement>();
  private readonly markerButtons = new Map<string, HTMLButtonElement>();
  private readonly destinationPicker = el('select', { className: 'atlas-destination-select' });
  private readonly detailIcon = el('div', { className: 'atlas-detail-icon' });
  private readonly detailStatus = el('span', { className: 'atlas-detail-status' });
  private readonly detailName = el('h3', { className: 'atlas-detail-name' });
  private readonly detailDescription = el('p', { className: 'atlas-detail-description' });
  private readonly detailStats = el('p', { className: 'atlas-detail-stats' });
  private readonly detailDistance = el('p', { className: 'atlas-detail-distance' });
  private readonly follow = el('button', { className: 'atlas-follow', type: 'button' });
  private readonly speak = el('button', {
    className: 'atlas-speak hidden',
    type: 'button',
    text: '🔊 Nghe thuyết minh',
  });
  private readonly detail: HTMLElement;
  private readonly region = el('span', { className: 'atlas-region' });
  private readonly count = el('span', { className: 'atlas-count' });
  private layer: AtlasLayer = 'trails';
  private selectedId: string | null = null;
  private pin: Destination | null = null;
  private state: GameState | null = null;
  private destinations: Destination[] = [];
  private opener: HTMLElement | null = null;
  private lastGuideKey = '';
  private terrainRadius = 0;

  constructor(
    parent: HTMLElement,
    hudParent: HTMLElement,
    onToggle: () => void,
    private readonly onClose: () => void,
    onSpeak?: (landmarkId: string) => void,
  ) {
    this.openButton = el('button', {
      id: 'atlas-toggle',
      className: 'atlas-toggle',
      type: 'button',
      text: '🗺️ Bản đồ',
      title: 'Mở Bản đồ Vương Quốc (I)',
      ariaLabel: 'Mở Bản đồ Vương Quốc (I)',
    });
    this.openButton.setAttribute('aria-haspopup', 'dialog');
    this.openButton.setAttribute('aria-controls', 'kingdom-atlas');
    this.openButton.addEventListener('click', () => {
      this.openButton.focus({ preventScroll: true });
      onToggle();
    });
    this.guideArrow = el('span', { className: 'atlas-guide-arrow', text: '➤' });
    this.guideArrow.setAttribute('aria-hidden', 'true');
    this.guideTitle = el('strong', { className: 'atlas-guide-title' });
    this.guideStatus = el('span', { className: 'atlas-guide-status' });
    this.guide = el(
      'div',
      { id: 'atlas-guide', className: 'atlas-guide hidden' },
      this.guideArrow,
      this.guideTitle,
      this.guideStatus,
    );
    this.hud = el('div', { className: 'atlas-hud hidden' }, this.openButton, this.guide);
    hudParent.append(this.hud);

    const heading = el('h2', { id: 'atlas-title', text: 'Bản đồ Vương Quốc' });
    this.closeButton = el('button', {
      type: 'button',
      className: 'atlas-close',
      text: '✕',
      ariaLabel: 'Đóng bản đồ',
    });
    this.closeButton.addEventListener('click', () => this.close());
    const tabs = el('div', { className: 'atlas-filters', ariaLabel: 'Lớp bản đồ' });
    tabs.setAttribute('role', 'group');
    for (const { id, label, icon } of LAYERS) {
      const button = el('button', { type: 'button', text: `${icon} ${label}`, ariaLabel: label });
      button.addEventListener('click', () => {
        if (id === this.layer) return;
        this.layer = id;
        this.selectedId = null;
        this.renderMap();
      });
      tabs.append(button);
      this.filters.set(id, button);
    }
    this.destinationPicker.addEventListener('change', () => {
      this.selectedId = this.destinationPicker.value;
      this.renderSelection();
    });
    const destinationControl = el(
      'label',
      { className: 'atlas-destination-picker' },
      el('span', { text: 'Điểm đến' }),
      this.destinationPicker,
    );
    this.terrain.width = 384;
    this.terrain.height = 384;
    this.terrain.setAttribute('aria-hidden', 'true');
    this.track.setAttribute('aria-hidden', 'true');
    this.player.setAttribute('aria-hidden', 'true');
    const compass = el('span', { className: 'atlas-compass', text: '↑ BẮC' });
    const legend = el('span', { className: 'atlas-legend', text: '● Vị trí của bé' });
    const board = el(
      'div',
      { className: 'atlas-board' },
      this.terrain,
      this.track,
      this.markers,
      this.player,
      compass,
      legend,
    );
    this.speak.addEventListener('click', () => {
      if (this.selectedId) onSpeak?.(this.selectedId);
    });
    this.follow.addEventListener('click', () => {
      const destination = this.destinations.find((item) => item.id === this.selectedId);
      if (!destination) return;
      if (this.pin?.id === destination.id) {
        this.pin = null;
        this.renderSelection();
      } else {
        this.pin = destination;
        this.close();
      }
    });
    this.detail = el(
      'section',
      { className: 'atlas-detail' },
      this.detailIcon,
      this.detailStatus,
      this.detailName,
      this.detailDescription,
      this.detailStats,
      this.detailDistance,
      this.speak,
      this.follow,
    );
    this.dialog = el(
      'dialog',
      { id: 'kingdom-atlas', className: 'kingdom-atlas' },
      el(
        'header',
        { className: 'atlas-header' },
        el('div', {}, heading, this.region),
        this.closeButton,
      ),
      el(
        'div',
        { className: 'atlas-layer-row' },
        tabs,
        el('div', { className: 'atlas-destination-row' }, destinationControl, this.count),
      ),
      el('div', { className: 'atlas-content' }, board, this.detail),
    );
    this.dialog.setAttribute('aria-labelledby', heading.id);
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.close();
    });
    parent.append(this.dialog);
  }

  open(state: GameState): boolean {
    if (this.dialog.open || state.castleInterior !== null) return false;
    if (state.phase !== 'playing' && state.phase !== 'paused') return false;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    this.state = state;
    this.renderMap();
    this.dialog.showModal();
    this.closeButton.focus();
    return true;
  }

  close(): boolean {
    if (!this.dialog.open) return false;
    const opener = this.opener;
    this.opener = null;
    this.dialog.close();
    this.onClose();
    opener?.focus({ preventScroll: true });
    return true;
  }

  sync(state: GameState): void {
    const previousTrails = this.state?.starTrails;
    if (previousTrails && state.starTrails.routes !== previousTrails.routes) {
      this.pin = null;
      this.selectedId = null;
      this.layer = 'trails';
    }
    if (
      this.pin &&
      state.starTrails.completedIds !== previousTrails?.completedIds &&
      state.starTrails.completedIds.includes(this.pin.id)
    )
      this.pin = null;
    const activityId = state.outdoorActivities.active?.siteId;
    if (activityId && this.pin?.activity?.id === activityId) this.pin = null;
    this.state = state;
    const head = state.snake[0];
    const visible = state.phase === 'playing' && state.castleInterior === null;
    this.hud.classList.toggle('hidden', !visible);
    const run = state.starTrails.active;
    const route = run ? state.starTrails.routes.find((item) => item.id === run.routeId) : undefined;
    const checkpoint = run && route?.checkpoints[run.nextCheckpointIndex];
    const target = checkpoint || this.pin;
    if (!visible || !head || !target) {
      this.guide.classList.add('hidden');
      this.lastGuideKey = '';
      return;
    }

    const dx = target.x - head.x;
    const dz = target.z - head.z;
    const distance = Math.hypot(dx, dz);
    const arrow = Math.atan2(dz, dx).toFixed(2);
    const close = !checkpoint && distance <= (this.pin?.radius ?? 0);
    const item = run && route?.collectibles?.[run.nextCheckpointIndex - 1];
    const title = checkpoint && route ? (item?.nameVi ?? route.nameVi) : (this.pin?.name ?? '');
    const seconds = run ? secondsFor(run.ticksRemaining, Math.max(45, state.tickInterval)) : 0;
    const status =
      checkpoint && run && route
        ? `${item?.icon ?? '⭐'} ${run.nextCheckpointIndex - 1}/${route.checkpoints.length - 1} · ${seconds}s`
        : close
          ? 'Đã đến'
          : `${Math.round(distance)} m`;
    const color = cssColor(checkpoint && route ? route.colorHex : (this.pin?.colorHex ?? 0xffd866));
    const key = `${title}|${status}|${arrow}|${close}|${color}`;
    if (key === this.lastGuideKey) return;
    this.lastGuideKey = key;
    this.guide.classList.remove('hidden');
    this.guide.classList.toggle('urgent', Boolean(checkpoint) && seconds <= 6);
    this.guide.style.setProperty('--atlas-accent', color);
    this.guideArrow.textContent = close ? '◆' : '➤';
    this.guideArrow.style.transform = close ? '' : `rotate(${arrow}rad)`;
    this.guideTitle.textContent = title;
    this.guideStatus.textContent = status;
  }

  dispose(): void {
    this.dialog.remove();
    this.hud.remove();
  }

  private renderMap(): void {
    const state = this.state;
    const head = state?.snake[0];
    if (!state || !head) return;
    const radius = state.config.worldRadius;
    if (this.terrainRadius !== radius) {
      paintTerrain(this.terrain, radius);
      this.terrainRadius = radius;
    }
    markerPosition(this.player, head, radius);
    this.player.style.setProperty('--player-heading', `${state.heading}rad`);
    this.region.textContent = ADVENTURE_REGIONS[state.currentRegionId].nameVi;
    this.destinations = getDestinations(state, this.layer);
    const completed = this.destinations.filter((item) => item.visited).length;
    this.count.textContent =
      this.layer === 'trails' || this.layer === 'activities'
        ? `${completed}/${this.destinations.length} hoàn thành`
        : `${completed}/${this.destinations.length} đã ghé`;
    for (const [layer, button] of this.filters) {
      button.setAttribute('aria-pressed', String(layer === this.layer));
    }
    if (!this.destinations.some((item) => item.id === this.selectedId)) {
      const nearest = this.destinations.reduce<Destination | null>((best, item) => {
        if (!best) return item;
        if (item.visited !== best.visited) return item.visited ? best : item;
        return Math.hypot(item.x - head.x, item.z - head.z) <
          Math.hypot(best.x - head.x, best.z - head.z)
          ? item
          : best;
      }, null);
      const pinned = this.destinations.find((item) => item.id === this.pin?.id);
      this.selectedId = pinned?.id ?? nearest?.id ?? null;
    }
    const options = this.destinations.map(
      ({ id, name, location }) => new Option(location ? `${location} · ${name}` : name, id),
    );
    options.sort((a, b) => a.text.localeCompare(b.text, 'vi'));
    if (this.layer === 'activities') {
      const groups = new Map<string, HTMLOptGroupElement>();
      for (const option of options) {
        const destination = this.destinations.find(({ id }) => id === option.value)!;
        const label = destination.location ?? '';
        const group = groups.get(label) ?? document.createElement('optgroup');
        group.label = label;
        group.append(option);
        groups.set(label, group);
      }
      this.destinationPicker.replaceChildren(...groups.values());
    } else {
      this.destinationPicker.replaceChildren(...options);
    }
    this.destinationPicker.disabled = options.length === 0;
    this.markers.replaceChildren();
    this.markerButtons.clear();
    for (const item of this.destinations) {
      const button = el('button', {
        type: 'button',
        className: `atlas-marker${item.visited ? ' is-visited' : ''}`,
        text: item.icon,
        title: item.location ? `${item.name} · ${item.location}` : item.name,
        ariaLabel: item.name,
      });
      button.style.setProperty('--atlas-accent', cssColor(item.colorHex));
      markerPosition(button, item, radius);
      button.addEventListener('click', () => {
        this.selectedId = item.id;
        this.renderSelection();
      });
      this.markerButtons.set(item.id, button);
      this.markers.append(button);
    }
    this.renderSelection();
  }

  private renderSelection(): void {
    const state = this.state;
    const head = state?.snake[0];
    if (!state || !head) return;
    this.destinationPicker.value = this.selectedId ?? '';
    this.track.replaceChildren();
    for (const [id, button] of this.markerButtons) {
      button.setAttribute('aria-pressed', String(id === this.selectedId));
    }
    const destination = this.destinations.find((item) => item.id === this.selectedId);
    this.detail.classList.toggle('hidden', !destination);
    if (!destination) return;

    const { route, treasure, activity } = destination;
    const canComplete = Boolean(route || activity);
    const radius = state.config.worldRadius;
    const distance = Math.round(Math.hypot(destination.x - head.x, destination.z - head.z));
    const tint = cssColor(destination.colorHex);
    this.detail.style.setProperty('--atlas-accent', tint);
    this.detailIcon.textContent = destination.icon;
    this.detailStatus.textContent = destination.visited
      ? canComplete
        ? '✓ Đã hoàn thành'
        : '✓ Đã khám phá'
      : canComplete
        ? 'Chưa hoàn thành'
        : 'Chưa khám phá';
    this.detailName.textContent = destination.name;
    this.detailDescription.textContent = destination.description;
    this.detailDistance.textContent = `${distance} m từ vị trí của bé`;
    let stats = '';
    if (route) {
      const itemLabel = route.collectibles ? 'vật phẩm' : 'ngôi sao';
      stats = `${route.checkpoints.length - 1} ${itemLabel} · ${secondsFor(route.durationTicks, state.config.baseTick)} giây · +${route.rewardScore} điểm`;
    } else if (activity) {
      const action = activity.actionLabelVi ? `${activity.actionLabelVi} (Y)` : 'Lái qua các mốc';
      stats = `${action} · ${activity.checkpoints.length} mốc · ${secondsFor(activity.durationTicks, state.config.baseTick)} giây · +${activity.rewardScore} điểm`;
    } else if (treasure) {
      const collected = state.wardrobe.collectedTreasureShelterIds?.includes(destination.id);
      stats = `${treasure.emoji} ${treasure.nameVi} · ${collected ? 'Đã thu thập' : 'Chưa thu thập'}`;
    }
    this.detailStats.textContent = stats;
    this.follow.textContent = this.pin?.id === destination.id ? 'Bỏ ghim' : '📍 Ghim dẫn đường';
    this.speak.classList.toggle(
      'hidden',
      this.layer !== 'landmarks' || !destination.visited || !destination.description,
    );
    this.track.style.setProperty('--atlas-accent', tint);
    this.addTrackSegment(head, destination, radius, 'atlas-pin-line');
    const checkpoints = activity?.checkpoints ?? route?.checkpoints.slice(1);
    if (!checkpoints) return;
    let previous: Vec2 = destination;
    for (const checkpoint of checkpoints) {
      this.addTrackSegment(previous, checkpoint, radius, 'atlas-route-line');
      const dot = el('span', { className: 'atlas-route-dot' });
      markerPosition(dot, checkpoint, radius);
      this.track.append(dot);
      previous = checkpoint;
    }
  }

  private addTrackSegment(a: Vec2, b: Vec2, radius: number, className: string): void {
    const line = el('span', { className });
    markerPosition(line, a, radius);
    line.style.width = `${mapPercent(Math.hypot(b.x - a.x, b.z - a.z), radius) - 50}%`;
    line.style.transform = `rotate(${Math.atan2(b.z - a.z, b.x - a.x)}rad)`;
    this.track.append(line);
  }
}
