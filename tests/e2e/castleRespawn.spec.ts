import { expect, test, type Page } from '@playwright/test';

async function triggerCalamity(page: Page): Promise<void> {
  await page.evaluate(() => {
    const game = window.__snakeGame;
    if (!game?.teleportToLandmarkForTest?.('landmark-world-tree')) {
      throw new Error('Could not reach the open world landmark for the calamity');
    }
    // Shorten the warning so the normal game tick resolves the fatal strike.
    Object.assign(game.getState().monsterEvent, { phase: 'warning', ticksRemaining: 1 });
  });
}

function readRespawnState(page: Page, recovery?: 'button' | 'auto') {
  return page.evaluate((mode) => {
    const game = window.__snakeGame;
    if (!game) throw new Error('Game state unavailable');
    const snapshot = () => {
      const state = game.getState();
      const head = state.snake[0];
      const shelter = state.shelters.find((item) => item.id === state.currentShelterId);
      return {
        phase: state.phase,
        hearts: state.hearts,
        maxHearts: state.maxHearts,
        score: state.score,
        level: state.level,
        elapsedTicks: state.elapsedTicks,
        wardrobe: state.wardrobe,
        outsideCastle: state.castleInterior === null,
        safeAtShelter: Boolean(
          state.inShelter &&
          shelter &&
          head &&
          Math.hypot(head.x - shelter.x, head.z - shelter.z) <= shelter.radius,
        ),
        shelterName: shelter?.nameVi ?? '',
      };
    };
    if (mode === 'button') {
      const button = document.querySelector<HTMLButtonElement>('#cta');
      if (!button) throw new Error('Missing respawn button');
      button.click();
      return snapshot();
    }
    if (mode === 'auto') {
      const overlay = document.getElementById('overlay');
      if (!overlay) throw new Error('Missing respawn overlay');
      // Read when recovery hides the overlay, before the next world tick can move or award points.
      return new Promise<ReturnType<typeof snapshot>>((resolve) => {
        const observer = new MutationObserver(() => {
          if (!overlay.classList.contains('hidden')) return;
          observer.disconnect();
          resolve(snapshot());
        });
        observer.observe(overlay, { attributeFilter: ['class'] });
      });
    }
    return snapshot();
  }, recovery);
}

test('recovers at a castle after a fatal strike and keeps the current adventure', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  const cta = page.locator('#cta');
  await cta.click();
  await page.keyboard.press('KeyT');
  const equip = page.locator('#castle-boutique-bar [data-slot="outfit"] .boutique-equip-btn');
  await equip.click();
  await expect(equip).toContainText('Đang Mặc');
  const chest = page.locator('button[data-activity="open_chest"]');
  await chest.click();
  await expect(chest).toHaveAccessibleName(/Ấn Hồng Ngọc.*Đã thu thập/, { timeout: 10_000 });
  await page.locator('#exit-castle-btn').click();

  const overlay = page.locator('#overlay');
  for (const recovery of ['button', 'auto'] as const) {
    await triggerCalamity(page);
    await expect(overlay).not.toHaveClass(/hidden/);
    await expect(cta).toContainText('Hồi Sinh Ngay');
    const fallen = await readRespawnState(page);
    expect(fallen).toMatchObject({
      phase: 'gameover',
      hearts: 0,
      wardrobe: {
        equippedOutfit: 'castle',
        collectedTreasureShelterIds: ['shelter-castle-center'],
      },
    });
    const recovered = await readRespawnState(page, recovery);
    expect(recovered).toMatchObject({
      phase: 'playing',
      hearts: fallen.maxHearts,
      score: fallen.score,
      level: fallen.level,
      elapsedTicks: fallen.elapsedTicks,
      wardrobe: fallen.wardrobe,
      outsideCastle: true,
      safeAtShelter: true,
    });
    await expect(overlay).toHaveClass(/hidden/);
    const destinationNotice = page
      .locator('.achievement-toast')
      .filter({ hasText: 'Hồi sinh tại lâu đài' })
      .last();
    await expect(destinationNotice).toContainText(recovered.shelterName.replace(/^\S+\s/u, ''));
  }

  expect(errors).toEqual([]);
});
