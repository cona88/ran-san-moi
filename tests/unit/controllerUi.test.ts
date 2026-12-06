// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { ControllerStatus } from '../../src/input/controls';
import { HudBar } from '../../src/ui/hud';
import { GameOverlay } from '../../src/ui/overlay';
import type { GameUICallbacks, InitialUISettings } from '../../src/ui/types';

const settings: InitialUISettings = {
  mode: 'adventure',
  difficulty: 'normal',
  theme: 'honeycomb_arena',
  sound: false,
  music: false,
  vibration: false,
  ageProfile: 'age6',
};

const callbacks = {} as GameUICallbacks;

function controllerStatus() {
  return {
    connected: false as boolean,
    isDualSense: false as boolean,
    controllerName: '',
    webHidConnected: false as boolean,
    webHidSupported: true,
    pressedLabels: [] as string[],
    leftStick: { x: 0, y: 0 },
    rightStick: { x: 0, y: 0 },
  } satisfies ControllerStatus;
}

describe('controller UI', () => {
  it('ignores steady frames and updates the connection prompt on the same status object', () => {
    const root = document.createElement('div');
    const overlay = new GameOverlay(root, callbacks, settings, { onThemeChanged: vi.fn() });
    const prompt = root.querySelector('.overlay-controller-pill')!;
    const observer = new MutationObserver(vi.fn());
    observer.observe(prompt, { attributes: true, childList: true });
    const status = controllerStatus();

    for (let i = 0; i < 100; i++) overlay.syncController(status);
    expect(observer.takeRecords()).toHaveLength(0);

    status.connected = true;
    status.controllerName = 'Tay cầm thử nghiệm';
    overlay.syncController(status);
    expect(prompt.classList.contains('connected')).toBe(true);
    expect(prompt.textContent).toContain('Tay cầm thử nghiệm đã kết nối');
    observer.takeRecords();

    status.pressedLabels.push('R2');
    overlay.syncController(status);
    expect(observer.takeRecords()).toHaveLength(0);

    status.connected = false;
    overlay.syncController(status);
    expect(prompt.classList.contains('disconnected')).toBe(true);

    status.connected = true;
    status.isDualSense = true;
    overlay.syncController(status);
    expect(prompt.textContent).toContain('DualSense đã sẵn sàng');

    observer.disconnect();
    overlay.dispose();
  });

  it('tracks pressed labels, stick movement and WebHID changes on a reused status', () => {
    const root = document.createElement('div');
    const hud = new HudBar(root, callbacks, settings, {
      onWebHidResult: vi.fn(),
      onThemeChanged: vi.fn(),
    });
    const status = controllerStatus();
    status.connected = true;
    status.pressedLabels.push('R2');
    hud.syncController(status);

    const button = [...root.querySelectorAll('.controller-btn-pill')].find(
      ({ textContent }) => textContent === 'R2',
    )!;
    const stick = root.querySelector('.stick-pill')!;
    expect(button.classList.contains('lit')).toBe(true);
    expect(stick.classList.contains('lit')).toBe(false);

    status.pressedLabels.length = 0;
    status.leftStick.x = 0.5;
    status.webHidConnected = true;
    hud.syncController(status);
    expect(button.classList.contains('lit')).toBe(false);
    expect(stick.classList.contains('lit')).toBe(true);
    expect(root.textContent).toContain('LED Đồng Bộ Màu');

    status.connected = false;
    hud.syncController(status);
    expect(stick.classList.contains('lit')).toBe(false);
    hud.dispose();
  });
});
