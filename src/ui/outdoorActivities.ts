import { CASTLE_ROYAL_SETS } from '../core/castleInterior';
import { getNearbyOutdoorActivity } from '../core/outdoorActivities';
import type { GameState, OutdoorActivityId } from '../core/types';
import { el } from './dom';
import type { GameUICallbacks } from './types';

export class OutdoorActivitiesUI {
  private readonly title = el('strong', { className: 'outdoor-activity-title' });
  private readonly hint = el('p', { className: 'outdoor-activity-hint' });
  private readonly arrow = el('span', { className: 'outdoor-activity-arrow', text: '➤' });
  private readonly counter = el('span', { className: 'outdoor-activity-counter' });
  private readonly start = el('button', {
    id: 'outdoor-activity-start',
    type: 'button',
    className: 'outdoor-activity-primary',
  });
  private readonly action = el('button', {
    id: 'outdoor-activity-action',
    type: 'button',
    className: 'outdoor-activity-primary hidden',
  });
  private readonly cancel = el('button', {
    id: 'outdoor-activity-cancel',
    type: 'button',
    className: 'outdoor-activity-cancel hidden',
    text: '✕',
    ariaLabel: 'Dừng trò chơi (U)',
    title: 'Dừng trò chơi (U)',
  });
  private readonly root = el(
    'section',
    {
      id: 'outdoor-activities',
      className: 'outdoor-activities hidden',
      ariaLabel: 'Trò chơi ngoài trời',
    },
    el(
      'div',
      { className: 'outdoor-activity-info' },
      el('div', { className: 'outdoor-activity-headline' }, this.title, this.counter),
      this.hint,
    ),
    el('div', { className: 'outdoor-activity-controls' }, this.start, this.action, this.cancel),
  );
  private siteId: OutdoorActivityId | undefined;
  private lastKey = '';
  private inputHint = 'Y';

  constructor(parent: HTMLElement, callbacks: GameUICallbacks) {
    this.arrow.setAttribute('aria-hidden', 'true');
    this.start.setAttribute('aria-keyshortcuts', 'Y');
    this.action.setAttribute('aria-keyshortcuts', 'Y');
    this.cancel.setAttribute('aria-keyshortcuts', 'U');
    this.start.addEventListener('click', () => callbacks.onOutdoorInteract?.(this.siteId));
    this.action.addEventListener('click', () => callbacks.onOutdoorInteract?.(this.siteId));
    this.cancel.addEventListener('click', () => callbacks.onOutdoorCancel?.());
    parent.append(this.root);
  }

  syncController(connected: boolean): void {
    this.inputHint = connected ? 'Y / ✕' : 'Y';
  }

  syncState(state: GameState): void {
    const head = state.snake[0];
    const run = state.outdoorActivities.active;
    const site = run
      ? state.outdoorActivities.sites.find(({ id }) => id === run.siteId)
      : getNearbyOutdoorActivity(state);
    if (state.phase !== 'playing' || state.castleInterior !== null || !site || !head) {
      this.root.classList.add('hidden');
      this.siteId = undefined;
      this.lastKey = '';
      return;
    }

    const target = run && site.checkpoints[run.nextCheckpointIndex];
    const dx = target ? target.x - head.x : 0;
    const dz = target ? target.z - head.z : 0;
    const distance = Math.hypot(dx, dz);
    const angle = Math.atan2(dz, dx).toFixed(2);
    const ready = Boolean(target) && distance <= site.checkpointRadius;
    const seconds = run ? Math.ceil((run.ticksRemaining * state.tickInterval) / 1000) : 0;
    const progress = run
      ? `${run.nextCheckpointIndex}/${site.checkpoints.length} · ${seconds}s`
      : '';
    const styleKind = run ? site.checkpointStyles?.[run.nextCheckpointIndex] : undefined;
    const styleSet = styleKind ? CASTLE_ROYAL_SETS[styleKind] : undefined;
    const stylePreview = styleSet
      ? site.princessPlayground === 'makeup'
        ? `${styleSet.makeupEmoji} ${styleSet.makeupNameVi}`
        : `${styleSet.outfitEmoji} ${styleSet.outfitNameVi}`
      : undefined;
    const hint = run
      ? ready && site.actionLabelVi
        ? `${site.actionLabelVi} ngay!${stylePreview ? ` (${stylePreview})` : ''}`
        : stylePreview
          ? `${stylePreview} · ${Math.round(distance)} m`
          : `Mốc tiếp theo · ${Math.round(distance)} m`
      : site.descriptionVi;
    const key = `${site.id}|${progress}|${hint}|${angle}|${this.inputHint}`;
    if (key === this.lastKey) return;
    this.lastKey = key;

    this.siteId = site.id;
    this.root.dataset['activityId'] = site.id;
    this.root.classList.remove('hidden');
    this.root.classList.toggle('is-active', Boolean(run));
    this.root.classList.toggle('is-urgent', Boolean(run) && seconds <= 6);
    this.root.style.setProperty(
      '--outdoor-accent',
      `#${site.colorHex.toString(16).padStart(6, '0')}`,
    );
    this.title.textContent = `${site.icon} ${site.nameVi}`;
    this.counter.textContent = progress;
    this.counter.classList.toggle('hidden', !run);
    this.hint.textContent = hint;
    if (target) {
      this.arrow.style.transform = `rotate(${angle}rad)`;
      this.hint.prepend(this.arrow);
    }
    this.start.textContent = state.outdoorActivities.completedIds.includes(site.id)
      ? `Chơi lại · ${this.inputHint}`
      : site.princessPlayground
        ? `👸 Hóa Công Chúa · ${this.inputHint}`
        : `Bắt đầu · ${this.inputHint}`;
    this.start.classList.toggle('hidden', Boolean(run));
    this.action.textContent = site.actionLabelVi ? `${site.actionLabelVi} · ${this.inputHint}` : '';
    this.action.classList.toggle('hidden', !run || !site.actionLabelVi);
    this.action.classList.toggle('is-ready', ready);
    this.cancel.classList.toggle('hidden', !run);
  }

  dispose(): void {
    this.root.remove();
  }
}
