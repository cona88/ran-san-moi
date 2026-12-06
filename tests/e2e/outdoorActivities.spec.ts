import { expect, test, type Page } from '@playwright/test';
import type { OutdoorActivityId } from '../../src/core/types';

interface OutdoorTestPad {
  target: OutdoorActivityId | null;
  useAction: boolean;
}

declare global {
  interface Window {
    outdoorTestPad: OutdoorTestPad;
  }
}

async function startGame(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const settings: OutdoorTestPad = { target: null, useAction: false };
    window.outdoorTestPad = settings;
    const cross = { pressed: false, touched: false, value: 0 };
    const pad = {
      id: 'Outdoor test gamepad',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: [cross],
      timestamp: 0,
    };
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => {
        const state = window.__snakeGame?.getState();
        if (state?.phase !== 'playing' || !settings.target) return [];
        const site = state.outdoorActivities.sites.find(({ id }) => id === settings.target);
        const run = state.outdoorActivities.active;
        const head = state.snake[0];
        if (!site || !head || state.outdoorActivities.completedIds.includes(site.id)) return [];
        const target = run ? site.checkpoints[run.nextCheckpointIndex] : site.start;
        if (!target) return [];
        const dx = target.x - head.x;
        const dz = target.z - head.z;
        const distance = Math.hypot(dx, dz);
        const angle = Math.atan2(dz, dx);
        pad.axes[0] = !run && distance < site.startRadius * 0.26 ? 0 : Math.cos(angle);
        pad.axes[1] = !run && distance < site.startRadius * 0.26 ? 0 : Math.sin(angle);
        cross.pressed =
          settings.useAction &&
          run?.siteId === site.id &&
          Boolean(site.actionLabelVi) &&
          distance < site.checkpointRadius * 0.72 &&
          state.elapsedTicks % 6 < 3;
        cross.touched = cross.pressed;
        cross.value = Number(cross.pressed);
        pad.timestamp = performance.now();
        return [pad];
      },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: /Thư Giãn Xuyên Tường/ }).click();
  await page.getByRole('button', { name: /Dễ \(Làm quen\)/ }).click();
  await page.locator('#cta').click();
}

async function approachActivity(
  page: Page,
  activityId: OutdoorActivityId,
  landmark: string,
): Promise<void> {
  const found = await page.evaluate(
    ({ activityId, landmark }) => {
      window.outdoorTestPad.target = activityId;
      return window.__snakeGame?.teleportToLandmarkForTest?.(landmark);
    },
    { activityId, landmark },
  );
  expect(found).toBe(true);
  await page.waitForFunction(
    (activity) => {
      const state = window.__snakeGame?.getState();
      const site = state?.outdoorActivities.sites.find(({ id }) => id === activity);
      const head = state?.snake[0];
      return (
        site &&
        head &&
        Math.hypot(site.start.x - head.x, site.start.z - head.z) < site.startRadius * 0.65
      );
    },
    activityId,
    { timeout: 15_000 },
  );
}

function readActivity() {
  return window.__snakeGame?.getState().outdoorActivities.active?.siteId ?? null;
}

test('the atlas lists outdoor games across all nine regions', async ({ page }) => {
  await startGame(page);
  const regions = await page.evaluate(() => {
    const { sites } = window.__snakeGame!.getState().outdoorActivities;
    return [...new Set(sites.map(({ regionId }) => regionId))];
  });
  expect(regions).toHaveLength(9);
  await page.keyboard.press('KeyI');
  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  await atlas.getByRole('button', { name: 'Trò chơi' }).click();
  await expect(atlas.locator('.atlas-marker')).toHaveCount(16);
  await atlas.getByRole('combobox', { name: 'Điểm đến' }).selectOption('chicken_kart');
  await expect(atlas.getByRole('heading', { name: /Đua Xe Gà Công Chúa/i })).toBeVisible();
  await atlas.getByRole('combobox', { name: 'Điểm đến' }).selectOption('ski');
  await expect(atlas.getByRole('heading', { name: /Trượt Tuyết/i })).toBeVisible();
  await atlas.getByRole('button', { name: 'Ghim dẫn đường' }).click();
  await expect(page.locator('#atlas-guide')).toContainText(/Trượt Tuyết/i);
});

