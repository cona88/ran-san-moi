import { expect, test, type Page } from '@playwright/test';

async function enterPrincessPalace(page: Page) {
  await page.goto('/');
  await page.locator('#cta').click();
  await page.keyboard.press('KeyT');
  await page
    .locator('#castle-palace-tabs [data-palace-kind="princess"]')
    .click({ timeout: 10_000 });
  await expect(page.locator('#castle-interior-header .castle-header-title')).toHaveText(
    /Cung Điện Công Chúa/,
  );
}

test('tries on princess styles, cycles by keyboard, and keeps the outfit when returning outdoors', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await enterPrincessPalace(page);
  await expect(page.locator('.princess-style-chip')).toHaveCount(6);
  await expect(page.locator('#castle-boutique-bar')).toBeHidden();

  const pearl = page.getByRole('button', { name: 'Thử phong cách Công chúa Ngọc Trai' });
  await pearl.click();
  await expect(pearl).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.princess-style-current')).toHaveText('Váy Ngọc Trai Tiên Cá');
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().wardrobe))
    .toMatchObject({
      equippedOutfit: 'mermaid',
      equippedMakeup: 'mermaid',
      equippedWeapon: null,
    });

  await page.keyboard.press('KeyV');
  const blossom = page.getByRole('button', { name: 'Thử phong cách Công chúa Hoa Đào' });
  await expect(blossom).toHaveAttribute('aria-pressed', 'true');
  const customize = page.getByRole('button', { name: 'Phối riêng' });
  await expect(customize).toHaveAttribute('aria-expanded', 'false');
  await customize.click();
  await expect(page.locator('#castle-boutique-bar')).toBeVisible();
  await expect(blossom).toBeHidden();
  const returnToStyles = page.getByRole('button', { name: 'Các công chúa' });
  await expect(returnToStyles).toHaveAttribute('aria-expanded', 'true');
  await returnToStyles.click();
  await expect(blossom).toBeVisible();
  await page.locator('#exit-castle-btn').click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const state = window.__snakeGame?.getState();
        return (
          state && {
            interior: state.castleInterior,
            outfit: state.wardrobe.equippedOutfit,
            shelter: state.currentShelterId,
          }
        );
      }),
    )
    .toEqual({ interior: null, outfit: 'blossom', shelter: 'shelter-princess-palace' });
  expect(errors).toEqual([]);
});

test('the six dressing choices fit at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await enterPrincessPalace(page);
  const choices = page.locator('.princess-style-grid');
  await expect(choices).toBeVisible();
  const box = await choices.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  const look = page.getByRole('button', { name: 'Thử phong cách Công chúa Lục Bảo' });
  await look.click();
  await expect(look).toHaveAttribute('aria-pressed', 'true');
});

test('palace navigation wraps its labels and supports keyboard selection at laptop width', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1024, height: 640 });
  await enterPrincessPalace(page);
  const navigation = page.getByRole('navigation', { name: 'Chọn nhanh Lâu Đài Hoàng Gia' });
  const princess = navigation.getByRole('button', { name: /Cung Điện Công Chúa/ });
  const mushroom = navigation.getByRole('button', { name: /Cung Điện Tinh Linh Rừng Ngọc/ });
  await expect(navigation.getByRole('button')).toHaveCount(9);
  await expect(princess).toHaveAttribute('aria-current', 'location');

  const clippedLabels = await navigation
    .getByRole('button')
    .evaluateAll((buttons) =>
      buttons
        .filter((button) => button.scrollWidth > button.clientWidth)
        .map((button) => button.textContent),
    );
  expect(clippedLabels).toEqual([]);
  const heading = page.getByRole('heading', { name: /Cung Điện Công Chúa/ });
  expect(await heading.evaluate((node) => node.scrollWidth)).toBeLessThanOrEqual(
    await heading.evaluate((node) => node.clientWidth),
  );

  await princess.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(mushroom).toBeFocused();
  await expect(mushroom).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(mushroom).toHaveAttribute('aria-current', 'location');
  await expect(princess).not.toHaveAttribute('aria-current', 'location');
  await page.keyboard.press('Tab');
  await expect(princess).toBeFocused();
  await page.keyboard.press('Space');
  await expect(princess).toHaveAttribute('aria-current', 'location');
});

test('can browse and equip 5 themed outfits inside a castle via swatches and cycle buttons', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  await page.locator('#cta').click();
  await page.keyboard.press('KeyT');
  await page.locator('#castle-palace-tabs [data-palace-kind="mermaid"]').click({ timeout: 10_000 });
  await expect(page.locator('#castle-boutique-bar')).toBeVisible();

  const outfitCard = page.locator('#castle-boutique-bar .boutique-card[data-slot="outfit"]');
  const swatches = outfitCard.locator('.boutique-swatch-btn');
  await expect(swatches).toHaveCount(5);

  const equippedNames = new Set<string>();
  for (let v = 0; v < 5; v++) {
    await swatches.nth(v).click();
    await expect(swatches.nth(v)).toHaveAttribute('aria-pressed', 'true');
    const name = (await outfitCard.locator('.boutique-item-name').textContent()) ?? '';
    equippedNames.add(name.trim());
    const variant = await page.evaluate(
      () => window.__snakeGame?.getState().wardrobe.equippedOutfitVariant,
    );
    expect(variant).toBe(v);
  }
  expect(equippedNames.size).toBe(5);

  // Also test cycling via the › / ‹ buttons across unlocked outfits
  await outfitCard.locator('.boutique-cycle-btn.next').click();
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().wardrobe.equippedOutfit))
    .toBe('castle');
  await outfitCard.locator('.boutique-cycle-btn.prev').click();
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().wardrobe.equippedOutfit))
    .toBe('mermaid');
  await expect
    .poll(() => page.evaluate(() => window.__snakeGame?.getState().wardrobe.equippedOutfitVariant))
    .toBe(4);

  expect(errors).toEqual([]);
});
