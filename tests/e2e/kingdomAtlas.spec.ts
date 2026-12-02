import { expect, test } from '@playwright/test';

function readGame() {
  const state = window.__snakeGame?.getState();
  return state && { phase: state.phase, elapsedTicks: state.elapsedTicks };
}

test('opens a paused atlas, pins a star trail, and preserves normal pause behavior', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#cta').click();
  const pauseButton = page.getByRole('button', { name: 'Tạm dừng hoặc tiếp tục trò chơi' });
  await pauseButton.focus();
  await page.keyboard.press('KeyI');

  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  await expect(atlas).toBeVisible();
  await expect(atlas.locator('.atlas-marker')).toHaveCount(4);
  await expect(atlas.locator('.atlas-count')).toHaveText('0/4 hoàn thành');
  const paused = await page.evaluate(readGame);
  expect(paused?.phase).toBe('paused');

  await atlas.getByRole('button', { name: 'Kỳ quan' }).click();
  await expect(atlas.locator('.atlas-marker')).toHaveCount(18);
  await atlas.getByRole('button', { name: 'Nơi trú ẩn' }).click();
  await expect(atlas.locator('.atlas-marker')).toHaveCount(13);
  await atlas.getByRole('button', { name: 'Đường Sao' }).click();
  await atlas.getByRole('button', { name: 'Dải Sao Cực Quang' }).click();
  await expect(atlas.getByRole('heading', { name: 'Dải Sao Cực Quang' })).toBeVisible();
  expect((await page.evaluate(readGame))?.elapsedTicks).toBe(paused?.elapsedTicks);
  await atlas.getByRole('button', { name: 'Ghim dẫn đường' }).click();

  await expect(atlas).toBeHidden();
  await expect(pauseButton).toBeFocused();
  await expect(page.locator('#atlas-guide')).toContainText('Dải Sao Cực Quang');
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().phase))
    .toBe('playing');
  await page.keyboard.press('KeyP');
  await page.keyboard.press('KeyI');
  await expect(atlas).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(atlas).toBeHidden();
  await expect(page.locator('#overlay .overlay-title')).toHaveText(/Tạm Dừng/);
});