test('throws snow with the controller and completes the Noel snow game', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startGame(page);
  await approachActivity(page, 'snow_play', 'landmark-noel-village');
  await page.locator('#outdoor-activity-start').click();
  await expect.poll(() => page.evaluate(readActivity)).toBe('snow_play');
  await expect(page.locator('#outdoor-activities')).toContainText(/tuyết/i);
  await page.evaluate(() => {
    window.outdoorTestPad.useAction = true;
  });
  await expect
    .poll(
      () => page.evaluate(() => window.__snakeGame!.getState().outdoorActivities.completedIds),
      {
        timeout: 25_000,
      },
    )
    .toContain('snow_play');
  expect(errors).toEqual([]);
});

test('preserves the ski course while opening the atlas and can leave it on demand', async ({
  page,
}) => {
  await startGame(page);
  await approachActivity(page, 'ski', 'landmark-noel-village');
  await page.keyboard.press('KeyY');
  await expect.poll(() => page.evaluate(readActivity)).toBe('ski');
  await page.keyboard.press('KeyI');
  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  await expect(atlas).toBeVisible();
  expect(await page.evaluate(readActivity)).toBe('ski');
  await page.keyboard.press('Escape');
  await expect(atlas).toBeHidden();
  await page.keyboard.press('KeyU');
  await expect.poll(() => page.evaluate(readActivity)).toBeNull();
});

test('skis through every flag and completes the Noel course', async ({ page }) => {
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startGame(page);
  await approachActivity(page, 'ski', 'landmark-noel-village');
  await page.locator('#outdoor-activity-start').click();
  await expect.poll(() => page.evaluate(readActivity)).toBe('ski');
  await expect
    .poll(
      () => page.evaluate(() => window.__snakeGame!.getState().outdoorActivities.completedIds),
      { timeout: 30_000 },
    )
    .toContain('ski');
  await expect(page.getByText(/Hoàn thành Trượt Tuyết Noel!/)).toBeVisible();
  expect(errors).toEqual([]);
});

for (const activityId of ['surf', 'swim'] as const) {
  test(`plays the ${activityId} activity at Mermaid Lagoon`, async ({ page }) => {
    test.setTimeout(45_000);
    await startGame(page);
    await approachActivity(page, activityId, 'landmark-skywater-isles');
    await page.keyboard.press('KeyY');
    await expect.poll(() => page.evaluate(readActivity)).toBe(activityId);
    await page.evaluate(() => {
      window.outdoorTestPad.useAction = true;
    });
    await expect
      .poll(
        () => page.evaluate(() => window.__snakeGame!.getState().outdoorActivities.completedIds),
        {
          timeout: 24_000,
        },
      )
      .toContain(activityId);
  });
}

test('walks into an empty-land playground, transforms into a princess, and finishes Chicken Kart racing', async ({
  page,
}) => {
  test.setTimeout(45_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await startGame(page);
  await page.evaluate(() => {
    window.outdoorTestPad.target = 'chicken_kart';
  });

  await expect.poll(() => page.evaluate(readActivity), { timeout: 15_000 }).toBe('chicken_kart');
  const snapshot = await page.evaluate(() => {
    const s = window.__snakeGame!.getState();
    return {
      princessStage: s.princessStage,
      castleInterior: s.castleInterior,
      outfit: s.wardrobe.equippedOutfit,
    };
  });
  expect(snapshot.princessStage).toBe('princess');
  expect(snapshot.castleInterior).toBeNull();
  expect(snapshot.outfit).not.toBeNull();

  await expect
    .poll(
      () => page.evaluate(() => window.__snakeGame!.getState().outdoorActivities.completedIds),
      { timeout: 30_000 },
    )
    .toContain('chicken_kart');
  await expect(page.getByText(/Hoàn thành Đua Xe Gà Công Chúa!/)).toBeVisible();
  expect(errors).toEqual([]);
});
