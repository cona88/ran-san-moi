import { expect, test, type Page } from '@playwright/test';

interface GameSnapshot {
  readonly hearts: number;
  readonly maxHearts: number;
  readonly castleInterior: {
    readonly activity?: { readonly kind: string } | null;
    readonly doneActivities?: readonly string[];
  } | null;
}

function readCastleState(page: Page): Promise<GameSnapshot> {
  return page.evaluate(() =>
    (window as unknown as { __snakeGame: { getState: () => GameSnapshot } }).__snakeGame.getState(),
  );
}

test('🎂🌸 Castle activities heal hearts and let the player stand up from the swing', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (err) => pageErrors.push(err.message));

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');

  await page.getByRole('button', { name: /Phiêu Lưu Thông Minh/ }).click();
  await page.getByRole('button', { name: /Dễ \(Làm quen\)/ }).click();
  await page.keyboard.press('Enter');
  await expect(page.locator('#overlay')).toHaveClass(/hidden/);

  const entered = await page.evaluate(() => {
    type CastleTestBridge = { enterCastleForTest: (shelterId: string) => boolean };
    return (window as unknown as { __snakeGame: CastleTestBridge }).__snakeGame.enterCastleForTest(
      'shelter-castle-center',
    );
  });
  expect(entered).toBe(true);
  await expect(page.locator('#castle-interior-hud')).toBeVisible({ timeout: 5000 });

  const cake = page.getByRole('button', { name: 'Ăn Bánh Sinh Nhật', exact: true });
  await cake.click();
  await expect(cake).toHaveClass(/is-active/);
  await expect(cake).toHaveClass(/is-done/, { timeout: 15_000 });
  await expect(cake).not.toHaveClass(/is-active/);
  const afterCake = await readCastleState(page);
  expect(afterCake.castleInterior?.doneActivities).toContain('eat_cake');
  expect(afterCake.hearts).toBe(afterCake.maxHearts);

  const swing = page.getByRole('button', { name: 'Chơi Xích Đu', exact: true });
  await swing.click();
  await expect(swing).toHaveClass(/is-done/, { timeout: 8000 });
  expect((await readCastleState(page)).castleInterior?.activity?.kind).toBe('swing');
  const interactBtn = page.locator('#castle-interact-btn');
  await expect(interactBtn).toContainText('Đứng Dậy');
  await interactBtn.click();
  await expect(swing).not.toHaveClass(/is-active/);
  expect((await readCastleState(page)).castleInterior?.activity).toBeNull();

  expect(pageErrors).toEqual([]);
});