test('keeps atlas controls usable and synchronizes both destination controls on a small phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto('/');
  await page.locator('#cta').click();
  const opener = page.getByRole('button', { name: 'Mở Bản đồ Vương Quốc (I)' });
  await opener.click();
  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  await expect(atlas).toBeVisible();
  await expect
    .poll(() => atlas.evaluate((element) => element.scrollWidth <= element.clientWidth))
    .toBe(true);

  await atlas.getByRole('button', { name: 'Kỳ quan' }).click();
  const picker = atlas.getByRole('combobox', { name: 'Điểm đến' });
  await picker.selectOption({ label: 'Đền Cổ Ánh Trăng' });
  await expect(atlas.getByRole('heading', { name: 'Đền Cổ Ánh Trăng' })).toBeVisible();
  await expect(atlas.getByRole('button', { name: 'Đền Cổ Ánh Trăng' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await atlas.getByRole('button', { name: 'Vườn Nấm Ánh Trăng' }).click();
  await expect(picker).toHaveValue('landmark-moonlit-mushrooms');
  await atlas.getByRole('button', { name: 'Ghim dẫn đường' }).click();
  await expect(page.locator('#atlas-guide')).toContainText('Vườn Nấm Ánh Trăng');
  await expect(opener).toBeFocused();
});

test('finds the mermaid lagoon and guides the player to the existing ocean palace', async ({
  page,
}) => {
  await page.goto('/');
  await page.locator('#cta').click();
  await page.keyboard.press('KeyI');

  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  const lagoon = 'Vịnh Tiên Cá Ngọc Bích';
  const palace = 'Cung Điện Nàng Tiên Cá Đại Dương';
  await atlas.getByRole('button', { name: 'Nơi trú ẩn' }).click();
  await atlas.getByRole('combobox', { name: 'Điểm đến' }).selectOption({
    label: `${lagoon} · ${palace}`,
  });
  await expect(atlas.getByRole('heading', { name: palace, exact: true })).toBeVisible();
  await expect(atlas.locator('.atlas-detail-description')).toContainText(
    `gặp Nàng Tiên Cá Ngọc Trai và nghe nàng kể về ${lagoon}`,
  );
  await expect(atlas.getByRole('button', { name: palace, exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  await atlas.getByRole('button', { name: 'Ghim dẫn đường' }).click();
  await expect(atlas).toBeHidden();
  await expect(page.locator('#atlas-guide')).toContainText(palace);
});

test('shows distinct palace treasures and updates the atlas after collecting one', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await page.locator('#cta').click();

  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  const picker = atlas.getByRole('combobox', { name: 'Điểm đến' });
  const stats = atlas.locator('.atlas-detail-stats');
  await page.getByRole('button', { name: 'Mở Bản đồ Vương Quốc (I)' }).click();
  await atlas.getByRole('button', { name: 'Nơi trú ẩn' }).click();
  await picker.selectOption('shelter-mushroom-north');
  await expect(stats).toContainText('Đèn Nấm Đom Đóm · Chưa thu thập');
  await picker.selectOption('shelter-mushroom-south');
  await expect(stats).toContainText('Hạt Sồi Hổ Phách · Chưa thu thập');
  await picker.selectOption('shelter-mermaid-sw');
  await expect(stats).toContainText('Ngọc Trai Vỏ Sò · Chưa thu thập');
  await page.keyboard.press('Escape');

  await page.keyboard.press('KeyT');
  const chest = page.locator('button[data-activity="open_chest"]');
  await expect(chest).toHaveAccessibleName(/Ấn Hồng Ngọc/);
  await page.locator('#castle-palace-tabs [data-palace-kind="mermaid"]').click();
  await expect(chest).toHaveAccessibleName(/Ngọc Trai Vỏ Sò/);
  await chest.click();
  await expect(chest).toHaveAccessibleName(/Ngọc Trai Vỏ Sò.*Đã thu thập/, { timeout: 10_000 });
  await expect(page.getByText(/Bé đã tìm thấy Ngọc Trai Vỏ Sò/)).toBeVisible();
  await page.locator('#exit-castle-btn').click();

  await page.getByRole('button', { name: 'Mở Bản đồ Vương Quốc (I)' }).click();
  await picker.selectOption('shelter-mermaid-sw');
  await expect(stats).toContainText('Ngọc Trai Vỏ Sò · Đã thu thập');
  expect(errors).toEqual([]);
});

test('guides the player to Noel and tracks all four holiday items', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.addInitScript(() => {
    const pad = {
      id: 'Noel test gamepad',
      index: 0,
      connected: true,
      mapping: 'standard',
      axes: [0, 0, 0, 0],
      buttons: [],
      timestamp: 0,
    };
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      value: () => {
        const state = window.__snakeGame?.getState();
        const route = state?.starTrails.routes.find(({ id }) => id === 'noel');
        const run = state?.starTrails.active;
        const head = state?.snake[0];
        if (state?.phase !== 'playing' || !state.visitedRegionIds.includes('noel_village')) {
          return [];
        }
        const target = route?.checkpoints[run?.nextCheckpointIndex ?? 0];
        if (!target || !head || state.starTrails.completedIds.includes('noel')) return [];
        const angle = Math.atan2(target.z - head.z, target.x - head.x);
        pad.axes[0] = Math.cos(angle);
        pad.axes[1] = Math.sin(angle);
        pad.timestamp = performance.now();
        return [pad];
      },
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: /Thư Giãn Xuyên Tường/ }).click();
  await page.getByRole('button', { name: /Dễ \(Làm quen\)/ }).click();
  await page.locator('#cta').click();
  await page.keyboard.press('KeyI');

  const atlas = page.getByRole('dialog', { name: 'Bản đồ Vương Quốc' });
  await atlas.getByRole('button', { name: 'Kỳ quan' }).click();
  await atlas.getByRole('button', { name: 'Vùng Đất Noel' }).click();
  await expect(atlas.getByRole('heading', { name: 'Vùng Đất Noel' })).toBeVisible();
  await atlas.getByRole('button', { name: 'Đường Sao' }).click();
  await atlas.getByRole('button', { name: 'Săn Quà Noel' }).click();
  const details = atlas.locator('.atlas-detail-description');
  for (const name of ['Kẹo Gậy', 'Chuông Vàng', 'Hộp Quà', 'Ngôi Sao Noel']) {
    await expect(details).toContainText(name);
  }
  await expect(atlas.locator('.atlas-detail-stats')).toContainText('4 vật phẩm');
  await atlas.getByRole('button', { name: 'Ghim dẫn đường' }).click();
  await expect(page.locator('#atlas-guide')).toContainText('Săn Quà Noel');

  expect(
    await page.evaluate(() =>
      window.__snakeGame?.teleportToLandmarkForTest?.('landmark-noel-village'),
    ),
  ).toBe(true);
  await expect(page.locator('#hud-climate-pill')).toContainText('Vùng Đất Noel');
  await expect(page.locator('#atlas-guide')).toContainText('Kẹo Gậy', { timeout: 9000 });
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().starTrails.completedIds), {
      timeout: 20_000,
    })
    .toContain('noel');
  await expect(page.getByText('Săn Quà Noel hoàn thành!', { exact: true })).toBeVisible();

  await page.keyboard.press('KeyI');
  await atlas.getByRole('button', { name: 'Săn Quà Noel' }).click();
  await expect(atlas.locator('.atlas-detail-status')).toContainText('Đã hoàn thành');
  expect(errors).toEqual([]);
});
